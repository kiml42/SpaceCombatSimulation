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
    // ships=3 inFlight=21 p.fired=137 p.hits=234 b.fired=0 b.hits=0 contacts=5 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=52.6t · 226.0 µs/step
    duel: "e7c742eb",
    // ships=3 inFlight=19 p.fired=122 p.hits=213 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=90.1t · 106.6 µs/step
    railDuel: "70a30042",
    // ships=2 inFlight=0 p.fired=20 p.hits=66 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=42.9t · 47.9 µs/step
    armourCorvettes: "5c993b77",
    // ships=2 inFlight=0 p.fired=12 p.hits=12 b.fired=25 b.hits=1133 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=13.9t · 62.4 µs/step
    armourBeamCorvettes: "a1736753",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.8 µs/step
    armourRailCorvettes: "8cbacfd7",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=283 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=45.6t · 33.3 µs/step
    armourLanceCorvettes: "8e2179b1",
    // ships=5 inFlight=0 p.fired=121 p.hits=256 b.fired=2 b.hits=425 contacts=125 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=4 culled=0 scrap=183.3t · 93.8 µs/step
    lanceDuel: "02dd3006",
    // ships=6 inFlight=0 p.fired=0 p.hits=5 b.fired=30 b.hits=2609 contacts=122 bumps=1 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=68.1t · 83.4 µs/step
    beamDuel: "21163f48",
    // ships=4 inFlight=36 p.fired=192 p.hits=307 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=69.0t · 59.7 µs/step
    farDuel: "032b4a48",
    // ships=3 inFlight=0 p.fired=125 p.hits=183 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=64.7t · 44.3 µs/step
    farEvadingDuel: "c1694e24",
    // ships=2 inFlight=26 p.fired=150 p.hits=180 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.1t · 50.8 µs/step
    binary: "a4adf1a2",
    // ships=4 inFlight=0 p.fired=151 p.hits=233 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=28.0t · 38.8 µs/step
    kernels: "0a01e09e",
    // ships=12 inFlight=0 p.fired=228 p.hits=368 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=37.0t · 75.9 µs/step
    asteroidField: "f98c299b",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=17 inFlight=46 p.fired=4806 p.hits=14131 b.fired=0 b.hits=0 contacts=189 bumps=6 rams=0 crashes=4 crippledCrashes=2 severed=3 culled=1 scrap=404.6t · 483.8 µs/step
    rivalMines: "09954eb9",
    // ships=22 inFlight=69 p.fired=139 p.hits=64 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.9t · 369.8 µs/step
    swarm: "f3c22c5b",
    // ships=21 inFlight=286 p.fired=347 p.hits=276 b.fired=0 b.hits=0 contacts=10 bumps=0 rams=0 crashes=0 crippledCrashes=2 severed=2 culled=2 scrap=9.0t · 345.0 µs/step
    ciwsSwarm: "0fb2f364",
    // ships=303 inFlight=254 p.fired=771 p.hits=793 b.fired=0 b.hits=0 contacts=46 bumps=1 rams=0 crashes=5 crippledCrashes=0 severed=2 culled=1 scrap=13.1t · 16107.4 µs/step
    superSwarm: "821fe06b",
    // ships=9 inFlight=0 p.fired=0 p.hits=51 b.fired=5 b.hits=918 contacts=122 bumps=1 rams=2 crashes=1 crippledCrashes=1 severed=2 culled=0 scrap=18.0t · 101.1 µs/step
    torpedoes: "8851a5a3",
    // ships=8 inFlight=0 p.fired=0 p.hits=487 b.fired=4 b.hits=123 contacts=9 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=32.1t · 117.4 µs/step
    torpedoesWarhead: "641c6c0f",
    // ships=11 inFlight=0 p.fired=0 p.hits=336 b.fired=7 b.hits=182 contacts=3 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=10.8t · 105.8 µs/step
    torpedoesShaped: "fb581de3",
    // ships=5 inFlight=0 p.fired=5 p.hits=73 b.fired=0 b.hits=0 contacts=8 bumps=0 rams=1 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=41.8t · 90.8 µs/step
    torpedoesGunPlatform: "58c52411",
    // ships=4 inFlight=0 p.fired=2 p.hits=433 b.fired=0 b.hits=0 contacts=9 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=71.1t · 110.1 µs/step
    torpedoesWarheadGunPlatform: "704a8dc0",
    // ships=9 inFlight=0 p.fired=2 p.hits=199 b.fired=0 b.hits=0 contacts=7 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=29.0t · 112.7 µs/step
    torpedoesShapedGunPlatform: "a3a2001b",
    // ships=11 inFlight=0 p.fired=29 p.hits=899 b.fired=0 b.hits=0 contacts=391 bumps=3 rams=0 crashes=0 crippledCrashes=5 severed=4 culled=0 scrap=102.1t · 323.1 µs/step
    torpedoBoatTorpedoes: "392512ce",
    // ships=4 inFlight=12 p.fired=128 p.hits=213 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=19.0t · 89.7 µs/step
    disarm: "a9321a8f",
    // ships=3 inFlight=0 p.fired=34 p.hits=41 b.fired=33 b.hits=1703 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=34.5t · 93.0 µs/step
    disarmBeams: "b862d868",
    // ships=4 inFlight=31 p.fired=136 p.hits=268 b.fired=0 b.hits=0 contacts=114 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=84.7t · 69.2 µs/step
    disarmRails: "1eb8edfe",
    // ships=2 inFlight=140 p.fired=200 p.hits=41 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 51.9 µs/step
    ordering: "79bb6a05",
    // ships=11 inFlight=1 p.fired=116 p.hits=235 b.fired=25 b.hits=1378 contacts=3 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=109.9t · 228.4 µs/step
    standoff: "de17d50b",
    // ships=11 inFlight=11 p.fired=185 p.hits=655 b.fired=35 b.hits=2147 contacts=610 bumps=5 rams=0 crashes=0 crippledCrashes=0 severed=11 culled=2 scrap=281.1t · 185.2 µs/step
    column: "6d40c999",
    // ships=3 inFlight=1 p.fired=15 p.hits=75 b.fired=0 b.hits=0 contacts=11 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=1 scrap=35.5t · 79.4 µs/step
    split: "3d815a70",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 180.0 µs/step
    torchRun: "ebfa3fc6",
    // ships=4 inFlight=13 p.fired=105 p.hits=679 b.fired=0 b.hits=0 contacts=93 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=24.3t · 106.5 µs/step
    hooked: "e801f03a",
    // ships=2 inFlight=0 p.fired=48 p.hits=198 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=17.7t · 43.4 µs/step
    broadside: "35f2d87b",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 35.7 µs/step
    salvageRun: "25a2b1fd",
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
    // ships=5 inFlight=6 p.fired=57 p.hits=44 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.3t · 79.7 µs/step
    rearm: "0abb1706",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=0 p.fired=51 p.hits=159 b.fired=272 b.hits=7957 contacts=124 bumps=3 rams=1 crashes=4 crippledCrashes=0 severed=2 culled=0 scrap=9.1t · 457.8 µs/step
    beamCarrier: "9a4262a5",
    // ships=2 inFlight=4 p.fired=71 p.hits=170 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 27.4 µs/step
    passes: "b1b00ed6",
    // ships=2 inFlight=0 p.fired=63 p.hits=120 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 22.2 µs/step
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
