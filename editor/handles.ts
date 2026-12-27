import {
    degreesToRadians,
    sharedFace,
    shiftSeam,
    type SharedFace,
    math,
    BARREL_OUTER_CALIBRES,
    blockCentre,
    bodySpec,
    engineGeometry,
    hullMountGeometry,
    isHullGun,
    MAX_BARREL_CALIBRES,
    MAX_CLAW_REACH,
    moduleCentre,
    normalizeShape,
    readsNozzle,
    readsReach,
    shapeOf,
    moduleRadius,
    radiansToDegrees,
    type ModuleSpec,
} from "../sim/index.js";
import { snap } from "./edit.js";
import { snapBearing } from "./snapping.js";

const { abs, atan2, cos, sin, min, max, round, sqrt, HALF_PI, PI } = math;

/**
 * The grab points on a selected module: a corner or an edge to size it by, and
 * a turn arrow to turn it.
 *
 * Size and facing are properties a module *has a picture of* — a box this long
 * and this wide, pointing that way — so they are the two the panel's number
 * boxes serve worst: typing 4.5 into a field and looking up to see what
 * happened is a slower loop than dragging the corner until it looks right.
 * Position was given a drag first for the same reason.
 *
 * The geometry lives here rather than in the overlay because the same answers
 * are needed twice, by things that must agree exactly: the overlay draws the
 * handles and the pointer has to hit them. A drawn handle nobody can grab, or
 * a grab point where nothing is drawn, is the failure mode, and one function
 * for both is the cheapest way to make it impossible.
 */

/** Where a handle sits, in the blueprint's own frame. */
export interface Handle {
    /**
     * A corner or edge, which sizes the module; one of a shaped module's own
     * corners, which moves that corner alone; the turn arrow beyond the bow, which
     * turns it; the seam between two selected modules, which moves the face
     * they share; or the end of an engine's bell, a hull gun's barrel or a claw's
     * arms, which sets how far it reaches; or the square on a repeated row's second copy,
     * which moves it and so sets the row's step.
     */
    kind: "size" | "vertex" | "rotate" | "seam" | "tip" | "step";
    x: number;
    y: number;
    /**
     * Which face a size handle is on along the module's length and across it:
     * ±1 for a face, 0 for the middle. A corner has both, an edge one.
     */
    along: -1 | 0 | 1;
    across: -1 | 0 | 1;
    /** Which corner a vertex handle moves, as an index into `ModuleSpec.vertices`. */
    vertex?: number;
    /**
     * Radians: the way a size handle's arrow points out of the module, the way a
     * seam or tip runs (its arrow is across that), or how a step's cross is turned.
     */
    angle?: number;
    /** A turn arrow on a repeated row's second copy, which turns it and so the row's step. */
    turnsStep?: boolean;
    /** Where a turn arrow's arm starts: the point what it is on turns about. */
    fromX?: number;
    fromY?: number;
}

/**
 * The turn arrow that turns a selected assembly: beyond everything it holds, along
 * the way its own +x points, on an arm from its origin — the point it turns
 * about, which is the module it was built around.
 */
export function assemblyTurnArrow(pose: { x: number; y: number; rotation: number }, modules: readonly ModuleSpec[], scale: number): Handle {
    let reach = 0;
    for (const spec of modules) {
        const mid = moduleCentre(spec);
        const dx = mid.x - pose.x;
        const dy = mid.y - pose.y;
        reach = max(reach, sqrt(dx * dx + dy * dy) + moduleRadius(spec));
    }
    const arm = reach + ROTATE_ARM_PX / scale;
    return {
        kind: "rotate",
        x: pose.x + arm * cos(pose.rotation),
        y: pose.y + arm * sin(pose.rotation),
        along: 0,
        across: 0,
        fromX: pose.x,
        fromY: pose.y,
    };
}

