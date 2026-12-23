import { describe, expect, it } from "vitest";
import { cloneBattle } from "../scenarios/clone.js";
import { prologue, PROLOGUE_STEPS, type Prologue } from "../scenarios/prologue.js";

/** Seconds each step may take, about a third over what it does. */
const LIMITS: Record<string, number> = {
    first_engine: 55,
    first_move: 15,
    redesigning: 270,
    fitting_claw: 340,
    claiming_gun_derelict: 900,
    building_gun: 165,
    fighting_back: 120,
};

/** Play until step `to` begins, checking each before it is finished in time. */
function playTo(run: Prologue, to: number): void {
    while (run.playing < to) {
        const { name } = PROLOGUE_STEPS[run.playing]!;
        const from = run.finished.at(-1) ?? 0;
        const at = run.playing;
        while (run.playing === at && (run.ran - from) * run.dt < LIMITS[name]!) run.step();
        expect(run.playing, `${name} within ${LIMITS[name]} s`).toBe(at + 1);
    }
}

describe("the prologue", () => {
    it("plays itself from a bare core to the raider beaten", { timeout: 60_000 }, () => {
        const run = prologue(1);
        playTo(run, PROLOGUE_STEPS.length);
        expect(run.ships.hasControl(0)).toBe(true);
        expect(run.totalProjectileHits).toBeGreaterThan(0);
    });

    it("plays on in a copy as it does in the original", { timeout: 30_000 }, () => {
        const run = prologue(1);
        playTo(run, 1);
        const copy = cloneBattle(run);
        playTo(run, 3);
        expect(copy.playing).toBe(1);
        playTo(copy, 3);
        expect(copy.finished).toEqual(run.finished);
    });
});
