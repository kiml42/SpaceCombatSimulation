import { GunType } from "../sim/modules.js";
import {
    boxAngle,
    domeRadius,
    firingPeriod,
    isHullMount,
    math,
    moduleOutline,
    mountTraverse,
    type GunStats,
    type ModuleSpec,
    type ShipDesign,
} from "../sim/index.js";

/**
 * SPIKE, not part of the game: a stock ship design read as a solid in 3D. The
 * deck plan is given its existing depth, centred on the mid-plane, with
 * turrets standing on top, and each engine can also push up and down.
 */

const { abs, atan2, cos, max, min, PI, sin, sqrt, TAU } = math;

/** A module, or the dome on one, as a convex outline stood up between two heights. */
export interface Prism {
    readonly module: number;
    /** The dome on a turret, rather than the block it stands on. */
    readonly dome: boolean;
    /** Outward normals and offsets of its sides, body frame: inside where nx·x + ny·y <= d. */
    readonly sides: Float64Array;
    readonly zMin: number;
    readonly zMax: number;
    /** Its middle and the sphere round it. */
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly radius: number;
    /** The box round it, for hulls meeting: half sizes along, across and up, and the way it is laid. */
    readonly hx: number;
    readonly hy: number;
    readonly c: number;
    readonly s: number;
}

export interface Mount3 {
    readonly module: number;
    readonly turret: boolean;
    readonly gun: GunStats;
    /** What the barrel turns about, body frame. */
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Where it points at rest. */
    readonly restX: number;
    readonly restY: number;
    /** How far it may train from rest, radians, any way round; PI for a turret. */
    readonly traverse: number;
    readonly muzzle: number;
    readonly maxRate: number;
    readonly maxAccel: number;
    readonly main: boolean;
    /** How far out it fires, as a multiple of how far a shot is worth taking. */
    readonly fireRange: number;
    /** Power it lands, W: what its bearing on the target is worth. */
    readonly value: number;
    /** Seconds from one shot to the next. */
    readonly period: number;
    /** Which ways its own ship is out of the way, `SKY_AZ` × `SKY_EL`. */
    readonly sky: Uint8Array;
}

export interface Design3 {
    readonly design: ShipDesign;
    readonly prisms: readonly Prism[];
    /** The sphere round all of it. */
    readonly radius: number;
    /** About how much of it is seen edge on, m²: its size across by how deep its modules are. */
    readonly front: number;
    /** Inertia tensor: about x, y, z, and the xy product (it is symmetrical above and below). */
    readonly ixx: number;
    readonly iyy: number;
    readonly izz: number;
    readonly ixy: number;
    readonly mounts: readonly Mount3[];
    /** No vertical push of its own can roll or pitch it, so it is given a stand-in torque, N·m. */
    readonly standInRoll: number;
    readonly standInPitch: number;
    /** The share of its engines' thrust up and down that lifts it as hard as it can push sideways. */
    readonly sideways: number;
    readonly generation: number;
    readonly charge: number;
}

export const SKY_AZ = 48;
export const SKY_EL = 25;

/** Where a direction is in a mount's `sky`. */
export function skyAt(dx: number, dy: number, dz: number): number {
    const az = atan2(dy, dx);
    const el = atan2(dz, sqrt(dx * dx + dy * dy));
    const a = math.floor(((az + PI) / TAU) * SKY_AZ) % SKY_AZ;
    const e = min(SKY_EL - 1, math.floor(((el + PI / 2) / PI) * SKY_EL));
    return e * SKY_AZ + a;
}

/** Where a turret's barrels stand up a dome, in its radii, as the 3D view draws it. */
export const BARREL_ON_DOME = 0.55;
/** How high a capital ship's turret lifts its barrels over the deck at least, as the 3D view draws it. */
const DECK = 3;

export const isTurret = (spec: ModuleSpec): boolean => spec.kind === "turret" || spec.kind === "beamTurret";

/** How high the bottom of a turret's dome is over the mid-plane. */
export function domeBase(design: ShipDesign, m: number): number {
    const module = design.modules[m]!;
    const half = module.stats.thickness / 2;
    return design.fighter ? half : max(half, DECK - domeRadius(module.spec) * BARREL_ON_DOME);
}

