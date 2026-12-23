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
    // ships=7 inFlight=12 p.fired=152 p.hits=299 b.fired=0 b.hits=0 contacts=318 bumps=6 rams=1 crashes=1 crippledCrashes=3 severed=5 culled=0 scrap=97.4t · 222.8 µs/step
    duel: "ae949081",
    // ships=4 inFlight=0 p.fired=42 p.hits=82 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=82.3t · 79.3 µs/step
    railDuel: "f978dbbc",
    // ships=2 inFlight=0 p.fired=21 p.hits=66 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=41.4t · 45.2 µs/step
    armourCorvettes: "f0f84cdd",
    // ships=2 inFlight=0 p.fired=12 p.hits=12 b.fired=25 b.hits=1133 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=13.9t · 62.4 µs/step
    armourBeamCorvettes: "a1736753",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.8 µs/step
    armourRailCorvettes: "8cbacfd7",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=288 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=48.6t · 38.3 µs/step
    armourLanceCorvettes: "191154bc",
    // ships=3 inFlight=10 p.fired=143 p.hits=237 b.fired=2 b.hits=277 contacts=271 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=116.7t · 117.2 µs/step
    lanceDuel: "90f35a5e",
    // ships=5 inFlight=0 p.fired=0 p.hits=6 b.fired=30 b.hits=2614 contacts=119 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=68.1t · 95.4 µs/step
    beamDuel: "05931ce7",
    // ships=3 inFlight=0 p.fired=105 p.hits=206 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=52.0t · 36.6 µs/step
    farDuel: "aa093ea3",
    // ships=4 inFlight=0 p.fired=165 p.hits=238 b.fired=0 b.hits=0 contacts=6 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=51.7t · 49.8 µs/step
    farEvadingDuel: "21853767",
    // ships=2 inFlight=28 p.fired=150 p.hits=177 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.3t · 55.3 µs/step
    binary: "d8ab43d5",
    // ships=4 inFlight=4 p.fired=194 p.hits=299 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=35.0t · 73.5 µs/step
    kernels: "b5dabf1f",
    // ships=12 inFlight=0 p.fired=170 p.hits=301 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=29.3t · 50.3 µs/step
    asteroidField: "e4410867",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=19 inFlight=31 p.fired=5176 p.hits=14715 b.fired=0 b.hits=0 contacts=2507 bumps=5 rams=0 crashes=7 crippledCrashes=6 severed=4 culled=2 scrap=395.3t · 1453.8 µs/step
    rivalMines: "f658a361",
    // ships=22 inFlight=33 p.fired=144 p.hits=61 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.3t · 443.0 µs/step
    swarm: "266a2f73",
    // ships=22 inFlight=268 p.fired=310 p.hits=117 b.fired=0 b.hits=0 contacts=14 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=2 scrap=6.2t · 387.6 µs/step
    ciwsSwarm: "cf5cde98",
    // ships=302 inFlight=168 p.fired=472 p.hits=460 b.fired=0 b.hits=0 contacts=45 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=1 culled=1 scrap=8.9t · 16287.2 µs/step
    superSwarm: "409f8144",
    // ships=10 inFlight=0 p.fired=0 p.hits=74 b.fired=5 b.hits=840 contacts=441 bumps=4 rams=2 crashes=3 crippledCrashes=0 severed=4 culled=0 scrap=22.5t · 125.2 µs/step
    torpedoes: "8d2fb320",
    // ships=10 inFlight=0 p.fired=0 p.hits=381 b.fired=7 b.hits=154 contacts=3 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=31.8t · 151.5 µs/step
    torpedoesWarhead: "04984186",
    // ships=10 inFlight=0 p.fired=0 p.hits=289 b.fired=8 b.hits=213 contacts=6 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=10.8t · 102.5 µs/step
    torpedoesShaped: "6dd1fc08",
    // ships=5 inFlight=0 p.fired=7 p.hits=74 b.fired=0 b.hits=0 contacts=9 bumps=0 rams=2 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=42.2t · 75.2 µs/step
    torpedoesGunPlatform: "80a008e6",
    // ships=4 inFlight=0 p.fired=2 p.hits=433 b.fired=0 b.hits=0 contacts=9 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=71.1t · 88.5 µs/step
    torpedoesWarheadGunPlatform: "737ccea2",
    // ships=9 inFlight=0 p.fired=2 p.hits=199 b.fired=0 b.hits=0 contacts=7 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=29.0t · 89.1 µs/step
    torpedoesShapedGunPlatform: "d0cea524",
    // ships=13 inFlight=0 p.fired=70 p.hits=719 b.fired=0 b.hits=0 contacts=181 bumps=0 rams=0 crashes=3 crippledCrashes=0 severed=2 culled=0 scrap=63.6t · 261.9 µs/step
    torpedoBoatTorpedoes: "0df289a1",
    // ships=4 inFlight=24 p.fired=123 p.hits=264 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=30.8t · 79.3 µs/step
    disarm: "4ee49be7",
    // ships=3 inFlight=0 p.fired=32 p.hits=43 b.fired=47 b.hits=2171 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=36.7t · 75.8 µs/step
    disarmBeams: "b57e6d7c",
    // ships=3 inFlight=22 p.fired=125 p.hits=269 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=12.3t · 57.0 µs/step
    disarmRails: "122766ef",
    // ships=2 inFlight=140 p.fired=200 p.hits=41 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 62.5 µs/step
    ordering: "094719fd",
    // ships=11 inFlight=0 p.fired=142 p.hits=271 b.fired=9 b.hits=526 contacts=69 bumps=1 rams=2 crashes=0 crippledCrashes=0 severed=3 culled=1 scrap=185.0t · 136.5 µs/step
    standoff: "19cc6360",
    // ships=19 inFlight=17 p.fired=203 p.hits=458 b.fired=24 b.hits=1919 contacts=360 bumps=3 rams=1 crashes=4 crippledCrashes=3 severed=14 culled=1 scrap=251.7t · 156.4 µs/step
    column: "c3880d36",
    // ships=3 inFlight=1 p.fired=16 p.hits=73 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=27.5t · 81.0 µs/step
    split: "bf83a4ec",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 146.3 µs/step
    torchRun: "0ac33d4d",
    // ships=6 inFlight=30 p.fired=76 p.hits=417 b.fired=0 b.hits=0 contacts=66 bumps=2 rams=0 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=20.5t · 107.0 µs/step
    hooked: "f919099c",
    // ships=2 inFlight=8 p.fired=70 p.hits=282 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=18.4t · 40.4 µs/step
    broadside: "af8d886a",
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
    // ships=5 inFlight=6 p.fired=57 p.hits=44 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.3t · 76.0 µs/step
    rearm: "b756a4cf",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=0 p.fired=24 p.hits=64 b.fired=322 b.hits=9342 contacts=113 bumps=2 rams=0 crashes=3 crippledCrashes=0 severed=2 culled=0 scrap=8.9t · 431.6 µs/step
    beamCarrier: "00a5bc67",
    // ships=2 inFlight=2 p.fired=71 p.hits=177 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 20.4 µs/step
    passes: "6827b87e",
    // ships=2 inFlight=0 p.fired=63 p.hits=107 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 17.5 µs/step
    circling: "df83ed67",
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
