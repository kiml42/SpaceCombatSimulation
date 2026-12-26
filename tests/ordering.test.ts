import { describe, expect, it } from "vitest";
import { NO_TARGET } from "../sim/index.js";
import { ORDERINGS, soloOrdering } from "../scenarios/ordering.js";

/**
 * What listing a ship's modules in a different order actually costs, pinned so
 * that a change to engine allocation or firing has to be argued for.
 *
 * The bounds differ in kind on purpose. Grouping being free is exact and must
 * stay exact; ordering costing round-off is a measurement, bounded loosely
 * enough that a different summation order would not trip it and tightly enough
 * that an order-dependent allocator — a greedy one, say — could not hide.
 */

const STEPS = 3_000;

interface Outcome {
    x: number;
    y: number;
    angle: number;
    vx: number;
    vy: number;
    fired: number;
    /** Of those, from its main gun and from its other mounts. */
    firedMain: number;
    firedSecondary: number;
    hits: number;
}

/** Fly one ordering in a battle of its own, and report how it went. */
function flySolo(which: number): Outcome {
    const run = soloOrdering(which);
    const ship = run.contenders[0]!.ship;
    const bodies = run.world.bodies;
    // Each round counted by the mount it left, main or not.
    const rounds = { main: 0, secondary: 0 };
    const fire = run.projectiles.fireFrom.bind(run.projectiles);
    run.projectiles.fireFrom = (...args: Parameters<typeof fire>) => {
        const [, from, , , , , , , , , , , , module] = args;
        if (from === bodies.indexOf(run.ships.body(ship))) {
            const mount = run.ships.designs[ship]!.turrets.find((t) => t.module === module);
            if (mount?.main) rounds.main++;
            else rounds.secondary++;
        }
        return fire(...args);
    };
    for (let step = 0; step < STEPS; step++) run.step();
    const body = bodies.indexOf(run.ships.body(ship));
    return {
        x: bodies.x[body]!,
        y: bodies.y[body]!,
        angle: bodies.angle[body]!,
        vx: bodies.vx[body]!,
        vy: bodies.vy[body]!,
        fired: run.totalProjectilesFired,
        firedMain: rounds.main,
        firedSecondary: rounds.secondary,
        hits: run.totalProjectileHits,
    };
}

describe("module ordering, one battle each", () => {
    const [control, kinds, assembled] = ORDERINGS.map((_, i) => flySolo(i));

    it("fights a real battle, so the comparison is of something", () => {
        // Without this the rest would pass on three runs where nothing happened.
        for (const outcome of [control!, kinds!, assembled!]) {
            expect(outcome.fired).toBeGreaterThan(100);
            expect(outcome.hits).toBeGreaterThan(30);
            // Started at (-1800, -240): a ship that never manoeuvred could not be a
            // kilometre and a half from there. Distance rather than a crossing of
            // the origin, because how far it has to *close* is a consequence of how
            // soon its guns start telling — this ship stops short now, having done
            // its shooting on the way in.
            const travelled = Math.hypot(outcome.x + 1800, outcome.y + 240);
            expect(travelled).toBeGreaterThan(1500);
        }
    });

    it("costs nothing at all to group parts into assemblies", () => {
        // Same list by construction, so every figure must match bit for bit: an
        // assembly is a way of writing a ship down, not a thing the sim can see.
        expect(assembled).toEqual(control);
    });

    it("costs only round-off to list the same parts in a different order", () => {
        // Allocation is least squares over every engine at once, not a walk down
        // the list, and a salvo's recoil is summed before it is applied. So
        // reordering changes only the order the arithmetic happens in — not free,
        // since a reordered blueprint still moves a golden checksum, but round-off
        // rather than behaviour.
        const drift = Math.hypot(kinds!.x - control!.x, kinds!.y - control!.y);
        expect(drift).toBeGreaterThan(0);
        // Round-off, and then fuel: a ship a few grams lighter is flown a hair
        // differently and burns differently again, so the gap doubles every few
        // seconds rather than growing linearly. A greedy allocator would be
        // hundreds of metres out and firing different shots.
        //
        // Not only round-off: each mount's first pick is staggered by where it is
        // in the list, so a secondary mount, which picks for itself under orders,
        // starts a tick or two apart. Under a metre by the end, on solid shot: a
        // burst's fragments would part the runs on chance.
        expect(drift).toBeLessThan(5);

        // The figures a battle is judged on are untouched, which is the claim that
        // outlives this scenario: these stay comparable once ships collide and
        // damage each other, where a distance between two of them does not. The
        // main gun, which the hull aims, exactly. The turrets to
        // within a tenth: each picks its first target a tick or two apart by its
        // place in the list, and a turret after a part of the mark aims near the
        // edge of its cone, so a salvo begins or does not on that stagger.
        expect(kinds!.firedMain + kinds!.firedSecondary).toBe(kinds!.fired);
        expect(kinds!.firedMain).toBe(control!.firedMain);
        expect(Math.abs(kinds!.firedSecondary - control!.firedSecondary)).toBeLessThanOrEqual(control!.firedSecondary * 0.1);
    });

    it("hits as often over several battles, whatever the order", () => {
        // In one battle the stagger moves a hit or several either way by chance,
        // so only a total says whether one order shoots better than another.
        const hits = [0, 0];
        for (let seed = 1; seed <= 8; seed++) {
            for (const which of [0, 1]) {
                const run = soloOrdering(which, seed);
                for (let step = 0; step < STEPS; step++) run.step();
                hits[which]! += run.totalProjectileHits;
            }
        }
        expect(hits[0]).toBeGreaterThan(200);
        expect(Math.abs(hits[1]! - hits[0]!)).toBeLessThanOrEqual(hits[0]! * 0.05);
    });
});

describe("the mark", () => {
    it("holds its fire, so every contender faces the same problem", () => {
        // The mark is the controlled variable of the rig. If it fought back the
        // three contenders would stop being given the same problem, and the
        // round-off this measures would become chaos.
        const run = soloOrdering(0);
        for (let i = 0; i < STEPS; i++) run.step();
        // Under orders to do nothing, rather than merely un-ordered: an order
        // with no target holds heading and holds fire, and being under one is
        // what keeps the mark's own doctrine out of the measurement.
        const order = run.ships.getCurrentOrder(run.target);
        expect(order?.target).toBe(NO_TARGET);
        expect(run.ships.orderCount(run.target)).toBe(1);
        expect(run.totalProjectilesFired).toBeGreaterThan(0);
    });
});
