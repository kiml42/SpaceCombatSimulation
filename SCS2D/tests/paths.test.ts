import { describe, expect, it } from "vitest";
import { coastPath, nextPaths } from "../render/planning.js";
import { Snapshot, type ShipView } from "../sim/index.js";

const STEPS = 160;

function shipAt(body: number, x: number, y: number, vx: number, vy: number, fighting = -1): ShipView {
    return { body, x, y, vx, vy, fighting } as unknown as ShipView;
}

function picture(ships: ShipView[], wells: Snapshot["wells"] = []): Snapshot {
    const snapshot = new Snapshot();
    snapshot.ships.push(...ships);
    snapshot.shipCount = ships.length;
    snapshot.wells = wells;
    return snapshot;
}

const end = (path: Float64Array): [number, number] => [path[2 * STEPS]!, path[2 * STEPS + 1]!];

describe("picked ships' paths", () => {
    it("cycles off, target, well, world", () => {
        expect(nextPaths("off")).toBe("target");
        expect(nextPaths("world")).toBe("off");
    });

    it("coasts in a straight line against the world, thrust left out", () => {
        const ship = shipAt(1, 0, 0, 10, 0);
        const path = new Float64Array(2 * (STEPS + 1));
        expect(coastPath(picture([ship]), ship, "world", path)).toBe(true);
        const [x, y] = end(path);
        expect(x).toBeCloseTo(400, 6);
        expect(y).toBeCloseTo(0, 6);
    });

    it("stays put against a target moving with it", () => {
        const ship = shipAt(1, 0, 0, 10, 5, 2);
        const target = shipAt(2, 100, 0, 10, 5);
        const path = new Float64Array(2 * (STEPS + 1));
        coastPath(picture([ship, target]), ship, "target", path);
        const [x, y] = end(path);
        expect(x).toBeCloseTo(0, 6);
        expect(y).toBeCloseTo(0, 6);
    });

    it("falls back from a target to the nearest well, and from a well to the world", () => {
        const ship = shipAt(1, 0, 0, 10, 0);
        const path = new Float64Array(2 * (STEPS + 1));
        coastPath(picture([ship]), ship, "target", path);
        expect(end(path)[0]).toBeCloseTo(400, 6);
        // A well moving as the ship does: against it, the ship only falls in.
        const well = { x: 0, y: -1e5, vx: 10, vy: 0, gm: 1e6 };
        coastPath(picture([ship], [well]), ship, "target", path);
        expect(end(path)[0]).toBeCloseTo(0, 3);
        expect(end(path)[1]).toBeLessThan(0);
    });

    it("keeps to its orbit against the well it circles", () => {
        const gm = 4e8;
        const r = 2000;
        const ship = shipAt(1, r, 0, 0, Math.sqrt(gm / r));
        const path = new Float64Array(2 * (STEPS + 1));
        coastPath(picture([ship], [{ x: 0, y: 0, gm }]), ship, "well", path);
        const [x, y] = end(path);
        // Within a fiftieth, well over an orbit on.
        expect(Math.abs(Math.hypot(x, y) - r)).toBeLessThan(r / 50);
    });
});
