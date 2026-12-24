import { clamp, max, PI, round } from "./math.js";
import { slewTime, type GunStats } from "./modules.js";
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

/** Seconds a hull of this mass waits before reconsidering, at a `targetRate` of 1. */
export function hullRethinkSeconds(mass: number): number {
    return clamp(mass / THINKING_MASS, MIN_RETHINK, MAX_RETHINK);
}

/**
 * Seconds a mount waits before reconsidering: half a circle of traverse plus
 * one firing cycle, what it costs to swing onto something new and get a shot
 * away, at a `targetRate` of 1. So a close-in mount thinks several times a
 * second and an artillery piece about as often as it can do anything about it.
 */
export function mountRethinkSeconds(mount: Pick<TurretSpec, "maxRate" | "maxAccel">, gun: GunStats): number {
    const seconds = slewTime(PI, mount.maxRate, mount.maxAccel) + gun.cycleTime;
    return clamp(seconds, MIN_RETHINK, MAX_RETHINK);
}

/**
 * The step to look again at, `due` being when this look was and `seconds` its
 * interval at a `targetRate` of 1. What is left of a step is carried over to the
 * next look rather than rounded off, so on a quick gun or a light ship, only a
 * few steps between looks, each rate is still quicker than the last.
 */
export function nextLook(due: number, tick: number, seconds: number, rate: number, dt: number): number {
    // At least a step, or it would look twice in the same instant.
    const steps = max(1, max(1, round(seconds / dt)) / rate);
    // Set back to look at once, it starts afresh.
    return (due > tick - 1 ? due : tick) + steps;
}
