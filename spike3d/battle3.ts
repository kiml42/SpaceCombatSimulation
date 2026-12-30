import { GunType } from "../sim/modules.js";
import { score } from "../sim/targeting.js";
import { strayAngle } from "../sim/scatter.js";
import {
    Allocation,
    BEAM_ABSORBED_SHARE,
    chargeShare,
    DAMAGE_ENERGY_PER_KG,
    DEFAULT_BURST_SPEED,
    DEFAULT_FUSE,
    EngineLayout,
    firesShells,
    FLOOR_TRANSPARENCY,
    GAS_RECOIL,
    holdBand,
    isWeaponMount,
    math,
    reachAgainst,
    Rng,
    strike,
    Terminal,
    type GunStats,
    type ModuleSpec,
    type ShipDesign,
    type Targeting,
} from "../sim/index.js";
import { cross, CROSSING, design3, Lift, ownHullInTheWay, skyAt, type Design3, type Mount3 } from "./design3.js";

/**
 * SPIKE, not part of the game: a battle in full 3D, cut down from the real
 * simulation to what it takes to watch one and measure it. Seeded, on a fixed
 * step, with the simulation's own maths, so the same setup always plays the
 * same. See notes/spike-3d-battle/README.md for what it leaves out.
 */

const { abs, atan2, brakingRate, cos, max, min, PI, sin, sqrt } = math;

export const DT = 1 / 60;

export interface Settings {
    /** Hold every ship to a plane, as the game does: no lift, no pitch, no roll. */
    readonly plane: boolean;
    /** How much of an engine's thrust it has up and down, 0 to 1. */
    readonly vertical: number;
    /** Give each ship instead as much push up and down as it has sideways. */
    readonly likeSideways: boolean;
    /** Keep shots' scatter and shells' fragments in the plane too, as the game does. Only reads on a plane. */
    readonly flatShots: boolean;
    /** Whether ships dodge. */
    readonly dodge: boolean;
    /**
     * Fuse every shell to burst short of its target, as the game does, even
     * where its fragments would mostly fly over and under. Off, a gun bursts
     * one only where that should land more of it than keeping it whole.
     */
    readonly alwaysBurst: boolean;
    readonly seed: number;
    /** Keep `events` for a view to draw. */
    readonly events: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
    plane: false,
    vertical: 1,
    likeSideways: false,
    flatShots: true,
    dodge: true,
    alwaysBurst: false,
    seed: 1,
    events: false,
};

/** A ship to put in a battle. */
export interface Entry {
    readonly design: ShipDesign;
    readonly team: number;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Bearing it sets out on, radians. */
    readonly heading: number;
    /** The range it fights at, as a share of its main guns' reach; its doctrine's if absent. */
    readonly hold?: number;
}

export interface MountState {
    /** Barrel, body frame, and how fast it turns. */
    dx: number;
    dy: number;
    dz: number;
    wx: number;
    wy: number;
    wz: number;
    /** Seconds until it can fire, or until its beam goes out. */
    timer: number;
    lit: boolean;
    target: number;
    part: number;
    barrel: number;
    /** Which way it was asked to point last step, body frame, for how fast that turns. */
    px: number;
    py: number;
    pz: number;
    asked: boolean;
    /** This shot has already been counted as held for a friend. */
    held: boolean;
    working: boolean;
}

/** One axis a ship dodges along. */
interface Weave {
    side: number;
    until: number;
}

export interface Order {
    readonly kind: "attack" | "guard";
    readonly ship: number;
}

export interface Ship3 {
    readonly id: number;
    readonly team: number;
    readonly name: string;
    readonly of: Design3;
    readonly mass: number;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    /** Orientation, body to world. */
    qw: number;
    qx: number;
    qy: number;
    qz: number;
    /** The same as a matrix, row by row. */
    readonly r: Float64Array;
    /** Angular velocity, body frame. */
    wx: number;
    wy: number;
    wz: number;
    /** Where it was at the start of the step. */
    readonly was: Float64Array;
    /** Energy each module has taken, J. */
    readonly absorbed: Float64Array;
    /** Has a working core. */
    alive: boolean;
    /** Has a working gun. */
    armed: boolean;
    readonly layout: EngineLayout;
    readonly enginesLeft: Float64Array;
    readonly throttles: Float64Array;
    readonly lift: Lift;
    /** Each engine's push up (or down, below 0) as a share of its most. */
    readonly lifting: Float64Array;
    readonly mounts: MountState[];
    charge: number;
    target: number;
    order: Order | null;
    hold: number | undefined;
    /** The body direction it keeps on its target. */
    ax: number;
    ay: number;
    az: number;
    /** The way it wanted that to point last step, world. */
    lx: number;
    ly: number;
    lz: number;
    led: boolean;
    readonly across: Weave;
    readonly upright: Weave;
    dirty: boolean;
    /** Damage bumped whenever how it looks may have changed. */
    looks: number;
    /** The band of ranges it is holding, for a view. */
    bandMin: number;
    bandMax: number;
}

/** What a view draws and forgets. */
export interface Event3 {
    readonly kind: "muzzle" | "hit" | "burst" | "dead" | "bump";
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly energy: number;
}

export interface Shot {
    readonly team: number;
    readonly range: number;
    /** The firing gun's calibre, m. */
    readonly calibre: number;
    /** What it met first, itself or a fragment of it. */
    met: "nothing" | "enemy" | "wreck" | "friend";
}

export interface Loss {
    readonly team: number;
    readonly ship: number;
    readonly how: "core" | "guns";
    readonly time: number;
    readonly range: number;
}

export class Tally {
    readonly shots: Shot[] = [];
    readonly losses: Loss[] = [];
    /** Shots a gun held because a friend was in the way, counted once a shot. */
    held = [0, 0];
    bumps = 0;
    /** Bumps between ships of one side. */
    friendlyBumps = 0;
    /** Energy put into enemies still fighting, by side, and the same times the range it was shot from. */
    damage = [0, 0];
    damageRange = [0, 0];
    beamSeconds = [0, 0];
    beamOnTarget = [0, 0];
}

const ROUND_LIFE = 30;
/** Beams are drawn and looked for this far, m. */
const BEAM_LENGTH = 60_000;
/** Damage to a gun adds this much to its scatter, as `sim/scatter.ts` has it. */
const DAMAGED_SCATTER = 0.008;
/** The integrity each kind gives out at, as `DAMAGE_RESPONSES` has them. */
const CORE_CUTOUT = 0.4;
const ENGINE_CUTOUT = 0.3;
const GUN_CUTOUT = 0.15;
/** Seconds of a round's flight a gun looks for friends along. */
const FRIEND_LOOK = 0.5;
const RESTITUTION = 0.15;
/** Steps between a ship's looks round for a target, and a gun's. */
const LOOK_EVERY = 12;
/** The least a gun may be off and still fire, radians. */
const STEADY = 0.0015;
/** Sideways speed a ship with none in its doctrine weaves at, m/s, and the least time it holds a push, s. */
const WEAVE_SPEED = 60;
const WEAVE_LEAST = 0.5;
/** The most push up or down a pilot asks for, so there is some left to turn with. */
const MOST_LIFT = 0.9;

/** How many times a fighter's mass a ship is before it is gone round rather than fought head on. */
const BIG = 8;
const GOLDEN = 2.399963;

const OUT = new Allocation();
const V = { x: 0, y: 0, z: 0 };

interface Crossing {
    enter: number;
    leave: number;
    module: number;
    nx: number;
    ny: number;
    nz: number;
}
const crossings: Crossing[] = [];
let crossingCount = 0;

export class Battle3 {
    readonly ships: Ship3[] = [];
    readonly rng: Rng;
    readonly tally = new Tally();
    events: Event3[] = [];
    time = 0;
    tick = 0;
    /** The side left fighting, -1 for neither, or null while it goes on. */
    winner: number | null = null;

    // Rounds in flight.
    count = 0;
    private size = 1024;
    px = new Float64Array(this.size);
    py = new Float64Array(this.size);
    pz = new Float64Array(this.size);
    vx = new Float64Array(this.size);
    vy = new Float64Array(this.size);
    vz = new Float64Array(this.size);
    mass = new Float64Array(this.size);
    calibre = new Float64Array(this.size);
    life = new Float64Array(this.size);
    fuse = new Float64Array(this.size);
    owner = new Int32Array(this.size);
    ownerMount = new Int32Array(this.size);
    shot = new Int32Array(this.size);

    /** Beams lit this step: from, to, width and side, seven numbers each. */
    beams: number[] = [];
    /** When each pair of ships last touched. */
    private readonly touched = new Map<number, number>();

    constructor(
        entries: readonly Entry[],
        public settings: Settings,
    ) {
        this.rng = new Rng(settings.seed);
        const counts = new Map<string, number>();
        for (const entry of entries) this.add(entry, counts);
        for (const ship of this.ships) this.aspect(ship);
    }

    private add(entry: Entry, counts: Map<string, number>): void {
        const of = design3(entry.design);
        const key = `${entry.team}${entry.design.name}`;
        const nth = (counts.get(key) ?? 0) + 1;
        counts.set(key, nth);
        const engines = entry.design.engines;
        const n = engines.length;
        const share = this.shareOf(of);
        const most = Float64Array.from(engines, (e) => e.maxThrust * (e.escaping ?? 1) * share);
        const ship: Ship3 = {
            id: this.ships.length,
            team: entry.team,
            name: `${entry.design.name} ${nth}`,
            of,
            mass: entry.design.mass,
            x: entry.x,
            y: entry.y,
            z: this.settings.plane ? 0 : entry.z,
            vx: 0,
            vy: 0,
            vz: 0,
            qw: cos(entry.heading / 2),
            qx: 0,
            qy: 0,
            qz: sin(entry.heading / 2),
            r: new Float64Array(9),
            wx: 0,
            wy: 0,
            wz: 0,
            was: new Float64Array(12),
            absorbed: new Float64Array(entry.design.modules.length),
            alive: entry.design.cores.length > 0,
            armed: of.mounts.length > 0,
            layout: new EngineLayout(engines),
            enginesLeft: new Float64Array(n).fill(1),
            throttles: new Float64Array(n),
            lift: new Lift(of, most),
            lifting: new Float64Array(n),
            mounts: of.mounts.map((m) => ({
                dx: m.restX,
                dy: m.restY,
                dz: 0,
                wx: 0,
                wy: 0,
                wz: 0,
                // Guns set out part way through a reload, so a side's do not all speak at once.
                timer: this.rng.nextFloat() * min(3, m.period),
                lit: false,
                target: -1,
                part: -1,
                barrel: 0,
                px: 0,
                py: 0,
                pz: 0,
                asked: false,
                held: false,
                working: true,
            })),
            charge: of.charge,
            target: -1,
            order: null,
            hold: entry.hold,
            ax: 1,
            ay: 0,
            az: 0,
            lx: 0,
            ly: 0,
            lz: 0,
            led: false,
            across: { side: 0, until: 0 },
            upright: { side: 0, until: 0 },
            dirty: false,
            looks: 0,
            bandMin: 0,
            bandMax: 0,
        };
        matrix(ship);
        this.ships.push(ship);
    }

