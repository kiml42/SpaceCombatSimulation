import { addTurret, AttackArcs, reachAgainst, wellPull, type Snapshot, type ShipView, type WellSpec } from "../sim/index.js";
import type { Camera } from "./camera.js";
import { markerOf, shipColours } from "./teams.js";

/**
 * The threat, as the battle view's arcs can be set to show (`Arcs`): where
 * every enemy gun can reach, shaded the darker the more guns reach there, each
 * as far as it would fire at what its ship is fighting now, and leaving out
 * where its own ship or another mount is in the way. And where each picked
 * ship would coast (`drawPaths`).
 */

/** What a picked ship's path is drawn relative to: none drawn, what it is fighting, the nearest well, or the world. */
export type Paths = "off" | "target" | "well" | "world";
export const PATHS: readonly Paths[] = ["off", "target", "well", "world"];
/** Cycles the paths. */
export const PATHS_KEY = "v";

export function nextPaths(paths: Paths): Paths {
    return PATHS[(PATHS.indexOf(paths) + 1) % PATHS.length]!;
}

/** How far ahead a path is drawn, s, and in how many steps. */
const PATH_SECONDS = 40;
const PATH_STEPS = 160;
/** How long a path's points are, as `coastPath` writes them. */
export const PATH_POINTS = 2 * (PATH_STEPS + 1);

/** How finely an arc's edge is drawn, radians a step. */
const ARC_STEP = 0.08;

/** Draw it over a frame drawn with `camera`, for `side`, whose enemies' guns are shaded. */
export function drawPlanning(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    camera: Camera,
    widthPx: number,
    heightPx: number,
    side: number,
    ratio = 1,
): void {
    const sx = (x: number): number => widthPx / 2 + (x - camera.x) * camera.scale;
    const sy = (y: number): number => heightPx / 2 - (y - camera.y) * camera.scale;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // Each enemy side's reach: each gun's arc filled faintly, so where several overlap reads darker.
    const teams = new Set<number>();
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        if (ship.team >= 0 && ship.team !== side && ship.hasControl && !ship.isMissionKilled) teams.add(ship.team);
    }
    for (const team of teams) {
        ctx.beginPath();
        for (let i = 0; i < snapshot.shipCount; i++) {
            const ship = snapshot.ships[i]!;
            if (ship.team === team && ship.hasControl && !ship.isMissionKilled) gunReach(ctx, snapshot, ship, sx, sy);
        }
        const colour = markerOf(shipColours(team)).hull;
        ctx.fillStyle = colour;
        ctx.globalAlpha = 0.04;
        ctx.fill();
        ctx.strokeStyle = colour;
        ctx.globalAlpha = 0.3;
        ctx.lineWidth = ratio;
        ctx.stroke();
    }

    ctx.restore();
}

/**
 * Where each picked ship (by body) would coast under the wells' pull, its
 * thrust left out since that changes faster than a line can be read, relative
 * to `paths`' frame (`frameOf`), drawn from the ship and fading as it goes.
 * Ships whose frames differ are all drawn against the world, so their lines
 * can be read together.
 */
export function drawPaths(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    camera: Camera,
    widthPx: number,
    heightPx: number,
    picked: readonly number[],
    paths: Paths,
    ratio = 1,
): void {
    if (paths === "off") return;
    const sx = (x: number): number => widthPx / 2 + (x - camera.x) * camera.scale;
    const sy = (y: number): number => heightPx / 2 - (y - camera.y) * camera.scale;
    const ships: ShipView[] = [];
    for (const body of picked) {
        const ship = byBody(snapshot, body);
        if (ship !== null) ships.push(ship);
    }
    const frame = sharedFrame(snapshot, ships, paths);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.lineWidth = 1.5 * ratio;
    ctx.setLineDash([4 * ratio, 4 * ratio]);
    const path = new Float64Array(PATH_POINTS);
    for (const ship of ships) {
        const steps = coastPath(snapshot, ship, frame, path);
        ctx.strokeStyle = markerOf(shipColours(ship.team)).trim;
        for (let k = 1; k <= steps; k++) {
            ctx.globalAlpha = 0.8 * (1 - (k - 1) / PATH_STEPS);
            ctx.beginPath();
            ctx.moveTo(sx(path[2 * k - 2]!), sy(path[2 * k - 1]!));
            ctx.lineTo(sx(path[2 * k]!), sy(path[2 * k + 1]!));
            ctx.stroke();
        }
    }
    ctx.restore();
}

