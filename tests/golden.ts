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
    // ships=8 inFlight=0 p.fired=0 p.hits=8 b.fired=38 b.hits=2913 contacts=46 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=5 culled=0 scrap=62.6t · 86.4 µs/step
    beamDuel: "5000b611",
    // ships=2 inFlight=35 p.fired=89 p.hits=137 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=22.8t · 50.1 µs/step
    binary: "e3044e6a",
    // ships=4 inFlight=0 p.fired=95 p.hits=157 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=28.7t · 36.3 µs/step
    kernels: "2edd1189",
    // ships=12 inFlight=0 p.fired=83 p.hits=129 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=30.0t · 47.5 µs/step
    asteroidField: "77bb5a21",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "909a951d",
    // ships=16 inFlight=0 p.fired=562 p.hits=1262 b.fired=0 b.hits=0 contacts=2028 bumps=8 rams=0 crashes=1 crippledCrashes=4 severed=1 culled=0 scrap=-39.0t · 489.5 µs/step
    rivalMines: "770db26f",
    // ships=22 inFlight=18 p.fired=89 p.hits=51 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.8t · 383.4 µs/step
    swarm: "b9b13be3",
    // ships=303 inFlight=306 p.fired=743 p.hits=992 b.fired=0 b.hits=0 contacts=137 bumps=2 rams=0 crashes=7 crippledCrashes=0 severed=6 culled=5 scrap=20.2t · 17628.9 µs/step
    superSwarm: "c7f55b57",
    // ships=7 inFlight=0 p.fired=0 p.hits=1197 b.fired=6 b.hits=927 contacts=109 bumps=1 rams=0 crashes=2 crippledCrashes=0 severed=2 culled=0 scrap=25.8t · 110.6 µs/step
    torpedoes: "34f7ea83",
    // ships=9 inFlight=0 p.fired=0 p.hits=403 b.fired=5 b.hits=61 contacts=262 bumps=0 rams=0 crashes=3 crippledCrashes=1 severed=2 culled=0 scrap=35.2t · 115.5 µs/step
    torpedoesWarhead: "26e1d901",
    // ships=10 inFlight=0 p.fired=0 p.hits=387 b.fired=7 b.hits=275 contacts=59 bumps=0 rams=0 crashes=2 crippledCrashes=2 severed=1 culled=0 scrap=18.6t · 103.2 µs/step
    torpedoesShaped: "74952338",
    // ships=5 inFlight=0 p.fired=3 p.hits=124 b.fired=0 b.hits=0 contacts=21 bumps=0 rams=2 crashes=2 crippledCrashes=0 severed=1 culled=0 scrap=56.2t · 91.3 µs/step
    torpedoesGunPlatform: "2622d0a9",
    // ships=5 inFlight=0 p.fired=2 p.hits=372 b.fired=0 b.hits=0 contacts=10 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=62.8t · 108.8 µs/step
    torpedoesWarheadGunPlatform: "6bd50dbc",
    // ships=8 inFlight=0 p.fired=2 p.hits=277 b.fired=0 b.hits=0 contacts=230 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=37.7t · 100.9 µs/step
    torpedoesShapedGunPlatform: "1a8dd682",
    // ships=30 inFlight=3 p.fired=57 p.hits=299 b.fired=0 b.hits=0 contacts=3 bumps=0 rams=0 crashes=3 crippledCrashes=0 severed=4 culled=3 scrap=20.2t · 616.2 µs/step
    torpedoesSwarm: "a15a1d23",
    // ships=31 inFlight=0 p.fired=96 p.hits=433 b.fired=0 b.hits=0 contacts=7 bumps=0 rams=0 crashes=4 crippledCrashes=0 severed=1 culled=1 scrap=12.4t · 474.9 µs/step
    torpedoesLateralSwarm: "c0b5c917",
    // ships=8 inFlight=0 p.fired=16 p.hits=165 b.fired=0 b.hits=0 contacts=61 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=16.7t · 182.9 µs/step
    torpedoBoatTorpedoes: "61cd1cfa",
    // ships=6 inFlight=25 p.fired=134 p.hits=267 b.fired=0 b.hits=0 contacts=310 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=53.0t · 91.8 µs/step
    disarm: "abaff790",
    // ships=3 inFlight=0 p.fired=28 p.hits=34 b.fired=52 b.hits=2569 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=36.2t · 90.1 µs/step
    disarmBeams: "d2924d67",
    // ships=3 inFlight=4 p.fired=44 p.hits=107 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=8.0t · 59.9 µs/step
    disarmRails: "21829de2",
    // ships=5 inFlight=140 p.fired=160 p.hits=74 b.fired=0 b.hits=0 contacts=506 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=7 culled=0 scrap=35.6t · 199.6 µs/step
    ordering: "9b41f1eb",
    // ships=10 inFlight=8 p.fired=88 p.hits=210 b.fired=12 b.hits=693 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=93.4t · 153.3 µs/step
    standoff: "64086d95",
    // ships=10 inFlight=10 p.fired=176 p.hits=461 b.fired=29 b.hits=2184 contacts=469 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=9 culled=0 scrap=201.7t · 158.0 µs/step
    column: "8a50f9c4",
    // ships=4 inFlight=1 p.fired=16 p.hits=65 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=41.7t · 85.2 µs/step
    split: "12c86754",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74709.7t · 1977.8 µs/step
    crash: "c79a4c97",
    // ships=7 inFlight=0 p.fired=0 p.hits=1 b.fired=6 b.hits=1313 contacts=546 bumps=2 rams=0 crashes=2 crippledCrashes=0 severed=5 culled=0 scrap=48.5t · 155.6 µs/step
    torchRun: "86630183",
    // ships=5 inFlight=15 p.fired=140 p.hits=368 b.fired=0 b.hits=0 contacts=10 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=4 culled=0 scrap=50.9t · 91.6 µs/step
    hooked: "10d17344",
    // ships=2 inFlight=0 p.fired=18 p.hits=62 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=16.5t · 32.8 µs/step
    broadside: "75efcd4d",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 18.7 µs/step
    salvageRun: "93d62983",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 5.7 µs/step
    mending: "ae2f4204",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 5.9 µs/step
    refitting: "8761e37c",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=144.1t · 34.4 µs/step
    catamaranRefits: "0bd2927d",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=29 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=108.3t · 31.7 µs/step
    scavenge: "94b9e86c",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 24.7 µs/step
    padRebuild: "cb9fb3a3",
    // ships=5 inFlight=0 p.fired=60 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.7t · 49.6 µs/step
    factory: "d1c06680",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 11.1 µs/step
    shipyard: "ce9b0c62",
    // ships=5 inFlight=10 p.fired=39 p.hits=36 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.2t · 57.7 µs/step
    rearm: "7e85c069",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "80a14db0",
    // ships=20 inFlight=1 p.fired=90 p.hits=218 b.fired=283 b.hits=7113 contacts=177 bumps=3 rams=0 crashes=2 crippledCrashes=0 severed=2 culled=0 scrap=9.4t · 394.4 µs/step
    beamCarrier: "6f912567",
    // ships=2 inFlight=4 p.fired=75 p.hits=164 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 20.2 µs/step
    passes: "47dbe887",
    // ships=2 inFlight=2 p.fired=62 p.hits=111 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 17.0 µs/step
    circling: "fbd92ef7",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 31.0 µs/step
    orbiting: "ff673de5",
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