    private shareOf(of: Design3): number {
        return this.settings.likeSideways ? of.sideways : this.settings.vertical;
    }

    /** Change how much of its thrust every engine has up and down. */
    setVertical(vertical: number, likeSideways: boolean): void {
        this.settings = { ...this.settings, vertical, likeSideways };
        for (const ship of this.ships) this.refit(ship);
    }

    integrity(ship: Ship3, m: number): number {
        const whole = ship.of.design.modules[m]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG;
        return whole > 0 ? max(0, 1 - ship.absorbed[m]! / whole) : 1;
    }

    step(): void {
        this.tick++;
        this.time += DT;
        for (const ship of this.ships) {
            if (ship.alive && (this.tick + ship.id) % LOOK_EVERY === 0) this.choose(ship);
        }
        for (const ship of this.ships) this.fly(ship);
        this.collide();
        this.beams = [];
        for (const ship of this.ships) if (ship.alive) this.gunnery(ship);
        this.advance();
        for (const ship of this.ships) if (ship.dirty) this.refit(ship);
        if (this.winner === null && this.tick % 30 === 0) this.judge();
    }

    private judge(): void {
        const fighting = new Set<number>();
        for (const ship of this.ships) if (ship.alive && ship.armed) fighting.add(ship.team);
        if (fighting.size > 1) return;
        this.winner = fighting.size === 1 ? [...fighting][0]! : -1;
    }

    /** Whether `a` and `b` are on different sides. */
    private hostile(a: Ship3, b: Ship3): boolean {
        return a.team !== b.team;
    }

    // ---- Choosing ----

    private choose(ship: Ship3): void {
        if (ship.order !== null) {
            const at = this.ships[ship.order.ship]!;
            if (!at.alive) ship.order = null;
            else if (ship.order.kind === "attack") {
                ship.target = at.id;
                return;
            }
        }
        const reach = max(1, ship.of.design.reach);
        ship.target = this.best(ship, ship.of.design.doctrine.targeting, reach, Infinity, ship.target, -1, null);
    }

    /** The enemy `ship` would sooner fight, or one of its mounts would. */
    private best(
        ship: Ship3,
        doctrine: Targeting,
        reach: number,
        farthest: number,
        loyal: number,
        focus: number,
        mount: Mount3 | null,
    ): number {
        // What it is told to attack, its guns go for whatever is left of it.
        if (mount !== null && focus >= 0 && focus === ship.order?.ship && ship.order.kind === "attack" && !this.ships[focus]!.armed) {
            return this.ships[focus]!.alive ? focus : -1;
        }
        let best = -1;
        let top = -Infinity;
        for (const other of this.ships) {
            if (!other.alive || !this.hostile(ship, other)) continue;
            // A disarmed ship is let go: a side with no guns has lost.
            if (!other.armed) continue;
            const [dx, dy, dz] = [other.x - ship.x, other.y - ship.y, other.z - ship.z];
            const range = sqrt(dx * dx + dy * dy + dz * dz);
            if (range > farthest + other.of.radius) continue;
            const [ux, uy, uz] = [dx / range, dy / range, dz / range];
            toBody(ship, ux, uy, uz);
            const [bx, by, bz] = [V.x, V.y, V.z];
            if (mount !== null) {
                if (mount.traverse < PI && angleBetween(mount.restX, mount.restY, 0, bx, by, bz) > mount.traverse + 0.1) continue;
                if (mount.traverse >= PI && mount.sky[skyAt(bx, by, bz)] === 0) continue;
            }
            const closing = -((other.vx - ship.vx) * ux + (other.vy - ship.vy) * uy + (other.vz - ship.vz) * uz);
            const total = score(
                doctrine,
                {
                    ship: other.id,
                    range,
                    closing,
                    mass: other.mass,
                    armed: other.armed,
                    mobile: other.layout.mostThrust > 0,
                    facing: bx * ship.ax + by * ship.ay + bz * ship.az,
                    sight: this.screened(ship, other, range) ? 0 : 1,
                },
                reach,
                ship.mass,
                loyal,
                focus,
            );
            if (total > top) {
                top = total;
                best = other.id;
            }
        }
        return best;
    }

    /** Whether another ship or a wreck is on the line between two. */
    private screened(from: Ship3, to: Ship3, range: number): boolean {
        for (const other of this.ships) {
            if (other === from || other === to) continue;
            const [dx, dy, dz] = [other.x - from.x, other.y - from.y, other.z - from.z];
            const [ux, uy, uz] = [(to.x - from.x) / range, (to.y - from.y) / range, (to.z - from.z) / range];
            const along = dx * ux + dy * uy + dz * uz;
            if (along <= 0 || along >= range) continue;
            const off2 = dx * dx + dy * dy + dz * dz - along * along;
            const r = other.of.radius * 0.6;
            if (off2 < r * r) return true;
        }
        return false;
    }

    /** A part of `target` for a gun to aim at: what its doctrine wants most, the nearest first, a little at random. */
    private part(target: Ship3, doctrine: Targeting, ux: number, uy: number, uz: number): number {
        toBody(target, ux, uy, uz);
        const [bx, by, bz] = [V.x, V.y, V.z];
        const modules = target.of.design.modules;
        let best = -1;
        let top = -Infinity;
        for (let m = 0; m < modules.length; m++) {
            const spec = modules[m]!.spec;
            const weight =
                spec.kind === "core"
                    ? doctrine.coreWeight
                    : spec.kind === "engine"
                      ? doctrine.engineWeight
                      : isWeaponMount(spec.kind)
                        ? doctrine.gunWeight
                        : doctrine.structureWeight;
            if (!(weight > 0) || this.spent(target, m, spec)) continue;
            const depth = (modules[m]!.x * bx + modules[m]!.y * by) / target.of.radius;
            void bz;
            const total = weight - 15 * depth + 10 * this.rng.nextFloat();
            if (total > top) {
                top = total;
                best = m;
            }
        }
        return best;
    }

    /** Whether a module has stopped doing what it does. */
    private spent(ship: Ship3, m: number, spec: ModuleSpec): boolean {
        const left = this.integrity(ship, m);
        return (
            left <=
            (spec.kind === "core" ? CORE_CUTOUT : spec.kind === "engine" ? ENGINE_CUTOUT : isWeaponMount(spec.kind) ? GUN_CUTOUT : 0)
        );
    }

    // ---- Flying ----

    /** How hard `ship` can push along a unit way, body frame, m/s². */
    private accel(ship: Ship3, bx: number, by: number, bz: number): number {
        const flat = sqrt(bx * bx + by * by);
        const push = flat > 1e-9 ? ship.layout.maxThrustAlong(bx / flat, by / flat) * flat : 0;
        return (push + (this.settings.plane ? 0 : ship.lift.lift * abs(bz))) / ship.mass;
    }

    private accelWorld(ship: Ship3, x: number, y: number, z: number): number {
        toBody(ship, x, y, z);
        return this.accel(ship, V.x, V.y, V.z);
    }

    /** How far its main guns are worth firing at `target`, m. */
    private reach(ship: Ship3, target: Ship3): number {
        let far = 0;
        ship.of.mounts.forEach((m, i) => {
            if (ship.mounts[i]!.working && m.main) far = max(far, reachAgainst(m.gun, target.of.design.radius) * m.fireRange);
        });
        if (far === 0)
            ship.of.mounts.forEach((m, i) => {
                if (ship.mounts[i]!.working) far = max(far, reachAgainst(m.gun, target.of.design.radius) * m.fireRange);
            });
        return far;
    }

    private fly(ship: Ship3): void {
        const was = ship.was;
        was.set(ship.r);
        was[9] = ship.x;
        was[10] = ship.y;
        was[11] = ship.z;
        ship.throttles.fill(0);
        ship.lifting.fill(0);
        if (ship.alive) this.pilot(ship);
        const plane = this.settings.plane;
        ship.x += ship.vx * DT;
        ship.y += ship.vy * DT;
        if (plane) {
            ship.z = 0;
            ship.vz = 0;
            ship.wx = 0;
            ship.wy = 0;
        } else ship.z += ship.vz * DT;
        const [w, x, y, z] = [ship.qw, ship.qx, ship.qy, ship.qz];
        const h = DT / 2;
        ship.qw += h * (-x * ship.wx - y * ship.wy - z * ship.wz);
        ship.qx += h * (w * ship.wx + y * ship.wz - z * ship.wy);
        ship.qy += h * (w * ship.wy + z * ship.wx - x * ship.wz);
        ship.qz += h * (w * ship.wz + x * ship.wy - y * ship.wx);
        const l = 1 / sqrt(ship.qw * ship.qw + ship.qx * ship.qx + ship.qy * ship.qy + ship.qz * ship.qz);
        ship.qw *= l;
        ship.qx *= l;
        ship.qy *= l;
        ship.qz *= l;
        matrix(ship);
    }

