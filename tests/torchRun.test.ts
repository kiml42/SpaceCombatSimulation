import { describe, expect, it } from "vitest";
import { compileBlueprint } from "../sim/index.js";
import { LASER_FRIGATE, TORCH } from "../scenarios/blueprints.js";
import { torchRun } from "../scenarios/torchRun.js";

/**
 * The torch ships' hit and run, as it comes out of doctrine and a bow engine
 * rather than out of any rule for it: each goes in to where its flame burns,
 * is shoved back out by the same flame, and comes in again.
 */
describe("a torch run", () => {
    const battle = torchRun();
    const bodies = battle.world.bodies;
    const { torches, target } = battle;

    // In is where its flame lands on the hull: the target's radius, measured from
    // its centre, and the torch's reach, which is its flame's.
    const radius = compileBlueprint(LASER_FRIGATE).radius;
    const IN = radius + compileBlueprint(TORCH).reach;
    const OUT = IN + 40;
    /** Separate passes each torch makes: in under IN metres, then out past OUT. */
    const passes = torches.map(() => 0);
    const inside = torches.map(() => false);
    // Damage put down to a torch on the frigate, not by a module striking it: its flame's, as it has no gun.
    let credited = 0;
    for (let step = 0; step < 180 * 60; step++) {
        battle.step();
        const { credit, ships } = battle;
        for (let h = 0; h < credit.count; h++) {
            const victim = ships.pilotAt(credit.victim[h]!, credit.module[h]!);
            const flame = credit.attackerModule[h]! < 0;
            if (flame && torches.includes(ships.attackerOf(credit, h)) && victim === target) credited += credit.energy[h]!;
        }
        const g = bodies.indexOf(battle.ships.body(target));
        torches.forEach((t, k) => {
            const a = bodies.indexOf(battle.ships.body(t));
            if (a < 0 || g < 0 || !battle.ships.hasControl(t)) return;
            const distance = Math.hypot(bodies.x[a]! - bodies.x[g]!, bodies.y[a]! - bodies.y[g]!);
            if (!inside[k] && distance < IN) inside[k] = true;
            else if (inside[k] && distance > OUT) {
                inside[k] = false;
                passes[k]!++;
            }
        });
    }

    it("burns the frigate", () => {
        const g = bodies.indexOf(battle.ships.body(target));
        let worst = 1;
        const modules = compileBlueprint(LASER_FRIGATE).modules.length;
        for (let m = 0; m < modules; m++) worst = Math.min(worst, battle.ships.damage.integrity(g, m));
        expect(worst).toBeLessThan(1);
    });

    it("is credited with what its flame does, so the battle's decision counts it as fighting", () => {
        // Hundreds of megajoules; without the flame, about one from what else is put down to it.
        expect(credited).toBeGreaterThan(50e6);
    });

    it("goes in and comes back out, more than once", () => {
        expect(Math.max(...passes)).toBeGreaterThanOrEqual(2);
    });
});
