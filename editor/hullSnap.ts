import {
    blockCentre,
    math,
    moduleCentre,
    moduleOutline,
    moduleRadius,
    modulesOverlap,
    weldBox,
    type Blueprint,
    type ModuleKind,
    type ModuleOrigin,
    type ModuleSpec,
} from "../sim/index.js";
import { GRID_FROM_VIEW, movePlacement, toPlacementAngle, updatePlacement } from "./edit.js";
import { tidyMetres } from "./snapping.js";

const { abs, atan2, cos, sin, sqrt, round, normalizeAngle, PI } = math;

/**
 * Snapping a module onto the hull: against the nearest face of what is already
 * there, turned so that it sits on it sensibly.
 *
 * A module with a facing — a gun, an engine, a claw, a port — goes on by its
 * back, facing out, so a new gun never points into the ship and an engine's
 * bell never ends up inside it. Anything else turns as little as it can for
 * one of its own sides to lie flat against that face.
 *
 * Where a module goes is a question of the layout alone, so it is answered
 * here, apart from the drag, and tested.
 */

/** How far from the hull, pixels beyond the module's own size, a drag still snaps onto it. */
export const HULL_SNAP_PIXELS = 48;

const FACES_OUT: ReadonlySet<ModuleKind> = new Set<ModuleKind>([
    "engine",
    "turret",
    "beamTurret",
    "hullGun",
    "railGun",
    "hullBeam",
    "plasmaLance",
    "claw",
    "warhead",
    "port",
    "slipway",
    "fighterBay",
]);

/** Whether a drag of `spec`, at `scale` pixels a metre in a view `viewPx` across its narrower side, snaps onto the hull. */
export function snapsToHull(spec: ModuleSpec, scale: number, viewPx: number): boolean {
    return Math.min(spec.length, spec.width) * scale < GRID_FROM_VIEW * viewPx;
}

/** Whether a kind goes onto the hull by its back, facing out. */
export function facesOut(kind: ModuleKind): boolean {
    return FACES_OUT.has(kind);
}

/** Where a module sits on the hull: its position and facing, in the blueprint's frame. */
export interface HullSpot {
    readonly x: number;
    readonly y: number;
    readonly angle: number;
}

interface Edge {
    ax: number;
    ay: number;
    /** Along the edge, a unit vector. */
    ux: number;
    uy: number;
    /** Out of the module it is a face of, a unit vector. */
    nx: number;
    ny: number;
    length: number;
    /** How far the target is from it, and how far out past it along its normal. */
    distance: number;
    out: number;
}

interface Face {
    /** Which way it faces out of the module, radians, when the module faces 0. */
    normal: number;
    /** Its middle, from the module's position, when the module faces 0. */
    mx: number;
    my: number;
    half: number;
}

/** How a module lands on the hull. */
export interface HullSnapping {
    /** How far from the hull, metres beyond the module's own size, it still snaps onto it. */
    readonly reach: number;
    /** How far from lining up with an end, a corner or the middle of a face it still lines up, metres. */
    readonly within: number;
    /** The grid its position lands on along a face where it lines up with nothing, metres; 0 for none. */
    readonly step?: number;
    /**
     * Keep the way it faces wherever one of its sides lies flat against the
     * face and it fits there, as for a module already placed: it turns only
     * where it would not. Without, anything with a facing faces out.
     */
    readonly keepFacing?: boolean;
    /** Only where it keeps the way it faces, as `keepFacing` does: never turned. */
    readonly facingOnly?: boolean;
    /** Whether a spot will do, beyond overlapping nothing; any, unless told. */
    readonly accept?: (spot: HullSpot) => boolean;
    /**
     * Stop where it comes onto the ship's centre line as it slides along a
     * face: its middle on the line before either side against it.
     */
    readonly centreLine?: boolean;
}

/**
 * Where `spec` goes on the hull made of `others`, wanting the middle of its
 * block (`blockCentre`) at `tx, ty`, or null where no face is within reach.
 *
 * Of the faces that take it without an overlap, the one whose spot is nearest
 * the target wins, so a pocket's floor beats the side of a wall it is dragged
 * past, which could take it only beyond the pocket. Along a face it
 * slides to wherever the target is, keeping at least half of its own side in
 * contact, and stops against an end of the face, its middle, or another face
 * across its way — into a corner — within reach of one. Elsewhere along it
 * the module's position lands on the grid along the face.
 */
