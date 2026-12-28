import type { Bodies } from "./bodies.js";
import { bareKernel, kernelOutline } from "./asteroid.js";
import { compileBlueprint, type ShipDesign } from "./blueprint.js";
import { components, jointBetween } from "./connectivity.js";
import type { Debris } from "./debris.js";
import { cos, length, max, min, round, sin } from "./math.js";
import type { PushField } from "./gravity.js";
import { moduleOutline } from "./modules.js";
import type { Projectiles } from "./projectiles.js";
import { anchorOf, breakApart, breakUp, countGone, discardModule, forgetHull, settleShed } from "./shipBreakup.js";
import { holdMoorings, splitMoorings } from "./shipForage.js";
import { pushLeaper } from "./shipLeap.js";
import { NEUTRAL_TEAM, type Ships } from "./ships.js";
import type { World } from "./world.js";

/**
 * An FTL probe's stop at a battle: an alien artifact that jumps from place to
 * place, taking along the circle of space around it.
 *
 * Both times are fixed when it is first seen coming. Whatever is in the circle
 * as it arrives, or across its edge, is gone without a trace. As it leaves, what is
 * across the edge is destroyed, which cuts a hull there in two, and what is
 * inside goes with it as it stands (`takeAway`).
 *
 * A wave of gravity goes with both (`waveAt`), and does no damage itself. Before
 * it comes, a push away from the circle builds, then flips to a short, strong
 * pull as it appears, which takes back about half the speed the push gave. As it
 * leaves, a gentler pull builds, then a kick outwards, on what is outside only.
 *
 * It is a body like an asteroid's kernel, which nothing damages or moves, so
 * ships can be sent to it, land on it and run into it as they can a rock. A
 * kernel is never destroyed or carried off by it either.
 */
export const enum ProbeState {
    /** None is coming. */
    None = 0,
    Coming = 1,
    Here = 2,
    /** It has left, with what was in its circle. */
    Gone = 3,
}

/** Where a probe is to appear and how the place moves, and when, in seconds from now, it comes and how long it stays. */
export interface ProbeVisit {
    readonly x: number;
    readonly y: number;
    readonly vx: number;
    readonly vy: number;
    readonly radius: number;
    readonly comesIn: number;
    readonly stays: number;
}

/** How far across the middle the artifact itself is, m. */
export const PROBE_RADIUS = 6;
const PROBE_DESIGN = compileBlueprint(bareKernel("FTL probe", kernelOutline(PROBE_RADIUS, [1, 1, 1, 1, 1, 1])));

/** A wave: how long it builds for, s, to what push outwards at the circle's edge, m/s², and then how long it flips to what. */
interface Wave {
    readonly builds: number;
    readonly to: number;
    readonly flips: number;
    readonly over: number;
}
const COMING_WAVE: Wave = { builds: 10, to: 15, flips: -75, over: 0.5 };
const LEAVING_WAVE: Wave = { builds: 4, to: -7, flips: 30, over: 0.5 };

/** The push outwards at the circle's edge `after` seconds after a jump, or before it if less than 0, m/s². */
function waveAt(wave: Wave, after: number): number {
    if (after >= 0) return after < wave.over ? wave.flips : 0;
    const built = 1 + after / wave.builds;
    return built > 0 ? wave.to * built * built : 0;
}

/** Where a module is against the circle. */
const enum Side {
    Inside = 0,
    Edge = 1,
    Outside = 2,
}

/** The middle of a probe's circle, drifting from where it was at the start of step `from`. Its body rides it as an asteroid's kernel does its well. */
interface Middle {
    x: number;
    y: number;
    readonly vx: number;
    readonly vy: number;
    readonly gm: 0;
    readonly fromX: number;
    readonly fromY: number;
    readonly from: number;
}

function drift(middle: Middle, world: World): void {
    const t = world.forcesAt - middle.from * world.dt;
    middle.x = middle.fromX + middle.vx * t;
    middle.y = middle.fromY + middle.vy * t;
}