function prismOf(module: number, points: readonly number[], zMin: number, zMax: number, angle: number, dome = false): Prism {
    const n = points.length / 2;
    let x = 0;
    let y = 0;
    for (let k = 0; k < n; k++) {
        x += points[2 * k]! / n;
        y += points[2 * k + 1]! / n;
    }
    const sides: number[] = [];
    const [c, s] = [cos(angle), sin(angle)];
    let [hx, hy, radius] = [0, 0, 0];
    for (let k = 0; k < n; k++) {
        const j = (k + 1) % n;
        const [ax, ay, bx, by] = [points[2 * k]!, points[2 * k + 1]!, points[2 * j]!, points[2 * j + 1]!];
        const l = sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
        if (l > 1e-9) {
            const nx = (by - ay) / l;
            const ny = -(bx - ax) / l;
            sides.push(nx, ny, nx * ax + ny * ay);
        }
        const [dx, dy] = [ax - x, ay - y];
        hx = max(hx, abs(dx * c + dy * s));
        hy = max(hy, abs(dy * c - dx * s));
        radius = max(radius, dx * dx + dy * dy);
    }
    const h = (zMax - zMin) / 2;
    return {
        module,
        dome,
        sides: Float64Array.from(sides),
        zMin,
        zMax,
        x,
        y,
        z: (zMin + zMax) / 2,
        radius: sqrt(radius + h * h),
        hx,
        hy,
        c,
        s,
    };
}

/** Where a ray crosses a prism, or nothing. `enter` is negative for one that starts inside. */
export const CROSSING = { enter: 0, leave: 0, nx: 0, ny: 0, nz: 0 };

/** Whether the line from `(ox, oy, oz)` along unit `(dx, dy, dz)` meets `p`; where is left in `CROSSING`. */
export function cross(p: Prism, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): boolean {
    const [rx, ry, rz] = [p.x - ox, p.y - oy, p.z - oz];
    const along = rx * dx + ry * dy + rz * dz;
    if (rx * rx + ry * ry + rz * rz - along * along > p.radius * p.radius) return false;
    let enter = -Infinity;
    let leave = Infinity;
    let [nx, ny, nz] = [0, 0, 0];
    if (abs(dz) < 1e-12) {
        if (oz < p.zMin || oz > p.zMax) return false;
    } else {
        const up = dz > 0;
        enter = ((up ? p.zMin : p.zMax) - oz) / dz;
        leave = ((up ? p.zMax : p.zMin) - oz) / dz;
        nz = up ? -1 : 1;
    }
    const sides = p.sides;
    for (let k = 0; k < sides.length; k += 3) {
        const sx = sides[k]!;
        const sy = sides[k + 1]!;
        const towards = sx * dx + sy * dy;
        const gap = sides[k + 2]! - sx * ox - sy * oy;
        if (abs(towards) < 1e-12) {
            if (gap < 0) return false;
            continue;
        }
        const t = gap / towards;
        if (towards < 0) {
            if (t > enter) {
                enter = t;
                nx = sx;
                ny = sy;
                nz = 0;
            }
        } else if (t < leave) leave = t;
        if (enter > leave) return false;
    }
    if (enter > leave) return false;
    CROSSING.enter = enter;
    CROSSING.leave = leave;
    CROSSING.nx = nx;
    CROSSING.ny = ny;
    CROSSING.nz = nz;
    return true;
}

/** Whether any of a ship is along a gun's line, body frame, but the gun itself: `own`, less the block a turret stands on. */
export function ownHullInTheWay(
    prisms: readonly Prism[],
    own: number,
    turret: boolean,
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
): boolean {
    for (const p of prisms) {
        if ((p.module === own && (p.dome || !turret)) || !cross(p, ox, oy, oz, dx, dy, dz)) continue;
        if (CROSSING.leave > 0) return true;
    }
    return false;
}

const cache = new WeakMap<ShipDesign, Design3>();

export function design3(design: ShipDesign): Design3 {
    let made = cache.get(design);
    if (made === undefined) cache.set(design, (made = make(design)));
    return made;
}

