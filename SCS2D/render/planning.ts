import { addTurret, AttackArcs, reachAgainst, type Snapshot, type ShipView } from "../sim/index.js";
import type { Camera } from "./camera.js";
import { markerOf, shipColours } from "./teams.js";

/**
 * The threat, as the battle view's arcs can be set to show (`Arcs`): where
 * every enemy gun can reach, shaded the darker the more guns reach there, each
 * as far as it would fire at what its ship is fighting now, and leaving out
 * where its own ship or another mount is in the way; and where each picked
 * ship is going relative to what it is fighting, drawn from where that is now.
 */

/** How far ahead a picked ship's path is drawn, s, and in how many steps. */
const PATH_SECONDS = 6;
const PATH_STEPS = 24;

/** How finely an arc's edge is drawn, radians a step. */
const ARC_STEP = 0.08;

/** Draw it over a frame drawn with `camera`, for `side`, whose enemies' guns are shaded, with `picked` the bodies picked out. */
export function drawPlanning(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    camera: Camera,
    widthPx: number,
    heightPx: number,
    side: number,
    picked: readonly number[],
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

    // Where each picked ship is going as it is pushing now, relative to what it is fighting as that is pushing:
    // how it closes, circles or slips away, which against the field behind them says little.
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 1.5 * ratio;
    ctx.setLineDash([4 * ratio, 4 * ratio]);
    for (const body of picked) {
        const ship = byBody(snapshot, body);
        const target = ship === null || ship.fighting === undefined || ship.fighting < 0 ? null : byBody(snapshot, ship.fighting);
        if (ship === null || target === null) continue;
        const dx = ship.x - target.x;
        const dy = ship.y - target.y;
        const dvx = ship.vx - target.vx;
        const dvy = ship.vy - target.vy;
        const dax = pushX(ship) - pushX(target);
        const day = pushY(ship) - pushY(target);
        ctx.strokeStyle = markerOf(shipColours(ship.team)).trim;
        ctx.beginPath();
        ctx.moveTo(sx(ship.x), sy(ship.y));
        for (let k = 1; k <= PATH_STEPS; k++) {
            const t = (k / PATH_STEPS) * PATH_SECONDS;
            ctx.lineTo(sx(target.x + dx + dvx * t + 0.5 * dax * t * t), sy(target.y + dy + dvy * t + 0.5 * day * t * t));
        }
        ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
}

/** How hard a ship is pushing itself, m/s², as its pilot asks. */
function pushX(ship: ShipView): number {
    return (ship.pilotAx ?? 0) + (ship.clearAx ?? 0) + (ship.evadeAx ?? 0);
}
function pushY(ship: ShipView): number {
    return (ship.pilotAy ?? 0) + (ship.clearAy ?? 0) + (ship.evadeAy ?? 0);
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
