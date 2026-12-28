import { CompanionTask } from "../sim/index.js";
import { sparksFrom, type SparkVisit } from "./companionWork.js";
import { robotTool } from "./robot.js";
import { hash } from "./scars.js";

/**
 * The light and sparks of a repair robot's tools: the companion's
 * (render/companionWork.ts) made small, as there may be hundreds at once. It
 * is drawn over the hull and lights nothing round it. Worked out from the time
 * alone, each robot flickering by its own number. DOM-free, so it is
 * unit-tested.
 */

/** How far ahead of its middle its tools' points meet, m. */
export const ROBOT_WORKS_AT = robotTool(1)[2][0]!;
/** How far its glow reaches at its brightest, m. */
export const ROBOT_GLOW = 0.36;

/** Its sparks a second, and how fast they fly beside the companion's. */
const SPARKS = { [CompanionTask.Weld]: 10, [CompanionTask.Cut]: 16 } as const;
const LIVELY = 0.85;
/** Times a second its light flickers, and the share of them it is out for, as it moves its tools. */
const FLICKERS = 20;
const OUT = 0.18;
/** Steps its brightness is seen in, so that the few drawings that takes can be kept. */
const LEVELS = 4;

/** The colour of its light at each task. */
export const robotLight = (task: CompanionTask): string => (task === CompanionTask.Cut ? "#ffb35c" : "#a8d8ff");

/** How bright robot `tag`'s light is at `time`, 0 for out to 1. */
export function robotFlicker(tag: number, task: CompanionTask, time: number): number {
    if (task === CompanionTask.None) return 0;
    // Each out of step with the rest.
    const beat = Math.floor(time * FLICKERS + 7 * hash(tag, 5, 23));
    const bright = hash(beat, tag, 29);
    return bright < OUT ? 0 : Math.ceil(LEVELS * (0.4 + 0.6 * bright)) / LEVELS;
}

/** Each spark in the air at `time` off robot `tag`'s work at (`x`, `y`). */
export function robotSparks(x: number, y: number, tag: number, task: CompanionTask, time: number, visit: SparkVisit): void {
    if (task === CompanionTask.None) return;
    // Its own moment, so that no two robots' sparks fly together.
    sparksFrom(x, y, time + hash(tag, 6, 23), SPARKS[task], 101 + tag, LIVELY, visit);
}
