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
    // ships=3 inFlight=3 p.fired=65 p.hits=124 b.fired=0 b.hits=0 contacts=121 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=120.7t · 98.4 µs/step
    railDuel: "0bc73e61",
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
    // ships=14 inFlight=26 p.fired=602 p.hits=1241 b.fired=0 b.hits=0 contacts=934 bumps=10 rams=0 crashes=2 crippledCrashes=6 severed=3 culled=3 scrap=72.4t · 472.7 µs/step
    rivalMines: "791f356e",
    // ships=22 inFlight=40 p.fired=102 p.hits=54 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.7t · 407.7 µs/step
    swarm: "320cd2e7",
    // ships=302 inFlight=165 p.fired=618 p.hits=747 b.fired=0 b.hits=0 contacts=32 bumps=2 rams=0 crashes=6 crippledCrashes=1 severed=3 culled=3 scrap=18.3t · 16120.1 µs/step
    superSwarm: "1010a0b1",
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
    // ships=4 inFlight=0 p.fired=33 p.hits=36 b.fired=44 b.hits=2168 contacts=68 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=79.0t · 95.7 µs/step
    disarmBeams: "1fd79ee8",
    // ships=3 inFlight=0 p.fired=18 p.hits=44 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=61.3t · 38.7 µs/step
    disarmRails: "7367a06e",
    // ships=2 inFlight=31 p.fired=175 p.hits=391 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=21.0t · 64.3 µs/step
    ordering: "2cb5b644",
    // ships=18 inFlight=8 p.fired=81 p.hits=199 b.fired=9 b.hits=513 contacts=331 bumps=4 rams=0 crashes=1 crippledCrashes=13 severed=8 culled=0 scrap=89.8t · 197.9 µs/step
    standoff: "0fa406c5",
    // ships=20 inFlight=16 p.fired=207 p.hits=395 b.fired=21 b.hits=1653 contacts=1206 bumps=8 rams=0 crashes=0 crippledCrashes=4 severed=22 culled=0 scrap=169.3t · 204.9 µs/step
    column: "49d87947",
    // ships=4 inFlight=2 p.fired=15 p.hits=70 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=32.2t · 70.4 µs/step
    split: "6c4051d4",
    // ships=20 inFlight=2 p.fired=0 p.hits=10 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74345.9t · 2049.1 µs/step
    crash: "63f34837",
    // ships=12 inFlight=0 p.fired=0 p.hits=37 b.fired=6 b.hits=984 contacts=105 bumps=1 rams=0 crashes=4 crippledCrashes=7 severed=8 culled=0 scrap=286.2t · 159.4 µs/step
    torchRun: "a32116c6",
    // ships=6 inFlight=51 p.fired=174 p.hits=588 b.fired=0 b.hits=0 contacts=4 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=33.3t · 110.4 µs/step
    hooked: "cf4dbc5b",
    // ships=3 inFlight=0 p.fired=33 p.hits=171 b.fired=0 b.hits=0 contacts=3 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=18.0t · 53.6 µs/step
    broadside: "6bc94c3c",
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
    // ships=20 inFlight=0 p.fired=28 p.hits=85 b.fired=291 b.hits=8127 contacts=166 bumps=3 rams=1 crashes=4 crippledCrashes=0 severed=2 culled=1 scrap=12.2t · 460.1 µs/step
    beamCarrier: "cc3e4684",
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
