import { describe, expect, it } from "vitest";
import { closeUps } from "../render/canvas2d.js";
import { Snapshot, type ShipView } from "../sim/index.js";

// Every ship far off screen, so each one asked for gets a close-up.
const CAMERA = { x: 0, y: 0, scale: 0.01 };

function picture(ships: { body: number; fighting: number }[]): Snapshot {
    const snapshot = new Snapshot();
    snapshot.ships = ships.map(
        ({ body, fighting }) =>
            ({
                body,
                fighting,
                x: 1e6 + body * 1e4,
                y: 0,
                vx: 0,
                vy: 0,
                currentStructure: { radius: 10 },
            }) as unknown as ShipView,
    );
    snapshot.shipCount = ships.length;
    return snapshot;
}

const shown = (snapshot: Snapshot, selected: number, also: number[] = []): number[] =>
    closeUps(snapshot, CAMERA, 1000, 600, selected, 1, null, also).map((inset) => inset.body);

describe("close-ups", () => {
    const snapshot = picture([
        { body: 1, fighting: 9 },
        { body: 2, fighting: 9 },
        { body: 3, fighting: 8 },
        { body: 8, fighting: -1 },
        { body: 9, fighting: -1 },
    ]);

    it("show one picked ship and what it is fighting", () => {
        expect(shown(snapshot, 1)).toEqual([1, 9]);
    });

    it("show only the target several picked ships share", () => {
        expect(shown(snapshot, -1, [1, 2])).toEqual([9]);
    });

    it("show nothing for several picked ships with different targets", () => {
        expect(shown(snapshot, -1, [1, 2, 3])).toEqual([]);
    });
});
