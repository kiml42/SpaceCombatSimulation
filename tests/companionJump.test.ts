import { ABDOMEN, legOf } from "../render/companion.js";
import { beforeAll, describe, expect, it } from "vitest";
import { cloneBattle } from "../scenarios/clone.js";
import { leap, LEAPING, LEAPT_TO } from "../scenarios/leap.js";
import { COMPANION_LEGS, Foot, legSide, type CompanionBody } from "../sim/companionBody.js";
import type { Battle } from "../scenarios/types.js";

const body = (run: Battle): CompanionBody =>
    ((run.ships.robots.on(run.world.bodies.indexOf(run.ships.body(LEAPING))) ?? []).find((r) => r.companion) ?? run.ships.leapers[0]!.robot)
        .body!;
const leaper = (run: Battle) => run.ships.leapers[0]!;
const count = ({ doing }: CompanionBody, what: Foot): number => doing.filter((d) => d === what).length;

function until(run: Battle, seconds: number, done: () => boolean): void {
    for (let i = 0; i < seconds * 60 && !done(); i++) run.step();
    expect(done()).toBe(true);
}

/** Seeds, and how fast the wreck turns in each, rad/s. */
const SPINNING = [
    [150, 2],
    [1055, 1.5],
    [2375, 2],
] as const;

