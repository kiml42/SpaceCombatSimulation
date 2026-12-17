import { describe, expect, it } from "vitest";
import { compileBlueprint, type Blueprint, type ShipDesign } from "../sim/index.js";
import { makeBattle } from "../scenarios/battle.js";
import { DINKY } from "../scenarios/blueprints.js";
import { stowedMass, tendBays } from "../sim/shipBay.js";
import { ANY_RANGE, QUARRY } from "./fixtures/quarry.js";

/** Fighters flying into a fighter bay through its door, stowed, filled and mended, and let out again (SCS-330). */

const BAY = 3;
const TANK = 1;

/** A core, a big tank and hold, and a bay facing forward on its bow with room for Dinkies. */
function carrierOf(): ShipDesign {
    const blueprint: Blueprint = {
        name: "Carrier",
        modules: [
            { kind: "core", x: 0, y: 0, length: 6, width: 6 },
            { kind: "tank", x: -13, y: 0, length: 20, width: 10 },
            { kind: "hold", x: -13, y: 8, length: 20, width: 6 },
            { kind: "fighterBay", x: 3 + 7, y: 0, angle: 0, length: 14, width: 6 },
        ],
    };
    const design = compileBlueprint(blueprint);
    return compileBlueprint({ ...blueprint, doctrine: { ...design.doctrine, approach: { ...design.doctrine.approach, refuelBelow: 0 } } });
}

/** A Dinky that, once full, sorties for a target however far off. */
function fighterOf(): ShipDesign {
    const doctrine = compileBlueprint(DINKY).doctrine;
    return compileBlueprint({
        ...DINKY,
        doctrine: { ...doctrine, approach: { ...doctrine.approach, refuelBelow: 0.5, sortieRange: ANY_RANGE } },
    });
}

interface Setup {
    /** How much of the fighter's fuel is gone. */
    spent?: number;
    /** Damage to put into each of its modules, J. */
    hurt?: number;
    /** Leave out the far-off quarry, so there is nothing to fight. */
    alone?: boolean;
}

function scene(setup: Setup = {}) {
    return makeBattle({ seed: 3 }, (ships, world) => {
        const c = ships.spawn(world, { design: carrierOf(), x: 0, y: 0, angle: 0.3 });
        const f = ships.spawn(world, { design: fighterOf(), x: 250, y: -150, angle: 0 });
        const b = world.bodies.indexOf(ships.body(f));
        const design = ships.currentStructure(f);
        for (let m = 0; m < design.modules.length; m++) {
            ships.fuel.vent(b, m, ships.fuel.held(b, m) * (setup.spent ?? 0.8));
            if (setup.hurt !== undefined) ships.damage.absorb(b, m, setup.hurt);
        }
        if (setup.alone !== true) ships.spawn(world, { design: QUARRY, x: 0, y: 5000, team: 1 });
        return { c, f };
    });
}

type Run = ReturnType<typeof scene>;
const stowed = (run: Run): number => run.ships.stowed[run.c]?.length ?? 0;
function runUntil(run: Run, done: () => boolean, seconds: number): void {
    for (let s = 0; s < seconds * 60 && !done(); s++) run.step();
}
/** The fighter of the carrier's that is flying, after the one it set out as. */
function relaunched(run: Run): number {
    for (let i = run.f + 1; i < run.ships.alive.length; i++) if (run.ships.alive[i] === 1 && run.ships.home[i] === run.c) return i;
    return -1;
}

