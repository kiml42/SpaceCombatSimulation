import { describe, expect, it } from "vitest";
import { formatChecksum } from "../sim/checksum.js";
import { SCENARIO_TIMEOUT, SCENARIOS, type ScenarioName } from "./fixtures/scenarios.js";

/**
 * Golden tests: the simulation's behaviour, pinned.
 *
 * These prove the simulation still does the *same thing* it did before — the
 * check that makes it safe to refactor the physics after months away. Run
 * `npm test` from a cold checkout: if these pass, the simulation is intact.
 *
 * A few quick scenarios are also fought a second time in the same process, and
 * must reach the same state halfway and at the end. That needs no recorded
 * value, so re-recording cannot "fix" it, and it catches state leaking from one
 * run into the next. It needs each system exercised, not every battle, so only
 * those listed in `RERUN` are.
 *
 * The constants are here, and the tests in `golden*.test.ts`, so the slowest
 * battles can have files of their own and run beside the rest.
 *
 * WHEN ONE FAILS, that means simulated behaviour changed. Either:
 *
 *   - You did not mean to change it. Find out what you broke. Do not touch
 *     the constants.
 *   - You did mean to change it. Say so in the commit message and run
 *     `pnpm golden`, which writes the new constants in and reports what moved.
 *     Never take a new value without understanding what moved: doing that turns
 *     a regression into the new expected behaviour, permanently.
 *
 * Above each constant is how that battle came out and its time per step when
 * the constant was recorded: the baseline `pnpm golden` reports against.
 *
 * Written by: pnpm golden
 */

