import { COMPANION_VIEW_STRIDE, MARK_VIEW_STRIDE, type ShipView } from "../sim/index.js";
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

/** A scrape one of its feet left as it skidded in: from where to where, in the world's frame, how long ago, s, how hard the foot tore loose there, and which it is. */
export interface Scrape {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    age: number;
    torn: number;
    n: number;
}

const scrape: Scrape = { x0: 0, y0: 0, x1: 0, y1: 0, age: 0, torn: 0, n: 0 };

/** Each scrape the companions of `ship` have left that still shows. It is only lent. */
export function scrapesOf(ship: ShipView, visit: (scrape: Scrape) => void): void {
    const all = ship.companionMarks ?? [];
    if (all.length === 0) return;
    const c = Math.cos(ship.angle);
    const s = Math.sin(ship.angle);
    for (let m = 0; m + MARK_VIEW_STRIDE <= all.length; m += MARK_VIEW_STRIDE) {
        scrape.x0 = ship.x + all[m]! * c - all[m + 1]! * s;
        scrape.y0 = ship.y + all[m]! * s + all[m + 1]! * c;
        scrape.x1 = ship.x + all[m + 2]! * c - all[m + 3]! * s;
        scrape.y1 = ship.y + all[m + 2]! * s + all[m + 3]! * c;
        scrape.age = all[m + 4]!;
        scrape.torn = all[m + 5]!;
        scrape.n = all[m + 6]!;
        visit(scrape);
    }
}
