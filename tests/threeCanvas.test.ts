import { describe, expect, it } from "vitest";
import { Group, type MeshBasicMaterial } from "three";
import { BatchMeshes, strokeLine, ThreeCanvas, triangulate } from "../render/three/threeCanvas.js";

const area = (points: number[]): number => {
    let sum = 0;
    for (let k = 0; k + 5 < points.length; k += 6) {
        const [ax, ay, bx, by, cx, cy] = points.slice(k, k + 6) as [number, number, number, number, number, number];
        sum += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
    }
    return sum;
};

describe("ThreeCanvas geometry", () => {
    it("triangulates a concave polygon to its area", () => {
        const out: number[] = [];
        // An arrowhead, as a ship's icon is.
        triangulate([10, 0, -10, 8, -5, 0, -10, -8], (x, y) => out.push(x, y));
        // The triangle 20 long and 16 across, less the notch 5 deep in its back.
        expect(area(out)).toBeCloseTo(160 - 40, 6);
    });

    it("strokes a closed square with no corner left without a direction", () => {
        const out: number[] = [];
        strokeLine([0, 0, 10, 0, 10, 10, 0, 10, 0, 0], true, 1, "butt", (x, y) => out.push(x, y));
        expect(out.every(Number.isFinite)).toBe(true);
        // Four sides 2 wide and 10 long, and four mitred corners a unit square each outside them.
        expect(area(out)).toBeCloseTo(4 * 20 + 4 * 1, 6);
    });

    it("lays fills in the order they are drawn, tinted", () => {
        const ctx = new ThreeCanvas();
        ctx.begin();
        ctx.fillStyle = "#ff0000";
        ctx.fillRect(0, 0, 10, 10);
        ctx.save();
        ctx.tinted(0x808080);
        ctx.globalCompositeOperation = "lighter";
        ctx.fillRect(0, 0, 10, 10);
        ctx.restore();
        ctx.end();
        expect(ctx.batches.length).toBe(2);
        expect(ctx.batches[0]!.additive).toBe(false);
        expect(ctx.batches[1]!.additive).toBe(true);
        expect(ctx.batches[1]!.col[0]).toBeCloseTo(128 / 255, 6);
    });

    it("draws a batch in the order it was laid, whichever way its shapes wind", () => {
        const ctx = new ThreeCanvas();
        ctx.begin();
        // A close-up's background, and a hull over it, which its flipped y winds the other way.
        ctx.fillRect(0, 0, 10, 10);
        ctx.scale(1, -1);
        ctx.fillRect(2, -8, 4, 4);
        ctx.end();
        const mesh = new BatchMeshes().add(ctx.batches[0]!, new Group(), 0, () => {})!;
        expect((mesh.material as MeshBasicMaterial).forceSinglePass).toBe(true);
    });

    it("keeps flames and vapour as volumes, where the transform puts them, drawn over the hulls before and under what is after", () => {
        const ctx = new ThreeCanvas();
        ctx.begin();
        ctx.translate(100, 50);
        ctx.scale(2, -2);
        ctx.fillRect(0, 0, 1, 1);
        ctx.globalAlpha = 0.5;
        ctx.flame(0, 0, -10, 0, 3, 1.5, [1, 0.8, 0.5], [1, 1, 1], [2, 0.25, 2], 1);
        ctx.puff(5, 5, 0, 1, 4, 1, 2, 0xff8000, 0.5);
        ctx.volumesHere();
        ctx.fillRect(0, 0, 1, 1);
        ctx.end();
        expect(ctx.volumes.count).toBe(2);
        const flame = [...ctx.volumes.data.slice(0, 20)];
        // Root, height, that it is a flame; tip, half-width, opacity; and the half of it above its axis.
        expect(flame.slice(0, 8)).toEqual([100, 50, 3, 1, 80, 50, 3, 0.5]);
        expect(flame[11]).toBe(1);
        expect(flame.slice(16, 19)).toEqual([2, 0.25, 2]);
        const puff = [...ctx.volumes.data.slice(20, 40)];
        // From 2 m behind its middle to 2 m on, along its way.
        expect(puff.slice(0, 8)).toEqual([110, 44, 2, 0, 110, 36, 2, 0.25]);
        // The one batch laid before them, not joined by the one after.
        expect(ctx.volumesAt).toBe(1);
        expect(ctx.batches.length).toBe(2);
    });
});
