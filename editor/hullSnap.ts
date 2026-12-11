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
import { movePlacement, toPlacementAngle, updatePlacement } from "./edit.js";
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
]);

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

/**
 * Where `spec` goes on the hull made of `others`, wanting the middle of its
 * block (`blockCentre`) at `tx, ty`, or null where no face is within `reach` metres of its size.
 *
 * The nearest face that takes it without an overlap wins. Along that face it
 * slides to wherever the target is, keeping at least half of its own side in
 * contact, and lines up with either end of the face, or its middle, within
 * `within` metres. Elsewhere along it the module's position lands on a
 * multiple of `step` metres along the face, as a drag on the grid does.
 */
export function hullSpot(
    others: readonly ModuleSpec[],
    spec: ModuleSpec,
    tx: number,
    ty: number,
    reach: number,
    within: number,
    step = 0,
): HullSpot | null {
    const own = facesOf(spec);
    if (own.faces.length === 0) return null;
    const near = reach + own.radius;
    const edges = edgesNear(others, tx, ty, near);
    const current = spec.angle ?? 0;
    for (const edge of edges) {
        const wanted = atan2(-edge.ny, -edge.nx);
        // The faces that could lie on this edge, least turning first.
        const options = own.faces
            .map((face) => ({ face, angle: halfTurnPositive(normalizeAngle(wanted - face.normal)) }))
            .sort((a, b) => abs(normalizeAngle(a.angle - current)) - abs(normalizeAngle(b.angle - current)));
        for (const { face, angle } of options) {
            for (const spot of onEdge(edge, face, own.cx, own.cy, angle, tx, ty, within, step)) {
                const placed: ModuleSpec = { ...spec, x: spot.x, y: spot.y, angle };
                if (!overlapsAny(placed, others)) return spot;
            }
        }
    }
    return null;
}

/** An angle with a half turn written as +180°, as a facing is typed, rather than -180°. */
export function halfTurnPositive(angle: number): number {
    return angle <= 1e-12 - PI ? PI : angle;
}

/**
 * The module placed with `face` against `edge`, slid along it towards the
 * target; then, where that does not fit, flush with either end of the edge or
 * on its middle, nearest the target first.
 */
function onEdge(
    edge: Edge,
    face: Face,
    cx: number,
    cy: number,
    angle: number,
    tx: number,
    ty: number,
    within: number,
    step: number,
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
    const flushes = [face.half, edge.length - face.half, edge.length / 2].filter((flush) => flush >= 0 && flush <= edge.length);
    const near = flushes.find((flush) => abs(flush - along) < within);
    if (near !== undefined) at = near;
    const spot = (k: number): HullSpot => ({ x: edge.ax + edge.ux * k - mx, y: edge.ay + edge.uy * k - my, angle });
    return [at, ...flushes.filter((flush) => flush !== at).sort((a, b) => abs(a - along) - abs(b - along))].map(spot);
}

/**
 * The faces a module can go on by, the middle of its block — what the pointer
 * holds it by, rather than half way along a barrel — and its size, measured
 * facing 0.
 */
function facesOf(spec: ModuleSpec): { faces: Face[]; cx: number; cy: number; radius: number } {
    const outline: number[] = [];
    const unturned = { ...spec, x: 0, y: 0, angle: 0 };
    const corners = moduleOutline(unturned, outline);
    const centre = moduleCentre(unturned);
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
    return { faces: back === null ? faces : [back], cx: block.x, cy: block.y, radius: moduleRadius(spec) };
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
