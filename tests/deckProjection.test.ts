import { PerspectiveCamera } from "three";
import { describe, expect, it } from "vitest";
import { closeUps } from "../render/canvas2d.js";
import { deckProjection, look } from "../render/three/threeView.js";
import { Snapshot } from "../sim/index.js";

const W = 900;
const H = 600;
/** Where a point that far from the camera's is on the view, from its middle, seen at `tilt` degrees. */
const place = (tilt: number, scale: number, x: number, y: number): { px: number; py: number } =>
    deckProjection(look(new PerspectiveCamera(), { tilt, turn: 0, fov: 50 }, W / 2 / scale, H / 2 / scale), W, H).toCanvas(x, y);
const off = ({ px, py }: { px: number; py: number }): boolean => Math.abs(px) > W / 2 || Math.abs(py) > H / 2;

describe("where a tilted view has a point", () => {
    it("is as the flat view has it at no tilt", () => {
        const { px, py } = place(0, 2, 50, 30);
        expect(px).toBeCloseTo(100);
        expect(py).toBeCloseTo(-60);
    });

    it.each([45, 75])("is off the view the way it is, though behind the eye, tilted %d degrees", (tilt) => {
        for (const south of [600, 1500, 20000]) {
            const at = place(tilt, 1.5, 0, -south);
            expect(off(at)).toBe(true);
            expect(at.py).toBeGreaterThan(H / 2);
            // To the right and behind is off to the right or below, not up and to the left.
            const aside = place(tilt, 1.5, 2 * south, -south);
            expect(off(aside)).toBe(true);
            expect(aside.px).toBeGreaterThan(0);
            expect(aside.py).toBeGreaterThan(0);
        }
    });

    it("gives a probe behind the eye its close-up, at the bottom", () => {
        const snapshot = new Snapshot();
        snapshot.probe = { x: 0, y: -1500, vx: 0, vy: 0, radius: 120, coming: true, building: 0, seconds: 8, body: -1 };
        const { px, py } = place(75, 1.5, 0, -1500);
        const [inset] = closeUps(snapshot, { x: 0, y: 0, scale: 1.5 }, W, H, -1, 1, null, [], 1, () => ({ x: W / 2 + px, y: H / 2 + py }));
        expect(inset!.y).toBeGreaterThan(H / 2);
        expect(Math.sin(inset!.toward!)).toBeGreaterThan(0.9);
    });
});