function make(design: ShipDesign): Design3 {
    const prisms: Prism[] = [];
    let [ixx, iyy, ixy, generation, charge] = [0, 0, 0, 0, 0];
    const points: number[] = [];
    design.modules.forEach((m, i) => {
        const half = m.stats.thickness / 2;
        const count = moduleOutline(m.spec, points);
        for (let k = 0; k < count; k++) {
            points[2 * k] = points[2 * k]! - design.centreOfMassX;
            points[2 * k + 1] = points[2 * k + 1]! - design.centreOfMassY;
        }
        const angle = boxAngle(m.spec);
        const body = prismOf(i, points, -half, half, angle);
        prisms.push(body);
        if (isTurret(m.spec)) {
            const r = domeRadius(m.spec);
            const base = domeBase(design, i);
            const round: number[] = [];
            for (let k = 0; k < 8; k++) round.push(body.x + cos(((k + 0.5) / 8) * TAU) * r, body.y + sin(((k + 0.5) / 8) * TAU) * r);
            prisms.push(prismOf(i, round, half, base + r * 0.9, angle, true));
        }
        // Each module a solid box as big as it is: about its length, across it, then turned into the ship's frame.
        const mass = m.stats.mass;
        const t2 = 4 * half * half;
        const along = (mass * (4 * body.hy * body.hy + t2)) / 12;
        const across = (mass * (4 * body.hx * body.hx + t2)) / 12;
        const [c, s] = [body.c, body.s];
        ixx += along * c * c + across * s * s + mass * m.y * m.y;
        iyy += along * s * s + across * c * c + mass * m.x * m.x;
        ixy += (along - across) * c * s - mass * m.x * m.y;
        generation += m.stats.generation;
        charge += m.stats.charge;
    });
    let radius = 0;
    for (const p of prisms) radius = max(radius, sqrt(p.x * p.x + p.y * p.y + p.z * p.z) + p.radius);

    const mounts = design.turrets.map((t): Mount3 => {
        const spec = design.modules[t.module]!.spec;
        const z = isTurret(spec) ? domeBase(design, t.module) + domeRadius(spec) * BARREL_ON_DOME : 0;
        const rest = t.mount.restBearing ?? 0;
        const [restX, restY] = [cos(rest), sin(rest)];
        const traverse = isHullMount(spec.kind) ? min(mountTraverse(spec), PI) : PI;
        const sky = new Uint8Array(SKY_AZ * SKY_EL);
        for (let e = 0; e < SKY_EL; e++) {
            const el = ((e + 0.5) / SKY_EL - 0.5) * PI;
            for (let a = 0; a < SKY_AZ; a++) {
                const az = ((a + 0.5) / SKY_AZ) * TAU - PI;
                const [dx, dy, dz] = [cos(az) * cos(el), sin(az) * cos(el), sin(el)];
                sky[e * SKY_AZ + a] = ownHullInTheWay(prisms, t.module, isTurret(spec), t.mount.x, t.mount.y, z, dx, dy, dz) ? 0 : 1;
            }
        }
        const gun = t.gun;
        const period = firingPeriod(gun);
        const beam = gun.type === GunType.Beam;
        return {
            module: t.module,
            turret: isTurret(spec),
            gun,
            x: t.mount.x,
            y: t.mount.y,
            z,
            restX,
            restY,
            traverse,
            muzzle: t.mount.muzzleOffset ?? 0,
            maxRate: t.mount.maxRate,
            maxAccel: min(1e4, t.mount.maxAccel),
            main: t.main,
            fireRange: t.targeting.fireRange,
            value: beam ? (gun.beamPower * gun.beamOnTime) / period : gun.muzzleEnergy / period,
            period,
            sky,
        };
    });

    // A layout whose engines are all in a line can lift, but not roll about that line.
    let [sx, sy, sxy] = [0, 0, 0];
    const n = design.engines.length;
    const mx = design.engines.reduce((sum, e) => sum + e.x, 0) / (n || 1);
    const my = design.engines.reduce((sum, e) => sum + e.y, 0) / (n || 1);
    for (const e of design.engines) {
        sx += (e.x - mx) * (e.x - mx);
        sy += (e.y - my) * (e.y - my);
        sxy += (e.x - mx) * (e.y - my);
    }
    const flat = n === 0 || sx * sy - sxy * sxy <= 1e-6 * (sx + sy) * (sx + sy);
    const yaw = design.engineLayout.maxTorque(1) / design.inertia;
    const standIn = max(0.02, STAND_IN * yaw);
    const deep = design.modules.reduce((sum, m) => sum + m.stats.thickness * m.stats.mass, 0) / design.mass;
    const made: Design3 = {
        design,
        prisms,
        radius,
        front: 1.2 * design.radius * deep,
        ixx,
        iyy,
        izz: design.inertia,
        ixy,
        mounts,
        standInRoll: flat && sx >= sy ? standIn * ixx : 0,
        standInPitch: flat && sy >= sx ? standIn * iyy : 0,
        sideways: 1,
        generation,
        charge,
    };
    const lift = new Lift(
        made,
        Float64Array.from(design.engines, (e) => e.maxThrust * (e.escaping ?? 1)),
    ).lift;
    const [nx, ny] = [cos(design.thrustBearing), sin(design.thrustBearing)];
    const side = min(design.engineLayout.maxThrustAlong(-ny, nx), design.engineLayout.maxThrustAlong(ny, -nx));
    return { ...made, sideways: lift > 0 ? min(1, side / lift) : 1 };
}

/** How hard a stand-in torque turns a ship, as a share of how hard it yaws. */
const STAND_IN = 0.25;

/**
 * What a ship's engines can do pushing up and down: throttles, -1 to 1, that
 * lift it without turning it, roll it without lifting it, and so on, each as
 * hard as the layout goes. Worked out again as engines are lost.
 */
