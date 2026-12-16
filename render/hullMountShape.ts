import { hullMountGeometry, math, type ModuleSpec } from "../sim/index.js";

const { cos, sin, PI } = math;

/** Straight edges each half disc is drawn with. */
const ARC_STEPS = 48;

const outlines = new WeakMap<ModuleSpec, number[]>();
const fronts = new WeakMap<ModuleSpec, number[] | null>();

/** A hull mount's block, in its module's own frame from `-length / 2` aft, wound as a box's are. */
export function hullBlockPolygon(spec: ModuleSpec): number[] {
    const l = spec.length / 2;
    const w = spec.width / 2;
    const face = -l + hullMountGeometry(spec).blockLength;
    return [-l, -w, face, -w, face, w, -l, w];
}

/**
 * What stands out of a hull mount's block's face, as `collision.ts` meets it:
 * a pillbox's cap, or a platform out to its turret and round in front of it;
 * null on any other step. In the module's own frame, wound as a box's are.
 */
export function hullFrontPolygon(spec: ModuleSpec): number[] | null {
    let front = fronts.get(spec);
    if (front !== undefined) return front;
    const mount = hullMountGeometry(spec);
    const w = spec.width / 2;
    const face = -spec.length / 2 + mount.blockLength;
    if (mount.cap > 0) {
        front = [];
        halfDisc(front, face, mount.cap, mount.cap);
    } else if (mount.platform > 0) {
        front = [face, -w];
        halfDisc(front, face + mount.standoff, w, mount.platform);
        front.push(face, w);
    } else {
        front = null;
    }
    fronts.set(spec, front);
    return front;
}

/** The block and what stands out of its face, as one outline: what hides a barrel's root, and what is bevelled. */
export function hullMountOutline(spec: ModuleSpec): number[] {
    let outline = outlines.get(spec);
    if (outline !== undefined) return outline;
    const mount = hullMountGeometry(spec);
    const l = spec.length / 2;
    const w = spec.width / 2;
    const face = -l + mount.blockLength;
    outline = [-l, -w];
    if (mount.cap > 0) halfDisc(outline, face, w, mount.cap);
    else if (mount.platform > 0) halfDisc(outline, face + mount.standoff, w, mount.platform);
    else outline.push(face, -w, face, w);
    outline.push(-l, w);
    outlines.set(spec, outline);
    return outline;
}

/**
 * From `(x, -halfWidth)` round a half disc of `r` centred on `(x, 0)` to
 * `(x, halfWidth)`, anticlockwise, with a straight step in to it either side
 * where it is narrower than `halfWidth`.
 */
function halfDisc(out: number[], x: number, halfWidth: number, r: number): void {
    if (r < halfWidth) out.push(x, -halfWidth);
    for (let k = 0; k <= ARC_STEPS; k++) {
        const a = -PI / 2 + (k / ARC_STEPS) * PI;
        out.push(x + cos(a) * r, sin(a) * r);
    }
    if (r < halfWidth) out.push(x, halfWidth);
}

/**
 * Where an edge of `hullMountOutline` from `(ax, ay)` to `(bx, by)` lies on a
 * pillbox: on its block's flat face beside the cap (`face`), round the cap
 * (`curve`), or elsewhere (null). Null on any other step.
 */
export function capEdge(spec: ModuleSpec, ax: number, ay: number, bx: number, by: number): "face" | "curve" | null {
    const mount = hullMountGeometry(spec);
    if (!(mount.cap > 0)) return null;
    const face = -spec.length / 2 + mount.blockLength;
    const slack = 1e-6 * spec.width;
    if (Math.abs(ax - face) < slack && Math.abs(bx - face) < slack) return "face";
    // On the curve, or on a chord of it, which is a little inside.
    const sag = mount.cap * (1 - cos(PI / ARC_STEPS)) + slack;
    const on = (x: number, y: number): boolean => {
        const d = Math.hypot(x - face, y);
        return d > mount.cap - sag && d < mount.cap + slack && x > face - slack;
    };
    return on(ax, ay) && on(bx, by) ? "curve" : null;
}
