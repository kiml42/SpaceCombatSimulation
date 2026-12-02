import { describe, expect, it } from "vitest";
import { compileBlueprint, Ships, type Blueprint } from "../sim/index.js";
import { passSpot, spotOn } from "../sim/shipRobotViews.js";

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
});
