import { describe, expect, it } from "vitest";
import { beamCarrier } from "../scenarios/beamCarrier.js";
import type { Stowed } from "../sim/shipBay.js";

/** The Beam Carrier scenario: a tender that scavenges, and fighters that recharge in its bays. */

const CARRIER = 0;
const TENDER = 1;
/** How many fighters it sets out with stowed. */
const FIGHTERS = 8;

describe("the Beam Carrier", () => {
    // Four raiders rather than eight, so its fighters keep them off the tender long
    // enough for it to reach a wreck.
    const run = beamCarrier(undefined, 4);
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
        gripped ||= modules > own || [10, 11].some((w) => ships.body(w) === ships.body(TENDER));
    };
    const body = (i: number): number => run.world.bodies.indexOf(ships.body(i));

    it("sets out with its tender docked and every bay laden", () => {
        expect(ships.body(TENDER)).toBe(ships.body(CARRIER));
        expect(ships.stowed[CARRIER]?.length).toBe(FIGHTERS);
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
        const stowed = (): readonly Stowed[] => ships.stowed[CARRIER] ?? [];
        // One that flew and came back in, with its battery still aboard: a fighter can come back with it shot off.
        const battery = (record: Stowed): number => record.design.modules.findIndex((m) => m.spec.kind === "battery");
        let back: Stowed | undefined;
        for (let s = 0; s < 420 * 60 && back === undefined; s++) {
            step();
            back = stowed().find((record) => record.was >= 0 && battery(record) >= 0 && record.built[battery(record)]! > 0);
        }
        expect(back).toBeDefined();
        const record = back!;
        const m = battery(record);
        const capacity = record.design.modules[m]!.stats.charge;
        let topped = false;
        // Mended first, which for one badly hit takes half a minute, then filled.
        for (let s = 0; s < 60 * 60 && stowed().includes(record) && !topped; s++) {
            step();
            topped = record.charge[m]! > 0.95 * capacity;
        }
        expect(topped).toBe(true);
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
