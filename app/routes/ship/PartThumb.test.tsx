import { describe, expect, it } from "vitest";
import { moduleOutline } from "~/sim/index";
import { drawnBox, largestSide, THUMB_PX, thumbScale } from "./PartThumb";
import { DEFAULTS } from "./shipFields";

describe("a part's thumbnail", () => {
    const specs = Object.values(DEFAULTS).map((spec) => ({ ...spec, x: 0, y: 0 }));

    it.each(specs)("has the whole of a $kind in it", (spec) => {
        // Alone it is the largest, which is drawn as big as any part is.
        const scale = thumbScale(spec, largestSide([spec]));
        const box = drawnBox(spec);
        const outline: number[] = [];
        moduleOutline(spec, outline);
        for (let k = 0; k < outline.length; k += 2) {
            expect(Math.abs(outline[k]! - box.x) * scale).toBeLessThan(THUMB_PX / 2);
            expect(Math.abs(outline[k + 1]! - box.y) * scale).toBeLessThan(THUMB_PX / 2);
        }
    });

    it("takes in a turret's barrel, which reaches past its block", () => {
        expect(drawnBox({ ...DEFAULTS.turret, x: 0, y: 0 }).length).toBeGreaterThan(DEFAULTS.turret.length);
    });
});