/** What a path is drawn against: a ship (what it is fighting), a well, or the world where both are null. */
export interface Frame {
    readonly ship: ShipView | null;
    readonly well: WellSpec | null;
}

const WORLD: Frame = { ship: null, well: null };

/** `ship`'s frame as `paths` asks: what it is fighting, else the nearest well, else the world. */
export function frameOf(snapshot: Snapshot, ship: ShipView, paths: Paths): Frame {
    const target = paths === "target" && ship.fighting !== undefined && ship.fighting >= 0 ? byBody(snapshot, ship.fighting) : null;
    if (target !== null) return { ship: target, well: null };
    const well = paths === "target" || paths === "well" ? nearestWell(snapshot.wells, ship.x, ship.y) : null;
    return well === null ? WORLD : { ship: null, well };
}

/** The frame every one of `ships` has, or the world where they differ. */
export function sharedFrame(snapshot: Snapshot, ships: readonly ShipView[], paths: Paths): Frame {
    const first = ships[0] === undefined ? WORLD : frameOf(snapshot, ships[0], paths);
    for (let i = 1; i < ships.length; i++) {
        const other = frameOf(snapshot, ships[i]!, paths);
        if (other.ship !== first.ship || other.well !== first.well) return WORLD;
    }
    return first;
}

/**
 * `ship`'s coasting path into `out`, x and y by turn, as seen from `frame`
 * where that is now, and how many steps of it there are after where it is
 * now: up to `PATH_STEPS`, fewer where it comes down on a rock, and none
 * where it is on one already or carried by another hull, since then it does
 * not coast at all.
 */
export function coastPath(snapshot: Snapshot, ship: ShipView, frame: Frame, out: Float64Array): number {
    if (ship.riding === true) return 0;
    const wells = snapshot.wells;
    const target = frame.ship;
    // The frame: where it is and how it moves, coasting under the wells as the ship does, or a well on its rail.
    let fx = target?.x ?? frame.well?.x ?? 0;
    let fy = target?.y ?? frame.well?.y ?? 0;
    let fvx = target?.vx ?? frame.well?.vx ?? 0;
    let fvy = target?.vy ?? frame.well?.vy ?? 0;
    const ox = fx;
    const oy = fy;
    let x = ship.x;
    let y = ship.y;
    let vx = ship.vx;
    let vy = ship.vy;
    const dt = PATH_SECONDS / PATH_STEPS;
    const dv = { x: 0, y: 0 };
    out[0] = x;
    out[1] = y;
    if (onRock(snapshot, ship, x, y, 0)) return 0;
    for (let k = 1; k <= PATH_STEPS; k++) {
        const t = (k - 1) * dt;
        pull(wells, x, y, t, dt, dv);
        vx += dv.x;
        vy += dv.y;
        x += vx * dt;
        y += vy * dt;
        if (target !== null) {
            pull(wells, fx, fy, t, dt, dv);
            fvx += dv.x;
            fvy += dv.y;
        }
        fx += fvx * dt;
        fy += fvy * dt;
        out[2 * k] = ox + x - fx;
        out[2 * k + 1] = oy + y - fy;
        if (onRock(snapshot, ship, x, y, t + dt)) return k;
    }
    return PATH_STEPS;
}

