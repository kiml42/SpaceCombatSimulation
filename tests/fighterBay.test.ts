import { describe, expect, it } from "vitest";
import {
    bayHolds,
    blueprintProblems,
    compileBlueprint,
    fighterBarred,
    footprintOf,
    inWeaponsLayer,
    moduleStats,
    parseBlueprint,
    PAD_MASS_PER_AREA,
    serialiseBlueprint,
    weldBox,
    type Blueprint,
    type ModuleSpec,
} from "../sim/index.js";
import { DINKY } from "../scenarios/blueprints.js";

/** Fighter bays: a hangar in the hull, entered through a door at its edge (SCS-330). */

const BAY = 2;

/** A core, a hold, and a fighter bay facing forward that holds Dinkies. */
function carrier(bay: Partial<ModuleSpec> = {}, more: ModuleSpec[] = []): Blueprint {
    return {
        name: "Carrier",
        modules: [
            { kind: "core", x: 0, y: 0, length: 4, width: 4 },
            { kind: "hold", x: -4, y: 0, length: 4, width: 6 },
            { kind: "fighterBay", x: 12, y: 0, angle: 0, length: 20, width: 8, craft: DINKY.name, ...bay },
            ...more,
        ],
        hangar: { [DINKY.name]: DINKY },
    };
}

describe("a fighter bay", () => {
    it("is always thick, standing in the weapons layer", () => {
        const spec: ModuleSpec = { kind: "fighterBay", x: 0, y: 0, length: 20, width: 8 };
        expect(inWeaponsLayer(spec)).toBe(true);
    });

    it("must be more than a deck across both ways", () => {
        const problems = blueprintProblems(carrier({ width: 3 }));
        expect(problems.some((p) => p.includes("more than a deck"))).toBe(true);
    });

    it("weighs more than a pad of the same floor", () => {
        const spec: ModuleSpec = { kind: "fighterBay", x: 0, y: 0, length: 20, width: 8 };
        expect(moduleStats(spec).mass).toBeGreaterThan(moduleStats({ ...spec, kind: "pad" }).mass + PAD_MASS_PER_AREA * 20 * 8);
    });

    it("leaves its door out of what welds", () => {
        const spec: ModuleSpec = { kind: "fighterBay", x: 0, y: 0, angle: 0, length: 20, width: 8 };
        const box = weldBox(spec);
        expect(box.x + box.length / 2).toBeLessThan(10);
        expect(box.x - box.length / 2).toBeCloseTo(-10, 9);
    });

    it("holds as many as fit in lanes across its door and rows down its depth", () => {
        const dinky = compileBlueprint(DINKY);
        const box = footprintOf(dinky);
        const long = box.maxX - box.minX;
        const wide = box.maxY - box.minY;
        const spec: ModuleSpec = { kind: "fighterBay", x: 0, y: 0, length: long * 3.5, width: wide * 2.5 };
        expect(bayHolds(dinky, spec)).toBe(6);
        expect(bayHolds(dinky, { ...spec, width: wide * 0.9 })).toBe(0);
    });

    it("compiles with what it holds, sets out with and keeps", () => {
        const design = compileBlueprint(carrier({ docked: 2, keep: 3 }));
        const order = design.bays?.[0];
        expect(order?.bay).toBe(BAY);
        expect(order?.design.name).toBe(DINKY.name);
        expect(order?.docked).toBe(2);
        expect(order?.keep).toBe(3);
        expect(order?.holds).toBe(bayHolds(order!.design, design.modules[BAY]!.spec));
    });

    it("is a problem when its fighter does not fit", () => {
        const problems = blueprintProblems(carrier({ width: 4, length: 4 }));
        expect(problems.some((p) => p.includes("does not fit"))).toBe(true);
    });

    it("is a problem setting out with more than it holds", () => {
        const holds = compileBlueprint(carrier()).bays![0]!.holds;
        expect(blueprintProblems(carrier({ docked: holds })).length).toBe(0);
        expect(blueprintProblems(carrier({ docked: holds + 1 })).some((p) => p.includes("set out stowed"))).toBe(true);
    });

    it("is a problem with anything in its doorway", () => {
        const blocked = carrier({}, [{ kind: "structure", x: 23, y: 0, length: 2, width: 2 }]);
        expect(blueprintProblems(blocked).some((p) => p.includes("doorway"))).toBe(true);
    });

    it("is no part a fighter may carry", () => {
        expect(fighterBarred("fighterBay")).toContain("cannot carry a fighter bay");
    });

    it("keeps how many set out stowed through a file", () => {
        const back = parseBlueprint(serialiseBlueprint(carrier({ docked: 3 })));
        const bay = back.modules[BAY] as ModuleSpec;
        expect(bay.docked).toBe(3);
        expect(bay.kind).toBe("fighterBay");
    });
});