export class FtlProbe implements PushField {
    state: ProbeState = ProbeState.None;
    radius = 0;
    /** The steps of the battle it comes and leaves at. */
    comesAt = 0;
    leavesAt = 0;
    /** The ship it is, by index, or -1 while it is not in this battle: in one it carried off, it still is. */
    ship = -1;
    middle: Middle = { x: 0, y: 0, vx: 0, vy: 0, gm: 0, fromX: 0, fromY: 0, from: 0 };
    /** How hard its wave pushes outwards at the edge of its circle now, m/s²; less than 0 pulls. */
    wave = 0;
    pushX = 0;
    pushY = 0;
    /** Those of probes still in the battle from before this one. */
    private readonly before: Middle[] = [];

    /** Say where and when it is to come; passed over while one is coming or here, whose times are fixed. */
    expect(world: World, visit: ProbeVisit): void {
        if (this.state === ProbeState.Coming || this.state === ProbeState.Here) return;
        this.state = ProbeState.Coming;
        this.radius = visit.radius;
        this.comesAt = world.tick + max(1, round(visit.comesIn / world.dt));
        this.leavesAt = this.comesAt + max(1, round(visit.stays / world.dt));
        // One that brought this battle here drifts on as it was.
        if (this.ship >= 0) this.before.push(this.middle);
        this.ship = -1;
        const { x, y, vx, vy } = visit;
        this.middle = { x, y, vx, vy, gm: 0, fromX: x, fromY: y, from: world.tick };
    }

    /** Where its circle has got to, and its wave's push on everything: ahead of the ships, since its own body rides the middle of it. */
    applyForces(world: World): void {
        if (this.state === ProbeState.None) return;
        drift(this.middle, world);
        for (let k = 0; k < this.before.length; k++) drift(this.before[k]!, world);
        this.wave = this.waveNow(world);
        if (this.wave === 0) return;
        const b = world.bodies;
        for (let i = 0; i < b.highWater; i++) {
            if (b.alive[i] === 0 || !(b.mass[i]! > 0)) continue;
            this.pushAt(b.x[i]!, b.y[i]!);
            b.fx[i] += this.pushX * b.mass[i]!;
            b.fy[i] += this.pushY * b.mass[i]!;
        }
    }

    /** Whether it has left and this battle went with it. */
    get along(): boolean {
        return this.state === ProbeState.Gone && this.ship >= 0;
    }

    private waveNow(world: World): number {
        const come = world.forcesAt - this.comesAt * world.dt;
        if (this.state === ProbeState.Coming || come < COMING_WAVE.over) return waveAt(COMING_WAVE, come);
        // What it carried off, it is still in, and feels nothing.
        return this.along ? 0 : waveAt(LEAVING_WAVE, world.forcesAt - this.leavesAt * world.dt);
    }

    /** Its wave's push at a point: strongest at its circle's edge, fading beyond it as gravity does. Once it has come, none in the circle. */
    pushAt(x: number, y: number): void {
        const dx = x - this.middle.x;
        const dy = y - this.middle.y;
        const out = length(dx, dy);
        const { radius } = this;
        const push =
            out > radius ? (this.wave * radius * radius) / (out * out * out) : this.state !== ProbeState.Coming ? 0 : this.wave / radius;
        this.pushX = dx * push;
        this.pushY = dy * push;
    }

    /** At the end of a step, arrive if it is time to. */
    arrive(ships: Ships, world: World, projectiles: Projectiles): void {
        if (this.state !== ProbeState.Coming || world.tick < this.comesAt) return;
        this.state = ProbeState.Here;
        // Whatever was in it leaves no debris, and what was already there goes too.
        const { debris } = ships;
        const { watched } = debris;
        debris.watched = false;
        cut(ships, world, this, true);
        debris.watched = watched;
        debris.drop((x, y) => this.holds(x, y));
        for (let i = 0; i < projectiles.highWater; i++) {
            if (projectiles.alive[i] === 1 && this.holds(projectiles.x[i]!, projectiles.y[i]!)) projectiles.kill(i);
        }
        for (let k = ships.leapers.length - 1; k >= 0; k--) {
            const { on, x, y } = ships.leapers[k]!;
            if (on < 0 && this.holds(x, y)) ships.leapers.splice(k, 1);
        }
        this.ship = ships.spawn(world, { design: PROBE_DESIGN, rides: this.middle, team: NEUTRAL_TEAM, name: "FTL probe" });
    }

