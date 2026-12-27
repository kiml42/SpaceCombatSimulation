import { describe, expect, it } from "vitest";
import type { ModuleSpec } from "../sim/index.js";
import { armKnuckles, armLinks, clawFront, clawJoints, openArm } from "../render/clawArms.js";
import { moduleFills, type Fill } from "../render/moduleFills.js";
import { shipColours } from "../render/teams.js";

/** A compiled claw's body: a 1 m block, and arms of `reach` out of it. */
const claw = (reach: number, width = 2): ModuleSpec => ({ kind: "claw", x: 0, y: 0, angle: 0, length: 1 + reach, width, reach });

describe("a claw's arms as drawn", () => {
    it("have more joints the longer they are for its width", () => {
        expect(clawJoints(claw(0.5))).toBe(1);
        expect(clawJoints(claw(1))).toBe(2);
        expect(clawJoints(claw(3))).toBe(3);
        // The default reach is one of two joints.
        expect(clawJoints({ kind: "claw", x: 0, y: 0, length: 1, width: 5 })).toBe(2);
    });

    it("run unbroken from the block's face to a point at their full reach, inside its width", () => {
        for (const reach of [0.5, 1, 3]) {
            const spec = claw(reach);
            const arm = openArm(spec);
            let x = 0;
            let r = arm[1]!;
            let end = -1;
            armLinks(spec, arm, (x0, r0, x1, r1, thick0, thick1) => {
                expect(x0).toBeCloseTo(x, 9);
                expect(r0).toBeCloseTo(r, 9);
                expect(Math.max(r0 + thick0, r1 + thick1)).toBeLessThanOrEqual(1.05);
                [x, r, end] = [x1, r1, thick1];
            });
            expect(x).toBeCloseTo(reach, 9);
            expect(end).toBe(0);
            let knuckles = 0;
            armKnuckles(spec, arm, () => knuckles++);
            expect(knuckles).toBe(clawJoints(spec));
        }
    });

    it("are filled ahead of the block, one near each side, and go with a destroyed claw", () => {
        const spec = claw(1);
        const fills: Fill[] = [];
        moduleFills(spec, "#fff", shipColours(0), 1, fills);
        const [block, ...arms] = fills;
        expect(Math.max(...block!.points.filter((_, k) => k % 2 === 0))).toBeCloseTo(clawFront(spec), 9);
        // Its shoulders are sunk into the block, which hides that much of them.
        for (const arm of arms) expect(Math.min(...arm.points.filter((_, k) => k % 2 === 0))).toBeGreaterThanOrEqual(clawFront(spec));
        const ys = arms.map((fill) => fill.points.filter((_, k) => k % 2 === 1).reduce((a, b) => a + b, 0));
        expect(ys.filter((y) => y > 0)).toHaveLength(arms.length / 2);
        moduleFills(spec, "#fff", shipColours(0), 0, fills);
        expect(fills).toHaveLength(1);
    });
});
