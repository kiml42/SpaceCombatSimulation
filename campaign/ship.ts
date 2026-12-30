import { math, type ShipView } from "../sim/index.js";

/** What a scene's goals ask of a ship. */

/** Whether module `m` is built and not destroyed. */
const works = ({ integrity, fitted }: ShipView, m: number): boolean => integrity[m]! > 0 && (fitted?.[m] ?? 1) >= 1;

/** How many modules of `kind` it has built and not destroyed. */
export const working = (ship: ShipView, kind: string): number =>
    ship.currentStructure.modules.filter(({ spec }, m) => spec.kind === kind && works(ship, m)).length;

/** How far apart the pushes that turn a ship must act, metres: less is an engine a little off true. */
const LEAST_ARM = 0.1;

/** How much of an engine's push goes a way, as a share, to count as one that pushes that way. */
const MOSTLY = 0.7;

/** Each working engine's push as a direction, and the arm it acts at about the centre of mass, m. */
function pushesOf(ship: ShipView): { readonly x: number; readonly y: number; readonly arm: number }[] {
    const { engines, engineLayout } = ship.currentStructure;
    const { wfx, wfy, wt } = engineLayout;
    return engines.flatMap(({ module }, e) => {
        const force = math.sqrt(wfx[e]! * wfx[e]! + wfy[e]! * wfy[e]!);
        return force > 0 && (module === undefined || works(ship, module))
            ? [{ x: wfx[e]! / force, y: wfy[e]! / force, arm: wt[e]! / force }]
            : [];
    });
}

/** Whether it has engines to turn it each way, and so can stop a spin, whatever else they do to it. */
export function turnsBothWays(ship: ShipView): boolean {
    const pushes = pushesOf(ship);
    return pushes.some(({ arm }) => arm > LEAST_ARM) && pushes.some(({ arm }) => arm < -LEAST_ARM);
}

/** Whether it has engines to push it back and to either side, as well as to turn it both ways: what holding still beside something takes. */
export function holdsStill(ship: ShipView): boolean {
    const pushes = pushesOf(ship);
    const pushed = (way: (push: (typeof pushes)[number]) => number): boolean => pushes.some((push) => way(push) > MOSTLY);
    return turnsBothWays(ship) && pushed(({ x }) => -x) && pushed(({ y }) => y) && pushed(({ y }) => -y);
}

/**
 * Whether its working engines can turn it either way with their pushes
 * cancelling, so that it gathers no speed. Any set of pushes that cancel is
 * made up of opposite pairs and of threes, so only those are tried.
 */
export function turnsOnTheSpot(ship: ShipView): boolean {
    const pushes = pushesOf(ship);
    let left = false;
    let right = false;
    const turns = (arm: number, force: number): void => {
        left ||= arm > LEAST_ARM * force;
        right ||= arm < -LEAST_ARM * force;
    };
    pushes.forEach((p, i) =>
        pushes.slice(i + 1).forEach((q) => {
            const cross = p.x * q.y - p.y * q.x;
            if (math.abs(cross) < 1e-6) {
                if (p.x * q.x + p.y * q.y < 0) turns(p.arm + q.arm, 1);
                return;
            }
            for (const r of pushes) {
                if (r === p || r === q) continue;
                // How hard `p` and `q` push to cancel `r`.
                const a = (q.x * r.y - q.y * r.x) / cross;
                const b = (r.x * p.y - r.y * p.x) / cross;
                if (a > 0 && b > 0) turns(a * p.arm + b * q.arm + r.arm, (a + b + 1) / 2);
            }
        }),
    );
    return left && right;
}

/** A ship with no guns left this far off, and getting further, is not coming back, m. */
const GONE_OFF = 2000;

/** Whether `ship` could yet do `from` harm: with its guns gone it may still ram, until it is out of control, cannot move or has gone off. */
export function canFight(ship: ShipView, from: ShipView | undefined): boolean {
    if (!ship.hasControl || ship.isMissionKilled) return false;
    if (ship.disarmed !== true || from === undefined) return true;
    const dx = ship.x - from.x;
    const dy = ship.y - from.y;
    const isLeaving = dx * (ship.vx - from.vx) + dy * (ship.vy - from.vy) > 0;
    return !isLeaving || math.distance(ship.x, ship.y, from.x, from.y) <= GONE_OFF;
}
