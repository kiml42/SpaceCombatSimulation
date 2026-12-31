import { math, MODULE_KINDS, type ShipModuleKind, type ShipView } from "../sim/index.js";

/**
 * Experience: how the player comes to build with a kind of module. The
 * companion gets it from taking parts of that kind apart, as it does the work,
 * and with enough of it the kind is unlocked.
 */

/** What a part with nothing of it left counts for beside an untouched one. */
const FROM_DESTROYED = 0.2;
/** How many untouched parts of a kind it takes to learn it: none to build with it from the start. */
const NEEDED: Readonly<Partial<Record<ShipModuleKind, number>>> = {
    engine: 0,
    // The prologue's only claw is destroyed, and all of it is just enough.
    claw: FROM_DESTROYED,
    structure: 1,
    hullGun: 1,
    tank: 1,
    hold: 1,
    // A few scenes' worth of wrecks.
    core: 6,
};
const NEEDED_OF_OTHERS = 2;
/** Parts at least this sound teach as much as untouched ones: a part picked up by itself has been bitten by the claw. */
const AS_GOOD = 0.8;
/** As near as counts as there: a part is taken apart in thousands of steps, and rounds. */
const ROUNDING = 1e-3;

/** How far `ship` has got towards building with `kind`, 0 to 1. */
export function experienceOf(ship: Pick<ShipView, "takenApart">, kind: ShipModuleKind): number {
    const needed = NEEDED[kind] ?? NEEDED_OF_OTHERS;
    const { parts, sound } = ship.takenApart?.[kind] ?? { parts: 0, sound: 0 };
    // Never less for another part, whatever its state.
    const worth = math.min(parts, FROM_DESTROYED * parts + (1 - FROM_DESTROYED) * (sound / AS_GOOD));
    return worth >= needed - ROUNDING ? 1 : math.max(0, worth / needed);
}

/** The kinds `ship` has learnt to build with. */
export const learntBy = (ship: Pick<ShipView, "takenApart">): ShipModuleKind[] =>
    MODULE_KINDS.filter((kind) => experienceOf(ship, kind) === 1);

/** The kinds `ship` has begun to learn and has yet to finish, each with how far it has got. */
export const learningBy = (ship: Pick<ShipView, "takenApart">): Partial<Record<ShipModuleKind, number>> =>
    Object.fromEntries(
        MODULE_KINDS.map((kind) => [kind, experienceOf(ship, kind)] as const).filter(([, learnt]) => learnt > 0 && learnt < 1),
    );
