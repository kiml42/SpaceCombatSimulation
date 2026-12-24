import { afterEach, describe, expect, it, vi } from "vitest";
import { compileBlueprint } from "../sim/index.js";
import { Turrets } from "../sim/turrets.js";
import { makeBattle } from "../scenarios/battle.js";
import { DINKY, GUNSHIP } from "../scenarios/blueprints.js";

/** The spin of a ship's hull and of its mounts, kg·m²/s, just after its first shot. */
function afterFirstShot(): { hull: number; mounts: number } {
    const run = makeBattle({ seed: 5 }, (ships, world) => ({
        i: ships.spawn(world, { design: compileBlueprint(GUNSHIP), x: 0, y: 0, team: 0 }),
        enemy: ships.spawn(world, { design: compileBlueprint(DINKY), x: 0, y: 300, team: 1 }),
    }));
    const { ships, world, i } = run;
    for (let k = 0; k < 1200 && ships.firedAt[i]! < 0; k++) run.step();
    expect(ships.firedAt[i]).toBeGreaterThanOrEqual(0);
    const b = world.bodies.indexOf(ships.body(i));
    let mounts = 0;
    for (const t of ships.turretIndex[i]!) mounts += ships.turrets.inertia[t]! * ships.turrets.rate[t]!;
    return { hull: world.bodies.angularVel[b]! / world.bodies.invInertia[b]!, mounts };
}

describe("a shot off its mount's centre line", () => {
    afterEach(() => void vi.restoreAllMocks());

    it("gives the ship and its mounts between them the spin the hull would have had whole", () => {
        const shared = afterFirstShot();
        vi.spyOn(Turrets.prototype, "twist").mockReturnValue(0);
        const whole = afterFirstShot();
        const moved = shared.mounts - whole.mounts;
        expect(Math.abs(moved)).toBeGreaterThan(1);
        expect((shared.hull - whole.hull) / -moved).toBeCloseTo(1, 3);
    });
});
