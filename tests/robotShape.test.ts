import { describe, expect, it } from "vitest";
import { companionColours } from "../render/canvas2d.js";
import { ABDOMEN, type Facet, type Shell } from "../render/companion.js";
import { DEFAULT_LIGHT, type Light } from "../render/light.js";
import {
    ROBOT_BODY,
    ROBOT_BODY_FACETS,
    ROBOT_BOTTOM,
    ROBOT_HEAD,
    ROBOT_HEAD_FACETS,
    ROBOT_HEIGHT,
    ROBOT_LENGTH,
    ROBOT_TILT,
    ROBOT_TILT_LIFT,
    ROBOT_WINDOWS,
    robotCells,
    robotEye,
    robotTool,
} from "../render/robot.js";
import { lightLook, paintRobot, paintRobotShadow, ROBOT_TURNS, robotTurn } from "../render/robotPaint.js";

const within = (shell: Shell, [x, y, z]: readonly number[]): number =>
    Math.hypot((x! - shell.x) / shell.a, y! / shell.b, (z! - (shell.z ?? 0)) / shell.c);

const panels = (charge: number, metal: number, side: number): Facet[] => {
    const out: Facet[] = [];
    robotCells(charge, metal, (cell, at) => {
        if (at === side) out.push(cell);
    });
    return out;
};

describe("a repair robot's shape", () => {
    it("is about 1.2 m long, smaller than the companion", () => {
        expect(ROBOT_LENGTH).toBeCloseTo(1.2, 1);
        expect(ROBOT_BODY.a).toBeLessThan(ABDOMEN.a);
    });

    it("has a flat bottom just off the hull, tapering in to it a little from its widest", () => {
        expect(ROBOT_HEIGHT - ROBOT_BOTTOM).toBeGreaterThan(0);
        expect(ROBOT_HEIGHT - ROBOT_BOTTOM).toBeLessThan(0.05);
        for (const [facets, shell] of [
            [ROBOT_HEAD_FACETS, ROBOT_HEAD],
            [ROBOT_BODY_FACETS, ROBOT_BODY],
        ] as const) {
            const corners = facets.flatMap(({ points }) =>
                Array.from({ length: points.length / 3 }, (_, k) => points.slice(3 * k, 3 * k + 3)),
            );
            expect(Math.min(...corners.map((p) => p[2]!))).toBe(-ROBOT_BOTTOM);
            const bottom = facets.at(-1)!;
            expect(bottom.normal).toEqual([0, 0, -1]);
            const wide = (at: number[][]): number => Math.max(...at.map((p) => p[1]!));
            const across = wide(corners.filter((p) => p[2] === -ROBOT_BOTTOM)) / shell.b;
            expect(across).toBeGreaterThan(0.75);
            expect(across).toBeLessThan(wide(corners) / shell.b);
            // Round it once, the way that faces down.
            let area = 0;
            for (let k = 0; k < bottom.points.length; k += 3) {
                const n = (k + 3) % bottom.points.length;
                area += (bottom.points[k]! * bottom.points[n + 1]! - bottom.points[n]! * bottom.points[k + 1]!) / 2;
            }
            expect(-area).toBeGreaterThan(0.8 * Math.PI * shell.a * shell.b * across ** 2);
        }
    });

    it("keeps its nose and its tools clear of the hull as it tips down to work", () => {
        const c = Math.cos(ROBOT_TILT);
        const s = Math.sin(ROBOT_TILT);
        const points = [...ROBOT_HEAD_FACETS, ...ROBOT_BODY_FACETS].flatMap((f) => f.points).concat(robotTool(1)[2]);
        for (let k = 0; k < points.length; k += 3) {
            expect(ROBOT_HEIGHT + ROBOT_TILT_LIFT + points[k + 2]! * c - points[k]! * s).toBeGreaterThan(-0.01);
        }
    });

    it("tucks its head into its abdomen", () => {
        const overlap = ROBOT_BODY.x + ROBOT_BODY.a - (ROBOT_HEAD.x - ROBOT_HEAD.a);
        expect(overlap / (2 * ROBOT_HEAD.a)).toBeGreaterThan(0.25);
        expect(overlap / (2 * ROBOT_HEAD.a)).toBeLessThan(0.5);
    });

    it("is panels that are flat and face out of their shell", () => {
        for (const [facets, shell] of [
            [ROBOT_HEAD_FACETS, ROBOT_HEAD],
            [ROBOT_BODY_FACETS, ROBOT_BODY],
        ] as const) {
            for (const { points, normal } of facets) {
                const depth = (k: number): number =>
                    (points[k]! - shell.x) * normal[0] + points[k + 1]! * normal[1] + (points[k + 2]! - (shell.z ?? 0)) * normal[2];
                expect(depth(0)).toBeGreaterThan(0);
                for (let k = 3; k < points.length; k += 3) expect(depth(k)).toBeCloseTo(depth(0), 9);
            }
        }
    });

    it("has an eye and a tool on each side of its head, its tools reaching down in front of it", () => {
        for (const side of [1, -1]) {
            const eye = robotEye(side);
            expect(Math.sign(eye[1])).toBe(side);
            expect(within(ROBOT_HEAD, eye)).toBeCloseTo(0.95, 1);
            expect(within(ROBOT_BODY, eye)).toBeGreaterThan(1);
            const [root, , tip] = robotTool(side);
            expect(within(ROBOT_HEAD, root)).toBeLessThan(1);
            expect(tip[0]).toBeGreaterThan(ROBOT_HEAD.x + ROBOT_HEAD.a);
            expect(tip[2]).toBeGreaterThan(-ROBOT_HEIGHT);
        }
    });

    it("shows charge down its left and metal down its right, each filling a cell at a time", () => {
        expect(panels(0, 0, 1)).toHaveLength(0);
        for (const side of [1, -1]) {
            const full = panels(1, 1, side);
            expect(full).toHaveLength(ROBOT_WINDOWS.length / 2);
            for (const { points } of full) expect(Math.sign(points[1]!)).toBe(side);
            expect(panels(0.5, 0.5, side).length).toBeLessThan(full.length);
        }
        expect(panels(1, 0, -1)).toHaveLength(0);
    });
});

