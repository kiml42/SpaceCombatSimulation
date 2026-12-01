import { describe, expect, it } from "vitest";
import { compileBlueprint, math } from "../sim/index.js";
import { attackHeading } from "../sim/shipFlight.js";
import { makeBattle } from "../scenarios/battle.js";
import { GUNSHIP, LANCE_CORVETTE } from "../scenarios/blueprints.js";
import { duel, RAIL_DUEL } from "../scenarios/duel.js";

/** A Lance Corvette at the origin, facing a Gunship lying across its bow 300 m off. */
function scene() {
    const run = makeBattle({ seed: 1, pilots: false }, (ships, world) => ({
        corvette: ships.spawn(world, { design: compileBlueprint(LANCE_CORVETTE), x: 0, y: 0, angle: 0, team: 0 }),
        gunship: ships.spawn(world, { design: compileBlueprint(GUNSHIP), x: 300, y: 0, angle: math.PI / 2, team: 1 }),
    }));
    const bodies = run.world.bodies;
    const b = bodies.indexOf(run.ships.body(run.corvette));
    const tb = bodies.indexOf(run.ships.body(run.gunship));
    const lance = run.ships.designs[run.corvette]!.turrets.findIndex((t) => t.gun.plasmaReach > 0);
    return { run, bodies, b, tb, lance };
}

describe("a hull aimed by its guns", () => {
    it("points where its fixed main gun is aiming, when that gun is after a part of its target", () => {
        const { run, bodies, b, tb, lance } = scene();
        const ships = run.ships;
        const at = ships.locate(bodies, run.gunship, tb, ships.fightAt);
        const towards = Math.atan2(at.y - bodies.y[b]!, at.x - bodies.x[b]!);
        const whole = attackHeading(ships, run.corvette, b, at, bodies, towards, run.gunship, tb);

        // The gun after a part, and aiming a little off the target's middle: wherever its own lead and cone put it.
        ships.turretAiming[run.corvette]![lance] = run.gunship;
        ships.turretAimModule[run.corvette]![lance] = 0;
        const ti = ships.turretIndex[run.corvette]![lance]!;
        ships.turrets.wanted[ti] = towards - bodies.angle[b]! + 0.05;
        const aimed = attackHeading(ships, run.corvette, b, at, bodies, towards, run.gunship, tb);

        // Its gun fixed facing ahead, so the hull points where the gun wants to.
        expect(aimed).toBeCloseTo(bodies.angle[b]! + ships.turrets.wanted[ti]!, 6);
        expect(Math.abs(aimed - whole)).toBeGreaterThan(0.01);
    });

    it("points at the whole ship where its guns are after no part of it", () => {
        const { run, bodies, b, tb } = scene();
        const ships = run.ships;
        const at = ships.locate(bodies, run.gunship, tb, ships.fightAt);
        const towards = Math.atan2(at.y - bodies.y[b]!, at.x - bodies.x[b]!);
        expect(attackHeading(ships, run.corvette, b, at, bodies, towards, run.gunship, tb)).toBeCloseTo(towards, 6);
    });
});

describe("a gun after a part of a ship", () => {
    it("aims about half way out to the edge of its cone at most, so it gets to fire", () => {
        // Rail guns at a kilometre and more, where how far a target could dodge narrows each cone.
        const run = duel(20260905, RAIL_DUEL);
        const turrets = run.ships.turrets;
        let aimed = 0;
        let wide = 0;
        for (let s = 0; s < 120 * 60; s++) {
            run.step();
            for (let i = 0; i < run.ships.count; i++) {
                const aiming = run.ships.turretAiming[i];
                if (!run.ships.isAlive(i) || aiming === undefined) continue;
                for (let t = 0; t < aiming.length; t++) {
                    const ti = run.ships.turretIndex[i]![t]!;
                    if (aiming[t]! < 0 || !(turrets.fireSlack[ti]! > 0)) continue;
                    aimed++;
                    if (Math.abs(turrets.fireOffset[ti]!) > 0.75 * turrets.fireSlack[ti]!) wide++;
                }
            }
        }
        expect(aimed).toBeGreaterThan(1000);
        // Aimed at the part wherever it was, nearly a fifth of the time.
        expect(wide / aimed).toBeLessThan(0.01);
    });
});
