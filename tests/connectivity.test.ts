import { describe, expect, it } from "vitest";
import {
    ATTACHMENT_TOLERANCE,
    JOINT_IMPULSE_PER_AREA,
    compileBlueprint,
    components,
    contactWidth,
    joints,
    subDesign,
    type Blueprint,
    type ModuleSpec,
    weldFactor,
} from "../sim/index.js";
import { CORVETTE, FRACTAL, GUNSHIP } from "../scenarios/blueprints.js";

/**
 * The graph that says which modules hold which.
 *
 * Geometry here, and nothing about damage: what breaks a weld is the ship's
 * business and is tested with it. What this pins is that the graph is derived
 * from the layout the way arcs and mass are — a layout cannot claim an
 * attachment its shape does not support — and that it is a graph rather than a
 * tree, which is what makes a ring of structure worth its mass.
 */

function structure(x: number, y: number, length: number, width: number): ModuleSpec {
    return { kind: "structure", x, y, length, width };
}

/** Every fixture here is a ship, so every fixture needs something to fly it. */
function core(x: number, y: number, length: number, width: number): ModuleSpec {
    return { kind: "core", x, y, length, width };
}

/** Three boxes in a row: a wide join to the middle, a narrow one to the tip. */
const CHAIN: Blueprint = {
    name: "Chain",
    modules: [core(0, 0, 10, 4), structure(-10, 0, 10, 4), structure(8, 0, 6, 2)],
};

describe("deriving the joints", () => {
    const design = compileBlueprint(CHAIN);
    const found = joints(design);

    it("joins each module to the one it abuts and no further", () => {
        expect(found.map((j) => [j.a, j.b])).toEqual([
            [0, 1],
            [0, 2],
        ]);
    });

    it("measures the weld across the faces actually in contact", () => {
        // The middle box meets the long one along all 4 m of its end and the tip
        // along only the 2 m the tip is wide.
        expect(found[0]!.width).toBeCloseTo(4, 9);
        expect(found[1]!.width).toBeCloseTo(2, 9);
    });

    it("prices a weld by its section, so the narrow join is the weak one", () => {
        const [a, b] = [design.modules[0]!, design.modules[2]!];
        const thinner = Math.min(a.stats.wallThickness, b.stats.wallThickness);
        const factor = weldFactor(a, b);
        expect(found[1]!.strength).toBeCloseTo(2 * thinner * JOINT_IMPULSE_PER_AREA * factor, 6);
        expect(found[1]!.strength).toBeLessThan(found[0]!.strength);
    });

    it("finds no joint where a turned box touches a face by its corner", () => {
        const base = structure(0, 0, 4, 4);
        for (const angle of [0.1, Math.PI / 4]) {
            const reach = Math.cos(angle) + Math.sin(angle);
            expect(contactWidth(base, { ...structure(2 + reach, 0, 2, 2), angle })).toBe(0);
        }
        expect(contactWidth(base, { ...structure(3, 0, 2, 2), angle: Math.PI / 2 })).toBeCloseTo(2, 9);
    });

    it("weakens a weld along a sliver of face, and to a thin module", () => {
        const strength = (modules: ModuleSpec[]) => joints(compileBlueprint({ name: "Seat", modules }))[0]!.strength;
        const flush = strength([core(0, 0, 4, 4), structure(3, 0, 2, 2)]);
        // A fifth of the face in contact is a fifth of the weld.
        expect(strength([core(0, 0, 4, 4), structure(3, 2.6, 2, 2)])).toBeCloseTo(flush * 0.2, 3);
        // A core a quarter as deep is a quarter as strong, along the same width of face;
        // a core, since it does not take a neighbour's depth.
        const deep = strength([core(0, 0, 2, 2), structure(2, 0, 2, 2)]);
        expect(strength([core(0, 0, 0.5, 2), structure(1.25, 0, 2, 2)])).toBeCloseTo(deep / 4, 3);
    });

    it("counts a module within the attachment tolerance as welded", () => {
        const gap: Blueprint = {
            name: "Gap",
            modules: [core(0, 0, 10, 4), structure(-10 - ATTACHMENT_TOLERANCE * 0.5, 0, 10, 4)],
        };
        expect(joints(compileBlueprint(gap))).toHaveLength(1);
    });

    it("finds no joint at a corner, which joins nothing", () => {
        // Diagonally adjacent to the first box: touching it, across no face.
        const corner: Blueprint = {
            name: "Corner",
            modules: [core(0, 0, 10, 4), structure(-10, 0, 10, 4), structure(-10, 4, 10, 4)],
        };
        const found = joints(compileBlueprint(corner));
        expect(found.some((j) => j.a === 0 && j.b === 2)).toBe(false);
        // Still one ship: the corner piece is welded along the face it shares
        // with the module below it.
        expect(components(compileBlueprint(corner), () => false)).toHaveLength(1);
    });

    it("finds no joint at a corner between turned modules, where rounding leaves a sliver", () => {
        // Turned by whole quarter turns, whose sines and cosines round: measured
        // naively these meet across about 1e-16 m.
        const a: ModuleSpec = { kind: "structure", x: -3.25, y: 2.75, angle: 3 * Math.PI, length: 0.5, width: 0.5 };
        const b: ModuleSpec = { kind: "structure", x: -3.75, y: 3.25, angle: 3.5 * Math.PI, length: 0.5, width: 0.5 };
        expect(contactWidth(a, b)).toBe(0);
    });

    it("finds no joint across a slipway's building face, which what it builds comes out of", () => {
        // Facing +x, its building face at x = 2; its back at x = -2.
        const slipway: ModuleSpec = { kind: "slipway", x: 0, y: 0, angle: 0, length: 4, width: 12 };
        expect(contactWidth(slipway, structure(3, 0, 2, 2))).toBe(0);
        expect(contactWidth(slipway, structure(-3, 0, 2, 2))).toBeCloseTo(2, 9);
        expect(contactWidth(slipway, structure(0, 7, 2, 2))).toBeGreaterThan(1.9);
    });

    it("holds every shipped hull together in one piece", () => {
        for (const blueprint of [CORVETTE, GUNSHIP, FRACTAL]) {
            const hull = compileBlueprint(blueprint);
            expect(components(hull, () => false)).toHaveLength(1);
        }
    });
});