export class Lift {
    readonly up: Float64Array;
    readonly roll: Float64Array;
    readonly pitch: Float64Array;
    /** What each of those makes, N and N·m. */
    lift = 0;
    rollTorque = 0;
    pitchTorque = 0;

    constructor(
        private readonly of: Design3,
        /** Most each engine pushes up or down, N. */
        readonly most: Float64Array,
    ) {
        const n = of.design.engines.length;
        this.up = new Float64Array(n);
        this.roll = new Float64Array(n);
        this.pitch = new Float64Array(n);
        this.refit();
    }

    refit(): void {
        this.lift = this.fill(0, this.up);
        this.rollTorque = this.of.standInRoll > 0 ? 0 : this.fill(1, this.roll);
        this.pitchTorque = this.of.standInPitch > 0 ? 0 : this.fill(2, this.pitch);
    }

    /**
     * Fills `out` with the throttles that make the most of `row` (lift, roll or
     * pitch) and none of the others: up the least-effort way until an engine is
     * flat out, then on with the rest, until they can do no more alone.
     */
    private fill(row: number, out: Float64Array): number {
        const engines = this.of.design.engines;
        const n = engines.length;
        out.fill(0);
        const held = [true, !(this.of.standInRoll > 0), !(this.of.standInPitch > 0)];
        const free = Array.from(this.most, (most) => most > 0);
        const column = (i: number, r: number): number => (r === 0 ? 1 : r === 1 ? engines[i]!.y : -engines[i]!.x) * this.most[i]!;
        const m = new Float64Array(12);
        let made = 0;
        for (let pass = 0; pass <= n; pass++) {
            m.fill(0);
            for (let r = 0; r < 3; r++) {
                if (!held[r]) {
                    m[r * 4 + r] = 1;
                    continue;
                }
                for (let c = 0; c < 3; c++) {
                    if (!held[c]) continue;
                    let sum = 0;
                    for (let i = 0; i < n; i++) if (free[i]) sum += column(i, r) * column(i, c);
                    m[r * 4 + c] = sum;
                }
                m[r * 4 + 3] = r === row ? 1 : 0;
            }
            if (!solve3(m)) break;
            let step = Infinity;
            let next = -1;
            for (let i = 0; i < n; i++) {
                if (!free[i]) continue;
                const du = column(i, 0) * m[3]! + column(i, 1) * m[7]! * (held[1] ? 1 : 0) + column(i, 2) * m[11]! * (held[2] ? 1 : 0);
                if (abs(du) < 1e-300) continue;
                const room = ((du > 0 ? 1 : -1) - out[i]!) / du;
                if (room < step) {
                    step = room;
                    next = i;
                }
            }
            if (next < 0 || !(step >= 0)) break;
            for (let i = 0; i < n; i++) {
                if (!free[i]) continue;
                const du = column(i, 0) * m[3]! + column(i, 1) * m[7]! * (held[1] ? 1 : 0) + column(i, 2) * m[11]! * (held[2] ? 1 : 0);
                out[i] = out[i]! + du * step;
            }
            made += step;
            free[next] = false;
        }
        return made;
    }
}

/** Solve a 3 by 3 with its right side as a fourth column, left there; false where it has no one answer. */
function solve3(m: Float64Array): boolean {
    // Scaled first, since a lift and a torque are nothing like the same size.
    const scale = [0, 1, 2].map((r) => (m[r * 5]! > 0 ? 1 / sqrt(m[r * 5]!) : 0));
    if (scale.some((s) => s === 0)) return false;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m[r * 4 + c] = m[r * 4 + c]! * scale[r]! * scale[c]!;
    for (let r = 0; r < 3; r++) m[r * 4 + 3] = m[r * 4 + 3]! * scale[r]!;
    for (let k = 0; k < 3; k++) {
        let p = k;
        for (let r = k + 1; r < 3; r++) if (abs(m[r * 4 + k]!) > abs(m[p * 4 + k]!)) p = r;
        if (abs(m[p * 4 + k]!) < 1e-6) return false;
        for (let c = 0; c < 4; c++) {
            const t = m[k * 4 + c]!;
            m[k * 4 + c] = m[p * 4 + c]!;
            m[p * 4 + c] = t;
        }
        for (let r = 0; r < 3; r++) {
            if (r === k) continue;
            const f = m[r * 4 + k]! / m[k * 4 + k]!;
            for (let c = k; c < 4; c++) m[r * 4 + c] = m[r * 4 + c]! - f * m[k * 4 + c]!;
        }
    }
    for (let r = 0; r < 3; r++) m[r * 4 + 3] = (m[r * 4 + 3]! / m[r * 5]!) * scale[r]!;
    return true;
}