export function hullSpot(others: readonly ModuleSpec[], spec: ModuleSpec, tx: number, ty: number, snapping: HullSnapping): HullSpot | null {
    const own = facesOf(spec);
    if (own.faces.length === 0) return null;
    const edges = edgesNear(others, tx, ty, snapping.reach + own.radius);
    const outlines = others.map((other) => {
        const outline: number[] = [];
        moduleOutline(other, outline);
        return outline;
    });
    const current = spec.angle ?? 0;
    // Each face's spot, and of those the nearest the target: the nearest face can offer only a spot
    // slid well away along it, as a pocket's wall does past the pocket's mouth.
    let best: HullSpot | null = null;
    let bestApart = Infinity;
    for (const edge of edges) {
        const wanted = atan2(-edge.ny, -edge.nx);
        const turned = (face: Face): number => halfTurnPositive(normalizeAngle(wanted - face.normal));
        // As it is, where a side lies flat on the face; then the faces it may go on by, least turning first.
        const kept =
            snapping.keepFacing === true || snapping.facingOnly === true
                ? own.faces.filter((face) => abs(normalizeAngle(turned(face) - current)) < KEEP_TOLERANCE)
                : [];
        const options = [
            ...kept.map((face) => ({ face, angle: current })),
            ...(snapping.facingOnly === true ? [] : own.onto)
                .map((face) => ({ face, angle: turned(face) }))
                .sort((a, b) => abs(normalizeAngle(a.angle - current)) - abs(normalizeAngle(b.angle - current))),
        ];
        const spot = clearOn(edge, options);
        if (spot === null) continue;
        const dx = spot.x + own.cx * cos(spot.angle) - own.cy * sin(spot.angle) - tx;
        const dy = spot.y + own.cx * sin(spot.angle) + own.cy * cos(spot.angle) - ty;
        const apart = sqrt(dx * dx + dy * dy);
        // A face further off wins only by being nearer, not by a rounding error.
        if (apart < bestApart - 1e-9) {
            best = spot;
            bestApart = apart;
        }
    }
    return best;

    /** The first spot on `edge` that overlaps nothing, by the first of `options` that has one. */
    function clearOn(edge: Edge, options: readonly { face: Face; angle: number }[]): HullSpot | null {
        for (const { face, angle } of options) {
            for (const spot of onEdge(edge, face, spec, own.cx, own.cy, angle, tx, ty, outlines, snapping)) {
                if (!overlapsAny({ ...spec, x: spot.x, y: spot.y, angle }, others) && (snapping.accept?.(spot) ?? true)) return spot;
            }
        }
        return null;
    }
}

/** How far off square to a face, radians, a module may be and still be kept the way it faces. */
const KEEP_TOLERANCE = 1e-6;

/** An angle with a half turn written as +180°, as a facing is typed, rather than -180°. */
export function halfTurnPositive(angle: number): number {
    return angle <= 1e-12 - PI ? PI : angle;
}

/**
 * The module placed with `face` against `edge`, slid along it towards the
 * target; then, where that does not fit, against an end of the edge, on its
 * middle, or against whatever crosses its way along it, nearest the target first.
 */
function onEdge(
    edge: Edge,
    face: Face,
    spec: ModuleSpec,
    cx: number,
    cy: number,
    angle: number,
    tx: number,
    ty: number,
    outlines: readonly (readonly number[])[],
    { within, step = 0, centreLine = false }: HullSnapping,
): HullSpot[] {
    const c = cos(angle);
    const s = sin(angle);
    const mx = face.mx * c - face.my * s;
    const my = face.mx * s + face.my * c;
    const ox = cx * c - cy * s;
    const oy = cx * s + cy * c;
    // Where the face's middle would be with the block's middle on the target.
    const along = (tx + mx - ox - edge.ax) * edge.ux + (ty + my - oy - edge.ay) * edge.uy;
    let at = along;
    if (step > 0) {
        // The position's own coordinate along the face, on the grid.
        const offset = edge.ax * edge.ux + edge.ay * edge.uy - (mx * edge.ux + my * edge.uy);
        at = round((along + offset) / step) * step - offset;
    }
    at = at < 0 ? 0 : at > edge.length ? edge.length : at;
    const stops = [face.half, edge.length - face.half, edge.length / 2, ...stopsAlong(edge, spec, angle, mx, my, outlines)].filter(
        (stop) => stop >= 0 && stop <= edge.length,
    );
    // Where its middle, then either side, comes onto the centre line: across it, the position moves `uy` a metre along the face.
    const middle = centreLine && abs(edge.uy) > ACROSS_LINE ? (my - oy - edge.ay) / edge.uy : NaN;
    if (!Number.isNaN(middle)) {
        const sides = acrossOf({ ...spec, x: 0, y: 0, angle });
        stops.push(
            ...[middle, (my - sides.lo - edge.ay) / edge.uy, (my - sides.hi - edge.ay) / edge.uy].filter(
                (stop) => stop >= 0 && stop <= edge.length,
            ),
        );
    }
    let nearest = within;
    for (const stop of stops) {
        if (abs(stop - along) < nearest) {
            nearest = abs(stop - along);
            at = stop;
        }
    }
    // Centred on the line beats any other stop in reach.
    if (abs(middle - along) < within && middle >= 0 && middle <= edge.length) at = middle;
    const spot = (k: number): HullSpot => ({ x: edge.ax + edge.ux * k - mx, y: edge.ay + edge.uy * k - my, angle });
    return [at, ...stops.filter((stop) => stop !== at).sort((a, b) => abs(a - along) - abs(b - along))].map(spot);
}

