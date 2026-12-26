import { BUILT_IN, Library, SHIPS, type KeyValueStore } from "~/editor/library";
import { FLEETS } from "~/scenarios/fleets";
import { compileBlueprint, fleetHulls, fleetMass, parseFleet, serialiseFleet, shipFleet, type Blueprint, type Fleet } from "~/sim/index";
import { DEFAULT_FIELDS, type SetupFields, type Slot } from "./customSetup";

/** Each ship's last custom battle, by its library key, most recent first. */
export const SHIP_SETUPS_KEY = "scs2d.battle.shipSetups";

/** How many ships' battles are kept: each holds whole fleets. */
export const KEPT_SHIPS = 30;

interface Kept {
    ship: string;
    side: number;
    others: { fleet: unknown; source: Slot["source"] }[];
    fields: SetupFields;
}

/** The ship a side is, if it is a single ship. */
function loneShip(fleet: Fleet): Blueprint | null {
    const [entry, ...rest] = fleet.ships;
    return entry === undefined || rest.length > 0 || !("design" in entry) ? null : (fleet.designs[entry.design] ?? null);
}

function read(store: KeyValueStore): Kept[] {
    try {
        const value = JSON.parse(store.getItem(SHIP_SETUPS_KEY) ?? "[]") as unknown;
        return Array.isArray(value) ? (value as Kept[]) : [];
    } catch {
        return [];
    }
}

/** Remember the setup against each single-ship side in it; a ship alone is not a battle, so is not kept. */
export function rememberShipSetups(store: KeyValueStore, slots: readonly Slot[], fields: SetupFields): void {
    if (slots.length < 2) return;
    const keys = new Library(store, SHIPS);
    let kept = read(store);
    slots.forEach((slot, side) => {
        const ship = loneShip(slot.fleet);
        if (ship === null) return;
        const key = keys.keyOf(ship);
        const others = slots.filter((_, i) => i !== side).map((other) => ({ fleet: serialiseFleet(other.fleet), source: other.source }));
        kept = [{ ship: key, side, others, fields }, ...kept.filter((each) => each.ship !== key)];
    });
    try {
        store.setItem(SHIP_SETUPS_KEY, JSON.stringify(kept.slice(0, KEPT_SHIPS)));
    } catch {
        // Storage full or refused: nothing remembered.
    }
}

/** This ship's last custom battle with it in its side, or null where it has none or it cannot be read. */
export function recalledSetup(store: KeyValueStore, slot: Slot): { slots: Slot[]; fields: SetupFields } | null {
    const ship = loneShip(slot.fleet);
    if (ship === null) return null;
    const key = new Library(store, SHIPS).keyOf(ship);
    const kept = read(store).find((each) => each.ship === key);
    if (kept === undefined) return null;
    try {
        const slots: Slot[] = kept.others.map((other) => ({ fleet: parseFleet(other.fleet), source: other.source }));
        slots.splice(Math.min(Math.max(0, kept.side), slots.length), 0, slot);
        return { slots, fields: { ...DEFAULT_FIELDS, ...kept.fields, map: { ...DEFAULT_FIELDS.map, ...kept.fields.map } } };
    } catch {
        return null;
    }
}

/** Whether it has something to fight with: a main weapon, or a hangar to launch what does. */
function armed(blueprint: Blueprint): boolean {
    const design = compileBlueprint(blueprint);
    return (
        design.turrets.some((turret) => turret.main) ||
        design.mainWeaponEngines.length > 0 ||
        Object.keys(blueprint.hangar ?? {}).length > 0
    );
}

let opponents: readonly { blueprint: Blueprint; mass: number }[] | null = null;

/** What the opponent is picked from: the armed stock ships, less fighters and other categories. */
function stockOpponents(): readonly { blueprint: Blueprint; mass: number }[] {
    opponents ??= BUILT_IN.filter((blueprint) => blueprint.category === "Stock" && blueprint.fighter !== true && armed(blueprint)).map(
        (blueprint) => ({ blueprint, mass: compileBlueprint(blueprint).mass }),
    );
    return opponents;
}

/** The armed stock ship nearest this one's mass, by ratio, other than itself. */
export function similarOpponent(ship: Blueprint, mass: number): Blueprint | null {
    return nearest(
        mass,
        stockOpponents()
            .filter((each) => each.blueprint.name !== ship.name)
            .map((each) => ({ value: each.blueprint, mass: each.mass })),
    );
}

