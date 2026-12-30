import {
    COMPANION_LEGS,
    companionHeight,
    CompanionTask,
    footRest,
    HAND,
    HIP_AHEAD,
    HIP_APART,
    HIP_ASIDE,
    HIP_BELOW,
    LEG_LOWER,
    LEG_UPPER,
    legPlace,
    legSide,
    REST,
    STANDING_HEIGHT,
    WORKS_AHEAD,
} from "../sim/index.js";

/**
 * The companion's shape and how it holds itself: a construction robot with a
 * bulbous abdomen, a small head and eight long thin legs, made for working
 * where there is next to no gravity. Both renderers draw it from here, so it
 * looks the same in each. DOM-free, so it is unit-tested.
 *
 * Its body is one rigid piece, in metres from a point between its hips: x
 * ahead, y to its left, z up. A pose puts that point somewhere over a hull and
 * each foot somewhere on it, as the simulation has them (`sim/companionBody.ts`).
 */

/** One of its two shells: an ellipsoid `x` ahead of the body's middle and `z` above it, half its length, width and height. */
export interface Shell {
    readonly x: number;
    readonly z?: number;
    readonly a: number;
    readonly b: number;
    readonly c: number;
}

export const HEAD: Shell = { x: 0.2, a: 0.28, b: 0.27, c: 0.22 };
export const ABDOMEN: Shell = { x: -0.45, a: 0.52, b: 0.46, c: 0.42 };

export const LEGS = COMPANION_LEGS;
export const LEG_WIDTH = 0.06;

/** The size of a leg's joints: hip, knee and foot. */
export const JOINTS = [0.06, 0.062, 0.042] as const;

/** Its eyes, on its left; the other pair mirrors them. */
export const EYES = [
    { x: 0.19, y: 0.1, r: 0.085 },
    { x: 0.11, y: 0.21, r: 0.042 },
] as const;

/** How it holds itself, in whatever frame its hull is in. */
export interface CompanionPose {
    x: number;
    y: number;
    heading: number;
    /** How high its middle is over the hull's surface. */
    height: number;
    /** How far its body tips nose down, radians. */
    tilt: number;
    /** How far it has leant in to work, 0 to 1, and what its tools are at. */
    leaning: number;
    task: CompanionTask;
    /** Each foot: x, y, and how high off the surface. */
    readonly feet: Float64Array;
}

export function newPose(): CompanionPose {
    return {
        x: 0,
        y: 0,
        heading: 0,
        height: STANDING_HEIGHT,
        tilt: 0,
        leaning: 0,
        task: CompanionTask.None,
        feet: new Float64Array(3 * LEGS),
    };
}

/** How long leg `k` is against the long ones. */
const lengthOf = (k: number): number => (legPlace(k) === 0 ? HAND : 1);

/** Where leg `k` joins the body, in the body's frame. */
export function hipOf(k: number, out: number[] | Float64Array, at = 0): void {
    out[at] = HIP_AHEAD - HIP_APART * legPlace(k);
    out[at + 1] = legSide(k) * HIP_ASIDE;
    out[at + 2] = -HIP_BELOW;
}

/** Stand at (`x`, `y`) facing `heading`, `folded` from 0, standing, to 1, nestled down, each foot where it rests. */
export function stand(pose: CompanionPose, x: number, y: number, heading: number, folded = 0): CompanionPose {
    pose.x = x;
    pose.y = y;
    pose.heading = heading;
    pose.height = companionHeight(folded);
    pose.tilt = 0;
    pose.leaning = 0;
    pose.task = CompanionTask.None;
    for (let k = 0; k < LEGS; k++) {
        footRest(k, x, y, heading, folded);
        pose.feet[3 * k] = REST.x;
        pose.feet[3 * k + 1] = REST.y;
        pose.feet[3 * k + 2] = 0;
    }
    return pose;
}

/** Body point `p` as the pose holds it, in the pose's frame: tipped about the body's middle, turned, and moved. */
export function place(pose: CompanionPose, px: number, py: number, pz: number, out: number[] | Float64Array, at = 0): void {
    const ct = Math.cos(pose.tilt);
    const st = Math.sin(pose.tilt);
    const ahead = px * ct + pz * st;
    const c = Math.cos(pose.heading);
    const s = Math.sin(pose.heading);
    out[at] = pose.x + ahead * c - py * s;
    out[at + 1] = pose.y + ahead * s + py * c;
    out[at + 2] = pose.height - px * st + pz * ct;
}