export const GOLDEN: Record<ScenarioName, string> = {
    // bodies=1 · 0.6 µs/step
    orbit: "0441a895",
    // bodies=8 · 3.5 µs/step
    tumble: "52118178",
    // bodies=9 inFlight=65 projectilesPending=0 projectileHits=1688 · 14.7 µs/step
    gunnery: "b2054d50",
    // ships=3 inFlight=6 p.fired=110 p.hits=362 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=43.7t · 182.2 µs/step
    duel: "3e1d98da",
    // ships=4 inFlight=2 p.fired=113 p.hits=437 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=173.9t · 147.3 µs/step
    railDuel: "dea9a5ec",
    // ships=2 inFlight=0 p.fired=11 p.hits=37 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=23.0t · 30.6 µs/step
    armourCorvettes: "acf1742a",
    // ships=2 inFlight=2 p.fired=24 p.hits=41 b.fired=22 b.hits=761 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=27.7t · 58.6 µs/step
    armourBeamCorvettes: "540f9fc2",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 15.5 µs/step
    armourRailCorvettes: "8680b797",
    // ships=2 inFlight=0 p.fired=8 p.hits=15 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=12.2t · 23.7 µs/step
    armourLanceCorvettes: "427f40a3",
    // ships=10 inFlight=0 p.fired=263 p.hits=1120 b.fired=1 b.hits=204 contacts=1522 bumps=1 rams=0 crashes=1 crippledCrashes=2 severed=10 culled=0 scrap=76.0t · 139.7 µs/step
    lanceDuel: "34dcd07a",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=84 b.hits=4163 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=1 scrap=55.9t · 80.8 µs/step
    beamDuel: "39c0fe9b",
    // ships=4 inFlight=50 p.fired=153 p.hits=439 b.fired=0 b.hits=0 contacts=302 bumps=2 rams=0 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=26.6t · 60.1 µs/step
    binary: "472df3da",
    // ships=7 inFlight=0 p.fired=251 p.hits=1258 b.fired=0 b.hits=0 contacts=1052 bumps=3 rams=0 crashes=1 crippledCrashes=0 severed=4 culled=0 scrap=34.0t · 57.0 µs/step
    kernels: "200cc242",
    // ships=13 inFlight=19 p.fired=119 p.hits=427 b.fired=0 b.hits=0 contacts=317 bumps=2 rams=0 crashes=1 crippledCrashes=0 severed=3 culled=0 scrap=47.2t · 77.4 µs/step
    asteroidField: "a228d2d5",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=21 inFlight=0 p.fired=550 p.hits=1647 b.fired=0 b.hits=0 contacts=16191 bumps=15 rams=0 crashes=6 crippledCrashes=10 severed=4 culled=1 scrap=122.4t · 1071.9 µs/step
    rivalMines: "c0c88863",
    // ships=22 inFlight=20 p.fired=117 p.hits=116 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.9t · 476.9 µs/step
    swarm: "2314a6f6",
    // ships=306 inFlight=142 p.fired=653 p.hits=953 b.fired=0 b.hits=0 contacts=155 bumps=1 rams=0 crashes=5 crippledCrashes=0 severed=5 culled=1 scrap=16.1t · 19768.3 µs/step
    superSwarm: "959b8c34",
    // ships=8 inFlight=0 p.fired=0 p.hits=65 b.fired=8 b.hits=403 contacts=253 bumps=1 rams=1 crashes=3 crippledCrashes=0 severed=3 culled=0 scrap=38.3t · 67.8 µs/step
    torpedoes: "777fdeab",
    // ships=10 inFlight=0 p.fired=0 p.hits=266 b.fired=6 b.hits=34 contacts=195 bumps=1 rams=0 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=31.1t · 100.9 µs/step
    torpedoesWarhead: "3e1df813",
    // ships=10 inFlight=0 p.fired=0 p.hits=197 b.fired=4 b.hits=69 contacts=8 bumps=0 rams=0 crashes=0 crippledCrashes=2 severed=0 culled=0 scrap=38.9t · 104.0 µs/step
    torpedoesShaped: "2e6a6341",
    // ships=3 inFlight=0 p.fired=3 p.hits=82 b.fired=0 b.hits=0 contacts=11 bumps=0 rams=1 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=51.5t · 77.7 µs/step
    torpedoesGunPlatform: "bccbccf0",
    // ships=5 inFlight=0 p.fired=2 p.hits=467 b.fired=0 b.hits=0 contacts=27 bumps=0 rams=0 crashes=1 crippledCrashes=1 severed=0 culled=0 scrap=66.8t · 117.3 µs/step
    torpedoesWarheadGunPlatform: "c2b30f23",
    // ships=10 inFlight=0 p.fired=2 p.hits=205 b.fired=0 b.hits=0 contacts=4 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=25.9t · 126.0 µs/step
    torpedoesShapedGunPlatform: "905e2355",
    // ships=14 inFlight=0 p.fired=60 p.hits=335 b.fired=0 b.hits=0 contacts=348 bumps=1 rams=0 crashes=1 crippledCrashes=0 severed=4 culled=0 scrap=31.6t · 307.7 µs/step
    torpedoBoatTorpedoes: "46fe30cf",
    // ships=5 inFlight=14 p.fired=223 p.hits=752 b.fired=0 b.hits=0 contacts=137 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=87.1t · 108.9 µs/step
    disarm: "04e76476",
    // ships=3 inFlight=0 p.fired=34 p.hits=104 b.fired=52 b.hits=1826 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=50.2t · 104.7 µs/step
    disarmBeams: "1f262940",
    // ships=5 inFlight=0 p.fired=140 p.hits=538 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=27.8t · 85.2 µs/step
    disarmRails: "1bb8380d",
    // ships=3 inFlight=65 p.fired=125 p.hits=340 b.fired=0 b.hits=0 contacts=915 bumps=6 rams=0 crashes=0 crippledCrashes=0 severed=9 culled=1 scrap=35.4t · 58.7 µs/step
    ordering: "b2ddd6d9",
    // ships=11 inFlight=0 p.fired=79 p.hits=255 b.fired=29 b.hits=957 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=88.9t · 160.5 µs/step
    standoff: "5af5fab2",
    // ships=22 inFlight=0 p.fired=311 p.hits=1451 b.fired=59 b.hits=2239 contacts=1887 bumps=20 rams=0 crashes=0 crippledCrashes=14 severed=23 culled=0 scrap=296.9t · 231.7 µs/step
    column: "9b8a96ec",
    // ships=4 inFlight=1 p.fired=12 p.hits=71 b.fired=0 b.hits=0 contacts=121 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=32.0t · 89.6 µs/step
    split: "8fb8138d",
    // ships=8 inFlight=0 p.fired=0 p.hits=22 b.fired=0 b.hits=0 contacts=4433 bumps=15 rams=0 crashes=0 crippledCrashes=33 severed=27 culled=0 scrap=65687.4t · 863.4 µs/step
    crash: "66f1436e",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=25 b.hits=1068 contacts=1284 bumps=1 rams=0 crashes=4 crippledCrashes=1 severed=4 culled=0 scrap=29.7t · 187.3 µs/step
    torchRun: "4be138f4",
    // ships=5 inFlight=65 p.fired=226 p.hits=939 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=52.2t · 126.9 µs/step
    hooked: "367b0ae7",
    // ships=2 inFlight=0 p.fired=11 p.hits=75 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=15.8t · 36.8 µs/step
    broadside: "6fd0f4d4",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 19.8 µs/step
    salvageRun: "25a2b1fd",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 5.7 µs/step
    mending: "ae2f4204",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 5.9 µs/step
    refitting: "8761e37c",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=204.3t · 44.5 µs/step
    catamaranRefits: "8669cbd3",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=33 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=108.3t · 35.5 µs/step
    scavenge: "21622bb3",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 30.8 µs/step
    bayRebuild: "d5b3efc7",
    // ships=5 inFlight=0 p.fired=17 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.8t · 52.4 µs/step
    factory: "6c94f399",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 11.1 µs/step
    shipyard: "ce9b0c62",
    // ships=5 inFlight=0 p.fired=18 p.hits=58 b.fired=0 b.hits=0 contacts=728 bumps=2 rams=0 crashes=5 crippledCrashes=1 severed=1 culled=0 scrap=0.5t · 107.4 µs/step
    rearm: "e55b806b",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 47.1 µs/step
    tanker: "e6f87a13",
    // ships=19 inFlight=0 p.fired=0 p.hits=174 b.fired=172 b.hits=5382 contacts=24 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=2 culled=0 scrap=17.6t · 368.5 µs/step
    beamCarrier: "1eeea424",
    // ships=2 inFlight=1 p.fired=72 p.hits=122 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 22.8 µs/step
    passes: "e33bc258",
    // ships=2 inFlight=1 p.fired=62 p.hits=103 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 21.8 µs/step
    circling: "fed97192",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 29.6 µs/step
    orbiting: "c47c9245",
};

