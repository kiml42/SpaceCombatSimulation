import { describe, expect, it } from "vitest";
import type { ShipStanding } from "~/scenarios/decision";
import { Unarmed, type ShipView, type Snapshot } from "~/sim/index";
import { pickedCard, storesLine } from "./pickedCard";

const module = (hitPoints: number, fuel = 0, metal = 0, charge = 0) => ({ stats: { hitPoints, fuel, metal, charge } });
// A gun's type, as `GunType` numbers it: 0 fires shells, 1 is a beam.
const SHELLS = { gun: { type: 0, casing: 1, bankEnergy: 0, barrelCount: 1 } } as never;
const BEAM = { gun: { type: 1, casing: 0, bankEnergy: 0, barrelCount: 1 } } as never;

const ship = (over: Partial<ShipView> = {}): ShipView =>
    ({
        team: 0,
        body: 3,
        serial: 1,
        x: 0,
        y: 0,
        isDerelict: false,
        currentStructure: { name: "Corvette", modules: [module(100), module(50, 200), module(50, 0, 0, 1000)], turrets: [SHELLS] },
        integrity: [0.5, 1, 1],
        fuel: [1, 0.25, 1],
        charge: [1, 1, 0.5],
        ...over,
    }) as unknown as ShipView;

const snapshot = (ships: ShipView[]): Snapshot => ({ ships, shipCount: ships.length }) as unknown as Snapshot;

const standing = (over: Partial<ShipStanding> = {}): ShipStanding => ({
    team: 0,
    name: "1",
    design: "Corvette",
    unarmed: Unarmed.None,
    armedAtLaunch: true,
    immobile: Unarmed.None,
    rounds: 41,
    quietFor: 2,
    nearest: 900,
    ...over,
});

describe("storesLine", () => {
    it("weights the hull by what each module takes to wreck, and each store by what it holds", () => {
        // Hull: (50 + 50 + 50) of 200; no module holds metal, so it is left out.
        expect(storesLine(ship(), 41)).toBe("hull 75% · fuel 25% · charge 50% · 41 rounds");
    });

    it("counts what has been knocked off as none left, against the ship as built", () => {
        const built = ship().currentStructure;
        // The tank and the battery gone: only the first module is left, half wrecked.
        const damaged = ship({
            blueprint: built,
            currentStructure: { ...built, modules: [built.modules[0]!] },
            integrity: [0.5],
            fuel: [1],
            charge: [1],
        });
        expect(storesLine(damaged, null)).toBe("hull 25% · fuel 0% · charge 0%");
    });
});

describe("pickedCard", () => {
    it("names one ship, its design and what it is fighting", () => {
        // A friend hooked to the enemy shares its body: the card goes by ship.
        const friend = ship({ body: 7, serial: 3, ship: 4 });
        const enemy = ship({ team: 1, body: 7, serial: 2, ship: 5, x: 1200, y: 500 });
        const card = pickedCard([ship({ fighting: 7 })], snapshot([ship(), friend, enemy]), standing(), undefined, 5);
        expect(card?.title).toBe("Blue 1 · Corvette");
        expect(card?.lines).toContain("Fighting Red 2 · 1.3 km");
        expect(card?.warn).toEqual([]);
    });

    it("says why a ship is out of the fight", () => {
        const card = pickedCard([ship()], snapshot([ship()]), standing({ unarmed: Unarmed.NoFuel }));
        expect(card?.lines[1]).toBe("Out of the fight: out of fuel; casings for 41 rounds aboard, but no fuel to fire them");
        expect(card?.warn).toEqual([1]);
    });

    it("gives no rounds for a ship whose mounts fire none", () => {
        const beams = ship({ currentStructure: { ...ship().currentStructure, turrets: [BEAM] } });
        expect(pickedCard([beams], snapshot([beams]), standing({ rounds: 0 }))?.lines[0]).toBe("hull 75% · fuel 25% · charge 50%");
    });

    it("calls a ship with its guns gone one that will ram, where its doctrine would, and gives no rounds", () => {
        const rammer = ship({ doctrine: { approach: { ramRadii: 2 } } as never });
        const card = pickedCard([rammer], snapshot([rammer]), standing({ unarmed: Unarmed.Wrecked }));
        expect(card?.lines).toEqual(["hull 75% · fuel 25% · charge 50%", "its guns are wrecked: it will ram"]);
        expect(card?.warn).toEqual([1]);
        // One that would not ram is out of the fight.
        expect(pickedCard([ship()], snapshot([ship()]), standing({ unarmed: Unarmed.Wrecked }))?.lines[1]).toBe(
            "Out of the fight: its guns are wrecked",
        );
    });

    it("says what it is ramming, as a warning", () => {
        const enemy = ship({ team: 1, body: 7, serial: 2, ship: 5, x: 1200, y: 500 });
        const rammer = ship({ fighting: 7, doing: "ram" });
        const card = pickedCard([rammer], snapshot([rammer, enemy]), standing(), undefined, 5);
        expect(card?.lines.at(-1)).toBe("Ramming Red 2 · 1.3 km");
        expect(card?.warn).toEqual([card!.lines.length - 1]);
    });

    it("gives no rounds once its core is out", () => {
        const card = pickedCard([ship()], snapshot([ship()]), standing({ unarmed: Unarmed.NoCore }));
        expect(card?.lines[0]).toBe("hull 75% · fuel 25% · charge 50%");
    });

    it("does not call a ship built with no guns out of the fight", () => {
        const card = pickedCard([ship()], snapshot([ship()]), standing({ unarmed: Unarmed.Unfitted, armedAtLaunch: false }));
        expect(card?.warn).toEqual([]);
    });

    it("counts several by design", () => {
        const gunship = ship({ currentStructure: { ...ship().currentStructure, name: "Gunship" } });
        const card = pickedCard([ship(), gunship, ship()], snapshot([]), null);
        expect(card).toMatchObject({ title: "3 ships picked", lines: ["2 Corvette · 1 Gunship"] });
    });

    it("has nothing to say of an asteroid", () => {
        expect(pickedCard([ship({ team: -1, rock: { rock: 1, ore: 0, ice: 0 } })], snapshot([]), null)).toBeNull();
    });
});
