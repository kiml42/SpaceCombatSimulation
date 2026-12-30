import { hullMountGeometry, isHullMount, math, RAIL_SETBACK_CALIBRES, type ShipDesign, type ShipView } from "../sim/index.js";

const { cos, max, sin } = math;

/** A barrel is never narrower than this on screen, nor its shadow. */
export const MIN_BARREL_PX = 1;

/** What of a ship its barrels are placed by. */
type Aimed = Pick<ShipView, "currentStructure" | "x" | "y" | "angle" | "turretBearings">;

/**
 * Each of a turret's barrels as a line in world metres, pointing where the
 * mount bears now, so a barrel and its shadow are drawn from one place.
 * Returns the barrels' width before any floor on screen: twice the calibre,
 * the tube's outer diameter (for a beam mount, the housing round the optic),
 * or a hull mount's outlets. A rail gun's rails run back over the top of its
 * block, so its barrels start near the block's back rather than at its face.
 */
export function barrelLines(ship: Aimed, t: number, visit: (x0: number, y0: number, x1: number, y1: number) => void): number {
    const design = ship.currentStructure;
    const turret = design.turrets[t]!;
    const spec = design.modules[turret.module]!.spec;
    const mount = turret.mount;
    // A plasma lance has prongs rather than barrels.
    if (spec.kind === "plasmaLance") return 0;
    const c = cos(ship.angle);
    const s = sin(ship.angle);
    const mx = ship.x + mount.x * c - mount.y * s;
    const my = ship.y + mount.x * s + mount.y * c;
    const reach = mount.muzzleOffset ?? 0;
    const rest = ship.angle + (mount.restBearing ?? 0);
    const bearing = ship.turretBearings[t] ?? 0;
    const dirX = cos(bearing);
    const dirY = sin(bearing);
    const count = turret.gun.barrelCount;
    const spacing = turret.gun.barrelSpacing;
    const hull = isHullMount(spec.kind) ? hullMountGeometry(spec) : null;
    const lenses = spec.kind === "hullBeam";
    const back = hull !== null && spec.kind === "railGun" ? max(0, hull.blockLength - RAIL_SETBACK_CALIBRES * turret.gun.calibre) : 0;
    for (let k = 0; k < count; k++) {
        const lat = count > 1 ? (k - (count - 1) * 0.5) * spacing : 0;
        if (lenses) {
            // Each lens about its own centre, the row laid across the mount.
            const cx = mx - sin(rest) * lat;
            const cy = my + cos(rest) * lat;
            visit(cx - dirX * reach, cy - dirY * reach, cx + dirX * reach, cy + dirY * reach);
            continue;
        }
        const bx = mx - dirY * lat;
        const by = my + dirX * lat;
        visit(bx - dirX * back, by - dirY * back, bx + dirX * reach, by + dirY * reach);
    }
    return hull !== null ? hull.outletWidth : 2 * turret.gun.calibre;
}

/** Every gun's barrels in the design's own frame, pointing as they do at rest, in the stroke set: those on the modules `shown` says. */
export function drawBarrels(
    ctx: CanvasRenderingContext2D,
    design: ShipDesign,
    metresToPx: number,
    shown: (module: number) => boolean,
): void {
    const resting = design.turrets.map(({ mount }) => mount.restBearing ?? 0);
    const atRest: Aimed = { currentStructure: design, x: 0, y: 0, angle: 0, turretBearings: resting };
    design.turrets.forEach(({ module }, t) => {
        if (!shown(module)) return;
        ctx.beginPath();
        const width = barrelLines(atRest, t, (x0, y0, x1, y1) => {
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
        });
        ctx.lineWidth = max(width, MIN_BARREL_PX / metresToPx);
        ctx.stroke();
    });
}
