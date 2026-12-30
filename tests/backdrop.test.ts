import { describe, expect, it } from "vitest";
import { Snapshot } from "../sim/index.js";
import { coverBeyond } from "../render/canvas2d.js";
import { BEYOND, bubbleOf, bubbleSegments, gridSegments, ringSegments, Segments, wellSegments } from "../render/backdrop.js";
import { gridStep, type Camera } from "../render/camera.js";

describe("backdrop", () => {
    it("lays grid lines a grid step apart across the whole view, relative to the camera", () => {
        const camera: Camera = { x: 12_345, y: -678, scale: 0.5 };
        const out = new Segments();
        gridSegments(out, camera, 800, 600);
        const step = gridStep(camera.scale);
        const halfW = 800 / 2 / camera.scale;
        const halfH = 600 / 2 / camera.scale;
        const xs: number[] = [];
        for (let i = 0; i < out.count; i++) {
            const [x0, y0, x1, y1] = out.data.subarray(i * 4, i * 4 + 4);
            if (x0 === x1) {
                xs.push(x0! + camera.x);
                expect(y0).toBeLessThanOrEqual(-halfH);
                expect(y1).toBeGreaterThanOrEqual(halfH - 1e-3);
            }
        }
        expect(xs[0]!).toBeLessThanOrEqual(camera.x - halfW);
        expect(xs.at(-1)!).toBeGreaterThan(camera.x + halfW - step);
        for (const x of xs) expect(Math.abs(x / step - Math.round(x / step))).toBeLessThan(1e-3);
    });

    it("draws each well as two closed rings at the pulls they mark, and a cross", () => {
        const snapshot = new Snapshot();
        snapshot.wells = [{ x: 100, y: 200, gm: 4e6 }];
        const camera: Camera = { x: 0, y: 0, scale: 0.2 };
        const out = new Segments();
        wellSegments(out, snapshot, camera);
        const inner = ringSegments(Math.sqrt(4e6) * camera.scale);
        const outer = ringSegments(Math.sqrt(4e7) * camera.scale);
        expect(out.count).toBe(inner + outer + 2);
        for (let i = 0; i < inner; i++) {
            const x = out.data[i * 4]! - 100;
            const y = out.data[i * 4 + 1]! - 200;
            expect(Math.hypot(x, y)).toBeCloseTo(2000, 0);
        }
        // Each ring ends where it began.
        expect(out.data[(inner - 1) * 4 + 2]).toBeCloseTo(out.data[0]!, 1);
        expect(out.data[(inner - 1) * 4 + 3]).toBeCloseTo(out.data[1]!, 1);
    });

    describe("in the circle of the FTL probe the battle left with", () => {
        const bubble = { x: 30, y: -40, radius: 120, age: 9, along: true };

        it("is a bubble only for a battle that went with the probe", () => {
            expect(bubbleOf({ jump: bubble })).toBe(bubble);
            expect(bubbleOf({ jump: { ...bubble, along: false } })).toBeNull();
            expect(bubbleOf({ jump: null })).toBeNull();
        });

        it("draws rings a grid step apart about the probe and spokes out from it, none past the edge", () => {
            const camera: Camera = { x: 10, y: 10, scale: 4 };
            const out = new Segments();
            bubbleSegments(out, bubble, camera, 2000);
            const step = gridStep(camera.scale);
            const rings = new Set<number>();
            let spokes = 0;
            for (let i = 0; i < out.count; i++) {
                const [x0, y0, x1, y1] = out.data.subarray(i * 4, i * 4 + 4);
                const from = Math.hypot(x0! + camera.x - bubble.x, y0! + camera.y - bubble.y);
                const to = Math.hypot(x1! + camera.x - bubble.x, y1! + camera.y - bubble.y);
                expect(Math.max(from, to)).toBeLessThan(bubble.radius + 1e-3);
                if (Math.abs(from - to) < 1e-3) rings.add(Math.round((from / step) * 1000) / 1000);
                else {
                    spokes++;
                    expect(to).toBeCloseTo(bubble.radius, 3);
                }
            }
            expect([...rings]).toEqual(Array.from({ length: Math.ceil(bubble.radius / step) - 1 }, (_, k) => k + 1));
            expect(spokes).toBeGreaterThanOrEqual(8);
        });

        it("draws no more zoomed in on a bit of it than a screenful, and nothing looking away from it", () => {
            const lines = (camera: Camera): number => {
                const out = new Segments();
                bubbleSegments(out, bubble, camera, 1500);
                return out.count;
            };
            expect(lines({ x: 90, y: 20, scale: 200 })).toBeLessThan(6000);
            expect(lines({ x: 90, y: 20, scale: 200 })).toBeGreaterThan(4);
            expect(lines({ x: 5000, y: 0, scale: 10 })).toBe(0);
        });
    });

    it("grows to hold as many segments as it is given", () => {
        const out = new Segments();
        for (let i = 0; i < 5000; i++) out.add(i, i, i, i);
        expect(out.count).toBe(5000);
        expect(out.data[4999 * 4]).toBe(4999);
        out.clear();
        expect(out.count).toBe(0);
    });
});

describe("the white beyond a bubble", () => {
    const jump = { x: 30, y: -40, radius: 120, age: 9, along: true };
    /** What is filled over a 400 by 300 view, in what colour, with the radii of its outline's arcs. */
    const covered = (scale: number, at: Partial<typeof jump> | null = {}, solidShips = false): { colour: string; radii: number[] }[] => {
        const fills: { colour: string; radii: number[] }[] = [];
        let radii: number[] = [];
        const ctx = {
            solidShips,
            fillStyle: "",
            beginPath: () => (radii = []),
            arc: (_x: number, _y: number, r: number) => radii.push(r),
            fill: () => fills.push({ colour: ctx.fillStyle, radii }),
        } as Record<string, unknown> & { fillStyle: string };
        for (const none of ["save", "restore", "setTransform", "scale", "rotate", "translate", "lineTo", "closePath"]) ctx[none] = () => {};
        const snapshot = { jump: at === null ? null : { ...jump, ...at } } as unknown as Snapshot;
        coverBeyond(ctx as unknown as CanvasRenderingContext2D, snapshot, { x: 30, y: -40, scale }, 400, 300);
        return fills;
    };

    it("covers all the view shows past the edge, and nothing inside it", () => {
        const [fill, ...rest] = covered(1);
        expect(rest).toEqual([]);
        expect(fill!.colour).toBe(BEYOND);
        // Corner to corner, the view is 500 px.
        expect(fill!.radii[0]).toBeGreaterThan(250);
        expect(fill!.radii[1]).toBe(jump.radius);
    });

    it("is not painted where none of it shows, in ordinary space, or in 3D, which paints its own", () => {
        expect(covered(3)).toEqual([]);
        expect(covered(1, null)).toEqual([]);
        expect(covered(1, { along: false })).toEqual([]);
        expect(covered(1, {}, true)).toEqual([]);
    });
});