describe("a fighter low on fuel, with a bay to go to", () => {
    it("flies in through the door and is stowed, its body gone and its weight in its carrier", () => {
        const run = scene({ alone: true });
        const cb = (): number => run.world.bodies.indexOf(run.ships.body(run.c));
        // Both weighed the step before it was taken in; anything not kept of it, discarded.
        let both = 0;
        let discarded = 0;
        runUntil(
            run,
            () => {
                if (stowed(run) > 0) return true;
                both = run.world.bodies.mass[cb()]! + run.world.bodies.mass[run.world.bodies.indexOf(run.ships.body(run.f))]!;
                discarded = run.ships.discarded;
                return false;
            },
            90,
        );
        expect(stowed(run)).toBe(1);
        expect(run.ships.alive[run.f]).toBe(0);
        const record = run.ships.stowed[run.c]![0]!;
        expect(record.design.name).toBe(DINKY.name);
        // Less what it burned in the step it was taken in.
        expect(run.world.bodies.mass[cb()]! + run.ships.discarded - discarded).toBeCloseTo(both, 1);
        expect(stowedMass(record)).toBeGreaterThan(0);
        expect(run.totalContacts).toBe(0);
    });

    it("is filled from its carrier and let out through the door once there is a fight to go to", () => {
        const run = scene();
        const carrierFuel = (): number => run.ships.fuel.held(run.world.bodies.indexOf(run.ships.body(run.c)), TANK);
        runUntil(run, () => stowed(run) > 0, 90);
        const before = carrierFuel();
        runUntil(run, () => relaunched(run) >= 0, 60);
        const f = relaunched(run);
        expect(f).toBeGreaterThan(-1);
        expect(stowed(run)).toBe(0);
        expect(carrierFuel()).toBeLessThan(before);
        expect(run.ships.serialOf(f)).toBe(run.ships.serialOf(run.f));
        const b = run.world.bodies.indexOf(run.ships.body(f));
        const core = run.ships.currentStructure(f).cores[0]!;
        expect(run.ships.fuel.pieceRoom(b, core)).toBeCloseTo(0, 3);
        expect(run.ships.currentStructure(f).fighter).toBe(true);
    });

    it("stays stowed while there is nothing to fight", () => {
        const run = scene({ alone: true });
        runUntil(run, () => stowed(run) > 0, 90);
        runUntil(run, () => relaunched(run) >= 0, 30);
        expect(relaunched(run)).toBe(-1);
        expect(stowed(run)).toBe(1);
    });

    it("comes out whole, mended in the bay from its carrier's metal", () => {
        const run = scene({ hurt: 2e4 });
        runUntil(run, () => stowed(run) > 0, 90);
        expect(run.ships.stowed[run.c]![0]!.work).toBeGreaterThan(0);
        runUntil(run, () => relaunched(run) >= 0, 120);
        const f = relaunched(run);
        expect(f).toBeGreaterThan(-1);
        const b = run.world.bodies.indexOf(run.ships.body(f));
        const design = run.ships.currentStructure(f);
        for (let m = 0; m < design.modules.length; m++) expect(run.ships.damage.absorbedAt(b, m)).toBe(0);
    });

    it("is lost with its bay", () => {
        const run = scene({ alone: true });
        runUntil(run, () => stowed(run) > 0, 90);
        const cb = run.world.bodies.indexOf(run.ships.body(run.c));
        run.ships.damage.absorb(cb, BAY, 1e12);
        run.step();
        expect(stowed(run)).toBe(0);
    });

    it("comes out part mended, carrying its damage, when its carrier has no metal to mend it with", () => {
        const run = scene({ hurt: 2e4 });
        runUntil(run, () => stowed(run) > 0, 90);
        // Its carrier's metal all gone.
        const cb = run.world.bodies.indexOf(run.ships.body(run.c));
        const carrier = run.ships.currentStructure(run.c);
        for (let m = 0; m < carrier.modules.length; m++) run.ships.metal.setHeld(cb, m, 0);
        runUntil(run, () => relaunched(run) >= 0, 60);
        const f = relaunched(run);
        expect(f).toBeGreaterThan(-1);
        const b = run.world.bodies.indexOf(run.ships.body(f));
        const design = run.ships.currentStructure(f);
        let hurt = 0;
        for (let m = 0; m < design.modules.length; m++) hurt += run.ships.damage.absorbedAt(b, m);
        expect(hurt).toBeGreaterThan(0);
    });

    it("gives its carrier's weight back as the fighter it lets out, to the gram", () => {
        const run = scene({ hurt: 2e4 });
        runUntil(run, () => stowed(run) > 0, 90);
        const cb = (): number => run.world.bodies.indexOf(run.ships.body(run.c));
        let before = 0;
        runUntil(
            run,
            () => {
                if (relaunched(run) >= 0) return true;
                before = run.world.bodies.mass[cb()]!;
                return false;
            },
            120,
        );
        const f = relaunched(run);
        expect(f).toBeGreaterThan(-1);
        const fighter = run.world.bodies.mass[run.world.bodies.indexOf(run.ships.body(f))]!;
        // The step it left in, the bay filled nothing more.
        expect(before - run.world.bodies.mass[cb()]!).toBeCloseTo(fighter, 3);
    });

    it("is discarded with its carrier, as what the carrier lost", () => {
        const run = scene({ alone: true });
        runUntil(run, () => stowed(run) > 0, 90);
        const kg = stowedMass(run.ships.stowed[run.c]![0]!);
        const before = run.ships.discarded;
        run.ships.remove(run.c);
        tendBays(run.ships, run.world);
        expect(stowed(run)).toBe(0);
        expect(run.ships.discarded - before).toBeGreaterThanOrEqual(kg * 0.999);
    });
});
