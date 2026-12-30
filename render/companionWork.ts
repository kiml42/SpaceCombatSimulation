import { CompanionTask } from "../sim/index.js";
import { workOf, type CompanionPose } from "./companion.js";
import type { Scrape } from "./companionPoses.js";
import { hash } from "./scars.js";

/**
 * The light and sparks of the companion's tools at work, and the sparks its
 * feet strike as it skids in to land. Worked out afresh
 * each frame from the time, so a pause holds them and a rewind shows them
 * again. Drawn only. DOM-free, so it is unit-tested.
 */

/** What its tools give off at each task: its light, how far that reaches, m, how bright, and its sparks a second. */
interface Works {
    readonly light: string;
    readonly reach: number;
    readonly bright: number;
    readonly sparks: number;
}

const WORKS: Readonly<Record<CompanionTask, Works | null>> = {
    [CompanionTask.None]: null,
    [CompanionTask.Weld]: { light: "#9fd0ff", reach: 0.65, bright: 0.75, sparks: 26 },
    // Cutting is duller and throws more of what it cuts.
    [CompanionTask.Cut]: { light: "#ffc27a", reach: 0.5, bright: 0.55, sparks: 44 },
};

/** Times a second the light flickers. */
const FLICKERS = 30;
/** How long a spark flies, s, at the least and the most, and how fast, m/s, across the hull and up off it. */
const SHORTEST = 0.2;
const LONGEST = 0.45;
const ACROSS = 1.8;
const UP_LEAST = 0.8;
const UP_MOST = 2.3;
/** How far each is drawn back along its way, s of flight. */
export const SPARK_TRAIL = 0.035;

/** What the tools light, or null while they are out. */
export function workLight(
    pose: CompanionPose,
    time: number,
): { x: number; y: number; reach: number; colour: string; bright: number } | null {
    const works = WORKS[pose.task];
    if (works === null) return null;
    const flicker = 0.65 + 0.35 * hash(Math.floor(time * FLICKERS), 17, 3);
    const { x, y } = workOf(pose);
    return { x, y, reach: works.reach * flicker, colour: works.light, bright: works.bright * flicker };
}

/** Told of a spark in the air: where it is, how high, its velocity and how far through its life it is, 0 to 1. */
export type SparkVisit = (x: number, y: number, z: number, vx: number, vy: number, vz: number, t: number) => void;

/** Each spark in the air at `time` off the companion's work. */
export function workSparks(pose: CompanionPose, time: number, visit: SparkVisit): void {
    const works = WORKS[pose.task];
    if (works === null) return;
    const { x, y } = workOf(pose);
    sparksFrom(x, y, time, works.sparks, 7, 1, visit);
}

/** Each spark in the air at `time` off work at (`x`, `y`) that throws `rate` a second, `lively` times as fast as the companion's; `seed` is for each worker's own. */
export function sparksFrom(x: number, y: number, time: number, rate: number, seed: number, lively: number, visit: SparkVisit): void {
    const last = Math.floor(time * rate);
    for (let n = last; n > last - Math.ceil(LONGEST * rate); n--) {
        const life = SHORTEST + (LONGEST - SHORTEST) * hash(n, 1, seed);
        const age = time - n / rate;
        if (age >= life) continue;
        const way = 2 * Math.PI * hash(n, 2, seed);
        const speed = lively * ACROSS * Math.sqrt(hash(n, 3, seed));
        const vx = speed * Math.cos(way);
        const vy = speed * Math.sin(way);
        const vz = lively * (UP_LEAST + (UP_MOST - UP_LEAST) * hash(n, 4, seed));
        visit(x + vx * age, y + vy * age, 0.03 + vz * age, vx, vy, vz, age / life);
    }
}

/** The share of scrapes that strike a spark, and how many a foot torn loose does. */
const STRIKES = 0.4;
const TORN_SPARKS = 9;
/** How far either side of the way the foot was dragged they fly, radians. */
const FAN = 0.7;

/** Each spark still in the air off a scrape, as `workSparks` has them. */
export function scrapeSparks({ x0, y0, x1, y1, age, torn, n }: Scrape, visit: SparkVisit): void {
    if (age >= LONGEST) return;
    const count = torn > 0 ? Math.ceil(torn * TORN_SPARKS) : hash(n, 1, 11) < STRIKES ? 1 : 0;
    const along = Math.atan2(y1 - y0, x1 - x0);
    for (let k = 0; k < count; k++) {
        const life = SHORTEST + (LONGEST - SHORTEST) * hash(n, k, 12);
        if (age >= life) continue;
        const way = along + FAN * (2 * hash(n, k, 13) - 1);
        const speed = ACROSS * (0.4 + 0.6 * hash(n, k, 14));
        const vx = speed * Math.cos(way);
        const vy = speed * Math.sin(way);
        const vz = UP_LEAST + (UP_MOST - UP_LEAST) * hash(n, k, 15);
        visit(x1 + vx * age, y1 + vy * age, 0.03 + vz * age, vx, vy, vz, age / life);
    }
}
