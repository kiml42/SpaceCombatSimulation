import { describe, expect, it } from "vitest";
import { Drama } from "../render/drama.js";
import { parseView } from "../host/viewSettings.js";

const size = (drama: Drama, now: number): number => Math.hypot(drama.offset(now).x, drama.offset(now).y);

describe("big blasts on the selected ship", () => {
    it("shakes the view for a big blast, more on a small ship, and not at all for a small blast", () => {
        const small = new Drama();
        small.blast(1e9, 10, 1, 0);
        const big = new Drama();
        big.blast(1e9, 200, 1, 0);
        const slight = new Drama();
        slight.blast(1e6, 10, 1, 0);
        expect(size(small, 10)).toBeGreaterThan(size(big, 10));
        expect(size(big, 10)).toBeGreaterThan(0);
        expect(size(slight, 10)).toBe(0);
        // And dies away.
        expect(size(small, 2000)).toBe(0);
    });

    it("does nothing switched off", () => {
        const drama = new Drama();
        drama.on = false;
        drama.blast(1e9, 10, 1, 0);
        expect(drama.offset(10)).toEqual({ x: 0, y: 0 });
    });

    it("is on unless kept off", () => {
        const defaults = { arcs: "none" as const, teamShots: false, strips: true, speed: 1 };
        expect(parseView(null, defaults).drama ?? true).toBe(true);
        expect(parseView(JSON.stringify({ drama: false }), defaults).drama).toBe(false);
    });
});