/** Leg `k` as the pose holds it, into `out`: hip, knee and foot, x, y and z each, its knee up, or a working hand's out to the side. A foot out of reach is as near as the leg goes. */
export function legOf(pose: CompanionPose, k: number, out: Float64Array): void {
    hipOf(k, out);
    place(pose, out[0]!, out[1]!, out[2]!, out);
    const a = LEG_UPPER * lengthOf(k);
    const b = LEG_LOWER * lengthOf(k);
    let dx = pose.feet[3 * k]! - out[0]!;
    let dy = pose.feet[3 * k + 1]! - out[1]!;
    let dz = pose.feet[3 * k + 2]! - out[2]!;
    const far = Math.max(1e-6, Math.sqrt(dx * dx + dy * dy + dz * dz));
    dx /= far;
    dy /= far;
    dz /= far;
    const span = Math.min((a + b) * 0.995, Math.max(Math.abs(a - b) + 1e-3, far));
    // The knee, where circles round the hip and the foot cross, on the upper side.
    const along = (a * a - b * b + span * span) / (2 * span);
    const off = Math.sqrt(Math.max(0, a * a - along * along));
    const flat = Math.sqrt(dx * dx + dy * dy);
    let nx = flat > 1e-6 ? (-dz * dx) / flat : 1;
    let ny = flat > 1e-6 ? (-dz * dy) / flat : 0;
    let nz = flat;
    if (pose.leaning > 0 && legPlace(k) === 0) {
        // Out, ahead and up, square to the leg: elbows either side of the work.
        const c = Math.cos(pose.heading);
        const s = Math.sin(pose.heading);
        const ox = 0.5 * c - legSide(k) * s;
        const oy = 0.5 * s + legSide(k) * c;
        const oz = 0.55;
        const on = ox * dx + oy * dy + oz * dz;
        const mix = (was: number, to: number): number => was + (to - was) * pose.leaning;
        nx = mix(nx, ox - on * dx);
        ny = mix(ny, oy - on * dy);
        nz = mix(nz, oz - on * dz);
        const size = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nx /= size;
        ny /= size;
        nz /= size;
    }
    out[3] = out[0]! + dx * along + nx * off;
    out[4] = out[1]! + dy * along + ny * off;
    out[5] = out[2]! + dz * along + nz * off;
    out[6] = out[0]! + dx * span;
    out[7] = out[1]! + dy * span;
    out[8] = out[2]! + dz * span;
}

/** A flat panel of a shell: its corners, x, y and z each, anticlockwise from outside, and the way it faces. */
export interface Facet {
    readonly points: readonly number[];
    readonly normal: readonly [number, number, number];
}

function facet(...corners: (readonly number[])[]): Facet {
    const [p, q, r] = corners as [number[], number[], number[]];
    const u = [q[0]! - p[0]!, q[1]! - p[1]!, q[2]! - p[2]!] as const;
    const v = [r[0]! - p[0]!, r[1]! - p[1]!, r[2]! - p[2]!] as const;
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
    const size = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) || 1;
    return { points: corners.flat(), normal: [n[0] / size, n[1] / size, n[2] / size] };
}

/** A head's panels: an icosahedron, each face cut into four and pushed out to the shell. */
export function headFacets(shell: Shell): Facet[] {
    const t = (1 + Math.sqrt(5)) / 2;
    const unit = (p: readonly number[]): number[] => {
        const size = Math.sqrt(p[0]! * p[0]! + p[1]! * p[1]! + p[2]! * p[2]!);
        return p.map((v) => v / size);
    };
    // prettier-ignore
    const corners = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
    // prettier-ignore
    const faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    const out = (p: number[]): number[] => [shell.x + shell.a * p[0]!, shell.b * p[1]!, (shell.z ?? 0) + shell.c * p[2]!];
    return faces.flatMap((face) => {
        const [a, b, c] = face.map((k) => corners[k]!) as [number[], number[], number[]];
        const mid = (p: number[], q: number[]): number[] => unit(p.map((v, k) => v + q[k]!));
        const [d, e, f] = [mid(a, b), mid(b, c), mid(c, a)];
        return [facet(out(a), out(d), out(f)), facet(out(d), out(b), out(e)), facet(out(f), out(e), out(c)), facet(out(d), out(e), out(f))];
    });
}

export const HEAD_FACETS: readonly Facet[] = headFacets(HEAD);

/** The abdomen's panels round, and the bands of them, radians down from straight up. The second band holds the gauges. */
const ROUND = 10;
const BANDS = [0, 0.45, 1.02, 1.55, 2.1, 2.65, Math.PI];
const GAUGE_BAND = 1;

/** An abdomen's corner between bands `band` and `band - 1`, `k` panels round from its left of the nose. */
function corner(shell: Shell, band: number, k: number): number[] {
    const round = ((k + 0.5) / ROUND) * 2 * Math.PI;
    const out = Math.sin(BANDS[band]!);
    return [shell.x + shell.a * out * Math.cos(round), shell.b * out * Math.sin(round), (shell.z ?? 0) + shell.c * Math.cos(BANDS[band]!)];
}

