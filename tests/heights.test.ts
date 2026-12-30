import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compileBlueprint, FIGHTER_HEIGHT, HEIGHTS, HULL_HEIGHT } from "../sim/index.js";
import { HullPath, modulesAlong } from "../sim/hull.js";
import { CORVETTE, GUNSHIP } from "../scenarios/blueprints.js";
import { duel } from "../scenarios/duel.js";

/** Shots at heights of their own (`HEIGHTS`), which is off everywhere but where it is asked for. */
describe("shots that climb and fall", () => {
    beforeEach(() => void (HEIGHTS.on = true));
    afterEach(() => void (HEIGHTS.on = false));

    const corvette = compileBlueprint(CORVETTE);
    const gunship = compileBlueprint(GUNSHIP);
    const path = new HullPath();
    /** What a line down the length of `design` meets, `z` high at its bow end and climbing `slope` a metre. */
    const met = (design: typeof corvette, z: number, slope = 0, y = 0): number[] => {
        const reach = design.radius + 1;
        modulesAlong(design, reach, y, -reach, y, path, undefined, -1, undefined, undefined, -1, z, slope);
        return [...path.module.slice(0, path.count)];
    };

    it("meet a thin hull at its height, and pass over and under it", () => {
        const across = corvette.modules.findIndex((m) => !m.weaponsLayer && m.spec.kind === "structure");
        const y = corvette.modules[across]!.y;
        expect(met(corvette, HULL_HEIGHT, 0, y)).toContain(across);
        expect(met(corvette, 0.1, 0, y)).not.toContain(across);
        expect(met(corvette, -3.1, 0, y)).not.toContain(across);
    });

    it("meet a turret's dome over the deck, and its block below", () => {
        const turret = gunship.modules.findIndex((m) => m.spec.kind === "turret");
        const y = gunship.modules[turret]!.y;
        expect(met(gunship, FIGHTER_HEIGHT, 0, y)).toContain(turret);
        expect(met(gunship, HULL_HEIGHT, 0, y)).toContain(turret);
        expect(met(gunship, 3.1, 0, y)).not.toContain(turret);
    });

    it("come down through a deck partway along, by its top rather than a side", () => {
        const slope = -0.2;
        const reach = corvette.radius + 1;
        met(corvette, 3, slope);
        const top = [...path.nz.slice(0, path.count)].indexOf(1);
        expect(top).toBeGreaterThanOrEqual(0);
        expect(path.nx[top]).toBe(0);
        expect(path.ny[top]).toBe(0);
        // Where it has fallen from 3 m to that module's top.
        const m = corvette.modules[path.module[top]!]!;
        const high = 3 + slope * path.entry[top]!;
        expect(high).toBeCloseTo(m.weaponsLayer ? Math.max(6, m.stats.thickness) / 2 : HULL_HEIGHT + m.stats.thickness / 2, 9);
        expect(path.entry[top]).toBeLessThan(2 * reach);
    });

    it("are aimed up or down at what they are fired at, and stray both ways", () => {
        const battle = duel();
        const heights = new Set<number>();
        for (let step = 0; step < 60 * 12; step++) {
            battle.step();
            for (let i = 0; i < battle.projectiles.highWater; i++) {
                if (battle.projectiles.alive[i] === 1 && battle.projectiles.fragment[i] === 0) heights.add(battle.projectiles.vz[i]!);
            }
        }
        const climbs = [...heights];
        expect(climbs.some((vz) => vz > 0)).toBe(true);
        expect(climbs.some((vz) => vz < 0)).toBe(true);
        // A few metres up or down over a kilometre or two.
        for (const vz of climbs) expect(Math.abs(vz)).toBeLessThan(20);
    });

    it("are in the two layers again once it is off", () => {
        HEIGHTS.on = false;
        const battle = duel();
        for (let step = 0; step < 60 * 12; step++) battle.step();
        for (let i = 0; i < battle.projectiles.highWater; i++) expect(battle.projectiles.vz[i]).toBe(0);
    });
});
