import { CompanionTask } from "../sim/index.js";
import { workOf, type CompanionPose } from "./companion.js";
import { hash } from "./scars.js";

/**
 * The light and sparks of the companion's tools at work. Worked out afresh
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

/** Each spark in the air at `time`: where it is, how high, its velocity and how far through its life it is, 0 to 1. */
export function workSparks(
    pose: CompanionPose,
    time: number,
    visit: (x: number, y: number, z: number, vx: number, vy: number, vz: number, t: number) => void,
): void {
    const works = WORKS[pose.task];
    if (works === null) return;
    const { x, y } = workOf(pose);
    const last = Math.floor(time * works.sparks);
    for (let n = last; n > last - Math.ceil(LONGEST * works.sparks); n--) {
        const life = SHORTEST + (LONGEST - SHORTEST) * hash(n, 1, 7);
        const age = time - n / works.sparks;
        if (age >= life) continue;
        const way = 2 * Math.PI * hash(n, 2, 7);
        const speed = ACROSS * Math.sqrt(hash(n, 3, 7));
        const vx = speed * Math.cos(way);
        const vy = speed * Math.sin(way);
        const vz = UP_LEAST + (UP_MOST - UP_LEAST) * hash(n, 4, 7);
        visit(x + vx * age, y + vy * age, 0.03 + vz * age, vx, vy, vz, age / life);
    }
}