export function abdomenFacets(shell: Shell): Facet[] {
    return BANDS.slice(1).flatMap((_, band) =>
        Array.from({ length: ROUND }, (_unused, k) => {
            const [low, lowNext] = [corner(shell, band + 1, k), corner(shell, band + 1, k + 1)];
            const [highNext, high] = [corner(shell, band, k + 1), corner(shell, band, k)];
            if (band === 0) return facet(low, lowNext, high);
            if (band === BANDS.length - 2) return facet(low, highNext, high);
            return facet(low, lowNext, highNext, high);
        }),
    );
}

export const ABDOMEN_FACETS: readonly Facet[] = abdomenFacets(ABDOMEN);

/** Cells to each gauge, charge down its left and metal down its right, from the front back. */
export const GAUGE_CELLS = ROUND / 2 - 1;
/** How much of its panel a cell fills, across and up, from the middle, and how much of the cell its level does. */
const CELL_ACROSS = 0.76;
const CELL_UP = 0.72;
const LEVEL = 0.86;
/** How far a cell stands proud of its panel, so neither view draws one through the other, m. */
const PROUD = 0.004;

/** How full cell `k` of a gauge at `share` is, 0 to 1: they empty from the back. */
export function cellLevel(share: number, k: number): number {
    return Math.max(0, Math.min(1, share * GAUGE_CELLS - k));
}

/**
 * Gauge cell `k` on the left (`side` 1, charge) or right (-1, metal): its
 * whole window, or, given a `level`, as much of it as that fills.
 */
export function gaugeCell(side: number, k: number, level?: number, shell: Shell = ABDOMEN): Facet {
    // Panel `m` round is centred `m` panels from the nose.
    const m = side > 0 ? k + 1 : ROUND - 1 - k;
    const quad = [
        corner(shell, GAUGE_BAND + 1, m - 1),
        corner(shell, GAUGE_BAND + 1, m),
        corner(shell, GAUGE_BAND, m),
        corner(shell, GAUGE_BAND, m - 1),
    ];
    const { normal } = facet(...quad);
    const inner = level === undefined ? 1 : LEVEL;
    const lift = level === undefined ? PROUD : 2 * PROUD;
    const point = (across: number, up: number): number[] =>
        [0, 1, 2].map((j) => {
            const low = quad[0]![j]! + (quad[1]![j]! - quad[0]![j]!) * across;
            const high = quad[3]![j]! + (quad[2]![j]! - quad[3]![j]!) * across;
            return low + (high - low) * up + normal[j]! * lift;
        });
    const edge = (CELL_ACROSS * inner) / 2;
    // Filling from the front, which is the panel's first side on the left and its second on the right.
    const from = side > 0 ? 0.5 - edge : 0.5 + edge - 2 * edge * (level ?? 1);
    const to = side > 0 ? 0.5 - edge + 2 * edge * (level ?? 1) : 0.5 + edge;
    const half = (CELL_UP * inner) / 2;
    return facet(point(from, 0.5 - half), point(to, 0.5 - half), point(to, 0.5 + half), point(from, 0.5 + half));
}

/** Where eye `k` on `side` is, on the head's shell, in the body's frame. */
export function eyeAt(k: number, side: number): [number, number, number] {
    const eye = EYES[k]!;
    const left = 1 - (eye.x / HEAD.a) ** 2 - (eye.y / HEAD.b) ** 2;
    return [HEAD.x + eye.x, side * eye.y, 0.9 * HEAD.c * Math.sqrt(Math.max(0.02, left))];
}

/** How wide its tools are, and where along each its steel tip starts. */
export const TOOL_WIDTH = 0.04;
export const TIP_WIDTH = 0.022;
const TIP_FROM = 0.55;

/**
 * Its two tools as the pose holds them, into `out`: for each, where it meets
 * the head, where its tip starts and its point, x, y and z each. Short points
 * under its eyes, tucked in under its chin until it leans in to work.
 */
export function toolsOf(pose: CompanionPose, out: Float64Array): void {
    const work = workOf(pose);
    for (let t = 0; t < 2; t++) {
        const side = t === 0 ? 1 : -1;
        const at = 9 * t;
        place(pose, HEAD.x + 0.85 * HEAD.a, 0.07 * side, -0.45 * HEAD.c, out, at);
        place(pose, HEAD.x + 1.12 * HEAD.a, 0.035 * side, -0.75 * HEAD.c, out, at + 6);
        const to = [work.x - 0.025 * side * Math.sin(pose.heading), work.y + 0.025 * side * Math.cos(pose.heading), work.z];
        for (let j = 0; j < 3; j++) {
            out[at + 6 + j] = out[at + 6 + j]! + (to[j]! - out[at + 6 + j]!) * pose.leaning;
            out[at + 3 + j] = out[at + j]! + (out[at + 6 + j]! - out[at + j]!) * TIP_FROM;
        }
    }
}

/** Where its tools meet what it is working on. */
export function workOf(pose: CompanionPose): { x: number; y: number; z: number } {
    return { x: pose.x + WORKS_AHEAD * Math.cos(pose.heading), y: pose.y + WORKS_AHEAD * Math.sin(pose.heading), z: 0.03 };
}
