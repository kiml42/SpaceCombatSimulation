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
/** How high its middle is over the hull, m: its belly just clear of it. */
export const ROBOT_HEIGHT = 0.39;
/** How far it tips nose down to work, radians. */
export const ROBOT_TILT = 0.16;

export const ROBOT_HEAD_FACETS: readonly Facet[] = headFacets(ROBOT_HEAD);
export const ROBOT_BODY_FACETS: readonly Facet[] = abdomenFacets(ROBOT_BODY);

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
    const { x, z = 0, a, c } = ROBOT_HEAD;
    const nose = x + a;
    return [
        [x + 0.8 * a, 0.072 * side, z - 0.45 * c],
        [nose + 0.055, 0.06 * side, z - 0.75 * c],
        [nose + 0.105, 0.024 * side, z - c],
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
