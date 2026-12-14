import { describe, expect, it } from "vitest";
import { closeUps } from "../render/canvas2d.js";
import { parseView } from "../host/viewSettings.js";
import { Snapshot, type ShipView } from "../sim/index.js";

// Every ship far off screen, so each one asked for gets a close-up.
const CAMERA = { x: 0, y: 0, scale: 0.01 };

function picture(ships: { body: number; fighting: number; radius?: number; x?: number }[]): Snapshot {
    const snapshot = new Snapshot();
    snapshot.ships = ships.map(
        ({ body, fighting, radius = 10, x = 1e6 + body * 1e4 }) =>
            ({
                body,
                fighting,
                x,
                y: 0,
                vx: 0,
                vy: 0,
                currentStructure: { radius },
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

describe("a close-up's size", () => {
    // A ship big enough that its close-up is held to the largest size.
    const big = picture([{ body: 1, fighting: -1, radius: 500 }]);
    const side = (width: number, height: number, ratio = 1, scale = 1): number =>
        closeUps(big, CAMERA, width, height, 1, ratio, null, [], scale)[0]!.size;

    it("is in CSS pixels, the same on any screen", () => {
        expect(side(3000, 2400, 3)).toBe(3 * side(1000, 800));
    });

    it("is kept to a share of a small view's shorter side", () => {
        expect(side(1000, 800)).toBe(side(1000, 1200));
        expect(side(1000, 300)).toBeCloseTo(0.35 * 300);
    });

    it("is scaled as chosen, from where the share leaves it", () => {
        expect(side(1000, 800, 1, 0.5)).toBeCloseTo(0.5 * side(1000, 800));
        expect(side(1000, 300, 1, 0.5)).toBeCloseTo(0.5 * 0.35 * 300);
        expect(side(1000, 300, 1, 1.5)).toBeCloseTo(1.5 * 0.35 * 300);
    });

    it("is kept with the page's settings, at full size unless one of the sizes offered", () => {
        const defaults = { arcs: "threat", teamShots: false, strips: true, speed: 1 } as const;
        expect(parseView(null, defaults).closeUps ?? 1).toBe(1);
        expect(parseView(JSON.stringify({ closeUps: 0.75 }), defaults).closeUps).toBe(0.75);
        expect(parseView(JSON.stringify({ closeUps: 7 }), defaults).closeUps).toBe(1);
    });
});

describe("a ship on screen", () => {
    const framed = (radius: number, pixelsAMetre: number, scale = 1): boolean =>
        closeUps(picture([{ body: 1, fighting: -1, radius, x: 0 }]), { x: 0, y: 0, scale: pixelsAMetre }, 1000, 800, 1, 1, null, [], scale)
            .length > 0;

    it("is shown close up where that shows it at least half as big again", () => {
        // 10 px across on screen, and the smallest window, 64 px, draws it 45 px.
        expect(framed(50, 0.1)).toBe(true);
    });

    it("is not where the close-up would barely enlarge it", () => {
        // 15.8 px across, and the smallest window at half size, 32 px, draws it 22.4 px: under half as big again.
        expect(framed(1, 7.9, 0.5)).toBe(false);
        expect(framed(1, 7.9)).toBe(true);
    });

    it("is not, however small, where it is big enough to make out", () => {
        expect(framed(1, 8)).toBe(false);
    });
});
