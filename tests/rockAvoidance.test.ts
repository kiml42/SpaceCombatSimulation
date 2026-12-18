import { expect, it } from "vitest";
import { asteroidBlueprint, compileBlueprint, DEFAULT_DOCTRINE, math, NEUTRAL_TEAM, type Blueprint } from "../sim/index.js";
import { Rng } from "../sim/rng.js";
import { makeBattle } from "../scenarios/battle.js";
import { RIVAL_WELLS } from "../scenarios/rivalMines.js";
import { DINKY, GUNSHIP } from "../scenarios/blueprints.js";
import { ANY_RANGE, QUARRY } from "./fixtures/quarry.js";
import { effectiveOrder } from "../sim/shipOrders.js";

it("keeps a fighter off a rock between it and its target, timed by when it would touch the rock, not pass its middle", () => {
    const run = makeBattle({ seed: 1, wells: [RIVAL_WELLS[0]!] }, (ships, world, wells) => {
        const rock = asteroidBlueprint("A", { radius: 250, kernel: true, ore: 0.35, ice: 0.25 }, new Rng(5));
        ships.spawn(world, { design: compileBlueprint(rock), rides: wells[0]!, team: NEUTRAL_TEAM });
        const fighter = ships.spawn(world, { design: compileBlueprint(DINKY), x: -300, y: 0, angle: 0, team: 0 });
        ships.spawn(world, { design: compileBlueprint(DINKY), x: 900, y: 0, angle: Math.PI, team: 1 });
        return { fighter };
    });
    const b = run.world.bodies;
    const c = run.collisions.contacts;
    for (let t = 0; t < 30 * 60; t++) {
        run.step();
        const fb = b.indexOf(run.ships.body(run.fighter));
        for (let k = 0; k < c.count; k++) expect(c.a[k] === fb || c.b[k] === fb).toBe(false);
    }
});

/** A minor rock at the origin, with nothing pulling. */
function rock(): ReturnType<typeof compileBlueprint> {
    return compileBlueprint(asteroidBlueprint("Rock", { radius: 200, kernel: false, ore: 0.1, ice: 0.1 }, new Rng(2)));
}

it("turns a heavy ship's mains to clear a rock dead ahead, starting in time to make it", () => {
    const run = makeBattle({ seed: 1 }, (ships, world) => {
        ships.spawn(world, { design: rock(), x: 0, y: 0, team: NEUTRAL_TEAM });
        return { ship: ships.spawn(world, { design: compileBlueprint(GUNSHIP), x: -2000, y: 0, angle: 0, vx: 80, team: 0 }) };
    });
    const b = run.world.bodies;
    const c = run.collisions.contacts;
    for (let t = 0; t < 40 * 60; t++) {
        run.step();
        const sb = b.indexOf(run.ships.body(run.ship));
        for (let k = 0; k < c.count; k++) expect(c.a[k] === sb || c.b[k] === sb).toBe(false);
    }
});

it("holds fire on a target behind a rock, however far past the muzzle the rock is", () => {
    const duel = (between: boolean): number => {
        const run = makeBattle({ seed: 1 }, (ships, world) => {
            if (between) ships.spawn(world, { design: rock(), x: 0, y: 0, team: NEUTRAL_TEAM });
            ships.spawn(world, { design: compileBlueprint(GUNSHIP), x: -700, y: 0, angle: 0, team: 0 });
            ships.spawn(world, { design: compileBlueprint(GUNSHIP), x: 700, y: 0, angle: math.PI, team: 1 });
        });
        for (let t = 0; t < 10 * 60; t++) run.step();
        return run.totalProjectilesFired;
    };
    expect(duel(false)).toBeGreaterThan(0);
    expect(duel(true)).toBe(0);
});

it("goes for an enemy in sight over a nearer one behind a rock, by as much as its doctrine minds sight", () => {
    // The Gunship's own doctrine minds a clear line little; the default minds it a lot.
    const chosen = (sightWeight: number): { open: boolean; hidden: boolean } => {
        const base = compileBlueprint(GUNSHIP).doctrine;
        const hunterDesign = compileBlueprint({ ...GUNSHIP, doctrine: { ...base, targeting: { ...base.targeting, sightWeight } } });
        const run = makeBattle({ seed: 1 }, (ships, world) => {
            ships.spawn(world, { design: rock(), x: 0, y: 0, team: NEUTRAL_TEAM });
            const hunter = ships.spawn(world, { design: hunterDesign, x: -700, y: 0, team: 0 });
            const hidden = ships.spawn(world, { design: compileBlueprint(GUNSHIP), x: 700, y: 0, angle: math.PI, team: 1 });
            const open = ships.spawn(world, { design: compileBlueprint(GUNSHIP), x: -700, y: 1600, angle: -math.HALF_PI, team: 1 });
            return { hunter, hidden, open };
        });
        for (let t = 0; t < 60; t++) run.step();
        const fighting = run.ships.fightingOf(run.hunter);
        return { open: fighting === run.open, hidden: fighting === run.hidden };
    };
    expect(chosen(DEFAULT_DOCTRINE.targeting.sightWeight).open).toBe(true);
    expect(chosen(0).hidden).toBe(true);
});

