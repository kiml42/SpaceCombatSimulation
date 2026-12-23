import type { DesignTurret } from "./blueprint.js";
import { DamageEffect } from "./damage.js";
import type { Rng } from "./rng.js";
import type { Ships } from "./ships.js";

/**
 * How far a gun's rounds stray from where its barrel points: its own scatter
 * (`GunStats.scatter`) and what damage adds. Every figure is one standard
 * deviation, in radians.
 */

/** What a gun shot all but to pieces adds to its scatter, radians. */
const DAMAGED_SCATTER = 0.008;

/** How far a gun's rounds stray as it is now. */
export function gunScatter(ships: Ships, b: number, mount: DesignTurret): number {
    return mount.gun.scatter + DAMAGED_SCATTER * (1 - ships.damage.remaining(b, mount.module, DamageEffect.Accuracy));
}

/** The furthest a round strays, as a multiple of its scatter. */
export const MOST_STRAY = 3;

/** One round's stray: a bell curve near enough, but never more than `MOST_STRAY` times `scatter`. */
export function strayAngle(rng: Rng, scatter: number): number {
    return scatter * (rng.nextRange(-1, 1) + rng.nextRange(-1, 1) + rng.nextRange(-1, 1));
}
