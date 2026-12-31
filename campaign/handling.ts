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

/** How long the player's ship has gone round one way without slowing, while its companion had nothing to do about it. */
export interface Circling {
    /** Which way, 1 or -1. */
    readonly way: number;
    /** How far round it has been, radians, and for how long, s. */
    readonly turned: number;
    readonly lasted: number;
    /** How fast it was spinning a while ago, rad/s, and how long it had lasted by then, s. */
    readonly speed: number;
    readonly speedAt: number;
    /** How long it had lasted when the companion last spoke of it, s, and which of its lines that was; null for neither yet. */
    readonly toldAt: number | null;
    readonly telling: number | null;
}

/** Right round, and for this long, is no ship lining itself up, which takes half a turn at most: radians, and s. */
const ROUND = 2 * math.PI;
const LASTS = 10;
/** Slower than this share of what it was that long ago, its spin is being stopped, if slowly. */
const SLOWING = 0.97;

/** `was` brought up to date with `player`, `dt` seconds on; null while it is not turning, or its companion is at work. */
export function circlingOf(was: Circling | null, player: ShipView, dt: number): Circling | null {
    const spin = player.angularVel ?? 0;
    const speed = math.abs(spin);
    const isHome = player.aboard?.some((n) => n > 0) === true && (player.leap === undefined || player.leap.at === "aboard");
    // However slow: one that is steered goes back the other way before long, so a slow spin only takes longer to tell.
    if (speed === 0 || player.refitting === true || !isHome) return null;
    const way = spin < 0 ? -1 : 1;
    if (was === null || way !== was.way || speed < was.speed * SLOWING)
        return { way, turned: 0, lasted: 0, speed, speedAt: 0, toldAt: null, telling: null };
    const lasted = was.lasted + dt;
    const isLater = lasted - was.speedAt > LASTS;
    return { ...was, turned: was.turned + speed * dt, lasted, ...(isLater ? { speed, speedAt: lasted } : {}) };
}

/** Whether it is going round and round, and will go on doing so. */
export const isStuck = (circling: Circling | null): circling is Circling =>
    circling !== null && circling.turned > ROUND && circling.lasted > LASTS;

/** The engines of what it is being built to, in an order of their own. */
const enginesOf = ({ blueprint, currentStructure }: ShipView): string =>
    (blueprint ?? currentStructure).modules
        .filter(({ spec }) => spec.kind === "engine")
        .map(({ spec }) => [spec.x, spec.y, spec.angle ?? 0, spec.length, spec.width].join())
        .sort()
        .join(";");

/** `was` brought up to date with `player`, `spent` seconds into the step; null as it begins. */
export function handlingOf(was: Handling | null, player: ShipView, spent: number, circling: Circling | null = null): Handling {
    const engines = enginesOf(player);
    const spin = player.angularVel ?? 0;
    const speed = math.abs(spin);
    const heading = spin < 0 ? -1 : 1;
    if (was === null || engines !== was.engines) {
        const way = was === null || speed > STEERS ? heading : was.way;
        const isChanged = was !== null;
        return { engines, isChanged, way, builtAt: null, verdict: null, judgedAt: spent, low: speed, high: speed, speed, stilledAt: null };
    }
    const isRound = isStuck(circling);
    const stilledAt = speed > STEERS || isRound ? null : (was.stilledAt ?? (speed < STILL ? spent : null));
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
    // Too slow for that, but going round and round all the same.
    else if (isRound && circling.way !== was.way) verdict = "reversed";
    // Still creeping up, it has not stopped getting worse.
    else if (isRound && verdict === null && speed > now.low + SLOWER) verdict = "faster";
    else if (isRound) verdict = verdict === "slower" || verdict === null ? "same" : verdict;
    else if (speed < now.high - SLOWER && now.high > STEERS && verdict !== "reversed") verdict = "slower";
    else if (verdict === null && watched > NO_DIFFERENCE && speed > STILL && now.high - now.low < SLIGHT) verdict = "same";
    return verdict === was.verdict ? now : { ...now, verdict, judgedAt: spent, low: speed, high: speed };
}

/** Whether the spin has been stopped and has stayed so. */
export const isStopped = ({ stilledAt }: Handling, spent: number): boolean => stilledAt !== null && spent - stilledAt > STOPPED;
