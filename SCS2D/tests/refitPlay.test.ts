import { describe, expect, it } from "vitest";
import { refitRun, refitSnapshot, refitSteps, refitting } from "../editor/refitPlay.js";
import { REBUILDER, REFITTED } from "../scenarios/mending.js";
import { Snapshot } from "../sim/index.js";

describe("refit play", () => {
    it("runs the battle's own refit to the end", () => {
        const steps = refitSteps(REBUILDER, REFITTED);
        expect(steps).toBeGreaterThan(0);
        const run = refitRun(REBUILDER, REFITTED);
        if (typeof run === "string") throw new Error(run);
        expect(refitting(run)).toBe(true);
        for (let s = 0; s < steps; s++) run.battle.step();
        expect(refitting(run)).toBe(false);
        expect(refitSnapshot(run, new Snapshot()).shipCount).toBeGreaterThan(0);
    });

    it("says why where the ship cannot be built", () => {
        expect(typeof refitRun({ name: "Nothing", modules: [] }, REFITTED)).toBe("string");
        expect(refitSteps({ name: "Nothing", modules: [] }, REFITTED)).toBe(0);
    });
});
