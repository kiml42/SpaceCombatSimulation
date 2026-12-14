import { describe, expect, it } from "vitest";
import { compileBlueprint, DamageEffect, DAMAGE_ENERGY_PER_KG, shipFleet, type Fleet } from "../sim/index.js";
import { addCapability, EFFECTS, workingShare } from "../evolution/capability.js";
import { Match, runMatch } from "../evolution/match.js";
import { breakApart } from "../sim/shipBreakup.js";
import { CORVETTE, DINKY, GUNSHIP } from "../scenarios/blueprints.js";
import { TURRET_DINKY } from "./fixtures.js";

/** What a hull can still do, and the two scores read from it. */

describe("capability", () => {
    it("rates an untouched hull by its thrust, firepower and cores", () => {
        const design = compileBlueprint(GUNSHIP);
        const into = new Float64Array(EFFECTS);
        addCapability(into, 0, design, null, -1);
        const thrust = design.modules.reduce((sum, m) => sum + m.stats.thrust, 0);
        expect(into[DamageEffect.Thrust]).toBeCloseTo(thrust);
        expect(into[DamageEffect.FireRate]).toBeGreaterThan(0);
        expect(into[DamageEffect.Control]).toBeGreaterThan(0);
        expect(workingShare(into, into)).toEqual(1);
    });

    it("averages over the effects a hull started with", () => {
        const start = Float64Array.from([10, 0, 4]);
        expect(workingShare(Float64Array.from([5, 0, 4]), start)).toBeCloseTo(0.75);
    });
});

describe("scoring what works", () => {
    it("keeps an untouched ship fully working", () => {
        const result = runMatch([DINKY], { seed: 1, duration: 5 });
        expect(result.scores[0]!.functional).toBeCloseTo(1, 9);
        expect(result.scores[0]!.disabling).toEqual(0);
    });

    it("counts a ship its own engines hurt as hurt, and pays nobody for it", () => {
        const match = new Match([CORVETTE, shipFleet(DINKY)], { seed: 1, duration: 2 });
        const { ships, world, slots } = match.battle;
        const body = world.bodies.indexOf(ships.body(slots[0]!));
        const design = ships.currentStructure(slots[0]!);
        // Spend every engine, as a ship cooking itself would, with no shooter to credit.
        design.modules.forEach((module, m) => {
            if (module.spec.kind === "engine") ships.damage.absorb(body, m, module.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        });
        while (!match.done) match.advance();
        const [hurt, other] = match.result().scores;
        expect(hurt!.functional).toBeLessThan(0.7);
        expect(other!.disabling).toEqual(0);
        expect(hurt!.disabling).toEqual(0);
    });

    it("pays whoever takes an opponent’s function away", () => {
        const result = runMatch([GUNSHIP, TURRET_DINKY], { seed: 11 });
        expect(Math.max(...result.scores.map((score) => score.disabling))).toBeGreaterThan(0.1);
    });

    /**
     * Cuts the port wing and its engines off entrant 0's first ship on its 30th
     * step, and credits entrant 1 with a hit of `energy` on entrant 0's ship `hit`.
     */
    function cutWing(fleet: Fleet, energy: number, hit: number): [ReturnType<Match["result"]>["scores"][number], number] {
        const match = new Match([fleet, shipFleet(DINKY)], { seed: 1, duration: 2 });
        const battle = match.battle;
        const { ships, world, slots, owners } = battle;
        const body = (ship: number) => world.bodies.indexOf(ships.body(ship));
        const mine = slots.filter((_, k) => owners[k] === 0);
        const step = battle.step.bind(battle);
        let n = 0;
        battle.step = () => {
            step();
            if (++n !== 30) return;
            const design = ships.currentStructure(mine[0]!);
            const wing = [4, 5, 6, 7, 8];
            const rest = design.modules.map((_, m) => m).filter((m) => !wing.includes(m));
            breakApart(ships, world, mine[0]!, design, [rest, wing]);
            battle.credit.push(body(slots[owners.indexOf(1)]!), body(mine[hit]!), energy, 0);
        };
        while (!match.done) match.advance();
        const [hurt, other] = match.result().scores;
        return [other!, 1 - hurt!.functional];
    }

    it("pays a small hit that cuts a piece off for all the function the piece took", () => {
        // The Corvette's port wing: two structure plates and three engines.
        const [other, lost] = cutWing(shipFleet(CORVETTE), 1000, 0);
        expect(lost).toBeGreaterThan(0.03);
        // All of the drop, which the match's average holds for only its last three quarters.
        expect(other.disabling).toBeCloseTo(lost / 0.75, 2);
    });

    it("pays nothing for a piece a ship sheds with no hit on it", () => {
        const pair: Fleet = {
            name: "Pair",
            designs: { [CORVETTE.name]: CORVETTE },
            ships: [0, 200].map((y) => ({ design: CORVETTE.name, x: 0, y })),
        };
        const [hitTheOther] = cutWing(pair, 1000, 1);
        expect(hitTheOther.disabling).toBeLessThan(1e-4);
    });
});