    private pilot(ship: Ship3): void {
        const target = ship.target >= 0 ? this.ships[ship.target]! : null;
        const approach = ship.of.design.doctrine.approach;
        // What it wants, m/s², world.
        let [ax, ay, az] = [0, 0, 0];
        // Where it wants its battery, world.
        let [fx, fy, fz] = [ship.r[0]!, ship.r[3]!, ship.r[6]!];
        let aiming = false;
        const tau = max(0.5, approach.responseTime);

        if (target !== null) {
            let [ux, uy, uz] = [target.x - ship.x, target.y - ship.y, target.z - ship.z];
            const range = sqrt(ux * ux + uy * uy + uz * uz) || 1;
            ux /= range;
            uy /= range;
            uz /= range;
            const [rx, ry, rz] = [ship.vx - target.vx, ship.vy - target.vy, ship.vz - target.vz];
            const reach = this.reach(ship, target);
            const band = holdBand(approach, reach, target.of.design.radius);
            if (ship.hold !== undefined) {
                const at = max((ship.of.radius + target.of.radius) * 1.3, ship.hold * reach);
                band.min = at * 0.85;
                band.max = at * 1.15;
            }
            ship.bandMin = band.min;
            ship.bandMax = band.max;
            const closing = rx * ux + ry * uy + rz * uz;
            const guard = ship.order?.kind === "guard" ? this.ships[ship.order.ship]! : null;
            const fled = !ship.armed;
            if (guard !== null) {
                // Keep close by its charge, wherever the fight is.
                const [gx, gy, gz] = [guard.x - ship.x, guard.y - ship.y, guard.z - ship.z];
                const gap = sqrt(gx * gx + gy * gy + gz * gz) || 1;
                const station = (guard.of.radius + ship.of.radius) * 2;
                const brake = 0.4 * this.accelWorld(ship, -gx / gap, -gy / gap, -gz / gap);
                const speed = gap > station ? min(150, sqrt(2 * brake * (gap - station))) : 0;
                ax += (guard.vx - ship.vx + (gx / gap) * speed) / tau;
                ay += (guard.vy - ship.vy + (gy / gap) * speed) / tau;
                az += (guard.vz - ship.vz + (gz / gap) * speed) / tau;
            } else {
                let want: number;
                const most = approach.approachSpeed * (range > 2 * band.max ? 3 : 1);
                if (fled) want = -500;
                else if (range > band.max)
                    want = min(most, sqrt(2 * approach.brake * 0.7 * this.accelWorld(ship, -ux, -uy, -uz) * (range - band.max)));
                else if (range < band.min)
                    want = -min(approach.approachSpeed, sqrt(2 * 0.7 * this.accelWorld(ship, ux, uy, uz) * (band.min - range)));
                else want = 0;
                const pull = (want - closing) / tau;
                ax += ux * pull;
                ay += uy * pull;
                az += uz * pull;
            }

            // The two ways across the line to its target it is best placed to push: its beam, and its own up.
            const up = ship.r[2]! * ux + ship.r[5]! * uy + ship.r[8]! * uz;
            let [nx, ny, nz] = [ship.r[2]! - up * ux, ship.r[5]! - up * uy, ship.r[8]! - up * uz];
            const n = sqrt(nx * nx + ny * ny + nz * nz);
            if (n > 0.05) {
                nx /= n;
                ny /= n;
                nz /= n;
            } else [nx, ny, nz] = [ship.r[1]!, ship.r[4]!, ship.r[7]!];
            const [ex, ey, ez] = [ny * uz - nz * uy, nz * ux - nx * uz, nx * uy - ny * ux];
            const goingE = rx * ex + ry * ey + rz * ez;
            const goingN = rx * nx + ry * ny + rz * nz;

            const flight = this.settings.dodge && guard === null ? this.threatened(ship) : 0;
            if (flight > 0) {
                const hold = max(0.5, approach.evasionHold);
                const top = max(WEAVE_SPEED, approach.tangentialMax);
                const e = this.weave(ship.across, goingE, top, hold * flight) * this.accelWorld(ship, ex, ey, ez);
                const v = this.settings.plane
                    ? 0
                    : this.weave(ship.upright, goingN, top, hold * flight) * this.accelWorld(ship, nx, ny, nz);
                ax += ex * e + nx * v;
                ay += ey * e + ny * v;
                az += ez * e + nz * v;
            } else if (guard === null) {
                // Hold a sideways speed its doctrine likes, so fighters go round and capitals settle.
                const going = sqrt(goingE * goingE + goingN * goingN);
                const [lo, hi] = [approach.tangentialMin, max(5, approach.tangentialMax)];
                const want = min(hi, max(lo, going));
                if (going > 1) {
                    const pull = (want - going) / tau / going;
                    ax += (ex * goingE + nx * goingN) * pull;
                    ay += (ey * goingE + ny * goingN) * pull;
                    az += (ez * goingE + nz * goingN) * pull;
                } else if (lo > 0) {
                    const way = this.rng.nextFloat() * 2 * PI;
                    const [c, s] = [cos(way) * 5, this.settings.plane ? 0 : sin(way) * 5];
                    ax += ex * c + nx * s;
                    ay += ey * c + ny * s;
                    az += ez * c + nz * s;
                }
            }

            if (ship.of.design.fighter && guard === null && !fled && target.mass > BIG * ship.mass) {
                // Fighters on a big ship each make for a side of it of their own, all round it: a ring in the plane, a shell in 3D.
                const turn = ship.id * GOLDEN;
                const high = this.settings.plane ? 0 : 0.8 * (((ship.id * 0.618) % 1) * 2 - 1);
                const h = sqrt(1 - high * high);
                const [sx, sy, sz] = [cos(turn) * h, sin(turn) * h, high];
                const along = sx * ux + sy * uy + sz * uz;
                const [tx, ty, tz] = [sx - along * ux, sy - along * uy, sz - along * uz];
                const t = sqrt(tx * tx + ty * ty + tz * tz);
                const off = atan2(t, -along);
                if (off > 0.2 && t > 1e-6) {
                    const speed = min(max(30, approach.tangentialMax), (off * range) / 6);
                    const going = (rx * tx + ry * ty + rz * tz) / t;
                    const pull = (speed - going) / tau / t;
                    ax = ax * 0.6 + tx * pull;
                    ay = ay * 0.6 + ty * pull;
                    az = az * 0.6 + tz * pull;
                }
            }

            if (this.keepClear(ship, ux, uy, uz)) {
                ax = ax * 0.3 + V.x;
                ay = ay * 0.3 + V.y;
                az = az * 0.3 + V.z;
            }

            // Its battery on its target, unless it is a long way off with a lot of speed to change.
            const asked = sqrt(ax * ax + ay * ay + az * az);
            const far = range > 1.6 * band.max || fled;
            if (far && asked > 2 * this.accelWorld(ship, ax / (asked || 1), ay / (asked || 1), az / (asked || 1)) && asked > 0.5) {
                [fx, fy, fz] = [ax / asked, ay / asked, az / asked];
            } else {
                this.leadFor(ship, target, ux, uy, uz);
                [fx, fy, fz] = [V.x, V.y, V.z];
                aiming = true;
            }
        } else if (this.keepClear(ship, 1, 0, 0)) {
            [ax, ay, az] = [V.x, V.y, V.z];
        }

        this.turn(ship, fx, fy, fz, aiming, target);

        // Its push, in its own frame.
        toBody(ship, ax * ship.mass, ay * ship.mass, az * ship.mass);
        const [px, py, pz] = [V.x, V.y, V.z];
        const most = ship.layout.mostThrust;
        const flat = sqrt(px * px + py * py);
        const scale = flat > most && flat > 0 ? most / flat : 1;
        ship.layout.allocate(px * scale, py * scale, this.torqueZ, ship.throttles, OUT);
        let tx = 0;
        let ty = 0;
        let lift = 0;
        if (!this.settings.plane) {
            const l = ship.lift;
            const roll = l.rollTorque > 0 ? min(1, max(-1, this.torqueX / l.rollTorque)) : 0;
            const pitch = l.pitchTorque > 0 ? min(1, max(-1, this.torqueY / l.pitchTorque)) : 0;
            let worst = 1;
            for (let i = 0; i < ship.lifting.length; i++) {
                ship.lifting[i] = roll * l.roll[i]! + pitch * l.pitch[i]!;
                worst = max(worst, abs(ship.lifting[i]!));
            }
            // As much lift as turning leaves room for.
            let k = l.lift > 0 ? min(MOST_LIFT, max(-MOST_LIFT, pz / l.lift)) : 0;
            for (let i = 0; i < ship.lifting.length; i++) {
                const t = (ship.lifting[i] = ship.lifting[i]! / worst);
                const u = k * l.up[i]!;
                if (u > 0 && t + u > 1) k *= max(0, (1 - t) / u);
                else if (u < 0 && t + u < -1) k *= max(0, (-1 - t) / u);
            }
            for (let i = 0; i < ship.lifting.length; i++) ship.lifting[i] = ship.lifting[i]! + k * l.up[i]!;
            lift = k * l.lift;
            tx = (roll / worst) * l.rollTorque + min(ship.of.standInRoll, max(-ship.of.standInRoll, this.torqueX));
            ty = (pitch / worst) * l.pitchTorque + min(ship.of.standInPitch, max(-ship.of.standInPitch, this.torqueY));
        }
        toWorld(ship, OUT.fx, OUT.fy, lift);
        ship.vx += (V.x / ship.mass) * DT;
        ship.vy += (V.y / ship.mass) * DT;
        ship.vz += (V.z / ship.mass) * DT;
        this.spin(ship, tx * DT, ty * DT, OUT.torque * DT);
    }

    /** Give a ship an angular impulse, body frame, and its own spin's effect on itself. */
    private spin(ship: Ship3, jx: number, jy: number, jz: number, gyro = true): void {
        const o = ship.of;
        if (gyro && !this.settings.plane) {
            const hx = o.ixx * ship.wx + o.ixy * ship.wy;
            const hy = o.ixy * ship.wx + o.iyy * ship.wy;
            const hz = o.izz * ship.wz;
            jx -= (ship.wy * hz - ship.wz * hy) * DT;
            jy -= (ship.wz * hx - ship.wx * hz) * DT;
            jz -= (ship.wx * hy - ship.wy * hx) * DT;
        }
        const det = o.ixx * o.iyy - o.ixy * o.ixy;
        ship.wx += (o.iyy * jx - o.ixy * jy) / det;
        ship.wy += (o.ixx * jy - o.ixy * jx) / det;
        ship.wz += jz / o.izz;
        if (this.settings.plane) ship.wx = ship.wy = 0;
    }

    private torqueX = 0;
    private torqueY = 0;
    private torqueZ = 0;

