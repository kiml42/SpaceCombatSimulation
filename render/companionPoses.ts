import { isCompanionCore, type ShipView } from "../sim/index.js";
import { LEGS, legPlace, legSide, newPose, stand, type CompanionPose } from "./companion.js";

/**
 * How each companion in a battle holds itself, from its ship's view: what both
 * renderers draw it by. DOM-free.
 */

/** Pixels a metre below which a companion is a dot, as a robot is. */
export const COMPANION_MIN_PX = 10 / 3;

/** How many numbers a snapshot gives each robot out: x, y, heading, charge, metal, and whether it is the companion. */
const OUT_STRIDE = 6;
/** And each at home: its bay, charge, metal, and its berth there. */
const HOME_STRIDE = 4;

/** How far it goes for each swing of its legs, m, and how far its feet swing: a stop-gap until the simulation says where each is planted (SCS-460). */
const STEP = 0.5;
const SWING = 0.1;
/** How far ahead of the middle of its pad it settles, m, as its abdomen is the longer end. */
const SETTLES = 0.2;

const scratch = newPose();

/** Each companion of `ship`, out or home in its berth: its pose in the world's frame, and the shares of its charge and metal it has. The pose is only lent. */
export function companionsOf(ship: ShipView, visit: (pose: CompanionPose, charge: number, metal: number) => void): void {
    const c = Math.cos(ship.angle);
    const s = Math.sin(ship.angle);
    const put = (x: number, y: number, heading: number, folded: number): CompanionPose =>
        stand(scratch, ship.x + x * c - y * s, ship.y + x * s + y * c, ship.angle + heading, folded);
    const robots = ship.robots ?? [];
    for (let r = 0; r + OUT_STRIDE <= robots.length; r += OUT_STRIDE) {
        if (!(robots[r + 5]! > 0)) continue;
        const [x, y] = [robots[r]!, robots[r + 1]!];
        const pose = put(x, y, robots[r + 2]!, 0);
        // Alternate feet swinging forward as it covers ground.
        const swing = Math.sin(((x + y) / STEP) * Math.PI) * SWING;
        for (let k = 0; k < LEGS; k++) {
            const way = (legPlace(k) + (legSide(k) > 0 ? 1 : 0)) % 2 === 0 ? swing : -swing;
            pose.feet[3 * k]! += way * Math.cos(pose.heading);
            pose.feet[3 * k + 1]! += way * Math.sin(pose.heading);
        }
        visit(pose, robots[r + 3]!, robots[r + 4]!);
    }
    const docked = ship.docked ?? [];
    for (let r = 0; r + HOME_STRIDE <= docked.length; r += HOME_STRIDE) {
        const bay = docked[r]!;
        const module = ship.currentStructure.modules[bay];
        if (module === undefined || !isCompanionCore(module.spec) || ship.drawn?.[bay] === false) continue;
        const x = module.x + SETTLES * Math.cos(module.angle);
        const y = module.y + SETTLES * Math.sin(module.angle);
        visit(put(x, y, module.angle, 1), docked[r + 1]!, docked[r + 2]!);
    }
}
