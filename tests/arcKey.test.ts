import { describe, expect, it } from "vitest";
import { compileBlueprint } from "../sim/index.js";
import { CORVETTE, TORPEDO } from "../scenarios/blueprints.js";
import { previewSnapshot } from "../editor/preview.js";
import { ARC_KEY, arcKeyOf } from "../render/canvas2d.js";
import { fleetSnapshot } from "../editor/fleetPreview.js";

const labels = (entries: readonly { label: string }[]): string[] => entries.map((entry) => entry.label);

describe("the arcs key", () => {
    it("shows only what a ship's arcs can be drawn in", () => {
        const torpedo = compileBlueprint(TORPEDO);
        expect(torpedo.turrets).toHaveLength(0);
        const key = labels(arcKeyOf("trigger", previewSnapshot(torpedo)));
        expect(key).not.toContain("can point");
        expect(key).not.toContain("will fire");
        expect(key).toContain("not yet");
        // The editor draws no attack bearings.
        expect(key).not.toContain("bearing it fights on");
    });

    it("keeps the full key's order, and shows a gunned ship's guns", () => {
        const key = labels(arcKeyOf("trigger", previewSnapshot(compileBlueprint(CORVETTE))));
        expect(key).toEqual(labels(ARC_KEY.trigger).filter((label) => key.includes(label)));
        expect(key).toEqual(expect.arrayContaining(["can point", "will fire", "not yet"]));
    });

    it("shows a fleet's attack bearings, and nothing with its arcs off", () => {
        const design = compileBlueprint(CORVETTE);
        const snapshot = fleetSnapshot({ ships: [{ x: 0, y: 0, angle: 0 }], designs: [design] } as never);
        expect(labels(arcKeyOf("trigger", snapshot))).toContain("bearing it fights on");
        expect(arcKeyOf("none", snapshot)).toEqual([]);
    });
});