/** How big a handle is drawn, pixels. */
export const HANDLE_RADIUS_PX = 4.5;
/**
 * How close the pointer must come, pixels.
 *
 * Larger than the handle is drawn, because a handle is aimed at rather than
 * covered — and a corner handle sits exactly on the module's own corner, where
 * missing it by two pixels starts a drag of the module instead of a resize.
 */
export const HANDLE_GRAB_PX = 10;
/** How far the turn arrow's arc runs either side of its arm, pixels along it. */
export const TURN_ARROW_HALF_PX = 22;
/** The most the turn arrow's arc runs round either side of its arm, radians, close in to what it turns. */
const TURN_ARROW_SWEEP = 1;

/**
 * The turn arrow at `x, y` on an arm from `fromX, fromY`: the circle about that
 * point through it, and how far round the arc runs either side of the arm.
 */
export function turnArrowArc(
    x: number,
    y: number,
    fromX: number,
    fromY: number,
    scale: number,
): { radius: number; along: number; sweep: number } {
    const dx = x - fromX;
    const dy = y - fromY;
    const radius = sqrt(dx * dx + dy * dy);
    const along = radius === 0 ? 0 : atan2(dy, dx);
    const sweep = radius === 0 ? 0 : min(TURN_ARROW_SWEEP, TURN_ARROW_HALF_PX / scale / radius);
    return { radius, along, sweep };
}

/** How far a point is from the turn arrow's arc, metres. */
export function fromTurnArrow(x: number, y: number, fromX: number, fromY: number, px: number, py: number, scale: number): number {
    const { radius, along, sweep } = turnArrowArc(x, y, fromX, fromY, scale);
    const dx = px - fromX;
    const dy = py - fromY;
    const off = math.normalizeAngle(atan2(dy, dx) - along);
    if (abs(off) <= sweep) return abs(sqrt(dx * dx + dy * dy) - radius);
    const end = along + (off < 0 ? -sweep : sweep);
    const ex = fromX + radius * cos(end) - px;
    const ey = fromY + radius * sin(end) - py;
    return sqrt(ex * ex + ey * ey);
}
/** How far the turn arrow stands off the module's bow face, pixels. */
export const ROTATE_ARM_PX = 26;
/**
 * The smallest a module can be dragged to, metres.
 *
 * A floor on the drag, under which no zoom can take it. The grid is the other
 * floor and usually the higher one — a drag cannot make a module smaller than
 * one step of the grid it is snapping to — so this only bites when the zoom is
 * fine enough that the grid has stopped being the binding constraint.
 */
export const MIN_SIZE = 0.01;
/**
 * The fewest pixels across a module must be on screen for it to be given handles
 * on itself. Smaller, they would cover it, so a press meant to move it would
 * resize it instead; its turn arrow, off the module, stays.
 */
export const HANDLES_HIDDEN_BELOW_PX = 48;

/**
 * The handles for a module, in the blueprint's frame.
 *
 * Corners in the order (+l,+w), (+l,-w), (-l,-w), (-l,+w), then the edges in
 * the order +l, -w, -l, +w, and the turn arrow last — beyond the bow, because
 * that is the face a module's facing points out of, so the turn arrow says which way
 * the module is pointing before it is touched.
 *
 * `scale` is pixels per metre: the handles keep their size on screen rather
 * than in the world, so a small engine is as grabbable zoomed out as a hull
 * is zoomed in.
 */
