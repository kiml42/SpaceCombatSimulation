import type { Bodies } from "./bodies.js";
import { EVASION_ACCEL } from "./blueprint.js";
import { length, min } from "./math.js";
import { PULL, pullAt } from "./shipFlight.js";
import type { Ships } from "./ships.js";

/**
 * How hard, and which way, each ship is seen to push: what anyone watching it
 * can tell from how its velocity changes, whatever it means to do and whatever
 * it could. The wells' pull is left out: a round falls with it too.
 */

/** How long a push is averaged over, seconds: long enough to smooth out hits and its own guns, short enough to see it turn about. */
const PUSH_MEMORY = 0.25;

/** Watch every ship for a step. */
export function watchPushes(ships: Ships, bodies: Bodies, dt: number): void {
    const fresh = min(1, dt / PUSH_MEMORY);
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
            // A jolt, as from a hit or its own guns, is no harder a push than any ship is taken to manage.
            const hard = length(ax, ay);
            if (hard > EVASION_ACCEL) {
                ax *= EVASION_ACCEL / hard;
                ay *= EVASION_ACCEL / hard;
            }
        }
        ships.seenVx[i] = vx;
        ships.seenVy[i] = vy;
        ships.pushX[i] = ships.pushX[i]! + fresh * (ax - ships.pushX[i]!);
        ships.pushY[i] = ships.pushY[i]! + fresh * (ay - ships.pushY[i]!);
    }
}

/** How hard ship `i` is seen to push to the left of the unit direction (`ux`, `uy`), m/s²: negative to the right, never more than `EVASION_ACCEL`. */
export function pushAcross(ships: Ships, i: number, ux: number, uy: number): number {
    return ux * ships.pushY[i]! - uy * ships.pushX[i]!;
}
