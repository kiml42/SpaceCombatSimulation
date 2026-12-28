import { describe, expect, it } from "vitest";
import { bayDoor, bayInside, bayWall, compileBlueprint, footprintOf, type Blueprint, type ShipDesign } from "../sim/index.js";
import { makeBattle } from "../scenarios/battle.js";
import { DINKY } from "../scenarios/blueprints.js";
import { give } from "../scenarios/commands.js";
import { enterBay, stowedMass, tendBays } from "../sim/shipBay.js";
import { ANY_RANGE, QUARRY } from "./fixtures/quarry.js";

/** Fighters flying into a fighter bay through its door, stowed, filled and mended, and let out again (SCS-330). */

const BAY = 3;
const TANK = 1;

/** A core, a big tank and hold, and a bay facing forward on its bow with room for Dinkies, `bay` deep and `door` wide. */
function carrierOf(bay = 14, door = 6): ShipDesign {
    const blueprint: Blueprint = {
        name: "Carrier",
        modules: [
            { kind: "core", x: 0, y: 0, length: 6, width: 6 },
            { kind: "tank", x: -13, y: 0, length: 20, width: 10 },
            { kind: "hold", x: -13, y: 8, length: 20, width: 6 },
            { kind: "fighterBay", x: 3 + bay / 2, y: 0, angle: 0, length: bay, width: door },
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
    /** The bay's depth and door, where not the default's. */
    bay?: number;
    door?: number;
}

function scene(setup: Setup = {}) {
    return makeBattle({ seed: 3 }, (ships, world) => {
        const c = ships.spawn(world, { design: carrierOf(setup.bay, setup.door), x: 0, y: 0, angle: 0.3 });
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
/**
 * How fighter `f` lies in its carrier's bay: whether the whole of it is inside the
 * bay's walls, and its heading against the way out of the door.
 */
function inBay(run: Run, f: number): { inside: boolean; turned: number } {
    const bodies = run.world.bodies;
    const cb = bodies.indexOf(run.ships.body(run.c));
    const b = bodies.indexOf(run.ships.body(f));
    const module = run.ships.designs[run.c]!.modules[BAY]!;
    const room = bayInside(module.spec);
    const angle = bodies.angle[cb]!;
    const out = angle + (module.spec.angle ?? 0);
    // Between the back wall and the door.
    const forward = (bayWall(module.spec) - bayDoor(module.spec)) / 2;
    const x = bodies.x[cb]! + module.x * Math.cos(angle) - module.y * Math.sin(angle) + Math.cos(out) * forward;
    const y = bodies.y[cb]! + module.x * Math.sin(angle) + module.y * Math.cos(angle) + Math.sin(out) * forward;
    const box = footprintOf(run.ships.hullDesign[b]!);
    let inside = true;
    for (const [px, py] of [
        [box.minX, box.minY],
        [box.minX, box.maxY],
        [box.maxX, box.minY],
        [box.maxX, box.maxY],
    ] as const) {
        const rx = bodies.x[b]! + px * Math.cos(bodies.angle[b]!) - py * Math.sin(bodies.angle[b]!) - x;
        const ry = bodies.y[b]! + px * Math.sin(bodies.angle[b]!) + py * Math.cos(bodies.angle[b]!) - y;
        const along = rx * Math.cos(out) + ry * Math.sin(out);
        const across = -rx * Math.sin(out) + ry * Math.cos(out);
        if (Math.abs(along) > room.depth / 2 + 0.05 || Math.abs(across) > room.across / 2 + 0.05) inside = false;
    }
    return { inside, turned: Math.atan2(Math.sin(bodies.angle[b]! - out), Math.cos(bodies.angle[b]! - out)) };
}

/** Run until the fighter is stowed, saying whether it lay wholly inside the bay the step before. */
function stowing(run: Run, seconds: number): boolean {
    let inside = false;
    for (let s = 0; s < seconds * 60 && stowed(run) === 0; s++) {
        inside = inBay(run, run.f).inside;
        run.step();
    }
    return inside;
}

/** The fighter of the carrier's that is flying, after the one it set out as. */
function relaunched(run: Run): number {
    for (let i = run.f + 1; i < run.ships.alive.length; i++) if (run.ships.alive[i] === 1 && run.ships.home[i] === run.c) return i;
    return -1;
}

describe("a fighter launched by a carrier told to hold its fire", () => {
    it("holds its own", () => {
        const run = scene();
        runUntil(run, () => stowed(run) > 0, 90);
        give(run, { kind: "holdFire", ships: [run.c], on: true });
        runUntil(run, () => relaunched(run) >= 0, 120);
        expect(relaunched(run)).toBeGreaterThan(run.f);
        expect(run.ships.holdingFire[relaunched(run)]).toBe(1);
    });
});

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

    it("is taken in only once the whole of it is inside the bay's walls", () => {
        const run = scene({ alone: true });
        expect(stowing(run, 90)).toBe(true);
        expect(stowed(run)).toBe(1);
    });

    it("turns nose or tail to the door to go in where it fits no other way", () => {
        const box = footprintOf(compileBlueprint(DINKY));
        // Room across the door for it nose first, not for it turned.
        const run = scene({ alone: true, door: (box.maxY - box.minY) * 2.5 });
        let turned = NaN;
        for (let s = 0; s < 90 * 60 && stowed(run) === 0; s++) {
            const lies = inBay(run, run.f);
            if (lies.inside) turned = lies.turned;
            run.step();
        }
        expect(stowed(run)).toBe(1);
        // Square to the door, one way round or the other.
        expect(Math.abs(Math.sin(turned))).toBeLessThan(0.05);
    });

    it("leaves from inside the bay, nose first out of the door", () => {
        const run = scene();
        runUntil(run, () => stowed(run) > 0, 90);
        runUntil(run, () => relaunched(run) >= 0, 60);
        const f = relaunched(run);
        expect(f).toBeGreaterThan(-1);
        const lies = inBay(run, f);
        expect(lies.inside).toBe(true);
        expect(lies.turned).toBeCloseTo(0, 6);
    });

    it("goes in and out across a bay too shallow for it nose first", () => {
        const box = footprintOf(compileBlueprint(DINKY));
        // Deep enough for it across, not nose first.
        const depth = box.maxX - box.minX - 0.2;
        const run = scene({ bay: depth, door: (box.maxX - box.minX) * 1.6 });
        expect(stowing(run, 90)).toBe(true);
        expect(stowed(run)).toBe(1);
        runUntil(run, () => relaunched(run) >= 0, 60);
        const f = relaunched(run);
        expect(f).toBeGreaterThan(-1);
        const lies = inBay(run, f);
        expect(lies.inside).toBe(true);
        expect(Math.abs(lies.turned)).toBeCloseTo(Math.PI / 2, 6);
    });
});

describe("a fighter behind its bay, in line with its axis", () => {
    it("flies round to the door rather than counting itself through it (SCS-379)", () => {
        const angle = 0.3;
        const run = makeBattle({ seed: 3 }, (ships, world) => {
            const c = ships.spawn(world, { design: carrierOf(), x: 0, y: 0, angle });
            const f = ships.spawn(world, { design: fighterOf(), x: -100, y: 0, angle });
            return { c, f };
        });
        const bodies = run.world.bodies;
        const b = bodies.indexOf(run.ships.body(run.f));
        const tb = bodies.indexOf(run.ships.body(run.c));
        // 60 m behind the bay's middle, on its axis: well past its back wall.
        const module = run.ships.designs[run.c]!.modules[BAY]!;
        const behind = module.x - 60;
        bodies.x[b] = bodies.x[tb]! + behind * Math.cos(angle) - module.y * Math.sin(angle);
        bodies.y[b] = bodies.y[tb]! + behind * Math.sin(angle) + module.y * Math.cos(angle);
        run.ships.viaX[run.f] = NaN;
        enterBay(run.ships, 1 / 60, bodies, run.f, b, tb, BAY);
        // Only the way round to the door sets where it makes for first.
        expect(Number.isNaN(run.ships.viaX[run.f])).toBe(false);
    });
});
