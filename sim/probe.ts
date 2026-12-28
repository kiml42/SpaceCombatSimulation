import type { Bodies } from "./bodies.js";
import { bareKernel, kernelOutline } from "./asteroid.js";
import { compileBlueprint, type ShipDesign } from "./blueprint.js";
import { components, jointBetween } from "./connectivity.js";
import type { Debris } from "./debris.js";
import { abs, cos, length, max, min, round, sin, sqrt } from "./math.js";
import type { PushField } from "./gravity.js";
import { moduleOutline } from "./modules.js";
import { NOT_INSIDE, type Projectiles, SPARES_NONE } from "./projectiles.js";
import { anchorOf, breakApart, breakUp, countGone, discardModule, forgetHull, settleShed } from "./shipBreakup.js";
import { holdMoorings, splitMoorings } from "./shipForage.js";
import { pushAbility } from "./shipFlight.js";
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
 * All the while it is there it pushes gently on what is close to it, and the edge
 * of its circle pushes too: in ordinary space a hump, which whatever is slow rolls
 * off one side or the other of, and in its bubble, the circle a battle that left with it
 * is in, a wall, ever steeper inwards. Whatever reaches the edge of a bubble all the same is
 * destroyed (`confine`). A round crosses more in a step than the wall is thick, so one
 * the wall would stop is turned back as off a mirror (`turnBack`).
 *
 * It is a body like an asteroid's kernel, which nothing damages or moves, so
 * ships can be sent to it, and what runs into it bounces off. Unlike rock, nothing
 * welds, moors or comes to rest on it (`weld`). A kernel is never destroyed or carried off by it either.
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

/** How hard it pushes on what is right beside it, m/s², and how far out that fades to nothing, as a share of its circle. */
const REPELS = 3;
const REPELS_TO = 1 / 3;

/** The hump at its circle's edge: the most speed it turns back, m/s, and how far either side it reaches, as a share of the circle. */
const HUMP_SPEED = 10;
const HUMP_REACH = 1 / 4;
/** The most it pushes a ship under control, as a share of what that can push itself, so none is too heavy to get over it. */
const HUMP_MOST = 1 / 4;

/**
 * The wall at the edge of a bubble: `WALL` over the square of how far off the
 * edge is, m/s² in all, less what brings it to nothing `WALL_REACH` out. No
 * steeper than at `WALL_FACE`, m, which a step can still follow. It
 * rises over `WALL_RISES` seconds, or what is near the edge as the probe leaves would be shot across the circle.
 */
const WALL = 2000;
const WALL_REACH = 40;
const WALL_FACE = 1;
const WALL_RISES = 2;
/** The fastest a round can come at the edge of a bubble, straight at it, and be turned back, m/s: all but a rail gun's. */
export const TURNS_BACK = 1000;

/** The hump's push outwards at `past` metres beyond the edge, less than 0 inside it, reaching `reach` either side: rising to `HUMP_SPEED` squared over two at the edge. */
function humpAt(past: number, reach: number): number {
    const share = past / reach;
    const within = 1 - share * share;
    return within > 0 ? ((2 * HUMP_SPEED * HUMP_SPEED) / reach) * share * within : 0;
}

/** Its push away from itself `out` metres from its middle. */
function nearAt(out: number, radius: number): number {
    const near = REPELS_TO * radius;
    return out < near ? REPELS * (1 - out / near) : 0;
}

/** A bubble's wall's push inwards `off` metres from the edge, once it has risen. */
function wallAt(off: number): number {
    const from = max(WALL_FACE, off);
    return from < WALL_REACH ? WALL * (1 / (from * from) - 1 / (WALL_REACH * WALL_REACH)) : 0;
}

/** How far out anything it does while it stays reaches, as a share of its circle. */
export const STEADY_REACH = 1 + HUMP_REACH;

