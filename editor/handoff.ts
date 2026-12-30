import { expandFleet, parseFleet, serialiseFleet, shipFleet, type Fleet, type ModulePath } from "../sim/index.js";
import { parseSkirmish, serialiseSkirmish, type Skirmish } from "../scenarios/skirmish.js";

/**
 * Handing what one screen holds to another: a ship or fleet to a battle, a
 * fleet's design to the ship editor and back, a skirmish's fleet to the fleet
 * editor. Each is a route of the app, carrying what it hands over in its
 * search, so a reload or a link opens the same thing.
 */

const param = (value: unknown): string => encodeURIComponent(JSON.stringify(value));

/** Which library entry a fleet handed to the battle route is: a ship or a fleet, by its key. */
export interface LibrarySource {
    readonly kind: "ship" | "fleet";
    readonly key: string;
}

/**
 * The app's battle route, carrying this fleet as its first side; `tested` to set an opponent against it, when
 * trying it out; `from` the library entry it is, to name its side by.
 */
export function battleRoute(fleet: Fleet, tested = false, from?: LibrarySource): string {
    const source = from === undefined ? "" : `&${from.kind === "ship" ? "libraryShip" : "libraryFleet"}=${encodeURIComponent(from.key)}`;
    return `/simulator?fleet=${param(serialiseFleet(fleet))}${tested ? "&tested" : ""}${source}`;
}

export { shipFleet };

/** A fleet's design opened in the ship editor, with what is needed to go back to the fleet. */
export interface DesignInFleet {
    fleet: Fleet;
    /** The design being edited, by its name in the fleet. */
    design: string;
    /** The skirmish the fleet is the player's in, if it is. */
    skirmish?: Skirmish;
    /** The design whose pad or slipway builds this one, when it was opened from there. */
    mothership?: Mothership;
    /** The fleet is only a ship from the library and what it builds, so the way back is to the ship, not a fleet. */
    alone?: true;
}

/** Where a design being edited is built: by a pad or slipway of another design of the fleet. */
export interface Mothership {
    /** The design, by its name in the fleet. */
    design: string;
    /** The pad or slipway, in that design. */
    at: ModulePath;
    /** Where the mothership is built in turn, if it was opened from there too. */
    mothership?: Mothership;
}

/** The one design every ship of the fleet flies, or null where there are none, several, or it would not expand. */
export function soleDesign(fleet: Fleet): string | null {
    try {
        const designs = new Set(expandFleet(fleet).map((ship) => ship.design));
        return designs.size === 1 ? [...designs][0]! : null;
    } catch {
        return null;
    }
}

/** The ship route, opening a ship from the library by its entry's key; `fromLibrary` where the Library opened it, so it offers the way back. */
export function openShipRoute(entry: string, fromLibrary = false): string {
    return `/ship?open=${encodeURIComponent(entry)}${fromLibrary ? "&from=library" : ""}`;
}

/** The ship route, opening a design of this fleet. */
export function designRoute(handed: DesignInFleet): string {
    const value = {
        fleet: serialiseFleet(handed.fleet),
        design: handed.design,
        ...(handed.skirmish === undefined ? {} : { skirmish: serialiseSkirmish(handed.skirmish) }),
        ...(handed.mothership === undefined ? {} : { mothership: handed.mothership }),
        ...(handed.alone === true ? { alone: true } : {}),
    };
    return `/ship?design=${param(value)}`;
}

/** The fleet design the ship route's address carries, or null. Throws on one that is there but unreadable. */
export function handedDesign(search: URLSearchParams): DesignInFleet | null {
    const text = search.get("design");
    if (text === null) return null;
    const value = JSON.parse(text) as Record<string, unknown>;
    const fleet = parseFleet(value["fleet"]);
    const design = value["design"];
    if (typeof design !== "string" || fleet.designs[design] === undefined) {
        throw new Error(`the fleet has no design called ${JSON.stringify(design)}`);
    }
    const mothership = value["mothership"] === undefined ? undefined : parseMothership(value["mothership"], fleet);
    return {
        fleet,
        design,
        ...(value["skirmish"] === undefined ? {} : { skirmish: parseSkirmish(value["skirmish"]) }),
        ...(mothership === undefined ? {} : { mothership }),
        ...(value["alone"] === true ? { alone: true as const } : {}),
    };
}

function parseMothership(value: unknown, fleet: Fleet): Mothership {
    const read = value as Record<string, unknown> | null;
    const design = read?.["design"];
    if (typeof design !== "string" || fleet.designs[design] === undefined) {
        throw new Error(`the fleet has no mothership called ${JSON.stringify(design)}`);
    }
    const at = read!["at"];
    const step = (s: unknown): boolean => {
        const r = s as Record<string, unknown> | null;
        return typeof r?.["index"] === "number" && typeof r["copy"] === "number";
    };
    if (!Array.isArray(at) || at.length === 0 || !at.every(step)) throw new Error(`no pad or slipway named on ${design}`);
    return {
        design,
        at: at as ModulePath,
        ...(read!["mothership"] === undefined ? {} : { mothership: parseMothership(read!["mothership"], fleet) }),
    };
}

/** What tells one mothership's craft editor from another's in the ship route's address: the same for the editor of a ship not built by one. */
export function mothershipKey(search: URLSearchParams): string {
    const text = search.get("design");
    if (text === null) return "";
    try {
        return JSON.stringify((JSON.parse(text) as Record<string, unknown>)["mothership"] ?? null);
    } catch {
        return "";
    }
}

/** The fleet route, opening a fleet from the library by its entry, as `openShipRoute` does a ship. */
export function openFleetRoute(entry: string, fromLibrary = false): string {
    return `/fleet?open=${encodeURIComponent(entry)}${fromLibrary ? "&from=library" : ""}`;
}

/** The fleet route, opening this fleet: as the skirmish's, if it is in one. */
export function fleetRoute(fleet: Fleet, skirmish?: Skirmish): string {
    return skirmish === undefined
        ? `/fleet?fleet=${param(serialiseFleet(fleet))}`
        : `/fleet?skirmish=${param(serialiseSkirmish({ ...skirmish, player: fleet }))}`;
}

/** What the fleet route's address hands it: a fleet, alone or as a skirmish's. Throws on one it cannot read. */
export function handedToFleet(search: URLSearchParams): { fleet: Fleet; skirmish: Skirmish | null } | null {
    const skirmish = search.get("skirmish");
    if (skirmish !== null) {
        const read = parseSkirmish(JSON.parse(skirmish));
        return { fleet: read.player, skirmish: read };
    }
    const fleet = search.get("fleet");
    return fleet === null ? null : { fleet: parseFleet(JSON.parse(fleet)), skirmish: null };
}

/** The skirmish route, carrying a skirmish to take up: one handed back by an editor, or a test's. */
export function skirmishRoute(skirmish: Skirmish): string {
    return `/skirmish?skirmish=${param(serialiseSkirmish(skirmish))}`;
}

/** The skirmish the skirmish route's address carries, or null. Throws on one it cannot read. */
export function handedSkirmish(search: URLSearchParams): Skirmish | null {
    const text = search.get("skirmish");
    return text === null ? null : parseSkirmish(JSON.parse(text));
}
