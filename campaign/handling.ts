import { math, type ShipView } from "../sim/index.js";

/**
 * How the player's ship has turned out to handle since its engines were last
 * changed, judged by how it moves rather than by where they are. Plain data,
 * a part of the scene's play.
 */
export interface Handling {
    /** The engines it is being judged with. */
    readonly engines: string;
    /** Whether they have been changed at all since the step began. */
    readonly isChanged: boolean;
    /** Which way it was spinning as they were changed, 1 or -1. */
    readonly way: number;
    /** When they were all built, in seconds of the step; null until then. */
    readonly builtAt: number | null;
    readonly verdict: Verdict | null;
    readonly judgedAt: number;
    /** The slowest and fastest it has spun since built, or since the last verdict, rad/s. */
    readonly low: number;
    readonly high: number;
    /** How fast it was spinning when last looked at, rad/s. */
    readonly speed: number;
    /** When it all but stopped, if it has not spun up since. */
    readonly stilledAt: number | null;
}

/** What its new engines do to its spin: `reversed` is stopping it only to start it the other way. */
export type Verdict = "same" | "faster" | "slower" | "reversed";

/** Slower than anyone would call spinning, rad/s. */
export const STILL = 0.1;
/** As fast as a ship that can steer ever turns itself, rad/s. */
const STEERS = 1;
/** Changes in its spin that say what the engines are doing, rad/s. */
const FASTER = 0.5;
const SLOWER = 0.2;
/** Less than this between one look and the next, a tenth of a second on, is its engines' doing: more is a knock, rad/s. */
const KNOCK = 0.25;
/** Changes that make no difference, rad/s. */
const SLIGHT = 0.05;
/** Seconds it is watched before anything is made of it, and before it is taken to be making no difference. */
const WATCHED = 3;
const NO_DIFFERENCE = 9;
/** Seconds it must go without spinning up again to have been stopped. */
const STOPPED = 5;

/** The engines of what it is being built to, in an order of their own. */
const enginesOf = ({ blueprint, currentStructure }: ShipView): string =>
    (blueprint ?? currentStructure).modules
        .filter(({ spec }) => spec.kind === "engine")
        .map(({ spec }) => [spec.x, spec.y, spec.angle ?? 0, spec.length, spec.width].join())
        .sort()
        .join(";");

/** `was` brought up to date with `player`, `spent` seconds into the step; null as it begins. */
export function handlingOf(was: Handling | null, player: ShipView, spent: number): Handling {
    const engines = enginesOf(player);
    const spin = player.angularVel ?? 0;
    const speed = math.abs(spin);
    const heading = spin < 0 ? -1 : 1;
    if (was === null || engines !== was.engines) {
        const way = was === null || speed > STEERS ? heading : was.way;
        const isChanged = was !== null;
        return { engines, isChanged, way, builtAt: null, verdict: null, judgedAt: spent, low: speed, high: speed, speed, stilledAt: null };
    }
    const stilledAt = speed > STEERS ? null : (was.stilledAt ?? (speed < STILL ? spent : null));
    // From a save older than this record, they may have been changed before it began.
    if (!was.isChanged) return { ...was, stilledAt };
    if (was.builtAt === null) return player.refitting === true ? was : { ...was, builtAt: spent, low: speed, high: speed, speed };

    const change = speed - was.speed;
    const knock = math.abs(change) > KNOCK ? change : 0;
    const now = { ...was, stilledAt, speed, low: math.min(was.low + knock, speed), high: math.max(was.high + knock, speed) };
    const watched = spent - was.builtAt;
    if (watched < WATCHED) return now;
    let verdict = was.verdict;
    if (speed > STEERS && speed > now.low + FASTER) verdict = heading === was.way ? "faster" : "reversed";
    else if (speed < now.high - SLOWER && now.high > STEERS && verdict !== "reversed") verdict = "slower";
    else if (verdict === null && watched > NO_DIFFERENCE && speed > STILL && now.high - now.low < SLIGHT) verdict = "same";
    return verdict === was.verdict ? now : { ...now, verdict, judgedAt: spent, low: speed, high: speed };
}

/** Whether the spin has been stopped and has stayed so. */
export const isStopped = ({ stilledAt }: Handling, spent: number): boolean => stilledAt !== null && spent - stilledAt > STOPPED;