    /** The torque that brings a ship's battery onto a way, and rolls it to bring its deck guns to bear, body frame. */
    private turn(ship: Ship3, fx: number, fy: number, fz: number, aiming: boolean, target: Ship3 | null): void {
        // How fast that way is turning, to keep up with it.
        let [gx, gy, gz] = [0, 0, 0];
        if (ship.led && aiming) {
            gx = (ship.ly * fz - ship.lz * fy) / DT;
            gy = (ship.lz * fx - ship.lx * fz) / DT;
            gz = (ship.lx * fy - ship.ly * fx) / DT;
            const g = sqrt(gx * gx + gy * gy + gz * gz);
            if (g > 1) gx = gy = gz = 0;
        }
        ship.led = aiming;
        ship.lx = fx;
        ship.ly = fy;
        ship.lz = fz;
        toBody(ship, gx, gy, gz);
        [gx, gy, gz] = [V.x, V.y, V.z];
        toBody(ship, fx, fy, fz);
        const [bx, by, bz] = [V.x, V.y, V.z];
        const bearing = ship.of.design.thrustBearing;
        const [ax, ay, az] = aiming ? [ship.ax, ship.ay, ship.az] : [cos(bearing), sin(bearing), 0];
        let [ex, ey, ez] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
        const s = sqrt(ex * ex + ey * ey + ez * ez);
        const angle = atan2(s, ax * bx + ay * by + az * bz);
        if (s > 1e-9) {
            ex = (ex / s) * angle;
            ey = (ey / s) * angle;
            ez = (ez / s) * angle;
        } else if (angle > 1) ez = PI;
        if (!this.settings.plane) {
            // Roll about that line: its deck to the nearest other enemy, or level.
            this.deckwards(ship, target);
            toBody(ship, V.x, V.y, V.z);
            const [ox, oy, oz] = [V.x, V.y, V.z];
            const along = ox * ax + oy * ay + oz * az;
            const [px, py, pz] = [ox - along * ax, oy - along * ay, oz - along * az];
            const p = sqrt(px * px + py * py + pz * pz);
            if (p > 0.2) {
                // From the deck's own up to there, round the line of aim.
                const u = az;
                const [dx, dy, dz] = [-u * ax, -u * ay, 1 - u * az];
                const roll = atan2(
                    ax * (dy * pz - dz * py) + ay * (dz * px - dx * pz) + az * (dx * py - dy * px),
                    dx * px + dy * py + dz * pz,
                );
                const share = 0.7 * roll;
                ex += ax * share;
                ey += ay * share;
                ez += az * share;
            }
        }
        const o = ship.of;
        const mx = ship.lift.rollTorque + o.standInRoll;
        const my = ship.lift.pitchTorque + o.standInPitch;
        const mz = ship.layout.maxTorque(ez >= 0 ? 1 : -1);
        const rate = (error: number, turning: number, about: number): number =>
            (error >= 0 ? 1 : -1) * min(2, brakingRate(error, (0.6 * turning) / about, DT));
        const settle = 0.3 / DT;
        this.torqueX = min(mx, max(-mx, (rate(ex, mx, o.ixx) + gx - ship.wx) * o.ixx * settle));
        this.torqueY = min(my, max(-my, (rate(ey, my, o.iyy) + gy - ship.wy) * o.iyy * settle));
        this.torqueZ = min(mz, max(-mz, (rate(ez, mz, o.izz) + gz - ship.wz) * o.izz * settle));
    }

    /** Which way a ship wants its deck, world: at the nearest enemy that is not its target, within its guns; else level. */
    private deckwards(ship: Ship3, target: Ship3 | null): void {
        let near = min(ship.of.design.reach, 4000);
        let best: Ship3 | null = null;
        for (const other of this.ships) {
            if (other === target || !other.alive || !other.armed || !this.hostile(ship, other)) continue;
            const d = sqrt((other.x - ship.x) ** 2 + (other.y - ship.y) ** 2 + (other.z - ship.z) ** 2);
            if (d < near) {
                near = d;
                best = other;
            }
        }
        if (best === null || ship.of.mounts.length < 2) {
            V.x = V.y = 0;
            V.z = 1;
        } else {
            V.x = (best.x - ship.x) / near;
            V.y = (best.y - ship.y) / near;
            V.z = (best.z - ship.z) / near;
        }
    }

    /** The flight time of the nearest gun aimed at a ship that has it in range, or 0. */
    private threatened(ship: Ship3): number {
        let nearest = Infinity;
        let flight = 0;
        for (const other of this.ships) {
            if (!other.alive || !this.hostile(ship, other)) continue;
            const d = sqrt((other.x - ship.x) ** 2 + (other.y - ship.y) ** 2 + (other.z - ship.z) ** 2);
            if (d >= nearest) continue;
            let speed = 0;
            for (let i = 0; i < other.mounts.length; i++) {
                const mount = other.of.mounts[i]!;
                if (!other.mounts[i]!.working || other.mounts[i]!.target !== ship.id || mount.gun.type === GunType.Beam) continue;
                if (d < 1.5 * reachAgainst(mount.gun, ship.of.design.radius)) speed = max(speed, mount.gun.muzzleSpeed);
            }
            if (speed > 0) {
                nearest = d;
                flight = d / speed;
            }
        }
        return flight;
    }

    /**
     * Which way to push along one axis across the line of fire: one way for one
     * to two holds, then a way drawn afresh, leaning back towards no speed the
     * faster it goes, as `evadeSideways` does in the game.
     */
    private weave(weave: Weave, going: number, top: number, hold: number): number {
        const speed = abs(going);
        const way = going >= 0 ? 1 : -1;
        if (weave.side === 0 || this.time >= weave.until || (weave.side === way && speed >= top)) {
            const lean = 0.5 + 0.5 * min(1, speed / top);
            weave.side = this.rng.nextFloat() < lean ? -way : way;
            weave.until = this.time + max(WEAVE_LEAST, hold * (1 + this.rng.nextFloat()));
        }
        return weave.side;
    }

    /** Whether a ship is on its way into another, and the push that takes it clear, left in `V`, m/s². */
    private keepClear(ship: Ship3, ux: number, uy: number, uz: number): boolean {
        let [ax, ay, az] = [0, 0, 0];
        let found = false;
        for (const other of this.ships) {
            if (other === ship) continue;
            const [dx, dy, dz] = [other.x - ship.x, other.y - ship.y, other.z - ship.z];
            const [vx, vy, vz] = [other.vx - ship.vx, other.vy - ship.vy, other.vz - ship.vz];
            const v2 = vx * vx + vy * vy + vz * vz;
            const horizon = ship.of.design.doctrine.approach.avoidHorizon;
            const need = (ship.of.radius + other.of.radius) * 1.15 + 5;
            if (dx * dx + dy * dy + dz * dz > (need + sqrt(v2) * horizon) ** 2) continue;
            const t = v2 > 1e-6 ? min(horizon, max(0, -(dx * vx + dy * vy + dz * vz) / v2)) : 0;
            let [mx, my, mz] = [dx + vx * t, dy + vy * t, dz + vz * t];
            let miss = sqrt(mx * mx + my * my + mz * mz);
            if (miss >= need) continue;
            if (miss < 1) {
                // Dead on: over the top if it can, to one side if not.
                [mx, my, mz] = this.settings.plane ? [-uy, ux, 0] : [-ship.r[2]!, -ship.r[5]!, -ship.r[8]!];
                miss = 1;
            }
            const urge = ((need - miss) / need) * (1 - 0.5 * (t / horizon));
            const push = 2.5 * urge * this.accelWorld(ship, -mx / miss, -my / miss, -mz / miss);
            ax -= (mx / miss) * push;
            ay -= (my / miss) * push;
            az -= (mz / miss) * push;
            found = true;
        }
        void uz;
        V.x = ax;
        V.y = ay;
        V.z = az;
        return found;
    }

    /** The way a ship points its battery to hit `target`, world, in `V`: its best main gun's lead. */
    private leadFor(ship: Ship3, target: Ship3, ux: number, uy: number, uz: number): void {
        let best = -1;
        for (let i = 0; i < ship.mounts.length; i++) {
            const m = ship.of.mounts[i]!;
            if (!ship.mounts[i]!.working || !m.main) continue;
            if (best < 0 || m.value > ship.of.mounts[best]!.value) best = i;
        }
        const state = best >= 0 ? ship.mounts[best]! : null;
        if (state === null) {
            V.x = ux;
            V.y = uy;
            V.z = uz;
            return;
        }
        const part = state.target === target.id ? state.part : -1;
        this.lead(ship, ship.of.mounts[best]!, target, part);
    }

    /** The time a round takes to where `lead` last pointed. */
    private leadTime = 0;
    private leadRange = 0;

    /** Which way to fire a mount to meet a part of `target` going as it is now, world, in `V`. */
    private lead(ship: Ship3, mount: Mount3, target: Ship3, part: number): void {
        const at = part >= 0 ? target.of.design.modules[part]! : null;
        toWorld(target, at?.x ?? 0, at?.y ?? 0, 0);
        const [tx, ty, tz] = [target.x + V.x, target.y + V.y, target.z + V.z];
        toWorld(ship, mount.x, mount.y, mount.z);
        const [gx, gy, gz] = [V.x, V.y, V.z];
        let [px, py, pz] = [tx - ship.x - gx, ty - ship.y - gy, tz - ship.z - gz];
        this.leadRange = sqrt(px * px + py * py + pz * pz);
        this.leadTime = 0;
        if (mount.gun.type !== GunType.Beam) {
            spinWorld(ship);
            const [vx, vy, vz] = [
                target.vx - ship.vx - (V.y * gz - V.z * gy),
                target.vy - ship.vy - (V.z * gx - V.x * gz),
                target.vz - ship.vz - (V.x * gy - V.y * gx),
            ];
            const speed = mount.gun.muzzleSpeed;
            const a = vx * vx + vy * vy + vz * vz - speed * speed;
            const b = px * vx + py * vy + pz * vz;
            const c = px * px + py * py + pz * pz;
            const d = b * b - a * c;
            const t = d >= 0 && abs(a) > 1e-9 ? max((-b - sqrt(d)) / a, (-b + sqrt(d)) / a) : 0;
            if (t > 0) {
                this.leadTime = t;
                px += vx * t;
                py += vy * t;
                pz += vz * t;
            }
        }
        const l = sqrt(px * px + py * py + pz * pz) || 1;
        V.x = px / l;
        V.y = py / l;
        V.z = pz / l;
    }

    /**
     * Work out which side of itself a ship shows its target: the way most of
     * its battery can bear, as little off the way it pushes hardest as that
     * allows.
     */
    private aspect(ship: Ship3): void {
        const bearing = ship.of.design.thrustBearing;
        const [nx, ny] = [cos(bearing), sin(bearing)];
        const ways: number[][] = [[nx, ny, 0]];
        for (const m of ship.of.mounts) ways.push([m.restX, m.restY, 0]);
        for (const el of this.settings.plane ? [0] : [0, 0.15, 0.35, 0.6, 1, 1.5])
            for (let k = 0; k < 32; k++) ways.push([cos((k / 16) * PI) * cos(el), sin((k / 16) * PI) * cos(el), sin(el)]);
        const all = ship.of.mounts.reduce((sum, m, i) => sum + (m.main && ship.mounts[i]!.working ? m.value : 0), 0);
        const bias = ship.of.design.doctrine.approach.turnBias;
        let top = -Infinity;
        for (const [x, y, z] of ways as [number, number, number][]) {
            let bears = 0;
            ship.of.mounts.forEach((m, i) => {
                if (!ship.mounts[i]!.working) return;
                const share = m.main ? 1 : 0.3;
                if (m.traverse < PI) {
                    const off = angleBetween(m.restX, m.restY, 0, x, y, z);
                    if (off <= max(0.02, m.traverse * 0.7)) bears += share * m.value * (1 - 0.2 * (off / max(0.02, m.traverse)));
                } else {
                    // A turret counts for how clear the sky is about there, so nothing sits on the edge of its arc.
                    let clear = 0;
                    for (const [dy, dz] of [
                        [0, 0.05],
                        [0.12, 0.1],
                        [-0.12, 0.1],
                        [0, 0.2],
                    ] as const) {
                        const c = cos(dy);
                        const s = sin(dy);
                        clear += m.sky[skyAt(x * c - y * s, x * s + y * c, z + dz)]! / 4;
                    }
                    bears += share * m.value * clear;
                }
            });
            const total = (all > 0 ? bears / all : 0) - (bias * angleBetween(nx, ny, 0, x, y, z)) / PI;
            if (total > top + 1e-9) {
                top = total;
                ship.ax = x;
                ship.ay = y;
                ship.az = z;
            }
        }
    }