describe("the pieces a hull is in", () => {
    const design = compileBlueprint(CHAIN);

    it("is one piece while every weld holds", () => {
        expect(components(design, () => false)).toEqual([[0, 1, 2]]);
    });

    it("puts the piece holding the first module first", () => {
        const parts = components(design, (j) => j.a === 0 && j.b === 2);
        expect(parts).toEqual([[0, 1], [2]]);
    });

    it("comes apart into separate modules when every weld goes", () => {
        expect(components(design, () => true)).toEqual([[0], [1], [2]]);
    });

    it("survives a cut in a ring, which a tree could not", () => {
        // Four boxes round a square: every part of it has two ways home.
        const ring: Blueprint = {
            name: "Ring",
            modules: [core(-5, 0, 2, 12), structure(5, 0, 2, 12), structure(0, -5, 8, 2), structure(0, 5, 8, 2)],
        };
        const hull = compileBlueprint(ring);
        expect(joints(hull)).toHaveLength(4);
        const cut = joints(hull)[0]!;
        expect(components(hull, (j) => j === cut)).toHaveLength(1);
    });
});

describe("the design a piece makes on its own", () => {
    const design = compileBlueprint(CHAIN);

    it("weighs what its modules weigh, about their own centre of mass", () => {
        const piece = subDesign(design, [0, 2]);
        const mass = design.modules[0]!.stats.mass + design.modules[2]!.stats.mass;
        expect(piece.mass).toBeCloseTo(mass, 9);

        const moment =
            design.modules[0]!.stats.mass * design.modules[0]!.spec.x + design.modules[2]!.stats.mass * design.modules[2]!.spec.x;
        expect(piece.centreOfMassX).toBeCloseTo(moment / mass, 9);
        expect(piece.centreOfMassY).toBeCloseTo(0, 9);

        // Measured about the piece's own centre, so it is less than the whole
        // ship's however the arithmetic is done.
        expect(piece.inertia).toBeLessThan(design.inertia);
    });

    it("keeps each module pointing back at the layout it came from", () => {
        const piece = subDesign(design, [1, 2]);
        expect(piece.modules.map((m) => m.index)).toEqual([design.modules[1]!.index, design.modules[2]!.index]);
    });

    it("works the arcs out against what is left, so a lost obstruction frees a gun", () => {
        const gunship = compileBlueprint(GUNSHIP);
        const whole = gunship.turrets[0]!;
        const alone = subDesign(
            gunship,
            gunship.modules
                .map((_, i) => i)
                .filter(
                    (i) => i === whole.module || gunship.modules[i]!.spec.kind === "structure" || gunship.modules[i]!.spec.kind === "core",
                ),
        );
        const freed = alone.turrets[0]!;
        const span = (turret: typeof whole): number => (turret.mount.leftArc ?? 0) + (turret.mount.rightArc ?? 0);
        expect(span(freed)).toBeGreaterThanOrEqual(span(whole));
    });
});