export function handlesFor(spec: ModuleSpec, scale: number): Handle[] {
    const angle = spec.angle ?? 0;
    const c = cos(angle);
    const s = sin(angle);
    const hl = spec.length / 2;
    const hw = spec.width / 2;
    // The block, which is what the length and width measure.
    const mid = blockCentre(spec);
    const triangle = shapeOf(spec);
    const shown = shorterSide(spec, triangle) * scale >= HANDLES_HIDDEN_BELOW_PX;
    if (triangle !== null) {
        // A shaped module has no faces to size it by: each corner is grabbed on
        // its own, and the other two stay exactly where they are. The turn arrow is
        // still beyond the bow, since a triangle faces a way like anything else.
        const corners: Handle[] = [];
        for (let i = 0; shown && i < triangle.length; i += 2) {
            corners.push({
                kind: "vertex",
                x: mid.x + triangle[i]! * c - triangle[i + 1]! * s,
                y: mid.y + triangle[i]! * s + triangle[i + 1]! * c,
                along: 0,
                across: 0,
                vertex: i / 2,
            });
        }
        const reach = moduleRadius(spec) + ROTATE_ARM_PX / scale;
        corners.push({ kind: "rotate", x: mid.x + reach * c, y: mid.y + reach * s, along: 0, across: 0, fromX: spec.x, fromY: spec.y });
        return corners;
    }
    const size = (along: Handle["along"], across: Handle["across"]): Handle => ({
        kind: "size",
        x: mid.x + along * hl * c - across * hw * s,
        y: mid.y + along * hl * s + across * hw * c,
        along,
        across,
        angle: angle + atan2(across, along),
    });
    // Clear of the bell or barrel, which is on the side the module faces.
    const arm = hl + protrusion(spec) + ROTATE_ARM_PX / scale;
    const tip = shown && (readsNozzle(spec.kind) || isHullGun(spec.kind) || readsReach(spec.kind)) ? [tipHandle(spec)] : [];
    const sizes = shown ? [size(1, 1), size(1, -1), size(-1, -1), size(-1, 1), size(1, 0), size(0, -1), size(-1, 0), size(0, 1)] : [];
    return [
        ...sizes,
        {
            kind: "rotate",
            x: mid.x + arm * c,
            y: mid.y + arm * s,
            along: 0,
            across: 0,
            // What it turns about: the middle of its block.
            fromX: spec.x,
            fromY: spec.y,
        },
        ...tip,
    ];
}

/** The shorter of a module's two sizes, metres: its box's, or across its corners. */
function shorterSide(spec: ModuleSpec, corners: readonly number[] | null): number {
    if (corners === null) return min(spec.length, spec.width);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < corners.length; i += 2) {
        minX = min(minX, corners[i]!);
        maxX = max(maxX, corners[i]!);
        minY = min(minY, corners[i + 1]!);
        maxY = max(maxY, corners[i + 1]!);
    }
    return min(maxX - minX, maxY - minY);
}

/**
 * The pointer to show over a handle: a resize along its arrow, a move, or a
 * grab for a turn arrow. `null` for none, which leaves the canvas's own.
 *
 * Screen y runs down where the blueprint's runs up, so an arrow's angle is
 * mirrored before it is matched to one of the four resize pointers.
 */
export function cursorFor(handle: Handle | undefined): string | null {
    if (handle === undefined) return null;
    if (handle.kind === "rotate") return "grab";
    if (handle.kind === "vertex" || handle.kind === "step") return "move";
    const arrow = (handle.angle ?? 0) + (handle.kind === "seam" || handle.kind === "tip" ? HALF_PI : 0);
    // Which eighth of a half turn the arrow lies in, on screen.
    const eighth = round((-arrow / PI) * 4);
    const quarter = ((eighth % 4) + 4) % 4;
    return RESIZE_CURSORS[quarter]!;
}

/** The resize pointers a quarter of a half turn apart, from along x. */
const RESIZE_CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"] as const;

/** How far an engine's bell, a hull weapon's barrel or a claw's arms reach past its block. */
function protrusion(spec: ModuleSpec): number {
    return bodySpec(spec).length - spec.length;
}

/** How far a point is beyond the face the bell, barrel or arms come out of. */
function beyondBlock(spec: ModuleSpec, x: number, y: number): number {
    const angle = spec.angle ?? 0;
    const mid = blockCentre(spec);
    return (x - mid.x) * cos(angle) + (y - mid.y) * sin(angle) - spec.length / 2;
}

/**
 * The bar across the end of what sticks out of a module, drawn and dragged
 * like the seam between two modules. Dragging it sets that length alone: the
 * block stays as it is.
 */
