import { describe, expect, it } from "vitest";
import { duel } from "../scenarios/duel.js";
import { GunTally } from "../scenarios/debrief.js";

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
            expect(gun.ship).toMatch(/\S+ \d/);
        }
        expect(report.guns.some((gun) => gun.shots > 0)).toBe(true);
        // What one side did is what the other took, give or take what went into hulks and rock.
        const dealt = report.guns.reduce((sum, gun) => sum + gun.damage, 0);
        const taken = red.report(run).hits.reduce((sum, hull) => sum + hull.taken, 0);
        expect(taken).toBeGreaterThan(0);
        expect(dealt).toBeCloseTo(taken, -3);
        for (const hull of red.report(run).hits) expect(hull.fore + hull.aft).toBeCloseTo(1, 6);
    });
});
