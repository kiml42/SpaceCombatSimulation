import { blockCentre, math, moduleOutline, radiansToDegrees, type ModuleSpec } from "../sim/index.js";
import { snap } from "./edit.js";

const { abs, atan2, cos, sin, round, sqrt } = math;

/**
 * What a drag can land on besides the grid: the corners and edges of the
 * modules it is not moving, and the angles the design is already drawn at.
 *
 * The grid is the wrong unit for a ship that is mostly already drawn. A new
 * module wants to sit *against* what is there — flush with a hull's side,
 * cornered into the step between two plates — and on a layout authored on half
 * metres, or turned to 20°, the nearest grid line is never where that is. So
 * everything already drawn offers itself as somewhere to land, and the grid
 * stays as the fallback for a drag that is near nothing.
 *
 * Kept apart from the drags themselves so it can be read: a field is a list of
 * points and segments, and landing on one is arithmetic over that list.
 */

/** How far from a corner, an edge or an angle a drag still lands on it, pixels. */
export const SNAP_WITHIN_PIXELS = 10;

/** The corners and edges a drag may land on, in the blueprint's own frame. */
export interface SnapField {
    /** Corners, as `x, y` pairs. */
    readonly points: readonly number[];
    /** Edges, as `x0, y0, x1, y1` runs. */
    readonly edges: readonly number[];
    /** Whether the ship's centre line, y = 0 the whole way along, may be landed on too. */
    readonly centreLine?: boolean;
}

export const EMPTY_FIELD: SnapField = { points: [], edges: [] };

/**
 * The field a layout offers, leaving out the modules a drag is moving.
 *
 * A module cannot snap to itself, and a module being carried along with it —
 * the rest of an assembly, the other copies of a shared part — would drag its
 * own targets along underneath the pointer.
 */
export function snapField(modules: readonly ModuleSpec[], moving: (index: number) => boolean = () => false, centreLine = false): SnapField {
    const points: number[] = [];
    const edges: number[] = [];
    const outline: number[] = [];
    for (let i = 0; i < modules.length; i++) {
        if (moving(i)) continue;
        const corners = moduleOutline(modules[i]!, outline);
        for (let k = 0; k < corners; k++) {
            const x = outline[k * 2]!;
            const y = outline[k * 2 + 1]!;
            const j = (k + 1) % corners;
            points.push(x, y);
            edges.push(x, y, outline[j * 2]!, outline[j * 2 + 1]!);
        }
    }
    return { points, edges, centreLine };
}

/**
 * Where a point lands, or null if it is near nothing. The centre line is not
 * among what it lands on: what a drag does along the line is the grid's, so
 * each drag takes the line itself.
 *
 * **A corner beats an edge** wherever both are in reach, since every corner is
 * on two edges and landing on the edge instead would be the near miss the snap
 * exists to prevent. Otherwise the nearest, and on an edge that means the
 * nearest point *along* it: a drag near the middle of a long face wants the
 * face, not its ends.
 */
export function landing(field: SnapField, x: number, y: number, within: number): { x: number; y: number } | null {
    if (!(within > 0)) return null;
    let best: { x: number; y: number } | null = null;
    let closest = within;
    const { points, edges } = field;
    for (let i = 0; i < points.length; i += 2) {
        const d = distance(x, y, points[i]!, points[i + 1]!);
        if (d < closest) {
            closest = d;
            best = { x: points[i]!, y: points[i + 1]! };
        }
    }
    if (best !== null) return best;
    for (let i = 0; i < edges.length; i += 4) {
        const on = along(edges[i]!, edges[i + 1]!, edges[i + 2]!, edges[i + 3]!, x, y);
        const d = distance(x, y, on.x, on.y);
        if (d < closest) {
            closest = d;
            best = on;
        }
    }
    return best;
}

/**
 * A point snapped to the field where it is near something, and to the grid
 * where it is not.
 *
 * The field is tried against where the pointer actually is rather than against
 * the grid-snapped point, so being near an edge is a fact about the drag and
 * not about which way the grid happened to round it.
 */
export function landOrGrid(field: SnapField, x: number, y: number, within: number, step: number): { x: number; y: number } {
    // On the centre line, the grid still says where along it.
    const onLine = field.centreLine === true && abs(y) < within;
    return landing(field, x, y, within) ?? { x: snap(x, step), y: onLine ? 0 : snap(y, step) };
}

/**
 * The correction that puts one of a moving module's own corners on the field,
 * or no correction when none of them is near anything.
 *
 * A move is the one drag the pointer does not speak for: what should land on a
 * neighbour's edge is the moving module's own corner, wherever in it the drag
 * was started. The least correction wins, so the corner that is nearly there
 * is the one that goes there and the others follow.
 */
export function alignment(field: SnapField, corners: readonly number[], within: number): { dx: number; dy: number } {
    let dx = 0;
    let dy = 0;
    let closest = within;
    for (let i = 0; i < corners.length; i += 2) {
        const x = corners[i]!;
        const y = corners[i + 1]!;
        const on = landing(field, x, y, closest);
        if (on !== null && distance(x, y, on.x, on.y) < closest) {
            closest = distance(x, y, on.x, on.y);
            dx = on.x - x;
            dy = on.y - y;
        }
        // Onto the centre line straight across it, leaving where along it to the grid.
        if (field.centreLine === true && abs(y) < closest) {
            closest = abs(y);
            dx = 0;
            dy = -y;
        }
    }
    return { dx: tidyMetres(dx), dy: tidyMetres(dy) };
}

