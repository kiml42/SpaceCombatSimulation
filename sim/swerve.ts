import type { Bodies } from "./bodies.js";
import { EVASION_ACCEL } from "./blueprint.js";
import { length, max, min, sqrt } from "./math.js";
import { PULL, pullAt } from "./shipFlight.js";
import type { Ships } from "./ships.js";

/**
 * How hard each ship is seen to swerve: what anyone watching it can tell from
 * how its velocity changes, whatever it means to do and whatever it could.
 *
 * Kept as the mean square of its acceleration, by direction, so one line of
 * fire can be asked about after the fact and pushes either way count alike
 * rather than cancelling out. The wells' pull is left out: a round falls with
 * it too.
 *
 * So a ship pushing steadily one way counts the same as one dodging both ways,
 * and fire at it is spread evenly either side of where it would coast to, half
 * of it on the side it is moving away from.
 */

/** How long a push is remembered, seconds: a ship evading is still while it changes direction. */
const SWERVE_MEMORY = 1;

/** Watch every ship for a step. */
export function watchSwerves(ships: Ships, bodies: Bodies, dt: number): void {
    const fresh = min(1, dt / SWERVE_MEMORY);
    for (let i = 0; i < ships.alive.length; i++) {
        if (ships.alive[i] === 0) continue;
        const b = bodies.indexOf(ships.bodyIds[i]!);
        if (b < 0) continue;
        const vx = bodies.vx[b]!;
        const vy = bodies.vy[b]!;
        let ax = 0;
        let ay = 0;
        // Nothing to go by the first time it is seen.
        if (ships.seenVx[i] === ships.seenVx[i] && dt > 0) {
            pullAt(ships, bodies.x[b]!, bodies.y[b]!);
            ax = (vx - ships.seenVx[i]!) / dt - PULL.x;
            ay = (vy - ships.seenVy[i]!) / dt - PULL.y;
            // A jolt, as from a hit or its own guns, is no harder a swerve than any ship is taken to manage.
            const hard = length(ax, ay);
            if (hard > EVASION_ACCEL) {
                ax *= EVASION_ACCEL / hard;
                ay *= EVASION_ACCEL / hard;
            }
        }
        ships.seenVx[i] = vx;
        ships.seenVy[i] = vy;
        ships.swerveXx[i] = ships.swerveXx[i]! + fresh * (ax * ax - ships.swerveXx[i]!);
        ships.swerveXy[i] = ships.swerveXy[i]! + fresh * (ax * ay - ships.swerveXy[i]!);
        ships.swerveYy[i] = ships.swerveYy[i]! + fresh * (ay * ay - ships.swerveYy[i]!);
    }
}

/** How hard ship `i` has been swerving across the unit direction (`ux`, `uy`), m/s²: never more than `EVASION_ACCEL`. */
export function swerveAcross(ships: Ships, i: number, ux: number, uy: number): number {
    return sqrt(max(0, uy * uy * ships.swerveXx[i]! - 2 * ux * uy * ships.swerveXy[i]! + ux * ux * ships.swerveYy[i]!));
}
