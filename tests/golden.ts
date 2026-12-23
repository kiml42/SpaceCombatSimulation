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
    // ships=7 inFlight=26 p.fired=139 p.hits=313 b.fired=0 b.hits=0 contacts=792 bumps=4 rams=0 crashes=3 crippledCrashes=0 severed=4 culled=0 scrap=78.9t · 207.9 µs/step
    duel: "044ca5ef",
    // ships=3 inFlight=0 p.fired=30 p.hits=60 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=42.8t · 97.4 µs/step
    railDuel: "753df5d1",
    // ships=2 inFlight=0 p.fired=21 p.hits=74 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=44.1t · 52.6 µs/step
    armourCorvettes: "dc1e64c5",
    // ships=2 inFlight=0 p.fired=12 p.hits=15 b.fired=24 b.hits=1225 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=13.9t · 144.9 µs/step
    armourBeamCorvettes: "bcd715ce",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.8 µs/step
    armourRailCorvettes: "8cbacfd7",
    // ships=2 inFlight=0 p.fired=12 p.hits=17 b.fired=3 b.hits=288 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=49.0t · 80.1 µs/step
    armourLanceCorvettes: "0868355c",
    // ships=5 inFlight=10 p.fired=142 p.hits=230 b.fired=2 b.hits=253 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=106.4t · 111.5 µs/step
    lanceDuel: "9744fe69",
    // ships=5 inFlight=0 p.fired=0 p.hits=3 b.fired=30 b.hits=2543 contacts=20 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=2 culled=0 scrap=68.8t · 182.6 µs/step
    beamDuel: "187b42e5",
    // ships=2 inFlight=0 p.fired=60 p.hits=113 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=23.0t · 47.0 µs/step
    binary: "6ebb6fd1",
    // ships=4 inFlight=0 p.fired=137 p.hits=261 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=43.3t · 66.1 µs/step
    kernels: "314deeee",
    // ships=12 inFlight=0 p.fired=96 p.hits=171 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=40.0t · 52.2 µs/step
    asteroidField: "ab5d3030",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=21 inFlight=0 p.fired=797 p.hits=1429 b.fired=0 b.hits=0 contacts=225 bumps=6 rams=0 crashes=8 crippledCrashes=6 severed=6 culled=5 scrap=-96.2t · 672.4 µs/step
    rivalMines: "2456a535",
    // ships=22 inFlight=32 p.fired=54 p.hits=34 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.5t · 379.8 µs/step
    swarm: "4f3e4b17",
    // ships=303 inFlight=174 p.fired=581 p.hits=727 b.fired=0 b.hits=0 contacts=45 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=2 culled=1 scrap=12.1t · 15690.5 µs/step
    superSwarm: "d9aab05d",
    // ships=8 inFlight=0 p.fired=0 p.hits=909 b.fired=6 b.hits=963 contacts=116 bumps=1 rams=0 crashes=4 crippledCrashes=0 severed=2 culled=0 scrap=25.4t · 129.3 µs/step
    torpedoes: "48abb0ff",
    // ships=9 inFlight=0 p.fired=0 p.hits=421 b.fired=6 b.hits=57 contacts=78 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=38.7t · 137.7 µs/step
    torpedoesWarhead: "277fcd13",
    // ships=10 inFlight=0 p.fired=0 p.hits=284 b.fired=11 b.hits=213 contacts=5 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=11.0t · 90.7 µs/step
    torpedoesShaped: "16a011f9",
    // ships=4 inFlight=0 p.fired=4 p.hits=74 b.fired=0 b.hits=0 contacts=11 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=50.0t · 82.9 µs/step
    torpedoesGunPlatform: "19e4cf9c",
    // ships=4 inFlight=0 p.fired=2 p.hits=526 b.fired=0 b.hits=0 contacts=121 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=68.1t · 89.3 µs/step
    torpedoesWarheadGunPlatform: "d8670e00",
    // ships=7 inFlight=0 p.fired=1 p.hits=90 b.fired=0 b.hits=0 contacts=8 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=27.5t · 79.9 µs/step
    torpedoesShapedGunPlatform: "02cb70a9",
    // ships=11 inFlight=0 p.fired=35 p.hits=694 b.fired=0 b.hits=0 contacts=96 bumps=0 rams=0 crashes=0 crippledCrashes=2 severed=1 culled=0 scrap=85.4t · 244.2 µs/step
    torpedoBoatTorpedoes: "49069fad",
    // ships=4 inFlight=13 p.fired=158 p.hits=346 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=34.9t · 80.0 µs/step
    disarm: "1792f72c",
    // ships=3 inFlight=0 p.fired=28 p.hits=35 b.fired=51 b.hits=2520 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=38.0t · 69.5 µs/step
    disarmBeams: "e990bff7",
    // ships=3 inFlight=0 p.fired=18 p.hits=36 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=48.7t · 31.6 µs/step
    disarmRails: "55bce88f",
    // ships=2 inFlight=2 p.fired=20 p.hits=2 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.5t · 35.4 µs/step
    ordering: "d7d3832a",
    // ships=11 inFlight=0 p.fired=71 p.hits=181 b.fired=13 b.hits=820 contacts=25 bumps=1 rams=0 crashes=2 crippledCrashes=1 severed=3 culled=2 scrap=87.2t · 139.7 µs/step
    standoff: "0353a6c2",
    // ships=18 inFlight=33 p.fired=274 p.hits=539 b.fired=21 b.hits=1396 contacts=360 bumps=4 rams=0 crashes=0 crippledCrashes=2 severed=14 culled=0 scrap=269.2t · 150.2 µs/step
    column: "ccd7d125",
    // ships=3 inFlight=0 p.fired=15 p.hits=63 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=27.6t · 72.4 µs/step
    split: "f3ff613c",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 123.4 µs/step
    torchRun: "48324d52",
    // ships=5 inFlight=26 p.fired=77 p.hits=547 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=14.5t · 100.3 µs/step
    hooked: "d46737ae",
    // ships=2 inFlight=0 p.fired=20 p.hits=90 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=13.4t · 32.2 µs/step
    broadside: "b21c097f",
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
    // ships=5 inFlight=5 p.fired=42 p.hits=39 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.3t · 77.2 µs/step
    rearm: "f270535b",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=0 p.fired=26 p.hits=62 b.fired=293 b.hits=7433 contacts=117 bumps=2 rams=0 crashes=3 crippledCrashes=0 severed=2 culled=0 scrap=9.4t · 391.6 µs/step
    beamCarrier: "6a9e92d0",
    // ships=2 inFlight=2 p.fired=71 p.hits=155 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 18.6 µs/step
    passes: "ff99a8ae",
    // ships=2 inFlight=1 p.fired=62 p.hits=95 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 17.7 µs/step
    circling: "c49a691a",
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
