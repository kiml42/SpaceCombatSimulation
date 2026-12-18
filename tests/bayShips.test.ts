import { describe, expect, it } from "vitest";
import { blueprintProblems, compileBlueprint, type Blueprint, type ModuleSpec } from "../sim/index.js";
import { makeBattle } from "../scenarios/battle.js";
import { BARE_CORE, DINKY } from "../scenarios/blueprints.js";

/** A fighter bay holding, building and launching a ship that is not a fighter (SCS-378). */

/** A core and a bay facing forward on its bow, holding `craft`. */
function carrier(craft: Blueprint, bay: Partial<ModuleSpec> = {}, more: ModuleSpec[] = []): Blueprint {
    return {
        name: "Carrier",
        modules: [
            { kind: "core", x: 0, y: 0, length: 6, width: 6 },
            { kind: "fighterBay", x: 10, y: 0, angle: 0, length: 14, width: 6, craft: craft.name, ...bay },
            ...more,
        ],
        hangar: { [craft.name]: craft },
    };
}

describe("a fighter bay holding a ship that is not a fighter", () => {
    it("compiles with it, as it would a fighter", () => {
        expect(BARE_CORE.fighter).not.toBe(true);
        expect(blueprintProblems(carrier(BARE_CORE, { docked: 2, keep: 2 }))).toEqual([]);
        expect(compileBlueprint(carrier(BARE_CORE)).bays?.[0]?.design.name).toBe(BARE_CORE.name);
    });

    it("may not hold one that sets out carrying craft of its own", () => {
        const mother: Blueprint = { ...carrier(DINKY, { docked: 1 }), name: "Mother" };
        // In a bay big enough for it, so that is the only problem.
        const outer = carrier(mother, { x: 33, length: 60, width: 40 });
        const problems = blueprintProblems({ ...outer, hangar: { ...outer.hangar, [DINKY.name]: DINKY } });
        expect(problems.some((p) => p.includes("does not fit"))).toBe(false);
        expect(problems.some((p) => p.includes("carrying craft of its own"))).toBe(true);
    });

    it("keeps its doorway clear of everything, thin or not, since such a ship flies in the hull layer", () => {
        const plate: ModuleSpec = { kind: "structure", x: 18, y: 0, length: 2, width: 6 };
        expect(blueprintProblems(carrier(BARE_CORE, {}, [plate])).some((p) => p.includes("doorway"))).toBe(true);
        expect(blueprintProblems(carrier(DINKY, {}, [plate]))).toEqual([]);
    });

    it("lets one out once it is ready, with no fight to go to, and does not take it back", () => {
        const design = compileBlueprint(carrier(BARE_CORE, { docked: 1 }));
        const run = makeBattle({ seed: 5 }, (ships, world) => ({ c: ships.spawn(world, { design, x: 0, y: 0 }) }));
        const { ships } = run;
        expect(ships.stowed[run.c]?.length).toBe(1);
        let out = -1;
        for (let s = 0; s < 30 * 60 && out < 0; s++) {
            run.step();
            for (let f = run.c + 1; f < ships.alive.length; f++) if (ships.alive[f] === 1 && ships.home[f] === run.c) out = f;
        }
        expect(out).toBeGreaterThanOrEqual(0);
        for (let s = 0; s < 30 * 60; s++) run.step();
        expect(ships.stowed[run.c]?.length ?? 0).toBe(0);
    });
});
