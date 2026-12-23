import { describe, expect, it } from "vitest";
import { campaignOpening, openingDesigns } from "../scenarios/campaignOpening.js";
import { compileBlueprint, type ModuleSpec } from "../sim/index.js";

/** Whether a lone core can build the campaign's opening out of its own stores. */
function opening(core?: Partial<ModuleSpec>) {
    const run = campaignOpening(1, 0, core);
    const designs = openingDesigns(core);
    const body = () => run.world.bodies.indexOf(run.ships.body(0));
    return {
        spin: () => Math.abs(run.world.bodies.angularVel[body()]!),
        metal: () => run.ships.metal.pieceHeld(body(), 0),
        fly: (seconds: number) => {
            for (let s = 0; s < seconds * 60; s++) run.step();
        },
        /** Build on to `designs[k]`, or see out the refit under way; whether it finished in `seconds`. */
        build: (k: number, seconds: number) => {
            if (k > 1) expect(run.ships.refit(run.world, 0, compileBlueprint(designs[k]!))).toBe(null);
            for (let s = 0; s < seconds * 60 && run.ships.isRefitting(0); s++) run.step();
            return !run.ships.isRefitting(0);
        },
    };
}

describe("the campaign's opening", () => {
    it("is built by one robot from the core's own metal, with some to spare", { timeout: 30_000 }, () => {
        const ship = opening();
        expect(ship.build(1, 60)).toBe(true);
        ship.fly(30);
        expect(ship.spin()).toBeGreaterThan(1);
        expect(ship.build(2, 300)).toBe(true);
        ship.fly(10);
        expect(ship.spin()).toBeLessThan(0.1);
        expect(ship.build(3, 150)).toBe(true);
        expect(ship.build(4, 400)).toBe(true);
        expect(ship.metal()).toBeGreaterThan(2000);
    });

    it("stops at the gun with a core's default stores, short of a robot's trip of metal", { timeout: 30_000 }, () => {
        const ship = opening({});
        expect(ship.build(1, 60)).toBe(true);
        expect(ship.build(2, 300)).toBe(true);
        expect(ship.build(3, 150)).toBe(true);
        expect(ship.build(4, 600)).toBe(false);
    });
});
