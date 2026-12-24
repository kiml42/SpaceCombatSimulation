import { describe, expect, it } from "vitest";
import { cloneBattle } from "../scenarios/clone.js";
import { playScene, type ScenePlay } from "../campaign/scene.js";
import { GUN_DERELICT, PLAYER, PROLOGUE, prologue, PROLOGUE_STEPS } from "../scenarios/prologue.js";

/** Seconds each step may take, about a third over what it does. */
const LIMITS: Record<string, number> = {
    waking: 1,
    first_engine: 11,
    first_move: 14,
    redesigning: 62,
    fitting_claw: 75,
    claiming_gun_derelict: 75,
    stripping_on: 115,
    building_gun: 40,
    fighting_back: 55,
    building_big_gun: 60,
    mending: 35,
    more_raiders: 210,
    gunship: 285,
};

const STRIPPING = PROLOGUE_STEPS.findIndex((step) => step.name === "claiming_gun_derelict");

/** Play until step `to` begins, checking each before it is finished in time. */
function playTo(run: ScenePlay, to: number): void {
    while (run.playing < to) {
        const { name } = PROLOGUE_STEPS[run.playing]!;
        const from = run.finished.at(-1) ?? 0;
        const at = run.playing;
        while (run.playing === at && (run.ran - from) * run.dt < LIMITS[name]!) run.step();
        expect(run.playing, `${name} within ${LIMITS[name]} s`).toBe(at + 1);
    }
}

describe("the prologue", () => {
    it("plays itself from a bare core, beating the raiders, to the gunship that is too much for it", { timeout: 60_000 }, () => {
        const run = prologue(1);
        playTo(
            run,
            PROLOGUE_STEPS.findIndex((step) => step.name === "more_raiders"),
        );
        expect(run.ships.currentStructure(PLAYER).modules.filter((m) => m.spec.kind === "hullGun")).toHaveLength(2);
        playTo(run, PROLOGUE_STEPS.length - 1);
        expect(run.ships.hasControl(PLAYER)).toBe(true);
        expect(run.ships.robots.on(run.world.bodies.indexOf(run.ships.body(PLAYER)))!.some((robot) => robot.companion)).toBe(true);
        playTo(run, PROLOGUE_STEPS.length);
        expect(run.ships.hasControl(PLAYER)).toBe(false);
        expect(run.totalProjectileHits).toBeGreaterThan(0);
    });

    it("holds the gun derelict still, and strips its gun first", { timeout: 60_000 }, () => {
        const run = prologue(1);
        playTo(run, STRIPPING);
        const body = (ship: number): number => run.world.bodies.indexOf(run.ships.body(ship));
        const kinds = (): string[] => run.ships.currentStructure(PLAYER).modules.map((m) => m.spec.kind);
        const limit = run.ran + LIMITS["claiming_gun_derelict"]! * 60;
        while (body(PLAYER) !== body(GUN_DERELICT) && run.ran < limit) run.step();
        expect(body(PLAYER)).toBe(body(GUN_DERELICT));
        const parts = kinds().length;
        while (kinds().includes("hullGun") && run.ran < limit) run.step();
        // Down to its walls, with nothing else gone yet.
        expect(kinds()).toHaveLength(parts);
        expect(Math.abs(run.world.bodies.angularVel[body(PLAYER)]!)).toBeLessThan(0.05);
    });

    it.each(["redesigning", "fitting_claw", "building_gun", "building_big_gun"])("waits in %s for the player to build", (name) => {
        const run = playScene(PROLOGUE, 1, { waking: () => [{ kind: "readOn" }] });
        playTo(run, 2);
        run.playing = PROLOGUE_STEPS.findIndex((step) => step.name === name);
        run.world.bodies.angularVel[run.world.bodies.indexOf(run.ships.body(PLAYER))] = 0;
        const from = run.playing;
        for (let i = 0; i < 60; i++) run.step();
        expect(run.playing).toBe(from);
    });

    it("plays on in a copy as it does in the original", { timeout: 30_000 }, () => {
        const run = prologue(1);
        playTo(run, 2);
        const copy = cloneBattle(run);
        playTo(run, 4);
        expect(copy.playing).toBe(2);
        playTo(copy, 4);
        expect(copy.finished).toEqual(run.finished);
    });
});
