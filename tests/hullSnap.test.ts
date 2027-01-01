import { describe, expect, it } from "vitest";
import { math, modulesOverlap, type ModuleSpec } from "../sim/index.js";
import { contactWidth } from "../sim/blueprint.js";
import { hullSpot, snapsToHull } from "../editor/hullSnap.js";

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
    it("puts an engine on with its mounting face against the hull, bell out", () => {
        const engine: ModuleSpec = { kind: "engine", x: 0.75, y: 0, angle: 0, length: 1.5, width: 3 };
        close(hullSpot([hull], engine, -7, 0.2, { reach: 10, within: 0.5 }), -4.75, 0, PI);
    });

    it("puts a gun on by its back, barrel out, whichever way it came", () => {
        const gun: ModuleSpec = { kind: "hullGun", x: 0, y: 0, angle: PI, length: 4, width: 4, barrels: 1 };
        // The block's middle is half its length off the face.
        close(hullSpot([hull], gun, 0.1, 8, { reach: 10, within: 0.5 }), 0, 4.5, PI / 2);
    });

    it("slides an engine along a face by its machinery, not its bell", () => {
        // Lying along the hull's top face, bell towards -x; its machinery is at its +x end.
        const engine: ModuleSpec = { kind: "engine", x: -1.2, y: 3.3, angle: PI, length: 2.4, width: 1.6 };
        const spot = hullSpot([hull], engine, -4.4, 3.3, { reach: 1, within: 0.1, keepFacing: true });
        expect(spot).not.toBeNull();
        // Out until its machinery's middle is at the end, -4, its block's middle 1.2 m
        // further and its bell well past it; measured by its whole side, bell and all,
        // its block's middle stopped at -3.2.
        expect(spot!.x).toBeCloseTo(-4, 6);
        expect(spot!.y).toBeCloseTo(3.3, 6);
    });

    it("does not put anything on a slipway's building face", () => {
        // Facing +x from the hull's bow, its building face at x = 8.
        const slipway: ModuleSpec = { kind: "slipway", x: 6, y: 0, angle: 0, length: 4, width: 5 };
        const box: ModuleSpec = { kind: "structure", x: 0, y: 0, length: 2, width: 2 };
        const spot = hullSpot([hull, slipway], box, 9.2, 0, { reach: 1.5, within: 0.5 });
        if (spot !== null) expect(spot.x).toBeLessThan(8);
    });

    it("turns anything else as little as it can to lie flat", () => {
        const tank: ModuleSpec = { kind: "tank", x: 0, y: 0, angle: 0.3, length: 6, width: 4 };
        close(hullSpot([hull], tank, 8, 0, { reach: 10, within: 0.5 }), 7, 0, 0);
        const across: ModuleSpec = { ...tank, angle: 1.4 };
        close(hullSpot([hull], across, 8, 0, { reach: 10, within: 0.5 }), 6, 0, PI / 2);
    });

    it("stops on the centre line sliding along a face across it, its middle before a side", () => {
        // A hull off the line, from y -1.5 to 3.5: its stern face crosses the line off its own middle.
        const high: ModuleSpec = { kind: "structure", x: 0, y: 1, length: 8, width: 5 };
        const box: ModuleSpec = { kind: "structure", x: 0, y: 0, length: 2, width: 2 };
        const snapping = { reach: 10, within: 0.2, centreLine: true };
        close(hullSpot([high], box, -5, 0.15, snapping), -5, 0, 0);
        close(hullSpot([high], box, -5, -0.9, snapping), -5, -1, 0);
        close(hullSpot([high], box, -5, 0.15, { ...snapping, centreLine: false }), -5, 0.15, 0);
    });

    it("slides along the face, lining up with its ends", () => {
        const box: ModuleSpec = { kind: "structure", x: 0, y: 0, length: 2, width: 2 };
        // Free along the face where it is wanted...
        close(hullSpot([hull], box, 1.3, 5, { reach: 10, within: 0.2 }), 1.3, 3.5, 0);
        // ...flush with a corner within reach of one...
        close(hullSpot([hull], box, 2.9, 5, { reach: 10, within: 0.2 }), 3, 3.5, 0);
        // ...on the grid along it, where there is one...
        close(hullSpot([hull], box, 1.3, 5, { reach: 10, within: 0.2, step: 0.5 }), 1.5, 3.5, 0);
        // ...and never past half off the end.
        close(hullSpot([hull], box, 5, 6, { reach: 10, within: 0.2 }), 4, 3.5, 0);
    });

    it("never overlaps what is there, taking the next face instead", () => {
        const neighbour: ModuleSpec = { kind: "structure", x: 0, y: 4.5, length: 8, width: 4 };
        const box: ModuleSpec = { kind: "structure", x: 0, y: 0, length: 2, width: 2 };
        const spot = hullSpot([hull, neighbour], box, 0, 2.6, { reach: 10, within: 0.2 });
        expect(spot).not.toBeNull();
        const placed = { ...box, ...spot! };
        expect(modulesOverlap(placed, hull)).toBe(false);
        expect(modulesOverlap(placed, neighbour)).toBe(false);
    });

    it("lets go beyond its reach", () => {
        const box: ModuleSpec = { kind: "structure", x: 0, y: 0, length: 2, width: 2 };
        expect(hullSpot([hull], box, 0, 40, { reach: 5, within: 0.2 })).toBeNull();
        expect(hullSpot([], box, 0, 0, { reach: 5, within: 0.2 })).toBeNull();
    });
});

