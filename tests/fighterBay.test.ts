import { describe, expect, it } from "vitest";
import {
    BAY_CLEARANCE,
    BAY_WALL_SHARE,
    bayInside,
    bayNoseOut,
    bayHolds,
    bayDoorway,
    bayDoorLeaves,
    bayLayout,
    baySlotsFor,
    CATAPULT_PRESSURE,
    catapultSpeed,
    catapultCharge,
    CATAPULT_EFFICIENCY,
    CATAPULT_DENSITY,
    CATAPULT_RAIL_DEPTH,
    BAY_WORKSHOP_MASS_PER_VOLUME,
    blueprintProblems,
    compileBlueprint,
    expandBlueprint,
    fighterBarred,
    moduleProblem,
    refitModule,
    stowWithin,
    DECK_HEIGHT,
    footprintOf,
    inWeaponsLayer,
    moduleStats,
    parseBlueprint,
    PAD_MASS_PER_AREA,
    serialiseBlueprint,
    weldBox,
    depthBox,
    type Blueprint,
    type ModuleSpec,
} from "../sim/index.js";
import { CORVETTE, DINKY } from "../scenarios/blueprints.js";
import { DEFAULT_KINDS, mutate } from "../evolution/mutate.js";
import { Rng } from "../sim/rng.js";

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

    it("welds across its door, but lends what is welded there none of its depth", () => {
        const spec: ModuleSpec = { kind: "fighterBay", x: 0, y: 0, angle: 0, length: 20, width: 8 };
        expect(weldBox(spec).length).toBeCloseTo(20, 9);
        const box = depthBox(spec);
        expect(box.x + box.length / 2).toBeLessThan(10);
        expect(box.x - box.length / 2).toBeCloseTo(-10, 9);
    });

    /** A bay whose inside is `depth` deep and `across` wide. */
    function bayInsideOf(depth: number, across: number): ModuleSpec {
        let wall = 0;
        // Its door is as thick as half a wall.
        for (let k = 0; k < 50; k++) wall = Math.min(depth + 1.5 * wall, across + 2 * wall) * BAY_WALL_SHARE;
        return { kind: "fighterBay", x: 0, y: 0, angle: 0, length: depth + 1.5 * wall, width: across + 2 * wall };
    }

    it("holds as many as fit inside its walls in lanes across its door and rows down its depth", () => {
        const dinky = compileBlueprint(DINKY);
        const box = footprintOf(dinky);
        const long = box.maxX - box.minX;
        const wide = box.maxY - box.minY;
        const spec = { ...bayInsideOf(long * 3 + 2 * BAY_CLEARANCE, wide * 2 + 2 * BAY_CLEARANCE), catapult: 0 };
        expect(bayInside(spec).depth).toBeCloseTo(long * 3 + 2 * BAY_CLEARANCE, 9);
        expect(bayLayout(box, spec)?.most).toBe(6);
        expect(bayHolds(dinky, { ...spec, slots: 6 })).toBe(6);
        expect(bayNoseOut(box, spec)).toBe(true);
        // Nothing left to spare: too tight to fly in.
        expect(bayLayout(box, { ...bayInsideOf(long * 3 + 2 * BAY_CLEARANCE, wide * 2), catapult: 0 })?.most).toBe(3);
    });

    it("holds them across it where it is too shallow for them nose to the door", () => {
        const dinky = compileBlueprint(DINKY);
        const box = footprintOf(dinky);
        const long = box.maxX - box.minX;
        const wide = box.maxY - box.minY;
        const spec = { ...bayInsideOf(wide * 2 + 2 * BAY_CLEARANCE, long + 2 * BAY_CLEARANCE), catapult: 0 };
        expect(long).toBeGreaterThan(bayInside(spec).depth);
        expect(bayLayout(box, spec)?.most).toBe(2);
        expect(bayNoseOut(box, spec)).toBe(false);
        expect(bayHolds(dinky, bayInsideOf(wide * 0.9, wide * 0.9))).toBe(0);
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
        expect(blueprintProblems(carrier({ slots: 2, docked: 2 })).length).toBe(0);
        expect(blueprintProblems(carrier({ slots: 2, docked: 3 })).some((p) => p.includes("set out stowed"))).toBe(true);
    });

    it("has as many slots as fit, unless it says, whatever it sets out with or keeps", () => {
        const most = compileBlueprint(carrier()).bays![0]!.layout.most;
        expect(compileBlueprint(carrier()).bays![0]!.holds).toBe(most);
        expect(compileBlueprint(carrier({ docked: 1, keep: 1 })).bays![0]!.holds).toBe(most);
        expect(compileBlueprint(carrier({ slots: 4, docked: 2, keep: 1 })).bays![0]!.holds).toBe(4);
    });

    it("is a problem with more slots than fit beside its catapult", () => {
        const most = compileBlueprint(carrier()).bays![0]!.layout.most;
        expect(blueprintProblems(carrier({ slots: most })).length).toBe(0);
        expect(blueprintProblems(carrier({ slots: most + 1 })).some((p) => p.includes("beside a catapult"))).toBe(true);
    });

    it("gives what its slots and catapult leave to its workshop", () => {
        const one = compileBlueprint(carrier({ slots: 1, catapult: 0 })).bays![0]!;
        const four = compileBlueprint(carrier({ slots: 4, catapult: 0 })).bays![0]!;
        expect(four.workshop).toBeLessThan(one.workshop);
        const long = compileBlueprint(carrier({ slots: 1, catapult: 1 })).bays![0]!;
        expect(long.workshop).toBeLessThan(one.workshop);
    });

    it("weighs its workshop and its catapult's rail, and nothing for its empty slots and runway", () => {
        const design = compileBlueprint(carrier({ slots: 3, catapult: 0.5 }));
        const order = design.bays![0]!;
        const stats = design.modules[BAY]!.stats;
        const { empty, rail } = order.layout.volumes;
        expect(order.workshop).toBeCloseTo(stats.interior - empty - rail, 6);
        expect(rail).toBeCloseTo(order.layout.runway * CATAPULT_RAIL_DEPTH * Math.min(order.layout.long, order.layout.wide), 9);
        expect(stats.fittingMass).toBeCloseTo(order.workshop * BAY_WORKSHOP_MASS_PER_VOLUME + rail * CATAPULT_DENSITY, 6);
        // More slots, less workshop: lighter.
        const more = compileBlueprint(carrier({ slots: 5, catapult: 0.5 }));
        expect(more.modules[BAY]!.stats.mass).toBeLessThan(stats.mass);
    });

    it("launches faster the further its catapult reaches, at the cost of slots", () => {
        const short = compileBlueprint(carrier({ catapult: 0 })).bays![0]!.layout;
        const long = compileBlueprint(carrier({ catapult: 1 })).bays![0]!.layout;
        // The shortest pushes over half a fighter's length.
        expect(short.runway).toBeCloseTo(short.long, 9);
        expect(short.stroke).toBeCloseTo(short.long / 2, 9);
        expect(long.runway).toBeCloseTo(bayInside(compileBlueprint(carrier()).modules[BAY]!.spec).depth - BAY_CLEARANCE, 9);
        expect(long.stroke).toBeGreaterThan(short.stroke);
        expect(long.most).toBeLessThan(short.most);
    });

    it("pushes with a force by the catapult's area, so a lighter fighter leaves faster, for the charge it is given", () => {
        const layout = compileBlueprint(carrier({ catapult: 1 })).bays![0]!.layout;
        expect(layout.force).toBeCloseTo(CATAPULT_PRESSURE * layout.long * Math.min(layout.long, layout.wide), 6);
        const heavy = catapultSpeed(layout.force, layout.stroke, 4000);
        const light = catapultSpeed(layout.force, layout.stroke, 1000);
        expect(light).toBeCloseTo(2 * heavy, 9);
        expect(catapultCharge(4000, heavy)).toBeCloseTo((0.5 * 4000 * heavy * heavy) / CATAPULT_EFFICIENCY, 6);
        // The same work either way: force by stroke, over the efficiency.
        expect(catapultCharge(1000, light)).toBeCloseTo(catapultCharge(4000, heavy), 6);
    });

    it("takes a slot for a smaller fighter, and as many as a bigger one covers", () => {
        const spec: ModuleSpec = { kind: "fighterBay", x: 0, y: 0, angle: 0, length: 20, width: 8 };
        const layout = bayLayout({ minX: -2, maxX: 2, minY: -1, maxY: 1 }, spec)!;
        expect(baySlotsFor({ minX: -1, maxX: 1, minY: -0.5, maxY: 0.5 }, layout, spec)).toBe(1);
        expect(baySlotsFor({ minX: -1, maxX: 1, minY: -2, maxY: 2 }, layout, spec)).toBe(1);
        expect(baySlotsFor({ minX: -3, maxX: 3, minY: -1, maxY: 1 }, layout, spec)).toBe(2);
        expect(baySlotsFor({ minX: -20, maxX: 20, minY: -1, maxY: 1 }, layout, spec)).toBe(0);
    });

    it("is a problem with anything standing up into the weapons layer in its doorway", () => {
        const blocked = carrier({}, [{ kind: "structure", x: 24, y: 0, length: 4, width: 4, thick: true }]);
        expect(blueprintProblems(blocked).some((p) => p.includes("doorway"))).toBe(true);
    });

    it("lets a thin module lie in its doorway, which its fighters fly over", () => {
        const plated = carrier({}, [{ kind: "structure", x: 23, y: 0, length: 2, width: 8 }]);
        expect(blueprintProblems(plated)).toEqual([]);
    });

    it("keeps its doorway clear as far out as its leaves stand open, past a short fighter", () => {
        const spec: ModuleSpec = { kind: "fighterBay", x: 0, y: 0, angle: 0, length: 20, width: 20 };
        const tiny = compileBlueprint({ name: "Tiny", fighter: true, modules: [{ kind: "core", x: 0, y: 0, length: 1, width: 1 }] });
        expect(bayDoorway(spec, tiny).length).toBeCloseTo(bayDoorLeaves(spec, 1, new Float64Array(17))[16]!, 9);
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

    it("sets out no more stowed than it holds of a fighter it is pointed at", () => {
        const bay: ModuleSpec = { kind: "fighterBay", x: 0, y: 0, length: 20, width: 8, craft: DINKY.name, docked: 40, slots: 40 };
        stowWithin(bay, DINKY);
        expect(bay.slots).toBe(bayLayout(footprintOf(compileBlueprint(DINKY)), bay)!.most);
        expect(bay.docked).toBe(bay.slots);
    });

    it("says whether a pad sets out with one, and a bay how many, refitted either way", () => {
        const bay: ModuleSpec = { kind: "fighterBay", x: 0, y: 0, length: 20, width: 8, docked: 2 };
        expect(refitModule(bay, "pad").docked).toBe(true);
        expect(refitModule({ ...bay, kind: "pad", docked: true }, "fighterBay").docked).toBe(1);
    });

    it("cannot be built on a slipway while it sets out with fighters stowed", () => {
        const yard: Blueprint = {
            name: "Yard",
            modules: [
                { kind: "core", x: 0, y: 0, length: 4, width: 4 },
                { kind: "slipway", x: 22, y: 0, angle: 0, length: 40, width: 30, craft: "Carrier" },
            ],
            hangar: { Carrier: carrier({ docked: 1 }), [DINKY.name]: DINKY },
        };
        expect(blueprintProblems(yard).some((p) => p.includes("sets out with fighters docked"))).toBe(true);
    });

    it("is added by evolution big enough to be a bay, its door facing away from the hull, and never split", () => {
        const kinds = Object.fromEntries(Object.keys(DEFAULT_KINDS).map((k) => [k, k === "fighterBay" ? 1 : 0])) as typeof DEFAULT_KINDS;
        const rng = new Rng(7);
        let added = 0;
        for (let i = 0; i < 300 && added < 5; i++) {
            const child = mutate(CORVETTE, rng, { structural: 1, kinds });
            // As it was added: not turned or moved by another edit of the same child.
            if (!child.edits.some((edit) => /a fighterBay added/.test(edit))) continue;
            if (child.edits.filter((edit) => /fighterBay/.test(edit)).length > 1) continue;
            added++;
            expect(child.edits.some((edit) => /fighterBay: split/.test(edit))).toBe(false);
            const modules = expandBlueprint(child.blueprint);
            for (const bay of modules.filter((m) => m.kind === "fighterBay")) {
                expect(moduleProblem(bay)).toBeNull();
                expect(Math.min(bay.length, bay.width)).toBeGreaterThan(DECK_HEIGHT);
                // What it is bolted to is behind it, not in front of its door.
                const a = bay.angle ?? 0;
                const at = (d: number) => ({ x: bay.x + d * Math.cos(a), y: bay.y + d * Math.sin(a) });
                const inside = (p: { x: number; y: number }) =>
                    modules.some((m) => {
                        if (m === bay) return false;
                        const c = Math.cos(m.angle ?? 0);
                        const sn = Math.sin(m.angle ?? 0);
                        const dx = p.x - m.x;
                        const dy = p.y - m.y;
                        return Math.abs(dx * c + dy * sn) <= m.length / 2 && Math.abs(-dx * sn + dy * c) <= m.width / 2;
                    });
                expect(inside(at(-bay.length / 2 - 0.05))).toBe(true);
                expect(inside(at(bay.length / 2 + 0.05))).toBe(false);
            }
        }
        expect(added).toBeGreaterThan(0);
    });
});