    // ---- Shooting ----

    private gunnery(ship: Ship3): void {
        const design = ship.of.design;
        ship.charge = min(ship.of.charge, ship.charge + ship.of.generation * DT);
        for (let i = 0; i < ship.mounts.length; i++) {
            const state = ship.mounts[i]!;
            if (!state.working) {
                state.lit = false;
                continue;
            }
            const mount = ship.of.mounts[i]!;
            const gun = mount.gun;
            const turret = design.turrets[i]!;
            const beam = gun.type === GunType.Beam;
            const left = this.integrity(ship, mount.module);
            const rate = max(0, (left - GUN_CUTOUT) / (1 - GUN_CUTOUT));
            state.timer -= DT * (state.lit ? 1 : rate);

            const reachOf = (other: Ship3): number =>
                reachAgainst(gun, other.of.design.radius) * mount.fireRange * max(1, 1.2 * (ship.hold ?? 0));
            let target = state.target >= 0 ? this.ships[state.target]! : null;
            if (
                target !== null &&
                (!target.alive || (state.part >= 0 && this.spent(target, state.part, target.of.design.modules[state.part]!.spec)))
            ) {
                target = target.alive ? target : null;
                state.part = -1;
            }
            if ((!state.lit && (this.tick + i * 7 + ship.id) % LOOK_EVERY === 0) || target === null) {
                const farthest = 1.2 * reachAgainst(gun, 1e3) * mount.fireRange * max(1, 1.2 * (ship.hold ?? 0));
                const focus = ship.order?.kind === "attack" ? ship.order.ship : ship.target;
                let to = this.best(ship, turret.targeting, max(1, turret.reach), farthest, state.target, focus, mount);
                // One that only the hull can point waits for the hull's.
                if (to < 0 && mount.traverse < 0.2) to = ship.target;
                if (to !== state.target) {
                    state.target = to;
                    state.part = -1;
                    state.asked = false;
                }
                target = to >= 0 ? this.ships[to]! : null;
            }

            let wanted = false;
            let error = PI;
            if (target !== null) {
                if (state.part < 0) {
                    const d = sqrt((target.x - ship.x) ** 2 + (target.y - ship.y) ** 2 + (target.z - ship.z) ** 2) || 1;
                    state.part = this.part(
                        target,
                        turret.targeting,
                        (target.x - ship.x) / d,
                        (target.y - ship.y) / d,
                        (target.z - ship.z) / d,
                    );
                }
                this.lead(ship, mount, target, state.part);
                toBody(ship, V.x, V.y, V.z);
                wanted = true;
            } else {
                V.x = mount.restX;
                V.y = mount.restY;
                V.z = 0;
            }
            const [wx, wy, wz] = [V.x, V.y, V.z];
            this.slew(mount, state, wx, wy, wz);
            const range = this.leadRange;
            const flight = this.leadTime;
            if (wanted) error = angleBetween(state.dx, state.dy, state.dz, wx, wy, wz);

            if (state.lit) {
                if (state.timer <= 0) {
                    state.lit = false;
                    state.timer = gun.cycleTime;
                } else this.beam(ship, mount, state, target);
                continue;
            }
            if (!wanted || state.timer > 0 || range > reachOf(target!)) continue;
            const part = state.part >= 0 ? target!.of.prisms.find((p) => p.module === state.part)! : null;
            const size = part !== null ? part.radius : target!.of.radius * 0.3;
            if (error > max(STEADY, (0.6 * size) / range)) continue;
            const volley = gun.bankEnergy > 0 ? gun.barrelCount : 1;
            if (ship.charge < gun.shotEnergy * volley) continue;
            if (ownHullInTheWay(ship.of.prisms, mount.module, mount.turret, mount.x, mount.y, mount.z, state.dx, state.dy, state.dz))
                continue;
            const look = beam ? range : min(range, gun.muzzleSpeed * FRIEND_LOOK);
            if (this.friendInTheWay(ship, mount, state, look)) {
                if (!state.held) this.tally.held[ship.team]!++;
                state.held = true;
                continue;
            }
            state.held = false;
            ship.charge -= gun.shotEnergy * volley;
            if (beam) {
                state.lit = true;
                state.timer = gun.beamOnTime;
                this.beam(ship, mount, state, target);
                continue;
            }
            for (let k = 0; k < volley; k++) {
                const barrel = volley > 1 ? k : state.barrel;
                this.fire(ship, mount, state, barrel, range, flight);
            }
            state.barrel = (state.barrel + 1) % gun.barrelCount;
            state.timer = mount.period;
        }
    }

    /** Turn a barrel towards a way, body frame, held within its cone. */
    private slew(mount: Mount3, state: MountState, wx: number, wy: number, wz: number): void {
        if (mount.traverse < PI) {
            const off = angleBetween(mount.restX, mount.restY, 0, wx, wy, wz);
            if (off > mount.traverse) {
                // The edge of its cone, towards there.
                const along = wx * mount.restX + wy * mount.restY;
                let [px, py, pz] = [wx - along * mount.restX, wy - along * mount.restY, wz];
                const p = sqrt(px * px + py * py + pz * pz);
                if (p < 1e-9) [px, py, pz] = [0, 0, 0];
                else [px, py, pz] = [px / p, py / p, pz / p];
                const [c, s] = [cos(mount.traverse), sin(mount.traverse)];
                [wx, wy, wz] = [mount.restX * c + px * s, mount.restY * c + py * s, pz * s];
            }
        }
        // How fast that way is going round, to keep up with it.
        let [gx, gy, gz] = [0, 0, 0];
        if (state.asked) {
            gx = (state.py * wz - state.pz * wy) / DT;
            gy = (state.pz * wx - state.px * wz) / DT;
            gz = (state.px * wy - state.py * wx) / DT;
            if (gx * gx + gy * gy + gz * gz > 4) gx = gy = gz = 0;
        }
        state.asked = true;
        state.px = wx;
        state.py = wy;
        state.pz = wz;
        let [ex, ey, ez] = [state.dy * wz - state.dz * wy, state.dz * wx - state.dx * wz, state.dx * wy - state.dy * wx];
        const s = sqrt(ex * ex + ey * ey + ez * ez);
        const angle = atan2(s, state.dx * wx + state.dy * wy + state.dz * wz);
        if (s > 1e-12) {
            const rate = min(mount.maxRate, brakingRate(angle, 0.8 * mount.maxAccel, DT)) / s;
            ex *= rate;
            ey *= rate;
            ez *= rate;
        } else ez = angle > 1 ? mount.maxRate : 0;
        let [cx, cy, cz] = [ex + gx - state.wx, ey + gy - state.wy, ez + gz - state.wz];
        const c = sqrt(cx * cx + cy * cy + cz * cz);
        const most = mount.maxAccel * DT;
        if (c > most) {
            cx *= most / c;
            cy *= most / c;
            cz *= most / c;
        }
        state.wx += cx;
        state.wy += cy;
        state.wz += cz;
        const [dx, dy, dz] = [
            state.dx + (state.wy * state.dz - state.wz * state.dy) * DT,
            state.dy + (state.wz * state.dx - state.wx * state.dz) * DT,
            state.dz + (state.wx * state.dy - state.wy * state.dx) * DT,
        ];
        const l = 1 / sqrt(dx * dx + dy * dy + dz * dz);
        state.dx = dx * l;
        state.dy = dy * l;
        state.dz = dz * l;
        if (mount.traverse === 0) {
            // Built into the hull: it points where the hull does.
            state.dx = mount.restX;
            state.dy = mount.restY;
            state.dz = 0;
        }
    }

    private friendInTheWay(ship: Ship3, mount: Mount3, state: MountState, reach: number): boolean {
        toWorld(ship, mount.x, mount.y, mount.z);
        const [ox, oy, oz] = [ship.x + V.x, ship.y + V.y, ship.z + V.z];
        toWorld(ship, state.dx, state.dy, state.dz);
        const [dx, dy, dz] = [V.x, V.y, V.z];
        for (const other of this.ships) {
            if (other === ship || this.hostile(ship, other) || !other.alive) continue;
            const [rx, ry, rz] = [other.x - ox, other.y - oy, other.z - oz];
            const along = rx * dx + ry * dy + rz * dz;
            if (along < 0 || along > reach + other.of.radius) continue;
            if (rx * rx + ry * ry + rz * rz - along * along > other.of.radius * other.of.radius) continue;
            this.cast(other, ox, oy, oz, dx, dy, dz);
            if (crossingCount > 0 && crossings[0]!.enter < reach) return true;
        }
        return false;
    }

