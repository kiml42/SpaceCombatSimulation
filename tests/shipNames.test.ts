import { describe, expect, it } from "vitest";
import { compileBlueprint, joints, Ships, World } from "../sim/index.js";
import { DINKY } from "../scenarios/blueprints.js";
import { teamName } from "../render/teams.js";
import { hooked } from "../scenarios/hooked.js";

describe("a ship's name", () => {
    it("counts each side from one, in the order its ships were put in", () => {
        const world = new World({ dt: 1 / 60, seed: 1 });
        const ships = new Ships();
        const dinky = compileBlueprint(DINKY);
        const order = [0, 1, 0, 0, 1, 2];
        const made = order.map((team, k) => ships.spawn(world, { design: dinky, x: k * 50, y: 0, team }));
        expect(made.map((i) => ships.serialOf(i))).toEqual([1, 1, 2, 3, 2, 1]);
    });

    it("is carried by a piece broken off a ship rather than counted again", () => {
        const run = hooked();
        const { ships } = run;
        const before = new Map<number, number>();
        for (let i = 0; i < ships.highWater; i++) if (ships.isAlive(i)) before.set(i, ships.serialOf(i));
        // The first corvette's bow cut away, a second in.
        for (let s = 0; s < 60; s++) run.step();
        const body = run.world.bodies.indexOf(ships.body(0));
        const design = ships.currentStructure(0);
        const bow = design.modules.reduce((best, m, k) => (m.x > design.modules[best]!.x ? k : best), 0);
        joints(design).forEach((joint, k) => {
            if (joint.a === bow || joint.b === bow) ships.damage.cutWeld(body, k, joint.width * 2);
        });
        for (let s = 0; s < 60 && run.totalSevered === 0; s++) run.step();
        expect(run.totalSevered).toBeGreaterThan(0);
        // Every ship there now, pieces included, carries a number its side was already using.
        const used = new Map<number, Set<number>>();
        for (const [i, serial] of before) {
            const team = ships.teamOf(i);
            if (!used.has(team)) used.set(team, new Set());
            used.get(team)!.add(serial);
        }
        let pieces = 0;
        for (let i = 0; i < ships.highWater; i++) {
            if (!ships.isAlive(i) || before.has(i)) continue;
            pieces++;
            expect(used.get(ships.teamOf(i))?.has(ships.serialOf(i))).toBe(true);
        }
        expect(pieces).toBeGreaterThan(0);
    });

    it("is the side's colour", () => {
        expect([0, 1, 2, 3, 4].map((team) => teamName(team))).toEqual(["Blue", "Red", "Green", "Magenta", "Blue"]);
        expect(teamName(-1)).toBe("");
    });
});
