import { describe, expect, it } from "vitest";
import { compileBlueprint, Ships, World } from "../sim/index.js";
import { swerveAcross, watchSwerves } from "../sim/swerve.js";
import { CORVETTE } from "../scenarios/blueprints.js";

const DT = 1 / 60;

/** How hard a ship is seen to swerve across `ux`, `uy` after `steps` of the sideways acceleration `at` each gives it, m/s². */
function seen(at: (step: number) => number, steps: number, ux = 1, uy = 0): number {
    const world = new World({ dt: DT, seed: 1 });
    const ships = new Ships();
    const i = ships.spawn(world, { design: compileBlueprint(CORVETTE), x: 0, y: 0 });
    const b = world.bodies.indexOf(ships.body(i));
    for (let s = 0; s <= steps; s++) {
        watchSwerves(ships, world.bodies, DT);
        world.bodies.vy[b]! += at(s) * DT;
    }
    return swerveAcross(ships, i, ux, uy);
}

describe("how hard a ship is seen to swerve", () => {
    it("is its acceleration across the line of fire, and none of it along it", () => {
        expect(seen(() => 4, 8 * 60)).toBeCloseTo(4, 2);
        expect(seen(() => 4, 8 * 60, 0, 1)).toBeCloseTo(0, 6);
    });

    it("counts pushes either way alike, so one switching direction is still seen to swerve", () => {
        expect(seen((s) => (s % 120 < 60 ? 4 : -4), 8 * 60)).toBeCloseTo(4, 2);
    });

    it("is nothing for one flying straight, and fades once it stops", () => {
        expect(seen(() => 0, 3 * 60)).toBe(0);
        expect(seen((s) => (s < 4 * 60 ? 4 : 0), 8 * 60)).toBeLessThan(1);
    });

    it("makes little of a single jolt, however hard", () => {
        const jolted = seen((s) => (s === 60 ? 6000 : 0), 62);
        expect(jolted).toBeGreaterThan(0);
        expect(jolted).toBeLessThan(1.5);
    });
});
