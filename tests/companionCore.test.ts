import { describe, expect, it } from "vitest";
import { duplicatePlacement, removeCopy } from "../editor/edit.js";
import { EditorDocument } from "../editor/document.js";
import { mutate } from "../evolution/mutate.js";
import { Rng } from "../sim/rng.js";
import { makeBattle } from "../scenarios/battle.js";
import {
    blueprintFaults,
    COMPANION_CORE_STAYS,
    DEFAULT_DOCTRINE,
    compileBlueprint,
    expandWithOrigins,
    moduleProblem,
    moduleStats,
    parseBlueprint,
    refitPlan,
    serialiseBlueprint,
    settleIds,
    type Blueprint,
    type ModuleSpec,
} from "../sim/index.js";

const CORE: ModuleSpec = { kind: "core", companion: true, x: 0, y: 0, length: 4, width: 4 };
const engine = (x: number, y: number): ModuleSpec => ({ kind: "engine", x, y, angle: Math.PI, length: 0.5, width: 1 });
const BARE = settleIds({ name: "Bare", modules: [CORE] });
const withModules = (...modules: ModuleSpec[]): Blueprint => settleIds({ ...BARE, modules: [...BARE.modules, ...modules] });

describe("the player's core", () => {
    it("berths one robot, out of the room for its stores", () => {
        const { companion: _, ...plain } = CORE;
        const own = moduleStats(CORE);
        const ordinary = moduleStats(plain);
        expect([own.robots, ordinary.robots]).toEqual([1, 0]);
        expect(own.metal).toBeLessThan(ordinary.metal);
        expect(own.metal).toBeGreaterThan(0);
        expect(own.interior).toBe(ordinary.interior);
    });

    it("must be big enough for the berth", () => {
        expect(moduleProblem({ ...CORE, length: 3 })).toMatch(/too small/);
    });

    it("is written to a file and read back", () => {
        expect(parseBlueprint(serialiseBlueprint(BARE)).modules[0]).toMatchObject({ kind: "core", companion: true });
    });

    it("is one to a ship", () => {
        expect(blueprintFaults(BARE)).toEqual([]);
        const two = withModules({ ...CORE, x: 4 });
        expect(blueprintFaults(two).map((fault) => fault.message)).toEqual([expect.stringMatching(/one of a kind/)]);
    });

    it("cannot be deleted, copied or added in the editor", () => {
        const doc = new EditorDocument(BARE);
        const origin = expandWithOrigins(doc.blueprint).origins[0]!;
        doc.apply(removeCopy(doc.blueprint, origin)!);
        doc.apply(duplicatePlacement(doc.blueprint, origin)!.blueprint);
        doc.apply(withModules({ ...CORE, x: 4 }));
        expect(doc.blueprint).toEqual(BARE);
        doc.apply(withModules(engine(-2.25, 0)));
        expect(doc.blueprint.modules).toHaveLength(2);
    });

    it("cannot be changed or moved in the editor, which says why until the next edit", () => {
        for (const change of [{ length: 5 }, { reinforcement: 2 }, { fuelShare: 0.9 }, { x: 1 }]) {
            const doc = new EditorDocument(BARE);
            const edited = { ...doc.blueprint, modules: [{ ...doc.blueprint.modules[0]!, ...change } as ModuleSpec] };
            expect(refitPlan(BARE, edited)!.refused).toBe(COMPANION_CORE_STAYS);
            doc.apply(edited);
            expect(doc.blueprint).toEqual(BARE);
            expect(doc.refusal).toMatch(/one of a kind/);
            doc.apply(withModules(engine(-2.25, 0)));
            expect(doc.refusal).toBeNull();
        }
    });

    it("is left alone by a change to the ship's doctrine", () => {
        const doc = new EditorDocument(BARE);
        doc.apply({ ...doc.blueprint, doctrine: { ...DEFAULT_DOCTRINE, approach: { ...DEFAULT_DOCTRINE.approach, spinResist: 1 } } });
        expect(doc.refusal).toBeNull();
        expect(doc.blueprint.doctrine?.approach?.spinResist).toBe(1);
    });

    it("breeds only ships with one", () => {
        const rng = new Rng(3);
        let ship = withModules(engine(-2.25, 0));
        for (let k = 0; k < 60; k++) {
            ship = mutate(ship, rng).blueprint;
            expect(expandWithOrigins(ship).modules.filter((spec) => spec.companion === true).length).toBeLessThanOrEqual(1);
            expect(blueprintFaults(ship)).toEqual([]);
        }
    });

    it("is kept by a refit, which its companion builds", () => {
        const battle = makeBattle({ seed: 1, projectiles: 4, beams: 4 }, (ships, world) => ({
            ship: ships.spawn(world, { design: compileBlueprint(BARE), x: 0, y: 0, angle: 0, team: 0 }),
        }));
        const { ships, world } = battle;
        const other = compileBlueprint(settleIds({ name: "Other", modules: [{ ...CORE, fill: 0.2 }] }));
        expect(ships.refit(world, battle.ship, other)).not.toBeNull();
        expect(ships.refit(world, battle.ship, compileBlueprint(withModules(engine(-2.25, 0))))).toBeNull();
        for (let t = 0; t < 120 * 60 && ships.isRefitting(battle.ship); t++) battle.step();
        expect(ships.isRefitting(battle.ship)).toBe(false);
        expect(ships.designs[battle.ship]!.modules).toHaveLength(2);
    });

    it("is not offered as a refit's work", () => {
        const { companion: _, ...plain } = CORE;
        const swapped = settleIds({ name: "Swapped", modules: [plain, engine(-2.25, 0)] });
        expect(refitPlan(withModules(engine(-2.25, 0)), swapped)!.refused).toBe(COMPANION_CORE_STAYS);
    });
});