export function tipHandle(spec: ModuleSpec): Handle {
    const angle = spec.angle ?? 0;
    const mid = blockCentre(spec);
    const along = spec.length / 2 + protrusion(spec);
    return {
        kind: "tip",
        x: mid.x + along * cos(angle),
        y: mid.y + along * sin(angle),
        along: 0,
        across: 0,
        angle: angle + HALF_PI,
    };
}

/**
 * An engine's bell in exit widths when its end is dragged to a point: the
 * length from the block to the pointer, snapped to the grid. No bell at all
 * is allowed.
 */
export function nozzleTo(spec: ModuleSpec, x: number, y: number, step: number): number {
    const out = snap(beyondBlock(spec, x, y), step);
    const exit = engineGeometry(spec).exitWidth;
    return out > 0 && exit > 0 ? round((out / exit) * 1000) / 1000 : 0;
}

/** The least a claw's arms can be dragged to where the grid is off, metres. */
const MIN_REACH = 0.1;

/** A claw's reach when its arms' tips are dragged to a point, metres, snapped to the grid. */
export function clawReachTo(spec: ModuleSpec, x: number, y: number, step: number): number {
    const least = max(MIN_REACH, step);
    const wanted = max(least, snap(beyondBlock(spec, x, y), step));
    return round(min(wanted, MAX_CLAW_REACH) * 1000) / 1000;
}

/**
 * A hull gun's barrel in calibres when its muzzle is dragged to a point: whole
 * calibres unless `exact`, and at least one.
 */
export function barrelCalibresTo(spec: ModuleSpec, x: number, y: number, exact: boolean): number {
    const calibre = hullMountGeometry(spec).outletWidth / BARREL_OUTER_CALIBRES;
    const wanted = beyondBlock(spec, x, y) / calibre;
    // A rail gun's rails may stop at its block.
    const least = spec.kind === "railGun" ? 0 : 1;
    const held = wanted < least ? least : wanted > MAX_BARREL_CALIBRES ? MAX_BARREL_CALIBRES : wanted;
    return exact ? round(held * 1000) / 1000 : max(least, Math.floor(held));
}

/** Which handle a point is within reach of — the nearest of them — or -1. */
export function handleAt(handles: readonly Handle[], x: number, y: number, scale: number): number {
    let found = -1;
    let nearest = HANDLE_GRAB_PX / scale;
    for (let i = 0; i < handles.length; i++) {
        const handle = handles[i]!;
        const dx = handle.x - x;
        const dy = handle.y - y;
        // A turn arrow is taken anywhere along it, not only at its middle.
        const distance =
            handle.kind === "rotate" && handle.fromX !== undefined && handle.fromY !== undefined
                ? fromTurnArrow(handle.x, handle.y, handle.fromX, handle.fromY, x, y, scale)
                : sqrt(dx * dx + dy * dy);
        if (distance > nearest) continue;
        found = i;
        nearest = distance;
    }
    return found;
}

/**
 * The size a module takes when a size handle is dragged to a point, and how far
 * its position moves so the opposite corner or edge stays put.
 *
 * A dimension the handle is not on keeps its size and its middle, so an edge
 * changes one dimension only. The size snaps rather than the dragged face, so a
 * module whose faces were on the grid keeps them there.
 *
 * With `fromCentre` the opposite face moves as far the other way instead, so
 * the middle stays put: what a module on a ship's centre line needs to stay
 * on it. The dragged face's movement snaps then, so both faces move by whole
 * grid steps. It may be given for each of the module's dimensions apart, as
 * `centreLineAxes` gives it.
 *
 * `step` may be given for each dimension apart too, so a face lined up with
 * something sits exactly there while the other is still put on the grid.
 *
 * `dx`/`dy` are in the blueprint's frame, for `movePlacement` on the module
 * itself rather than its copy's instance, so every copy of a shared part moves
 * the same way within its own frame and a mirrored pair stays mirrored.
 */
