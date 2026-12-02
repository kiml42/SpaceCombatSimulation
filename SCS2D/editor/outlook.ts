import { compileBlueprint, expandFleet, holdBand, type Blueprint, type Fleet, type ShipDesign } from "../sim/index.js";

/**
 * Rough predictions for a design against a skirmish's enemy, for the ship
 * editor: how its reach compares with the enemy's longest, and how long it
 * takes to close from the start to the middle of its own band against the
 * enemy's typical ship. From formulas rather than a battle, so the next fight
 * confirms or overturns them; the enemy is taken as standing still.
 */

export interface Outlook {
    /** How far this design is worth shooting, and the enemy's longest, m. */
    readonly reach: number;
    readonly enemyReach: number;
    /** Seconds from the start to the middle of its band, or null where it cannot get there. */
    readonly closes: number | null;
    /** The middle of its band against the enemy's typical ship, m, centre to centre. */
    readonly band: number;
}

const compiled = new WeakMap<Blueprint, ShipDesign | null>();

function designOf(blueprint: Blueprint | undefined): ShipDesign | null {
    if (blueprint === undefined) return null;
    let design = compiled.get(blueprint);
    if (design === undefined) {
        try {
            design = compileBlueprint(blueprint);
        } catch {
            design = null;
        }
        compiled.set(blueprint, design);
    }
    return design;
}

/**
 * `design`, accelerating at `accel` m/s² ahead, against `enemy`, set out with
 * `gap` metres of clear water between the two fleets' nearest hulls.
 */
export function outlook(design: ShipDesign, accel: number, enemy: Fleet, gap: number): Outlook {
    let enemyReach = 0;
    let radii = 0;
    let count = 0;
    for (const ship of expandFleet(enemy)) {
        const them = designOf(enemy.designs[ship.design]);
        if (them === null) continue;
        enemyReach = Math.max(enemyReach, them.reach);
        radii += them.radius;
        count++;
    }
    const theirs = count > 0 ? radii / count : design.radius;
    const approach = design.doctrine.approach;
    const hold = holdBand(approach, design.reach, theirs);
    const band = (hold.min + hold.max) / 2;
    // From where it starts, centre to centre, in to the middle of its band.
    const start = gap + design.radius + theirs;
    const distance = start - band;
    let closes: number | null = 0;
    if (distance > 0) closes = accel > 0 ? travelTime(distance, accel, approach.approachSpeed) : null;
    return { reach: design.reach, enemyReach, closes, band };
}

/** Seconds to cover `distance` from rest at `accel`, no faster than `cruise`, stopping at the end. */
export function travelTime(distance: number, accel: number, cruise: number): number {
    // Speeding up and slowing down alike: a peak of √(a·d) where that is under the cruise.
    const peak = Math.sqrt(accel * distance);
    if (!(cruise > 0) || peak <= cruise) return 2 * Math.sqrt(distance / accel);
    return distance / cruise + cruise / accel;
}
