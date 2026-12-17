import { describe, expect, it } from "vitest";
import { beamCarrier } from "../scenarios/beamCarrier.js";
import type { Stowed } from "../sim/index.js";

/** The Beam Carrier scenario: a tender that scavenges, and fighters that recharge in its bays. */

const CARRIER = 0;
const TENDER = 1;
/** How many fighters it sets out with stowed in its bays: they are ships only once let out. */
const FIGHTERS = 8;
/** The two wrecked Corvettes, put in after the carrier and its tender. */
const WRECKS = [2, 3];

describe("the Beam Carrier", () => {
    // Four raiders rather than eight, so its fighters keep them off the tender long
    // enough for it to reach a wreck. Seed 1: on the scenario's own, a bump between
    // two fighters throws wreckage early enough that the tender's grip, which takes
    // it dozens of knocks against the wreck to close, misses.
    const run = beamCarrier(1, 4);
    const ships = run.ships;
    // Gripping a wreck rides it, so the tender's body is no longer its own: it
    // shares one with a wrecked Corvette, or grows by a piece of wreckage nobody
    // flies. Watched from the start, since when and which turns on how the raid goes.
    let gripped = false;
    let own = -1;
    const step = (): void => {
        run.step();
        if (!ships.isAlive(TENDER) || ships.body(TENDER) === ships.body(CARRIER)) return;
        const modules = ships.currentStructure(TENDER).modules.length;
        if (own < 0) own = modules;
        gripped ||= modules > own || WRECKS.some((w) => ships.body(w) === ships.body(TENDER));
    };
    const body = (i: number): number => run.world.bodies.indexOf(ships.body(i));

    it("sets out with its tender docked and every fighter stowed", () => {
        expect(ships.body(TENDER)).toBe(ships.body(CARRIER));
        expect(ships.stowed[CARRIER]?.length).toBe(FIGHTERS);
        for (const w of WRECKS) expect(ships.designs[w]!.name).toBe("Corvette");
    });

    it("casts its tender off at once, the tender being above its refuelBelow, without taking the carrier's fuel", () => {
        const tank = (): number =>
            ships.fuel.pieceHeld(
                body(TENDER),
                ships.currentStructure(TENDER).modules.findIndex((m) => m.spec.kind === "claw"),
            );
        for (let s = 0; s < 5 * 60; s++) step();
        expect(ships.body(TENDER)).not.toBe(ships.body(CARRIER));
        const after = tank();
        for (let s = 0; s < 60; s++) step();
        expect(tank()).toBeLessThanOrEqual(after);
    });

    it("brings its fighters back to recharge, and fills every store aboard", { timeout: 60_000 }, () => {
        // Every one let out by now.
        expect(ships.stowed[CARRIER]?.length ?? 0).toBe(0);
        // One that comes back into a bay with its battery still aboard: a fighter can come back with it shot off.
        let back: Stowed | undefined;
        for (let s = 0; s < 300 * 60 && back === undefined; s++) {
            step();
            back = ships.stowed[CARRIER]?.find(
                (r) => r.was >= 0 && r.design.modules.some((m, l) => m.spec.kind === "battery" && r.built[l]! > 0),
            );
        }
        expect(back).toBeDefined();
        const record = back!;
        // Mended and filled: as it lies in its bay, or as it left, if there was a fight to go to by then.
        const stowedFull = (): boolean => {
            if (record.work > 0) return false;
            let fuel = 0;
            let tank = 0;
            let charge = 0;
            let bank = 0;
            record.design.modules.forEach((m, l) => {
                fuel += record.fuel[l]!;
                tank += m.stats.fuel;
                charge += record.charge[l]!;
                bank += m.stats.charge;
            });
            return fuel > tank - 0.5 && charge > 0.95 * bank;
        };
        for (let s = 0; s < 120 * 60 && ships.stowed[CARRIER]!.includes(record) && !stowedFull(); s++) step();
        if (ships.stowed[CARRIER]!.includes(record)) {
            expect(stowedFull()).toBe(true);
            return;
        }
        const f = ships.successor[record.was]!;
        expect(f).toBeGreaterThanOrEqual(0);
        const b = body(f);
        const design = ships.currentStructure(f);
        const battery = design.modules.findIndex((m) => m.spec.kind === "battery");
        const core = design.cores[0]!;
        // As it left: its battery charged and its tank full, but for what one step of flight has drawn.
        expect(ships.power.pieceRoom(b, battery)).toBeLessThan(0.05 * design.modules[battery]!.stats.charge);
        expect(ships.fuel.pieceRoom(b, core)).toBeLessThan(0.5);
    });

    it("has its tender drink from the wrecks instead", { timeout: 60_000 }, () => {
        for (let s = 0; s < 150 * 60 && !gripped; s++) step();
        expect(gripped).toBe(true);
    });
});

describe("the Beam Carrier with no raid", () => {
    // Away from the fighting, so whether the tender lives to come home does not
    // turn on where the wreckage of the raid drifts.
    const run = beamCarrier(undefined, 0);
    const ships = run.ships;
    const body = (i: number): number => run.world.bodies.indexOf(ships.body(i));

    it("has its tender bring what it scavenges back to the carrier, unasked, once it is full", { timeout: 60_000 }, () => {
        const carrierFuel = (): number => ships.fuel.pieceHeld(body(CARRIER), 1);
        for (let s = 0; s < 5 * 60; s++) run.step();
        expect(ships.body(TENDER)).not.toBe(ships.body(CARRIER));
        const before = carrierFuel();
        let docked = false;
        // It docks a few seconds past 300 s: room for that to move.
        for (let s = 0; s < 360 * 60 && !docked; s++) {
            run.step();
            docked = ships.body(TENDER) === ships.body(CARRIER);
        }
        expect(docked).toBe(true);
        for (let s = 0; s < 120 * 60 && ships.body(TENDER) === ships.body(CARRIER); s++) run.step();
        expect(ships.body(TENDER)).not.toBe(ships.body(CARRIER));
        expect(carrierFuel()).toBeGreaterThan(before);
    });
});
