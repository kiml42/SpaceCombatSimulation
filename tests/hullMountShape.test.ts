import { describe, expect, it } from "vitest";
import { bodySpec, hullMountGeometry, type ModuleSpec } from "../sim/index.js";
import { bevelOutline } from "../render/bevels.js";
import { capEdge, hullBlockPolygon, hullFrontPolygon, hullMountOutline } from "../render/hullMountShape.js";

const gun = (traverse?: number): ModuleSpec =>
    bodySpec({ kind: "hullGun", x: 0, y: 0, angle: 0, length: 8, width: 4, ...(traverse === undefined ? {} : { traverse }) });

/** The furthest forward of an outline's points. */
const front = (points: readonly number[]): number => Math.max(...points.filter((_, i) => i % 2 === 0));

describe("a hull mount as drawn", () => {
    it("is its block alone when fixed, the whole of it a box", () => {
        const spec = gun();
        const face = -spec.length / 2 + hullMountGeometry(spec).blockLength;
        expect(hullBlockPolygon(spec)).toEqual([-spec.length / 2, -2, face, -2, face, 2, -spec.length / 2, 2]);
        expect(hullFrontPolygon(spec)).toBeNull();
        expect(hullMountOutline(spec)).toEqual(hullBlockPolygon(spec));
    });

    it("has a pillbox's cap out of the face, its block still a box", () => {
        const spec = gun(0.5);
        const { cap, blockLength } = hullMountGeometry(spec);
        const face = -spec.length / 2 + blockLength;
        const points = hullFrontPolygon(spec)!;
        for (let i = 0; i < points.length; i += 2) {
            expect(points[i]!).toBeGreaterThanOrEqual(face - 1e-9);
            expect(Math.hypot(points[i]! - face, points[i + 1]!)).toBeCloseTo(cap, 9);
        }
        expect(front(points)).toBeCloseTo(face + cap, 9);
        expect(front(hullMountOutline(spec))).toBeCloseTo(face + cap, 9);
    });

    it("has a platform out to its turret, round in front of it", () => {
        const spec = gun(Math.PI);
        const mount = hullMountGeometry(spec);
        const face = -spec.length / 2 + mount.blockLength;
        const points = hullFrontPolygon(spec)!;
        expect(front(points)).toBeCloseTo(face + mount.standoff + mount.platform, 9);
        // As wide as the block where it meets it.
        expect(points.slice(0, 2)).toEqual([face, -2]);
        expect(points.slice(-2)).toEqual([face, 2]);
    });

    it("is bevelled round a pillbox's cap and not across the face under it, and across the face when fixed or on a platform", () => {
        const edges = (spec: ModuleSpec): ("face" | "curve" | null)[] => {
            const outline = bevelOutline(spec);
            const out: ("face" | "curve" | null)[] = [];
            for (let i = 0; i < outline.length; i += 2) {
                const j = (i + 2) % outline.length;
                out.push(capEdge(spec, outline[i]!, outline[i + 1]!, outline[j]!, outline[j + 1]!));
            }
            return out;
        };
        // A narrow cap, beside which some of the face shows.
        const narrow = bodySpec({ kind: "hullGun", x: 0, y: 0, angle: 0, length: 8, width: 8, barrelCalibres: 5, traverse: 0.5 });
        expect(hullMountGeometry(narrow).cap).toBeLessThan(4);
        const pillbox = edges(narrow);
        expect(pillbox.filter((e) => e === "face")).toHaveLength(2);
        expect(pillbox.filter((e) => e === "curve").length).toBeGreaterThan(8);
        // Fixed, and on a platform, the block's own box, its face one of its four edges.
        for (const spec of [gun(), gun(Math.PI)]) {
            expect(bevelOutline(spec)).toEqual(hullBlockPolygon(spec));
            expect(edges(spec).every((e) => e === null)).toBe(true);
        }
    });
});
