import { sameClaws } from "./clawPose.js";
import { Snapshot, type ShipView } from "../sim/index.js";
import { Flashes } from "./flashes.js";
import type { Light } from "./light.js";

/**
 * A battle seen from a frame of its own: a picture turned and moved whole, so
 * that a ship at any angle can be drawn, or edited, square on. DOM-free, so it
 * is unit-tested.
 */

/** Where a frame lies in the world: its origin, and how far it is turned anticlockwise, radians. */
export interface Frame {
    readonly x: number;
    readonly y: number;
    readonly angle: number;
}

export interface Point {
    x: number;
    y: number;
}

/** A point of the world, in `frame`. */
export function toFrame(frame: Frame, x: number, y: number): Point {
    return turned(frame, x - frame.x, y - frame.y);
}

/** A point in `frame`, in the world. */
export function fromFrame(frame: Frame, x: number, y: number): Point {
    const at = turned({ ...frame, angle: -frame.angle }, x, y);
    return { x: frame.x + at.x, y: frame.y + at.y };
}

/** A direction or velocity in the world, in `frame`. */
export function turned(frame: Frame, x: number, y: number): Point {
    const c = Math.cos(frame.angle);
    const s = Math.sin(frame.angle);
    return { x: x * c + y * s, y: y * c - x * s };
}

/** The same light on a battle seen from `frame`. */
export function lightIn(frame: Frame, light: Light): Light {
    return { ...light, from: light.from - frame.angle };
}

type Keys<T> = { [K in keyof T]-?: NonNullable<T[K]> extends number ? K : never }[keyof T];
/** Pairs of a ship's figures that are a place in the world. */
const PLACES: readonly (readonly [Keys<ShipView>, Keys<ShipView>])[] = [
    ["x", "y"],
    ["viaX", "viaY"],
    ["destX", "destY"],
    ["avoidX", "avoidY"],
    ["routeX", "routeY"],
    ["routeAroundX", "routeAroundY"],
];
/** Pairs that are a velocity or an acceleration. */
const WAYS: readonly (readonly [Keys<ShipView>, Keys<ShipView>])[] = [
    ["vx", "vy"],
    ["pilotAx", "pilotAy"],
    ["clearAx", "clearAy"],
    ["holdAx", "holdAy"],
    ["evadeAx", "evadeAy"],
];
const BEARINGS: readonly Keys<ShipView>[] = ["angle", "heading", "helm"];

/** `ship` as seen from `frame`: what is in its hull's own frame, as its robots and scars are, is shared with it. */
export function shipIn(frame: Frame, ship: ShipView): ShipView {
    const out: ShipView = { ...ship };
    sameClaws(out, ship);
    const pair = (fields: typeof PLACES, move: typeof toFrame): void => {
        for (const [x, y] of fields) {
            const px = ship[x];
            const py = ship[y];
            if (px === undefined || py === undefined) continue;
            const at = move(frame, px, py);
            out[x] = at.x;
            out[y] = at.y;
        }
    };
    pair(PLACES, toFrame);
    pair(WAYS, turned);
    for (const each of BEARINGS) if (ship[each] !== undefined) out[each] = ship[each] - frame.angle;
    out.turretBearings = ship.turretBearings.map((bearing) => bearing - frame.angle);
    if (ship.turretAim !== undefined) out.turretAim = ship.turretAim.map((bearing) => bearing - frame.angle);
    // Four numbers a cone, the first the bearing it is about.
    if (ship.warheadCones !== undefined) out.warheadCones = ship.warheadCones.map((n, k) => (k % 4 === 0 ? n - frame.angle : n));
    if (ship.leap !== undefined) out.leap = { ...ship.leap, ...toFrame(frame, ship.leap.x, ship.leap.y) };
    return out;
}

/** The first `count` of the points or directions in `xs` and `ys`, moved. */
function pairs(
    frame: Frame,
    xs: Float64Array,
    ys: Float64Array,
    count: number,
    move: typeof toFrame,
): [Float64Array<ArrayBuffer>, Float64Array<ArrayBuffer>] {
    const outX = new Float64Array(count);
    const outY = new Float64Array(count);
    for (let i = 0; i < count; i++) {
        const at = move(frame, xs[i]!, ys[i]!);
        outX[i] = at.x;
        outY[i] = at.y;
    }
    return [outX, outY];
}

