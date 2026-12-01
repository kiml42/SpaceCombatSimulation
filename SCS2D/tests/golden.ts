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
    // ships=10 inFlight=11 p.fired=124 p.hits=271 b.fired=0 b.hits=0 contacts=666 bumps=4 rams=1 crashes=10 crippledCrashes=8 severed=9 culled=0 scrap=73.6t · 233.7 µs/step
    duel: "10ba3ee2",
    // ships=3 inFlight=2 p.fired=64 p.hits=126 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=112.2t · 119.1 µs/step
    railDuel: "35e06904",
    // ships=2 inFlight=0 p.fired=20 p.hits=74 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=35.0t · 52.3 µs/step
    armourCorvettes: "8b4dd721",
    // ships=2 inFlight=0 p.fired=12 p.hits=22 b.fired=24 b.hits=1180 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.8t · 89.4 µs/step
    armourBeamCorvettes: "dd9e4ee6",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.0 µs/step
    armourRailCorvettes: "8d794692",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=287 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=47.7t · 49.8 µs/step
    armourLanceCorvettes: "9fe0cd2d",
    // ships=3 inFlight=10 p.fired=143 p.hits=208 b.fired=2 b.hits=263 contacts=257 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=117.0t · 92.0 µs/step
    lanceDuel: "915f9d9e",
    // ships=7 inFlight=0 p.fired=0 p.hits=5 b.fired=38 b.hits=3161 contacts=90 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=4 culled=0 scrap=60.3t · 136.2 µs/step
    beamDuel: "320a07e9",
    // ships=2 inFlight=15 p.fired=51 p.hits=79 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 59.9 µs/step
    binary: "fdfb3963",
    // ships=4 inFlight=0 p.fired=81 p.hits=150 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=28.0t · 41.1 µs/step
    kernels: "d4431b3e",
    // ships=12 inFlight=13 p.fired=133 p.hits=241 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=37.0t · 59.5 µs/step
    asteroidField: "16725d39",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-25.2t · 35.5 µs/step
    mining: "b87cd117",
    // ships=15 inFlight=0 p.fired=938 p.hits=2034 b.fired=0 b.hits=0 contacts=36 bumps=4 rams=0 crashes=2 crippledCrashes=4 severed=2 culled=1 scrap=66.1t · 643.7 µs/step
    rivalMines: "a3a01030",
    // ships=22 inFlight=40 p.fired=102 p.hits=54 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.7t · 503.8 µs/step
    swarm: "b37c8258",
    // ships=302 inFlight=194 p.fired=655 p.hits=712 b.fired=0 b.hits=0 contacts=142 bumps=1 rams=0 crashes=5 crippledCrashes=0 severed=2 culled=2 scrap=20.2t · 18979.7 µs/step
    superSwarm: "cad02463",
    // ships=7 inFlight=0 p.fired=0 p.hits=318 b.fired=6 b.hits=873 contacts=14 bumps=0 rams=2 crashes=1 crippledCrashes=1 severed=2 culled=0 scrap=28.7t · 91.4 µs/step
    torpedoes: "8c385491",
    // ships=11 inFlight=0 p.fired=0 p.hits=233 b.fired=7 b.hits=87 contacts=3 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=22.6t · 116.2 µs/step
    torpedoesWarhead: "80b9d8ea",
    // ships=12 inFlight=0 p.fired=0 p.hits=446 b.fired=7 b.hits=350 contacts=3 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=1 culled=0 scrap=22.8t · 90.7 µs/step
    torpedoesShaped: "c568bbe4",
    // ships=3 inFlight=0 p.fired=4 p.hits=84 b.fired=0 b.hits=0 contacts=10 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=60.3t · 81.2 µs/step
    torpedoesGunPlatform: "e40cfce7",
    // ships=9 inFlight=0 p.fired=1 p.hits=441 b.fired=0 b.hits=0 contacts=185 bumps=1 rams=1 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=51.9t · 119.4 µs/step
    torpedoesWarheadGunPlatform: "43fce892",
    // ships=6 inFlight=0 p.fired=2 p.hits=147 b.fired=0 b.hits=0 contacts=7 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=47.9t · 98.2 µs/step
    torpedoesShapedGunPlatform: "e98e7e9e",
    // ships=6 inFlight=0 p.fired=22 p.hits=226 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=29.9t · 163.3 µs/step
    torpedoBoatTorpedoes: "0150e96b",
    // ships=5 inFlight=10 p.fired=90 p.hits=180 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=47.5t · 99.9 µs/step
    disarm: "bb1c101c",
    // ships=3 inFlight=0 p.fired=32 p.hits=32 b.fired=44 b.hits=2178 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=38.5t · 86.7 µs/step
    disarmBeams: "83154ec9",
    // ships=3 inFlight=0 p.fired=18 p.hits=44 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=61.3t · 38.7 µs/step
    disarmRails: "7367a06e",
    // ships=2 inFlight=0 p.fired=158 p.hits=379 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=16.2t · 66.6 µs/step
    ordering: "02f44415",
    // ships=10 inFlight=9 p.fired=91 p.hits=202 b.fired=9 b.hits=513 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=79.9t · 199.6 µs/step
    standoff: "2f49f25f",
    // ships=17 inFlight=7 p.fired=230 p.hits=400 b.fired=28 b.hits=2272 contacts=988 bumps=5 rams=0 crashes=0 crippledCrashes=10 severed=18 culled=0 scrap=186.0t · 192.9 µs/step
    column: "e897256f",
    // ships=4 inFlight=1 p.fired=14 p.hits=64 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=37.3t · 74.7 µs/step
    split: "2cdb36ca",
    // ships=20 inFlight=2 p.fired=0 p.hits=10 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74345.9t · 2049.1 µs/step
    crash: "63f34837",
    // ships=8 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=984 contacts=1728 bumps=0 rams=0 crashes=4 crippledCrashes=1 severed=4 culled=0 scrap=31.1t · 163.9 µs/step
    torchRun: "2c6430d3",
    // ships=6 inFlight=51 p.fired=174 p.hits=588 b.fired=0 b.hits=0 contacts=4 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=33.3t · 110.4 µs/step
    hooked: "cf4dbc5b",
    // ships=2 inFlight=0 p.fired=33 p.hits=185 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=19.0t · 35.3 µs/step
    broadside: "37dae551",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 21.2 µs/step
    salvageRun: "391c62d6",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 20.2 µs/step
    mending: "f63e907e",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 7.9 µs/step
    refitting: "ad4647fd",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=144.1t · 29.6 µs/step
    catamaranRefits: "d012c79a",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=28 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=108.3t · 43.5 µs/step
    scavenge: "5feaf258",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 34.4 µs/step
    padRebuild: "ade4427a",
    // ships=5 inFlight=0 p.fired=66 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.7t · 62.2 µs/step
    factory: "a385ad7f",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 12.8 µs/step
    shipyard: "b5d153a6",
    // ships=5 inFlight=4 p.fired=39 p.hits=37 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.2t · 83.6 µs/step
    rearm: "48351cfe",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=9 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 47.2 µs/step
    tanker: "258c3353",
    // ships=20 inFlight=3 p.fired=80 p.hits=196 b.fired=273 b.hits=7453 contacts=151 bumps=3 rams=0 crashes=5 crippledCrashes=0 severed=1 culled=0 scrap=9.8t · 455.5 µs/step
    beamCarrier: "aaafabbb",
    // ships=2 inFlight=2 p.fired=75 p.hits=174 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 21.9 µs/step
    passes: "f731287c",
    // ships=2 inFlight=0 p.fired=61 p.hits=113 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 20.2 µs/step
    circling: "f7f5b1c6",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 36.7 µs/step
    orbiting: "24803073",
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
