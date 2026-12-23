import type { Bodies } from "./bodies.js";
import type { DesignTurret } from "./blueprint.js";
import { DamageEffect } from "./damage.js";
import { sqrt } from "./math.js";
import type { Rng } from "./rng.js";
import type { Ships } from "./ships.js";

/**
 * How far a gun's rounds stray from where its barrel points: its own scatter
 * (`GunStats.scatter`), what damage adds, and its ship's engines shaking it.
 * Every figure is one standard deviation, in radians.
 */

/** What a gun shot all but to pieces adds to its scatter, radians. */
const DAMAGED_SCATTER = 0.008;

/**
 * Scatter for each m/s² an engine with pumps pushes the ship, radians.
 *
 * Added to the shot rather than shaken into the hull, where it would do
 * nothing: a hull moves too little in one cycle of a flame's flutter. What
 * spoils the aim is the structure ringing between engine and gun.
 */
const ENGINE_SHAKE = 0.0006;

/** How much rougher for its thrust an engine runs as damage takes the last of it. */
const DAMAGED_ROUGHNESS = 2;

/** What the engines burning on ship `i`'s body `b`, its own and any docked to it, add to its guns' scatter. */
export function engineShake(ships: Ships, bodies: Bodies, i: number, b: number): number {
    let sum = shakeSquared(ships, i, b);
    if (ships.pilots[b] !== null && ships.pilots[b] !== undefined) {
        for (let r = 0; r < ships.alive.length; r++) {
            if (r !== i && ships.alive[r] === 1 && bodies.indexOf(ships.bodyIds[r]!) === b) sum += shakeSquared(ships, r, b);
        }
    }
    const mass = bodies.mass[b]!;
    return mass > 0 ? (ENGINE_SHAKE * sqrt(sum)) / mass : 0;
}

/** Engines shake out of step with each other, so they add up as squares. */
function shakeSquared(ships: Ships, i: number, b: number): number {
    const engines = ships.designs[i]!.engines;
    const throttles = ships.throttles[i]!;
    let sum = 0;
    for (let t = 0; t < engines.length; t++) {
        const u = throttles[t]!;
        if (!(u > 0)) continue;
        const engine = engines[t]!;
        const left = ships.left(i, b, engine.module ?? -1, DamageEffect.Thrust);
        const push = u * engine.maxThrust * left * (engine.roughness ?? 1) * (1 + DAMAGED_ROUGHNESS * (1 - left));
        sum += push * push;
    }
    return sum;
}

/** How far a gun's rounds stray as it is now, given its ship's `engineShake`. */
export function gunScatter(ships: Ships, b: number, mount: DesignTurret, shake: number): number {
    const own = mount.gun.scatter + DAMAGED_SCATTER * (1 - ships.damage.remaining(b, mount.module, DamageEffect.Accuracy));
    return sqrt(own * own + shake * shake);
}

/** The furthest a round strays, as a multiple of its scatter. */
export const MOST_STRAY = 3;

/** One round's stray: a bell curve near enough, but never more than `MOST_STRAY` times `scatter`. */
export function strayAngle(rng: Rng, scatter: number): number {
    return scatter * (rng.nextRange(-1, 1) + rng.nextRange(-1, 1) + rng.nextRange(-1, 1));
}
