import { describe, expect, it } from "vitest";
import { NO_BUDGET, craftNames, Rng, type Fleet } from "../sim/index.js";
import { mutate } from "../evolution/mutate.js";
import { fleetFits, mutateFleet, mutateHangar, type FleetMutationLimits, type FleetOperator } from "../evolution/fleetMutate.js";
import { BARE_CORE, DINKY, TORPEDO_BOAT } from "../scenarios/blueprints.js";
import { offspring } from "../evolution/generation.js";
import { SHIPYARD } from "../scenarios/shipyard.js";
import { FACTORY } from "../scenarios/carrier.js";
import { addShip, emptyFleet } from "../editor/fleetEdit.js";

/** Evolution breeding fighter bays and slipways and the craft they keep. */

const LIMITS = { radius: 500, maxShips: 24, budget: NO_BUDGET };

/** Limits that make only the one change: a design, every ship's move, or one change to what the fleet is made of. */
function only(change: FleetOperator | "design" | "move"): Partial<FleetMutationLimits> {
    const operators = { add: 0, remove: 0, fork: 0, merge: 0, swap: 0, craft: 0, steal: 0, spread: 0, scale: 0, chimera: 0, graft: 0 };
    if (change === "design") return { design: 1, move: 0, change: 0, operators };
    if (change === "move") return { design: 0, move: 1, change: 0, operators };
    operators[change] = 1;
    return { design: 0, move: 0, change: 1, operators };
}

/** A Factory alone: its Dinky is only kept by its bay, and flown by no ship. */
function factoryFleet(): Fleet {
    return addShip(emptyFleet("Factory"), FACTORY, 0, 0);
}

describe("a fighter bay bred", () => {
    it("has how many it keeps nudged, never below none", () => {
        let nudged = 0;
        for (let seed = 1; seed <= 300 && nudged === 0; seed++) {
            const child = mutate(FACTORY, new Rng(seed));
            if (!child.edits.some((edit) => /fighterBay: keeps/.test(edit))) continue;
            nudged++;
            for (const m of child.blueprint.modules)
                if ("kind" in m && m.kind === "fighterBay") expect(m.keep ?? 0).toBeGreaterThanOrEqual(0);
        }
        expect(nudged).toBeGreaterThan(0);
    });
});

describe("a ship bred on its own", () => {
    it("breeds the craft its bay builds, under the name the bay knows it by", () => {
        let bred = false;
        for (let seed = 1; seed <= 20 && !bred; seed++) {
            const child = offspring(TORPEDO_BOAT, new Rng(seed), {});
            const blueprint = child.entrant as typeof TORPEDO_BOAT;
            bred = child.edits.some((edit) => edit.startsWith("KKV:"));
            expect(Object.keys(blueprint.hangar ?? {}).length).toBe(Object.keys(TORPEDO_BOAT.hangar!).length);
            for (const [name, craft] of Object.entries(blueprint.hangar!)) expect(craft.name).toBe(name);
            for (const craft of craftNames(blueprint)) expect(blueprint.hangar![craft]).toBeDefined();
        }
        expect(bred).toBe(true);
    });

    it("drifts its craft's name now and then, the bays renamed with it", () => {
        let renamed = false;
        for (let seed = 1; seed <= 50 && !renamed; seed++) {
            const { blueprint, edits } = mutateHangar(TORPEDO_BOAT, new Rng(seed), { rename: 1 }, 1);
            const to = edits.find((edit) => edit.startsWith("KKV renamed "))?.slice("KKV renamed ".length);
            if (to === undefined) continue;
            renamed = true;
            expect(Object.keys(blueprint.hangar!)).toEqual([to]);
            expect(craftNames(blueprint)).toContain(to);
            expect(craftNames(blueprint)).not.toContain("KKV");
        }
        expect(renamed).toBe(true);
    });

    it("leaves its craft alone when told to, and a ship with none as it was", () => {
        expect(mutateHangar(TORPEDO_BOAT, new Rng(1), {}, 0).edits).toEqual([]);
        expect(mutateHangar(DINKY, new Rng(1), {}).blueprint).toBe(DINKY);
    });
});

