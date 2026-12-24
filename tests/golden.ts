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
    // ships=13 inFlight=1 p.fired=135 p.hits=284 b.fired=0 b.hits=0 contacts=838 bumps=5 rams=0 crashes=11 crippledCrashes=19 severed=12 culled=0 scrap=98.2t · 249.0 µs/step
    duel: "b4d8648d",
    // ships=5 inFlight=18 p.fired=83 p.hits=186 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=139.5t · 123.9 µs/step
    railDuel: "1facb419",
    // ships=2 inFlight=0 p.fired=20 p.hits=66 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=42.9t · 47.9 µs/step
    armourCorvettes: "5c993b77",
    // ships=2 inFlight=0 p.fired=12 p.hits=12 b.fired=25 b.hits=1133 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=13.9t · 62.4 µs/step
    armourBeamCorvettes: "a1736753",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.8 µs/step
    armourRailCorvettes: "8cbacfd7",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=288 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=48.6t · 38.3 µs/step
    armourLanceCorvettes: "191154bc",
    // ships=8 inFlight=9 p.fired=122 p.hits=278 b.fired=3 b.hits=401 contacts=585 bumps=5 rams=0 crashes=2 crippledCrashes=3 severed=10 culled=0 scrap=296.0t · 79.7 µs/step
    lanceDuel: "ccbdf903",
    // ships=5 inFlight=0 p.fired=0 p.hits=6 b.fired=30 b.hits=2614 contacts=119 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=68.1t · 95.4 µs/step
    beamDuel: "05931ce7",
    // ships=4 inFlight=36 p.fired=192 p.hits=307 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=69.0t · 59.7 µs/step
    farDuel: "032b4a48",
    // ships=3 inFlight=0 p.fired=125 p.hits=183 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=64.7t · 44.3 µs/step
    farEvadingDuel: "c1694e24",
    // ships=2 inFlight=35 p.fired=152 p.hits=192 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=19.5t · 54.6 µs/step
    binary: "bb72b236",
    // ships=4 inFlight=0 p.fired=184 p.hits=260 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=32.0t · 38.7 µs/step
    kernels: "5398b770",
    // ships=12 inFlight=0 p.fired=124 p.hits=186 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=32.7t · 76.8 µs/step
    asteroidField: "4bf5d06f",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=22 inFlight=29 p.fired=4526 p.hits=13352 b.fired=0 b.hits=0 contacts=6981 bumps=8 rams=0 crashes=12 crippledCrashes=6 severed=6 culled=2 scrap=389.9t · 1228.7 µs/step
    rivalMines: "c3c7d937",
    // ships=22 inFlight=33 p.fired=208 p.hits=121 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.7t · 411.9 µs/step
    swarm: "338f128e",
    // ships=23 inFlight=371 p.fired=530 p.hits=283 b.fired=0 b.hits=0 contacts=125 bumps=1 rams=0 crashes=1 crippledCrashes=0 severed=5 culled=4 scrap=14.3t · 413.2 µs/step
    ciwsSwarm: "a9b5c0a7",
    // ships=303 inFlight=250 p.fired=779 p.hits=792 b.fired=0 b.hits=0 contacts=75 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=2 culled=1 scrap=14.0t · 18837.0 µs/step
    superSwarm: "d49af27e",
    // ships=10 inFlight=0 p.fired=0 p.hits=74 b.fired=5 b.hits=840 contacts=441 bumps=4 rams=2 crashes=3 crippledCrashes=0 severed=4 culled=0 scrap=22.5t · 104.0 µs/step
    torpedoes: "8d2fb320",
    // ships=7 inFlight=0 p.fired=0 p.hits=427 b.fired=5 b.hits=52 contacts=11 bumps=0 rams=0 crashes=1 crippledCrashes=1 severed=1 culled=0 scrap=36.3t · 119.8 µs/step
    torpedoesWarhead: "2fff41d3",
    // ships=10 inFlight=0 p.fired=0 p.hits=289 b.fired=8 b.hits=199 contacts=6 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=10.8t · 84.9 µs/step
    torpedoesShaped: "d2ef13b1",
    // ships=5 inFlight=0 p.fired=7 p.hits=74 b.fired=0 b.hits=0 contacts=9 bumps=0 rams=2 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=42.2t · 75.2 µs/step
    torpedoesGunPlatform: "80a008e6",
    // ships=4 inFlight=0 p.fired=2 p.hits=433 b.fired=0 b.hits=0 contacts=9 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=71.1t · 88.5 µs/step
    torpedoesWarheadGunPlatform: "737ccea2",
    // ships=9 inFlight=0 p.fired=2 p.hits=199 b.fired=0 b.hits=0 contacts=7 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=29.0t · 89.1 µs/step
    torpedoesShapedGunPlatform: "d0cea524",
    // ships=8 inFlight=0 p.fired=153 p.hits=618 b.fired=0 b.hits=0 contacts=9 bumps=0 rams=0 crashes=0 crippledCrashes=1 severed=0 culled=0 scrap=92.4t · 308.7 µs/step
    torpedoBoatTorpedoes: "98f25b39",
    // ships=14 inFlight=20 p.fired=644 p.hits=183 b.fired=0 b.hits=0 contacts=5 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=15.4t · 212.7 µs/step
    torpedoBoatCiws: "bb63f802",
    // ships=13 inFlight=19 p.fired=537 p.hits=246 b.fired=0 b.hits=0 contacts=6 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=37.7t · 228.2 µs/step
    torpedoBoatTorpedoesCiws: "5995ebf9",
    // ships=13 inFlight=0 p.fired=0 p.hits=50 b.fired=10 b.hits=629 contacts=19 bumps=0 rams=2 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=15.2t · 231.6 µs/step
    torpedoBoatBeams: "63981731",
    // ships=15 inFlight=0 p.fired=0 p.hits=237 b.fired=14 b.hits=443 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.7t · 198.2 µs/step
    torpedoBoatTorpedoesBeams: "3049a19a",
    // ships=4 inFlight=11 p.fired=109 p.hits=180 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=87.0t · 94.5 µs/step
    disarm: "6e868ba9",
    // ships=3 inFlight=0 p.fired=28 p.hits=35 b.fired=53 b.hits=2769 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=37.8t · 71.1 µs/step
    disarmBeams: "649ca1fd",
    // ships=3 inFlight=29 p.fired=137 p.hits=284 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=25.1t · 60.1 µs/step
    disarmRails: "fedeacea",
    // ships=2 inFlight=140 p.fired=200 p.hits=40 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 71.6 µs/step
    ordering: "19b84e4c",
    // ships=11 inFlight=0 p.fired=93 p.hits=126 b.fired=10 b.hits=763 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=121.3t · 183.0 µs/step
    standoff: "b212794f",
    // ships=13 inFlight=10 p.fired=275 p.hits=548 b.fired=26 b.hits=1881 contacts=602 bumps=4 rams=0 crashes=1 crippledCrashes=0 severed=10 culled=1 scrap=246.2t · 181.4 µs/step
    column: "ab03bfbf",
    // ships=3 inFlight=1 p.fired=16 p.hits=73 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=27.7t · 67.0 µs/step
    split: "3d54d011",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 146.3 µs/step
    torchRun: "0ac33d4d",
    // ships=4 inFlight=35 p.fired=93 p.hits=526 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=18.5t · 132.1 µs/step
    hooked: "6404ee47",
    // ships=3 inFlight=1 p.fired=68 p.hits=286 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=23.3t · 48.6 µs/step
    broadside: "538e72f8",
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
    // ships=20 inFlight=0 p.fired=43 p.hits=120 b.fired=297 b.hits=8797 contacts=117 bumps=2 rams=2 crashes=2 crippledCrashes=0 severed=2 culled=0 scrap=9.2t · 680.0 µs/step
    beamCarrier: "ff32b386",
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
