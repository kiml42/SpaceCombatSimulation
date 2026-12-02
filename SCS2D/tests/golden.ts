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
    // ships=4 inFlight=12 p.fired=114 p.hits=263 b.fired=0 b.hits=0 contacts=113 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=102.5t · 178.4 µs/step
    duel: "ec205b4b",
    // ships=3 inFlight=3 p.fired=65 p.hits=125 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=122.9t · 105.4 µs/step
    railDuel: "2c1a4ff9",
    // ships=2 inFlight=0 p.fired=20 p.hits=74 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=35.0t · 52.3 µs/step
    armourCorvettes: "8b4dd721",
    // ships=2 inFlight=0 p.fired=12 p.hits=22 b.fired=24 b.hits=1180 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.8t · 89.4 µs/step
    armourBeamCorvettes: "dd9e4ee6",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.0 µs/step
    armourRailCorvettes: "8d794692",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=287 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=47.7t · 49.8 µs/step
    armourLanceCorvettes: "9fe0cd2d",
    // ships=7 inFlight=0 p.fired=100 p.hits=206 b.fired=2 b.hits=425 contacts=14 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=4 culled=0 scrap=189.3t · 89.2 µs/step
    lanceDuel: "25be81e7",
    // ships=5 inFlight=0 p.fired=0 p.hits=6 b.fired=30 b.hits=2573 contacts=241 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=68.2t · 85.2 µs/step
    beamDuel: "606ad286",
    // ships=2 inFlight=26 p.fired=54 p.hits=82 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=7.7t · 42.7 µs/step
    binary: "25ddb312",
    // ships=4 inFlight=0 p.fired=70 p.hits=137 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=25.0t · 29.8 µs/step
    kernels: "e4e8d80a",
    // ships=12 inFlight=0 p.fired=138 p.hits=220 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=32.7t · 47.0 µs/step
    asteroidField: "134a6b50",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-25.2t · 32.2 µs/step
    mining: "0f86acfa",
    // ships=14 inFlight=18 p.fired=775 p.hits=1524 b.fired=0 b.hits=0 contacts=29 bumps=2 rams=0 crashes=2 crippledCrashes=5 severed=2 culled=2 scrap=145.2t · 553.1 µs/step
    rivalMines: "664ee000",
    // ships=22 inFlight=40 p.fired=102 p.hits=54 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.7t · 503.8 µs/step
    swarm: "b37c8258",
    // ships=303 inFlight=202 p.fired=618 p.hits=731 b.fired=0 b.hits=0 contacts=32 bumps=2 rams=0 crashes=6 crippledCrashes=1 severed=4 culled=3 scrap=19.6t · 17682.3 µs/step
    superSwarm: "ca3d6225",
    // ships=7 inFlight=0 p.fired=0 p.hits=1140 b.fired=8 b.hits=1051 contacts=12 bumps=0 rams=2 crashes=3 crippledCrashes=0 severed=0 culled=0 scrap=12.5t · 110.1 µs/step
    torpedoes: "3b5c0cd4",
    // ships=11 inFlight=0 p.fired=0 p.hits=311 b.fired=6 b.hits=77 contacts=96 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=25.7t · 170.9 µs/step
    torpedoesWarhead: "4c2ad22a",
    // ships=9 inFlight=0 p.fired=0 p.hits=400 b.fired=5 b.hits=123 contacts=4 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=16.9t · 133.9 µs/step
    torpedoesShaped: "0379816f",
    // ships=4 inFlight=0 p.fired=2 p.hits=81 b.fired=0 b.hits=0 contacts=10 bumps=0 rams=1 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=60.5t · 83.2 µs/step
    torpedoesGunPlatform: "31b2cb69",
    // ships=5 inFlight=0 p.fired=1 p.hits=425 b.fired=0 b.hits=0 contacts=7 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=62.8t · 125.6 µs/step
    torpedoesWarheadGunPlatform: "e7cfba87",
    // ships=9 inFlight=0 p.fired=2 p.hits=80 b.fired=0 b.hits=0 contacts=6 bumps=0 rams=0 crashes=1 crippledCrashes=1 severed=0 culled=0 scrap=24.4t · 137.4 µs/step
    torpedoesShapedGunPlatform: "5d00ee2e",
    // ships=6 inFlight=0 p.fired=22 p.hits=226 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=29.9t · 163.3 µs/step
    torpedoBoatTorpedoes: "0150e96b",
    // ships=5 inFlight=10 p.fired=90 p.hits=180 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=47.5t · 99.9 µs/step
    disarm: "bb1c101c",
    // ships=3 inFlight=0 p.fired=32 p.hits=32 b.fired=44 b.hits=2178 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=38.5t · 86.7 µs/step
    disarmBeams: "83154ec9",
    // ships=3 inFlight=0 p.fired=18 p.hits=44 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=61.3t · 38.7 µs/step
    disarmRails: "7367a06e",
    // ships=2 inFlight=31 p.fired=175 p.hits=393 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.0t · 54.9 µs/step
    ordering: "ff458099",
    // ships=11 inFlight=8 p.fired=90 p.hits=204 b.fired=9 b.hits=513 contacts=3 bumps=0 rams=0 crashes=0 crippledCrashes=1 severed=1 culled=0 scrap=79.8t · 248.0 µs/step
    standoff: "a9afa9cf",
    // ships=20 inFlight=16 p.fired=207 p.hits=395 b.fired=21 b.hits=1653 contacts=1206 bumps=8 rams=0 crashes=0 crippledCrashes=4 severed=22 culled=0 scrap=169.3t · 204.9 µs/step
    column: "49d87947",
    // ships=4 inFlight=1 p.fired=14 p.hits=64 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=37.3t · 74.7 µs/step
    split: "2cdb36ca",
    // ships=20 inFlight=2 p.fired=0 p.hits=10 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74345.9t · 2049.1 µs/step
    crash: "63f34837",
    // ships=12 inFlight=0 p.fired=0 p.hits=37 b.fired=6 b.hits=984 contacts=105 bumps=1 rams=0 crashes=4 crippledCrashes=7 severed=8 culled=0 scrap=286.2t · 159.4 µs/step
    torchRun: "a32116c6",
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
    // ships=5 inFlight=2 p.fired=35 p.hits=38 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.2t · 86.6 µs/step
    rearm: "cffde055",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=9 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 43.0 µs/step
    tanker: "d3e7a22e",
    // ships=20 inFlight=3 p.fired=78 p.hits=210 b.fired=263 b.hits=7905 contacts=129 bumps=3 rams=0 crashes=5 crippledCrashes=0 severed=1 culled=0 scrap=9.4t · 465.4 µs/step
    beamCarrier: "0d18d9f6",
    // ships=2 inFlight=2 p.fired=75 p.hits=174 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 21.9 µs/step
    passes: "f731287c",
    // ships=2 inFlight=0 p.fired=61 p.hits=113 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 20.2 µs/step
    circling: "f7f5b1c6",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 35.4 µs/step
    orbiting: "0895ce0a",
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
