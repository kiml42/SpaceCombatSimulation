/**
 * The companion's shape and how it holds itself: a construction robot with a
 * bulbous abdomen, a small head and eight long thin legs, made for working
 * where there is next to no gravity. Both renderers draw it from here, so it
 * looks the same in each. DOM-free, so it is unit-tested.
 *
 * Its body is one rigid piece, in metres from a point between its hips: x
 * ahead, y to its left, z up. A pose puts that point somewhere over a hull and
 * each foot somewhere on it.
 */

/** One of its two shells: an ellipsoid `x` ahead of the body's middle, half its length, width and height. */
export interface Shell {
    readonly x: number;
    readonly a: number;
    readonly b: number;
    readonly c: number;
}

export const HEAD: Shell = { x: 0.2, a: 0.28, b: 0.27, c: 0.22 };
export const ABDOMEN: Shell = { x: -0.45, a: 0.52, b: 0.46, c: 0.42 };

/** How high its middle is over the hull, standing, and folded up on its pad. */
export const STANDING_HEIGHT = 1;
export const NESTLED_HEIGHT = 0.4;

export const LEGS = 8;
export const LEG_WIDTH = 0.06;
/** How far a leg reaches out to where its foot rests, and how long its upper and lower links are. */
const REACH = 1.16;
const UPPER = 0.72;
const LOWER = 0.86;
/** The front two are its hands, and shorter. */
const HAND = 0.74;
/** Which way each leg of a side reaches, from the front, radians round from straight ahead. */
const LEG_BEARINGS = [0.52, 1.12, 1.85, 2.55];
/** How far in its feet are drawn when it is folded up, as a share of `REACH`. */
const FOLDED = 0.66;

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
    /** Each foot: x, y, and how high off the surface. */
    readonly feet: Float64Array;
}

export function newPose(): CompanionPose {
    return { x: 0, y: 0, heading: 0, height: STANDING_HEIGHT, tilt: 0, feet: new Float64Array(3 * LEGS) };
}

/** Which side leg `k` is on, 1 for the left, and how far back, 0 for a hand. Legs 0 to 3 are the left's. */
export const legSide = (k: number): number => (k < 4 ? 1 : -1);
export const legPlace = (k: number): number => k % 4;

/** How long leg `k` is against the long ones. */
const lengthOf = (k: number): number => (legPlace(k) === 0 ? HAND : 1);

/** Where leg `k` joins the body, in the body's frame. */
export function hipOf(k: number, out: number[] | Float64Array, at = 0): void {
    out[at] = HEAD.x + 0.17 - 0.11 * legPlace(k);
    out[at + 1] = legSide(k) * HEAD.b * 0.7;
    out[at + 2] = -0.03;
}

/** Stand at (`x`, `y`) facing `heading`, `folded` from 0, standing, to 1, nestled down, each foot where it rests. */
export function stand(pose: CompanionPose, x: number, y: number, heading: number, folded = 0): CompanionPose {
    pose.x = x;
    pose.y = y;
    pose.heading = heading;
    pose.height = STANDING_HEIGHT + (NESTLED_HEIGHT - STANDING_HEIGHT) * folded;
    pose.tilt = 0;
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    for (let k = 0; k < LEGS; k++) {
        const bearing = LEG_BEARINGS[legPlace(k)]!;
        const reach = REACH * lengthOf(k) * (1 + (FOLDED - 1) * folded);
        const ahead = 0.12 + reach * Math.cos(bearing);
        const aside = legSide(k) * reach * Math.sin(bearing);
        pose.feet[3 * k] = x + ahead * c - aside * s;
        pose.feet[3 * k + 1] = y + ahead * s + aside * c;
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

/** Leg `k` as the pose holds it, into `out`: hip, knee and foot, x, y and z each, its knee up. A foot out of reach is as near as the leg goes. */
export function legOf(pose: CompanionPose, k: number, out: Float64Array): void {
    hipOf(k, out);
    place(pose, out[0]!, out[1]!, out[2]!, out);
    const a = UPPER * lengthOf(k);
    const b = LOWER * lengthOf(k);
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
    const nx = flat > 1e-6 ? (-dz * dx) / flat : 1;
    const ny = flat > 1e-6 ? (-dz * dy) / flat : 0;
    out[3] = out[0]! + dx * along + nx * off;
    out[4] = out[1]! + dy * along + ny * off;
    out[5] = out[2]! + dz * along + flat * off;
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

/** The head's panels: an icosahedron, each face cut into four and pushed out to the shell. */
export const HEAD_FACETS: readonly Facet[] = (() => {
    const t = (1 + Math.sqrt(5)) / 2;
    const unit = (p: readonly number[]): number[] => {
        const size = Math.sqrt(p[0]! * p[0]! + p[1]! * p[1]! + p[2]! * p[2]!);
        return p.map((v) => v / size);
    };
    // prettier-ignore
    const corners = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
    // prettier-ignore
    const faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    const out = (p: number[]): number[] => [HEAD.x + HEAD.a * p[0]!, HEAD.b * p[1]!, HEAD.c * p[2]!];
    return faces.flatMap((face) => {
        const [a, b, c] = face.map((k) => corners[k]!) as [number[], number[], number[]];
        const mid = (p: number[], q: number[]): number[] => unit(p.map((v, k) => v + q[k]!));
        const [d, e, f] = [mid(a, b), mid(b, c), mid(c, a)];
        return [facet(out(a), out(d), out(f)), facet(out(d), out(b), out(e)), facet(out(f), out(e), out(c)), facet(out(d), out(e), out(f))];
    });
})();

/** The abdomen's panels round, and the bands of them, radians down from straight up. The second band holds the gauges. */
const ROUND = 10;
const BANDS = [0, 0.45, 1.02, 1.55, 2.1, 2.65, Math.PI];
const GAUGE_BAND = 1;

/** The abdomen's corner between bands `band` and `band - 1`, `k` panels round from its left of the nose. */
function corner(band: number, k: number): number[] {
    const round = ((k + 0.5) / ROUND) * 2 * Math.PI;
    const out = Math.sin(BANDS[band]!);
    return [ABDOMEN.x + ABDOMEN.a * out * Math.cos(round), ABDOMEN.b * out * Math.sin(round), ABDOMEN.c * Math.cos(BANDS[band]!)];
}

export const ABDOMEN_FACETS: readonly Facet[] = BANDS.slice(1).flatMap((_, band) =>
    Array.from({ length: ROUND }, (_unused, k) => {
        const [low, lowNext, highNext, high] = [corner(band + 1, k), corner(band + 1, k + 1), corner(band, k + 1), corner(band, k)];
        if (band === 0) return facet(low, lowNext, high);
        if (band === BANDS.length - 2) return facet(low, highNext, high);
        return facet(low, lowNext, highNext, high);
    }),
);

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
export function gaugeCell(side: number, k: number, level?: number): Facet {
    // Panel `m` round is centred `m` panels from the nose.
    const m = side > 0 ? k + 1 : ROUND - 1 - k;
    const quad = [corner(GAUGE_BAND + 1, m - 1), corner(GAUGE_BAND + 1, m), corner(GAUGE_BAND, m), corner(GAUGE_BAND, m - 1)];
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
