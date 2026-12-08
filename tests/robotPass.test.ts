import { describe, expect, it } from "vitest";
import { compileBlueprint, Ships, type Blueprint } from "../sim/index.js";
import { passSpot, spotOn } from "../sim/shipRobotViews.js";
import { crawl, pathTo, walk, walkTime, type Robot } from "../sim/robots.js";

/** Three hull plates in a row along x, 10 m long and 6 m wide, and a core beside the first. */
const ROW: Blueprint = {
    name: "Row",
    modules: [
        { kind: "core", x: 0, y: 8, length: 6, width: 10 },
        { kind: "structure", x: 0, y: 0, length: 10, width: 6 },
        { kind: "structure", x: 10, y: 0, length: 10, width: 6 },
        { kind: "structure", x: 20, y: 0, length: 10, width: 6 },
    ],
};

describe("a robot passing over a module", () => {
    it("keeps near the straight way through it, not out at its own spot", () => {
        const design = compileBlueprint(ROW);
        const ships = new Ships();
        const path = Int32Array.of(1, 2, 3);
        for (let tag = 0; tag < 20; tag++) {
            expect(passSpot(ships, design, path, 1, tag)).toBe(true);
            const pass = { x: ships.spotX, y: ships.spotY };
            spotOn(ships, design, 2, tag);
            // Across the row, a fifth of how far its own spot strays.
            expect(Math.abs(pass.y)).toBeLessThanOrEqual(Math.abs(ships.spotY) * 0.2 + 1e-9);
            expect(Math.abs(pass.x)).toBeLessThanOrEqual(Math.abs(ships.spotX) * 0.2 + 1e-9);
        }
    });

    it("is walked at a steady pace along the way it is drawn, so arrives just as planned", () => {
        const design = compileBlueprint(ROW);
        const n = design.modules.length;
        const dist = new Float64Array(n);
        const prev = new Int32Array(n);
        walk(design, 1, dist, prev, () => true);
        const path = pathTo(prev, dist, 3)!;
        for (let tag = 0; tag < 10; tag++) {
            const robot = { path, leg: 0, along: 0, at: 1, tag } as unknown as Robot;
            const time = walkTime(design, prev, 3, tag);
            crawl(design, robot, time * 0.999);
            expect(robot.leg).toBeLessThan(path.length - 1);
            crawl(design, robot, time * 0.002);
            expect(robot.leg).toBe(path.length - 1);
            expect(robot.at).toBe(3);
        }
    });
});
