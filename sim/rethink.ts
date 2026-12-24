import { clamp, PI } from "./math.js";
import { slewTime, targetRateOf, type GunStats, type ModuleSpec } from "./modules.js";
import type { TurretSpec } from "./turrets.js";

/**
 * The interval at which a ship and its mounts acquire targets: the time it
 * takes each to act on the answer, over its core's or its own `targetRate`.
 *
 * **A limit of the hardware, not a choice.** Nothing about the fight shortens
 * it, neither losing the target nor holding one it cannot fire on: if it were a
 * choice, looking more often would always be the better one.
 */

/**
 * How much hull it takes to be worth a second of thinking, kilograms.
 *
 * A fighter can bring itself round in a moment and should change its mind about
 * as often; a capital that takes half a minute to come about gains little by
 * reconsidering four times a second. Mass stands in for that, being what makes
 * a hull slow to point somewhere new.
 */
const THINKING_MASS = 300_000;
/** The quickest a ship or mount acquires at a `targetRate` of 1, seconds. */
const MIN_RETHINK = 0.25;
/** The slowest, seconds: however heavy, it has not forgotten there is a battle on. */
const MAX_RETHINK = 4;

/** Seconds a hull of this mass waits before reconsidering, `rate` its core's `targetRate`. */
export function hullRethinkSeconds(mass: number, rate = 1): number {
    return clamp(mass / THINKING_MASS, MIN_RETHINK, MAX_RETHINK) / rate;
}

/**
 * Seconds a mount waits before reconsidering: half a circle of traverse plus
 * one firing cycle, what it costs to swing onto something new and get a shot
 * away, over its `targetRate`. So a close-in mount thinks several times a
 * second and an artillery piece about as often as it can do anything about it.
 */
export function mountRethinkSeconds(spec: ModuleSpec, mount: Pick<TurretSpec, "maxRate" | "maxAccel">, gun: GunStats): number {
    const seconds = slewTime(PI, mount.maxRate, mount.maxAccel) + gun.cycleTime;
    return clamp(seconds, MIN_RETHINK, MAX_RETHINK) / targetRateOf(spec);
}
