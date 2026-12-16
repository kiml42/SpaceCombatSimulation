import { describe, expect, it } from "vitest";
import { capture, Snapshot } from "../sim/snapshot.js";
import { asteroidField } from "../scenarios/asteroidField.js";
import { makeBattle } from "../scenarios/battle.js";
import { BEAM_CARRIER, DINKY } from "../scenarios/blueprints.js";
import { compileBlueprint } from "../sim/index.js";

/** What a ship is keeping clear of, carried to the picture for a selected ship's red ring. */
describe("what a ship is avoiding", () => {
    it("is another body, with the room it wants from it", () => {
        // Among rocks, something is kept clear of before long.
        const battle = asteroidField();
        let seen = false;
        const view = new Snapshot();
        for (let s = 0; s < 1200 && !seen; s++) {
            battle.step();
            capture(view, battle.world, battle.ships, battle.projectiles, battle.beams);
            for (const ship of view.ships.slice(0, view.shipCount)) {
                if (ship.avoiding === undefined) continue;
                expect(ship.avoiding).not.toBe(ship.body);
                expect(ship.avoidRoom).toBeGreaterThan(ship.currentStructure.radius);
                seen = true;
            }
        }
        expect(seen).toBe(true);
    });

    it("is a carrier's whole hull, to a fighter", () => {
        // Everything is in one plane: a fighter keeps clear of all of a hull, not only what is thick.
        const carrier = compileBlueprint(BEAM_CARRIER);
        const dinky = compileBlueprint(DINKY);
        const battle = makeBattle({ seed: 1 }, (ships, world) => {
            ships.spawn(world, { design: carrier, x: 0, y: 0, angle: 0, team: 0 });
            const fighter = ships.spawn(world, { design: dinky, x: -150, y: 0, angle: 0, team: 0 });
            world.bodies.vx[world.bodies.indexOf(ships.body(fighter))] = 40;
            return { fighter };
        });
        battle.step();
        const { ships, fighter } = battle;
        expect(ships.dodgingOf(fighter)).toBe(0);
        const separation = ships.doctrines[fighter]!.approach.separationRadii;
        expect(ships.dodgingRoom[fighter]!).toBeCloseTo((carrier.radius + dinky.radius) * (1 + separation));
        expect(ships.dodgingTouch[fighter]).toBeCloseTo(carrier.radius + dinky.radius);
    });
});
