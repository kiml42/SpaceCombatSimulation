import { describe, expect, it } from "vitest";
import { toneMap } from "../render/toneMap.js";

const out: [number, number, number] = [0, 0, 0];

/** Hue in degrees, of a colour whose red is its brightest channel and blue its dimmest. */
function warmHue([r, g, b]: readonly number[]): number {
    return (60 * (g! - b!)) / (r! - b!);
}

describe("toneMap", () => {
    it("leaves a colour no brighter than full as it is", () => {
        expect(toneMap(1, 0.6, 0.25, out)).toEqual([1, 0.6, 0.25]);
        expect(toneMap(0.2, 0.9, 0, out)).toEqual([0.2, 0.9, 0]);
    });

    it("keeps an overexposed orange orange, where cutting off each channel turns it yellow", () => {
        const orange = [1.4, 0.9, 0.42];
        const cut = orange.map((c) => Math.min(1, c));
        const mapped = [...toneMap(orange[0]!, orange[1]!, orange[2]!, out)];
        expect(Math.max(...mapped)).toBeCloseTo(1, 12);
        expect(warmHue(cut)).toBeGreaterThan(45);
        expect(warmHue(mapped)).toBeCloseTo(warmHue(orange), 6);
    });

    it("turns white the further over full it is", () => {
        const twice = [...toneMap(2, 1.2, 0.5, out)];
        const tenfold = [...toneMap(10, 6, 2.5, out)];
        expect(Math.min(...tenfold)).toBeGreaterThan(Math.min(...twice));
        expect(Math.min(...tenfold)).toBeGreaterThan(0.9);
    });
});
