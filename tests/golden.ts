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
    // ships=3 inFlight=24 p.fired=140 p.hits=242 b.fired=0 b.hits=0 contacts=23 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=48.8t · 239.6 µs/step
    duel: "f9028934",
    // ships=4 inFlight=0 p.fired=42 p.hits=82 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=82.3t · 117.5 µs/step
    railDuel: "544b2d29",
    // ships=2 inFlight=0 p.fired=20 p.hits=66 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=42.9t · 47.9 µs/step
    armourCorvettes: "5c993b77",
    // ships=2 inFlight=0 p.fired=12 p.hits=12 b.fired=25 b.hits=1133 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=13.9t · 62.4 µs/step
    armourBeamCorvettes: "a1736753",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.8 µs/step
    armourRailCorvettes: "8cbacfd7",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=288 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=48.6t · 38.3 µs/step
    armourLanceCorvettes: "191154bc",
    // ships=8 inFlight=9 p.fired=122 p.hits=278 b.fired=3 b.hits=401 contacts=585 bumps=5 rams=0 crashes=2 crippledCrashes=3 severed=10 culled=0 scrap=296.0t · 105.7 µs/step
    lanceDuel: "ccbdf903",
    // ships=5 inFlight=0 p.fired=0 p.hits=6 b.fired=30 b.hits=2614 contacts=119 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=68.1t · 95.4 µs/step
    beamDuel: "05931ce7",
    // ships=4 inFlight=36 p.fired=192 p.hits=307 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=69.0t · 59.7 µs/step
    farDuel: "032b4a48",
    // ships=3 inFlight=0 p.fired=125 p.hits=183 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=64.7t · 44.3 µs/step
    farEvadingDuel: "c1694e24",
    // ships=2 inFlight=26 p.fired=150 p.hits=180 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.1t · 46.2 µs/step
    binary: "3faa0756",
    // ships=4 inFlight=1 p.fired=201 p.hits=326 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.3t · 64.1 µs/step
    kernels: "98e7007e",
    // ships=12 inFlight=0 p.fired=201 p.hits=324 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=31.7t · 59.3 µs/step
    asteroidField: "44319195",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=23 inFlight=19 p.fired=5077 p.hits=15284 b.fired=0 b.hits=0 contacts=1049 bumps=3 rams=0 crashes=6 crippledCrashes=8 severed=3 culled=1 scrap=412.4t · 942.7 µs/step
    rivalMines: "1318d2d6",
    // ships=22 inFlight=39 p.fired=143 p.hits=75 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 425.7 µs/step
    swarm: "2053dcfa",
    // ships=22 inFlight=270 p.fired=310 p.hits=124 b.fired=0 b.hits=0 contacts=14 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=2 scrap=6.6t · 410.1 µs/step
    ciwsSwarm: "926cb824",
    // ships=303 inFlight=252 p.fired=752 p.hits=962 b.fired=0 b.hits=0 contacts=129 bumps=1 rams=0 crashes=5 crippledCrashes=0 severed=2 culled=1 scrap=13.2t · 18855.5 µs/step
    superSwarm: "34fdfe71",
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
    // ships=12 inFlight=0 p.fired=65 p.hits=676 b.fired=0 b.hits=0 contacts=335 bumps=2 rams=0 crashes=1 crippledCrashes=1 severed=4 culled=0 scrap=77.7t · 311.9 µs/step
    torpedoBoatTorpedoes: "c7718c03",
    // ships=14 inFlight=0 p.fired=471 p.hits=189 b.fired=0 b.hits=0 contacts=54 bumps=0 rams=2 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=22.5t · 321.9 µs/step
    torpedoBoatCiws: "dccf7eb7",
    // ships=16 inFlight=8 p.fired=389 p.hits=252 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=31.4t · 241.5 µs/step
    torpedoBoatTorpedoesCiws: "29e15737",
    // ships=4 inFlight=11 p.fired=152 p.hits=348 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=35.3t · 93.4 µs/step
    disarm: "21c881b0",
    // ships=3 inFlight=0 p.fired=34 p.hits=40 b.fired=52 b.hits=2633 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 80.1 µs/step
    disarmBeams: "6ec39b83",
    // ships=3 inFlight=35 p.fired=140 p.hits=274 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=19.4t · 58.6 µs/step
    disarmRails: "6c14738e",
    // ships=2 inFlight=140 p.fired=200 p.hits=41 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 51.9 µs/step
    ordering: "79bb6a05",
    // ships=10 inFlight=0 p.fired=184 p.hits=165 b.fired=11 b.hits=740 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=151.6t · 190.6 µs/step
    standoff: "2c4a71d7",
    // ships=10 inFlight=32 p.fired=317 p.hits=694 b.fired=23 b.hits=1707 contacts=305 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=4 culled=1 scrap=205.3t · 180.6 µs/step
    column: "e261fa2e",
    // ships=3 inFlight=1 p.fired=16 p.hits=73 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=27.7t · 67.0 µs/step
    split: "3d54d011",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 146.3 µs/step
    torchRun: "0ac33d4d",
    // ships=6 inFlight=31 p.fired=78 p.hits=436 b.fired=0 b.hits=0 contacts=62 bumps=2 rams=0 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=20.8t · 142.0 µs/step
    hooked: "83aac818",
    // ships=2 inFlight=0 p.fired=50 p.hits=194 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=17.0t · 37.6 µs/step
    broadside: "5e150edb",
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
