import { COMPANION_VIEW_STRIDE, type ShipView } from "../sim/index.js";
import { LEGS, newPose, type CompanionPose } from "./companion.js";

/**
 * How each companion in a battle holds itself, from its ship's view: what both
 * renderers draw it by. DOM-free.
 */

/** Pixels a metre below which a companion is a dot, as a robot is. */
export const COMPANION_MIN_PX = 10 / 3;

const scratch = newPose();

/** Each companion of `ship`, out or home in its berth: its pose in the world's frame, and the shares of its charge and metal it has. The pose is only lent. */
export function companionsOf(ship: ShipView, visit: (pose: CompanionPose, charge: number, metal: number) => void): void {
    const all = ship.companions ?? [];
    const c = Math.cos(ship.angle);
    const s = Math.sin(ship.angle);
    for (let r = 0; r + COMPANION_VIEW_STRIDE <= all.length; r += COMPANION_VIEW_STRIDE) {
        const x = (k: number): number => ship.x + all[k]! * c - all[k + 1]! * s;
        const y = (k: number): number => ship.y + all[k]! * s + all[k + 1]! * c;
        scratch.x = x(r + 2);
        scratch.y = y(r + 2);
        scratch.heading = ship.angle + all[r + 4]!;
        scratch.height = all[r + 5]!;
        scratch.tilt = all[r + 6]!;
        scratch.leaning = all[r + 7]!;
        scratch.task = all[r + 8]!;
        for (let k = 0; k < LEGS; k++) {
            const foot = r + 9 + 3 * k;
            scratch.feet[3 * k] = x(foot);
            scratch.feet[3 * k + 1] = y(foot);
            scratch.feet[3 * k + 2] = all[foot + 2]!;
        }
        visit(scratch, all[r]!, all[r + 1]!);
    }
}