/** The battles slow enough to need a test file each, so they run beside the rest. */
export const ALONE: readonly ScenarioName[] = ["superSwarm", "rivalMines"];

/** Fought twice, between them covering guns, beams, torpedoes, severing, welding, mining, bays and building. */
const RERUN: readonly ScenarioName[] = ["duel", "beamDuel", "torpedoes", "split", "hooked", "mining", "rearm", "factory"];

/** A scenario's checksums halfway through and at the end. */
function fight(name: ScenarioName): { half: number; end: number } {
    const scenario = SCENARIOS[name];
    const run = scenario.build();
    const halfway = Math.floor(scenario.steps / 2);
    for (let i = 0; i < halfway; i++) run.step();
    const half = run.checksum();
    for (let i = halfway; i < scenario.steps; i++) run.step();
    return { half, end: run.checksum() };
}

/** Each scenario against its recorded checksum, and fought again to the same state. */
export function goldenTests(names: readonly ScenarioName[]): void {
    describe("golden scenarios", () => {
        for (const name of names) {
            const scenario = SCENARIOS[name];
            // Kept for the rerun, which fights it itself if this test was filtered out.
            let first: { half: number; end: number } | undefined;

            it(
                `${name} matches its recorded checksum after ${scenario.steps} steps`,
                () => {
                    first = fight(name);
                    expect(formatChecksum(first.end)).toBe(GOLDEN[name]);
                },
                SCENARIO_TIMEOUT,
            );

            if (!RERUN.includes(name)) continue;
            it(
                `${name} reaches the same state halfway and at the end on a rerun`,
                () => {
                    const was = first ?? fight(name);
                    expect(fight(name)).toEqual(was);
                },
                SCENARIO_TIMEOUT,
            );
        }
    });
}