describe("keeping the way a module faces", () => {
    it("keeps a forward gun pointing forward along the top of the hull", () => {
        const gun: ModuleSpec = { kind: "hullGun", x: 0, y: 0, angle: 0, length: 2, width: 1 };
        // Its side, not its back, against the top face: it stays as it was.
        const spot = hullSpot([hull], gun, 0.3, 3.2, { reach: 10, within: 0.2, keepFacing: true });
        expect(spot).not.toBeNull();
        expect(spot!.angle).toBeCloseTo(0, 9);
        expect(spot!.y).toBeCloseTo(3, 6);
        expect(modulesOverlap({ ...gun, ...spot! }, hull)).toBe(false);
    });

    it("still turns to fit where no side of it lies flat on the face", () => {
        const box: ModuleSpec = { kind: "structure", x: 0, y: 0, angle: PI / 4, length: 2, width: 1 };
        const spot = hullSpot([hull], box, 0.2, 4, { reach: 10, within: 0.2, keepFacing: true });
        expect(spot).not.toBeNull();
        expect(math.normalizeAngle(spot!.angle - PI / 4)).not.toBeCloseTo(0, 3);
        expect(modulesOverlap({ ...box, ...spot! }, hull)).toBe(false);
    });
});

describe("snapping into a corner", () => {
    it("comes to rest against both the face and a neighbour standing on it", () => {
        // A block on the hull's top face, from x 1 to 3 and y 2.5 to 4.5.
        const neighbour: ModuleSpec = { kind: "structure", x: 2, y: 3.5, length: 2, width: 2 };
        const box: ModuleSpec = { kind: "structure", x: 0, y: 0, angle: 0, length: 1, width: 1 };
        // Dropped a little short of the neighbour's side, it slides up against it.
        close(hullSpot([hull, neighbour], box, 0.33, 3.1, { reach: 10, within: 0.2, step: 0.25 }), 0.5, 3, 0);
        // As it would against the neighbour's side, sitting down onto the hull.
        close(hullSpot([hull, neighbour], box, 0.4, 3.1, { reach: 10, within: 0.2, step: 0.25, keepFacing: true }), 0.5, 3, 0);
    });
});

describe("snapping into a pocket", () => {
    // On the hull's top face, a tall wall from x -3 to -1 and a short one from 1 to 3, a gap of 2 between.
    const tall: ModuleSpec = { kind: "structure", x: -2, y: 5, length: 2, width: 5 };
    const short: ModuleSpec = { kind: "structure", x: 2, y: 3.25, length: 2, width: 1.5 };

    it("lands in it, on its floor between its walls, rather than on a wall's side past the pocket", () => {
        const gun: ModuleSpec = { kind: "hullGun", x: 0, y: 0, angle: 0, length: 1.6, width: 2, barrels: 1 };
        // Nearer the tall wall's side than the floor, whose side runs on past the short wall.
        const spot = hullSpot([hull, tall, short], gun, -0.4, 3.4, { reach: 3, within: 0.2, step: 0.25 });
        // Back on the floor, barrel up, filling the gap.
        close(spot, 0, 3.3, PI / 2);
    });

    it("lands flush against a wall where it is narrower than the gap", () => {
        const box: ModuleSpec = { kind: "structure", x: 0, y: 0, angle: 0, length: 1, width: 1 };
        close(hullSpot([hull, tall, short], box, -0.4, 3.1, { reach: 3, within: 0.2, step: 0.25 }), -0.5, 3, 0);
    });
});

describe("what the hull offers", () => {
    it("is never an engine's bell, which holds nothing on", () => {
        // Mounted on the hull's top face, bell up: its block from 2.5 to 4, the bell beyond.
        const engine: ModuleSpec = { kind: "engine", x: 0, y: 3.25, angle: PI / 2, length: 1.5, width: 3 };
        const box: ModuleSpec = { kind: "structure", x: 0, y: 0, length: 1, width: 1 };
        const spot = hullSpot([hull, engine], box, 2.1, 6.5, { reach: 10, within: 0.1 });
        expect(spot).not.toBeNull();
        // Beside the block, against the bell nowhere.
        expect(spot!.y).toBeLessThan(4.6);
    });
});