/** Whether a point is within an asteroid's reach `t` s on, each going as it is now, `ship` excepted. */
function onRock(snapshot: Snapshot, ship: ShipView, x: number, y: number, t: number): boolean {
    for (let i = 0; i < snapshot.shipCount; i++) {
        const rock = snapshot.ships[i]!;
        if (rock.rock === undefined || rock === ship) continue;
        const r = rock.currentStructure.radius;
        const dx = rock.x + rock.vx * t - x;
        const dy = rock.y + rock.vy * t - y;
        if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
}

function nearestWell(wells: readonly WellSpec[], x: number, y: number): WellSpec | null {
    let best: WellSpec | null = null;
    let bestD2 = Infinity;
    for (const well of wells) {
        const d2 = (well.x - x) ** 2 + (well.y - y) ** 2;
        if (d2 < bestD2) {
            best = well;
            bestD2 = d2;
        }
    }
    return best;
}

const MOVED: WellSpec = { x: 0, y: 0, gm: 0 };

/** Into `dv`, the wells' pull on a point over `dt`, m/s, each well `t` s on along its rail as it moves now. */
function pull(wells: readonly WellSpec[], x: number, y: number, t: number, dt: number, dv: { x: number; y: number }): void {
    dv.x = 0;
    dv.y = 0;
    const at = MOVED;
    for (const well of wells) {
        at.x = well.x + (well.vx ?? 0) * t;
        at.y = well.y + (well.vy ?? 0) * t;
        at.gm = well.gm;
        at.softening = well.softening ?? 0;
        const g = wellPull(at, x, y) * dt;
        dv.x += (at.x - x) * g;
        dv.y += (at.y - y) * g;
    }
}

/**
 * Add each working gun of `ship`'s reach to the path: a wedge from its mount
 * over its arc, out to how far it would fire at what `ship` is fighting, by
 * that target's size and its doctrine's fire range, or how far it is worth
 * shooting at all where it is fighting nothing.
 */
function gunReach(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    ship: ShipView,
    sx: (x: number) => number,
    sy: (y: number) => number,
): void {
    const design = ship.currentStructure;
    const target = ship.fighting === undefined || ship.fighting < 0 ? null : byBody(snapshot, ship.fighting);
    const c = Math.cos(ship.angle);
    const s = Math.sin(ship.angle);
    for (let t = 0; t < design.turrets.length; t++) {
        if (ship.turretDisabled[t] === true) continue;
        const turret = design.turrets[t]!;
        const reach =
            target === null ? turret.reach : reachAgainst(turret.gun, target.currentStructure.radius) * turret.targeting.fireRange;
        if (!(reach > 0)) continue;
        const mount = turret.mount;
        const x = ship.x + mount.x * c - mount.y * s;
        const y = ship.y + mount.x * s + mount.y * c;
        // Its arc less where its own ship or another mount is downrange, in pieces (`addTurret`).
        pieces.clear();
        addTurret(pieces, mount);
        if (pieces.count === 0 && pieces.everywhere > 0) {
            wedge(ctx, x, y, 0, 2 * Math.PI, reach, sx, sy, true);
            continue;
        }
        for (let k = 0; k < pieces.count; k++) wedge(ctx, x, y, ship.angle + pieces.start[k]!, pieces.width[k]!, reach, sx, sy, false);
    }
}

const pieces = new AttackArcs();

/** Add a wedge at (`x`, `y`) from bearing `from` anticlockwise through `width`, out to `reach`; `whole`, a disc. */
function wedge(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    from: number,
    width: number,
    reach: number,
    sx: (x: number) => number,
    sy: (y: number) => number,
    whole: boolean,
): void {
    const steps = Math.max(2, Math.ceil(width / ARC_STEP));
    if (whole) ctx.moveTo(sx(x + Math.cos(from) * reach), sy(y + Math.sin(from) * reach));
    else ctx.moveTo(sx(x), sy(y));
    for (let k = 0; k <= steps; k++) {
        const a = from + (width * k) / steps;
        ctx.lineTo(sx(x + Math.cos(a) * reach), sy(y + Math.sin(a) * reach));
    }
    ctx.closePath();
}

function byBody(snapshot: Snapshot, body: number): ShipView | null {
    for (let i = 0; i < snapshot.shipCount; i++) if (snapshot.ships[i]!.body === body) return snapshot.ships[i]!;
    return null;
}