/** What `seen` shows, as seen from `frame`: a picture of its own, sharing what does not turn. Its hits are left out, being flashes by then. */
export function snapshotIn(frame: Frame, seen: Snapshot): Snapshot {
    const out = Object.assign(new Snapshot(), seen);
    out.ships = seen.ships.slice(0, seen.shipCount).map((ship) => shipIn(frame, ship));
    out.wells = seen.wells.map((well) => {
        const way = turned(frame, well.vx ?? 0, well.vy ?? 0);
        return { ...well, ...toFrame(frame, well.x, well.y), vx: way.x, vy: way.y };
    });
    if (seen.probe !== null) {
        const way = turned(frame, seen.probe.vx, seen.probe.vy);
        out.probe = { ...seen.probe, ...toFrame(frame, seen.probe.x, seen.probe.y), vx: way.x, vy: way.y };
    }
    if (seen.jump !== null) out.jump = { ...seen.jump, ...toFrame(frame, seen.jump.x, seen.jump.y) };
    // Those that landed this step are kept after those still flying.
    const rounds = seen.projectileCount + seen.spentProjectileCount;
    [out.projectileX, out.projectileY] = pairs(frame, seen.projectileX, seen.projectileY, rounds, toFrame);
    [out.projectileStartX, out.projectileStartY] = pairs(frame, seen.projectileStartX, seen.projectileStartY, rounds, toFrame);
    [out.projectileVx, out.projectileVy] = pairs(frame, seen.projectileVx, seen.projectileVy, rounds, turned);
    // Where one has not flown since it was made, it still has not.
    for (let i = 0; i < rounds; i++) {
        if (seen.projectileX[i] !== seen.projectileStartX[i] || seen.projectileY[i] !== seen.projectileStartY[i]) continue;
        out.projectileStartX[i] = out.projectileX[i]!;
        out.projectileStartY[i] = out.projectileY[i]!;
    }
    [out.beamStartX, out.beamStartY] = pairs(frame, seen.beamStartX, seen.beamStartY, seen.beamCount, toFrame);
    [out.beamEndX, out.beamEndY] = pairs(frame, seen.beamEndX, seen.beamEndY, seen.beamCount, toFrame);
    [out.debrisX, out.debrisY] = pairs(frame, seen.debrisX, seen.debrisY, seen.debrisCount, toFrame);
    out.debrisAngle = seen.debrisAngle.slice(0, seen.debrisCount).map((angle) => angle - frame.angle);
    [out.cloudX, out.cloudY] = pairs(frame, seen.cloudX, seen.cloudY, seen.cloudCount, toFrame);
    out.impactCount = 0;
    const corners = [
        toFrame(frame, seen.minX, seen.minY),
        toFrame(frame, seen.maxX, seen.minY),
        toFrame(frame, seen.minX, seen.maxY),
        toFrame(frame, seen.maxX, seen.maxY),
    ];
    out.minX = Math.min(...corners.map((at) => at.x));
    out.maxX = Math.max(...corners.map((at) => at.x));
    out.minY = Math.min(...corners.map((at) => at.y));
    out.maxY = Math.max(...corners.map((at) => at.y));
    return out;
}

/** `flashes` as seen from `frame`. */
export function flashesIn(frame: Frame, flashes: Flashes): Flashes {
    const out = flashes.copy();
    const put = (xs: Float64Array, ys: Float64Array, i: number, move: typeof toFrame): void => {
        const at = move(frame, xs[i]!, ys[i]!);
        xs[i] = at.x;
        ys[i] = at.y;
    };
    for (let i = 0; i < out.count; i++) {
        put(out.x, out.y, i, toFrame);
        put(out.vx, out.vy, i, turned);
        put(out.hullVx, out.hullVy, i, turned);
        // On a hull, these and its place on it are in that hull's frame.
        if (out.body[i]! >= 0) out.hullAngle[i] = out.hullAngle[i]! - frame.angle;
        else {
            put(out.dirX, out.dirY, i, turned);
            put(out.normalX, out.normalY, i, turned);
        }
    }
    return out;
}
