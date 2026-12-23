import { describe, expect, it } from "vitest";
import { makeBattle } from "../scenarios/battle.js";
import { compileBlueprint, DAMAGE_ENERGY_PER_KG, moduleStats, settleIds, type Blueprint, type ModuleSpec } from "../sim/index.js";
import { fittingOf } from "../sim/rebuild.js";
import { chargeOf, loadOf, RobotMode, workRate, type Robot } from "../sim/robots.js";

const CORE: ModuleSpec = { kind: "core", companion: true, x: 0, y: 0, length: 4, width: 4 };
const BLOCK: ModuleSpec = { kind: "structure", x: -4, y: 0, length: 4, width: 4 };
const BAY: ModuleSpec = { kind: "robotBay", x: 3, y: 0, length: 2, width: 2 };
const SHIP: Blueprint = settleIds({ name: "Player", modules: [CORE, BLOCK] });
const WITH_BAY: Blueprint = settleIds({ name: "Player and robots", modules: [CORE, BLOCK, BAY] });
const ENEMY: Blueprint = {
    name: "Enemy",
    modules: [
        { kind: "core", x: 0, y: 0, length: 2, width: 2 },
        { kind: "hullGun", x: 2, y: 0, angle: 0, length: 2, width: 0.5 },
    ],
};

/** The player's ship, its block half broken, and an enemy with nothing to aim at it by, `off` metres ahead. */
function scene(off: number, blueprint = SHIP) {
    const battle = makeBattle({ seed: 1, projectiles: 16, beams: 4 }, (ships, world) => {
        const player = ships.spawn(world, { design: compileBlueprint(blueprint), x: 0, y: 0, angle: 0, team: 0 });
        // Facing away, so it never fires.
        const enemy = ships.spawn(world, { design: compileBlueprint(ENEMY), x: off, y: 0, angle: 0, team: 1 });
        return { player, enemy };
    });
    const { ships, world, player } = battle;
    const body = (): number => world.bodies.indexOf(ships.body(player));
    const hurt = (): void => {
        const stats = ships.designs[player]!.modules[1]!.stats;
        ships.damage.absorb(body(), 1, stats.hitPoints * DAMAGE_ENERGY_PER_KG * 0.5);
    };
    const companion = (): Robot | undefined => ships.robots.on(body())!.find((robot) => robot.companion);
    const run = (seconds: number): void => {
        for (let t = 0; t < seconds * 60; t++) battle.step();
    };
    hurt();
    return { ...battle, body, companion, run };
}

const FAR = 50_000;
const NEAR = 100;

describe("the companion", () => {
    it("is five times as quick as a repair robot and carries 3.4 times as much", () => {
        const { ships, body } = scene(FAR, WITH_BAY);
        const robots = ships.robots.on(body())!;
        const companion = robots.find((robot) => robot.companion)!;
        const robot = robots.find((other) => !other.companion)!;
        expect(workRate(companion) / workRate(robot)).toBe(5);
        expect(loadOf(companion) / loadOf(robot)).toBeCloseTo(3.375, 9);
        expect(chargeOf(companion) / chargeOf(robot)).toBeCloseTo(3.375, 9);
        expect([companion.metal, companion.charge]).toEqual([loadOf(companion), chargeOf(companion)]);
    });

    it("is not counted in what its core takes to build", () => {
        const stats = moduleStats(CORE);
        expect(fittingOf(stats)).toBeCloseTo(stats.fittingMass - 300 * 3.375, 6);
    });

    it("mends its ship while nothing threatens it", () => {
        const { ships, body, run } = scene(FAR);
        run(60);
        expect(ships.damage.absorbedAt(body(), 1)).toBe(0);
    });

    it("stays in its core while an armed enemy can reach it, and comes out once none can", () => {
        const { ships, world, body, companion, enemy, run } = scene(NEAR);
        run(20);
        expect(companion()!.mode).toBe(RobotMode.Berthed);
        expect(ships.damage.absorbedAt(body(), 1)).toBeGreaterThan(0);
        world.bodies.x[world.bodies.indexOf(ships.body(enemy))] = FAR;
        run(60);
        expect(ships.damage.absorbedAt(body(), 1)).toBe(0);
    });

    it("goes home when an enemy comes within reach of it at work", () => {
        const { ships, world, companion, enemy, run } = scene(FAR);
        while (companion()!.mode !== RobotMode.Working) run(1 / 60);
        world.bodies.x[world.bodies.indexOf(ships.body(enemy))] = NEAR;
        run(10);
        expect(companion()!.mode).toBe(RobotMode.Berthed);
    });

    it("carries on with a job under attack, on the side away from the enemy", () => {
        const { ships, player, body, companion, run } = scene(NEAR);
        ships.scripted[player] = 1;
        while (companion()!.mode !== RobotMode.Working) run(1 / 60);
        run(1);
        expect(companion()!.mode).toBe(RobotMode.Working);
        expect(companion()!.shelterX).toBeLessThan(-0.5);
        run(60);
        expect(ships.damage.absorbedAt(body(), 1)).toBe(0);
    });

    it("is never rebuilt, though a robot bay's robots are", () => {
        const { ships, body, companion, run } = scene(FAR, WITH_BAY);
        while (ships.robots.on(body())!.length > 0) ships.robots.lose(body(), 0);
        run(90);
        expect(companion()).toBeUndefined();
        expect(ships.robots.on(body())!).toHaveLength(1);
    });
});
