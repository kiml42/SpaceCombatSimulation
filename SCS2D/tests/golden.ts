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
    // ships=3 inFlight=15 p.fired=94 p.hits=177 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=31.7t · 151.7 µs/step
    duel: "19b95cba",
    // ships=4 inFlight=2 p.fired=49 p.hits=106 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=1 culled=0 scrap=97.7t · 123.1 µs/step
    railDuel: "7f19d7f9",
    // ships=2 inFlight=0 p.fired=21 p.hits=85 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=41.0t · 66.9 µs/step
    armourCorvettes: "5465d916",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=25 b.hits=1112 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=13.4t · 58.1 µs/step
    armourBeamCorvettes: "a7d88bf4",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=39.9t · 16.0 µs/step
    armourRailCorvettes: "8d794692",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=287 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=48.4t · 47.2 µs/step
    armourLanceCorvettes: "f56350f6",
    // ships=3 inFlight=11 p.fired=169 p.hits=304 b.fired=1 b.hits=91 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=82.1t · 124.1 µs/step
    lanceDuel: "006ed92d",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=46 b.hits=3498 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=31.9t · 115.8 µs/step
    beamDuel: "66b18aee",
    // ships=2 inFlight=15 p.fired=66 p.hits=91 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=5.0t · 97.8 µs/step
    binary: "b7c2441e",
    // ships=4 inFlight=0 p.fired=127 p.hits=224 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=44.1t · 91.9 µs/step
    kernels: "e8f124bc",
    // ships=12 inFlight=0 p.fired=79 p.hits=146 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=24.9t · 94.4 µs/step
    asteroidField: "ca8b344c",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 crashes=0 severed=0 culled=0 scrap=-25.2t · 34.5 µs/step
    mining: "4d523235",
    // ships=12 inFlight=19 p.fired=134 p.hits=293 b.fired=0 b.hits=0 contacts=1729 bumps=6 crashes=7 severed=1 culled=1 scrap=76.5t · 544.1 µs/step
    rivalMines: "ba37138a",
    // ships=22 inFlight=8 p.fired=30 p.hits=31 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=0.4t · 513.7 µs/step
    swarm: "74317106",
    // ships=303 inFlight=248 p.fired=772 p.hits=843 b.fired=0 b.hits=0 contacts=128 bumps=3 crashes=6 severed=6 culled=5 scrap=24.2t · 18325.4 µs/step
    superSwarm: "4247f16b",
    // ships=9 inFlight=0 p.fired=0 p.hits=39 b.fired=8 b.hits=1494 contacts=115 bumps=0 crashes=2 severed=1 culled=0 scrap=21.6t · 105.9 µs/step
    torpedoes: "54585434",
    // ships=10 inFlight=0 p.fired=0 p.hits=272 b.fired=8 b.hits=57 contacts=3 bumps=0 crashes=1 severed=0 culled=0 scrap=22.5t · 152.5 µs/step
    torpedoesWarhead: "7afb0046",
    // ships=11 inFlight=0 p.fired=0 p.hits=276 b.fired=7 b.hits=234 contacts=19 bumps=0 crashes=1 severed=1 culled=0 scrap=19.4t · 117.5 µs/step
    torpedoesShaped: "1c408c8c",
    // ships=3 inFlight=0 p.fired=2 p.hits=89 b.fired=0 b.hits=0 contacts=11 bumps=0 crashes=1 severed=0 culled=0 scrap=65.4t · 64.5 µs/step
    torpedoesGunPlatform: "0a5d2dbd",
    // ships=5 inFlight=0 p.fired=2 p.hits=531 b.fired=0 b.hits=0 contacts=377 bumps=1 crashes=0 severed=2 culled=0 scrap=69.9t · 97.6 µs/step
    torpedoesWarheadGunPlatform: "75d9e348",
    // ships=8 inFlight=0 p.fired=1 p.hits=172 b.fired=0 b.hits=0 contacts=5 bumps=0 crashes=0 severed=0 culled=0 scrap=41.8t · 79.8 µs/step
    torpedoesShapedGunPlatform: "5010ff50",
    // ships=6 inFlight=0 p.fired=26 p.hits=163 b.fired=0 b.hits=0 contacts=2 bumps=0 crashes=0 severed=0 culled=0 scrap=22.9t · 152.1 µs/step
    torpedoBoatTorpedoes: "674e9fb4",
    // ships=5 inFlight=20 p.fired=115 p.hits=224 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=1 culled=0 scrap=86.0t · 116.2 µs/step
    disarm: "122ca181",
    // ships=3 inFlight=0 p.fired=37 p.hits=47 b.fired=46 b.hits=2362 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=39.5t · 99.4 µs/step
    disarmBeams: "e58b9245",
    // ships=5 inFlight=0 p.fired=52 p.hits=102 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=2 culled=0 scrap=264.7t · 68.7 µs/step
    disarmRails: "b2df8977",
    // ships=2 inFlight=0 p.fired=150 p.hits=365 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=15.7t · 60.5 µs/step
    ordering: "cca1ff35",
    // ships=11 inFlight=0 p.fired=70 p.hits=174 b.fired=9 b.hits=514 contacts=6 bumps=0 crashes=1 severed=1 culled=0 scrap=79.9t · 153.1 µs/step
    standoff: "030f3d96",
    // ships=24 inFlight=25 p.fired=285 p.hits=546 b.fired=24 b.hits=1771 contacts=2037 bumps=16 crashes=16 severed=32 culled=0 scrap=265.2t · 232.7 µs/step
    column: "b1248dbd",
    // ships=3 inFlight=8 p.fired=15 p.hits=76 b.fired=0 b.hits=0 contacts=1 bumps=0 crashes=0 severed=2 culled=1 scrap=37.3t · 76.9 µs/step
    split: "58722b35",
    // ships=20 inFlight=2 p.fired=0 p.hits=10 b.fired=0 b.hits=0 contacts=25 bumps=0 crashes=3 severed=0 culled=0 scrap=74345.9t · 2049.1 µs/step
    crash: "63f34837",
    // ships=10 inFlight=0 p.fired=0 p.hits=0 b.fired=8 b.hits=1444 contacts=195 bumps=0 crashes=5 severed=5 culled=0 scrap=36.0t · 177.4 µs/step
    torchRun: "fce17c2c",
    // ships=4 inFlight=50 p.fired=179 p.hits=618 b.fired=0 b.hits=0 contacts=1 bumps=1 crashes=0 severed=0 culled=0 scrap=26.3t · 148.1 µs/step
    hooked: "51c67f27",
    // ships=2 inFlight=8 p.fired=28 p.hits=122 b.fired=0 b.hits=0 contacts=110 bumps=1 crashes=0 severed=1 culled=0 scrap=24.0t · 53.2 µs/step
    broadside: "a0e35239",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 crashes=0 severed=0 culled=0 scrap=5.1t · 21.2 µs/step
    salvageRun: "391c62d6",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 severed=0 culled=0 scrap=6.0t · 20.2 µs/step
    mending: "f63e907e",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=1.4t · 7.9 µs/step
    refitting: "ad4647fd",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=144.1t · 29.6 µs/step
    catamaranRefits: "d012c79a",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=28 bumps=3 crashes=0 severed=3 culled=0 scrap=108.3t · 43.5 µs/step
    scavenge: "5feaf258",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=0.0t · 34.4 µs/step
    padRebuild: "ade4427a",
    // ships=5 inFlight=0 p.fired=66 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=1.7t · 59.3 µs/step
    factory: "fa088138",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=1 culled=0 scrap=33.5t · 12.8 µs/step
    shipyard: "b5d153a6",
    // ships=5 inFlight=3 p.fired=39 p.hits=39 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=0.3t · 78.8 µs/step
    rearm: "6b1fcf43",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=9 bumps=2 crashes=0 severed=2 culled=0 scrap=0.3t · 47.2 µs/step
    tanker: "258c3353",
    // ships=20 inFlight=0 p.fired=46 p.hits=103 b.fired=307 b.hits=8778 contacts=122 bumps=2 crashes=3 severed=1 culled=0 scrap=9.1t · 533.9 µs/step
    beamCarrier: "8736d0df",
    // ships=2 inFlight=0 p.fired=75 p.hits=175 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=14.3t · 22.7 µs/step
    passes: "f812e042",
    // ships=2 inFlight=0 p.fired=61 p.hits=110 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=14.3t · 22.5 µs/step
    circling: "4ba8de23",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=0.0t · 37.1 µs/step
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
