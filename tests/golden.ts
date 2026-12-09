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
    // ships=3 inFlight=26 p.fired=97 p.hits=159 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=27.1t · 153.7 µs/step
    duel: "d0b3280c",
    // ships=4 inFlight=2 p.fired=66 p.hits=131 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=155.8t · 152.9 µs/step
    railDuel: "1aab9649",
    // ships=2 inFlight=0 p.fired=21 p.hits=68 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=42.4t · 43.5 µs/step
    armourCorvettes: "ae3b20f4",
    // ships=2 inFlight=0 p.fired=12 p.hits=20 b.fired=24 b.hits=1014 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=15.3t · 62.7 µs/step
    armourBeamCorvettes: "bda913a5",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 12.6 µs/step
    armourRailCorvettes: "bbcad816",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=285 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=46.7t · 37.3 µs/step
    armourLanceCorvettes: "2938ba39",
    // ships=9 inFlight=9 p.fired=126 p.hits=205 b.fired=1 b.hits=199 contacts=564 bumps=3 rams=0 crashes=2 crippledCrashes=2 severed=8 culled=0 scrap=101.2t · 164.0 µs/step
    lanceDuel: "6817b41b",
    // ships=8 inFlight=0 p.fired=0 p.hits=8 b.fired=37 b.hits=3049 contacts=199 bumps=2 rams=1 crashes=1 crippledCrashes=0 severed=5 culled=0 scrap=62.1t · 242.2 µs/step
    beamDuel: "ef8f4687",
    // ships=2 inFlight=18 p.fired=83 p.hits=141 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=19.0t · 115.7 µs/step
    binary: "40456c49",
    // ships=4 inFlight=0 p.fired=88 p.hits=151 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=29.9t · 83.2 µs/step
    kernels: "15b11b7d",
    // ships=12 inFlight=0 p.fired=70 p.hits=128 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=27.6t · 66.3 µs/step
    asteroidField: "6a156bdb",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "909a951d",
    // ships=16 inFlight=16 p.fired=930 p.hits=1868 b.fired=0 b.hits=0 contacts=672 bumps=3 rams=0 crashes=3 crippledCrashes=2 severed=2 culled=2 scrap=47.9t · 948.0 µs/step
    rivalMines: "94271488",
    // ships=22 inFlight=23 p.fired=83 p.hits=66 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.9t · 638.5 µs/step
    swarm: "90a01571",
    // ships=302 inFlight=306 p.fired=743 p.hits=944 b.fired=0 b.hits=0 contacts=37 bumps=1 rams=0 crashes=5 crippledCrashes=0 severed=5 culled=5 scrap=20.2t · 20568.8 µs/step
    superSwarm: "44466714",
    // ships=10 inFlight=0 p.fired=0 p.hits=2474 b.fired=6 b.hits=931 contacts=99 bumps=0 rams=3 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=15.1t · 142.6 µs/step
    torpedoes: "4567c552",
    // ships=10 inFlight=0 p.fired=0 p.hits=307 b.fired=7 b.hits=111 contacts=5 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=26.7t · 247.9 µs/step
    torpedoesWarhead: "320fc49a",
    // ships=12 inFlight=0 p.fired=0 p.hits=563 b.fired=8 b.hits=104 contacts=3 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=15.4t · 121.9 µs/step
    torpedoesShaped: "9fe41d08",
    // ships=6 inFlight=0 p.fired=5 p.hits=90 b.fired=0 b.hits=0 contacts=11 bumps=0 rams=3 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=39.8t · 135.4 µs/step
    torpedoesGunPlatform: "6424a9d9",
    // ships=4 inFlight=0 p.fired=1 p.hits=435 b.fired=0 b.hits=0 contacts=8 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=69.1t · 100.2 µs/step
    torpedoesWarheadGunPlatform: "c0abba55",
    // ships=9 inFlight=0 p.fired=1 p.hits=119 b.fired=0 b.hits=0 contacts=6 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=23.5t · 103.2 µs/step
    torpedoesShapedGunPlatform: "5d8dadb2",
    // ships=7 inFlight=10 p.fired=11 p.hits=16 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=2.2t · 207.6 µs/step
    torpedoBoatTorpedoes: "6d714b4e",
    // ships=5 inFlight=23 p.fired=146 p.hits=288 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=36.1t · 97.8 µs/step
    disarm: "40f97d1b",
    // ships=3 inFlight=0 p.fired=29 p.hits=32 b.fired=52 b.hits=2683 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=37.6t · 82.1 µs/step
    disarmBeams: "18ae8133",
    // ships=3 inFlight=4 p.fired=44 p.hits=107 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=8.0t · 51.6 µs/step
    disarmRails: "6046e35a",
    // ships=5 inFlight=140 p.fired=160 p.hits=74 b.fired=0 b.hits=0 contacts=506 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=7 culled=0 scrap=35.6t · 199.6 µs/step
    ordering: "9b41f1eb",
    // ships=10 inFlight=3 p.fired=104 p.hits=242 b.fired=12 b.hits=596 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=83.8t · 215.6 µs/step
    standoff: "d17c5154",
    // ships=10 inFlight=10 p.fired=176 p.hits=461 b.fired=29 b.hits=2184 contacts=469 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=9 culled=0 scrap=201.7t · 161.6 µs/step
    column: "e61fb40b",
    // ships=4 inFlight=1 p.fired=16 p.hits=65 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=41.7t · 85.2 µs/step
    split: "12c86754",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74709.7t · 1977.8 µs/step
    crash: "c79a4c97",
    // ships=10 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=983 contacts=204 bumps=2 rams=0 crashes=3 crippledCrashes=0 severed=6 culled=0 scrap=31.4t · 303.6 µs/step
    torchRun: "b4c83d80",
    // ships=5 inFlight=16 p.fired=140 p.hits=368 b.fired=0 b.hits=0 contacts=10 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=4 culled=0 scrap=50.9t · 252.6 µs/step
    hooked: "e0379222",
    // ships=2 inFlight=0 p.fired=26 p.hits=153 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=18.3t · 105.2 µs/step
    broadside: "0925d201",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 18.7 µs/step
    salvageRun: "93d62983",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 5.7 µs/step
    mending: "ae2f4204",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 5.9 µs/step
    refitting: "8761e37c",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=144.1t · 34.4 µs/step
    catamaranRefits: "0bd2927d",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=29 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=108.3t · 64.3 µs/step
    scavenge: "b9f4f508",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 24.7 µs/step
    padRebuild: "cb9fb3a3",
    // ships=5 inFlight=0 p.fired=60 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.7t · 102.6 µs/step
    factory: "e2c577a3",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 24.6 µs/step
    shipyard: "beb56cef",
    // ships=5 inFlight=3 p.fired=23 p.hits=21 b.fired=0 b.hits=0 contacts=3 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.2t · 166.3 µs/step
    rearm: "67c7a7eb",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=7 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.2t · 99.8 µs/step
    tanker: "9c4b0293",
    // ships=20 inFlight=1 p.fired=128 p.hits=340 b.fired=261 b.hits=7791 contacts=170 bumps=4 rams=0 crashes=6 crippledCrashes=0 severed=2 culled=0 scrap=11.0t · 628.5 µs/step
    beamCarrier: "3b408921",
    // ships=2 inFlight=4 p.fired=75 p.hits=164 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 20.2 µs/step
    passes: "47dbe887",
    // ships=2 inFlight=1 p.fired=62 p.hits=113 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 21.4 µs/step
    circling: "f9f5e797",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 41.2 µs/step
    orbiting: "a4578390",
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
