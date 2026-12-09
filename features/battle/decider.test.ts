import { describe, expect, it } from "vitest";
import { DINKY } from "~/scenarios/blueprints";
import { customBattle } from "~/scenarios/customBattle";
import { Activity } from "~/scenarios/decision";
import { LINE_OF_BATTLE } from "~/scenarios/fleets";
import { SCENES } from "~/scenarios/scenes";
import type { Battle } from "~/scenarios/types";
import type { Fleet } from "~/sim/index";
import { Decider } from "./decider";
import { verdictLines } from "./Verdict";

const lone: Fleet = { name: "Lone", designs: { Dinky: DINKY }, ships: [{ design: "Dinky", x: 0, y: 0 }] };
const fight = () => customBattle({ fleets: [LINE_OF_BATTLE, lone], range: 1000, closingSpeed: 20, crossingSpeed: 0, rotation: 0, seed: 7 });

/** Steps `battle` until `decider` decides, or `most` steps pass. */
function run(decider: Decider, battle: Battle, most: number) {
    for (let step = 0; step < most && decider.decided === null; step++) {
        battle.step();
        decider.observe(battle);
    }
    return decider.decided;
}

describe("the Simulator's decision", () => {
    it("is the skirmish's, with no time cap", () => {
        const decided = run(new Decider(), fight(), 60 * 120);
        const battle = fight();
        const activity = new Activity(2, Infinity);
        let expected = null;
        while (expected === null) {
            battle.step();
            expected = activity.observe(battle);
        }
        expect(decided).toEqual(expected);
        expect(decided?.winner).toBe(0);
    });

    it("never decides a scene with no fight in it", () => {
        const factory = SCENES.find((scene) => scene.name === "Factory")!;
        expect(run(new Decider(), factory.create(0), 600)).toBeNull();
    });

    it("forgets its decision when wound back to before it", () => {
        const decider = new Decider();
        const battle = fight();
        battle.step();
        decider.observe(battle);
        const early = decider.save();
        expect(run(decider, battle, 60 * 120)).not.toBeNull();
        decider.restore(early);
        expect(decider.decided).toBeNull();
        decider.restore(undefined);
        expect(decider.decided).toBeNull();
    });
});

describe("a decision in words", () => {
    const name = (team: number): string => ["Blue", "Red"][team]!;

    it("names the winner and why", () => {
        expect(verdictLines({ winner: 0, reason: "quiet", time: 61.6 }, name)).toEqual({
            title: "Blue wins",
            detail: "Decided at 62 s: every other side went 30 s without firing.",
        });
    });

    it("calls a draw", () => {
        expect(verdictLines({ winner: -1, reason: "disarmed", time: 10 }, name)).toEqual({
            title: "Draw",
            detail: "Decided at 10 s: no side can fight on.",
        });
    });
});