describe("the companion's jump", () => {
    /** Its feet set at the edge it is to leap from, and the moment it is off. */
    let set: Battle;
    let off: Battle;
    beforeAll(() => {
        const run = leap();
        until(run, 90, () => body(run).winding > 0.4);
        set = cloneBattle(run);
        until(run, 5, () => run.ships.leapers.length > 0);
        off = cloneBattle(run);
    });

    it("goes from the edge of its hull", () => {
        const { x, y } = body(set);
        // Its core is 4 m square, and it stands 0.8 m short of the side.
        expect(Math.max(Math.abs(x), Math.abs(y))).toBeGreaterThan(1.1);
    });

    it("draws back, rocks forward once, and draws back again before it goes, its feet where they were", () => {
        const run = cloneBattle(set);
        const at = body(run);
        const feet = at.feet.slice();
        // One with no hull to stand on is held up beside it, and goes with it.
        const planted = [...at.doing].map((_, k) => k).filter((k) => at.doing[k] === Foot.Planted);
        expect(planted.length).toBeGreaterThanOrEqual(4);
        const from = { x: at.x, y: at.y };
        const back: number[] = [];
        while (run.ships.leapers.length === 0) {
            back.push(-((body(run).x - from.x) * Math.cos(body(run).aim) + (body(run).y - from.y) * Math.sin(body(run).aim)));
            for (const k of planted) for (const n of [3 * k, 3 * k + 1]) expect(Math.abs(body(run).feet[n]! - feet[n]!)).toBeLessThan(0.25);
            run.step();
        }
        const peaks = back.filter((v, k) => k > 0 && k < back.length - 1 && v > back[k - 1]! && v >= back[k + 1]! && v > 0.3);
        expect(peaks.length).toBeGreaterThanOrEqual(2);
        expect(Math.min(...back.slice(30, 60))).toBeLessThan(0.3);
    });

    it("is off from where it stood, not somewhere else on its hull", () => {
        const run = cloneBattle(set);
        const { bodies } = run.world;
        const at = body(run);
        // Where it is in the world, whichever frame its body is in.
        const place = (): [number, number] => {
            if (at.frame < 0) return [at.x, at.y];
            const angle = bodies.angle[at.frame]!;
            const [c, s] = [Math.cos(angle), Math.sin(angle)];
            return [bodies.x[at.frame]! + at.x * c - at.y * s, bodies.y[at.frame]! + at.x * s + at.y * c];
        };
        let was = place();
        for (let after = 0; after < 10; after += run.ships.leapers.length) {
            run.step();
            const now = place();
            expect(Math.hypot(now[0] - was[0], now[1] - was[1])).toBeLessThan(0.15);
            was = now;
        }
    });

    it("gets away from a wreck that turns under it as it winds up", () => {
        // Turning at 0.53 rad/s, which had it start again for ever while it judged the leap as things stood.
        const run = leap(5096, 82.6);
        until(run, 90, () => (run.ships.leapers[0]?.on ?? -1) >= 0);
        until(run, 40, () => run.ships.leapers.length === 0 || leaper(run).on < 0);
    });

    it("has its ship hold still under it", () => {
        const run = cloneBattle(set);
        const { bodies } = run.world;
        const b = bodies.indexOf(run.ships.body(LEAPING));
        for (let i = 0; i < 60; i++) {
            run.step();
            expect(Math.abs(bodies.angularVel[b]!)).toBeLessThan(0.05);
        }
    });

    it("holds on with its back feet as it goes, then spins at a steady rate until it lands", () => {
        const run = cloneBattle(off);
        expect(count(body(run), Foot.Holding)).toBeGreaterThanOrEqual(4);
        for (let i = 0; i < 24; i++) run.step();
        expect(count(body(run), Foot.Holding)).toBe(0);
        const { spin, angle } = leaper(run);
        expect(Math.abs(spin)).toBeGreaterThan(0.6);
        expect(Math.abs(spin)).toBeLessThan(1.4);
        for (let i = 0; i < 60; i++) run.step();
        expect(leaper(run).angle - angle).toBeCloseTo(spin, 6);
        until(run, 20, () => leaper(run).on === LEAPT_TO);
    });

    it("scrabbles for a hold if it misses, then curls up", () => {
        const run = cloneBattle(off);
        for (let i = 0; i < 30; i++) run.step();
        const lost = leaper(run);
        [lost.vx, lost.vy] = [-lost.vy, lost.vx];
        until(run, 60, () => lost.adrift);
        const spread = (): number => {
            const { x, y, feet } = body(run);
            let sum = 0;
            for (let k = 0; k < 8; k++) sum += Math.hypot(feet[3 * k]! - x, feet[3 * k + 1]! - y) / 8;
            return sum;
        };
        for (let i = 0; i < 60; i++) run.step();
        const wide = spread();
        for (let i = 0; i < 60 * 5; i++) run.step();
        expect(spread()).toBeLessThan(0.75 * wide);
        // Still, with its knees out all round where they are seen from above.
        const legs = (): number[] => {
            const at = body(run);
            const [c, s] = [Math.cos(at.heading), Math.sin(at.heading)];
            const leg = new Float64Array(9);
            const pose = { ...at, tilt: 0, leaning: 0 };
            return Array.from({ length: COMPANION_LEGS }, (_, k) => {
                legOf(pose, k, leg);
                const out = (j: number): number => Math.hypot(leg[j]! - leg[0]!, leg[j + 1]! - leg[1]!);
                expect(out(3)).toBeGreaterThan(out(6) + 0.1);
                const [kx, ky] = [leg[3]! - at.x, leg[4]! - at.y];
                const [ahead, aside] = [kx * c + ky * s, ky * c - kx * s];
                expect(((ahead - ABDOMEN.x) / ABDOMEN.a) ** 2 + (aside / ABDOMEN.b) ** 2).toBeGreaterThan(1);
                return [ahead, aside, leg[5]!];
            }).flat();
        };
        const was = legs();
        for (let i = 0; i < 45; i++) run.step();
        legs().forEach((v, k) => expect(v).toBeCloseTo(was[k]!, 2));
    });

    it("flies with its legs spread out to its sides, and reaches for the hull without folding them under it, there and back", () => {
        for (const seed of [500, 503, 507, 511]) {
            const run = leap(seed);
            let there = 0;
            let back = 0;
            let foreAndAft = 0;
            for (let i = 0; i < 80 * 60; i++) {
                run.step();
                if (run.ships.leapers.length === 0 || leaper(run).on >= 0 || leaper(run).over >= 0 || leaper(run).aloft < 0.7) continue;
                if (leaper(run).goal === LEAPING) back++;
                else there++;
                const { x, y, heading, feet } = body(run);
                const [c, s] = [Math.cos(heading), Math.sin(heading)];
                for (let k = 0; k < COMPANION_LEGS; k++) {
                    const [dx, dy] = [feet[3 * k]! - x, feet[3 * k + 1]! - y];
                    const [ahead, aside] = [dx * c + dy * s, legSide(k) * (dy * c - dx * s)];
                    if (aside < 0.2) expect.fail(`seed ${seed}: leg ${k} is ${aside} m aside`);
                    if (aside < 0.5 * Math.abs(ahead)) foreAndAft++;
                }
            }
            expect(Math.min(there, back)).toBeGreaterThan(100);
            expect(foreAndAft / (there + back)).toBeLessThan(1);
        }
    });

    it("lands on a wreck that turns while it is on its way", () => {
        // Each missed when judged by how the wreck lay as it sprang.
        for (const [seed, spin] of SPINNING) {
            const run = leap(seed, 60 + (seed % 30));
            run.world.bodies.angularVel[run.world.bodies.indexOf(run.ships.body(LEAPT_TO))] = spin;
            until(run, 70, () => run.ships.leapers.length > 0 && (leaper(run).adrift || leaper(run).on >= 0));
            expect(leaper(run).adrift).toBe(false);
        }
    });

    it("misses a ship that pushes off sideways as it leaps back, and is fetched after it has floated a while", () => {
        const run = leap(undefined, undefined, true);
        until(run, 90, () => run.ships.leapers.length > 0 && leaper(run).goal === LEAPING && leaper(run).adrift);
        until(run, 25, () => leaper(run).lost > 15);
        until(run, 60, () => run.ships.leapers.length === 0);
        const home = run.ships.robots.on(run.world.bodies.indexOf(run.ships.body(LEAPING))) ?? [];
        expect(home.some((r) => r.companion)).toBe(true);
    });
});
