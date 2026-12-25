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
    // ships=10 inFlight=0 p.fired=131 p.hits=274 b.fired=0 b.hits=0 contacts=1130 bumps=5 rams=0 crashes=9 crippledCrashes=15 severed=12 culled=0 scrap=98.7t · 254.3 µs/step
    duel: "6555fd06",
    // ships=4 inFlight=18 p.fired=64 p.hits=130 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=123.3t · 90.9 µs/step
    railDuel: "37398655",
    // ships=2 inFlight=0 p.fired=20 p.hits=66 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=42.9t · 47.9 µs/step
    armourCorvettes: "5c993b77",
    // ships=2 inFlight=0 p.fired=12 p.hits=12 b.fired=25 b.hits=1133 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=13.9t · 62.4 µs/step
    armourBeamCorvettes: "a1736753",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.8 µs/step
    armourRailCorvettes: "8cbacfd7",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=283 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=45.6t · 36.0 µs/step
    armourLanceCorvettes: "8e2179b1",
    // ships=11 inFlight=0 p.fired=124 p.hits=222 b.fired=3 b.hits=452 contacts=229 bumps=2 rams=0 crashes=6 crippledCrashes=5 severed=9 culled=0 scrap=182.3t · 65.6 µs/step
    lanceDuel: "d3ee928d",
    // ships=6 inFlight=0 p.fired=0 p.hits=5 b.fired=30 b.hits=2609 contacts=122 bumps=1 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=68.1t · 65.2 µs/step
    beamDuel: "21163f48",
    // ships=4 inFlight=36 p.fired=192 p.hits=307 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=69.0t · 59.7 µs/step
    farDuel: "032b4a48",
    // ships=3 inFlight=0 p.fired=125 p.hits=183 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=64.7t · 44.3 µs/step
    farEvadingDuel: "c1694e24",
    // ships=2 inFlight=26 p.fired=150 p.hits=180 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.1t · 48.0 µs/step
    binary: "0e6cbff6",
    // ships=4 inFlight=0 p.fired=130 p.hits=172 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=25.9t · 34.4 µs/step
    kernels: "33e28ecf",
    // ships=12 inFlight=0 p.fired=206 p.hits=291 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=34.4t · 79.6 µs/step
    asteroidField: "3d7801e4",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=17 inFlight=46 p.fired=4806 p.hits=14131 b.fired=0 b.hits=0 contacts=189 bumps=6 rams=0 crashes=4 crippledCrashes=2 severed=3 culled=1 scrap=404.6t · 445.8 µs/step
    rivalMines: "09954eb9",
    // ships=22 inFlight=58 p.fired=181 p.hits=82 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.1t · 401.0 µs/step
    swarm: "54e08679",
    // ships=20 inFlight=497 p.fired=669 p.hits=248 b.fired=0 b.hits=0 contacts=51 bumps=0 rams=0 crashes=0 crippledCrashes=1 severed=5 culled=5 scrap=17.8t · 344.6 µs/step
    ciwsSwarm: "920ebd45",
    // ships=305 inFlight=204 p.fired=734 p.hits=867 b.fired=0 b.hits=0 contacts=215 bumps=1 rams=0 crashes=5 crippledCrashes=1 severed=4 culled=1 scrap=16.8t · 16718.5 µs/step
    superSwarm: "356a9316",
    // ships=9 inFlight=0 p.fired=0 p.hits=51 b.fired=5 b.hits=918 contacts=113 bumps=1 rams=2 crashes=1 crippledCrashes=1 severed=2 culled=0 scrap=18.0t · 94.3 µs/step
    torpedoes: "7733581a",
    // ships=8 inFlight=0 p.fired=0 p.hits=491 b.fired=4 b.hits=93 contacts=137 bumps=1 rams=0 crashes=3 crippledCrashes=1 severed=3 culled=0 scrap=42.5t · 118.4 µs/step
    torpedoesWarhead: "25f288ea",
    // ships=11 inFlight=0 p.fired=0 p.hits=349 b.fired=9 b.hits=228 contacts=3 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=9.8t · 75.2 µs/step
    torpedoesShaped: "73d96e47",
    // ships=5 inFlight=0 p.fired=5 p.hits=73 b.fired=0 b.hits=0 contacts=8 bumps=0 rams=1 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=41.8t · 111.4 µs/step
    torpedoesGunPlatform: "58c52411",
    // ships=4 inFlight=0 p.fired=2 p.hits=433 b.fired=0 b.hits=0 contacts=9 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=71.1t · 98.3 µs/step
    torpedoesWarheadGunPlatform: "704a8dc0",
    // ships=9 inFlight=0 p.fired=2 p.hits=199 b.fired=0 b.hits=0 contacts=7 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=29.0t · 94.8 µs/step
    torpedoesShapedGunPlatform: "a3a2001b",
    // ships=11 inFlight=0 p.fired=133 p.hits=499 b.fired=0 b.hits=0 contacts=75 bumps=1 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=61.6t · 273.2 µs/step
    torpedoBoatTorpedoes: "ca4a6ce6",
    // ships=17 inFlight=10 p.fired=699 p.hits=183 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.2t · 260.8 µs/step
    torpedoBoatCiws: "4cbaaef2",
    // ships=14 inFlight=7 p.fired=531 p.hits=282 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=35.5t · 260.6 µs/step
    torpedoBoatTorpedoesCiws: "234ff943",
    // ships=13 inFlight=0 p.fired=0 p.hits=50 b.fired=10 b.hits=629 contacts=19 bumps=0 rams=2 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=15.2t · 231.6 µs/step
    torpedoBoatBeams: "63981731",
    // ships=15 inFlight=0 p.fired=0 p.hits=237 b.fired=14 b.hits=443 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.7t · 219.7 µs/step
    torpedoBoatTorpedoesBeams: "3049a19a",
    // ships=4 inFlight=13 p.fired=134 p.hits=236 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=42.1t · 89.0 µs/step
    disarm: "8fef5f58",
    // ships=3 inFlight=0 p.fired=28 p.hits=38 b.fired=52 b.hits=2748 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=41.1t · 93.5 µs/step
    disarmBeams: "9fc1c88b",
    // ships=3 inFlight=26 p.fired=142 p.hits=236 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=23.7t · 64.1 µs/step
    disarmRails: "6d0034c4",
    // ships=2 inFlight=140 p.fired=200 p.hits=41 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 51.9 µs/step
    ordering: "79bb6a05",
    // ships=10 inFlight=0 p.fired=140 p.hits=163 b.fired=13 b.hits=868 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=118.9t · 162.3 µs/step
    standoff: "e94b96cb",
    // ships=12 inFlight=0 p.fired=168 p.hits=413 b.fired=26 b.hits=1776 contacts=664 bumps=4 rams=0 crashes=0 crippledCrashes=1 severed=6 culled=0 scrap=286.3t · 121.9 µs/step
    column: "5a24cf97",
    // ships=3 inFlight=1 p.fired=15 p.hits=75 b.fired=0 b.hits=0 contacts=11 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=1 scrap=35.5t · 72.7 µs/step
    split: "3d815a70",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 161.2 µs/step
    torchRun: "ebfa3fc6",
    // ships=4 inFlight=17 p.fired=116 p.hits=695 b.fired=0 b.hits=0 contacts=142 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=26.4t · 110.9 µs/step
    hooked: "d9952de0",
    // ships=2 inFlight=0 p.fired=48 p.hits=198 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=17.7t · 36.4 µs/step
    broadside: "35f2d87b",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 35.7 µs/step
    salvageRun: "25a2b1fd",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.4t · 85.5 µs/step
    leap: "ae50e685",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 5.7 µs/step
    mending: "ae2f4204",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 5.9 µs/step
    refitting: "8761e37c",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=144.1t · 34.4 µs/step
    catamaranRefits: "a803ed0c",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=33 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=108.3t · 73.1 µs/step
    scavenge: "21622bb3",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 76.5 µs/step
    padRebuild: "fe61cff2",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.4t · 26.6 µs/step
    factory: "aacb6e3c",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 11.1 µs/step
    shipyard: "ce9b0c62",
    // ships=5 inFlight=6 p.fired=57 p.hits=44 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.3t · 85.2 µs/step
    rearm: "0abb1706",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=0 p.fired=51 p.hits=159 b.fired=272 b.hits=7957 contacts=124 bumps=3 rams=1 crashes=4 crippledCrashes=0 severed=2 culled=0 scrap=9.1t · 440.2 µs/step
    beamCarrier: "9a4262a5",
    // ships=2 inFlight=4 p.fired=71 p.hits=170 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 18.9 µs/step
    passes: "b1b00ed6",
    // ships=2 inFlight=0 p.fired=63 p.hits=120 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 18.8 µs/step
    circling: "38350610",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 43.7 µs/step
    orbiting: "c47c9245",
};

/** The battles slow enough to need a test file each, so they run beside the rest. */
export const ALONE: readonly ScenarioName[] = ["superSwarm", "rivalMines"];

/** Fought twice, between them covering guns, beams, torpedoes, severing, welding, mining, pads and building. */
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