describe("a repair robot in the 2D view", () => {
    it("is drawn the same way round for the same heading, however many times round that is", () => {
        const at = robotTurn(0.5, DEFAULT_LIGHT);
        expect(robotTurn(0.5 + 2 * Math.PI, DEFAULT_LIGHT)).toBe(at);
        expect(robotTurn(0.5 - 6 * Math.PI, DEFAULT_LIGHT)).toBe(at);
        for (let h = -7; h < 7; h += 0.1) {
            const turn = robotTurn(h, DEFAULT_LIGHT);
            expect(turn).toBeGreaterThanOrEqual(0);
            expect(turn).toBeLessThan(ROBOT_TURNS);
        }
    });

    it("is the same drawing with the view swung round, light and all, and another in another light", () => {
        const swung = { ...DEFAULT_LIGHT, from: DEFAULT_LIGHT.from - 0.7 };
        expect(lightLook(swung)).toBe(lightLook(DEFAULT_LIGHT));
        expect(robotTurn(0.5 - 0.7, swung)).toBe(robotTurn(0.5, DEFAULT_LIGHT));
        const strokes = (light: Light): string[] => {
            const all: string[] = [];
            const ctx = new Proxy({} as Record<string, unknown>, {
                get:
                    (_, name) =>
                    (...at: number[]) =>
                        all.push(`${String(name)} ${at.map((n) => n.toFixed(6)).join()}`),
                set: (_, name, value) => all.push(`${String(name)}=${String(value)}`) > 0,
            }) as unknown as CanvasRenderingContext2D;
            paintRobotShadow(ctx, 5, light);
            paintRobot(ctx, 5, companionColours(0), light);
            return all.map((s) => s.replace("-0.000000", "0.000000"));
        };
        expect(strokes(swung)).toEqual(strokes(DEFAULT_LIGHT));
        for (const other of [{ colour: "#ff8800" }, { ambient: 0.7 }, { ambientColour: "#0000ff" }, { slant: 0.1 }])
            expect(lightLook({ ...DEFAULT_LIGHT, ...other })).not.toBe(lightLook(DEFAULT_LIGHT));
    });

    it("casts its shadow close by it, however low the light", () => {
        const corners: number[] = [];
        const ctx = {
            beginPath() {},
            closePath() {},
            fill() {},
            moveTo: (x: number, y: number) => corners.push(x, y),
            lineTo: (x: number, y: number) => corners.push(x, y),
        } as unknown as CanvasRenderingContext2D;
        for (let turn = 0; turn < ROBOT_TURNS; turn += 5) paintRobotShadow(ctx, turn, { ...DEFAULT_LIGHT, slant: 12 });
        for (const c of corners) expect(Math.abs(c)).toBeLessThan(ROBOT_LENGTH * 0.75);
        expect(corners.length).toBeGreaterThan(100);
    });

    it("is in its side's colour", () => {
        expect(companionColours(0).shell).not.toBe(companionColours(1).shell);
    });
});
