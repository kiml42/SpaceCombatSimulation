import { describe, expect, it } from "vitest";
import { compileBlueprint } from "../sim/index.js";
import { DEFAULT_MATCH, hullCapacity, Match, runMatch } from "../evolution/match.js";
import { BEAM_CORVETTE, CORVETTE, DINKY, GUNSHIP, TANKER } from "../scenarios/blueprints.js";
import { TURRET_DINKY } from "./fixtures.js";
import type { Blueprint } from "../sim/index.js";

/**
 * A match, and what it is worth.
 *
 * The scoring is the part that needs testing rather than the fighting, which
 * the golden scenarios already pin. What is easy to get wrong here is not
 * whether a number comes out but whether it *means* anything: a score that
 * quietly rewards losing slowly, or one that pays a gun for firing into a
 * hull it has already killed, is a fitness function that will be optimised
 * against and nothing will look broken while it happens.
 */

const FLEET = [CORVETTE, GUNSHIP, DINKY, BEAM_CORVETTE];
/** The default weights, but for a race worth nothing, which nobody is told to run. */
const UNRACED = { ...DEFAULT_MATCH.weights, race: 0 };

function escorting(blueprint: Blueprint, escortWeight: number): Blueprint {
    const doctrine = blueprint.doctrine!;
    return {
        ...blueprint,
        doctrine: {
            targeting: { ...doctrine.targeting, escortWeight },
            approach: { ...doctrine.approach },
        },
    };
}

type Result = ReturnType<typeof runMatch>;

/** The first match of a few seeds that is decided well inside the time limit. */
function decidedMatch(fight: (seed: number) => Result): Result {
    for (let seed = 1; seed <= 8; seed++) {
        const result = fight(seed);
        if (result.ending === "decided" && result.elapsed < DEFAULT_MATCH.duration) return result;
    }
    throw new Error("no seed in eight was decided");
}