export function resizedTo(
    spec: ModuleSpec,
    handle: Pick<Handle, "along" | "across">,
    x: number,
    y: number,
    step: number | { along: number; across: number },
    fromCentre: boolean | Axes = false,
): { length: number; width: number; dx: number; dy: number } {
    const steps = typeof step === "number" ? { along: step, across: step } : step;
    const centred: Axes = typeof fromCentre === "boolean" ? { along: fromCentre, across: fromCentre } : fromCentre;
    const angle = spec.angle ?? 0;
    const c = cos(angle);
    const s = sin(angle);
    const mid = blockCentre(spec);
    // The pointer in the module's own frame, from its middle.
    const px = (x - mid.x) * c + (y - mid.y) * s;
    const py = -(x - mid.x) * s + (y - mid.y) * c;

    // Never below one step of the grid either: at a zoom where the grid is ten
    // metres, half a metre is not something the drag could have said, and it
    // would put the face off the grid its neighbours abut on.
    const side = (face: number, half: number, pointer: number, held: number, aboutMiddle: boolean, step: number) => {
        if (face === 0) return { size: held, middle: 0 };
        if (aboutMiddle) {
            const size = max(MIN_SIZE, step, held + 2 * snap(face * pointer - half, step));
            return { size, middle: 0 };
        }
        const anchor = -face * half;
        const size = max(MIN_SIZE, step, snap(face * (pointer - anchor), step));
        return { size, middle: anchor + (face * size) / 2 };
    };
    const along = side(handle.along, spec.length / 2, px, spec.length, centred.along, steps.along);
    const across = side(handle.across, spec.width / 2, py, spec.width, centred.across, steps.across);

    // Where the new box's middle is, then where the position must be to put it there.
    const centreX = mid.x + along.middle * c - across.middle * s;
    const centreY = mid.y + along.middle * s + across.middle * c;
    const offset = blockCentre({
        ...spec,
        x: 0,
        y: 0,
        length: along.size,
        width: across.size,
    });
    return {
        length: tidy(along.size),
        width: tidy(across.size),
        dx: tidy(centreX - offset.x - spec.x),
        dy: tidy(centreY - offset.y - spec.y),
    };
}

/** One flag for each of a module's dimensions: its length, and its width. */
export interface Axes {
    readonly along: boolean;
    readonly across: boolean;
}

/**
 * Which of a module's dimensions lie across the ship's centre line, for a
 * module whose middle is on it and that is squarely along or across it: sized
 * about the middle, so that it stays on the line.
 */
export function centreLineAxes(spec: ModuleSpec): Axes {
    const mid = blockCentre(spec);
    if (abs(mid.y) > CENTRE_LINE_TOLERANCE) return NEITHER;
    const angle = spec.angle ?? 0;
    // |sin| is how far the length turns across the line.
    const across = abs(sin(angle));
    if (across < CENTRE_LINE_TOLERANCE) return { along: false, across: true };
    if (abs(across - 1) < CENTRE_LINE_TOLERANCE) return { along: true, across: false };
    return NEITHER;
}

const NEITHER: Axes = { along: false, across: false };
/** Metres, and sines, within which a module is taken as on the centre line and square to it. */
const CENTRE_LINE_TOLERANCE = 1e-6;

/**
 * The corners a shaped module takes when one of them is dragged to a point,
 * and how far its position moves so the other two stay where they were.
 *
 * In the module's own frame, like the corners themselves, so every copy of a
 * shared part is reshaped the same way within its own frame and a mirrored
 * pair stays mirrored. The dragged corner snaps in the layout's frame rather
 * than the module's, so a corner put on the grid lands on it whatever the
 * module is turned to.
 *
 * Null when the three corners would no longer enclose anything: a corner
 * dragged onto the line between the other two is not a smaller module but no
 * module at all, and the drag simply stops there.
 */
