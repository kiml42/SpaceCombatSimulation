import { clawReach, type ModuleSpec, TubeFlow } from "../sim/index.js";
import { sparksFrom, type SparkVisit } from "./companionWork.js";
import { RESOURCE_COLOURS } from "./resources.js";
import { hash } from "./scars.js";

/**
 * The fuel tube down the middle of a claw, as every view draws it: a steel
 * nozzle on its block, and a clear tube out of it to what the claw holds, the
 * fuel seen going down it. How far out it is comes from the battle
 * (`ShipView.clawTube`). DOM-free, so it is unit-tested.
 */

/** How a claw's tube is this frame. */
export interface TubePose {
    /** Where its tip is, metres from the front of the claw's block. */
    tip: number;
    /** Whether it is cutting into what it touches. */
    cutting: boolean;
    flow: TubeFlow;
    /** The battle's time, which the fuel in it moves by. */
    time: number;
}

/** What its clear wall is tinted, and how much of that shows. */
export const TUBE_GLASS = "#cfe3ea";
export const TUBE_GLASS_SHOWS = 0.35;
/** The fuel in it, and the lighter and darker flecks that roughen it. */
export const TUBE_FUEL = RESOURCE_COLOURS.fuel;
export const TUBE_FLECK_LIGHT = "#4bd3c6";
export const TUBE_FLECK_DARK = "#25aa9e";
/** What its tip glows while it melts ice. */
export const TUBE_HEAT = "#ff8a3c";

/** How wide the fuel in it is, and its nozzle and tip, as shares of its own width. */
export const TUBE_BORE = 0.72;
export const TUBE_COLLAR = 1.25;
/** How long its tip is, in tube radii. */
export const TUBE_TIP = 0.5;

/** How thick a tube is either side of its middle, metres: thin enough to pass between the arms' points. */
export function tubeRadius(spec: ModuleSpec): number {
    return Math.min(0.2 * (spec.width / 2), 0.2 * clawReach(spec));
}

/** How far the nozzle it comes out of stands off the block, metres. */
export function tubeNozzle(spec: ModuleSpec): number {
    return 0.1 * clawReach(spec);
}

/** Where its tip is, metres from its block, `stage` of the way on (`ShipView.clawTube`) to a surface `ahead` off. */
export function tubeTip(spec: ModuleSpec, stage: number, ahead: number): number {
    const nozzle = tubeNozzle(spec);
    const reach = clawReach(spec);
    const out = Math.min(1, Math.max(0, stage));
    // Easing off as it comes up to the surface, then sinking in as it cuts.
    const eased = out * (2 - out);
    const sunk = Math.max(0, stage - 1) * 0.5 * tubeRadius(spec);
    return Math.max(nozzle, nozzle + (Math.min(ahead, reach) - nozzle) * eased + sunk);
}

/** Flecks are laid in rows this far apart, so many a row, all moving this fast, in tube radii and tube radii a second. */
const FLECK_ROWS = 0.5;
const FLECKS_A_ROW = 4;
const FLECK_SPEED = 7.5;
/** How long a fleck is, and how thick either side of its middle, at least and at most, in tube radii. */
const FLECK_LONG = [0.6, 1.8] as const;
const FLECK_THICK = [0.07, 0.2] as const;

/** A fleck in the fuel: its ends along the tube, how far round from the top of it, radians, its half thickness, and whether it is the lighter kind. */
export type EachFleck = (x0: number, x1: number, round: number, thick: number, light: boolean) => void;

/** The flecks that roughen the fuel flowing in a tube, each keeping its shape as it moves towards the block. */
export function tubeFlecks(spec: ModuleSpec, tube: TubePose, each: EachFleck): void {
    if (tube.flow === TubeFlow.None) return;
    const radius = tubeRadius(spec);
    const from = tubeNozzle(spec);
    const apart = FLECK_ROWS * radius;
    const moved = tube.time * FLECK_SPEED * radius;
    const between = ([least, most]: readonly [number, number], share: number): number => (least + (most - least) * share) * radius;
    for (let row = Math.floor((from + moved - FLECK_LONG[1] * radius) / apart) - 1; row * apart - moved < tube.tip; row++) {
        for (let k = 0; k < FLECKS_A_ROW; k++) {
            const start = (row + hash(row, k, 41)) * apart - moved;
            const x0 = Math.max(from, start);
            const x1 = Math.min(tube.tip, start + between(FLECK_LONG, hash(row, k, 42)));
            if (x1 <= x0) continue;
            each(x0, x1, Math.PI * (hash(row, k, 43) - 0.5), between(FLECK_THICK, hash(row, k, 44)), hash(row, k, 45) < 0.5);
        }
    }
}

/** Sparks a second off a tube cutting, and how fast they fly beside the companion's, faster off one wider than this, metres. */
const CUT_SPARKS = 45;
const CUT_LIVELY = 1.3;
const CUT_WIDE = 0.15;

/** Each spark in the air off a tube `radius` thick cutting at (`x`, `y`); `seed` is for each claw's own. */
export function tubeSparks(x: number, y: number, radius: number, seed: number, time: number, visit: SparkVisit): void {
    sparksFrom(x, y, time, CUT_SPARKS, 1009 + seed, CUT_LIVELY * Math.max(1, radius / CUT_WIDE), visit);
}
