import { describe, expect, it } from "vitest";
import { bodySpec, hullMountGeometry, type ModuleSpec } from "../sim/index.js";
import { hullBlockPolygon, platformDisc } from "../render/hullMountShape.js";

const gun = (traverse?: number): ModuleSpec =>
    bodySpec({ kind: "hullGun", x: 0, y: 0, angle: 0, length: 8, width: 4, ...(traverse === undefined ? {} : { traverse }) });

describe("a hull mount's drawn block", () => {
    it("is a box when fixed, and the block's own length", () => {
        const spec = gun();
        const front = -spec.length / 2 + hullMountGeometry(spec).blockLength;
        expect(hullBlockPolygon(spec)).toEqual([-spec.length / 2, -2, front, -2, front, 2, -spec.length / 2, 2]);
    });

    it("is rounded at the front on a pillbox, as the simulation meets it", () => {
        const spec = gun(0.5);
        const { nose, blockLength } = hullMountGeometry(spec);
        const front = -spec.length / 2 + blockLength;
        const points = hullBlockPolygon(spec);
        // Every point inside the block, and the front corners' points on their circles.
        for (let i = 0; i < points.length; i += 2) {
            expect(points[i]!).toBeLessThanOrEqual(front + 1e-9);
            expect(Math.abs(points[i + 1]!)).toBeLessThanOrEqual(2 + 1e-9);
            if (points[i]! > front - nose + 1e-9) {
                const cy = points[i + 1]! > 0 ? 2 - nose : -2 + nose;
                expect(Math.hypot(points[i]! - (front - nose), points[i + 1]! - cy)).toBeCloseTo(nose, 9);
            }
        }
        expect(platformDisc(spec)).toBeNull();
    });

    it("has a platform's disc at the block's face, at 180°", () => {
        const spec = gun(Math.PI);
        const disc = platformDisc(spec)!;
        expect(disc.x).toBeCloseTo(hullMountGeometry(spec).pivot, 9);
        expect(disc.radius).toBe(hullMountGeometry(spec).platform);
    });
});
