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
    // ships=5 inFlight=0 p.fired=0 p.hits=3 b.fired=30 b.hits=2528 contacts=15 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=2 culled=0 scrap=68.2t · 91.2 µs/step
    beamDuel: "e9c606ad",
    // ships=2 inFlight=15 p.fired=67 p.hits=99 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.6t · 54.3 µs/step
    binary: "949d4f2a",
    // ships=4 inFlight=0 p.fired=101 p.hits=186 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=30.8t · 39.8 µs/step
    kernels: "46ca97f8",
    // ships=12 inFlight=0 p.fired=138 p.hits=220 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=32.7t · 46.6 µs/step
    asteroidField: "4fa92ef1",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-25.2t · 32.2 µs/step
    mining: "0f86acfa",
    // ships=13 inFlight=21 p.fired=385 p.hits=813 b.fired=0 b.hits=0 contacts=15 bumps=2 rams=0 crashes=2 crippledCrashes=2 severed=1 culled=1 scrap=37.8t · 445.2 µs/step
    rivalMines: "d4468295",
    // ships=22 inFlight=46 p.fired=108 p.hits=44 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.1t · 427.5 µs/step
    swarm: "74c7fa72",
    // ships=302 inFlight=266 p.fired=715 p.hits=737 b.fired=0 b.hits=0 contacts=33 bumps=1 rams=0 crashes=5 crippledCrashes=0 severed=2 culled=1 scrap=23.3t · 14942.5 µs/step
    superSwarm: "64b26b0f",
    // ships=9 inFlight=0 p.fired=0 p.hits=46 b.fired=9 b.hits=1771 contacts=8 bumps=0 rams=2 crashes=0 crippledCrashes=1 severed=0 culled=0 scrap=11.4t · 88.7 µs/step
    torpedoes: "6ce08563",
    // ships=11 inFlight=0 p.fired=0 p.hits=212 b.fired=8 b.hits=137 contacts=4 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=18.7t · 108.0 µs/step
    torpedoesWarhead: "0c772f84",
    // ships=12 inFlight=0 p.fired=0 p.hits=265 b.fired=8 b.hits=111 contacts=7 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=11.0t · 100.6 µs/step
    torpedoesShaped: "33f9cad6",
    // ships=6 inFlight=0 p.fired=3 p.hits=81 b.fired=0 b.hits=0 contacts=11 bumps=0 rams=2 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=49.2t · 83.4 µs/step
    torpedoesGunPlatform: "af3e46b6",
    // ships=5 inFlight=0 p.fired=2 p.hits=413 b.fired=0 b.hits=0 contacts=7 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=51.5t · 100.0 µs/step
    torpedoesWarheadGunPlatform: "1af47549",
    // ships=9 inFlight=0 p.fired=2 p.hits=193 b.fired=0 b.hits=0 contacts=12 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=32.6t · 81.4 µs/step
    torpedoesShapedGunPlatform: "923860b3",
    // ships=7 inFlight=8 p.fired=22 p.hits=71 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=8.1t · 152.4 µs/step
    torpedoBoatTorpedoes: "7f064fb6",
    // ships=5 inFlight=10 p.fired=90 p.hits=180 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=47.5t · 99.9 µs/step
    disarm: "bb1c101c",
    // ships=4 inFlight=0 p.fired=33 p.hits=38 b.fired=48 b.hits=2372 contacts=5 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=67.9t · 69.1 µs/step
    disarmBeams: "47ff827b",
    // ships=3 inFlight=0 p.fired=18 p.hits=44 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=61.3t · 29.5 µs/step
    disarmRails: "f80136ee",
    // ships=2 inFlight=31 p.fired=175 p.hits=393 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.0t · 54.9 µs/step
    ordering: "ff458099",
    // ships=12 inFlight=0 p.fired=83 p.hits=245 b.fired=9 b.hits=513 contacts=53 bumps=1 rams=0 crashes=0 crippledCrashes=2 severed=3 culled=1 scrap=83.1t · 140.2 µs/step
    standoff: "24346514",
    // ships=20 inFlight=14 p.fired=207 p.hits=393 b.fired=21 b.hits=1653 contacts=1206 bumps=8 rams=0 crashes=0 crippledCrashes=4 severed=22 culled=0 scrap=169.2t · 135.8 µs/step
    column: "dff60069",
    // ships=4 inFlight=1 p.fired=14 p.hits=64 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=37.3t · 74.7 µs/step
    split: "2cdb36ca",
    // ships=20 inFlight=2 p.fired=0 p.hits=10 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74345.9t · 2049.1 µs/step
    crash: "63f34837",
    // ships=11 inFlight=0 p.fired=0 p.hits=0 b.fired=5 b.hits=860 contacts=905 bumps=3 rams=0 crashes=5 crippledCrashes=1 severed=6 culled=0 scrap=32.3t · 151.3 µs/step
    torchRun: "3a48b6a8",
    // ships=6 inFlight=51 p.fired=174 p.hits=588 b.fired=0 b.hits=0 contacts=4 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=33.3t · 110.4 µs/step
    hooked: "cf4dbc5b",
    // ships=2 inFlight=0 p.fired=23 p.hits=91 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=13.7t · 32.8 µs/step
    broadside: "bd8daac1",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 21.2 µs/step
    salvageRun: "391c62d6",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 20.2 µs/step
    mending: "f63e907e",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 7.9 µs/step
    refitting: "ad4647fd",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=144.1t · 29.6 µs/step
    catamaranRefits: "d012c79a",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=28 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=108.3t · 28.9 µs/step
    scavenge: "611ad819",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 25.3 µs/step
    padRebuild: "cf14578b",
    // ships=5 inFlight=0 p.fired=66 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.7t · 47.9 µs/step
    factory: "e9c18050",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 8.8 µs/step
    shipyard: "db29ad76",
    // ships=5 inFlight=5 p.fired=33 p.hits=37 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.2t · 65.5 µs/step
    rearm: "23bebbed",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 37.6 µs/step
    tanker: "cd41cad1",
    // ships=20 inFlight=0 p.fired=58 p.hits=174 b.fired=256 b.hits=7897 contacts=131 bumps=1 rams=0 crashes=6 crippledCrashes=2 severed=3 culled=2 scrap=12.2t · 396.7 µs/step
    beamCarrier: "183db467",
    // ships=2 inFlight=2 p.fired=75 p.hits=174 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 21.9 µs/step
    passes: "f731287c",
    // ships=2 inFlight=0 p.fired=61 p.hits=116 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 17.8 µs/step
    circling: "2f7deea0",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 32.6 µs/step
    orbiting: "67193c1b",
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