/** Nearest by ratio, so ten tonnes against twenty is as near as a thousand against two thousand. */
function nearest<T>(mass: number, candidates: readonly { value: T; mass: number }[]): T | null {
    let best: T | null = null;
    let bestRatio = Infinity;
    for (const each of candidates) {
        const ratio = Math.max(each.mass, mass) / Math.min(each.mass, mass);
        if (ratio < bestRatio) {
            best = each.value;
            bestRatio = ratio;
        }
    }
    return best;
}

/** A stock fleet, or an armed stock ship as a fleet of one, as a side's source names it. */
type FleetOpponent = { fleet: Fleet; source: { kind: "fleet" | "ship"; name: string } };

let fleetOpponents: readonly { value: FleetOpponent; mass: number }[] | null = null;

/** What a fleet's opponent is picked from: the stock fleets, and the ships a ship's is, as fleets of one. */
function stockFleetOpponents(): readonly { value: FleetOpponent; mass: number }[] {
    fleetOpponents ??= [
        ...Object.values(FLEETS).map((fleet) => ({ fleet, source: { kind: "fleet" as const, name: fleet.name } })),
        ...stockOpponents().map(({ blueprint }) => ({
            fleet: shipFleet(blueprint),
            source: { kind: "ship" as const, name: blueprint.name },
        })),
    ].map((value) => ({ value, mass: fleetMass(fleetHulls(value.fleet)) }));
    return fleetOpponents;
}

/** The stock fleet or armed stock ship nearest this fleet's mass, other than one of its name. */
export function similarFleet(fleet: Fleet, mass: number): FleetOpponent | null {
    return nearest(
        mass,
        stockFleetOpponents().filter((each) => each.value.fleet.name !== fleet.name),
    );
}

/**
 * The setup a ship or fleet tested from its editor opens in: a ship's last,
 * if it has one, else against the stock ship (or, for a fleet, the stock fleet
 * or ship) nearest its mass, with the boxes as last left. `stockKey` gives a
 * stock ship's library key, for its side's source.
 */
export function testSetup(
    store: KeyValueStore,
    slot: Slot,
    fields: SetupFields,
    stockKey: (name: string) => string,
): { slots: Slot[]; fields: SetupFields } {
    const recalled = recalledSetup(store, slot);
    if (recalled !== null) return recalled;
    const ship = loneShip(slot.fleet);
    let opponent: Slot | null = null;
    try {
        if (ship !== null) {
            const picked = similarOpponent(ship, compileBlueprint(ship).mass);
            if (picked !== null) opponent = { fleet: shipFleet(picked), source: { kind: "ship", name: stockKey(picked.name) } };
        } else {
            const picked = similarFleet(slot.fleet, fleetMass(fleetHulls(slot.fleet)));
            if (picked !== null) {
                const { kind, name } = picked.source;
                opponent = { fleet: picked.fleet, source: { kind, name: kind === "ship" ? stockKey(name) : name } };
            }
        }
    } catch {
        // What does not compile has no mass to match.
        opponent = null;
    }
    return { slots: opponent === null ? [slot] : [slot, opponent], fields };
}

/** A side's mass, kg, as a fleet's is reckoned for matching; null for one that does not compile. */
export function sideMass(fleet: Fleet): number | null {
    try {
        return fleetMass(fleetHulls(fleet));
    } catch {
        return null;
    }
}

/** How many times heavier one side may be than another before the setup says so. */
export const LOPSIDED = 2;

/**
 * A word on a fight between sides of very different mass, the heaviest against
 * the lightest, or null where none is `LOPSIDED` times another: so a first
 * ship set against a stock one six times its mass is not left to take the
 * loss as its design's fault.
 */
export function lopsidedNote(sides: readonly { readonly name: string; readonly mass: number | null }[]): string | null {
    const known = sides.filter((side): side is { name: string; mass: number } => side.mass !== null && side.mass > 0);
    if (known.length < 2) return null;
    let heavy = known[0]!;
    let light = known[0]!;
    for (const side of known) {
        if (side.mass > heavy.mass) heavy = side;
        if (side.mass < light.mass) light = side;
    }
    const ratio = heavy.mass / light.mass;
    if (ratio < LOPSIDED) return null;
    const times = ratio < 10 ? Math.round(ratio * 10) / 10 : Math.round(ratio);
    return `${heavy.name} is ${times}× the mass of ${light.name}`;
}
