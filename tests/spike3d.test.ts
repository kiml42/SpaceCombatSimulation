import { describe, expect, it } from "vitest";
import { BLUEPRINTS } from "../scenarios/blueprints.js";
import { compileBlueprint } from "../sim/index.js";
import { Battle3, DEFAULT_SETTINGS, type Settings } from "../spike3d/battle3.js";
import { cross, CROSSING, design3, Lift } from "../spike3d/design3.js";
import { drawUp, SCENES, stock } from "../spike3d/scenes3.js";

/** SPIKE: the sums of the 3D battle trial (spike3d/), not of the game. */

function fought(over: Partial<Settings>, seconds: number, scene = 2): Battle3 {
    const { sides, apart } = SCENES[scene]!;
    const settings = { ...DEFAULT_SETTINGS, ...over };
    const battle = new Battle3(drawUp(sides, apart, settings.seed), settings);
    while (battle.time < seconds) battle.step();
    return battle;
}
const state = (battle: Battle3): string =>
    JSON.stringify(battle.ships.map((s) => [s.x, s.y, s.z, s.qw, s.qx, s.qy, s.qz, s.wx, s.wy, s.wz, s.charge, ...s.absorbed]));

describe("spike: a battle in 3D", () => {
    it("plays the same again on the same seed, and not on another", () => {
        const first = state(fought({ seed: 5 }, 40));
        expect(state(fought({ seed: 5 }, 40))).toBe(first);
        expect(state(fought({ seed: 6 }, 40))).not.toBe(first);
    });

    it("keeps every ship flat when held to a plane, and lets them leave it when not", () => {
        for (const ship of fought({ plane: true }, 40).ships)
            expect([ship.z, ship.vz, ship.wx, ship.wy, ship.qx, ship.qy]).toEqual([0, 0, 0, 0, 0, 0]);
        expect(Math.max(...fought({}, 40).ships.map((ship) => Math.abs(ship.z)))).toBeGreaterThan(100);
    });

    it("keeps every number finite and every ship's matrix square, through a whole fight", () => {
        for (const { r, x, y, z } of fought({}, 90).ships) {
            expect([x, y, z].every(Number.isFinite)).toBe(true);
            expect(r[0]! ** 2 + r[3]! ** 2 + r[6]! ** 2).toBeCloseTo(1, 9);
            expect(r[0]! * r[1]! + r[3]! * r[4]! + r[6]! * r[7]!).toBeCloseTo(0, 9);
        }
    });

    it("lifts every stock ship without turning it, and rolls and pitches it without lifting it", () => {
        for (const blueprint of Object.values(BLUEPRINTS)) {
            const of = design3(compileBlueprint(blueprint));
            const { engines } = of.design;
            const most = Float64Array.from(engines, (e) => e.maxThrust);
            const total = most.reduce((a, b) => a + b, 0);
            const lift = new Lift(of, most);
            for (const [throttles, made, row] of [
                [lift.up, lift.lift, 0],
                [lift.roll, lift.rollTorque, 1],
                [lift.pitch, lift.pitchTorque, 2],
            ] as const) {
                const does = [0, 0, 0];
                engines.forEach((e, i) => {
                    expect(Math.abs(throttles[i]!)).toBeLessThan(1 + 1e-6);
                    const push = throttles[i]! * most[i]!;
                    does[0]! += push;
                    does[1]! += push * e.y;
                    does[2]! -= push * e.x;
                });
                const size = [total, total * of.radius, total * of.radius];
                does.forEach((got, k) => expect(got / (size[k]! || 1)).toBeCloseTo(k === row ? made / (size[k]! || 1) : 0, 5));
            }
            // None that has engines needs a stand-in: they are all spread out enough.
            expect(of.standInRoll + of.standInPitch > 0).toBe(engines.length === 0);
        }
    });

    it("meets a module where its box is, and passes over it", () => {
        const box = design3(stock("Gunship")).prisms[0]!;
        expect(cross(box, box.x, box.y, 100, 0, 0, -1)).toBe(true);
        expect(CROSSING.enter).toBeCloseTo(100 - box.zMax, 9);
        expect(CROSSING.nz).toBe(1);
        expect(cross(box, box.x - 500, box.y, box.zMax + 0.01, 1, 0, 0)).toBe(false);
    });

    it("lets a gun fire up and round, but not through its own ship", () => {
        for (const mount of design3(stock("Gun Platform")).mounts) {
            const sky = mount.sky;
            const row = (e: number): number => sky.slice(e * 48, (e + 1) * 48).reduce((a, b) => a + b, 0);
            expect(row(24)).toBe(48);
            expect(row(0)).toBe(0);
        }
    });
});
