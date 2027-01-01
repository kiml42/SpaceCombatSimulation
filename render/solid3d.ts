import type { ShipView } from "../sim/index.js";

/** How much narrower an engine bell is inside than outside at its throat, as a share of the throat. */
export const BELL_WALL = 0.25;

/**
 * What a context that draws the battle in 3D offers canvas2d.ts, so what it
 * draws flat can stand at the height it belongs at: a flame, a round or a
 * flash is laid along an axis at a height and turned about that axis to face
 * the camera, or about its middle where the axis has no length.
 */
export interface Solid3D {
    /** What is drawn from here on lies along `(x0, y0)` to `(x1, y1)`, in the current transform, `height` metres above the deck's middle. */
    along(x0: number, y0: number, x1: number, y1: number, height: number): void;
    /** What is drawn from here on lies flat `height` metres above the deck's middle, hidden by what is in front of it. */
    on(height: number): void;
    /** What is drawn from here on lies flat on the deck again. */
    flat(): void;
    /**
     * A flame, a cone from its root at (`x0`, `y0`) to its tip at (`x1`, `y1`) in
     * the current transform (`Volumes.flame`), or only the `side` of it above its axis or below.
     * With `throat`, the gas in a bell from its throat to its exit, that share as wide at its throat.
     */
    flame(
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        height: number,
        half: number,
        edge: readonly [number, number, number],
        core: readonly [number, number, number],
        cut: readonly [number, number, number],
        side: -1 | 0 | 1,
        throat?: number,
    ): void;
    /** A puff of vapour round (`x`, `y`) in the current transform, `length` long the way it is going, its colour `0xrrggbb` (`Volumes.puff`). */
    puff(
        x: number,
        y: number,
        dirX: number,
        dirY: number,
        length: number,
        radius: number,
        height: number,
        colour: number,
        alpha: number,
    ): void;
    /** Every flame and puff is drawn here in the frame's order: over what has been drawn so far, and under what is drawn next. */
    volumesHere(): void;
    /** What is drawn from here on fades out as it goes behind what is in front of it, over `depth` metres; 0 for not at all. */
    soften(depth: number): void;
    /** How high module `i`'s top is. */
    moduleTop(ship: ShipView, i: number): number;
    /** How high module `i`'s middle is. */
    moduleLift(ship: ShipView, i: number): number;
    /** How high the top of whatever hull is at world point (`x`, `y`) is: the deck's where there is none. */
    surfaceTop(x: number, y: number): number;
    /** How high a ship's middle is. */
    shipLift(ship: ShipView): number;
    /** How high turret `t`'s barrels are. */
    barrelLift(ship: ShipView, t: number): number;
    /** How high what flies in `layers` (a `HULL_LAYER` / `WEAPONS_LAYER` mask) is. */
    layerHeight(layers: number): number;
}
