import { describe, expect, it } from "vitest";
import { compileBlueprint, type Blueprint } from "../sim/index.js";
import { makeBattle } from "../scenarios/battle.js";
import type { Battle } from "../scenarios/types.js";
import { BARE_CORE, TORPEDO_BOAT } from "../scenarios/blueprints.js";
import { FACTORY } from "../scenarios/carrier.js";
import { Activity } from "../scenarios/decision.js";

/** The Factory's bow bay. */
const BAY = 2;

/** A Factory whose bow bay keeps `keep` Dinkies. */
function factoryOf(keep: number): Blueprint {
    return { ...FACTORY, modules: FACTORY.modules.map((m, i) => (i === BAY ? { ...m, keep } : m)) };
}

/** A carrier and an unarmed hulk `range` off: far, by default, so its fighters wait aboard. */
function battle(carrier: Blueprint, range = 5000): Battle & { c: number } {
    return makeBattle({ seed: 5 }, (ships, world) => {
        const c = ships.spawn(world, { design: compileBlueprint(carrier), x: 0, y: 0, angle: 0.2 });
        ships.spawn(world, { design: compileBlueprint(BARE_CORE), x: range, y: 0, team: 1 });
        return { c };
    });
}

/** The ships of the carrier's side other than itself. */
function fighters(run: Battle & { c: number }): number[] {
    const out: number[] = [];
    for (let i = 0; i < run.ships.highWater; i++) {
        if (i !== run.c && run.ships.isAlive(i) && run.ships.teamOf(i) === run.ships.teamOf(run.c) && !run.ships.isDerelict(i)) out.push(i);
    }
    return out;
}

describe("the decision, for a carrier with no gun of its own", () => {
    it("is armed while it can still build an armed fighter, and not with none to build", () => {
        // Against an unarmed hulk: armed, it has won; unarmed, nobody has.
        for (const [keep, winner] of [
            [1, 0],
            [0, -1],
        ] as const) {
            const run = battle(factoryOf(keep));
            run.step();
            expect(new Activity(2).observe(run)).toMatchObject({ winner, reason: "disarmed" });
        }
    });

    it("is armed when what it builds rams, as a torpedo does, though it carries no gun", () => {
        const run = battle(TORPEDO_BOAT);
        run.step();
        expect(run.ships.canBuildArmed(run.c)).toBe(true);
        expect(new Activity(2).observe(run)).toMatchObject({ winner: 0, reason: "disarmed" });
    });

    it("counts a torpedo armed before it commits to its ram", () => {
        const run = battle(TORPEDO_BOAT);
        // Once its bay's door has opened to let the first out.
        for (let s = 0; s < 10 * 60 && fighters(run).length === 0; s++) run.step();
        const kkv = fighters(run)[0];
        expect(kkv).toBeDefined();
        expect(run.ships.isRamming(kkv!)).toBe(false);
        expect(run.ships.canRam(kkv!)).toBe(true);
    });

    it("is busy while it builds", () => {
        const run = battle(factoryOf(1));
        let busy = false;
        for (let s = 0; s < 120 && !busy; s++) {
            run.step();
            busy = run.ships.lastBuilt(run.c) === run.world.tick;
        }
        expect(busy).toBe(true);
    });
});
