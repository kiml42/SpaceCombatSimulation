import { describe, expect, it } from "vitest";
import { compileBlueprint } from "../sim/index.js";
import { makeBattle } from "../scenarios/battle.js";
import { DINKY } from "../scenarios/blueprints.js";
import { doorOpen, inBay } from "../sim/shipBay.js";

/** A fighter bay's holding field, drawing a fighter in through its open door (SCS-375). */

const BAY = 1;

function scene() {
    const doctrine = compileBlueprint(DINKY).doctrine;
    const fighter = compileBlueprint({ ...DINKY, doctrine: { ...doctrine, approach: { ...doctrine.approach, refuelBelow: 0.5 } } });
    const carrier = compileBlueprint({
        name: "Carrier",
        modules: [
            { kind: "core", x: 0, y: 0, length: 6, width: 6 },
            { kind: "fighterBay", x: 10, y: 0, angle: 0, length: 14, width: 6, craft: DINKY.name, catapult: 1 },
        ],
        hangar: { [DINKY.name]: DINKY },
    });
    return makeBattle({ seed: 3 }, (ships, world) => {
        const c = ships.spawn(world, { design: carrier, x: 0, y: 0, angle: 0.3 });
        const f = ships.spawn(world, { design: fighter, x: 250, y: -150, angle: 0 });
        const b = world.bodies.indexOf(ships.body(f));
        for (let m = 0; m < fighter.modules.length; m++) ships.fuel.vent(b, m, ships.fuel.held(b, m) * 0.8);
        return { c, f };
    });
}

describe("a fighter bay's field", () => {
    it("takes hold of a fighter out in front of its open door, and draws it in to be stowed", () => {
        const run = scene();
        const { ships, world } = run;
        let heldOutside = false;
        for (let s = 0; s < 120 * 60 && (ships.stowed[run.c]?.length ?? 0) === 0; s++) {
            run.step();
            if (ships.alive[run.f] !== 1 || ships.padHeld[run.f] !== 1) continue;
            // Never through a door not wide open.
            expect(doorOpen(ships, run.c, BAY)).toBe(1);
            const b = world.bodies.indexOf(ships.body(run.f));
            if (!inBay(ships, world.bodies, run.f, b)) heldOutside = true;
        }
        expect(heldOutside).toBe(true);
        expect(ships.stowed[run.c]?.length).toBe(1);
    });
});
