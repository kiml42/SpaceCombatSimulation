import { abdomenFacets, cellLevel, type Facet, GAUGE_CELLS, gaugeCell, headFacets, type Shell } from "./companion.js";

/**
 * A repair robot's shape: the companion's kin, and built from the same
 * panels, but with its head tucked into its abdomen, two eyes, and its legs
 * never showing past its body. There may be hundreds, so nothing of it moves
 * but the whole. Both renderers draw it from here. DOM-free, so it is
 * unit-tested.
 *
 * In metres from its middle: x ahead, y to its left, z up.
 */

export const ROBOT_HEAD: Shell = { x: 0.36, z: -0.03, a: 0.24, b: 0.24, c: 0.2 };
export const ROBOT_BODY: Shell = { x: -0.13, a: 0.46, b: 0.41, c: 0.35 };
/** Nose to tail, m. */
export const ROBOT_LENGTH = ROBOT_HEAD.x + ROBOT_HEAD.a - ROBOT_BODY.x + ROBOT_BODY.a;
/** How far below its middle its flat bottom is, m: half way down the panels below its widest, so it tapers in a little. */
export const ROBOT_BOTTOM = 0.085;
/** How high its middle is over the hull, m: its bottom just clear of it. */
export const ROBOT_HEIGHT = ROBOT_BOTTOM + 0.015;
/** How far it tips nose down to work, radians, and how much higher it stands for its nose to stay clear of the hull, m. */
export const ROBOT_TILT = 0.16;
export const ROBOT_TILT_LIFT = Math.sin(ROBOT_TILT) * (ROBOT_HEAD.x + ROBOT_HEAD.a);

export const ROBOT_HEAD_FACETS: readonly Facet[] = flatBottomed(headFacets(ROBOT_HEAD), ROBOT_HEAD.x);
export const ROBOT_BODY_FACETS: readonly Facet[] = flatBottomed(abdomenFacets(ROBOT_BODY), ROBOT_BODY.x);

/** What of a shell's panels about `middle` is above its bottom, and a panel closing it off there. */
function flatBottomed(facets: readonly Facet[], middle: number): Facet[] {
    const floor = -ROBOT_BOTTOM;
    const kept: Facet[] = [];
    const rim: number[][] = [];
    for (const { points, normal } of facets) {
        const cut: number[] = [];
        for (let k = 0; k < points.length; k += 3) {
            const from = points.slice(k, k + 3);
            const next = (k + 3) % points.length;
            const to = points.slice(next, next + 3);
            if (from[2]! >= floor) cut.push(...from);
            if (from[2]! >= floor === to[2]! >= floor) continue;
            const share = (floor - from[2]!) / (to[2]! - from[2]!);
            const across = [from[0]! + (to[0]! - from[0]!) * share, from[1]! + (to[1]! - from[1]!) * share, floor];
            cut.push(...across);
            // Once for the two panels that share the edge.
            if (from[2]! >= floor) rim.push(across);
        }
        if (cut.length >= 9) kept.push({ points: cut, normal });
    }
    // Clockwise from above, so anticlockwise from below.
    rim.sort((p, q) => Math.atan2(q[1]!, q[0]! - middle) - Math.atan2(p[1]!, p[0]! - middle));
    kept.push({ points: rim.flat(), normal: [0, 0, -1] });
    return kept;
}

/** Its eyes: how far ahead of its head's middle and aside, and how big. */
const EYE = { x: 0.14, y: 0.093 };
export const ROBOT_EYE = 0.072;

/** Where its eye on `side` is, on its head's shell. */
export function robotEye(side: number): [number, number, number] {
    const { x, z = 0, a, b, c } = ROBOT_HEAD;
    return [x + EYE.x, side * EYE.y, z + 0.92 * c * Math.sqrt(1 - (EYE.x / a) ** 2 - (EYE.y / b) ** 2)];
}

export const ROBOT_TOOL_WIDTH = 0.034;
export const ROBOT_TIP_WIDTH = 0.02;

/** Its tool on `side`: where it meets the head, where its steel tip starts, and its point. */
export function robotTool(side: number): readonly [number[], number[], number[]] {
    const { x, a } = ROBOT_HEAD;
    const nose = x + a;
    return [
        [x + 0.8 * a, 0.072 * side, -0.035],
        [nose + 0.055, 0.06 * side, -0.05],
        [nose + 0.105, 0.024 * side, -ROBOT_BOTTOM],
    ];
}

/** Its gauges' cells showing `charge` down its left and `metal` down its right: told of the level in each with any. */
export function robotCells(charge: number, metal: number, visit: (cell: Facet, side: number) => void): void {
    for (const side of [1, -1]) {
        for (let k = 0; k < GAUGE_CELLS; k++) {
            const level = Math.round(cellLevel(side > 0 ? charge : metal, k) * CELL_STEPS);
            if (level > 0) visit(filled(side, k, level), side);
        }
    }
}

/** Every cell's window, empty. */
export const ROBOT_WINDOWS: readonly Facet[] = [1, -1].flatMap((side) =>
    Array.from({ length: GAUGE_CELLS }, (_, k) => gaugeCell(side, k, undefined, ROBOT_BODY)),
);

/** Steps a cell is seen to fill in, so that the few shapes it takes are worked out once. */
const CELL_STEPS = 6;
const cells = new Map<number, Facet>();
function filled(side: number, k: number, level: number): Facet {
    const key = (side > 0 ? 0 : 1000) + 100 * k + level;
    let cell = cells.get(key);
    if (cell === undefined) cells.set(key, (cell = gaugeCell(side, k, level / CELL_STEPS, ROBOT_BODY)));
    return cell;
}
