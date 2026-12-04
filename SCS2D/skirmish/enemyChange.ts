import { compileBlueprint, expandFleet, holdBand, type Blueprint, type Fleet, type ShipDesign, type ShipModuleKind } from "../sim/index.js";
import { KIND_NAMES } from "./techTree.js";

/**
 * What the skirmish's enemy changed between one fleet and its answer, in two
 * or three plain sentences: the ships it fields, the modules it added and
 * dropped, its armour, and the range it holds at. The skirmish's best idea is
 * an enemy that evolves to beat the player's fleet; this says what it did.
 */

/** A change smaller than this share is not worth a sentence. */
const NOTABLE = 0.15;
/** Kinds named in the module sentence, most changed first. */
const MOST_KINDS = 3;
/** How far armour must move, in its ships' radii, to say it moved. */
const ARMOUR_SHIFT = 0.15;

interface Summary {
    readonly ships: number;
    /** Modules of each kind across the fleet, not counting cores or structure. */
    readonly kinds: ReadonlyMap<ShipModuleKind, number>;
    /** Structure across the fleet, kg. */
    readonly armour: number;
    /** Where that structure sits, mass-weighted, in each ship's radii ahead of its centre of mass: + towards the bow. */
    readonly armourAhead: number;
    /** The mean of its armed ships' band centres against a target of the given radius, metres, or null if none is armed. */
    readonly holds: number | null;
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

function summarise(fleet: Fleet, targetRadius: number): Summary {
    const kinds = new Map<ShipModuleKind, number>();
    let ships = 0;
    let armour = 0;
    let ahead = 0;
    let held = 0;
    let armed = 0;
    for (const ship of expandFleet(fleet)) {
        const design = designOf(fleet.designs[ship.design]);
        if (design === null) continue;
        ships++;
        for (const module of design.modules) {
            const kind = module.spec.kind as ShipModuleKind;
            if (kind === "structure") {
                armour += module.stats.mass;
                if (design.radius > 0) ahead += (module.stats.mass * module.x) / design.radius;
            } else if (kind !== "core") kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
        }
        if (design.reach > 0) {
            const band = holdBand(design.doctrine.approach, design.reach, targetRadius);
            held += (band.min + band.max) / 2;
            armed++;
        }
    }
    return { ships, kinds, armour, armourAhead: armour > 0 ? ahead / armour : 0, holds: armed > 0 ? held / armed : null };
}

/** Weapons are what a player most wants to hear about, then what moves a ship, then the rest. */
function rank(kind: ShipModuleKind): number {
    if (WEAPONS.includes(kind)) return 0;
    return kind === "engine" ? 1 : 2;
}

const WEAPONS: readonly ShipModuleKind[] = ["turret", "beamTurret", "hullGun", "hullBeam", "railGun", "plasmaLance", "warhead", "claw"];

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** `count` of a kind, as a phrase: "a rail gun", "two hull guns", "12 engines". */
function counted(kind: ShipModuleKind, count: number): string {
    const name = KIND_NAMES[kind].toLowerCase();
    if (count === 1) return `${/^[aeiou]/.test(name) ? "an" : "a"} ${name}`;
    const plural = name.endsWith("y") ? `${name.slice(0, -1)}ies` : `${name}s`;
    return `${WORDS[count] ?? count} ${plural}`;
}

/** "a", "a and b", "a, b and c". */
function listed(items: readonly string[]): string {
    return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** A distance as a player reads it: metres to a kilometre, then kilometres to one place. */
export function distance(metres: number): string {
    return metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`;
}

/** What changed from `before` to `after`, the enemy's answer, as sentences; ranges against ships of `targetRadius`. */
export function enemyChanges(before: Fleet, after: Fleet, targetRadius: number): string[] {
    return fleetChanges(before, after, targetRadius, "The enemy");
}

/** What changed from `before` to `after`, as sentences starting with `subject` and going on with "It". */
export function fleetChanges(before: Fleet, after: Fleet, targetRadius: number, subject: string): string[] {
    const was = summarise(before, targetRadius);
    const now = summarise(after, targetRadius);
    const said: string[] = [];

    if (now.ships !== was.ships) said.push(`fields ${now.ships} ${now.ships === 1 ? "ship" : "ships"} rather than ${was.ships}`);

    const changed = [...new Set([...was.kinds.keys(), ...now.kinds.keys()])]
        .map((kind) => ({ kind, by: (now.kinds.get(kind) ?? 0) - (was.kinds.get(kind) ?? 0) }))
        .filter((change) => change.by !== 0)
        .sort((a, b) => rank(a.kind) - rank(b.kind) || Math.abs(b.by) - Math.abs(a.by) || a.kind.localeCompare(b.kind))
        .slice(0, MOST_KINDS);
    const added = changed.filter((change) => change.by > 0).map((change) => counted(change.kind, change.by));
    const dropped = changed.filter((change) => change.by < 0).map((change) => counted(change.kind, -change.by));
    if (added.length > 0 && dropped.length > 0) said.push(`has added ${listed(added)}, and dropped ${listed(dropped)}`);
    else if (added.length > 0) said.push(`has added ${listed(added)}`);
    else if (dropped.length > 0) said.push(`has dropped ${listed(dropped)}`);

    const moved = was.armour > 0 && now.armour > 0 ? now.armourAhead - was.armourAhead : 0;
    const where = Math.abs(moved) > ARMOUR_SHIFT ? `towards its ${moved > 0 ? "bow" : "stern"}` : null;
    if (was.armour === 0 && now.armour > 0) said.push("has put on armour");
    else if (was.armour > 0 && now.armour === 0) said.push("has stripped off its armour");
    else if (was.armour > 0) {
        const ratio = now.armour / was.armour;
        if (Math.abs(ratio - 1) > NOTABLE) {
            const how =
                ratio >= 2
                    ? `${WORDS[Math.round(ratio)] ?? Math.round(ratio)} times the armour`
                    : `${Math.round(Math.abs(ratio - 1) * 100)}% ${ratio > 1 ? "more" : "less"} armour`;
            said.push(`carries ${how}${where === null ? "" : `, further ${where}`}`);
        } else if (where !== null) said.push(`has moved its armour ${where}`);
    }

    if (was.holds !== null && now.holds !== null && Math.abs(now.holds / was.holds - 1) > NOTABLE) {
        said.push(
            `now fights from about ${distance(now.holds)}, ${now.holds > was.holds ? "further out" : "closer in"} than ${distance(was.holds)}`,
        );
    }

    if (said.length === 0) return [`${subject} has changed only in small ways.`];
    return said.map((part, i) => `${i === 0 ? subject : "It"} ${part}.`);
}

/** The mean radius of a fleet's ships, metres: what the enemy's ranges are reckoned against. */
export function meanRadius(fleet: Fleet): number {
    let total = 0;
    let count = 0;
    for (const ship of expandFleet(fleet)) {
        const design = designOf(fleet.designs[ship.design]);
        if (design === null) continue;
        total += design.radius;
        count++;
    }
    return count > 0 ? total / count : 0;
}