describe("a face partly blocked", () => {
    it("slides along it to where the module fits, rather than giving up on it", () => {
        // The stock Corvette, whose stern is all main engine: wanted behind it, a new engine
        // fits only centred on the free stern face of a side block, not off its end.
        const corvette = [
            { kind: "tank", x: 4.25, y: 0, length: 4.5, width: 6, reinforcement: 1 },
            { kind: "engine", x: -4.5, y: 0, length: 5, width: 6, angle: PI, nozzle: 0.8333, thick: true },
            { kind: "structure", x: 4, y: 4.5, length: 4, width: 3, reinforcement: 1 },
            { kind: "structure", x: -4, y: 4.5, length: 4, width: 3, reinforcement: 1 },
            { kind: "engine", x: 4, y: 6.5, length: 1, width: 3, angle: PI / 2, nozzle: 0.3333 },
            { kind: "engine", x: -4, y: 6.5, length: 1, width: 3, angle: PI / 2, nozzle: 0.3333 },
            { kind: "engine", x: 6.5, y: 4.5, length: 1, width: 3, angle: 0, reinforcement: 1.5, nozzle: 0.3333 },
            { kind: "structure", x: 4, y: -4.5, length: 4, width: 3, reinforcement: 1 },
            { kind: "structure", x: -4, y: -4.5, length: 4, width: 3, reinforcement: 1 },
            { kind: "engine", x: 4, y: -6.5, length: 1, width: 3, angle: -PI / 2, nozzle: 0.3333 },
            { kind: "engine", x: -4, y: -6.5, length: 1, width: 3, angle: -PI / 2, nozzle: 0.3333 },
            { kind: "engine", x: 6.5, y: -4.5, length: 1, width: 3, angle: 0, reinforcement: 1.5, nozzle: 0.3333 },
            {
                kind: "core",
                x: 0,
                y: 0,
                length: 4,
                width: 6,
                notes: "Amidships, with a section of hull either side of it: the compartment the ship is flown from is the one thing worth putting the rest of the ship in front of.",
            },
            {
                kind: "hullGun",
                x: 8,
                y: 0,
                length: 3,
                width: 4,
                angle: 0,
                reinforcement: 1.5,
                barrels: 2,
                barrelCalibres: 50,
                traverse: 0.2617993877991494,
                fuse: 0.04,
                burstSpeed: 200,
                targeting: { facingWeight: 100, sightWeight: 50, fireRange: 1.3 },
            },
        ] as ModuleSpec[];
        const engine: ModuleSpec = { kind: "engine", x: -0.5, y: 0, angle: PI, length: 1, width: 3 };
        const spot = hullSpot(corvette, engine, -12, 0, { reach: 47.5, within: 0.64, step: 1 });
        expect(spot).not.toBeNull();
        const placed = { ...engine, ...spot! };
        for (const other of corvette) expect(modulesOverlap(placed, other)).toBe(false);
    });
});

describe("which a drag snaps to", () => {
    const box: ModuleSpec = { kind: "structure", x: 0, y: 0, length: 4, width: 2 };
    it("is the hull, until zoomed in so close the module fills two fifths of the view", () => {
        // Two metres across its narrower side, in an 800 pixel view.
        expect(snapsToHull(box, 20, 800)).toBe(true);
        expect(snapsToHull(box, 159, 800)).toBe(true);
        expect(snapsToHull(box, 160, 800)).toBe(false);
    });
});

describe("a face narrower than the module", () => {
    // A sideways engine on a side block, the main engine astern of that: the block stands out past the sideways engine's short side.
    const ship: ModuleSpec[] = [
        { kind: "structure", x: 0.45, y: -0.45, length: 0.45, width: 0.5 },
        { kind: "structure", x: 0.15, y: -0.1, length: 0.6, width: 0.2 },
        { kind: "engine", x: 0, y: 0.08, length: 0.16, width: 0.21, angle: PI / 2, nozzle: 0.5 },
        { kind: "engine", x: -0.15, y: -0.45, length: 0.75, width: 0.45, angle: PI, nozzle: 0.5 },
    ];
    const gun: ModuleSpec = { kind: "hullGun", x: 1, y: 2, length: 1.6, width: 0.8 };
    const snapping = { reach: 0.5, within: 0.04, step: 0.05, keepFacing: true, centreLine: true };

    it.each([
        [PI, -0.7, 0.4],
        [PI / 2, -0.5, 0.8],
    ])("takes it with one side flush with the end of the face, clear of what is beyond it, facing %f", (angle, x, y) => {
        const spot = hullSpot(ship, { ...gun, angle }, x, y, snapping);
        expect(spot).not.toBeNull();
        const placed = { ...gun, ...spot! };
        expect(ship.some((other) => modulesOverlap(placed, other))).toBe(false);
        expect(contactWidth(placed, ship[2]!)).toBeGreaterThan(0.05);
        expect(spot!.angle).toBeCloseTo(angle, 6);
    });
});
