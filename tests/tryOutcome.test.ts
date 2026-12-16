import { describe, expect, it } from "vitest";
import { shipFleet } from "../sim/index.js";
import { CORVETTE, GUNSHIP } from "../scenarios/blueprints.js";
import { customBattle } from "../scenarios/customBattle.js";
import { Activity, type Decision } from "../scenarios/decision.js";
import type { MatchRow, TryOutcome } from "../scenarios/history.js";
import { roundBattle } from "../scenarios/skirmish.js";
import { bestBefore, compareBest, compareTries, FirstOut, measureTry, tryBefore } from "../skirmish/tryOutcome.js";

const row = (outcome: TryOutcome | undefined, winner = 1, round = 1, kind: MatchRow["kind"] = "try"): MatchRow => ({
    kind,
    round,
    seed: 1,
    winner,
    player: "p",
    enemy: "e",
    playerVersion: 1,
    enemyVersion: 1,
    playerName: "Mine",
    enemyName: "Theirs",
    playerShips: 1,
    enemyShips: 1,
    ...(outcome === undefined ? {} : { outcome }),
});

describe("a skirmish try against the one before", () => {
    it("says how much longer it lasted, how much more it knocked out, and which ship it lost first", () => {
        const before = row({ lasted: 40, damage: 0.12, firstLost: "Corvette" });
        expect(compareTries(row({ lasted: 78, damage: 0.34, firstLost: "Corvette" }), before)).toBe(
            "Against the last try, this fleet lasted 38 s longer, knocked out 34% of the enemy rather than 12% and lost the same ship first.",
        );
        expect(compareTries(row({ lasted: 30, damage: 0.12, firstLost: "Gunship" }), before)).toBe(
            "Against the last try, this fleet lasted 10 s less, knocked out the same 12% of the enemy and lost its Gunship first, not its Corvette.",
        );
        expect(
            compareTries(row({ lasted: 45, damage: 0, firstLost: "Corvette" }), row({ lasted: 40, damage: 0, firstLost: "Corvette" })),
        ).toBe(
            "Against the last try, this fleet lasted 5 s longer, knocked out none of the enemy, as before and lost the same ship first.",
        );
        expect(compareTries(row({ lasted: 50, damage: 1 }, 0), before)).toMatch(/^Against the last try, this fleet won at 50 s and /);
    });

    it("compares against the last try on the same round, and names the best so far when it was another", () => {
        const rows = [
            row({ lasted: 60, damage: 0.5 }),
            row(undefined, 1, 1, "search"),
            row({ lasted: 40, damage: 0.1 }),
            row({ lasted: 30, damage: 0.05 }, 1, 2),
            row({ lasted: 45, damage: 0.2 }),
        ];
        expect(tryBefore(rows, 4)).toBe(rows[2]);
        expect(tryBefore(rows, 3)).toBeNull();
        expect(bestBefore(rows, 4)).toBe(rows[0]);
        expect(compareBest(rows[4]!, rows[2]!, rows[0]!)).toBe("The best try this round knocked out 50% of the enemy.");
        expect(compareBest(rows[4]!, rows[0]!, rows[0]!)).toBeNull();
    });
});

describe("a try as it is decided", () => {
    it("measures how long it lasted, how much of the enemy it knocked out, and the first ship it lost", { timeout: 120_000 }, () => {
        const enemy = shipFleet(GUNSHIP);
        const battle = customBattle(roundBattle(shipFleet(CORVETTE), enemy, 7));
        const activity = new Activity(2);
        const first = new FirstOut(0);
        let decision: Decision | null = null;
        while (decision === null) {
            battle.step();
            first.observe(battle);
            decision = activity.observe(battle);
        }
        const outcome = measureTry(battle, decision.time, enemy, first.name);
        expect(outcome.lasted).toBe(decision.time);
        expect(outcome.damage).toBeGreaterThanOrEqual(0);
        expect(outcome.damage).toBeLessThanOrEqual(1);
        if (decision.winner !== 0) expect(outcome.firstLost).toBe("Corvette");
    });

    it("forgets the first ship lost when wound back before it went", () => {
        const battle = customBattle(roundBattle(shipFleet(CORVETTE), shipFleet(GUNSHIP), 7));
        const first = new FirstOut(0);
        (first as unknown as { first: { name: string; tick: number } }).first = { name: "Corvette", tick: 100 };
        (first as unknown as { tick: number }).tick = 200;
        battle.step();
        first.observe(battle);
        expect(first.name).toBeNull();
    });

    it("sees the first ship lost again when stepped back over the moment it went", { timeout: 120_000 }, () => {
        const setup = roundBattle(shipFleet(CORVETTE), shipFleet(GUNSHIP), 7);
        const battle = customBattle(setup);
        const first = new FirstOut(0);
        const activity = new Activity(2);
        while (first.name === null && activity.observe(battle) === null) {
            battle.step();
            first.observe(battle);
        }
        if (first.name === null) return;
        const went = battle.world.tick;
        const name = first.name;
        // One step back, then on again over the step it went on.
        const again = customBattle(setup);
        while (again.world.tick < went) again.step();
        first.observe(again);
        expect(first.name).toBe(name);
    });
});