/**
 * How far to move some corners across the centre line to put the middle of
 * what they bound on it, or null where that middle is not within reach.
 *
 * A move tries this before `alignment`, which puts a side flush against the
 * line instead: a part on the line is far more often wanted centred on it
 * than beside it, so the middle wins where both are in reach.
 */
export function centring(corners: readonly number[], within: number): number | null {
    if (!(within > 0) || corners.length === 0) return null;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 1; i < corners.length; i += 2) {
        if (corners[i]! < lo) lo = corners[i]!;
        if (corners[i]! > hi) hi = corners[i]!;
    }
    const middle = (lo + hi) / 2;
    return abs(middle) < within ? tidyMetres(-middle) : null;
}

/** Where a size handle's faces land, and what they lined up with. */
export interface FaceLanding {
    /** The pointer, moved across each face that lined up with something. */
    readonly x: number;
    readonly y: number;
    /** Which of the module's dimensions lined up, and so are not put on the grid. */
    readonly along: boolean;
    readonly across: boolean;
    /** What each lined-up face lined up with, as `x0, y0, x1, y1` runs drawn from the face to it. */
    readonly guides: readonly number[];
}

/**
 * The pointer moved so that the faces a size handle drags line up with edges
 * parallel to them, or with the centre line, where any is within reach.
 *
 * Lining up is a matter of the face's line alone, not of touching: two plates
 * side by side are made the same length by the end of one lining up with the
 * end of the other, however far apart they are. The centre line offers a
 * second place besides itself: where the face would leave the module centred
 * on it. `centred` says which dimensions are sized about the middle, which
 * the centre line offers nothing to: the module is on it already.
 */
export function faceLanding(
    spec: ModuleSpec,
    handle: { along: -1 | 0 | 1; across: -1 | 0 | 1 },
    x: number,
    y: number,
    field: SnapField,
    within: number,
    centred: { along: boolean; across: boolean },
): FaceLanding {
    const angle = spec.angle ?? 0;
    const c = cos(angle);
    const s = sin(angle);
    const mid = blockCentre(spec);
    const toU = (wx: number, wy: number): number => (wx - mid.x) * c + (wy - mid.y) * s;
    const toV = (wx: number, wy: number): number => -(wx - mid.x) * s + (wy - mid.y) * c;
    let pu = toU(x, y);
    let pv = toV(x, y);
    const guides: number[] = [];
    /**
     * Lines up a face, in a frame whose first axis runs across it: the face
     * `face` of a module `half` that way and `span` either side along it, its
     * pointer at `p`. Pushes a guide where it lined up with an edge.
     */
    const lineUp = (
        face: number,
        p: number,
        half: number,
        span: number,
        about: boolean,
        frame: (wx: number, wy: number) => [number, number],
    ): number | null => {
        if (face === 0 || !(within > 0)) return null;
        let best = NaN;
        let closest = within;
        let from = 0;
        let to = 0;
        let line = false;
        const { edges } = field;
        for (let i = 0; i < edges.length; i += 4) {
            const [u0, v0] = frame(edges[i]!, edges[i + 1]!);
            const [u1, v1] = frame(edges[i + 2]!, edges[i + 3]!);
            const length = sqrt((u1 - u0) ** 2 + (v1 - v0) ** 2);
            if (!(length > 0) || abs(u1 - u0) > PARALLEL * length) continue;
            const at = (u0 + u1) / 2;
            if (abs(at - p) >= closest) continue;
            closest = abs(at - p);
            best = at;
            from = Math.min(v0, v1);
            to = Math.max(v0, v1);
            line = false;
        }
        if (field.centreLine === true) {
            // The line in this frame, through the layout's (0, 0) and (1, 0).
            const [u0] = frame(0, 0);
            const [u1] = frame(1, 0);
            // On the line, and centred on it: the far face as far the other side.
            // Sized about its middle, neither moves a face anywhere it could want to be.
            const offers = abs(u1 - u0) < PARALLEL && !about ? [u0, 2 * u0 + face * half] : [];
            for (const at of offers) {
                if (abs(at - p) >= closest) continue;
                closest = abs(at - p);
                best = at;
                line = true;
            }
        }
        if (Number.isNaN(best)) return null;
        if (!line) guides.push(best, Math.min(from, -span), best, Math.max(to, span));
        return best;
    };
    // The layout in the module's frame, and back, along each axis.
    const alongFrame = (wx: number, wy: number): [number, number] => [toU(wx, wy), toV(wx, wy)];
    const alongBack = (u: number, v: number): [number, number] => [mid.x + u * c - v * s, mid.y + u * s + v * c];
    const acrossFrame = (wx: number, wy: number): [number, number] => [toV(wx, wy), toU(wx, wy)];
    const acrossBack = (v: number, u: number): [number, number] => alongBack(u, v);
    const u = lineUp(handle.along, pu, spec.length / 2, spec.width / 2, centred.along, alongFrame);
    const guidesAlong = guides.splice(0);
    const v = lineUp(handle.across, pv, spec.width / 2, spec.length / 2, centred.across, acrossFrame);
    const guidesAcross = guides.splice(0);
    if (u !== null) pu = u;
    if (v !== null) pv = v;
    const [wx, wy] = alongBack(pu, pv);
    const drawn: number[] = [];
    for (let i = 0; i < guidesAlong.length; i += 2) drawn.push(...alongBack(guidesAlong[i]!, guidesAlong[i + 1]!));
    for (let i = 0; i < guidesAcross.length; i += 2) drawn.push(...acrossBack(guidesAcross[i]!, guidesAcross[i + 1]!));
    return {
        x: u === null && v === null ? x : tidyMetres(wx),
        y: u === null && v === null ? y : tidyMetres(wy),
        along: u !== null,
        across: v !== null,
        guides: drawn,
    };
}

