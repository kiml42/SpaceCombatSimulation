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
    // ships=6 inFlight=14 p.fired=83 p.hits=157 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=144.2t · 318.4 µs/step
    duel: "81846faa",
    // ships=3 inFlight=0 p.fired=30 p.hits=59 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=43.2t · 185.6 µs/step
    railDuel: "28f33f51",
    // ships=2 inFlight=8 p.fired=21 p.hits=77 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=40.8t · 95.8 µs/step
    armourCorvettes: "1318ac4b",
    // ships=2 inFlight=0 p.fired=12 p.hits=15 b.fired=24 b.hits=1225 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=13.9t · 144.9 µs/step
    armourBeamCorvettes: "bcd715ce",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.8 µs/step
    armourRailCorvettes: "8cbacfd7",
    // ships=2 inFlight=0 p.fired=12 p.hits=17 b.fired=3 b.hits=288 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=49.0t · 80.1 µs/step
    armourLanceCorvettes: "0868355c",
    // ships=5 inFlight=19 p.fired=140 p.hits=234 b.fired=1 b.hits=218 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=72.8t · 211.1 µs/step
    lanceDuel: "f6412a1a",
    // ships=5 inFlight=0 p.fired=0 p.hits=3 b.fired=30 b.hits=2543 contacts=20 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=2 culled=0 scrap=68.8t · 182.6 µs/step
    beamDuel: "187b42e5",
    // ships=2 inFlight=0 p.fired=60 p.hits=112 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=22.3t · 85.9 µs/step
    binary: "51510c8f",
    // ships=4 inFlight=0 p.fired=110 p.hits=178 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=38.5t · 45.5 µs/step
    kernels: "018be06f",
    // ships=12 inFlight=0 p.fired=87 p.hits=147 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=32.3t · 74.8 µs/step
    asteroidField: "ac307921",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=20 inFlight=0 p.fired=610 p.hits=1305 b.fired=0 b.hits=0 contacts=2680 bumps=7 rams=0 crashes=13 crippledCrashes=4 severed=4 culled=2 scrap=-77.8t · 820.6 µs/step
    rivalMines: "5a795623",
    // ships=22 inFlight=41 p.fired=54 p.hits=41 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.6t · 410.1 µs/step
    swarm: "ea38e75c",
    // ships=302 inFlight=188 p.fired=591 p.hits=760 b.fired=0 b.hits=0 contacts=45 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=1 culled=1 scrap=11.6t · 16267.9 µs/step
    superSwarm: "d97f268e",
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
    // ships=11 inFlight=0 p.fired=31 p.hits=766 b.fired=0 b.hits=0 contacts=219 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=2 culled=0 scrap=95.4t · 266.7 µs/step
    torpedoBoatTorpedoes: "ab53bf82",
    // ships=6 inFlight=11 p.fired=141 p.hits=292 b.fired=0 b.hits=0 contacts=70 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=48.4t · 78.4 µs/step
    disarm: "9999de63",
    // ships=3 inFlight=0 p.fired=28 p.hits=32 b.fired=52 b.hits=2469 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=38.3t · 79.6 µs/step
    disarmBeams: "85fe08b3",
    // ships=3 inFlight=0 p.fired=18 p.hits=38 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=70.4t · 34.4 µs/step
    disarmRails: "ba276235",
    // ships=2 inFlight=2 p.fired=20 p.hits=2 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.5t · 35.2 µs/step
    ordering: "b583ad52",
    // ships=10 inFlight=28 p.fired=269 p.hits=591 b.fired=16 b.hits=801 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=127.2t · 201.8 µs/step
    standoff: "38053713",
    // ships=21 inFlight=11 p.fired=242 p.hits=517 b.fired=22 b.hits=1712 contacts=283 bumps=7 rams=0 crashes=1 crippledCrashes=0 severed=21 culled=1 scrap=409.2t · 171.2 µs/step
    column: "5f388d55",
    // ships=3 inFlight=0 p.fired=15 p.hits=78 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=29.7t · 67.3 µs/step
    split: "a20c5aca",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 123.4 µs/step
    torchRun: "48324d52",
    // ships=5 inFlight=27 p.fired=77 p.hits=554 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=14.5t · 84.6 µs/step
    hooked: "c4648897",
    // ships=2 inFlight=8 p.fired=24 p.hits=124 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=13.1t · 35.2 µs/step
    broadside: "5323a14c",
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