    private fire(ship: Ship3, mount: Mount3, state: MountState, barrel: number, range: number, flight: number): void {
        const gun = mount.gun;
        const across = gun.barrelCount > 1 ? (barrel - (gun.barrelCount - 1) / 2) * gun.barrelSpacing : 0;
        const flat = sqrt(state.dx * state.dx + state.dy * state.dy) || 1;
        // From the body frame's muzzle, its barrels side by side level with the deck.
        const mx = mount.x + state.dx * mount.muzzle - (state.dy / flat) * across;
        const my = mount.y + state.dy * mount.muzzle + (state.dx / flat) * across;
        const mz = mount.z + state.dz * mount.muzzle;
        toWorld(ship, mx, my, mz);
        const [rx, ry, rz] = [V.x, V.y, V.z];
        toWorld(ship, state.dx, state.dy, state.dz);
        let [dx, dy, dz] = [V.x, V.y, V.z];
        const scatter = gun.scatter + DAMAGED_SCATTER * (1 - this.integrity(ship, mount.module));
        // Astray both ways across the barrel, or only round in the plane where shots are kept to it.
        const h = sqrt(dx * dx + dy * dy) || 1;
        const side = strayAngle(this.rng, scatter);
        const up = this.settings.plane && this.settings.flatShots ? 0 : strayAngle(this.rng, scatter);
        const [sx, sy] = [-dy / h, dx / h];
        const [ux, uy, uz] = [-dz * sy, dz * sx, dx * sy - dy * sx];
        dx += sx * side + ux * up;
        dy += sy * side + uy * up;
        dz += uz * up;
        const l = 1 / sqrt(dx * dx + dy * dy + dz * dz);
        dx *= l;
        dy *= l;
        dz *= l;
        spinWorld(ship);
        const speed = gun.muzzleSpeed;
        const vx = ship.vx + V.y * rz - V.z * ry + dx * speed;
        const vy = ship.vy + V.z * rx - V.x * rz + dy * speed;
        const vz = ship.vz + V.x * ry - V.y * rx + dz * speed;
        const spec = ship.of.design.modules[mount.module]!.spec;
        const flatShots = this.settings.plane && this.settings.flatShots;
        const at = state.target >= 0 ? this.ships[state.target]! : null;
        const shells =
            firesShells(spec) && at !== null && (flatShots || this.settings.alwaysBurst || this.worthBursting(gun, at, range, flight));
        const shot = this.tally.shots.push({ team: ship.team, range, calibre: gun.calibre, met: "nothing" }) - 1;
        this.addRound(
            ship.x + rx,
            ship.y + ry,
            ship.z + rz,
            vx,
            vy,
            vz,
            gun.roundMass,
            gun.calibre,
            min(ROUND_LIFE, 2 * flight + 4),
            shells ? max(0, flight - mount.muzzle / speed - (spec.fuse ?? DEFAULT_FUSE)) : Infinity,
            ship.id,
            ship.mounts.indexOf(state),
            shot,
        );
        if (this.settings.events) this.note("muzzle", ship.x + rx, ship.y + ry, ship.z + rz, gun.muzzleEnergy);
        const kick = (gun.roundMass + GAS_RECOIL * gun.propellant) * speed;
        this.shove(ship, -dx * kick, -dy * kick, -dz * kick, rx, ry, rz);
    }

    /**
     * Whether a shell does better burst short of a ship than kept whole to
     * strike it, its fragments thrown every way as they are in 3D: whether more
     * of it should land than the chance that all of it does, and a fragment at
     * least.
     */
    private worthBursting(gun: GunStats, at: Ship3, range: number, flight: number): boolean {
        const burst = gun.burst;
        if (burst === null || !(burst.radius > 0)) return false;
        // They meet about half as far from the burst as the cloud has spread by the aim point.
        const met = burst.radius / 2;
        const share = at.of.front / (4 * PI * met * met);
        if (share * burst.fragments < 1) return false;
        // How far over or under it a whole one is likely to pass, scattered and dodged.
        const up = this.settings.plane || !this.settings.dodge ? 0 : at.lift.lift / at.mass;
        const astray = gun.scatter * range + 0.2 * up * flight * flight;
        const deep = at.of.front / (1.2 * at.of.design.radius);
        return share > min(1, deep / (4 * astray));
    }

    /** An impulse on a ship at a point from its middle, world. */
    private shove(ship: Ship3, jx: number, jy: number, jz: number, rx: number, ry: number, rz: number): void {
        ship.vx += jx / ship.mass;
        ship.vy += jy / ship.mass;
        if (!this.settings.plane) ship.vz += jz / ship.mass;
        toBody(ship, ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx);
        this.spin(ship, V.x, V.y, V.z, false);
    }

    private beam(ship: Ship3, mount: Mount3, state: MountState, target: Ship3 | null): void {
        const gun = mount.gun;
        toWorld(ship, mount.x + state.dx * mount.muzzle, mount.y + state.dy * mount.muzzle, mount.z + state.dz * mount.muzzle);
        const [ox, oy, oz] = [ship.x + V.x, ship.y + V.y, ship.z + V.z];
        toWorld(ship, state.dx, state.dy, state.dz);
        const [dx, dy, dz] = [V.x, V.y, V.z];
        const plasma = gun.plasmaReach > 0;
        const length = plasma ? gun.plasmaReach : BEAM_LENGTH;
        const near: { ship: Ship3; at: number }[] = [];
        for (const other of this.ships) {
            if (other === ship) continue;
            const [rx, ry, rz] = [other.x - ox, other.y - oy, other.z - oz];
            const along = rx * dx + ry * dy + rz * dz;
            const r = other.of.radius;
            if (along < -r || along > length + r || rx * rx + ry * ry + rz * rz - along * along > r * r) continue;
            near.push({ ship: other, at: along - r });
        }
        near.sort((a, b) => a.at - b.at || a.ship.id - b.ship.id);
        let share = 1;
        let end = length;
        let met: Ship3 | null = null;
        for (const { ship: other } of near) {
            if (share <= 0.001) break;
            this.cast(other, ox, oy, oz, dx, dy, dz);
            for (let k = 0; k < crossingCount && share > 0.001; k++) {
                const at = crossings[k]!;
                if (at.leave < 0) continue;
                const reach = max(0, at.enter);
                if (reach >= length) break;
                const m = at.module;
                const power = gun.beamPower * share * (plasma ? 1 - reach / length : 1);
                const spent = this.integrity(other, m) <= 0;
                // What is broken lets some of it by, more the more it has shed.
                const whole = other.of.design.modules[m]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG;
                const through = spent ? FLOOR_TRANSPARENCY * min(1, (other.absorbed[m]! / whole - 1) / 4) : 0;
                if (met === null) {
                    met = other;
                    if (this.settings.events && this.tick % 4 === 0)
                        this.note("hit", ox + dx * reach, oy + dy * reach, oz + dz * reach, power * BEAM_ABSORBED_SHARE * DT * 4);
                }
                this.absorb(other, m, power * (1 - through) * BEAM_ABSORBED_SHARE * DT, ship, reach);
                share *= through;
                end = reach;
            }
        }
        if (share > 0.05) end = length;
        this.tally.beamSeconds[ship.team]! += DT;
        if (met !== null && target !== null && met === target) this.tally.beamOnTarget[ship.team]! += DT;
        this.beams.push(ox, oy, oz, ox + dx * end, oy + dy * end, oz + dz * end, gun.calibre, ship.team, plasma ? 1 : 0);
        if (gun.jetThrust > 0) {
            const kick = -gun.jetThrust * DT;
            this.shove(ship, dx * kick, dy * kick, dz * kick, ox - ship.x, oy - ship.y, oz - ship.z);
        }
    }

    /** Every module of a ship along a world line, nearest first, in `crossings`. */
    private cast(ship: Ship3, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): void {
        toBody(ship, ox - ship.x, oy - ship.y, oz - ship.z);
        const [bx, by, bz] = [V.x, V.y, V.z];
        toBody(ship, dx, dy, dz);
        gather(ship.of, bx, by, bz, V.x, V.y, V.z);
    }

    // ---- Rounds ----

    private addRound(
        x: number,
        y: number,
        z: number,
        vx: number,
        vy: number,
        vz: number,
        mass: number,
        calibre: number,
        life: number,
        fuse: number,
        owner: number,
        mount: number,
        shot: number,
    ): void {
        if (this.count === this.size) this.grow();
        const i = this.count++;
        this.px[i] = x;
        this.py[i] = y;
        this.pz[i] = z;
        this.vx[i] = vx;
        this.vy[i] = vy;
        this.vz[i] = vz;
        this.mass[i] = mass;
        this.calibre[i] = calibre;
        this.life[i] = life;
        this.fuse[i] = fuse;
        this.owner[i] = owner;
        this.ownerMount[i] = mount;
        this.shot[i] = shot;
    }

    private grow(): void {
        this.size *= 2;
        const wider = (from: Float64Array): Float64Array<ArrayBuffer> => {
            const to = new Float64Array(this.size);
            to.set(from);
            return to;
        };
        const widerInt = (from: Int32Array): Int32Array<ArrayBuffer> => {
            const to = new Int32Array(this.size);
            to.set(from);
            return to;
        };
        this.px = wider(this.px);
        this.py = wider(this.py);
        this.pz = wider(this.pz);
        this.vx = wider(this.vx);
        this.vy = wider(this.vy);
        this.vz = wider(this.vz);
        this.mass = wider(this.mass);
        this.calibre = wider(this.calibre);
        this.life = wider(this.life);
        this.fuse = wider(this.fuse);
        this.owner = widerInt(this.owner);
        this.ownerMount = widerInt(this.ownerMount);
        this.shot = widerInt(this.shot);
    }

    private remove(i: number): void {
        const last = --this.count;
        for (const of of [this.px, this.py, this.pz, this.vx, this.vy, this.vz, this.mass, this.calibre, this.life, this.fuse])
            of[i] = of[last]!;
        for (const of of [this.owner, this.ownerMount, this.shot]) of[i] = of[last]!;
    }

    private advance(): void {
        // Last to first, so a round put in place of one removed has already been moved.
        for (let i = this.count - 1; i >= 0; i--) {
            this.life[i] = this.life[i]! - DT;
            if (this.life[i]! <= 0) {
                this.remove(i);
                continue;
            }
            const time = min(DT, this.fuse[i]!);
            const gone = this.flight(i, time);
            if (gone) {
                this.remove(i);
                continue;
            }
            this.fuse[i] = this.fuse[i]! - DT;
            if (this.fuse[i]! <= 0) {
                this.burst(i);
                this.remove(i);
            }
        }
    }

    /** Move a round on `time` seconds, through whatever it meets; whether it is spent. */
    private flight(i: number, time: number): boolean {
        for (let skid = 0; skid < 3; skid++) {
            const [vx, vy, vz] = [this.vx[i]!, this.vy[i]!, this.vz[i]!];
            const [x, y, z] = [this.px[i]!, this.py[i]!, this.pz[i]!];
            const speed = sqrt(vx * vx + vy * vy + vz * vz);
            let first: Ship3 | null = null;
            let sooner = Infinity;
            for (const ship of this.ships) {
                if (ship.id === this.owner[i]) continue;
                const [dx, dy, dz] = [ship.x - x, ship.y - y, ship.z - z];
                const near = ship.of.radius + (speed + 200) * time;
                if (dx * dx + dy * dy + dz * dz > near * near) continue;
                this.pathIn(ship, x, y, z, vx, vy, vz, time);
                if (PATH.length <= 0) continue;
                gather(ship.of, PATH.x, PATH.y, PATH.z, PATH.dx, PATH.dy, PATH.dz);
                for (let k = 0; k < crossingCount; k++) {
                    const at = crossings[k]!;
                    if (at.enter < 0 || at.enter >= PATH.length) continue;
                    if (at.enter < sooner) {
                        sooner = at.enter;
                        first = ship;
                    }
                    break;
                }
            }
            if (first === null) {
                this.px[i] = x + vx * time;
                this.py[i] = y + vy * time;
                this.pz[i] = z + vz * time;
                return false;
            }
            const left = this.through(i, first, time);
            if (left < 0) return true;
            if (left === 0) return false;
            time = left;
        }
        return false;
    }