/** How far off parallel, as a share of its length, an edge may be and still line a face up. */
const PARALLEL = 1e-6;

/** The corners of some modules as `x, y` pairs. */
export function cornersOf(modules: readonly ModuleSpec[]): number[] {
    const out: number[] = [];
    const outline: number[] = [];
    for (const spec of modules) {
        const corners = moduleOutline(spec, outline);
        for (let k = 0; k < corners; k++) out.push(outline[k * 2]!, outline[k * 2 + 1]!);
    }
    return out;
}

/** The same points, moved by a displacement. */
export function offsetBy(points: readonly number[], dx: number, dy: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < points.length; i += 2) out.push(points[i]! + dx, points[i + 1]! + dy);
    return out;
}

/**
 * The bearings a design is already drawn at, in degrees within a right angle.
 *
 * A ship with a module at 20° has a 20° line in it, and the next thing laid
 * along that line wants to be at 20° exactly — which a 15° grid cannot say.
 * Within a right angle because a facing's quadrant is the drag's business:
 * every angle is offered square to itself as well, so a module can be laid
 * along such a line or across it.
 *
 * Triangle edges count as much as facings do, since the whole point of a wedge
 * is the diagonal it draws and the thing most likely to be laid against it is
 * something square to that diagonal.
 */
export function drawnAngles(modules: readonly ModuleSpec[], moving: (index: number) => boolean = () => false): number[] {
    const out: number[] = [];
    const outline: number[] = [];
    const offer = (degrees: number): void => {
        const within = ((degrees % 90) + 90) % 90;
        const tidied = tidyMetres(within);
        if (!out.includes(tidied)) out.push(tidied);
    };
    for (let i = 0; i < modules.length; i++) {
        if (moving(i)) continue;
        const spec = modules[i]!;
        offer(radiansToDegrees(spec.angle ?? 0));
        const corners = moduleOutline(spec, outline);
        if (corners !== 3) continue;
        for (let k = 0; k < corners; k++) {
            const j = (k + 1) % corners;
            offer(radiansToDegrees(atan2(outline[j * 2 + 1]! - outline[k * 2 + 1]!, outline[j * 2]! - outline[k * 2]!)));
        }
    }
    return out;
}

/**
 * A bearing snapped to the nearest of the fixed increments and the angles the
 * design is already drawn at, in degrees.
 *
 * The nearest of all of them rather than the design's by preference: an
 * increment is a line in the design too, and a ship whose first module is at
 * 20° would otherwise be unable to put the second at 0°.
 */
export function snapBearing(degrees: number, step: number, drawn: readonly number[]): number {
    let best = step > 0 ? snap(degrees, step) : degrees;
    if (step <= 0) return best;
    let closest = abs(degrees - best);
    for (const angle of drawn) {
        // Each drawn angle is a line, so it is offered in all four quadrants.
        const nearest = angle + 90 * round((degrees - angle) / 90);
        const off = abs(degrees - nearest);
        if (off < closest) {
            closest = off;
            best = tidyMetres(nearest);
        }
    }
    return best;
}

/** The nearest point of a segment to a point. */
function along(x0: number, y0: number, x1: number, y1: number, x: number, y: number): { x: number; y: number } {
    const ex = x1 - x0;
    const ey = y1 - y0;
    const span = ex * ex + ey * ey;
    if (!(span > 0)) return { x: x0, y: y0 };
    let t = ((x - x0) * ex + (y - y0) * ey) / span;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    // Tidied, because a landing becomes a position in the file: a point two
    // thirds along an edge is a long number, but it should not be a long number
    // ending in 0000000018.
    return { x: tidyMetres(x0 + ex * t), y: tidyMetres(y0 + ey * t) };
}

function distance(ax: number, ay: number, bx: number, by: number): number {
    const dx = ax - bx;
    const dy = ay - by;
    return sqrt(dx * dx + dy * dy);
}

/** Nine places, so a landing is a number somebody could have typed. */
export function tidyMetres(value: number): number {
    const tidied = round(value * 1e9) / 1e9;
    return tidied === 0 ? 0 : tidied;
}