    /** At the end of a step, whether it is time to leave, with what is across the edge of its circle destroyed. */
    leaves(ships: Ships, world: World): boolean {
        if (this.state !== ProbeState.Here || world.tick < this.leavesAt) return false;
        this.state = ProbeState.Gone;
        cut(ships, world, this, false);
        return true;
    }

    /** Seconds since it last came or left, or -1 before it has. */
    sinceJump(world: World): number {
        if (this.state === ProbeState.Here) return (world.tick - this.comesAt) * world.dt;
        return this.state === ProbeState.Gone ? (world.tick - this.leavesAt) * world.dt : -1;
    }

    /** How hard the push ahead of its coming is now, as a share of the most it builds to. */
    building(world: World): number {
        return this.state === ProbeState.Coming ? waveAt(COMING_WAVE, (world.tick - this.comesAt) * world.dt) / COMING_WAVE.to : 0;
    }

    /** Its wave's push over a step on what is no body: rounds, debris, and robots leaping between hulls. */
    sweep(ships: Ships, projectiles: Projectiles, dt: number): void {
        if (this.wave === 0) return;
        projectiles.push(this, dt);
        ships.debris.push(this, dt);
        for (const leaper of ships.leapers) {
            if (leaper.on >= 0) continue;
            this.pushAt(leaper.x, leaper.y);
            pushLeaper(ships, leaper, this.pushX * dt, this.pushY * dt);
        }
    }

    /** Whether a point is in its circle. */
    holds(x: number, y: number): boolean {
        return length(x - this.middle.x, y - this.middle.y) <= this.radius;
    }
}

/**
 * Take out of a battle everything in the probe's circle, if `inside`, or
 * everything out of it: once `leaves` has cut what was across the edge, all
 * there is lies on one side or the other. What goes is counted as discarded.
 */
export function takeAway(ships: Ships, world: World, projectiles: Projectiles, debris: Debris, probe: FtlProbe, inside: boolean): void {
    const bodies = world.bodies;
    settleShed(ships, bodies);
    for (let i = 0; i < ships.alive.length; i++) {
        if (ships.alive[i] === 0) continue;
        const b = bodies.indexOf(ships.bodyIds[i]!);
        if (b < 0 || ships.shipByBody[b] !== i) continue;
        const design = ships.designs[i]!;
        // Of an asteroid, where its kernel is.
        const kernel = design.modules.findIndex((m) => m.spec.kind === "kernel");
        if ((sideOf(bodies, b, design, max(0, kernel), i, probe) === Side.Inside) !== inside) continue;
        countGone(ships, bodies, b);
        forgetHull(ships, world, b);
        if (i === probe.ship) probe.ship = -1;
    }
    for (let i = 0; i < projectiles.highWater; i++) {
        if (projectiles.alive[i] === 1 && probe.holds(projectiles.x[i]!, projectiles.y[i]!) === inside) projectiles.kill(i);
    }
    for (let k = ships.leapers.length - 1; k >= 0; k--) {
        const { on, x, y } = ships.leapers[k]!;
        if (on < 0 ? probe.holds(x, y) === inside : ships.alive[on] === 0) ships.leapers.splice(k, 1);
    }
    debris.drop((x, y) => probe.holds(x, y) === inside);
}

/** Destroy what is across the edge of the circle, and in it too if `all`, and part what was joined across it. */
function cut(ships: Ships, world: World, probe: FtlProbe, all: boolean): void {
    const bodies = world.bodies;
    settleShed(ships, bodies);
    // Twice, since hulls hooked together may first have to be parted from each other.
    for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < ships.alive.length; i++) {
            if (ships.alive[i] === 0) continue;
            const b = bodies.indexOf(ships.bodyIds[i]!);
            if (b < 0 || ships.shipByBody[b] !== i) continue;
            const away = length(bodies.x[b]! - probe.middle.x, bodies.y[b]! - probe.middle.y);
            if (away > probe.radius + bodies.radius[b]!) continue;
            cutHull(ships, world, i, b, probe, all);
        }
    }
}

