import { describe, expect, it } from "vitest";
import { compileBlueprint, DAMAGE_ENERGY_PER_KG, DEFAULT_DOCTRINE, type Blueprint } from "../sim/index.js";
import { makeBattle } from "../scenarios/battle.js";
import { GUNSHIP } from "../scenarios/blueprints.js";

/**
 * A Gunship keeping a sideways speed of up to `tangentialMax` m/s, and so evading within it, holding each push
 * `evasionHold` flight times, `range` from another that shoots at it.
 */
function scene(tangentialMax: number, range = 2000, seed = 3, evasionHold = 1) {
    const evading: Blueprint = {
        ...GUNSHIP,
        doctrine: {
            targeting: { ...DEFAULT_DOCTRINE.targeting, ...GUNSHIP.doctrine?.targeting },
            approach: { ...DEFAULT_DOCTRINE.approach, ...GUNSHIP.doctrine?.approach, tangentialMin: 0, tangentialMax, evasionHold },
        },
    };
    return makeBattle({ seed }, (ships, world) => {
        const c = ships.spawn(world, { design: compileBlueprint(evading), x: 0, y: 0, team: 0 });
        const d = ships.spawn(world, { design: compileBlueprint(GUNSHIP), x: range, y: 0, angle: Math.PI, team: 1 });
        return { c, d };
    });
}

interface Evading {
    evadeSide: readonly number[];
    evadeSpeed: readonly number[];
    evadeX: readonly number[];
    evadeY: readonly number[];
    evadeFromX: readonly number[];
    evadeFromY: readonly number[];
}

describe("evasive manoeuvres", () => {
    it("does not evade with no room in its band of sideways speeds", () => {
        const run = scene(0);
        const ships = run.ships as unknown as Evading;
        for (let s = 0; s < 10 * 60; s++) {
            run.step();
            expect(ships.evadeSpeed[run.c]).toBe(0);
            expect(Number.isNaN(ships.evadeX[run.c]!)).toBe(true);
        }
    });

    it("pushes sideways either way, holding each push a while", () => {
        // A band narrow enough for a Gunship's push to cross its middle often, which it leans towards.
        const run = scene(2, 2000, 1);
        const ships = run.ships as unknown as Evading;
        const sides: number[] = [];
        for (let s = 0; s < 60 * 60; s++) {
            run.step();
            if (Number.isNaN(ships.evadeX[run.c]!)) continue;
            const side = ships.evadeSide[run.c]!;
            expect(Math.sign(ships.evadeSpeed[run.c]!)).toBe(side);
            if (sides[sides.length - 1] !== side) sides.push(side);
        }
        expect(sides).toContain(1);
        expect(sides).toContain(-1);
        // Held: a few changes a minute, not one a step.
        expect(sides.length).toBeLessThan(60);
    });

    it("shows where the gun expects it, and where its push puts it instead, across the line of fire", () => {
        const run = scene(30, 2000, 1);
        const ships = run.ships as unknown as Evading;
        const bodies = run.world.bodies;
        let seen = 0;
        for (let s = 0; s < 30 * 60; s++) {
            run.step();
            if (Number.isNaN(ships.evadeX[run.c]!)) continue;
            seen++;
            const b = bodies.indexOf(run.ships.body(run.c));
            const e = bodies.indexOf(run.ships.body(run.d));
            const stepX = ships.evadeX[run.c]! - ships.evadeFromX[run.c]!;
            const stepY = ships.evadeY[run.c]! - ships.evadeFromY[run.c]!;
            const lineX = bodies.x[b]! - bodies.x[e]!;
            const lineY = bodies.y[b]! - bodies.y[e]!;
            // Square to the line of fire, as drawn before the step moved them.
            const across = Math.abs(stepX * lineX + stepY * lineY) / (Math.hypot(stepX, stepY) * Math.hypot(lineX, lineY) || 1);
            expect(across).toBeLessThan(0.05);
        }
        expect(seen).toBeGreaterThan(0);
    });

    it("stops evading a gun whose ship has lost control", () => {
        const run = scene(30, 2000, 1);
        const ships = run.ships as unknown as Evading;
        const shooter = run.ships.currentStructure(run.d);
        let evaded = false;
        for (let s = 0; s < 20 * 60; s++) {
            if (s === 4 * 60) {
                expect(evaded).toBe(true);
                // Its cores out: its guns will not fire again.
                const body = run.world.bodies.indexOf(run.ships.body(run.d));
                shooter.modules.forEach((m, k) => {
                    if (m.spec.kind === "core") run.ships.damage.absorb(body, k, m.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
                });
            }
            run.step();
            if (s < 4 * 60) evaded ||= ships.evadeSpeed[run.c] !== 0;
            // A step late at most: the gunner's control is looked at after the evader is flown.
            else if (s > 4 * 60) expect(ships.evadeSpeed[run.c]).toBe(0);
        }
    });
});
