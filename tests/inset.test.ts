import { describe, expect, it } from "vitest";
import {
    describeRange,
    PROBE_COMING,
    insetAt,
    insetFor,
    insetsFor,
    labelAlong,
    labelBeside,
    separate,
    type InsetShip,
} from "../render/inset.js";

const W = 1000;
const H = 600;
/** A metre a pixel, so a window is 2.86 times its ship's radius across within its bounds. */
const SETTINGS = { zoom: 1, least: 60, most: 200, margin: 10, smallest: 24, gain: 1.5 };
/** A view centred on the origin at 1 px a metre. */
const CAMERA = { x: 0, y: 0, scale: 1 };

function ship(x: number, y: number, radius: number, body = 1): InsetShip {
    return { body, x, y, vx: 0, vy: 0, radius };
}

describe("a close-up window", () => {
    it("is not wanted for a ship on screen and large enough to read", () => {
        expect(insetFor(ship(0, 0, 20), CAMERA, W, H, SETTINGS)).toBeNull();
    });

    it("covers a ship on screen that is too small, centred on it", () => {
        const inset = insetFor(ship(100, 50, 5), CAMERA, W, H, SETTINGS)!;
        // 100 m right and 50 m up of the centre, y down on screen.
        expect(inset.x + inset.size / 2).toBeCloseTo(600);
        expect(inset.y + inset.size / 2).toBeCloseTo(250);
        expect(inset.toward).toBeNull();
    });

    it("stays on screen when the small ship is near an edge", () => {
        const inset = insetFor(ship(495, 0, 5), CAMERA, W, H, SETTINGS)!;
        expect(inset.x + inset.size).toBeCloseTo(W - SETTINGS.margin);
    });

    it("goes against the edge a ship is beyond, at its height, and points at it", () => {
        const inset = insetFor(ship(2000, 100, 50), CAMERA, W, H, SETTINGS)!;
        expect(inset.x + inset.size).toBeCloseTo(W - SETTINGS.margin);
        expect(inset.y + inset.size / 2).toBeCloseTo(200);
        expect(inset.toward).toBeCloseTo(0, 1);
    });

    it("goes into the corner for a ship off two edges", () => {
        const inset = insetFor(ship(-5000, -5000, 50), CAMERA, W, H, SETTINGS)!;
        expect(inset.x).toBeCloseTo(SETTINGS.margin);
        expect(inset.y + inset.size).toBeCloseTo(H - SETTINGS.margin);
    });

    it("is sized by its ship, at one zoom for all, so two ships shown are to scale", () => {
        const gunship = insetFor(ship(2000, 0, 50), CAMERA, W, H, SETTINGS)!;
        const corvette = insetFor(ship(2000, 0, 25), CAMERA, W, H, SETTINGS)!;
        expect(gunship.camera).toMatchObject({ x: 2000, y: 0, scale: SETTINGS.zoom });
        expect(corvette.camera.scale).toBe(SETTINGS.zoom);
        expect(corvette.size).toBeCloseTo(gunship.size / 2);
        // The hull fills most of the window but not all of it.
        expect(2 * 50 * gunship.camera.scale).toBeLessThan(gunship.size);
        expect(2 * 50 * gunship.camera.scale).toBeGreaterThan(gunship.size / 2);
    });

    it("is held to its bounds, zoomed to fit a ship too small or too big for them", () => {
        const speck = insetFor(ship(2000, 0, 2), CAMERA, W, H, SETTINGS)!;
        const capital = insetFor(ship(2000, 0, 500), CAMERA, W, H, SETTINGS)!;
        expect(speck.size).toBe(SETTINGS.least);
        expect(speck.camera.scale).toBeGreaterThan(SETTINGS.zoom);
        expect(capital.size).toBe(SETTINGS.most);
        expect(capital.camera.scale).toBeLessThan(SETTINGS.zoom);
    });
});

