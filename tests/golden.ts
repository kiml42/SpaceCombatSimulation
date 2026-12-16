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
    // ships=3 inFlight=25 p.fired=121 p.hits=402 b.fired=0 b.hits=0 contacts=16 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=40.1t · 211.8 µs/step
    duel: "78ac15be",
    // ships=4 inFlight=2 p.fired=115 p.hits=403 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=193.7t · 193.7 µs/step
    railDuel: "43e4d1cc",
    // ships=7 inFlight=0 p.fired=9 p.hits=29 b.fired=0 b.hits=0 contacts=376 bumps=0 rams=1 crashes=5 crippledCrashes=6 severed=5 culled=0 scrap=46.4t · 83.7 µs/step
    armourCorvettes: "4ad2840b",
    // ships=2 inFlight=0 p.fired=6 p.hits=7 b.fired=28 b.hits=846 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 89.5 µs/step
    armourBeamCorvettes: "d2e201b4",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 18.9 µs/step
    armourRailCorvettes: "a819a4a7",
    // ships=2 inFlight=0 p.fired=6 p.hits=11 b.fired=1 b.hits=102 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=28.7t · 37.6 µs/step
    armourLanceCorvettes: "6b91b0aa",
    // ships=11 inFlight=0 p.fired=190 p.hits=636 b.fired=1 b.hits=204 contacts=779 bumps=5 rams=0 crashes=5 crippledCrashes=10 severed=11 culled=0 scrap=113.3t · 99.9 µs/step
    lanceDuel: "6f98c70f",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=84 b.hits=4163 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=1 scrap=55.9t · 80.8 µs/step
    beamDuel: "39c0fe9b",
    // ships=4 inFlight=54 p.fired=154 p.hits=466 b.fired=0 b.hits=0 contacts=320 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=26.3t · 48.7 µs/step
    binary: "7cb38550",
    // ships=6 inFlight=0 p.fired=153 p.hits=526 b.fired=0 b.hits=0 contacts=658 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=35.5t · 29.9 µs/step
    kernels: "0bb91558",
    // ships=15 inFlight=0 p.fired=239 p.hits=962 b.fired=0 b.hits=0 contacts=568 bumps=2 rams=0 crashes=2 crippledCrashes=1 severed=3 culled=0 scrap=35.6t · 61.6 µs/step
    asteroidField: "0bc2b8cf",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=11 inFlight=0 p.fired=313 p.hits=829 b.fired=0 b.hits=0 contacts=4272 bumps=6 rams=0 crashes=7 crippledCrashes=0 severed=0 culled=0 scrap=194.1t · 597.2 µs/step
    rivalMines: "a122f206",
    // ships=22 inFlight=52 p.fired=140 p.hits=102 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.9t · 411.9 µs/step
    swarm: "1eae4b38",
    // ships=308 inFlight=258 p.fired=609 p.hits=754 b.fired=0 b.hits=0 contacts=328 bumps=2 rams=0 crashes=8 crippledCrashes=1 severed=8 culled=2 scrap=19.0t · 13949.8 µs/step
    superSwarm: "40941a6e",
    // ships=10 inFlight=1 p.fired=0 p.hits=2756 b.fired=8 b.hits=353 contacts=193 bumps=3 rams=2 crashes=2 crippledCrashes=0 severed=5 culled=0 scrap=55.0t · 73.4 µs/step
    torpedoes: "4dfce596",
    // ships=11 inFlight=0 p.fired=0 p.hits=178 b.fired=4 b.hits=19 contacts=3 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=35.4t · 111.9 µs/step
    torpedoesWarhead: "d8303673",
    // ships=9 inFlight=0 p.fired=0 p.hits=288 b.fired=5 b.hits=77 contacts=55 bumps=1 rams=0 crashes=1 crippledCrashes=0 severed=3 culled=0 scrap=49.6t · 80.1 µs/step
    torpedoesShaped: "a8799617",
    // ships=4 inFlight=0 p.fired=2 p.hits=89 b.fired=0 b.hits=0 contacts=33 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=3 culled=0 scrap=58.2t · 83.3 µs/step
    torpedoesGunPlatform: "3ca113e7",
    // ships=7 inFlight=0 p.fired=1 p.hits=305 b.fired=0 b.hits=0 contacts=134 bumps=0 rams=0 crashes=4 crippledCrashes=1 severed=1 culled=0 scrap=40.6t · 116.9 µs/step
    torpedoesWarheadGunPlatform: "cc33b877",
    // ships=6 inFlight=0 p.fired=1 p.hits=139 b.fired=0 b.hits=0 contacts=40 bumps=0 rams=0 crashes=1 crippledCrashes=1 severed=1 culled=0 scrap=46.6t · 93.9 µs/step
    torpedoesShapedGunPlatform: "be31940c",
    // ships=10 inFlight=0 p.fired=14 p.hits=51 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.6t · 145.3 µs/step
    torpedoBoatTorpedoes: "34750911",
    // ships=7 inFlight=27 p.fired=233 p.hits=1068 b.fired=0 b.hits=0 contacts=223 bumps=4 rams=0 crashes=2 crippledCrashes=0 severed=3 culled=0 scrap=43.0t · 93.7 µs/step
    disarm: "a3f8a495",
    // ships=3 inFlight=4 p.fired=57 p.hits=154 b.fired=64 b.hits=2230 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=50.3t · 111.7 µs/step
    disarmBeams: "2ce58c06",
    // ships=5 inFlight=0 p.fired=140 p.hits=592 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=29.4t · 94.4 µs/step
    disarmRails: "11dc8fe5",
    // ships=12 inFlight=118 p.fired=210 p.hits=511 b.fired=0 b.hits=0 contacts=870 bumps=7 rams=0 crashes=0 crippledCrashes=3 severed=19 culled=2 scrap=112.0t · 66.9 µs/step
    ordering: "979c9823",
    // ships=10 inFlight=0 p.fired=90 p.hits=257 b.fired=23 b.hits=752 contacts=1 bumps=0 rams=1 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=96.5t · 140.1 µs/step
    standoff: "9498faff",
    // ships=27 inFlight=0 p.fired=349 p.hits=1530 b.fired=43 b.hits=1534 contacts=1331 bumps=13 rams=0 crashes=7 crippledCrashes=16 severed=26 culled=0 scrap=252.8t · 255.3 µs/step
    column: "3deea773",
    // ships=5 inFlight=2 p.fired=11 p.hits=85 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=39.9t · 98.1 µs/step
    split: "c93355f2",
    // ships=7 inFlight=7 p.fired=0 p.hits=27 b.fired=0 b.hits=0 contacts=4522 bumps=8 rams=0 crashes=0 crippledCrashes=28 severed=26 culled=0 scrap=68109.8t · 766.3 µs/step
    crash: "580e3d26",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=25 b.hits=1068 contacts=1258 bumps=1 rams=0 crashes=4 crippledCrashes=1 severed=4 culled=0 scrap=30.3t · 139.4 µs/step
    torchRun: "cf8a0719",
    // ships=4 inFlight=74 p.fired=282 p.hits=946 b.fired=0 b.hits=0 contacts=229 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=61.1t · 124.6 µs/step
    hooked: "36e98c77",
    // ships=2 inFlight=0 p.fired=9 p.hits=39 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=15.6t · 34.0 µs/step
    broadside: "276b6826",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 21.3 µs/step
    salvageRun: "5f65e8f4",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 5.7 µs/step
    mending: "ae2f4204",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 5.9 µs/step
    refitting: "8761e37c",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=203.2t · 45.5 µs/step
    catamaranRefits: "e9337f86",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=38 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=108.3t · 33.3 µs/step
    scavenge: "d6e1e6e0",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 27.3 µs/step
    bayRebuild: "76de3c07",
    // ships=4 inFlight=0 p.fired=16 p.hits=50 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.7t · 40.1 µs/step
    factory: "cf780443",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 11.1 µs/step
    shipyard: "ce9b0c62",
    // ships=3 inFlight=0 p.fired=16 p.hits=61 b.fired=0 b.hits=0 contacts=38 bumps=0 rams=1 crashes=5 crippledCrashes=1 severed=2 culled=1 scrap=0.9t · 38.9 µs/step
    rearm: "eb47085a",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=0 p.fired=1 p.hits=2 b.fired=276 b.hits=6613 contacts=3 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=14.3t · 321.5 µs/step
    beamCarrier: "31f07c7c",
    // ships=2 inFlight=0 p.fired=75 p.hits=109 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 18.1 µs/step
    passes: "44156521",
    // ships=2 inFlight=1 p.fired=62 p.hits=99 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 16.5 µs/step
    circling: "af9737bc",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 29.6 µs/step
    orbiting: "c47c9245",
};

/** The battles slow enough to need a test file each, so they run beside the rest. */
export const ALONE: readonly ScenarioName[] = ["superSwarm", "rivalMines"];

/** Fought twice, between them covering guns, beams, torpedoes, severing, welding, mining, bays and building. */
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
