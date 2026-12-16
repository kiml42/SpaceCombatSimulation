import { hullMountGeometry, math, type ModuleSpec } from "../sim/index.js";

const { cos, sin, PI } = math;

/** Straight edges each rounded corner, or a platform's disc, is drawn with a quarter turn of. */
const ARC_STEPS = 6;

const blocks = new WeakMap<ModuleSpec, number[]>();

/**
 * A hull mount's block as a polygon in its module's own frame, `x, y` pairs
 * from `-length / 2` aft, wound as a box's are: a box, or a pillbox's box with
 * its two front corners rounded (`HullMountGeometry.nose`), as `collision.ts`
 * meets it.
 */
export function hullBlockPolygon(spec: ModuleSpec): number[] {
    let points = blocks.get(spec);
    if (points !== undefined) return points;
    const mount = hullMountGeometry(spec);
    const l = spec.length / 2;
    const w = spec.width / 2;
    const front = -l + mount.blockLength;
    const r = mount.nose;
    if (!(r > 0)) {
        points = [-l, -w, front, -w, front, w, -l, w];
    } else {
        points = [-l, -w];
        corner(points, front - r, -w + r, r, -PI / 2);
        corner(points, front - r, w - r, r, 0);
        points.push(-l, w);
    }
    blocks.set(spec, points);
    return points;
}

/** A quarter turn of a circle of `r` round `(cx, cy)`, anticlockwise from `from` radians. */
function corner(out: number[], cx: number, cy: number, r: number, from: number): void {
    for (let k = 0; k <= ARC_STEPS; k++) {
        const a = from + (k / ARC_STEPS) * (PI / 2);
        out.push(cx + cos(a) * r, cy + sin(a) * r);
    }
}

/** A disc of `r` round `(cx, cy)` as a polygon, anticlockwise. */
export function discPolygon(cx: number, cy: number, r: number): number[] {
    const out: number[] = [];
    for (let k = 0; k < ARC_STEPS * 4; k++) {
        const a = (k / (ARC_STEPS * 4)) * 2 * PI;
        out.push(cx + cos(a) * r, cy + sin(a) * r);
    }
    return out;
}

/** Where a platform's disc sits in its module's frame, and how big it is; null on any other step. */
export function platformDisc(spec: ModuleSpec): { x: number; y: number; radius: number } | null {
    const mount = hullMountGeometry(spec);
    if (!(mount.platform > 0)) return null;
    return { x: -spec.length / 2 + mount.blockLength, y: 0, radius: mount.platform };
}
