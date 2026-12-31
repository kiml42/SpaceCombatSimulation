import { describe, expect, it } from "vitest";
import { experienceOf, learningBy, learntBy } from "../campaign/experience.js";
import { shipIn } from "../campaign/scene.js";
import { leap, LEAPING, LEAPT_TO } from "../scenarios/leap.js";
import { capture, Snapshot, type ShipView } from "../sim/index.js";
import type { Battle } from "../scenarios/types.js";

const see = (run: Battle): ShipView =>
    shipIn(capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells), LEAPING)!;

describe("experience", () => {
    it("starts with engines alone", () => {
        expect(learntBy({})).toEqual(["engine"]);
        expect(learningBy({})).toEqual({});
    });

    it("counts a part between a little, where it was destroyed, and one, untouched", () => {
        expect(experienceOf({ takenApart: { tank: { parts: 1, sound: 1 } } }, "tank")).toBe(1);
        const destroyed = experienceOf({ takenApart: { tank: { parts: 1, sound: 0 } } }, "tank");
        const half = experienceOf({ takenApart: { tank: { parts: 1, sound: 0.5 } } }, "tank");
        expect([destroyed, half]).toEqual([expect.closeTo(0.2), expect.closeTo(0.7)]);
        // One gun that is not much the worse for wear is enough, and it takes both of two that are.
        const guns = (parts: number, sound: number): number => experienceOf({ takenApart: { hullGun: { parts, sound } } }, "hullGun");
        expect([guns(1, 1), guns(1, 0.5), guns(2, 1)]).toEqual([1, expect.closeTo(0.7), 1]);
        // Nor does the claw's bite spoil one, though all of it still has to come apart.
        expect([guns(1, 0.9), guns(0.95, 0.86)]).toEqual([1, expect.closeTo(0.95)]);
        // A second, smashed, takes nothing back as it comes apart.
        for (const more of [0.1, 0.5, 1]) expect(guns(1 + more, 0.85)).toBe(1);
        // An ordinary core takes more than one wreck.
        expect(experienceOf({ takenApart: { core: { parts: 2, sound: 2 } } }, "core")).toBeLessThan(0.5);
    });

    it.each([
        ["untouched", 1],
        ["half shot away", 0.5],
        ["destroyed", 0],
    ])("comes as a claw that was %s is taken apart, before it is brought home", (_, left) => {
        const run = leap();
        const { ships, world } = run;
        const b = world.bodies.indexOf(ships.body(LEAPT_TO));
        const claw = ships.currentStructure(LEAPT_TO).modules.findIndex((m) => m.spec.kind === "claw");
        ships.damage.absorb(b, claw, (1 - left) * ships.damage.capacityOf(b, claw));
        // Its walls come down after its fittings are out.
        const has = (): boolean => ships.currentStructure(LEAPT_TO).modules.some((m) => m.spec.kind === "claw" || m.shell !== undefined);
        let partway = 0;
        for (let i = 0; i < 150 * 60 && has(); i++) {
            run.step();
            if (i % 60 === 0 && has()) partway = learningBy(see(run)).claw ?? 0;
        }
        expect(has()).toBe(false);
        expect(ships.leapers[0]!.on).toBe(LEAPT_TO);
        const { takenApart } = see(run);
        expect(takenApart!.claw!.parts).toBeCloseTo(1, 3);
        expect(takenApart!.claw!.sound).toBeCloseTo(Math.min(1, left / 0.75), 1);
        // However little was left of it, all of it is enough; of a destroyed one, no less is.
        if (left === 0) expect(partway).toBeGreaterThan(0.7);
        expect(partway).toBeLessThan(1);
        expect(learntBy(see(run))).toContain("claw");
    });
});
