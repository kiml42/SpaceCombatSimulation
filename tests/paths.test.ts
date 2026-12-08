import { describe, expect, it } from "vitest";
import { coastPath, frameOf, nextPaths, sharedFrame, type Paths } from "../render/planning.js";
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

/** `ship`'s path in its own frame as `paths` asks, and how many steps of it. */
function coast(snapshot: Snapshot, ship: ShipView, paths: Paths, path: Float64Array): number {
    return coastPath(snapshot, ship, frameOf(snapshot, ship, paths), path);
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
        expect(coast(picture([ship]), ship, "world", path)).toBe(STEPS);
        const [x, y] = end(path);
        expect(x).toBeCloseTo(400, 6);
        expect(y).toBeCloseTo(0, 6);
    });

    it("stays put against a target moving with it", () => {
        const ship = shipAt(1, 0, 0, 10, 5, 2);
        const target = shipAt(2, 100, 0, 10, 5);
        const path = new Float64Array(2 * (STEPS + 1));
        coast(picture([ship, target]), ship, "target", path);
        const [x, y] = end(path);
        expect(x).toBeCloseTo(0, 6);
        expect(y).toBeCloseTo(0, 6);
    });

    it("falls back from a target to the nearest well, and from a well to the world", () => {
        const ship = shipAt(1, 0, 0, 10, 0);
        const path = new Float64Array(2 * (STEPS + 1));
        coast(picture([ship]), ship, "target", path);
        expect(end(path)[0]).toBeCloseTo(400, 6);
        // A well moving as the ship does: against it, the ship only falls in.
        const well = { x: 0, y: -1e5, vx: 10, vy: 0, gm: 1e6 };
        coast(picture([ship], [well]), ship, "target", path);
        expect(end(path)[0]).toBeCloseTo(0, 3);
        expect(end(path)[1]).toBeLessThan(0);
    });

    it("keeps to its orbit against the well it circles", () => {
        const gm = 4e8;
        const r = 2000;
        const ship = shipAt(1, r, 0, 0, Math.sqrt(gm / r));
        const path = new Float64Array(2 * (STEPS + 1));
        coast(picture([ship], [{ x: 0, y: 0, gm }]), ship, "well", path);
        const [x, y] = end(path);
        // Within a fiftieth, well over an orbit on.
        expect(Math.abs(Math.hypot(x, y) - r)).toBeLessThan(r / 50);
    });

    it("draws ships with different frames all against the world", () => {
        const a = shipAt(1, 0, 0, 10, 0, 3);
        const b = shipAt(2, 50, 0, 10, 0, 4);
        const c = shipAt(5, 60, 0, 10, 0, 3);
        const snapshot = picture([a, b, c, shipAt(3, 500, 0, 0, 0), shipAt(4, -500, 0, 0, 0)]);
        expect(sharedFrame(snapshot, [a, c], "target").ship?.body).toBe(3);
        expect(sharedFrame(snapshot, [a, b], "target")).toEqual({ ship: null, well: null });
    });

    it("bends round every well against the world", () => {
        const ship = shipAt(1, 0, 0, 0, 0);
        const path = new Float64Array(2 * (STEPS + 1));
        coast(
            picture(
                [ship],
                [
                    { x: 1000, y: 0, gm: 1e4 },
                    { x: 0, y: 1000, gm: 2e4 },
                ],
            ),
            ship,
            "world",
            path,
        );
        const [x, y] = end(path);
        // Falling towards both, twice as fast towards the heavier.
        expect(x).toBeGreaterThan(0);
        expect(y / x).toBeCloseTo(2, 1);
    });

    it("ends where it comes down on a rock, and is not drawn at all on one", () => {
        const rock = {
            ...shipAt(9, 300, 0, 0, 0),
            rock: { rock: 1, ore: 0, ice: 0 },
            currentStructure: { radius: 100 },
        } as unknown as ShipView;
        const ship = shipAt(1, 0, 0, 10, 0);
        const path = new Float64Array(2 * (STEPS + 1));
        const steps = coast(picture([ship, rock]), ship, "world", path);
        expect(steps).toBeLessThan(STEPS);
        expect(path[2 * steps]!).toBeGreaterThanOrEqual(200);
        expect(path[2 * steps]!).toBeLessThan(205);
        const landed = shipAt(1, 210, 0, 0, 0);
        expect(coast(picture([landed, rock]), landed, "world", path)).toBe(0);
        const carried = { ...shipAt(1, 0, 0, 10, 0), riding: true } as ShipView;
        expect(coast(picture([carried]), carried, "world", path)).toBe(0);
    });
});
