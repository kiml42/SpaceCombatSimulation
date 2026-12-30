import { describe, expect, it } from "vitest";
import { duel } from "../scenarios/duel.js";
import { cloneBattle } from "../scenarios/clone.js";
import { probe } from "../scenarios/probe.js";
import { BattleEvents } from "../scenarios/battleEvents.js";

const named = (team: number, ship: number): string => (ship < 0 ? `Side ${team}` : `Ship ${ship}`);

describe("a battle's events", () => {
    it("picks out the first shot and what decided it, once each however often a step is seen", () => {
        const run = duel(1);
        const events = new BattleEvents(named);
        for (let t = 0; t < 60 * 150; t++) {
            run.step();
            events.observe(run);
            // Seen again, as a rewound battle re-simulates it: nothing new.
            events.observe(run);
        }
        const kinds = events.events.map((event) => event.kind);
        expect(kinds.filter((kind) => kind === "firstShot")).toHaveLength(1);
        expect(kinds[0]).toBe("firstShot");
        expect(events.events.every((event, i, all) => i === 0 || event.step >= all[i - 1]!.step)).toBe(true);
        expect(kinds.some((kind) => kind === "coreOut" || kind === "capitalLost" || kind === "lastGun")).toBe(true);
    });

    it("forgets what came after a step the battle went another way from", () => {
        const run = duel(1);
        const events = new BattleEvents(named);
        for (let t = 0; t < 60 * 120; t++) {
            run.step();
            events.observe(run);
        }
        const first = events.events[0]!;
        events.truncate(first.step);
        expect(events.events.every((event) => event.step <= first.step)).toBe(true);
        expect(events.events.length).toBeGreaterThan(0);
    });

    it.each([false, true])("marks an FTL probe coming and leaving, once each, going with it: %s", (along) => {
        const battle = probe(undefined, along);
        const events = new BattleEvents(named);
        const start = cloneBattle(battle);
        const { comesAt, leavesAt } = battle.probe;
        // Fought, then wound back to the start and fought again.
        for (const run of [battle, start]) {
            for (let t = 0; t < leavesAt + 5; t++) {
                run.step();
                events.observe(run);
            }
        }
        const marks = events.events.filter((event) => event.kind === "probe");
        expect(marks.map(({ step, text }) => [step, text])).toEqual([
            [comesAt, "The FTL probe arrived"],
            [leavesAt, "The FTL probe left"],
        ]);
    });

    it("still marks an FTL probe that came before the battle was loaded", () => {
        const battle = probe();
        const marks = (): number[] => new BattleEvents(named, battle).events.map(({ step }) => step);
        const { comesAt, leavesAt } = battle.probe;
        expect(marks()).toEqual([]);
        for (let t = 0; t < comesAt + 5; t++) battle.step();
        expect(marks()).toEqual([comesAt]);
        while (battle.world.tick <= leavesAt) battle.step();
        expect(marks()).toEqual([comesAt, leavesAt]);
    });

    it("records the first shot again when wound back to before it", () => {
        const run = duel(1);
        const events = new BattleEvents(named);
        for (let t = 0; t < 60 * 60; t++) {
            run.step();
            events.observe(run);
        }
        const first = events.events[0]!;
        events.truncate(first.step - 1);
        expect(events.events).toHaveLength(0);
        const again = duel(1);
        for (let t = 0; t < 60 * 60; t++) {
            again.step();
            events.observe(again);
        }
        expect(events.events[0]).toEqual(first);
    });
});