/** How far a face must run across the centre line, a sine, for sliding along it to bring a module onto the line. */
const ACROSS_LINE = 1e-6;

/** How far a module's outline reaches below and above its position. */
function acrossOf(spec: ModuleSpec): { lo: number; hi: number } {
    const corners: number[] = [];
    const count = moduleOutline(spec, corners);
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < count; k++) {
        const y = corners[k * 2 + 1]!;
        if (y < lo) lo = y;
        if (y > hi) hi = y;
    }
    return { lo, hi };
}

/**
 * Where along `edge` the module, sliding on it, comes up against something:
 * one of its own sides against a face of another module standing in the strip
 * it slides through. Measured as where its face's middle is along the edge.
 */
function stopsAlong(
    edge: Edge,
    spec: ModuleSpec,
    angle: number,
    mx: number,
    my: number,
    outlines: readonly (readonly number[])[],
): number[] {
    // The module's own reach either way along the edge, from its face's middle, and how far out it stands.
    const corners: number[] = [];
    const count = moduleOutline({ ...spec, x: 0, y: 0, angle }, corners);
    let lo = Infinity;
    let hi = -Infinity;
    let depth = 0;
    for (let k = 0; k < count; k++) {
        const px = corners[k * 2]! - mx;
        const py = corners[k * 2 + 1]! - my;
        const u = px * edge.ux + py * edge.uy;
        const d = px * edge.nx + py * edge.ny;
        if (u < lo) lo = u;
        if (u > hi) hi = u;
        if (d > depth) depth = d;
    }
    const top = depth - STOP_MARGIN;
    const stops: number[] = [];
    for (const outline of outlines) {
        const n = outline.length / 2;
        for (let k = 0; k < n; k++) {
            const j = (k + 1) % n;
            const ax = outline[k * 2]! - edge.ax;
            const ay = outline[k * 2 + 1]! - edge.ay;
            const bx = outline[j * 2]! - edge.ax;
            const by = outline[j * 2 + 1]! - edge.ay;
            const d0 = ax * edge.nx + ay * edge.ny;
            const d1 = bx * edge.nx + by * edge.ny;
            // The part of it within the strip the module slides through.
            let t0 = 0;
            let t1 = 1;
            if (d0 === d1) {
                if (d0 <= STOP_MARGIN || d0 >= top) continue;
            } else {
                const ta = (STOP_MARGIN - d0) / (d1 - d0);
                const tb = (top - d0) / (d1 - d0);
                t0 = Math.max(0, Math.min(ta, tb));
                t1 = Math.min(1, Math.max(ta, tb));
                if (t0 >= t1) continue;
            }
            const u0 = ax * edge.ux + ay * edge.uy;
            const u1 = bx * edge.ux + by * edge.uy;
            const ua = u0 + (u1 - u0) * t0;
            const ub = u0 + (u1 - u0) * t1;
            // Its high side against the near end of it, its low side against the far end.
            stops.push(Math.min(ua, ub) - hi, Math.max(ua, ub) - lo);
        }
    }
    return stops;
}

/** How far inside the strip a face must reach to stop a module sliding along it, metres: a neighbour flush with the edge does not. */
const STOP_MARGIN = 1e-6;

/**
 * The faces a module can go on by, the middle of its block — what the pointer
 * holds it by, rather than half way along a barrel — and its size, measured
 * facing 0. The faces are its weld box's (`weldBox`), so a side goes on by
 * the part of it that welds, and slides out along a face until that part, not
 * a bell or barrel beside it, is half off the end.
 */
