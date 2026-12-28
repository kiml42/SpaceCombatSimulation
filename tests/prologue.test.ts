import { describe, expect, it } from "vitest";
import { cloneBattle } from "../scenarios/clone.js";
import { lossOf, playScene, shipIn, type ScenePlay, type Script } from "../campaign/scene.js";
import {
    blueprintOf,
    capture,
    DAMAGE_ENERGY_PER_KG,
    isCompanionCore,
    settleIds,
    Snapshot,
    subDesign,
    type ModuleSpec,
    type ShipView,
} from "../sim/index.js";
import { give } from "../scenarios/commands.js";
import { CLAW_DERELICT, GUN_DERELICT, PLAYER, PROLOGUE, prologue, PROLOGUE_STEPS } from "../scenarios/prologue.js";

/** Seconds each step may take, about a third over what it does; the raiders', over the slowest of a dozen seeds. */
const LIMITS: Record<string, number> = {
    waking: 1,
    greeting: 1,
    first_engine: 11,
    first_move: 1,
    setting_off: 14,
    redesigning: 62,
    taking_claw: 110,
    fitting_claw: 75,
    claiming_gun_derelict: 75,
    stripping_on: 115,
    building_gun: 40,
    fighting_back: 55,
    building_big_gun: 60,
    mending: 35,
    more_raiders: 330,
    gunship: 390,
};

const stepAt = (name: string): number => PROLOGUE_STEPS.findIndex((step) => step.name === name);
const STRIPPING = stepAt("claiming_gun_derelict");

/** Play until step `to` begins, or a step takes longer than it may: that step's name, or null if none did. */
function overran(run: ScenePlay, to: number): string | null {
    while (run.playing < to) {
        const { name } = PROLOGUE_STEPS[run.playing]!;
        const from = run.finished.at(-1) ?? 0;
        const at = run.playing;
        while (run.playing === at && (run.ran - from) * run.dt < LIMITS[name]!) run.step();
        if (run.playing !== at + 1) return `${name} is not done in ${LIMITS[name]} s`;
    }
    return null;
}

/** Play until step `to` begins, each before it finished in time. */
const playTo = (run: ScenePlay, to: number): void => expect(overran(run, to)).toBeNull();

