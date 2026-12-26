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
    // ships=5 inFlight=18 p.fired=83 p.hits=174 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=140.5t · 121.5 µs/step
    railDuel: "913f937d",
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
    // ships=2 inFlight=35 p.fired=152 p.hits=192 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=19.5t · 61.7 µs/step
    binary: "bb72b236",
    // ships=4 inFlight=0 p.fired=184 p.hits=260 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=32.0t · 42.0 µs/step
    kernels: "5398b770",
    // ships=12 inFlight=0 p.fired=124 p.hits=186 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=32.7t · 90.2 µs/step
    asteroidField: "4bf5d06f",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=21 inFlight=25 p.fired=4783 p.hits=13881 b.fired=0 b.hits=0 contacts=2429 bumps=10 rams=0 crashes=4 crippledCrashes=19 severed=9 culled=3 scrap=417.7t · 632.7 µs/step
    rivalMines: "ea62e27b",
    // ships=22 inFlight=3 p.fired=145 p.hits=139 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=2 scrap=4.2t · 465.0 µs/step
    swarm: "2e631342",
    // ships=22 inFlight=472 p.fired=647 p.hits=198 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=3 scrap=9.9t · 691.2 µs/step
    ciwsSwarm: "95d2156c",
    // ships=302 inFlight=254 p.fired=719 p.hits=696 b.fired=0 b.hits=0 contacts=45 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=1 culled=1 scrap=13.3t · 22057.0 µs/step
    superSwarm: "93e742c2",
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
    // ships=15 inFlight=0 p.fired=148 p.hits=680 b.fired=0 b.hits=0 contacts=111 bumps=1 rams=0 crashes=2 crippledCrashes=1 severed=1 culled=0 scrap=57.4t · 253.8 µs/step
    torpedoBoatTorpedoes: "ce04772e",
    // ships=15 inFlight=20 p.fired=748 p.hits=183 b.fired=0 b.hits=0 contacts=4 bumps=0 rams=1 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=16.5t · 268.4 µs/step
    torpedoBoatCiws: "fe9cd41c",
    // ships=14 inFlight=48 p.fired=661 p.hits=239 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=34.3t · 243.6 µs/step
    torpedoBoatTorpedoesCiws: "82665b75",
    // ships=13 inFlight=0 p.fired=0 p.hits=50 b.fired=10 b.hits=629 contacts=19 bumps=0 rams=2 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=15.2t · 231.6 µs/step
    torpedoBoatBeams: "63981731",
    // ships=15 inFlight=0 p.fired=0 p.hits=237 b.fired=14 b.hits=443 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.7t · 219.7 µs/step
    torpedoBoatTorpedoesBeams: "3049a19a",
    // ships=7 inFlight=14 p.fired=151 p.hits=270 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=52.8t · 76.2 µs/step
    disarm: "c0559343",
    // ships=3 inFlight=0 p.fired=28 p.hits=38 b.fired=52 b.hits=2748 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=41.1t · 93.5 µs/step
    disarmBeams: "9fc1c88b",
    // ships=3 inFlight=31 p.fired=137 p.hits=275 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=49.5t · 50.5 µs/step
    disarmRails: "76873e70",
    // ships=2 inFlight=140 p.fired=200 p.hits=40 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 56.4 µs/step
    ordering: "19b84e4c",
    // ships=10 inFlight=0 p.fired=74 p.hits=129 b.fired=11 b.hits=681 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=1 scrap=116.2t · 135.0 µs/step
    standoff: "9b4d0bb5",
    // ships=12 inFlight=11 p.fired=275 p.hits=545 b.fired=26 b.hits=1879 contacts=542 bumps=3 rams=0 crashes=1 crippledCrashes=0 severed=8 culled=1 scrap=217.9t · 145.3 µs/step
    column: "fb3165a7",
    // ships=3 inFlight=1 p.fired=15 p.hits=75 b.fired=0 b.hits=0 contacts=11 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=1 scrap=35.5t · 72.7 µs/step
    split: "3d815a70",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 161.2 µs/step
    torchRun: "ebfa3fc6",
    // ships=4 inFlight=17 p.fired=116 p.hits=695 b.fired=0 b.hits=0 contacts=142 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=26.4t · 110.9 µs/step
    hooked: "d9952de0",
    // ships=2 inFlight=7 p.fired=94 p.hits=417 b.fired=0 b.hits=0 contacts=24 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=19.5t · 41.4 µs/step
    broadside: "2664de66",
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
    // ships=20 inFlight=0 p.fired=65 p.hits=158 b.fired=294 b.hits=8438 contacts=123 bumps=2 rams=0 crashes=5 crippledCrashes=0 severed=2 culled=0 scrap=9.8t · 422.7 µs/step
    beamCarrier: "04777af3",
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