/** How hard it pushes, one way or the other, `out` metres from its middle while it stays, or in its bubble if `along`, m/s². */
export function steadyPush(out: number, radius: number, along: boolean): number {
    return nearAt(out, radius) + (along ? wallAt(radius - out) : abs(humpAt(out - radius, HUMP_REACH * radius)));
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
    /** How far the probe itself reaches from the middle of its circle, m. */
    readonly skin = PROBE_RADIUS;
    /** The steps of the battle it comes and leaves at. */
    comesAt = 0;
    leavesAt = 0;
    /** The ship it is, by index, or -1 while it is not in this battle: in one it carried off, it still is. */
    ship = -1;
    middle: Middle = { x: 0, y: 0, vx: 0, vy: 0, gm: 0, fromX: 0, fromY: 0, from: 0 };
    /** How hard its wave pushes outwards at the edge of its circle now, m/s²; less than 0 pulls. */
    wave = 0;
    /** Seconds since it left, as its push is being worked out for, or less than 0 before. */
    private since = 0;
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
        this.since = world.forcesAt - this.leavesAt * world.dt;
        drift(this.middle, world);
        for (let k = 0; k < this.before.length; k++) drift(this.before[k]!, world);
        this.wave = this.waveNow(world);
        if (!this.pushes) return;
        const b = world.bodies;
        const { along } = this;
        for (let i = 0; i < b.highWater; i++) {
            if (b.alive[i] === 0 || !(b.mass[i]! > 0)) continue;
            if (along)
                this.pushHull(b.x[i]!, b.y[i]!, i < furthest.x.length ? furthest.x[i]! : 0, i < furthest.y.length ? furthest.y[i]! : 0);
            else this.pushAt(b.x[i]!, b.y[i]!, i < humpMost.length ? humpMost[i]! : Infinity);
            b.fx[i] += this.pushX * b.mass[i]!;
            b.fy[i] += this.pushY * b.mass[i]!;
        }
    }

    /** How far a hull of radius `mine` keeps off the probe, and off its circle's edge from inside, at the most, m: leaving as much again between the two to be in. */
    roomFor(mine: number): number {
        return max(0, this.radius - PROBE_RADIUS - 2 * mine) / 4;
    }

    get here(): boolean {
        return this.state === ProbeState.Here;
    }

    /** Whether it has yet to come. */
    get coming(): boolean {
        return this.state === ProbeState.Coming;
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

    /** Whether it pushes on anything now. */
    get pushes(): boolean {
        return this.wave !== 0 || this.state === ProbeState.Here || this.along;
    }

    /**
     * Its push at a point. Its wave's is strongest at its circle's edge, fading beyond
     * it as gravity does, and once it has come there is none in the circle. Without a bubble's
     * wall, which debris goes out through and is gone, and which turns rounds back by itself (`turnBack`).
     * The hump's is no more than `most`.
     */
    pushAt(x: number, y: number, most = Infinity): void {
        const dx = x - this.middle.x;
        const dy = y - this.middle.y;
        const out = length(dx, dy);
        const { radius } = this;
        const push =
            out > radius ? (this.wave * radius * radius) / (out * out * out) : this.state !== ProbeState.Coming ? 0 : this.wave / radius;
        this.pushX = dx * push;
        this.pushY = dy * push;
        const { along } = this;
        if (!along && this.state !== ProbeState.Here) return;
        if (out > 0) {
            const steady = nearAt(out, radius) + (along ? 0 : max(-most, min(most, humpAt(out - radius, HUMP_REACH * radius))));
            this.pushX += (dx / out) * steady;
            this.pushY += (dy / out) * steady;
        }
    }

    /** Its push on a hull at a point, or a robot, with a bubble's wall: that meets whatever of it is furthest out, (`outX`, `outY`) from there. */
    pushHull(x: number, y: number, outX = 0, outY = 0): void {
        this.pushAt(x, y);
        if (!this.along) return;
        const tipX = x + outX - this.middle.x;
        const tipY = y + outY - this.middle.y;
        const tip = length(tipX, tipY);
        const wall = wallAt(this.radius - tip) * min(1, this.since / WALL_RISES);
        if (!(wall > 0) || !(tip > 0)) return;
        this.pushX -= (tipX / tip) * wall;
        this.pushY -= (tipY / tip) * wall;
    }

    /** Ahead of a step in a bubble, find what of each hull near its edge is furthest out. */
    reachOut(ships: Ships, world: World): void {
        if (!this.along) return;
        const { bodies } = world;
        if (furthest.x.length < bodies.capacity) {
            furthest.x = new Float64Array(bodies.capacity);
            furthest.y = new Float64Array(bodies.capacity);
        }
        furthest.x.fill(0);
        furthest.y.fill(0);
        for (let i = 0; i < ships.alive.length; i++) {
            if (ships.alive[i] === 0 || i === this.ship) continue;
            const b = bodies.indexOf(ships.bodyIds[i]!);
            if (b < 0 || ships.shipByBody[b] !== i || !this.near(bodies, b, WALL_REACH)) continue;
            const { modules, centreOfMassX, centreOfMassY } = ships.designs[i]!;
            const c = cos(bodies.angle[b]!);
            const s = sin(bodies.angle[b]!);
            const dx = bodies.x[b]! - this.middle.x;
            const dy = bodies.y[b]! - this.middle.y;
            let most = -1;
            for (let m = 0; m < modules.length; m++) {
                const corners = moduleOutline(modules[m]!.spec, outline);
                for (let k = 0; k < corners; k++) {
                    const px = outline[2 * k]! - centreOfMassX;
                    const py = outline[2 * k + 1]! - centreOfMassY;
                    const x = px * c - py * s;
                    const y = px * s + py * c;
                    const out = length(dx + x, dy + y);
                    if (!(out > most)) continue;
                    most = out;
                    furthest.x[b] = x;
                    furthest.y[b] = y;
                }
            }
        }
    }

    /** Ahead of a step while it is here, find the most its hump is to push each ship under control. */
    easeHump(ships: Ships, world: World): void {
        if (this.state !== ProbeState.Here) return;
        const { bodies } = world;
        if (humpMost.length < bodies.capacity) humpMost = new Float64Array(bodies.capacity);
        humpMost.fill(Infinity);
        for (let i = 0; i < ships.alive.length; i++) {
            if (ships.alive[i] === 0 || !ships.hasControl(i)) continue;
            const b = bodies.indexOf(ships.bodyIds[i]!);
            if (
                b < 0 ||
                ships.shipByBody[b] !== i ||
                abs(length(bodies.x[b]! - this.middle.x, bodies.y[b]! - this.middle.y) - this.radius) > HUMP_REACH * this.radius
            )
                continue;
            const own = pushAbility(ships, bodies, i, b);
            if (own > 0) humpMost[b] = HUMP_MOST * own;
        }
    }

    /** Whether any of body `b` may be within `reach` of its circle's edge, or past it. */
    private near(bodies: Bodies, b: number, reach: number): boolean {
        return length(bodies.x[b]! - this.middle.x, bodies.y[b]! - this.middle.y) + bodies.radius[b]! > this.radius - reach;
    }

    /** At the end of a step in a bubble, destroy whatever has reached its edge. */
    confine(ships: Ships, world: World, projectiles: Projectiles): void {
        if (!this.along) return;
        const { bodies } = world;
        for (let i = 0; i < projectiles.highWater; i++) {
            if (projectiles.alive[i] === 1 && !this.holds(projectiles.x[i]!, projectiles.y[i]!)) projectiles.kill(i);
        }
        for (let k = ships.leapers.length - 1; k >= 0; k--) {
            const { on, x, y } = ships.leapers[k]!;
            if (on < 0 && !this.holds(x, y)) ships.leapers.splice(k, 1);
        }
        for (let i = 0; i < ships.alive.length; i++) {
            if (ships.alive[i] === 0 || i === this.ship) continue;
            const b = bodies.indexOf(ships.bodyIds[i]!);
            if (b < 0 || !this.near(bodies, b, 0)) continue;
            this.clear(ships, world, Side.Inside);
            return;
        }
    }

    /** Cut what is across the edge and take all that is not on the side it `keeps`, leaving no debris. */
    private clear(ships: Ships, world: World, keeps: Side): void {
        const { debris } = ships;
        const { watched } = debris;
        debris.watched = false;
        cut(ships, world, this, keeps);
        debris.watched = watched;
    }

    /**
     * Turn back each round that would cross the edge of a bubble this step, as off
     * a mirror there. It may then hit whoever fired it, as it may anyone.
     */
    private turnBack(projectiles: Projectiles, dt: number): void {
        const { middle, radius } = this;
        for (let i = 0; i < projectiles.highWater; i++) {
            if (projectiles.alive[i] === 0 || projectiles.pending[i] === 1 || projectiles.inside[i] !== NOT_INSIDE) continue;
            const x = projectiles.x[i]! - middle.x;
            const y = projectiles.y[i]! - middle.y;
            const vx = projectiles.vx[i]! - middle.vx;
            const vy = projectiles.vy[i]! - middle.vy;
            if (length(x + vx * dt, y + vy * dt) < radius) continue;
            // Where on the edge its line meets it.
            const speedSq = vx * vx + vy * vy;
            const along = x * vx + y * vy;
            const in2 = radius * radius - x * x - y * y;
            if (!(speedSq > 0) || !(in2 > 0)) continue;
            const t = (sqrt(along * along + speedSq * in2) - along) / speedSq;
            const nx = (x + vx * t) / radius;
            const ny = (y + vy * t) / radius;
            const out = vx * nx + vy * ny;
            if (!(out > 0) || out > TURNS_BACK) continue;
            projectiles.vx[i] = projectiles.vx[i]! - 2 * out * nx;
            projectiles.vy[i] = projectiles.vy[i]! - 2 * out * ny;
            projectiles.fromModule[i] = SPARES_NONE;
        }
    }

    /** At the end of a step, arrive if it is time to. */
    arrive(ships: Ships, world: World, projectiles: Projectiles): void {
        if (this.state !== ProbeState.Coming || world.tick < this.comesAt) return;
        this.state = ProbeState.Here;
        // Whatever was in it leaves no debris, and what was already there goes too.
        this.clear(ships, world, Side.Outside);
        ships.debris.drop((x, y) => this.holds(x, y));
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
        cut(ships, world, this, null);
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

    /** Its push over a step on what is no body: rounds, debris, and robots leaping between hulls. */
    sweep(ships: Ships, projectiles: Projectiles, dt: number): void {
        if (!this.pushes) return;
        projectiles.push(this, dt);
        ships.debris.push(this, dt);
        for (const leaper of ships.leapers) {
            if (leaper.on >= 0) continue;
            this.pushHull(leaper.x, leaper.y);
            pushLeaper(ships, leaper, this.pushX * dt, this.pushY * dt);
        }
        if (!this.along) return;
        this.turnBack(projectiles, dt);
        if (ships.debris.watched) ships.debris.drop((x, y) => !this.holds(x, y));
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

/** Destroy what is across the edge of the circle, and all that is not on the side it `keeps`, if either, and part what was joined across it. */
function cut(ships: Ships, world: World, probe: FtlProbe, keeps: Side | null): void {
    const bodies = world.bodies;
    settleShed(ships, bodies);
    // Twice, since hulls hooked together may first have to be parted from each other.
    for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < ships.alive.length; i++) {
            if (ships.alive[i] === 0) continue;
            const b = bodies.indexOf(ships.bodyIds[i]!);
            if (b < 0 || ships.shipByBody[b] !== i) continue;
            const away = length(bodies.x[b]! - probe.middle.x, bodies.y[b]! - probe.middle.y);
            if (keeps !== Side.Inside && away > probe.radius + bodies.radius[b]!) continue;
            cutHull(ships, world, i, b, probe, keeps);
        }
    }
}

function cutHull(ships: Ships, world: World, i: number, b: number, probe: FtlProbe, keeps: Side | null): void {
    const bodies = world.bodies;
    const design = ships.designs[i]!;
    const sides = design.modules.map((_, m) => sideOf(bodies, b, design, m, i, probe));
    const goes = (m: number): boolean => sides[m] === Side.Edge || (keeps !== null && sides[m] !== keeps);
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

/** Where the furthest out of each body is from its middle, by index, as `reachOut` last found it. */
const furthest = { x: new Float64Array(0), y: new Float64Array(0) };
/** The most the hump is to push each body this step (`easeHump`), by index, m/s². */
let humpMost = new Float64Array(0);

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