describe("a close-up window for a ship with a line to it", () => {
    const at = (x: number, y: number): { x: number; y: number } => ({ x: W / 2 + x, y: H / 2 - y });
    const lined = (x: number, y: number, ...rest: [number, number][]): InsetShip => ({
        ...ship(x, y, 50),
        line: [at(x, y), ...rest.map(([a, b]) => at(a, b))],
    });
    const centre = (inset: { x: number; y: number; size: number }): { x: number; y: number } => ({
        x: inset.x + inset.size / 2 - W / 2,
        y: H / 2 - inset.y - inset.size / 2,
    });

    it("goes against the edge where the line leaves the view, not level with the ship", () => {
        const inset = insetFor(lined(4000, 2000, [0, 0]), CAMERA, W, H, SETTINGS)!;
        expect(inset.x + inset.size).toBeCloseTo(W - SETTINGS.margin);
        expect(centre(inset).y).toBeCloseTo(centre(inset).x / 2);
        expect(inset.toward).toBeCloseTo(Math.atan2(-2000, 4000));
    });

    it("goes on the stretch of a bent line nearest its ship", () => {
        const inset = insetFor(lined(4000, 100, [0, 100], [-300, -200]), CAMERA, W, H, SETTINGS)!;
        expect(inset.x + inset.size).toBeCloseTo(W - SETTINGS.margin);
        expect(centre(inset).y).toBeCloseTo(100);
    });

    it("goes at its own end of a line across the view between two ships off it", () => {
        const right = insetFor(lined(2000, 400, [-2000, -400]), CAMERA, W, H, SETTINGS)!;
        const left = insetFor(lined(-2000, -400, [2000, 400]), CAMERA, W, H, SETTINGS)!;
        expect(right.x + right.size).toBeCloseTo(W - SETTINGS.margin);
        expect(left.x).toBeCloseTo(SETTINGS.margin);
        expect(centre(right).y).toBeCloseTo(centre(right).x / 5);
        expect(centre(left).y).toBeCloseTo(centre(left).x / 5);
    });

    it("goes as near its ship as it can when none of the line is in view", () => {
        const far = lined(2000, 100, [2000, 4000]);
        expect(insetFor(far, CAMERA, W, H, SETTINGS)).toEqual(insetFor(ship(2000, 100, 50), CAMERA, W, H, SETTINGS));
    });

    it("does not cover the ship at the other end, and stays on the far ship's side of it", () => {
        const [inset, ...rest] = insetsFor([ship(440, 0, 15, 2), lined(3000, 200, [440, 0])], CAMERA, W, H, SETTINGS);
        expect(rest).toEqual([]);
        // Slid up the edge it is against, as the far ship is above.
        expect(inset!.x + inset!.size).toBeCloseTo(W - SETTINGS.margin);
        expect(inset!.y + inset!.size).toBeLessThanOrEqual(H / 2 - 15);
    });
});

describe("two close-up windows", () => {
    it("are kept apart when their ships are close", () => {
        const [a, b] = insetsFor([ship(2000, 0, 50, 1), ship(2000, 20, 50, 2)], CAMERA, W, H, SETTINGS);
        expect(a!.body).toBe(1);
        expect(b!.body).toBe(2);
        const apart =
            a!.y + a!.size + SETTINGS.margin <= b!.y ||
            b!.y + b!.size + SETTINGS.margin <= a!.y ||
            a!.x + a!.size + SETTINGS.margin <= b!.x ||
            b!.x + b!.size + SETTINGS.margin <= a!.x;
        expect(apart).toBe(true);
        // Both still on screen.
        for (const inset of [a!, b!]) {
            expect(inset.x).toBeGreaterThanOrEqual(0);
            expect(inset.y).toBeGreaterThanOrEqual(0);
            expect(inset.x + inset.size).toBeLessThanOrEqual(W);
            expect(inset.y + inset.size).toBeLessThanOrEqual(H);
        }
    });

    it("are left alone when they do not overlap", () => {
        const fixed = { x: 10, y: 10, size: 100 };
        const moving = { x: 500, y: 10, size: 100 };
        separate(fixed, moving, W, H, 10);
        expect(moving).toEqual({ x: 500, y: 10, size: 100 });
    });

    it("are only made for the ships that need one", () => {
        const insets = insetsFor([ship(0, 0, 20, 1), ship(3000, 0, 20, 2)], CAMERA, W, H, SETTINGS);
        expect(insets.map((inset) => inset.body)).toEqual([2]);
    });
});