it("orbits a rock hiding its target, getting round where flying at it does not", () => {
    /** Seconds until the first shot, or Infinity if none within three minutes. */
    const meet = (orbitWeight: number): number => {
        const plain = compileBlueprint(GUNSHIP);
        const design = { ...plain, doctrine: { ...plain.doctrine, approach: { ...plain.doctrine.approach, orbitWeight } } };
        const run = makeBattle({ seed: 1, wells: [RIVAL_WELLS[0]!] }, (ships, world, wells) => {
            const major = asteroidBlueprint("A", { radius: 250, kernel: true, ore: 0.35, ice: 0.25 }, new Rng(5));
            ships.spawn(world, { design: compileBlueprint(major), rides: wells[0]!, team: NEUTRAL_TEAM });
            ships.spawn(world, { design, x: -900, y: 0, angle: 0, team: 0 });
            ships.spawn(world, { design, x: 900, y: 0, angle: math.PI, team: 1 });
        });
        for (let t = 0; t < 180 * 60; t++) {
            run.step();
            if (run.totalProjectilesFired > 0) return t / 60;
        }
        return Infinity;
    };
    const straight = meet(0);
    const orbiting = meet(1);
    // Flying at it, a ship stops short of the rock and waits there; going round, it gets a shot within a minute.
    expect(straight).toBe(Infinity);
    expect(orbiting).toBeLessThan(60);
});

it("looks out for a rock between it and the carrier it is coming in to land on, as far ahead as for any rock", () => {
    const pad: Blueprint = {
        name: "Carrier",
        modules: [
            { kind: "core", x: 0, y: 0, length: 6, width: 6 },
            { kind: "tank", x: -13, y: 0, length: 20, width: 10 },
            { kind: "fighterBay", x: 13, y: 0, angle: 0, length: 20, width: 20 },
        ],
    };
    const doctrine = compileBlueprint(DINKY).doctrine;
    const fighter = compileBlueprint({
        ...DINKY,
        doctrine: { ...doctrine, approach: { ...doctrine.approach, rearmBelow: 0, sortieRange: ANY_RANGE } },
    });
    const run = makeBattle({ seed: 3 }, (ships, world) => {
        ships.spawn(world, { design: compileBlueprint(pad), x: 0, y: 0, angle: 0, team: 0 });
        const r = ships.spawn(world, { design: rock(), x: -1200, y: 0, team: NEUTRAL_TEAM });
        // Out of rounds, so it heads home to land, flying at its carrier through the rock.
        const f = ships.spawn(world, { design: fighter, x: -2400, y: 0, angle: 0, vx: 60, team: 0 });
        const b = world.bodies.indexOf(ships.body(f));
        for (let m = 0; m < fighter.modules.length; m++) ships.metal.drain(b, m, ships.metal.held(b, m));
        ships.spawn(world, { design: QUARRY, x: 0, y: 5000, team: 1 });
        return { f, r };
    });
    const ships = run.ships as typeof run.ships & { dodgingFrom: number[] };
    const b = run.world.bodies;
    const c = run.collisions.contacts;
    let landing = false;
    /** Seconds from the rock's surface when it first starts to keep clear of it, landing. */
    let ahead: number | null = null;
    for (let t = 0; t < 60 * 60; t++) {
        run.step();
        landing ||= effectiveOrder(ships, run.f)?.land === true;
        const fb = b.indexOf(ships.body(run.f));
        const rb = b.indexOf(ships.body(run.r));
        for (let k = 0; k < c.count; k++) expect((c.a[k] === fb && c.b[k] === rb) || (c.a[k] === rb && c.b[k] === fb)).toBe(false);
        if (landing && ahead === null && ships.dodgingFrom[run.f] === run.r) {
            const gap = Math.hypot(b.x[fb]! - b.x[rb]!, b.y[fb]! - b.y[rb]!) - b.radius[fb]! - b.radius[rb]!;
            ahead = gap / Math.hypot(b.vx[fb]!, b.vy[fb]!);
        }
    }
    expect(landing).toBe(true);
    // Past the look-ahead for anything else, which only a rock is looked out for beyond.
    expect(ahead).toBeGreaterThan(doctrine.approach.avoidHorizon);
});
