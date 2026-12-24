import { describe, expect, it } from "vitest";
import { compileBlueprint, type ShipView } from "../sim/index.js";
import { BLUEPRINTS } from "../scenarios/blueprints.js";
import {
    HULK_ICON_MASS,
    iconAlpha,
    ICON_FADE_FULL_PX,
    ICON_FADE_START_PX,
    ICON_MAX_ALPHA,
    ICON_OUTLINE,
    iconShape,
    isWreckage,
    LONG_ICON_OUTLINE,
    SKIP_BELOW_PX,
    tooSmall,
} from "../render/icons.js";

/**
 * The ship icon's fade and shape.
 *
 * Testable at all because none of it touches a canvas, and worth testing
 * because both failures are silent: an icon that never fades out covers the
 * hulls it is meant to stand in for, and one that never fades in leaves the
 * small ships it exists for exactly as lost as before.
 */

describe("icon fade", () => {
    it("draws nothing while the hull is large enough to read", () => {
        expect(iconAlpha(ICON_FADE_START_PX)).toBe(0);
        expect(iconAlpha(400)).toBe(0);
    });

    it("is fully up once the hull is too small to make out", () => {
        expect(iconAlpha(ICON_FADE_FULL_PX)).toBe(ICON_MAX_ALPHA);
        expect(iconAlpha(1)).toBe(ICON_MAX_ALPHA);
        expect(iconAlpha(0)).toBe(ICON_MAX_ALPHA);
    });

    it("comes up steadily between the two, so nothing pops", () => {
        const half = (ICON_FADE_START_PX + ICON_FADE_FULL_PX) / 2;
        expect(iconAlpha(half)).toBeCloseTo(ICON_MAX_ALPHA / 2, 9);
        // Monotonic: every step out from the start is at least as solid as the last.
        let previous = 0;
        for (let px = ICON_FADE_START_PX; px >= 0; px -= 1) {
            const alpha = iconAlpha(px);
            expect(alpha).toBeGreaterThanOrEqual(previous);
            previous = alpha;
        }
    });

    it("turns on for a small ship at a zoom where a large one keeps its hull", () => {
        // Two radii an order of magnitude apart at the same scale: the fighter is
        // an icon, the capital ship is still a ship.
        const scale = 0.5;
        expect(iconAlpha(5 * 2 * scale)).toBe(ICON_MAX_ALPHA);
        expect(iconAlpha(60 * 2 * scale)).toBe(0);
    });
});

describe("skipping what is too small", () => {
    it("skips only below the least size across", () => {
        expect(tooSmall(SKIP_BELOW_PX / 2, 1)).toBe(false);
        expect(tooSmall(SKIP_BELOW_PX / 2, 0.99)).toBe(true);
    });

    it("leaves a ship its icon, fully faded in", () => {
        expect(iconAlpha(SKIP_BELOW_PX)).toBe(ICON_MAX_ALPHA);
    });
});

describe("the arrowhead", () => {
    it("points along +x, and only one end of it does", () => {
        const xs = ICON_OUTLINE.map(([x]) => x);
        const nose = Math.max(...xs);
        expect(xs.filter((x) => x === nose)).toHaveLength(1);
        // The nose is on the centreline; nothing else reaches that far forward.
        expect(ICON_OUTLINE.find(([x]) => x === nose)![1]).toBe(0);
    });

    it("is symmetric about the centreline, so it reads as facing rather than turning", () => {
        const ys = ICON_OUTLINE.map(([, y]) => y);
        expect(ys.reduce((a, b) => a + b, 0)).toBeCloseTo(0, 9);
        for (const [x, y] of ICON_OUTLINE) {
            expect(ICON_OUTLINE.some(([ox, oy]) => ox === x && oy === -y)).toBe(true);
        }
    });

    it("is notched at the tail, which is what makes the nose unambiguous", () => {
        // The point on the centreline behind the nose sits forward of the barbs,
        // so the trailing edge is concave rather than a straight base.
        const tail = ICON_OUTLINE.filter(([, y]) => y === 0)
            .map(([x]) => x)
            .sort((a, b) => a - b)[0]!;
        const barb = Math.min(...ICON_OUTLINE.map(([x]) => x));
        expect(tail).toBeGreaterThan(barb);
    });

    it("is one unit long, so a caller scales by the size it wants on screen", () => {
        const xs = ICON_OUTLINE.map(([x]) => x);
        expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(1, 9);
    });
});

describe("wreckage", () => {
    const view = (mass: number, hasControl: boolean, isMissionKilled: boolean, isDerelict = false): ShipView =>
        ({ currentStructure: { mass }, hasControl, isMissionKilled, isDerelict }) as ShipView;
    const small = HULK_ICON_MASS / 2;
    const big = HULK_ICON_MASS * 2;

    it("is a small hulk, its core sound or not", () => {
        expect(isWreckage(view(small, true, true))).toBe(true);
        expect(isWreckage(view(small, false, false))).toBe(true);
    });

    it("is not a big hulk, which stays marked in grey", () => {
        expect(isWreckage(view(big, true, true))).toBe(false);
        expect(isWreckage(view(big, false, false))).toBe(false);
    });

    it("is not a small ship still in the fight, or built with nothing to fight with", () => {
        expect(isWreckage(view(small, true, false))).toBe(false);
    });

    it("is a severed piece whatever it weighs", () => {
        expect(isWreckage(view(big, false, false, true))).toBe(true);
    });
});

describe("icon shape", () => {
    const shape = (name: keyof typeof BLUEPRINTS) => iconShape(compileBlueprint(BLUEPRINTS[name]));

    it("is an arrowhead for a fighter", () => {
        expect(shape("dinky")).toBe("arrow");
        expect(shape("kkv")).toBe("arrow");
    });

    it("is a square for a ship that pushes alike every way", () => {
        expect(shape("salvager")).toBe("square");
        expect(shape("gunPlatform")).toBe("square");
        expect(shape("beamCarrier")).toBe("square");
    });

    it("is a pointed hull for any other ship, large or small", () => {
        expect(shape("corvette")).toBe("long");
        expect(shape("laserFrigate")).toBe("long");
    });

    it("puts the ship at the middle of the pointed hull's area, behind the middle of its length", () => {
        const xs = LONG_ICON_OUTLINE.map(([x]) => x);
        const nose = Math.max(...xs);
        const tail = Math.min(...xs);
        expect(nose + tail).toBeGreaterThan(0.02);
        // Behind its bow, about as long as it is wide.
        const ys = LONG_ICON_OUTLINE.map(([, y]) => y);
        const width = Math.max(...ys) - Math.min(...ys);
        const shoulder = Math.max(...LONG_ICON_OUTLINE.filter(([, y]) => y > 0.1).map(([x]) => x));
        expect((shoulder - tail) / width).toBeCloseTo(1, 0);
    });
});