describe("reading a close-up", () => {
    it("finds the window under a point, the last placed on top", () => {
        const insets = insetsFor([ship(2000, 0, 50, 1), ship(-2000, 0, 50, 2)], CAMERA, W, H, SETTINGS);
        const right = insets.find((inset) => inset.body === 1)!;
        expect(insetAt(insets, right.x + 5, right.y + 5)).toBe(1);
        expect(insetAt(insets, W / 2, H / 2)).toBe(-1);
    });

    it("gives a range in metres, then kilometres", () => {
        expect(describeRange(640.4)).toBe("640 m");
        expect(describeRange(1234)).toBe("1.23 km");
        expect(describeRange(45678)).toBe("45.7 km");
    });
});

describe("the close-up of where the FTL probe will come", () => {
    it("is told apart from no close-up at all, though it has no body", () => {
        const inset = insetFor(ship(5000, 0, 10, -1), CAMERA, W, H, SETTINGS)!;
        expect(insetAt([inset], inset.x + 5, inset.y + 5)).toBe(PROBE_COMING);
        expect(insetAt([inset], inset.x - 5, inset.y + 5)).toBe(-1);
    });
});

describe("placing a range label", () => {
    it("keeps to the part of the view nothing covers", () => {
        const box = { x: 900, y: 440, size: 60 };
        const at = labelBeside(box, Math.PI / 2, 200, 14, 4, W, H, [], { left: 0, top: 0, right: W, bottom: 505 });
        expect(at.y + 7).toBeLessThanOrEqual(505);
        expect(at.x + 100 <= box.x || at.y + 7 <= box.y).toBe(true);
    });

    it("goes on the line just past the ship, not out at the middle", () => {
        const at = labelAlong(100, 100, 1, 0, 20, 1000, 40, 14, 6);
        // 20 px out, 6 more, and half the label's width.
        expect(at).toEqual({ x: 146, y: 100 });
    });

    it("stops at the middle of a short line", () => {
        expect(labelAlong(100, 100, 0, 1, 20, 40, 40, 14, 6)).toEqual({ x: 100, y: 120 });
    });

    it("goes just outside a window, on the side facing what it points at", () => {
        const box = { x: 400, y: 200, size: 100 };
        const right = labelBeside(box, 0, 40, 14, 4, W, H);
        expect(right.x - 20).toBeCloseTo(504);
        expect(right.y).toBeCloseTo(250);
        const up = labelBeside(box, -Math.PI / 2, 40, 14, 4, W, H);
        expect(up.y + 7).toBeCloseTo(196);
        expect(up.x).toBeCloseTo(450);
    });

    it("goes round to the next side rather than over another window", () => {
        const box = { x: 400, y: 200, size: 100 };
        // The target's window right under this one, as when both are specks.
        const target = { x: 420, y: 310, size: 60 };
        const at = labelBeside(box, Math.PI / 2 - 0.3, 40, 14, 4, W, H, [target]);
        const clear = (r: { x: number; y: number; size: number }): boolean =>
            at.x + 20 <= r.x || at.x - 20 >= r.x + r.size || at.y + 7 <= r.y || at.y - 7 >= r.y + r.size;
        expect(clear(target)).toBe(true);
        expect(clear(box)).toBe(true);
    });

    it("stays in the view, under the window, when the facing side is off it", () => {
        // A window against the right edge, pointing further right.
        const box = { x: W - 110, y: 200, size: 100 };
        const at = labelBeside(box, 0, 40, 14, 4, W, H);
        expect(at.x + 20).toBeLessThanOrEqual(W);
        expect(at.y - 7).toBeGreaterThanOrEqual(box.y + box.size);
    });
});
