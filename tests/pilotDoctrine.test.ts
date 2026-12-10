import { describe, expect, it } from "vitest";
import { compileBlueprint, DEFAULT_DOCTRINE, type Blueprint, type Doctrine } from "../sim/index.js";
import { OrderCancelCondition } from "../sim/ships.js";
import { STEER_SPIN } from "../sim/helm.js";
import { makeBattle } from "../scenarios/battle.js";
import { BARE_CORE, BROADSIDE, DINKY } from "../scenarios/blueprints.js";

/** `blueprint` with its approach doctrine changed by `approach`. */
function withApproach(blueprint: Blueprint, approach: Partial<Doctrine["approach"]>): Blueprint {
    const doctrine = blueprint.doctrine ?? DEFAULT_DOCTRINE;
    return { ...blueprint, doctrine: { ...doctrine, approach: { ...doctrine.approach, ...approach } } };
}

/**
 * A Broadside settled in its band, holding its guns on, with a core coming up
 * from astern to pass 10 m off at 13 s: where it is, x and y, at `seconds`.
 */
function sidestep(approach: Partial<Doctrine["approach"]>, seconds: number): { x: number; y: number } {
    const run = makeBattle({ seed: 4 }, (ships, world) => {
        const design = compileBlueprint(withApproach(BROADSIDE, { burnWeight: 0, ...approach }));
        const mine = ships.spawn(world, { design, x: 0, y: 0, angle: Math.PI / 2, team: 0 });
        const them = ships.spawn(world, { design: compileBlueprint(BARE_CORE), x: 500, y: 0, team: 1 });
        ships.spawn(world, { design: compileBlueprint(BARE_CORE), x: 10, y: -1300, vy: 100, team: 0 });
        ships.clearOrder(mine);
        ships.pushOrder(mine, them, 300, 600, 150, OrderCancelCondition.None);
        return { mine, them };
    });
    for (let s = 0; s < seconds * 60; s++) run.step();
    const b = run.world.bodies.indexOf(run.ships.body(run.mine));
    return { x: run.world.bodies.x[b]!, y: run.world.bodies.y[b]! };
}

describe("a pilot's own doctrine", () => {
    it("corrects its velocity as quickly as its response time says", () => {
        const speed = (responseTime: number): number => {
            const run = makeBattle({ seed: 4 }, (ships, world) => {
                const design = compileBlueprint(withApproach(BROADSIDE, { burnWeight: 0, responseTime }));
                const mine = ships.spawn(world, { design, x: 0, y: 0, team: 0 });
                const them = ships.spawn(world, { design: compileBlueprint(BARE_CORE), x: 3000, y: 0, team: 1 });
                ships.clearOrder(mine);
                ships.pushOrder(mine, them, 300, 500, 10, OrderCancelCondition.None);
                return { mine, them };
            });
            for (let s = 0; s < 60; s++) run.step();
            const b = run.world.bodies.indexOf(run.ships.body(run.mine));
            return Math.hypot(run.world.bodies.vx[b]!, run.world.bodies.vy[b]!);
        };
        expect(speed(1)).toBeGreaterThan(speed(4) * 1.5);
    });

    it("starts to dodge only within the time it looks ahead", () => {
        // Two seconds before the pass: looking six seconds ahead it is already
        // moving off its spot, looking one it has not started.
        const far = sidestep({ avoidHorizon: 6 }, 11);
        const near = sidestep({ avoidHorizon: 1 }, 11);
        expect(Math.hypot(far.x, far.y)).toBeGreaterThan(Math.hypot(near.x, near.y) + 1);
    });

    it("dodges further the faster it asks to go", () => {
        const hard = sidestep({ dodgeSpeed: 120 }, 15);
        const soft = sidestep({ dodgeSpeed: 20 }, 15);
        expect(Math.hypot(hard.x, hard.y)).toBeGreaterThan(Math.hypot(soft.x, soft.y) + 1);
    });
});

describe("resisting spin", () => {
    /**
     * The fastest a Dinky that turns only one way spins over `seconds`, flying at a core 3 km off, on a band of
     * passes so it has a sideways speed to build on the way.
     */
    function fastestSpin(spinResist: number, seconds: number): number {
        const run = makeBattle({ seed: 4 }, (ships, world) => {
            // Minding nothing more for pushing off course, as allocation once did: else it pushes straight and never spins.
            const design = compileBlueprint(withApproach(DINKY, { spinResist, acrossCost: 0, tangentialMin: 60, tangentialMax: 100 }));
            const mine = ships.spawn(world, { design, x: 0, y: 0, team: 0 });
            const them = ships.spawn(world, { design: compileBlueprint(BARE_CORE), x: 3000, y: 0, team: 1 });
            const b = world.bodies.indexOf(ships.body(mine));
            for (const m of [2, 7, 8]) ships.damage.absorb(b, m, ships.damage.capacityLeft(b, m));
            ships.clearOrder(mine);
            ships.pushOrder(mine, them, 300, 500, 10, OrderCancelCondition.None);
            return { mine, them };
        });
        let fastest = 0;
        for (let s = 0; s < seconds * 60; s++) {
            run.step();
            const b = run.world.bodies.indexOf(run.ships.body(run.mine));
            fastest = Math.max(fastest, Math.abs(run.world.bodies.angularVel[b]!));
        }
        return fastest;
    }

    it("holds back the push that would spin it faster", () => {
        const free = fastestSpin(0, 20);
        const resisted = fastestSpin(1, 20);
        // At one, it tops out at `STEER_SPIN`, an eighth of a turn a second.
        expect(resisted).toBeLessThan(STEER_SPIN * 1.05);
        expect(free).toBeGreaterThan(STEER_SPIN * 1.5);
    });
});