describe("a fleet bred with a carrier in it", () => {
    it("breeds a fighter only a bay keeps", () => {
        let bred = false;
        for (let seed = 1; seed <= 100 && !bred; seed++) {
            const child = mutateFleet(factoryFleet(), new Rng(seed), { ...LIMITS, ...only("design") });
            bred = child.edits.some((edit) => edit.startsWith("Dinky:"));
            expect(fleetFits(child.fleet, LIMITS)).toBe(true);
        }
        expect(bred).toBe(true);
    });

    it("drifts a design's name now and then, every ship, bay and slipway following it", () => {
        let renamed = 0;
        for (let seed = 1; seed <= 50; seed++) {
            const child = mutateFleet(factoryFleet(), new Rng(seed), { ...LIMITS, ...only("design"), ship: { rename: 1 } });
            if (!child.edits.some((edit) => /^[^:]+ renamed /.test(edit))) continue;
            renamed++;
            const { designs, ships } = child.fleet;
            for (const [name, design] of Object.entries(designs)) expect(design.name).toBe(name);
            for (const entry of ships) if ("design" in entry) expect(designs[entry.design]).toBeDefined();
            for (const design of Object.values(designs)) for (const craft of craftNames(design)) expect(designs[craft]).toBeDefined();
            expect(fleetFits(child.fleet, LIMITS)).toBe(true);
        }
        expect(renamed).toBeGreaterThan(0);
    });

    it("points a bay at another fighter, a copy of its own, or a new bare core, each fit to fight", () => {
        const seen = new Set<string>();
        const fleet = addShip(factoryFleet(), { ...DINKY, name: "Gnat" }, 60, 0);
        for (let seed = 1; seed <= 60; seed++) {
            const child = mutateFleet(fleet, new Rng(seed), { ...LIMITS, ...only("craft") });
            if (child.edits.length === 0) continue;
            expect(fleetFits(child.fleet, LIMITS)).toBe(true);
            const to = craftNames(child.fleet.designs["Factory"]!)[0]!;
            expect(child.fleet.designs[to]?.fighter).toBe(true);
            seen.add(to === "Gnat" ? "other" : to.startsWith("Dinky") ? "copy" : to.startsWith("Fighter") ? "new" : to);
        }
        expect([...seen].sort()).toEqual(["copy", "new", "other"]);
    });

    it("points a slipway at another ship, a copy of its own, or a new bare core, each fit to fight", () => {
        const seen = new Set<string>();
        const fleet = addShip(addShip(emptyFleet("Yard"), SHIPYARD, 0, 0), BARE_CORE, 80, 0);
        for (let seed = 1; seed <= 60; seed++) {
            const child = mutateFleet(fleet, new Rng(seed), { ...LIMITS, ...only("craft") });
            if (child.edits.length === 0) continue;
            expect(fleetFits(child.fleet, LIMITS)).toBe(true);
            const to = craftNames(child.fleet.designs["Shipyard"]!)[0]!;
            expect(child.fleet.designs[to]?.fighter).not.toBe(true);
            seen.add(to === BARE_CORE.name ? "other" : to.startsWith("Scavenger") ? "copy" : to.startsWith("Ship") ? "new" : to);
        }
        expect([...seen].sort()).toEqual(["copy", "new", "other"]);
    });

    it("leaves a fleet with no bay or slipway as it would have bred it", () => {
        const fleet: Fleet = { name: "F", designs: { Dinky: DINKY }, ships: [{ design: "Dinky", x: 0, y: 0 }] };
        const plain = mutateFleet(fleet, new Rng(3));
        const without = mutateFleet(fleet, new Rng(3), {
            operators: {
                add: 1,
                remove: 1,
                fork: 0.5,
                merge: 0.5,
                swap: 0.5,
                craft: 0,
                steal: 0,
                spread: 0.5,
                scale: 0.5,
                chimera: 0.5,
                graft: 0.5,
            },
        });
        expect(JSON.stringify(plain)).toEqual(JSON.stringify(without));
    });
});
