import { describe, expect, it } from "vitest";
import { compileBlueprint, Rng, Ships, World } from "../sim/index.js";
import { moduleStats, PRESSURE_FED_ROUGHNESS } from "../sim/modules.js";
import { engineShake, gunScatter, strayAngle } from "../sim/scatter.js";
import { DAMAGE_ENERGY_PER_KG } from "../sim/damage.js";
import { CORVETTE, DINKY, GUNSHIP } from "../scenarios/blueprints.js";

const corvette = compileBlueprint(CORVETTE);
const gunship = compileBlueprint(GUNSHIP);

function afloat(design = corvette) {
    const world = new World({ dt: 1 / 60, seed: 1 });
    const ships = new Ships();
    ships.spawn(world, { design, x: 0, y: 0 });
    const b = world.bodies.indexOf(ships.bodyIds[0]!);
    return { world, ships, b, shake: () => engineShake(ships, world.bodies, 0, b) };
}

describe("a gun's scatter", () => {
    it("is wider from a shorter barrel, and nothing for a beam", () => {
        const gun = (barrelCalibres: number) =>
            moduleStats({ kind: "turret", x: 0, y: 0, angle: 0, length: 4, width: 4, barrelCalibres }).gun!.scatter;
        expect(gun(50)).toBeCloseTo(0.0015, 9);
        expect(gun(20)).toBeGreaterThan(gun(50));
        expect(gun(90)).toBeLessThan(gun(50));
        expect(moduleStats({ kind: "beamTurret", x: 0, y: 0, angle: 0, length: 4, width: 4 }).gun!.scatter).toBe(0);
    });

    it("strays rounds by a bell curve of that width, never past three times it", () => {
        const rng = new Rng(7);
        const n = 20000;
        let sum = 0;
        let squares = 0;
        for (let k = 0; k < n; k++) {
            const stray = strayAngle(rng, 0.002);
            expect(Math.abs(stray)).toBeLessThanOrEqual(0.006);
            sum += stray;
            squares += stray * stray;
        }
        expect(Math.abs(sum / n)).toBeLessThan(0.00006);
        expect(Math.sqrt(squares / n)).toBeCloseTo(0.002, 4);
    });

    it("widens as the gun is damaged", () => {
        const { ships, b } = afloat();
        const mount = corvette.turrets[0]!;
        expect(gunScatter(ships, b, mount, 0)).toBeCloseTo(mount.gun.scatter, 12);
        ships.damage.absorb(b, mount.module, corvette.modules[mount.module]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG * 0.5);
        expect(gunScatter(ships, b, mount, 0)).toBeGreaterThan(mount.gun.scatter + 0.001);
    });

    it("widens as the ship's engines burn, less on a heavier ship", () => {
        const light = afloat();
        expect(light.shake()).toBe(0);
        light.ships.throttles[0]!.fill(0.5);
        const half = light.shake();
        light.ships.throttles[0]!.fill(1);
        expect(light.shake()).toBeCloseTo(2 * half, 12);
        const mount = corvette.turrets[0]!;
        expect(gunScatter(light.ships, light.b, mount, light.shake())).toBeGreaterThan(mount.gun.scatter);

        const heavy = afloat(gunship);
        heavy.ships.throttles[0]!.fill(1);
        expect(heavy.shake()).toBeLessThan(light.shake());
    });

    it("shakes less from an engine too small for pumps", () => {
        const roughness = compileBlueprint(DINKY).engines.map((engine) => engine.roughness);
        expect(roughness).toContain(1);
        expect(roughness).toContain(PRESSURE_FED_ROUGHNESS);
    });
});
