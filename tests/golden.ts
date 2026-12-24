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
    // ships=6 inFlight=19 p.fired=119 p.hits=222 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=151.6t · 119.0 µs/step
    railDuel: "ab36859b",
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
    // ships=2 inFlight=26 p.fired=150 p.hits=180 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.1t · 48.0 µs/step
    binary: "0e6cbff6",
    // ships=4 inFlight=0 p.fired=130 p.hits=172 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=25.9t · 34.4 µs/step
    kernels: "33e28ecf",
    // ships=12 inFlight=0 p.fired=206 p.hits=291 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=34.4t · 79.6 µs/step
    asteroidField: "3d7801e4",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=23 inFlight=19 p.fired=5077 p.hits=15284 b.fired=0 b.hits=0 contacts=1049 bumps=3 rams=0 crashes=6 crippledCrashes=8 severed=3 culled=1 scrap=412.4t · 942.7 µs/step
    rivalMines: "1318d2d6",
    // ships=22 inFlight=35 p.fired=208 p.hits=75 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.2t · 379.0 µs/step
    swarm: "572d8bc8",
    // ships=20 inFlight=493 p.fired=684 p.hits=224 b.fired=0 b.hits=0 contacts=96 bumps=0 rams=0 crashes=0 crippledCrashes=1 severed=4 culled=3 scrap=8.0t · 371.6 µs/step
    ciwsSwarm: "0337b305",
    // ships=302 inFlight=207 p.fired=970 p.hits=1454 b.fired=0 b.hits=0 contacts=45 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=1 culled=1 scrap=24.1t · 17092.1 µs/step
    superSwarm: "517740a9",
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
    // ships=11 inFlight=0 p.fired=136 p.hits=466 b.fired=0 b.hits=0 contacts=42 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=50.7t · 244.9 µs/step
    torpedoBoatTorpedoes: "f5e89cb2",
    // ships=15 inFlight=15 p.fired=601 p.hits=162 b.fired=0 b.hits=0 contacts=7 bumps=0 rams=1 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=18.9t · 315.7 µs/step
    torpedoBoatCiws: "4972e155",
    // ships=13 inFlight=24 p.fired=481 p.hits=290 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=34.7t · 257.8 µs/step
    torpedoBoatTorpedoesCiws: "e5b0f759",
    // ships=13 inFlight=0 p.fired=0 p.hits=50 b.fired=10 b.hits=629 contacts=19 bumps=0 rams=2 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=15.2t · 413.7 µs/step
    torpedoBoatBeams: "63981731",
    // ships=15 inFlight=0 p.fired=0 p.hits=237 b.fired=14 b.hits=443 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.7t · 233.9 µs/step
    torpedoBoatTorpedoesBeams: "3049a19a",
    // ships=4 inFlight=12 p.fired=113 p.hits=228 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=26.9t · 66.1 µs/step
    disarm: "6b562df9",
    // ships=3 inFlight=0 p.fired=28 p.hits=35 b.fired=53 b.hits=2769 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=37.8t · 71.1 µs/step
    disarmBeams: "649ca1fd",
    // ships=3 inFlight=16 p.fired=153 p.hits=293 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=74.5t · 58.9 µs/step
    disarmRails: "423e9415",
    // ships=2 inFlight=140 p.fired=200 p.hits=41 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 51.9 µs/step
    ordering: "79bb6a05",
    // ships=10 inFlight=0 p.fired=121 p.hits=212 b.fired=10 b.hits=702 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=129.7t · 145.5 µs/step
    standoff: "08ee165c",
    // ships=12 inFlight=0 p.fired=168 p.hits=416 b.fired=21 b.hits=1402 contacts=580 bumps=3 rams=0 crashes=0 crippledCrashes=2 severed=6 culled=0 scrap=311.9t · 125.2 µs/step
    column: "b1adceff",
    // ships=3 inFlight=1 p.fired=16 p.hits=73 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=27.7t · 67.0 µs/step
    split: "3d54d011",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 146.3 µs/step
    torchRun: "0ac33d4d",
    // ships=4 inFlight=33 p.fired=92 p.hits=528 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=18.5t · 103.5 µs/step
    hooked: "39a40a9f",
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