    /** A round's path over a step in a ship's own frame, in `PATH`. */
    private pathIn(ship: Ship3, x: number, y: number, z: number, vx: number, vy: number, vz: number, time: number): void {
        const w = ship.was;
        const [ax, ay, az] = [x - w[9]!, y - w[10]!, z - w[11]!];
        const sx = w[0]! * ax + w[3]! * ay + w[6]! * az;
        const sy = w[1]! * ax + w[4]! * ay + w[7]! * az;
        const sz = w[2]! * ax + w[5]! * ay + w[8]! * az;
        // Where the ship has got to by then: all the way over a whole step.
        const share = time / DT;
        const [cx, cy, cz] = [w[9]! + (ship.x - w[9]!) * share, w[10]! + (ship.y - w[10]!) * share, w[11]! + (ship.z - w[11]!) * share];
        toBody(ship, x + vx * time - cx, y + vy * time - cy, z + vz * time - cz);
        const [dx, dy, dz] = [V.x - sx, V.y - sy, V.z - sz];
        const l = sqrt(dx * dx + dy * dy + dz * dz);
        PATH.x = sx;
        PATH.y = sy;
        PATH.z = sz;
        PATH.length = l;
        PATH.dx = l > 0 ? dx / l : 1;
        PATH.dy = l > 0 ? dy / l : 0;
        PATH.dz = l > 0 ? dz / l : 0;
    }

    /** Take round `i` through what it meets of a ship; the time it has left to go on, 0 for none, or -1 where it stopped. */
    private through(i: number, ship: Ship3, time: number): number {
        const [vx, vy, vz] = [this.vx[i]!, this.vy[i]!, this.vz[i]!];
        this.pathIn(ship, this.px[i]!, this.py[i]!, this.pz[i]!, vx, vy, vz, time);
        const { x, y, z, dx, dy, dz, length } = PATH;
        gather(ship.of, x, y, z, dx, dy, dz);
        const began = length / time;
        let speed = began;
        const mass = this.mass[i]!;
        const shot = this.shot[i]!;
        const shooter = this.ships[this.owner[i]!]!;
        const record = this.tally.shots[shot]!;
        if (record.met === "nothing") record.met = shooter.team === ship.team ? "friend" : ship.alive ? "enemy" : "wreck";
        let [wx, wy, wz] = [dx, dy, dz];
        let stopped = false;
        let skidded = false;
        let where = -1;
        let last = -1;
        let end = 0;
        for (let k = 0; k < crossingCount; k++) {
            const at = crossings[k]!;
            if (at.enter < 0) {
                last = at.module;
                continue;
            }
            if (at.enter >= length) break;
            // The dome on a turret is the turret still.
            if (at.module === last) continue;
            last = at.module;
            if (where < 0) where = at.enter;
            const c = min(1, abs(at.nx * dx + at.ny * dy + at.nz * dz));
            const wall = ship.of.design.modules[at.module]!.stats.wallThickness;
            const hit = strike(mass, this.calibre[i]!, speed, wall, atan2(sqrt(max(0, 1 - c * c)), c));
            this.absorb(ship, at.module, hit.energy, shooter, record.range);
            speed = hit.residualSpeed;
            end = at.enter;
            if (hit.outcome === Terminal.Embed || speed < 1) {
                stopped = true;
                break;
            }
            if (hit.outcome === Terminal.Deflect) {
                const d = 2 * (dx * at.nx + dy * at.ny + dz * at.nz);
                [wx, wy, wz] = [dx - d * at.nx, dy - d * at.ny, dz - d * at.nz];
                skidded = true;
                break;
            }
        }
        // Where it struck, and what that took from it, back in the world.
        toWorld(ship, x + dx * where, y + dy * where, z + dz * where);
        const [rx, ry, rz] = [V.x, V.y, V.z];
        if (this.settings.events) this.note("hit", ship.x + rx, ship.y + ry, ship.z + rz, 0.5 * mass * (began * began - speed * speed));
        const after = stopped ? 0 : speed;
        toWorld(ship, dx * began - wx * after, dy * began - wy * after, dz * began - wz * after);
        this.shove(ship, V.x * mass, V.y * mass, V.z * mass, rx, ry, rz);
        if (stopped) return -1;
        toWorld(ship, dx * began - wx * speed, dy * began - wy * speed, dz * began - wz * speed);
        this.vx[i] = vx - V.x;
        this.vy[i] = vy - V.y;
        this.vz[i] = vz - V.z;
        const to = skidded ? end - 0.01 : length;
        toWorld(ship, x + dx * to, y + dy * to, z + dz * to);
        this.px[i] = ship.x + V.x;
        this.py[i] = ship.y + V.y;
        this.pz[i] = ship.z + V.z;
        return 0;
    }

    /** A shell going off: its fragments every way, or all round in the plane where shots are kept to it. */
    private burst(i: number): void {
        const shooter = this.ships[this.owner[i]!]!;
        const mount = shooter.of.mounts[this.ownerMount[i]!]!;
        const stats = mount.gun.burst;
        if (stats === null) return;
        const spec = shooter.of.design.modules[mount.module]!.spec;
        const speed = spec.burstSpeed ?? DEFAULT_BURST_SPEED;
        const each = (mount.gun.casing * (1 - chargeShare(speed))) / stats.fragments;
        const life = max(0.5, 2 * (spec.fuse ?? DEFAULT_FUSE));
        const flat = this.settings.plane && this.settings.flatShots;
        const turn = this.rng.nextFloat() * 2 * PI;
        for (let k = 0; k < stats.fragments; k++) {
            const z = flat ? 0 : 2 * this.rng.nextFloat() - 1;
            const a = flat ? turn + (k / stats.fragments) * 2 * PI : this.rng.nextFloat() * 2 * PI;
            const h = sqrt(1 - z * z);
            this.addRound(
                this.px[i]!,
                this.py[i]!,
                this.pz[i]!,
                this.vx[i]! + cos(a) * h * speed,
                this.vy[i]! + sin(a) * h * speed,
                this.vz[i]! + z * speed,
                each,
                stats.fragmentWidth,
                life,
                Infinity,
                this.owner[i]!,
                this.ownerMount[i]!,
                this.shot[i]!,
            );
        }
        // `remove(i)` next puts the last fragment in this round's place, which waits a step to move.
        if (this.settings.events) this.note("burst", this.px[i]!, this.py[i]!, this.pz[i]!, each * stats.fragments * speed * speed);
    }

    // ---- Damage ----

    private absorb(ship: Ship3, m: number, energy: number, by: Ship3 | null, range: number): void {
        if (!(energy > 0)) return;
        const before = this.integrity(ship, m);
        ship.absorbed[m] = ship.absorbed[m]! + energy;
        if (by !== null && by.team !== ship.team && ship.alive) {
            this.tally.damage[by.team]! += energy;
            this.tally.damageRange[by.team]! += energy * range;
        }
        const after = this.integrity(ship, m);
        if (after === before) return;
        const steps = 12;
        if (math.floor(after * steps) !== math.floor(before * steps) || after <= 0) ship.looks++;
        const kind = ship.of.design.modules[m]!.spec.kind;
        if (kind !== "core" && kind !== "engine" && !isWeaponMount(kind)) return;
        ship.dirty = true;
        if (kind === "engine") return;
        this.command(ship, by, range);
    }

    /** What a ship still flies and fires with, after a hit on a core or a gun. */
    private command(ship: Ship3, by: Ship3 | null, range: number): void {
        const design = ship.of.design;
        const cores = design.cores.filter((m) => this.integrity(ship, m) > CORE_CUTOUT);
        const [wasAlive, wasArmed] = [ship.alive, ship.armed];
        ship.alive = cores.length > 0;
        ship.armed = false;
        ship.of.mounts.forEach((mount, i) => {
            const reached = design.coveredBy?.[mount.module] ?? null;
            const working =
                ship.alive &&
                this.integrity(ship, mount.module) > GUN_CUTOUT &&
                (reached === null || reached.some((c) => cores.includes(c)));
            ship.mounts[i]!.working = working;
            if (working) ship.armed = true;
        });
        const lost = (how: Loss["how"]): void => {
            this.tally.losses.push({ team: ship.team, ship: ship.id, how, time: this.time, range: by === null ? 0 : range });
        };
        if (wasAlive && !ship.alive) {
            lost("core");
            if (this.settings.events) this.note("dead", ship.x, ship.y, ship.z, ship.mass);
        } else if (wasArmed && !ship.armed) lost("guns");
    }

    /** Fly on with what engines and guns are left. */
    private refit(ship: Ship3): void {
        ship.dirty = false;
        const design = ship.of.design;
        const cores = design.cores.filter((m) => this.integrity(ship, m) > CORE_CUTOUT);
        const share = this.shareOf(ship.of);
        design.engines.forEach((engine, i) => {
            const m = engine.module;
            let left = 1;
            if (m !== undefined) {
                left = max(0, (this.integrity(ship, m) - ENGINE_CUTOUT) / (1 - ENGINE_CUTOUT));
                const reached = design.coveredBy?.[m] ?? null;
                if (reached !== null && !reached.some((c) => cores.includes(c))) left = 0;
            }
            ship.enginesLeft[i] = left;
            ship.lift.most[i] = engine.maxThrust * (engine.escaping ?? 1) * share * left;
        });
        ship.layout.refit(design.engines, ship.enginesLeft);
        ship.lift.refit();
        this.aspect(ship);
    }

    // ---- Hulls meeting ----

    private collide(): void {
        for (let a = 0; a < this.ships.length; a++) {
            for (let b = a + 1; b < this.ships.length; b++) {
                const [one, two] = [this.ships[a]!, this.ships[b]!];
                const [dx, dy, dz] = [two.x - one.x, two.y - one.y, two.z - one.z];
                const reach = one.of.radius + two.of.radius;
                if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
                this.meet(one, two);
            }
        }
    }

