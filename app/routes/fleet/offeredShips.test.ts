import { describe, expect, it } from "vitest";
import { emptyFleet } from "~/editor/fleetEdit";
import { BUILT_IN, Library, SHIPS, type KeyValueStore } from "~/editor/library";
import { DEFAULT_SKIRMISH_SETTINGS, newSkirmish, parseSkirmish, serialiseSkirmish, type Skirmish } from "~/scenarios/skirmish";
import { ALL_TECH, STARTING_TECH } from "~/skirmish/techTree";
import { offeredShips } from "./offeredShips";

function store(): KeyValueStore {
    const data = new Map<string, string>();
    return {
        get length() {
            return data.size;
        },
        key: (i) => [...data.keys()][i] ?? null,
        getItem: (k) => data.get(k) ?? null,
        setItem: (k, v) => void data.set(k, v),
        removeItem: (k) => void data.delete(k),
    };
}

const stock = (name: string) => BUILT_IN.find((ship) => ship.name === name)!;

/** A library holding the stock ships and one of the player's: a Bare Core saved as Mine. */
function library(): Library {
    const ships = new Library(store(), SHIPS);
    ships.save({ ...stock("Bare Core"), name: "Mine", category: "Skirmish" });
    return ships;
}

const skirmish = (stockShips: boolean, tech = STARTING_TECH) =>
    newSkirmish(
        { ...emptyFleet("Enemy"), designs: { Corvette: stock("Corvette") }, ships: [{ design: "Corvette", x: 0, y: 0, angle: 0 }] },
        emptyFleet("Player"),
        1,
        { ...DEFAULT_SKIRMISH_SETTINGS, stockShips },
        undefined,
        "Skirmish",
        tech,
    );

const offers = (ships: Library, s: ReturnType<typeof skirmish> | null) => offeredShips(ships.list(), s, (key) => ships.load(key));

describe("the ships offered to a fleet", () => {
    it("are every one in the library, none locked, outside a skirmish", () => {
        const ships = library();
        const offered = offers(ships, null);
        expect(offered.map((o) => o.entry.name)).toEqual(ships.list().map((e) => e.name));
        expect(offered.every((o) => o.locked === null)).toBe(true);
    });

    it("are only the player's own in a skirmish, by default", () => {
        expect(DEFAULT_SKIRMISH_SETTINGS.stockShips).toBe(false);
        const offered = offers(library(), skirmish(false));
        expect(offered.map((o) => o.entry.name)).toEqual(["Mine"]);
        expect(offered[0]!.locked).toBeNull();
    });

    it("include the stock ships where the skirmish offers them, each it cannot field yet locked with why", () => {
        const offered = offers(library(), skirmish(true));
        expect(offered.some((o) => o.entry.stock)).toBe(true);
        const lockOf = (name: string) => offered.find((o) => o.entry.name === name && o.entry.stock)!.locked;
        expect(lockOf("Bare Core")).toBeNull();
        expect(lockOf("Laser Frigate")).toMatch(/^needs .*Hull beam.* unlocked$/);
    });

    it("lock a ship for its cores where it has more than the skirmish allows", () => {
        const ships = library();
        ships.save({ ...stock("Catamaran"), name: "Twin", category: "Skirmish" });
        const twin = offers(ships, skirmish(false, ALL_TECH)).find((o) => o.entry.name === "Twin")!;
        expect(twin.locked).toMatch(/^2 cores, more than the 1 allowed/);
    });

    it("leave out the other player's designs while the opening is built blind", () => {
        const ships = library();
        ships.save({ ...stock("Bare Core"), name: "Ann's", category: "Duel · Ann" });
        ships.save({ ...stock("Bare Core"), name: "Bob's", category: "Duel · Bob" });
        const duel = { ...skirmish(false), name: "Duel", players: { names: ["Ann", "Bob"] as const, turn: 1 as const, waiting: false } };
        const names = (s: Skirmish) => offers(ships, s).map((o) => o.entry.name);
        expect(names({ ...duel, players: { ...duel.players, blind: true } })).toEqual(["Bob's", "Mine"]);
        expect(names(duel)).toEqual(["Ann's", "Bob's", "Mine"]);
    });

    it("still leave out the hidden fleet's designs once the skirmish is renamed", () => {
        const ships = library();
        ships.save({ ...stock("Bare Core"), name: "Opener", category: "Duel · Ann" });
        ships.save({ ...stock("Bare Core"), name: "Older", category: "Other · Ann" });
        const base = skirmish(false);
        const opening = { ...base.enemy, designs: { Opener: { ...stock("Bare Core"), name: "Opener" } } };
        const renamed = {
            ...base,
            enemy: opening,
            name: "Final",
            players: { names: ["Ann", "Bob"] as const, turn: 1 as const, waiting: false, blind: true },
        };
        expect(offers(ships, renamed).map((o) => o.entry.name)).toEqual(["Mine", "Older"]);
    });
});

describe("a skirmish's stock ships setting", () => {
    it("is kept in its file", () => {
        const on = parseSkirmish(serialiseSkirmish(skirmish(true)));
        expect(on.settings?.stockShips).toBe(true);
        const off = parseSkirmish(serialiseSkirmish(skirmish(false)));
        expect(off.settings?.stockShips).toBe(false);
    });

    it("is on for a skirmish saved before it was a setting, which offered them", () => {
        const file = serialiseSkirmish(skirmish(false)) as { settings: Record<string, unknown> };
        delete file.settings["stockShips"];
        expect(parseSkirmish(file).settings?.stockShips).toBe(true);
    });
});
