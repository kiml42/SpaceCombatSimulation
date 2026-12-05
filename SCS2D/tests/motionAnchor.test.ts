import { describe, expect, it } from "vitest";
import { slideAnchor } from "../render/canvas2d.js";

describe("the motion arrows' anchor round the ring", () => {
    it("starts where the net arrow points out, then slides there the short way rather than jumping", () => {
        expect(slideAnchor(1, 0.5, 10)).toBe(0.5);
        // Evasion switches sides: the arrows jump at once, the anchor stays put.
        expect(slideAnchor(1, 2.5, 10)).toBe(0.5);
        // Half a second of battle later, it has come most of the way.
        const after = slideAnchor(1, 2.5, 10.5);
        expect(after).toBeCloseTo(0.5 + 2 * (1 - Math.exp(-1)), 9);
        // Round the short way across ±π.
        expect(slideAnchor(2, 3, 0)).toBe(3);
        expect(slideAnchor(2, -3, 1)).toBeGreaterThan(3);
    });

    it("holds while nothing is asked for and while paused, and starts again for another ship or after a wind back", () => {
        slideAnchor(3, 1, 5);
        expect(slideAnchor(3, null, 6)).toBe(1);
        expect(slideAnchor(3, 2, 6)).toBe(1);
        expect(slideAnchor(3, 2, 4)).toBe(2);
        expect(slideAnchor(4, -1, 4)).toBe(-1);
    });
});
