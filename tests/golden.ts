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
    // ships=3 inFlight=12 p.fired=147 p.hits=286 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=95.5t · 182.7 µs/step
    duel: "dea9d873",
    // ships=4 inFlight=3 p.fired=68 p.hits=121 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=152.7t · 130.7 µs/step
    railDuel: "b4d0fbb4",
    // ships=2 inFlight=0 p.fired=21 p.hits=66 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=41.4t · 43.3 µs/step
    armourCorvettes: "f0f84cdd",
    // ships=2 inFlight=0 p.fired=12 p.hits=12 b.fired=25 b.hits=1133 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=13.9t · 57.9 µs/step
    armourBeamCorvettes: "a1736753",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.8 µs/step
    armourRailCorvettes: "8cbacfd7",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=288 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=48.6t · 38.1 µs/step
    armourLanceCorvettes: "191154bc",
    // ships=3 inFlight=26 p.fired=154 p.hits=288 b.fired=1 b.hits=141 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=61.5t · 62.2 µs/step
    lanceDuel: "3de03a73",
    // ships=5 inFlight=0 p.fired=0 p.hits=6 b.fired=30 b.hits=2614 contacts=119 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=68.1t · 81.2 µs/step
    beamDuel: "05931ce7",
    // ships=3 inFlight=0 p.fired=105 p.hits=206 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=52.0t · 42.3 µs/step
    farDuel: "aa093ea3",
    // ships=3 inFlight=0 p.fired=165 p.hits=226 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=49.9t · 47.1 µs/step
    farEvadingDuel: "83dcc207",
    // ships=2 inFlight=17 p.fired=71 p.hits=123 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=21.3t · 43.5 µs/step
    binary: "d75177cc",
    // ships=4 inFlight=0 p.fired=86 p.hits=144 b.fired=0 b.hits=0 contacts=403 bumps=1 rams=0 crashes=0 crippledCrashes=7 severed=3 culled=0 scrap=109.7t · 47.2 µs/step
    kernels: "22937c71",
    // ships=12 inFlight=0 p.fired=97 p.hits=174 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=32.3t · 50.3 µs/step
    asteroidField: "cd609d74",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=19 inFlight=0 p.fired=463 p.hits=1032 b.fired=0 b.hits=0 contacts=3130 bumps=5 rams=0 crashes=2 crippledCrashes=4 severed=3 culled=2 scrap=50.6t · 583.6 µs/step
    rivalMines: "312c2d1b",
    // ships=22 inFlight=47 p.fired=81 p.hits=54 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.9t · 364.1 µs/step
    swarm: "a48923c4",
    // ships=22 inFlight=213 p.fired=248 p.hits=140 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=3.4t · 379.0 µs/step
    ciwsSwarm: "03aef539",
    // ships=303 inFlight=186 p.fired=567 p.hits=673 b.fired=0 b.hits=0 contacts=45 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=2 culled=1 scrap=12.2t · 15424.9 µs/step
    superSwarm: "9c80758c",
    // ships=10 inFlight=0 p.fired=0 p.hits=76 b.fired=5 b.hits=840 contacts=224 bumps=2 rams=2 crashes=3 crippledCrashes=0 severed=3 culled=0 scrap=22.9t · 108.3 µs/step
    torpedoes: "0aeec2b0",
    // ships=9 inFlight=0 p.fired=0 p.hits=421 b.fired=6 b.hits=57 contacts=78 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=38.7t · 129.5 µs/step
    torpedoesWarhead: "665581f7",
    // ships=10 inFlight=0 p.fired=0 p.hits=284 b.fired=11 b.hits=219 contacts=5 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=11.1t · 84.5 µs/step
    torpedoesShaped: "bae5feb2",
    // ships=5 inFlight=0 p.fired=7 p.hits=74 b.fired=0 b.hits=0 contacts=9 bumps=0 rams=2 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=42.2t · 82.9 µs/step
    torpedoesGunPlatform: "80a008e6",
    // ships=4 inFlight=0 p.fired=2 p.hits=433 b.fired=0 b.hits=0 contacts=9 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=71.1t · 93.2 µs/step
    torpedoesWarheadGunPlatform: "737ccea2",
    // ships=9 inFlight=0 p.fired=2 p.hits=199 b.fired=0 b.hits=0 contacts=7 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=29.0t · 93.6 µs/step
    torpedoesShapedGunPlatform: "d0cea524",
    // ships=10 inFlight=0 p.fired=27 p.hits=731 b.fired=0 b.hits=0 contacts=212 bumps=1 rams=3 crashes=0 crippledCrashes=3 severed=4 culled=0 scrap=108.2t · 245.9 µs/step
    torpedoBoatTorpedoes: "7c47ff2a",
    // ships=4 inFlight=29 p.fired=118 p.hits=244 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=76.9t · 86.5 µs/step
    disarm: "766c1606",
    // ships=3 inFlight=0 p.fired=28 p.hits=35 b.fired=52 b.hits=2831 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=37.7t · 74.5 µs/step
    disarmBeams: "611c867f",
    // ships=3 inFlight=2 p.fired=110 p.hits=202 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=21.6t · 53.3 µs/step
    disarmRails: "5cfe48ac",
    // ships=2 inFlight=138 p.fired=158 p.hits=38 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 56.4 µs/step
    ordering: "29a1f4df",
    // ships=10 inFlight=0 p.fired=84 p.hits=176 b.fired=20 b.hits=1367 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=111.8t · 185.2 µs/step
    standoff: "6f3f9560",
    // ships=12 inFlight=30 p.fired=223 p.hits=664 b.fired=27 b.hits=1810 contacts=338 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=6 culled=0 scrap=273.2t · 144.7 µs/step
    column: "02765726",
    // ships=3 inFlight=1 p.fired=16 p.hits=73 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=27.5t · 63.1 µs/step
    split: "bf83a4ec",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 148.8 µs/step
    torchRun: "0ac33d4d",
    // ships=4 inFlight=13 p.fired=48 p.hits=256 b.fired=0 b.hits=0 contacts=147 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=19.9t · 101.6 µs/step
    hooked: "551830f2",
    // ships=2 inFlight=0 p.fired=15 p.hits=70 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=16.0t · 31.7 µs/step
    broadside: "a43c4c35",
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
    // ships=5 inFlight=2 p.fired=57 p.hits=53 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.3t · 89.3 µs/step
    rearm: "2a1c283f",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=1 p.fired=128 p.hits=308 b.fired=275 b.hits=6965 contacts=111 bumps=2 rams=1 crashes=2 crippledCrashes=1 severed=2 culled=0 scrap=9.0t · 412.0 µs/step
    beamCarrier: "3a9c2fe6",
    // ships=2 inFlight=1 p.fired=71 p.hits=162 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 18.2 µs/step
    passes: "01be826b",
    // ships=2 inFlight=1 p.fired=62 p.hits=95 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 18.2 µs/step
    circling: "5dfb2fcd",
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
