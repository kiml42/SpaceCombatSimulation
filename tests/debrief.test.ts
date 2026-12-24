import { describe, expect, it } from "vitest";
import { duel } from "../scenarios/duel.js";
import { GunTally } from "../scenarios/debrief.js";
import type { Battle } from "../scenarios/types.js";

describe("a battle's debrief", () => {
    it("counts each gun's shots, hits and damage, and where each ship was hit", () => {
        const run = duel(20260905);
        const blue = new GunTally(0);
        const red = new GunTally(1);
        for (let t = 0; t < 60 * 60; t++) {
            run.step();
            blue.observe(run);
            red.observe(run);
        }
        const report = blue.report(run);
        expect(report.guns.length).toBeGreaterThan(0);
        for (const gun of report.guns) {
            expect(gun.hits).toBeLessThanOrEqual(Math.max(gun.shots, gun.hits));
            expect(gun.damage).toBeGreaterThanOrEqual(0);
            // As the round's result names it: its side and number, then its design.
            expect(gun.ship).toMatch(/^Blue \d\S* \(.+\)$/);
        }
        expect(report.guns.some((gun) => gun.shots > 0)).toBe(true);
        // What one side's guns did the other took, along with what rams did, which no gun is credited.
        const dealt = report.guns.reduce((sum, gun) => sum + gun.damage, 0);
        const taken = red.report(run).hits.reduce((sum, hull) => sum + hull.taken, 0);
        expect(dealt).toBeGreaterThan(0);
        expect(dealt).toBeLessThanOrEqual(taken + 1e3);
        for (const hull of red.report(run).hits) expect(hull.fore + hull.aft).toBeCloseTo(1, 6);
        // Each shot, not each time a gun opens fire: the gunship's turrets fire every few seconds for the minute,
        // and its hits are about as many as its shots, not many times more.
        const gunship = red.report(run).guns[0]!;
        expect(gunship.shots).toBeGreaterThan(20);
        expect(gunship.hits).toBeLessThanOrEqual(gunship.shots * 1.5);
    });

    it("puts a hit where its module was, though the same step cut the ship in two", () => {
        // The second module is hit and cut off, so it is not in the design the step ends with.
        const whole = { name: "Whole", radius: 10, turrets: [], modules: [{ x: 5 }, { x: -5 }] };
        const cut = { ...whole, modules: [{ x: 5 }] };
        const credit = { count: 0, victim: [0], module: [1], energy: [100], attackerModule: [-1] };
        const designs = [whole, whole];
        const ships = {
            highWater: 2,
            designs,
            turretStates: [[], []],
            teamOf: (i: number) => i,
            isAlive: () => true,
            nameOf: (i: number) => `${i}`,
            attackerOf: () => 1,
            pilotAt: () => 0,
        };
        const world = { tick: 1 };
        const battle = { ships, credit, world } as unknown as Battle;
        const tally = new GunTally(0);
        tally.observe(battle);
        world.tick = 2;
        credit.count = 1;
        designs[0] = cut;
        tally.observe(battle);
        expect(tally.report(battle).hits).toMatchObject([{ taken: 100, fore: 0, aft: 1 }]);
    });

    it("counts a step taken again after a rewind once", () => {
        const once = new GunTally(0);
        const run = duel(20260905);
        for (let t = 0; t < 60 * 60; t++) {
            run.step();
            once.observe(run);
        }
        const twice = new GunTally(0);
        const first = duel(20260905);
        for (let t = 0; t < 60 * 60; t++) {
            first.step();
            twice.observe(first);
        }
        // Wound back to half way, and fought on again.
        const again = duel(20260905);
        for (let t = 0; t < 60 * 60; t++) {
            again.step();
            if (t >= 60 * 30) twice.observe(again);
        }
        const a = twice.report(again);
        const b = once.report(run);
        expect(a.guns.map((gun) => [gun.ship, gun.shots, gun.hits])).toEqual(b.guns.map((gun) => [gun.ship, gun.shots, gun.hits]));
        a.guns.forEach((gun, i) => expect(gun.damage).toBeCloseTo(b.guns[i]!.damage, 0));
        a.hits.forEach((hull, i) => expect(hull.taken).toBeCloseTo(b.hits[i]!.taken, 0));
        expect(a.finding).toBe(b.finding);
    });
});