export function vertexTo(
    spec: ModuleSpec,
    index: number,
    x: number,
    y: number,
    step: number,
): { vertices: number[]; dx: number; dy: number } | null {
    const triangle = shapeOf(spec);
    if (triangle === null || index < 0 || index * 2 >= triangle.length) return null;
    const angle = spec.angle ?? 0;
    const c = cos(angle);
    const s = sin(angle);
    const mid = moduleCentre(spec);
    const px = snap(x, step) - mid.x;
    const py = snap(y, step) - mid.y;
    const moved = triangle.slice();
    moved[index * 2] = px * c + py * s;
    moved[index * 2 + 1] = -px * s + py * c;

    const shape = normalizeShape(moved);
    if (shape === null) return null;
    // The re-centring is in the module's own frame; a move is in the layout's.
    return {
        vertices: shape.vertices,
        dx: tidy(shape.dx * c - shape.dy * s),
        dy: tidy(shape.dx * s + shape.dy * c),
    };
}

/** A seam as the editor draws and drags it: `sim`'s seam with a handle on it. */
export interface Seam extends SharedFace {
    handle: Handle;
}

/**
 * The seam between two modules, or null unless they are square to each other
 * and joined along a face. The handle is at the middle of the part they share.
 */
export function seamBetween(a: ModuleSpec, b: ModuleSpec): Seam | null {
    const seam = sharedFace(a, b);
    if (seam === null) return null;
    return {
        ...seam,
        handle: { kind: "seam", x: seam.x, y: seam.y, along: 0, across: 0, angle: seam.angle },
    };
}

/**
 * Both modules' new sizes and moves when their seam is dragged to a point: the
 * shared face moves along its normal by a snapped amount, one module growing
 * as the other shrinks, and neither going below `MIN_SIZE`.
 */
export function seamTo(
    a: ModuleSpec,
    b: ModuleSpec,
    seam: Seam,
    x: number,
    y: number,
    step: number,
): { a: ReturnType<typeof resizedTo>; b: ReturnType<typeof resizedTo> } {
    const wanted = snap((x - seam.x) * seam.nx + (y - seam.y) * seam.ny, step);
    const moved = shiftSeam(a, b, seam, wanted, MIN_SIZE);
    const change = (was: ModuleSpec, now: ModuleSpec) => ({
        length: now.length,
        width: now.width,
        dx: tidy(now.x - was.x),
        dy: tidy(now.y - was.y),
    });
    return { a: change(a, moved.a), b: change(b, moved.b) };
}

/** Rounds away the last-bit noise a turned frame leaves, so a file does not gain 1e-16s. */
function tidy(value: number): number {
    const tidied = round(value * 1e9) / 1e9;
    // A negative zero is a frame turned half round, not a direction.
    return tidied === 0 ? 0 : tidied;
}

/**
 * The facing a module takes when its turn arrow is dragged to a point: the direction
 * from the module to the pointer, snapped to `stepDegrees` and returned in
 * radians.
 *
 * Snapped in **degrees** although the answer is radians, because degrees are
 * what the layout is written in and what the panel shows. Rounding to a
 * multiple of 15° in radians and converting back lands on -74.99999999999999
 * as often as on -75, which is a number nobody typed appearing in a file and
 * in the box beside the ship.
 *
 * In the blueprint's frame, like everything else drawn — a module inside a
 * turned or mirrored assembly is written in another, and converting between the
 * two is the caller's job, as it is for a drag.
 *
 * `drawn` are the angles the rest of the design is already laid out at, which
 * a facing lands on as readily as on an increment: a ship with a wedge in it
 * has a diagonal that nothing on a 15° grid can be laid along.
 */
export function facingTo(spec: ModuleSpec, x: number, y: number, stepDegrees: number, drawn: readonly number[] = []): number {
    const bearing = radiansToDegrees(atan2(y - spec.y, x - spec.x));
    return degreesToRadians(snapBearing(bearing, stepDegrees, drawn));
}