describe("the prologue", () => {
    it("plays itself from a bare core, beating the raiders, to the gunship that is too much for it", { timeout: 120_000 }, () => {
        // The last wave beats the scripted ship on about one seed in eight, and which changes with anything that moves: it has three goes.
        // On the first of these the derelict comes to rest alongside its bow, where a gun there could never be finished.
        const won = [31, 1, 2].some((seed) => {
            const run = prologue(seed);
            playTo(run, stepAt("more_raiders"));
            expect(run.ships.currentStructure(PLAYER).modules.filter((m) => m.spec.kind === "hullGun")).toHaveLength(2);
            if (overran(run, PROLOGUE_STEPS.length - 1) !== null) return false;
            expect(run.ships.hasControl(PLAYER)).toBe(true);
            expect(run.ships.robots.on(run.world.bodies.indexOf(run.ships.body(PLAYER)))!.some((robot) => robot.companion)).toBe(true);
            playTo(run, PROLOGUE_STEPS.length);
            expect(run.lost).toBeNull();
            expect(run.ships.hasControl(PLAYER)).toBe(false);
            expect(run.totalProjectileHits).toBeGreaterThan(0);
            return true;
        });
        expect(won).toBe(true);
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
        playTo(run, stepAt("first_move"));
        run.playing = stepAt(name);
        run.world.bodies.angularVel[run.world.bodies.indexOf(run.ships.body(PLAYER))] = 0;
        const from = run.playing;
        for (let i = 0; i < 60; i++) run.step();
        expect(run.playing).toBe(from);
    });

    it("stays put with its one engine until it is told to go, then spins", () => {
        const run = playScene(PROLOGUE, 1, { waking: () => [{ kind: "readOn" }] });
        playTo(run, stepAt("first_move"));
        const { bodies } = run.world;
        const b = bodies.indexOf(run.ships.body(PLAYER));
        for (let i = 0; i < 60 * 60; i++) run.step();
        expect(PROLOGUE_STEPS[run.playing]!.name).toBe("first_move");
        expect(bodies.angularVel[b]).toBe(0);
        give(run, { kind: "order", ships: [PLAYER], order: { kind: "waypoint", target: CLAW_DERELICT }, append: false });
        for (let i = 0; i < 60 * LIMITS["setting_off"]!; i++) run.step();
        expect(PROLOGUE_STEPS[run.playing]!.name).toBe("redesigning");
    });

    it("is lost with the core, worn down or cut away, or with the companion", () => {
        const run = prologue(1);
        playTo(run, stepAt("first_move"));
        const player = (): ShipView =>
            shipIn(capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells), PLAYER)!;
        const well = player();
        expect(lossOf(well)).toBeNull();
        expect(lossOf({ ...well, bayRobots: well.bayRobots!.map(() => 0) })).toBe("companion");
        expect(lossOf(undefined)).toBe("core");
        const core = well.currentStructure.modules.findIndex((m) => m.spec.kind === "core");
        expect(lossOf({ ...well, integrity: well.integrity.map((left, m) => (m === core ? 0 : left)) })).toBe("core");
        const rest = subDesign(
            well.currentStructure,
            well.currentStructure.modules.map((_, m) => m).filter((m) => m !== core),
        );
        // Neither is on what is left: the core is what is said.
        expect(lossOf({ ...well, currentStructure: rest, integrity: rest.modules.map(() => 1), bayRobots: [] })).toBe("core");
    });

    it("stays lost, though the companion patches up the core", () => {
        const run = prologue(1);
        playTo(run, STRIPPING);
        expect(run.lost).toBeNull();
        const b = run.world.bodies.indexOf(run.ships.body(PLAYER));
        const core = run.ships.currentStructure(PLAYER).modules.findIndex((m) => isCompanionCore(m.spec));
        run.ships.damage.absorb(b, core, run.ships.currentStructure(PLAYER).modules[core]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        // As though it came back to a core already destroyed, rather than being on it, and lost with it.
        run.ships.robots.on(b)!.find((robot) => robot.companion)!.stood = 0;
        for (let i = 0; i < 6; i++) run.step();
        expect(run.lost).toBe("core");
        for (let i = 0; i < 60 * 10; i++) run.step();
        const player = shipIn(capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells), PLAYER)!;
        // Patched, which is what makes this worth holding to.
        expect(lossOf(player)).not.toBe("core");
        expect(run.lost).toBe("core");
    });

    it("says when a redesign still cannot turn both ways, and waits for another", () => {
        const at = stepAt("redesigning");
        // Both engines pushing the same way: it turns either way, but only by gathering speed.
        const both: Script = {
            waking: () => [{ kind: "readOn" }],
            first_move: () => [{ kind: "order", ships: [PLAYER], order: { kind: "waypoint", target: CLAW_DERELICT }, append: false }],
            redesigning: (player) => {
                const from = settleIds(blueprintOf(player.blueprint!)!);
                const engine = from.modules[1] as ModuleSpec;
                const { id: _, ...twin } = { ...engine, y: -engine.y };
                return [{ kind: "remodel", ships: [PLAYER], blueprint: { ...from, modules: [...from.modules, twin] } }];
            },
        };
        const run = playScene(PROLOGUE, 1, both);
        playTo(run, at);
        const said: (string | undefined)[] = [];
        for (let i = 0; i < 60 * 60 && !said.at(-1)?.includes("another go"); i++) {
            run.step();
            if (i % 6 !== 0) continue;
            const seen = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells);
            said.push(PROLOGUE_STEPS[at]!.remarks!(shipIn(seen, PLAYER)!, seen));
        }
        expect(said).toContain("On it. Give me a minute.");
        expect(said.at(-1)).toContain("another go");
        expect(run.playing).toBe(at);
    });

    it("plays on in a copy as it does in the original", { timeout: 30_000 }, () => {
        const run = prologue(1);
        playTo(run, stepAt("first_move"));
        const copy = cloneBattle(run);
        playTo(run, stepAt("redesigning"));
        expect(copy.playing).toBe(stepAt("first_move"));
        playTo(copy, stepAt("redesigning"));
        expect(copy.finished).toEqual(run.finished);
    });
});
