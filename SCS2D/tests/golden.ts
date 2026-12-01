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
    // ships=3 inFlight=0 p.fired=128 p.hits=268 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=42.5t · 202.2 µs/step
    duel: "6422a083",
    // ships=4 inFlight=2 p.fired=62 p.hits=122 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=137.7t · 163.5 µs/step
    railDuel: "9fea66f8",
    // ships=2 inFlight=0 p.fired=20 p.hits=74 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=35.0t · 52.3 µs/step
    armourCorvettes: "8b4dd721",
    // ships=2 inFlight=0 p.fired=12 p.hits=22 b.fired=24 b.hits=1180 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.8t · 89.4 µs/step
    armourBeamCorvettes: "dd9e4ee6",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.0 µs/step
    armourRailCorvettes: "8d794692",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=287 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=47.7t · 49.8 µs/step
    armourLanceCorvettes: "9fe0cd2d",
    // ships=5 inFlight=18 p.fired=149 p.hits=261 b.fired=2 b.hits=266 contacts=325 bumps=3 rams=0 crashes=0 crippledCrashes=1 severed=5 culled=0 scrap=102.6t · 133.3 µs/step
    lanceDuel: "c3d1ff33",
    // ships=8 inFlight=0 p.fired=0 p.hits=10 b.fired=37 b.hits=2836 contacts=55 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=5 culled=0 scrap=61.8t · 139.2 µs/step
    beamDuel: "d14aabca",
    // ships=2 inFlight=31 p.fired=66 p.hits=83 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=8.7t · 53.1 µs/step
    binary: "f92bbb35",
    // ships=4 inFlight=0 p.fired=91 p.hits=129 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=26.0t · 39.2 µs/step
    kernels: "16929574",
    // ships=12 inFlight=0 p.fired=96 p.hits=159 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=32.5t · 56.1 µs/step
    asteroidField: "142871c4",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-25.2t · 34.5 µs/step
    mining: "4d523235",
    // ships=15 inFlight=0 p.fired=693 p.hits=1527 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=1 scrap=68.9t · 598.8 µs/step
    rivalMines: "5d0a7717",
    // ships=22 inFlight=40 p.fired=102 p.hits=54 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.7t · 503.8 µs/step
    swarm: "b37c8258",
    // ships=303 inFlight=235 p.fired=787 p.hits=948 b.fired=0 b.hits=0 contacts=92 bumps=2 rams=0 crashes=7 crippledCrashes=1 severed=5 culled=4 scrap=23.6t · 18995.5 µs/step
    superSwarm: "46a030cd",
    // ships=8 inFlight=0 p.fired=0 p.hits=1125 b.fired=8 b.hits=1276 contacts=9 bumps=0 rams=2 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=12.6t · 114.4 µs/step
    torpedoes: "e137ac20",
    // ships=11 inFlight=0 p.fired=0 p.hits=303 b.fired=6 b.hits=78 contacts=94 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=25.6t · 177.5 µs/step
    torpedoesWarhead: "1d7ea00f",
    // ships=9 inFlight=0 p.fired=0 p.hits=400 b.fired=5 b.hits=123 contacts=4 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=16.9t · 106.1 µs/step
    torpedoesShaped: "9e7478ff",
    // ships=4 inFlight=0 p.fired=2 p.hits=81 b.fired=0 b.hits=0 contacts=10 bumps=0 rams=1 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=60.5t · 73.6 µs/step
    torpedoesGunPlatform: "1a24b434",
    // ships=5 inFlight=0 p.fired=1 p.hits=427 b.fired=0 b.hits=0 contacts=7 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=62.9t · 131.5 µs/step
    torpedoesWarheadGunPlatform: "cb377557",
    // ships=9 inFlight=0 p.fired=2 p.hits=80 b.fired=0 b.hits=0 contacts=6 bumps=0 rams=0 crashes=1 crippledCrashes=1 severed=0 culled=0 scrap=24.4t · 115.5 µs/step
    torpedoesShapedGunPlatform: "430c92fa",
    // ships=6 inFlight=0 p.fired=22 p.hits=226 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=29.9t · 163.3 µs/step
    torpedoBoatTorpedoes: "0150e96b",
    // ships=5 inFlight=10 p.fired=90 p.hits=180 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=47.5t · 99.9 µs/step
    disarm: "bb1c101c",
    // ships=3 inFlight=0 p.fired=32 p.hits=32 b.fired=44 b.hits=2178 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=38.5t · 86.7 µs/step
    disarmBeams: "83154ec9",
    // ships=3 inFlight=0 p.fired=18 p.hits=44 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=61.3t · 38.7 µs/step
    disarmRails: "7367a06e",
    // ships=2 inFlight=33 p.fired=175 p.hits=392 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=23.1t · 68.6 µs/step
    ordering: "9ab99e10",
    // ships=11 inFlight=0 p.fired=87 p.hits=236 b.fired=9 b.hits=513 contacts=46 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=3 culled=2 scrap=89.8t · 204.8 µs/step
    standoff: "2ba59d18",
    // ships=20 inFlight=20 p.fired=178 p.hits=368 b.fired=23 b.hits=1873 contacts=1476 bumps=15 rams=0 crashes=0 crippledCrashes=5 severed=23 culled=0 scrap=219.4t · 211.8 µs/step
    column: "93113e22",
    // ships=4 inFlight=1 p.fired=14 p.hits=64 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=37.3t · 74.7 µs/step
    split: "2cdb36ca",
    // ships=20 inFlight=2 p.fired=0 p.hits=10 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74345.9t · 2049.1 µs/step
    crash: "63f34837",
    // ships=12 inFlight=0 p.fired=0 p.hits=21 b.fired=9 b.hits=1445 contacts=92 bumps=1 rams=0 crashes=4 crippledCrashes=5 severed=8 culled=0 scrap=292.5t · 260.7 µs/step
    torchRun: "0116a7b7",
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
    // ships=5 inFlight=0 p.fired=66 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.7t · 67.1 µs/step
    factory: "3a2e326c",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 12.8 µs/step
    shipyard: "b5d153a6",
    // ships=5 inFlight=4 p.fired=33 p.hits=37 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.2t · 98.6 µs/step
    rearm: "0896ed8d",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=9 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 51.3 µs/step
    tanker: "7d1ce6b6",
    // ships=20 inFlight=0 p.fired=48 p.hits=120 b.fired=265 b.hits=7814 contacts=193 bumps=5 rams=2 crashes=4 crippledCrashes=0 severed=1 culled=0 scrap=10.1t · 569.6 µs/step
    beamCarrier: "8a903a50",
    // ships=2 inFlight=2 p.fired=75 p.hits=174 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 21.9 µs/step
    passes: "f731287c",
    // ships=2 inFlight=0 p.fired=61 p.hits=113 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 20.2 µs/step
    circling: "f7f5b1c6",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 37.1 µs/step
    orbiting: "af1d16d8",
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
