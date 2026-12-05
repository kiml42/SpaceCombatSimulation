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

/** Between the two passes at the mark, so neither is cut off part way through one. */
const BETWEEN_PASSES = 2_800;

interface Outcome {
    x: number;
    y: number;
    angle: number;
    vx: number;
    vy: number;
    fired: number;
    /** Rounds fired by `BETWEEN_PASSES`. */
    firstPass: number;
    /** Of those, from its main gun and from its other mounts. */
    firstPassMain: number;
    firstPassSecondary: number;
    hits: number;
}

/** Fly one ordering in a battle of its own, and report how it went. */
function flySolo(which: number): Outcome {
    const run = soloOrdering(which);
    const ship = run.contenders[0]!.ship;
    const bodies = run.world.bodies;
    // Each round counted by the mount it left, main or not, up to the end of the first pass.
    let step = 0;
    const rounds = { main: 0, secondary: 0 };
    const fire = run.projectiles.fireFrom.bind(run.projectiles);
    run.projectiles.fireFrom = (...args: Parameters<typeof fire>) => {
        const [, from, , , , , , , , , , , , module] = args;
        if (step <= BETWEEN_PASSES && from === bodies.indexOf(run.ships.body(ship))) {
            const mount = run.ships.designs[ship]!.turrets.find((t) => t.module === module);
            if (mount?.main) rounds.main++;
            else rounds.secondary++;
        }
        return fire(...args);
    };
    let firstPass = 0;
    for (step = 0; step < STEPS; step++) {
        run.step();
        if (step === BETWEEN_PASSES) firstPass = run.totalProjectilesFired;
    }
    const body = bodies.indexOf(run.ships.body(ship));
    return {
        x: bodies.x[body]!,
        y: bodies.y[body]!,
        angle: bodies.angle[body]!,
        vx: bodies.vx[body]!,
        vy: bodies.vy[body]!,
        fired: run.totalProjectilesFired,
        firstPass,
        firstPassMain: rounds.main,
        firstPassSecondary: rounds.secondary,
        hits: run.totalProjectileHits,
    };
}

describe("module ordering, one battle each", () => {
    const [control, kinds, assembled] = ORDERINGS.map((_, i) => flySolo(i));

    it("fights a real battle, so the comparison is of something", () => {
        // Without this the rest would pass on three runs where nothing happened.
        // Few rounds, but each bursts into fragments that hit as well.
        for (const outcome of [control!, kinds!, assembled!]) {
            expect(outcome.fired).toBeGreaterThan(40);
            expect(outcome.hits).toBeGreaterThan(80);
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
        // starts a tick or two apart. And a fragment that meets or misses an edge
        // on a micrometre parts the two runs: about 80 m by the end since rounds
        // leave along their barrels, against hundreds for a greedy allocator.
        expect(drift).toBeLessThan(120);

        // The figures a battle is judged on are untouched, which is the claim that
        // outlives this scenario: these stay comparable once ships collide and
        // damage each other, where a distance between two of them does not. Fired
        // over the first pass, so the run's end cuts neither off part way through
        // the second. The main gun, which the hull aims, exactly. The turrets to
        // within a tenth: each picks its first target a tick or two apart by its
        // place in the list, and a turret after a part of the mark aims near the
        // edge of its cone, so a burst begins or does not on that stagger.
        expect(kinds!.firstPassMain + kinds!.firstPassSecondary).toBe(kinds!.firstPass);
        expect(kinds!.firstPassMain).toBe(control!.firstPassMain);
        expect(Math.abs(kinds!.firstPassSecondary - control!.firstPassSecondary)).toBeLessThanOrEqual(control!.firstPassSecondary * 0.1);
        // Hits only nearly: a burst's fragment lands or misses an edge on a
        // micrometre, and the two runs part on one within seconds — sooner since
        // a secondary mount's first pick is staggered by its place in the list,
        // and each round fired leaves the ship lighter by its own grams. A fifth,
        // since how the pilots brake against the well moves where they part.
        expect(Math.abs(kinds!.hits - control!.hits)).toBeLessThanOrEqual(control!.hits * 0.2);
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
