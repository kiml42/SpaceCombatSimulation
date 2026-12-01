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
    // ships=3 inFlight=25 p.fired=115 p.hits=211 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=43.8t · 188.9 µs/step
    duel: "8c6affd1",
    // ships=4 inFlight=2 p.fired=49 p.hits=108 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=97.7t · 170.5 µs/step
    railDuel: "8cf117fc",
    // ships=2 inFlight=0 p.fired=22 p.hits=81 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=41.9t · 75.6 µs/step
    armourCorvettes: "ce5ee223",
    // ships=2 inFlight=0 p.fired=12 p.hits=15 b.fired=25 b.hits=1379 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.8t · 73.4 µs/step
    armourBeamCorvettes: "bdea612f",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.0 µs/step
    armourRailCorvettes: "8d794692",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=287 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=48.4t · 47.2 µs/step
    armourLanceCorvettes: "f56350f6",
    // ships=3 inFlight=20 p.fired=169 p.hits=310 b.fired=1 b.hits=92 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=82.0t · 165.4 µs/step
    lanceDuel: "709deb70",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=44 b.hits=3783 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=34.9t · 116.7 µs/step
    beamDuel: "9cc92560",
    // ships=2 inFlight=15 p.fired=66 p.hits=91 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.0t · 97.8 µs/step
    binary: "b7c2441e",
    // ships=4 inFlight=0 p.fired=127 p.hits=224 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=44.1t · 91.9 µs/step
    kernels: "e8f124bc",
    // ships=12 inFlight=0 p.fired=79 p.hits=146 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=24.9t · 94.4 µs/step
    asteroidField: "ca8b344c",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-25.2t · 34.5 µs/step
    mining: "4d523235",
    // ships=10 inFlight=0 p.fired=428 p.hits=958 b.fired=0 b.hits=0 contacts=101 bumps=3 rams=0 crashes=1 crippledCrashes=2 severed=3 culled=3 scrap=129.0t · 534.3 µs/step
    rivalMines: "5cc1b4ad",
    // ships=22 inFlight=19 p.fired=41 p.hits=30 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.5t · 479.7 µs/step
    swarm: "53b28404",
    // ships=303 inFlight=220 p.fired=735 p.hits=790 b.fired=0 b.hits=0 contacts=124 bumps=3 rams=0 crashes=5 crippledCrashes=1 severed=6 culled=5 scrap=23.8t · 16583.4 µs/step
    superSwarm: "6c5f4d44",
    // ships=9 inFlight=0 p.fired=0 p.hits=37 b.fired=8 b.hits=1461 contacts=8 bumps=0 rams=2 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=21.6t · 102.8 µs/step
    torpedoes: "9ead8244",
    // ships=10 inFlight=0 p.fired=0 p.hits=272 b.fired=8 b.hits=49 contacts=3 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=23.1t · 153.2 µs/step
    torpedoesWarhead: "b6d2f690",
    // ships=10 inFlight=0 p.fired=0 p.hits=442 b.fired=6 b.hits=176 contacts=4 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=20.0t · 92.9 µs/step
    torpedoesShaped: "18e35a21",
    // ships=3 inFlight=0 p.fired=2 p.hits=89 b.fired=0 b.hits=0 contacts=11 bumps=0 rams=1 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=65.4t · 61.5 µs/step
    torpedoesGunPlatform: "ef02fa6f",
    // ships=5 inFlight=0 p.fired=2 p.hits=531 b.fired=0 b.hits=0 contacts=377 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=69.9t · 124.0 µs/step
    torpedoesWarheadGunPlatform: "09013f48",
    // ships=8 inFlight=0 p.fired=1 p.hits=172 b.fired=0 b.hits=0 contacts=5 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=41.8t · 82.7 µs/step
    torpedoesShapedGunPlatform: "9ea29f53",
    // ships=6 inFlight=0 p.fired=26 p.hits=163 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=22.9t · 152.1 µs/step
    torpedoBoatTorpedoes: "674e9fb4",
    // ships=5 inFlight=20 p.fired=115 p.hits=224 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=86.0t · 116.2 µs/step
    disarm: "122ca181",
    // ships=3 inFlight=0 p.fired=37 p.hits=47 b.fired=46 b.hits=2362 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.5t · 99.4 µs/step
    disarmBeams: "e58b9245",
    // ships=5 inFlight=0 p.fired=52 p.hits=102 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=264.7t · 68.7 µs/step
    disarmRails: "b2df8977",
    // ships=2 inFlight=0 p.fired=150 p.hits=346 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=17.4t · 57.8 µs/step
    ordering: "1de31bcf",
    // ships=10 inFlight=1 p.fired=82 p.hits=189 b.fired=9 b.hits=514 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=79.9t · 155.1 µs/step
    standoff: "ee91037b",
    // ships=24 inFlight=24 p.fired=284 p.hits=513 b.fired=24 b.hits=1768 contacts=2039 bumps=16 rams=0 crashes=0 crippledCrashes=16 severed=32 culled=0 scrap=247.0t · 239.4 µs/step
    column: "b533066f",
    // ships=3 inFlight=0 p.fired=15 p.hits=77 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=1 scrap=40.9t · 89.2 µs/step
    split: "ff256d7c",
    // ships=20 inFlight=2 p.fired=0 p.hits=10 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74345.9t · 2049.1 µs/step
    crash: "63f34837",
    // ships=10 inFlight=0 p.fired=0 p.hits=0 b.fired=8 b.hits=1444 contacts=195 bumps=0 rams=0 crashes=4 crippledCrashes=1 severed=5 culled=0 scrap=36.0t · 177.4 µs/step
    torchRun: "fce17c2c",
    // ships=4 inFlight=50 p.fired=179 p.hits=618 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=26.3t · 148.1 µs/step
    hooked: "51c67f27",
    // ships=2 inFlight=0 p.fired=20 p.hits=82 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=17.6t · 41.3 µs/step
    broadside: "ee77436c",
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
    // ships=5 inFlight=0 p.fired=66 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.7t · 59.3 µs/step
    factory: "fa088138",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 12.8 µs/step
    shipyard: "b5d153a6",
    // ships=5 inFlight=3 p.fired=39 p.hits=39 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.3t · 78.8 µs/step
    rearm: "6b1fcf43",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=9 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 47.2 µs/step
    tanker: "258c3353",
    // ships=20 inFlight=0 p.fired=33 p.hits=96 b.fired=282 b.hits=8727 contacts=125 bumps=2 rams=1 crashes=4 crippledCrashes=0 severed=1 culled=0 scrap=9.8t · 513.8 µs/step
    beamCarrier: "f6bf7e1a",
    // ships=2 inFlight=0 p.fired=75 p.hits=175 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 22.7 µs/step
    passes: "f812e042",
    // ships=2 inFlight=0 p.fired=61 p.hits=110 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 22.5 µs/step
    circling: "4ba8de23",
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