function facesOf(spec: ModuleSpec): { faces: Face[]; onto: Face[]; cx: number; cy: number; radius: number } {
    const outline: number[] = [];
    const unturned = { ...spec, x: 0, y: 0, angle: 0 };
    const welded = weldBox(unturned);
    const corners = moduleOutline(welded, outline);
    const centre = moduleCentre(welded);
    const block = blockCentre(unturned);
    const faces: Face[] = [];
    for (let k = 0; k < corners; k++) {
        const j = (k + 1) % corners;
        const ax = outline[k * 2]!;
        const ay = outline[k * 2 + 1]!;
        const bx = outline[j * 2]!;
        const by = outline[j * 2 + 1]!;
        const dx = bx - ax;
        const dy = by - ay;
        const length = sqrt(dx * dx + dy * dy);
        if (length === 0) continue;
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        let nx = dy / length;
        let ny = -dx / length;
        if (nx * (mx - centre.x) + ny * (my - centre.y) < 0) {
            nx = -nx;
            ny = -ny;
        }
        faces.push({ normal: atan2(ny, nx), mx, my, half: length / 2 });
    }
    // What faces out goes on by its back, the face opposite its facing.
    const back = facesOut(spec.kind)
        ? faces.reduce<Face | null>((best, f) => (best === null || cos(f.normal) < cos(best.normal) ? f : best), null)
        : null;
    return { faces, onto: back === null ? faces : [back], cx: block.x, cy: block.y, radius: moduleRadius(spec) };
}

/**
 * The faces of `modules` within `near` of a point, nearest first: of the part
 * of each that can be welded to, since a barrel or a bell holds nothing on.
 */
function edgesNear(modules: readonly ModuleSpec[], tx: number, ty: number, near: number): Edge[] {
    const edges: Edge[] = [];
    const outline: number[] = [];
    for (const module of modules) {
        const block = weldBox(module);
        const corners = moduleOutline(block, outline);
        const centre = moduleCentre(block);
        for (let k = 0; k < corners; k++) {
            const j = (k + 1) % corners;
            const ax = outline[k * 2]!;
            const ay = outline[k * 2 + 1]!;
            const dx = outline[j * 2]! - ax;
            const dy = outline[j * 2 + 1]! - ay;
            const length = sqrt(dx * dx + dy * dy);
            if (length === 0) continue;
            const ux = dx / length;
            const uy = dy / length;
            let nx = uy;
            let ny = -ux;
            if (nx * (ax + dx / 2 - centre.x) + ny * (ay + dy / 2 - centre.y) < 0) {
                nx = -nx;
                ny = -ny;
            }
            const t = (tx - ax) * ux + (ty - ay) * uy;
            const clamped = t < 0 ? 0 : t > length ? length : t;
            const px = tx - ax - ux * clamped;
            const py = ty - ay - uy * clamped;
            const distance = sqrt(px * px + py * py);
            if (distance > near) continue;
            edges.push({ ax, ay, ux, uy, nx, ny, length, distance, out: (tx - ax) * nx + (ty - ay) * ny });
        }
    }
    // Past a corner both its faces are as near, and the target is on the side it is furthest out from.
    return edges.sort((a, b) => a.distance - b.distance || b.out - a.out);
}

function overlapsAny(spec: ModuleSpec, others: readonly ModuleSpec[]): boolean {
    const mid = moduleCentre(spec);
    const radius = moduleRadius(spec);
    for (const other of others) {
        const there = moduleCentre(other);
        const dx = there.x - mid.x;
        const dy = there.y - mid.y;
        const apart = radius + moduleRadius(other);
        if (dx * dx + dy * dy >= apart * apart) continue;
        if (modulesOverlap(spec, other)) return true;
    }
    return false;
}

/**
 * The blueprint with a drawn module moved to `spot`, or null where it cannot be.
 *
 * `spec` is the module as drawn in `from`, and `origin` what wrote it, so a
 * module inside a turned or mirrored assembly is written in its own frame and
 * every copy of it moves alike.
 */
export function movedTo(from: Blueprint, origin: ModuleOrigin, spec: ModuleSpec, spot: HullSpot): Blueprint | null {
    const moved = movePlacement(from, origin, tidyMetres(spot.x - spec.x), tidyMetres(spot.y - spec.y));
    if (moved === null) return null;
    if (abs(normalizeAngle(spot.angle - (spec.angle ?? 0))) < 1e-9) return moved;
    return updatePlacement(moved, origin.path, (p) => ({ ...p, angle: halfTurnPositive(toPlacementAngle(origin, spot.angle)) }));
}
