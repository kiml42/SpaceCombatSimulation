import { describe, expect, it } from "vitest";
import { Ships, World, compileBlueprint, joints } from "../sim/index.js";
import { adopt } from "../sim/shipBreakup.js";
import { DINKY } from "../scenarios/blueprints.js";

const dinky = compileBlueprint(DINKY);

describe("a hull's count of welds cut through", () => {
    it("starts again when its body is set up, so a count carried from another body cannot keep a cut hull whole", () => {
        const world = new World({ dt: 1 / 60, seed: 3 });
        const ships = new Ships();
        const r = ships.spawn(world, { design: dinky, x: 0, y: 0, team: 1 });
        const b = world.bodies.indexOf(ships.body(r));
        // As a ship let go from a claw arrives: a count of one through, carried from a body set up as many times
        // as this one will have been once it is set up afresh.
        ships.throughSeen[r] = 1;
        ships.throughSetUp[r] = ships.damage.cutSetUp(b) + 1;
        adopt(
            ships,
            r,
            b,
            ships.currentStructure(r),
            () => r,
            (m) => m,
        );
        // One weld through that holds a module on by itself: it must come off.
        const all = joints(dinky);
        const lone = all.findIndex((j, k) => all.every((o, n) => n === k || (o.a !== j.b && o.b !== j.b)));
        expect(lone).toBeGreaterThanOrEqual(0);
        ships.damage.cutWeld(b, lone, all[lone]!.width);
        const before = ships.currentStructure(r).modules.length;
        ships.sever(world);
        expect(ships.currentStructure(r).modules.length).toBeLessThan(before);
    });
});
