import { describe, expect, it } from "vitest";
import { beamCarrier } from "../scenarios/beamCarrier.js";

/** The Beam Carrier scenario: a tender that scavenges, and fighters that recharge on their pads. */

const CARRIER = 0;
const TENDER = 1;
const FIGHTERS = [2, 3, 4, 5, 6, 7, 8, 9];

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
        gripped ||= modules > own || [10, 11].some((w) => ships.body(w) === ships.body(TENDER));
    };
    const body = (i: number): number => run.world.bodies.indexOf(ships.body(i));

    it("sets out with its tender docked and every pad laden", () => {
        expect(ships.body(TENDER)).toBe(ships.body(CARRIER));
        for (const f of FIGHTERS) expect(ships.parkedCarrier(f)).toBe(CARRIER);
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
        const out = new Set(FIGHTERS.filter((f) => ships.parkedCarrier(f) !== CARRIER));
        expect(out.size).toBe(FIGHTERS.length);
        // One home with its battery still aboard: a fighter can come back with it shot off.
        const charged = (f: number): boolean =>
            ships.currentStructure(f).modules.some((m, k) => m.spec.kind === "battery" && ships.owns(f, k));
        let landed = -1;
        for (let s = 0; s < 300 * 60 && landed < 0; s++) {
            step();
            landed = FIGHTERS.find((f) => ships.isAlive(f) && ships.parkedCarrier(f) === CARRIER && charged(f)) ?? -1;
        }
        expect(landed).toBeGreaterThanOrEqual(0);
        const design = ships.currentStructure(landed);
        const own = (kind: string): number => design.modules.findIndex((m, k) => m.spec.kind === kind && ships.owns(landed, k));
        const m = own("battery");
        const docked = (): boolean => ships.parkedCarrier(landed) === CARRIER;
        const fuelRoom = (): number => ships.fuel.pieceRoom(body(landed), own("core"));
        // Filled before it next sorties, if the raid gives it cause to. It may sortie
        // the step it fills, which the stores can no longer be read through the
        // carrier to see: then the last reading aboard must be short of full by no
        // more than that step's flow.
        // A battery wrecked aboard has no room and holds nothing until its pad mends it, which is not full.
        const full = (): boolean =>
            ships.power.held(body(landed), m) > 0 &&
            ships.power.pieceRoom(body(landed), m) < 0.05 * design.modules[m]!.stats.charge &&
            fuelRoom() < 0.5;
        let room = fuelRoom();
        let flow = Infinity;
        let topped = false;
        for (let s = 0; s < 30 * 60 && docked() && !full(); s++) {
            step();
            if (!docked()) break;
            flow = room - fuelRoom();
            room = fuelRoom();
            topped =
                ships.power.held(body(landed), m) > 0 && ships.power.pieceRoom(body(landed), m) < 0.05 * design.modules[m]!.stats.charge;
        }
        expect(topped).toBe(true);
        expect(docked() ? full() : room <= flow + 0.5).toBe(true);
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