    /** Push apart two ships whose modules overlap, at the deepest pair, and break what they meet with. */
    private meet(a: Ship3, b: Ship3): void {
        // b's modules, as a's frame has them.
        const rel = REL;
        for (let r = 0; r < 3; r++)
            for (let c = 0; c < 3; c++) rel[r * 3 + c] = a.r[r]! * b.r[c]! + a.r[3 + r]! * b.r[3 + c]! + a.r[6 + r]! * b.r[6 + c]!;
        toBody(a, b.x - a.x, b.y - a.y, b.z - a.z);
        const [ox, oy, oz] = [V.x, V.y, V.z];
        let depth = 0;
        let [mx, my, mz, nx, ny, nz] = [0, 0, 0, 0, 0, 0];
        for (const q of b.of.prisms) {
            const x = ox + rel[0]! * q.x + rel[1]! * q.y + rel[2]! * q.z;
            const y = oy + rel[3]! * q.x + rel[4]! * q.y + rel[5]! * q.z;
            const z = oz + rel[6]! * q.x + rel[7]! * q.y + rel[8]! * q.z;
            if (x * x + y * y + z * z > (a.of.radius + q.radius) ** 2) continue;
            for (const p of a.of.prisms) {
                const [dx, dy, dz] = [x - p.x, y - p.y, z - p.z];
                if (dx * dx + dy * dy + dz * dz > (p.radius + q.radius) ** 2) continue;
                const d = boxes(p, q, dx, dy, dz, rel);
                if (d <= depth) continue;
                depth = d;
                [nx, ny, nz] = [AXIS.x, AXIS.y, AXIS.z];
                // About where they meet: between them, weighed by which is smaller.
                const w = p.radius / (p.radius + q.radius);
                [mx, my, mz] = [p.x + dx * w, p.y + dy * w, p.z + dz * w];
            }
        }
        if (depth <= 0) return;
        toWorld(a, nx, ny, nz);
        [nx, ny, nz] = [V.x, V.y, V.z];
        if (this.settings.plane) {
            nz = 0;
            const l = sqrt(nx * nx + ny * ny);
            if (l < 1e-6) return;
            nx /= l;
            ny /= l;
        }
        toWorld(a, mx, my, mz);
        const [rx, ry, rz] = [V.x, V.y, V.z];
        const [px, py, pz] = [a.x + rx, a.y + ry, a.z + rz];
        const [sx, sy, sz] = [px - b.x, py - b.y, pz - b.z];
        const share = a.mass / (a.mass + b.mass);
        a.x -= nx * depth * (1 - share);
        a.y -= ny * depth * (1 - share);
        a.z -= nz * depth * (1 - share);
        b.x += nx * depth * share;
        b.y += ny * depth * share;
        b.z += nz * depth * share;
        spinWorld(a);
        const [ax, ay, az] = [a.vx + V.y * rz - V.z * ry, a.vy + V.z * rx - V.x * rz, a.vz + V.x * ry - V.y * rx];
        spinWorld(b);
        const [bx, by, bz] = [b.vx + V.y * sz - V.z * sy, b.vy + V.z * sx - V.x * sz, b.vz + V.x * sy - V.y * sx];
        const closing = (ax - bx) * nx + (ay - by) * ny + (az - bz) * nz;
        const pair = a.id * 4096 + b.id;
        const met = this.touched.get(pair) ?? -Infinity;
        this.touched.set(pair, this.time);
        if (closing <= 0) return;
        const inverse = 1 / a.mass + 1 / b.mass + this.give(a, rx, ry, rz, nx, ny, nz) + this.give(b, sx, sy, sz, nx, ny, nz);
        const j = ((1 + RESTITUTION) * closing) / inverse;
        this.shove(a, -nx * j, -ny * j, -nz * j, rx, ry, rz);
        this.shove(b, nx * j, ny * j, nz * j, sx, sy, sz);
        const lost = (0.5 * (1 - RESTITUTION * RESTITUTION) * closing * closing) / inverse;
        this.crush(a, px, py, pz, lost / 2);
        this.crush(b, px, py, pz, lost / 2);
        if (this.time - met > 1) {
            this.tally.bumps++;
            if (a.team === b.team) this.tally.friendlyBumps++;
            if (this.settings.events) this.note("bump", px, py, pz, lost);
        }
    }

    /** How readily a point of a ship gives along a way by its turning, 1/kg. */
    private give(ship: Ship3, rx: number, ry: number, rz: number, nx: number, ny: number, nz: number): number {
        toBody(ship, ry * nz - rz * ny, rz * nx - rx * nz, rx * ny - ry * nx);
        const o = ship.of;
        if (this.settings.plane) return (V.z * V.z) / o.izz;
        const det = o.ixx * o.iyy - o.ixy * o.ixy;
        return (o.iyy * V.x * V.x + o.ixx * V.y * V.y - 2 * o.ixy * V.x * V.y) / det + (V.z * V.z) / o.izz;
    }

    /** Spend a crash's energy on the modules nearest where it happened. */
    private crush(ship: Ship3, x: number, y: number, z: number, energy: number): void {
        toBody(ship, x - ship.x, y - ship.y, z - ship.z);
        const [bx, by, bz] = [V.x, V.y, V.z];
        const near = ship.of.design.modules
            .map((m, i) => ({ i, d: (m.x - bx) ** 2 + (m.y - by) ** 2 + bz * bz }))
            .sort((p, q) => p.d - q.d || p.i - q.i);
        for (const { i } of near) {
            if (!(energy > 0)) return;
            const whole = ship.of.design.modules[i]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG;
            const take = min(energy, whole);
            this.absorb(ship, i, take, null, 0);
            energy -= take;
        }
    }

    private note(kind: Event3["kind"], x: number, y: number, z: number, energy: number): void {
        this.events.push({ kind, x, y, z, energy });
    }
}

// ---- Turning things ----

/** A ship's matrix from its quaternion. */
function matrix(s: Ship3): void {
    const { qw: w, qx: x, qy: y, qz: z, r } = s;
    r[0] = 1 - 2 * (y * y + z * z);
    r[1] = 2 * (x * y - w * z);
    r[2] = 2 * (x * z + w * y);
    r[3] = 2 * (x * y + w * z);
    r[4] = 1 - 2 * (x * x + z * z);
    r[5] = 2 * (y * z - w * x);
    r[6] = 2 * (x * z - w * y);
    r[7] = 2 * (y * z + w * x);
    r[8] = 1 - 2 * (x * x + y * y);
}

/** A way in the world as a ship has it, in `V`. */
function toBody(s: Ship3, x: number, y: number, z: number): void {
    const r = s.r;
    V.x = r[0]! * x + r[3]! * y + r[6]! * z;
    V.y = r[1]! * x + r[4]! * y + r[7]! * z;
    V.z = r[2]! * x + r[5]! * y + r[8]! * z;
}

/** And back. */
function toWorld(s: Ship3, x: number, y: number, z: number): void {
    const r = s.r;
    V.x = r[0]! * x + r[1]! * y + r[2]! * z;
    V.y = r[3]! * x + r[4]! * y + r[5]! * z;
    V.z = r[6]! * x + r[7]! * y + r[8]! * z;
}

/** A ship's angular velocity in the world, in `V`. */
function spinWorld(s: Ship3): void {
    toWorld(s, s.wx, s.wy, s.wz);
}

function angleBetween(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
    const [cx, cy, cz] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    return atan2(sqrt(cx * cx + cy * cy + cz * cz), ax * bx + ay * by + az * bz);
}

const PATH = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, length: 0 };
const REL = new Float64Array(9);
const AXIS = { x: 0, y: 0, z: 0 };

/** Every module along a line in a ship's frame, nearest first, in `crossings`. */
function gather(of: Design3, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): void {
    crossingCount = 0;
    for (const p of of.prisms) {
        if (!cross(p, ox, oy, oz, dx, dy, dz) || CROSSING.leave < 0) continue;
        let k = crossingCount++;
        const spare = (crossings[k] ??= { enter: 0, leave: 0, module: 0, nx: 0, ny: 0, nz: 0 });
        for (; k > 0 && crossings[k - 1]!.enter > CROSSING.enter; k--) crossings[k] = crossings[k - 1]!;
        crossings[k] = spare;
        spare.enter = CROSSING.enter;
        spare.leave = CROSSING.leave;
        spare.module = p.module;
        spare.nx = CROSSING.nx;
        spare.ny = CROSSING.ny;
        spare.nz = CROSSING.nz;
    }
}

const A_AXES = new Float64Array(9);
const B_AXES = new Float64Array(9);

/**
 * How deep two modules' boxes overlap, and along what, in `AXIS`, pointing
 * from the first to the second; 0 where they do not. `d` is from the first's
 * middle to the second's in the first ship's frame, and `rel` turns the
 * second's frame into it.
 */
function boxes(p: Design3["prisms"][number], q: Design3["prisms"][number], dx: number, dy: number, dz: number, rel: Float64Array): number {
    const a = A_AXES;
    const b = B_AXES;
    a.set([p.c, p.s, 0, -p.s, p.c, 0, 0, 0, 1]);
    for (let k = 0; k < 3; k++) {
        const [x, y, z] = k === 0 ? [q.c, q.s, 0] : k === 1 ? [-q.s, q.c, 0] : [0, 0, 1];
        for (let r = 0; r < 3; r++) b[k * 3 + r] = rel[r * 3]! * x + rel[r * 3 + 1]! * y + rel[r * 3 + 2]! * z;
    }
    const ha = [p.hx, p.hy, (p.zMax - p.zMin) / 2];
    const hb = [q.hx, q.hy, (q.zMax - q.zMin) / 2];
    let least = Infinity;
    const test = (x: number, y: number, z: number): boolean => {
        const l = sqrt(x * x + y * y + z * z);
        if (l < 1e-6) return true;
        x /= l;
        y /= l;
        z /= l;
        let r = 0;
        for (let k = 0; k < 3; k++) {
            r += ha[k]! * abs(a[k * 3]! * x + a[k * 3 + 1]! * y + a[k * 3 + 2]! * z);
            r += hb[k]! * abs(b[k * 3]! * x + b[k * 3 + 1]! * y + b[k * 3 + 2]! * z);
        }
        const along = dx * x + dy * y + dz * z;
        const over = r - abs(along);
        if (over <= 0) return false;
        if (over < least) {
            least = over;
            const way = along >= 0 ? 1 : -1;
            AXIS.x = x * way;
            AXIS.y = y * way;
            AXIS.z = z * way;
        }
        return true;
    };
    for (let k = 0; k < 9; k += 3) if (!test(a[k]!, a[k + 1]!, a[k + 2]!) || !test(b[k]!, b[k + 1]!, b[k + 2]!)) return 0;
    for (let i = 0; i < 9; i += 3)
        for (let j = 0; j < 9; j += 3)
            if (
                !test(
                    a[i + 1]! * b[j + 2]! - a[i + 2]! * b[j + 1]!,
                    a[i + 2]! * b[j]! - a[i]! * b[j + 2]!,
                    a[i]! * b[j + 1]! - a[i + 1]! * b[j]!,
                )
            )
                return 0;
    return least;
}
