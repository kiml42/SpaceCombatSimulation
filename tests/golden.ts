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
    // ships=8 inFlight=22 p.fired=118 p.hits=237 b.fired=0 b.hits=0 contacts=119 bumps=2 rams=1 crashes=0 crippledCrashes=0 severed=6 culled=0 scrap=78.5t · 294.0 µs/step
    duel: "0d7ac660",
    // ships=4 inFlight=3 p.fired=62 p.hits=138 b.fired=0 b.hits=0 contacts=24 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=145.5t · 123.8 µs/step
    railDuel: "fd1f7bb6",
    // ships=2 inFlight=0 p.fired=21 p.hits=81 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=41.8t · 50.2 µs/step
    armourCorvettes: "0fd94b62",
    // ships=2 inFlight=0 p.fired=12 p.hits=22 b.fired=24 b.hits=1152 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=16.4t · 67.7 µs/step
    armourBeamCorvettes: "ee4ebc35",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 17.5 µs/step
    armourRailCorvettes: "bcd60b69",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=287 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=47.5t · 53.7 µs/step
    armourLanceCorvettes: "b3195e2d",
    // ships=8 inFlight=12 p.fired=142 p.hits=254 b.fired=3 b.hits=400 contacts=581 bumps=3 rams=0 crashes=0 crippledCrashes=5 severed=9 culled=0 scrap=142.4t · 84.8 µs/step
    lanceDuel: "df8361f8",
    // ships=6 inFlight=0 p.fired=0 p.hits=9 b.fired=42 b.hits=3737 contacts=422 bumps=2 rams=1 crashes=1 crippledCrashes=2 severed=5 culled=1 scrap=51.2t · 113.3 µs/step
    beamDuel: "1c01d97a",
    // ships=2 inFlight=14 p.fired=33 p.hits=55 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.6t · 42.1 µs/step
    binary: "29f72715",
    // ships=4 inFlight=0 p.fired=78 p.hits=117 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=33.6t · 44.1 µs/step
    kernels: "3bfcb924",
    // ships=12 inFlight=0 p.fired=80 p.hits=137 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=26.0t · 55.5 µs/step
    asteroidField: "6191a8e2",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=102 bumps=2 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=-25.7t · 44.6 µs/step
    mining: "658a5e86",
    // ships=18 inFlight=1 p.fired=742 p.hits=1606 b.fired=0 b.hits=0 contacts=124 bumps=2 rams=0 crashes=0 crippledCrashes=1 severed=0 culled=0 scrap=-42.3t · 693.6 µs/step
    rivalMines: "57a97cf9",
    // ships=22 inFlight=56 p.fired=91 p.hits=87 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.3t · 670.1 µs/step
    swarm: "b7ecfc6d",
    // ships=303 inFlight=83 p.fired=397 p.hits=540 b.fired=0 b.hits=0 contacts=289 bumps=2 rams=0 crashes=7 crippledCrashes=0 severed=6 culled=5 scrap=14.9t · 20102.0 µs/step
    superSwarm: "442e4197",
    // ships=10 inFlight=0 p.fired=0 p.hits=61 b.fired=6 b.hits=608 contacts=150 bumps=1 rams=3 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=16.9t · 148.1 µs/step
    torpedoes: "86c86dda",
    // ships=12 inFlight=0 p.fired=0 p.hits=235 b.fired=6 b.hits=91 contacts=4 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=26.2t · 132.8 µs/step
    torpedoesWarhead: "66beeb24",
    // ships=10 inFlight=0 p.fired=0 p.hits=610 b.fired=6 b.hits=101 contacts=4 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=14.5t · 115.6 µs/step
    torpedoesShaped: "7ba5ade2",
    // ships=4 inFlight=0 p.fired=4 p.hits=86 b.fired=0 b.hits=0 contacts=14 bumps=0 rams=2 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=36.2t · 104.3 µs/step
    torpedoesGunPlatform: "f0f0bb1b",
    // ships=7 inFlight=0 p.fired=2 p.hits=311 b.fired=0 b.hits=0 contacts=5 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=36.9t · 118.2 µs/step
    torpedoesWarheadGunPlatform: "7b91c0fb",
    // ships=8 inFlight=0 p.fired=2 p.hits=176 b.fired=0 b.hits=0 contacts=5 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=37.1t · 113.4 µs/step
    torpedoesShapedGunPlatform: "a69b3f09",
    // ships=7 inFlight=0 p.fired=21 p.hits=214 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=23.0t · 183.2 µs/step
    torpedoBoatTorpedoes: "da65ea95",
    // ships=4 inFlight=0 p.fired=60 p.hits=141 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.4t · 103.0 µs/step
    disarm: "01e2887d",
    // ships=3 inFlight=0 p.fired=28 p.hits=32 b.fired=49 b.hits=2457 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=37.5t · 109.8 µs/step
    disarmBeams: "87f1793f",
    // ships=3 inFlight=0 p.fired=16 p.hits=35 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=79.5t · 45.5 µs/step
    disarmRails: "59cec186",
    // ships=2 inFlight=0 p.fired=10 p.hits=3 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=62.4t · 47.4 µs/step
    ordering: "3a56dcd7",
    // ships=11 inFlight=0 p.fired=103 p.hits=248 b.fired=11 b.hits=448 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=89.7t · 222.6 µs/step
    standoff: "3e775f6e",
    // ships=13 inFlight=0 p.fired=178 p.hits=431 b.fired=22 b.hits=1790 contacts=462 bumps=5 rams=0 crashes=0 crippledCrashes=2 severed=9 culled=0 scrap=227.2t · 205.5 µs/step
    column: "8c0b9178",
    // ships=5 inFlight=0 p.fired=12 p.hits=89 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=38.6t · 77.3 µs/step
    split: "0228e84b",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74709.7t · 1977.8 µs/step
    crash: "c79a4c97",
    // ships=15 inFlight=0 p.fired=0 p.hits=13 b.fired=5 b.hits=1472 contacts=738 bumps=4 rams=0 crashes=6 crippledCrashes=4 severed=12 culled=1 scrap=143.1t · 195.6 µs/step
    torchRun: "aa64d4f4",
    // ships=4 inFlight=44 p.fired=187 p.hits=732 b.fired=0 b.hits=0 contacts=242 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=30.3t · 93.6 µs/step
    hooked: "152210cd",
    // ships=2 inFlight=0 p.fired=37 p.hits=188 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.1t · 29.1 µs/step
    broadside: "ea0d7ff6",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 15.4 µs/step
    salvageRun: "6952e497",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 5.7 µs/step
    mending: "ae2f4204",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 5.9 µs/step
    refitting: "8761e37c",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=144.1t · 34.4 µs/step
    catamaranRefits: "0bd2927d",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=31 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=107.9t · 43.1 µs/step
    scavenge: "9689fe1c",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 39.0 µs/step
    padRebuild: "f62ec8c0",
    // ships=5 inFlight=0 p.fired=60 p.hits=59 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.7t · 97.1 µs/step
    factory: "42e0321c",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 14.3 µs/step
    shipyard: "5075a15b",
    // ships=5 inFlight=4 p.fired=31 p.hits=39 b.fired=0 b.hits=0 contacts=64 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=1 scrap=3.0t · 102.0 µs/step
    rearm: "8c2121f4",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=5 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 52.4 µs/step
    tanker: "f9d0399a",
    // ships=20 inFlight=0 p.fired=7 p.hits=15 b.fired=323 b.hits=9120 contacts=68 bumps=1 rams=0 crashes=4 crippledCrashes=0 severed=1 culled=0 scrap=9.6t · 557.5 µs/step
    beamCarrier: "15ea2c28",
    // ships=2 inFlight=3 p.fired=75 p.hits=168 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 22.5 µs/step
    passes: "a974d16b",
    // ships=2 inFlight=1 p.fired=63 p.hits=121 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 22.5 µs/step
    circling: "34c0008b",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 33.8 µs/step
    orbiting: "24a9b445",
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
