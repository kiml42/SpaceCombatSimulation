import { describe, expect, it } from "vitest";
import { compileBlueprint, shipFleet } from "../sim/index.js";
import { CORVETTE, GUNSHIP, BEAM_CORVETTE } from "../scenarios/blueprints.js";
import { outlook, travelTime } from "../editor/outlook.js";
import { DEFAULT_SKIRMISH_SETTINGS, roundBattle, roundRange } from "../scenarios/skirmish.js";

describe("a design's outlook against a skirmish enemy", () => {
    it("takes the time a trip at full push both ways, or at the cruise between", () => {
        // 100 m at 1 m/s²: peak 10 m/s, 20 s.
        expect(travelTime(100, 1, 50)).toBeCloseTo(20, 9);
        // Capped at 5 m/s: 100 / 5 + 5 / 1 = 25 s.
        expect(travelTime(100, 1, 5)).toBeCloseTo(25, 9);
    });

    it("compares its reach with the enemy's longest, and times its close from the start to its band", () => {
        const corvette = compileBlueprint(CORVETTE);
        const seen = outlook(corvette, 2, shipFleet(BEAM_CORVETTE), roundRange(shipFleet(CORVETTE), shipFleet(BEAM_CORVETTE), 1500));
        expect(seen.reach).toBe(corvette.reach);
        expect(seen.enemyReach).toBe(compileBlueprint(BEAM_CORVETTE).reach);
        expect(seen.closes).toBeGreaterThan(0);
        // Further out, it takes longer; with no push, it never gets there.
        expect(outlook(corvette, 2, shipFleet(GUNSHIP), 3000).closes!).toBeGreaterThan(
            outlook(corvette, 2, shipFleet(GUNSHIP), 1500).closes!,
        );
        expect(outlook(corvette, 0, shipFleet(GUNSHIP), 1500).closes).toBeNull();
    });

    it("starts as far out as a round sets the fleets", () => {
        const player = shipFleet(CORVETTE);
        const enemy = shipFleet(GUNSHIP);
        const settings = { ...DEFAULT_SKIRMISH_SETTINGS, gapSpread: 0 };
        expect(roundRange(player, enemy, settings.gap)).toBe(roundBattle(player, enemy, 1, settings).range);
        // Never closer than a round's floor, however small the fleets.
        expect(roundRange(player, enemy, 0)).toBeGreaterThanOrEqual(2000);
    });
});
