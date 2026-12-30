import { describe, expect, it } from "vitest";
import {
    ABDOMEN,
    ABDOMEN_FACETS,
    cellLevel,
    GAUGE_CELLS,
    gaugeCell,
    HEAD,
    HEAD_FACETS,
    legOf,
    LEGS,
    newPose,
    place,
    stand,
    type Facet,
} from "../render/companion.js";
import { legPlace, NESTLED_HEIGHT, STANDING_HEIGHT } from "../sim/index.js";
import { litShade, shadowOutline } from "../render/companionPaint.js";
import { DEFAULT_LIGHT } from "../render/light.js";

const between = (a: Float64Array, i: number, j: number): number =>
    Math.hypot(a[3 * i]! - a[3 * j]!, a[3 * i + 1]! - a[3 * j + 1]!, a[3 * i + 2]! - a[3 * j + 2]!);

describe("the companion's shape", () => {
    it("is panels that are flat and face out of their shell", () => {
        for (const [facets, shell] of [
            [HEAD_FACETS, HEAD],
            [ABDOMEN_FACETS, ABDOMEN],
        ] as const) {
            for (const { points, normal } of facets) {
                const depth = (k: number): number =>
                    (points[k]! - shell.x) * normal[0] + points[k + 1]! * normal[1] + points[k + 2]! * normal[2];
                expect(depth(0)).toBeGreaterThan(0);
                for (let k = 3; k < points.length; k += 3) expect(depth(k)).toBeCloseTo(depth(0), 9);
            }
        }
    });

    it("lays each gauge cell flat on a panel of the abdomen, charge on the left and metal on the right", () => {
        for (const side of [1, -1]) {
            for (let k = 0; k < GAUGE_CELLS; k++) {
                const cell = gaugeCell(side, k);
                expect(Math.sign(middle(cell)[1])).toBe(side);
                const panel = ABDOMEN_FACETS.find((f) => dotted(f.normal, cell.normal) > 1 - 1e-9);
                expect(panel).toBeDefined();
            }
        }
    });

    it("empties its gauges a cell at a time, from the back", () => {
        expect([0, 1, 2, 3].map((k) => cellLevel(0.625, k))).toEqual([1, 1, 0.5, 0]);
        // Filling from the front of a cell.
        for (const side of [1, -1]) expect(middle(gaugeCell(side, 1, 0.3))[0]).toBeGreaterThan(middle(gaugeCell(side, 1, 1))[0]);
    });
});

describe("the companion's pose", () => {
    it("keeps its legs' lengths, standing or nestled, with its hands the shortest", () => {
        const leg = new Float64Array(9);
        const lengths = [0, 1].map((folded) => {
            const pose = stand(newPose(), 3, -2, 0.7, folded);
            return Array.from({ length: LEGS }, (_, k) => {
                legOf(pose, k, leg);
                // The foot is where it was put, and the knee above it.
                expect(leg[6]).toBeCloseTo(pose.feet[3 * k]!, 9);
                expect(leg[7]).toBeCloseTo(pose.feet[3 * k + 1]!, 9);
                expect(leg[5]).toBeGreaterThan(leg[8]!);
                return between(leg, 0, 1) + between(leg, 1, 2);
            });
        });
        lengths[0]!.forEach((long, k) => expect(lengths[1]![k]).toBeCloseTo(long, 9));
        expect(Math.min(...lengths[0]!)).toBe(Math.min(...lengths[0]!.filter((_, k) => legPlace(k) === 0)));
    });

    it("draws a leg out straight towards a foot too far to reach", () => {
        const pose = stand(newPose(), 0, 0, 0);
        pose.feet[0] = 10;
        const leg = new Float64Array(9);
        legOf(pose, 0, leg);
        expect(between(leg, 0, 2)).toBeLessThan(between(leg, 0, 1) + between(leg, 1, 2));
        expect(between(leg, 0, 2)).toBeGreaterThan(0.99 * (between(leg, 0, 1) + between(leg, 1, 2)));
    });

    it("tips nose down as one piece", () => {
        const pose = stand(newPose(), 0, 0, 0);
        pose.tilt = 0.5;
        const [head, tail] = [
            [0, 0, 0],
            [0, 0, 0],
        ];
        place(pose, HEAD.x, 0, 0, head!);
        place(pose, ABDOMEN.x, 0, 0, tail!);
        expect(head![2]).toBeLessThan(tail![2]!);
        expect(Math.hypot(head![0]! - tail![0]!, head![2]! - tail![2]!)).toBeCloseTo(HEAD.x - ABDOMEN.x, 9);
    });

    it("draws its shadow in under it as it nestles down", () => {
        const across = (folded: number): number => {
            const outline = shadowOutline(stand(newPose(), 0, 0, 0, folded), 1, 0);
            const xs = outline.filter((_, k) => k % 2 === 0);
            return (Math.max(...xs) + Math.min(...xs)) / 2;
        };
        expect(across(0) - across(1)).toBeCloseTo(STANDING_HEIGHT - NESTLED_HEIGHT, 9);
    });
});

it("shades a panel by how squarely it faces the light", () => {
    const red = (nx: number, ny: number, nz: number): number =>
        Number.parseInt(litShade("#808080", DEFAULT_LIGHT, nx, ny, nz).slice(1, 3), 16);
    // The light is from the top left.
    expect(red(0, 0, 1)).toBe(0x80);
    expect(red(-0.5, 0.5, 0.7)).toBeGreaterThan(0x80);
    expect(red(0.5, -0.5, 0.7)).toBeLessThan(0x80);
});

function dotted(a: readonly number[], b: readonly number[]): number {
    return a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
}

function middle({ points }: Facet): [number, number, number] {
    const n = points.length / 3;
    const sum: [number, number, number] = [0, 0, 0];
    points.forEach((v, k) => (sum[(k % 3) as 0 | 1 | 2] += v / n));
    return sum;
}
