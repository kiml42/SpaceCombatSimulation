import { describe, expect, it } from "vitest";
import { math, modulesOverlap, type ModuleSpec } from "../sim/index.js";
import { hullSpot } from "../editor/hullSnap.js";

const { PI } = math;

/** A hull from -4 to 4 along x and -2.5 to 2.5 across. */
const hull: ModuleSpec = { kind: "structure", x: 0, y: 0, length: 8, width: 5 };

const close = (spot: { x: number; y: number; angle: number } | null, x: number, y: number, angle: number): void => {
    expect(spot).not.toBeNull();
    expect(spot!.x).toBeCloseTo(x, 6);
    expect(spot!.y).toBeCloseTo(y, 6);
    expect(math.normalizeAngle(spot!.angle - angle)).toBeCloseTo(0, 6);
};

describe("snapping onto the hull", () => {
    it("puts an engine on by its mounting face, bell out", () => {
        const engine: ModuleSpec = { kind: "engine", x: 0, y: 0, angle: 0, length: 1.5, width: 3 };
        close(hullSpot([hull], engine, -7, 0.2, 10, 0.5), -4, 0, PI);
    });

    it("puts a gun on by its back, barrel out, whichever way it came", () => {
        const gun: ModuleSpec = { kind: "hullGun", x: 0, y: 0, angle: PI, length: 4, width: 4, barrels: 1 };
        // The block's middle is half its length off the face.
        close(hullSpot([hull], gun, 0.1, 8, 10, 0.5), 0, 4.5, PI / 2);
    });

    it("turns anything else as little as it can to lie flat", () => {
        const tank: ModuleSpec = { kind: "tank", x: 0, y: 0, angle: 0.3, length: 6, width: 4 };
        close(hullSpot([hull], tank, 8, 0, 10, 0.5), 7, 0, 0);
        const across: ModuleSpec = { ...tank, angle: 1.4 };
        close(hullSpot([hull], across, 8, 0, 10, 0.5), 6, 0, PI / 2);
    });

    it("slides along the face, lining up with its ends", () => {
        const box: ModuleSpec = { kind: "structure", x: 0, y: 0, length: 2, width: 2 };
        // Free along the face where it is wanted...
        close(hullSpot([hull], box, 1.3, 5, 10, 0.2), 1.3, 3.5, 0);
        // ...flush with a corner within reach of one...
        close(hullSpot([hull], box, 2.9, 5, 10, 0.2), 3, 3.5, 0);
        // ...on the grid along it, where there is one...
        close(hullSpot([hull], box, 1.3, 5, 10, 0.2, 0.5), 1.5, 3.5, 0);
        // ...and never past half off the end.
        close(hullSpot([hull], box, 5, 6, 10, 0.2), 4, 3.5, 0);
    });

    it("never overlaps what is there, taking the next face instead", () => {
        const neighbour: ModuleSpec = { kind: "structure", x: 0, y: 4.5, length: 8, width: 4 };
        const box: ModuleSpec = { kind: "structure", x: 0, y: 0, length: 2, width: 2 };
        const spot = hullSpot([hull, neighbour], box, 0, 2.6, 10, 0.2);
        expect(spot).not.toBeNull();
        const placed = { ...box, ...spot! };
        expect(modulesOverlap(placed, hull)).toBe(false);
        expect(modulesOverlap(placed, neighbour)).toBe(false);
    });

    it("lets go beyond its reach", () => {
        const box: ModuleSpec = { kind: "structure", x: 0, y: 0, length: 2, width: 2 };
        expect(hullSpot([hull], box, 0, 40, 5, 0.2)).toBeNull();
        expect(hullSpot([], box, 0, 0, 5, 0.2)).toBeNull();
    });
});

describe("what the hull offers", () => {
    it("is never an engine's bell, which holds nothing on", () => {
        // Mounted on the hull's top face, bell up: its block from 2.5 to 4, the bell beyond.
        const engine: ModuleSpec = { kind: "engine", x: 0, y: 2.5, angle: PI / 2, length: 1.5, width: 3 };
        const box: ModuleSpec = { kind: "structure", x: 0, y: 0, length: 1, width: 1 };
        const spot = hullSpot([hull, engine], box, 2.1, 6.5, 10, 0.1);
        expect(spot).not.toBeNull();
        // Beside the block, against the bell nowhere.
        expect(spot!.y).toBeLessThan(4.6);
    });
});