describe("match", () => {
    it("fights the same match twice from one seed", { timeout: 30_000 }, () => {
        const one = runMatch(FLEET, { seed: 5 });
        const two = runMatch(FLEET, { seed: 5 });
        expect(JSON.stringify(one)).toEqual(JSON.stringify(two));
    });

    it("fights a different match from a different seed", () => {
        const one = runMatch(FLEET, { seed: 5 });
        const two = runMatch(FLEET, { seed: 6 });
        expect(JSON.stringify(one)).not.toEqual(JSON.stringify(two));
    });

    it("keeps every part of a score inside what it is a fraction of", { timeout: 30_000 }, () => {
        for (const seed of [1, 2, 3]) {
            const result = runMatch(FLEET, { seed });
            for (const [i, score] of result.scores.entries()) {
                const where = `seed ${seed}, entrant ${i}`;
                expect(score.survival, where).toBeGreaterThanOrEqual(0);
                expect(score.survival, where).toBeLessThanOrEqual(1);
                for (const part of ["functional", "damage", "disabling"] as const) {
                    expect(score[part], where).toBeGreaterThanOrEqual(0);
                    expect(score[part], where).toBeLessThanOrEqual(1);
                }
                // Signed: ground gained on the goal, so losing ground is negative.
                expect(score.race, where).toBeGreaterThanOrEqual(-1);
                expect(score.race, where).toBeLessThanOrEqual(1);
                expect(score.taken, where).toBeGreaterThanOrEqual(0);
                expect(score.taken, where).toBeLessThanOrEqual(1);
                expect(score.total, where).toBeCloseTo(score.survival + score.functional + score.damage + score.disabling + score.race, 10);
            }
        }
    });

    it("weighs the three parts as it is told to", () => {
        const weights = { survival: 3, functional: 0.25, damage: 0, disabling: 2, race: 0.5 };
        const result = runMatch(FLEET, { seed: 7, weights });
        for (const score of result.scores) {
            expect(score.total).toBeCloseTo(score.survival * 3 + score.functional * 0.25 + score.disabling * 2 + score.race * 0.5, 10);
        }
    });

    it("pays a decisive win as well as a stalemate", () => {
        // With the goal not counting, the match stops when one entrant is left,
        // and what is left of it is credited to whoever is still standing.
        // Without that, killing everything in ten seconds of a two-minute match
        // scores a twelfth of what failing to land a shot for two minutes scores.
        const weights = { survival: 1, functional: 1, damage: 1, disabling: 1, race: 0 };
        const result = runMatch([GUNSHIP, CORVETTE], { seed: 3, weights });
        expect(result.ending).toEqual("decided");
        expect(result.elapsed).toBeLessThan(DEFAULT_MATCH.duration);
        const winner = result.scores.reduce((best, score) => (score.total > best.total ? score : best));
        // At least what it has left, credited for the rest of the clock: uncredited, it
        // would get no more than the share of the clock it took.
        expect(winner.survival).toBeGreaterThanOrEqual(1 - winner.taken);
        expect(winner.survival).toBeGreaterThan(2 * (result.elapsed / DEFAULT_MATCH.duration));
        expect(result.elapsed / DEFAULT_MATCH.duration).toBeLessThan(0.9);
    });

    it("plays on past a side that cannot fight back, so a gun scores against it", () => {
        // Stopped once the tanker was out of the fight, the gunship had scored
        // nothing for its guns: a match ended before the first shot.
        const weights = { survival: 1, functional: 1, damage: 1, disabling: 1, race: 0 };
        const result = runMatch([GUNSHIP, TANKER], { seed: 1, weights });
        expect(result.ending).toEqual("decided");
        expect(result.winners).toEqual([0]);
        expect(result.scores[0]!.damage).toBeGreaterThan(0.1);
        expect(result.elapsed).toBeLessThan(DEFAULT_MATCH.duration);
    });

    it("ends once every side has gone quiet, and nobody wins who never hit anything", () => {
        const weights = { survival: 1, functional: 1, damage: 1, disabling: 1, race: 0 };
        const result = runMatch([TANKER, TANKER], { seed: 1, weights, quietLimit: 20 });
        expect(result.ending).toEqual("quiet");
        expect(result.winners).toEqual([]);
        expect(result.elapsed).toBeCloseTo(20, 1);
    });

    it("gives the win to one side, every winner on it", () => {
        const weights = { survival: 1, functional: 1, damage: 1, disabling: 1, race: 0 };
        const teams = [0, 1, 1];
        // The first of a few seeds whose fight is decided, so the claim is not on one seed's outcome.
        const result = decidedMatch((seed) => runMatch([GUNSHIP, CORVETTE, DINKY], { seed, weights }, teams));
        expect(result.winners.length).toBeGreaterThan(0);
        expect(new Set(result.winners.map((i) => teams[i]))).toHaveProperty("size", 1);
    });

    it("plays on while the goal still counts, until every ship flown has reached it", () => {
        // The survivor still has the goal to fly: stopping would score it as
        // though it stayed wherever the last kill left it.
        const result = decidedMatch((seed) => runMatch([GUNSHIP, CORVETTE], { seed }));
        const early = runMatch([GUNSHIP, CORVETTE], {
            seed: result.seed,
            weights: { survival: 1, functional: 1, damage: 1, disabling: 1, race: 0 },
        });
        // The same fight up to the kill, then flown rather than frozen.
        const last = Math.max(...result.scores.map((score) => score.lifetime));
        const winner = result.scores.findIndex((score) => score.lifetime === last);
        expect(winner).toBeGreaterThanOrEqual(0);
        expect(result.scores[winner]!.race).not.toBeCloseTo(early.scores[winner]!.race, 6);
    });

    it("makes the goal a ghost when told it is not solid", () => {
        const ghostOf = (solid: boolean | undefined): number => {
            const goal = { ...DEFAULT_MATCH.goal!, ...(solid === undefined ? {} : { solid }) };
            const { battle } = new Match([CORVETTE, DINKY], { seed: 3, goal });
            return battle.world.bodies.ghost[battle.world.bodies.indexOf(battle.ships.body(battle.marker))]!;
        };
        expect(ghostOf(undefined)).toBe(0);
        expect(ghostOf(true)).toBe(0);
        expect(ghostOf(false)).toBe(1);
    });

    it("can be asked what it is worth mid-match without changing how it ends", () => {
        const watched = new Match(FLEET, { seed: 5, duration: 20 });
        let asked = 0;
        while (!watched.done) {
            watched.advance();
            if (++asked % 60 === 0) watched.result();
        }
        expect(JSON.stringify(watched.result())).toEqual(JSON.stringify(runMatch(FLEET, { seed: 5, duration: 20 })));
    });

    it("starts each entrant moving towards the middle and to its left", () => {
        const { battle } = new Match([CORVETTE, DINKY], { seed: 3, closingSpeed: 20, crossingSpeed: 5, goal: null });
        const b = battle.world.bodies;
        for (const id of battle.slots) {
            const i = b.indexOf(battle.ships.body(id));
            const out = Math.hypot(b.x[i]!, b.y[i]!);
            // Inwards is minus the way out; left of that is a quarter turn on.
            const inX = -b.x[i]! / out;
            const inY = -b.y[i]! / out;
            expect(b.vx[i]! * inX + b.vy[i]! * inY).toBeCloseTo(20, 9);
            expect(-b.vx[i]! * inY + b.vy[i]! * inX).toBeCloseTo(5, 9);
        }
    });

    it("flies a lone ship to the clock, as a test of piloting alone", () => {
        const result = runMatch([CORVETTE], { seed: 5, duration: 20, goal: null });
        expect(result.ending).toEqual("timeout");
        expect(result.elapsed).toBeCloseTo(20, 9);
        expect(result.scores).toHaveLength(1);
        expect(result.scores[0]!.damage).toEqual(0);
    });

    it("credits damage to whoever did it", () => {
        // The capital out-shoots the fighter by a wide margin, so a scorer that
        // could not tell who fired — one crediting everyone for damage taken by
        // anyone — would not separate these two.
        const result = runMatch([GUNSHIP, TURRET_DINKY], { seed: 11 });
        const [gunship, dinky] = result.scores;
        expect(gunship!.damage).toBeGreaterThan(dinky!.damage);
        expect(gunship!.taken).toBeLessThan(dinky!.taken);
    });

    it("scores nothing for a goal it is not told to hold", () => {
        const result = runMatch(FLEET, { seed: 13, goal: null });
        for (const score of result.scores) expect(score.race).toEqual(0);
    });

    it("scores nothing for holding a position, however good it is", () => {
        // A craft that starts just short of the goal and stays there has gained
        // nothing, and nor has one that starts far off and stays there. The quantity is ground
        // *gained*: what a design is credited with is what it did, not where it
        // happened to be put. Not told to go to the goal, which a race weighted at
        // nothing is not, and without the stock corvette's urge to escort.
        const holding = escorting(CORVETTE, 0);
        const onIt = runMatch([holding], {
            seed: 17,
            duration: 20,
            goal: { x: DEFAULT_MATCH.radius + 300, y: 0, scale: 500, size: 12 },
            weights: UNRACED,
        });
        const milesOff = runMatch([holding], {
            seed: 17,
            duration: 20,
            goal: { x: 100_000, y: 0, scale: 500, size: 12 },
            weights: UNRACED,
        });
        expect(onIt.scores[0]!.race).toBeCloseTo(0, 2);
        expect(milesOff.scores[0]!.race).toBeCloseTo(0, 6);
    });

    it("pays for ground gained at any distance, and charges for ground lost", () => {
        // **The falloff has no end to it, and neither has the credit for closing.**
        // A goal that stopped counting past some distance would leave everything
        // beyond it flat, and a flat region is one selection cannot see across.
        // Measured by moving the goal itself rather than the ship: a craft holding
        // station while the goal is placed nearer or further is the same craft
        // doing the same thing, so what changes is only how much of the field it
        // has gained or lost.
        // A craft that will actually go, so there is ground to gain: one with no
        // doctrine about the objective holds its position and scores nothing at
        // any distance, which is the previous test.
        const closing = (metres: number): number =>
            runMatch([escorting(CORVETTE, 200)], {
                seed: 17,
                duration: 30,
                goal: { x: DEFAULT_MATCH.radius + metres, y: 0, scale: 500, size: 12 },
            }).scores[0]!.race;
        // Every distance pays, including one far outside anything the falloff
        // would once have reached — there is no range at which closing stops
        // counting, and so no plateau for a search to be stranded on.
        for (const metres of [200, 2_000, 20_000]) {
            expect(closing(metres), `${metres} m`).toBeGreaterThan(0);
        }
        expect(closing(200)).toBeGreaterThan(closing(20_000));
    });

    it("is reached by a ship told to go to it, or whose doctrine says to", () => {
        // Where the race counts, every ship is told to make for the goal. Not
        // told, a design with nothing to say about escorting never leaves the
        // ring it started on, and so gains no ground and scores nothing at all;
        // one that escorts the goal, or is told to go, is credited with the
        // whole of the distance it closed.
        const alone = runMatch([escorting(CORVETTE, 0)], { seed: 23, duration: 60, weights: UNRACED });
        const escorts = runMatch([escorting(CORVETTE, 200)], { seed: 23, duration: 60, weights: UNRACED });
        const told = runMatch([escorting(CORVETTE, 0)], { seed: 23, duration: 60 });
        expect(alone.scores[0]!.race).toBeCloseTo(0, 2);
        expect(escorts.scores[0]!.race).toBeGreaterThan(0.25);
        expect(told.scores[0]!.race).toBeGreaterThan(0.25);
    });

    it("measures a hull by what it can absorb", () => {
        // Damage is a fraction of this rather than a count of joules, which is
        // what makes one weight mean the same thing to a fighter and a capital.
        expect(hullCapacity(compileBlueprint(GUNSHIP))).toBeGreaterThan(hullCapacity(compileBlueprint(DINKY)) * 10);
    });

    it("runs a match far faster than the battle it simulates", () => {
        // Evolution is the reason the simulation is headless at all: a generation
        // is hundreds of these. This is a floor, not a benchmark — it fails if
        // something makes a match slower than the battle it is simulating.
        const started = Date.now();
        const result = runMatch(FLEET, { seed: 19 });
        const spent = (Date.now() - started) / 1000;
        expect(spent).toBeLessThan(result.elapsed);
    });
});