function cutHull(ships: Ships, world: World, i: number, b: number, probe: FtlProbe, all: boolean): void {
    const bodies = world.bodies;
    const design = ships.designs[i]!;
    const sides = design.modules.map((_, m) => sideOf(bodies, b, design, m, i, probe));
    const goes = (m: number): boolean => sides[m] === Side.Edge || (all && sides[m] === Side.Inside);
    const gone: number[] = [];
    for (let m = 0; m < sides.length; m++) if (goes(m)) gone.push(m);
    if (gone.length === 0 && sides.every((side) => side === sides[0])) return;

    const through = (a: number, c: number, width: number): boolean => ships.damage.weldIntegrity(b, jointBetween(design, a, c), width) <= 0;
    const pilots = ships.pilots[b] ?? null;
    // A ship hooked to others that loses all it is flown from goes, but not they: let go of each other first.
    if (pilots !== null && ships.ridersOf(bodies, b).some((r) => goes(anchorOf(ships, b, design, pilots, r)))) {
        const parts = components(design, (joint) => pilots[joint.a] !== pilots[joint.b] || through(joint.a, joint.b, joint.width));
        if (parts.length > 1) {
            keepingMoorings(ships, bodies, b, () => breakApart(ships, world, i, design, parts));
            return;
        }
    }
    const parts = components(
        design,
        (joint) => goes(joint.a) || goes(joint.b) || sides[joint.a] !== sides[joint.b] || through(joint.a, joint.b, joint.width),
    ).filter((part) => !part.every(goes));
    if (parts.length > 0) {
        keepingMoorings(ships, bodies, b, () => breakUp(ships, world, i, design, parts, gone));
        return;
    }
    for (const m of gone) discardModule(ships, world, i, design, m);
    forgetHull(ships, world, b);
}

/** Part the hull of body `b`, leaving what is moored to a rock on the piece it grips. */
function keepingMoorings(ships: Ships, bodies: Bodies, b: number, part: () => void): void {
    // Wrecks lodged on a rock ride it, and may take it with them.
    const pieces = ships.ridersOf(bodies, b);
    const made = ships.alive.length;
    holdMoorings(ships, bodies, pieces);
    part();
    for (let p = made; p < ships.alive.length; p++) pieces.push(p);
    splitMoorings(ships, bodies, pieces);
}

const outline: number[] = [];

/** Which side of the circle module `m` of ship `i`, on body `b`, is. A kernel is out of its reach, but for the probe's own. */
function sideOf(bodies: Bodies, b: number, design: ShipDesign, m: number, i: number, probe: FtlProbe): Side {
    const { spec } = design.modules[m]!;
    if (spec.kind === "kernel") return i === probe.ship ? Side.Inside : Side.Outside;
    // The middle of the circle, in the frame the outline is in.
    const c = cos(bodies.angle[b]!);
    const s = sin(bodies.angle[b]!);
    const dx = probe.middle.x - bodies.x[b]!;
    const dy = probe.middle.y - bodies.y[b]!;
    const px = dx * c + dy * s + design.centreOfMassX;
    const py = dy * c - dx * s + design.centreOfMassY;
    const corners = moduleOutline(spec, outline);
    let furthest = 0;
    let nearest = Infinity;
    let left = false;
    let right = false;
    for (let k = 0; k < corners; k++) {
        const ax = outline[2 * k]! - px;
        const ay = outline[2 * k + 1]! - py;
        const next = 2 * ((k + 1) % corners);
        const ex = outline[next]! - px - ax;
        const ey = outline[next + 1]! - py - ay;
        furthest = max(furthest, length(ax, ay));
        const along = max(0, min(1, -(ax * ex + ay * ey) / (ex * ex + ey * ey)));
        nearest = min(nearest, length(ax + ex * along, ay + ey * along));
        if (ax * ey - ay * ex > 0) left = true;
        else right = true;
    }
    if (furthest <= probe.radius) return Side.Inside;
    // On the same side of every edge, the middle is in the module.
    return nearest >= probe.radius && left && right ? Side.Outside : Side.Edge;
}
