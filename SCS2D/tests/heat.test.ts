import { describe, expect, it } from "vitest";
import { glowShare, roundBrightness, roundTemperature, subPixelFade } from "../render/heat.js";

/** How hot a round is drawn, and how brightly that shows. */
describe("roundTemperature", () => {
    it("is hotter for more energy per kilogram, and hotter again from a rail", () => {
        const gun = roundTemperature(3e5, false, 0, 0, 0.05);
        expect(roundTemperature(6e5, false, 0, 0, 0.05)).toBeGreaterThan(gun);
        expect(roundTemperature(3e5, true, 0, 0, 0.05)).toBeGreaterThan(gun);
    });

    it("takes a round that does not say as a typical one", () => {
        expect(roundTemperature(0, false, 0, 0, 0.05)).toBe(1);
    });

    it("does not cool a round a gun fired", () => {
        expect(roundTemperature(3e5, false, 0, 5, 0.05)).toBe(roundTemperature(3e5, false, 0, 0, 0.05));
    });

    it("heats a burst's fragments, and cools them, small ones faster", () => {
        const round = roundTemperature(3e5, false, 0, 0, 0.05);
        const fresh = roundTemperature(3e5, false, 300, 0, 0.02);
        expect(fresh).toBeGreaterThan(round);
        const small = roundTemperature(3e5, false, 300, 0.2, 0.02);
        const large = roundTemperature(3e5, false, 300, 0.2, 0.2);
        expect(small).toBeLessThan(large);
        expect(large).toBeLessThan(fresh);
    });
});

describe("roundBrightness", () => {
    it("goes as temperature to the fourth", () => {
        expect(roundBrightness(2, 1, 5, 1)).toBeCloseTo(16 * roundBrightness(1, 1, 5, 1));
    });

    it("is fainter for a round that moves further in the exposure", () => {
        expect(roundBrightness(1, 1, 20, 1)).toBeLessThan(roundBrightness(1, 1, 5, 1));
    });

    it("does not change with zoom once wider than a pixel, and dims in proportion below one", () => {
        expect(roundBrightness(1, 1, 5, 4)).toBe(roundBrightness(1, 1, 5, 1));
        expect(roundBrightness(1, 1, 5, 0.25)).toBeCloseTo(0.25 * roundBrightness(1, 1, 5, 1));
    });
});

describe("glowShare", () => {
    it("is none unless overexposed, and grows to all of it", () => {
        expect(glowShare(0.9)).toBe(0);
        expect(glowShare(1)).toBe(0);
        expect(glowShare(3)).toBeGreaterThan(0);
        expect(glowShare(3)).toBeLessThan(glowShare(6));
        expect(glowShare(1000)).toBe(1);
    });
});

describe("subPixelFade", () => {
    it("keeps the light of something smaller than its floor, by area", () => {
        expect(subPixelFade(2, 1)).toBe(1);
        expect(subPixelFade(0.5, 1)).toBeCloseTo(0.25);
        expect(subPixelFade(0, 1)).toBe(0);
    });
});
