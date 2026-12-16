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
    // ships=7 inFlight=2 p.fired=193 p.hits=586 b.fired=0 b.hits=0 contacts=12 bumps=0 rams=1 crashes=0 crippledCrashes=2 severed=4 culled=0 scrap=61.4t · 236.0 µs/step
    duel: "bdb66eb3",
    // ships=4 inFlight=2 p.fired=117 p.hits=341 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=156.8t · 142.4 µs/step
    railDuel: "61919ac7",
    // ships=5 inFlight=0 p.fired=8 p.hits=31 b.fired=0 b.hits=0 contacts=4 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=70.4t · 50.2 µs/step
    armourCorvettes: "0e6d76f3",
    // ships=2 inFlight=0 p.fired=7 p.hits=11 b.fired=27 b.hits=772 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.4t · 76.3 µs/step
    armourBeamCorvettes: "c175f2e0",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 18.9 µs/step
    armourRailCorvettes: "a819a4a7",
    // ships=3 inFlight=0 p.fired=7 p.hits=15 b.fired=1 b.hits=83 contacts=3 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=29.6t · 46.5 µs/step
    armourLanceCorvettes: "ec611f3e",
    // ships=9 inFlight=0 p.fired=207 p.hits=587 b.fired=1 b.hits=227 contacts=543 bumps=1 rams=0 crashes=3 crippledCrashes=3 severed=8 culled=0 scrap=125.5t · 125.8 µs/step
    lanceDuel: "16138b9d",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=77 b.hits=3391 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=1 scrap=38.8t · 87.8 µs/step
    beamDuel: "f7b51cb5",
    // ships=2 inFlight=42 p.fired=149 p.hits=342 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=25.2t · 58.5 µs/step
    binary: "3679d987",
    // ships=8 inFlight=0 p.fired=253 p.hits=750 b.fired=0 b.hits=0 contacts=652 bumps=0 rams=0 crashes=1 crippledCrashes=11 severed=7 culled=0 scrap=38.8t · 93.3 µs/step
    kernels: "3adf0057",
    // ships=12 inFlight=0 p.fired=129 p.hits=311 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=29.2t · 53.1 µs/step
    asteroidField: "67a3f53c",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=12 inFlight=0 p.fired=316 p.hits=501 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=2 severed=1 culled=1 scrap=28.8t · 527.8 µs/step
    rivalMines: "d395247c",
    // ships=22 inFlight=95 p.fired=175 p.hits=41 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.7t · 441.7 µs/step
    swarm: "cc8e32f5",
    // ships=306 inFlight=190 p.fired=842 p.hits=1261 b.fired=0 b.hits=0 contacts=359 bumps=4 rams=0 crashes=7 crippledCrashes=0 severed=6 culled=2 scrap=17.4t · 14296.8 µs/step
    superSwarm: "808a231d",
    // ships=7 inFlight=0 p.fired=0 p.hits=92 b.fired=2 b.hits=99 contacts=14 bumps=0 rams=3 crashes=2 crippledCrashes=0 severed=1 culled=0 scrap=35.8t · 77.6 µs/step
    torpedoes: "cfb03ef9",
    // ships=9 inFlight=0 p.fired=0 p.hits=339 b.fired=1 b.hits=15 contacts=3 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=27.9t · 118.0 µs/step
    torpedoesWarhead: "a32897e9",
    // ships=9 inFlight=0 p.fired=0 p.hits=511 b.fired=4 b.hits=124 contacts=43 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=21.8t · 97.3 µs/step
    torpedoesShaped: "c6592d1f",
    // ships=1 inFlight=0 p.fired=1 p.hits=99 b.fired=0 b.hits=0 contacts=14 bumps=0 rams=2 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=93.6t · 58.5 µs/step
    torpedoesGunPlatform: "6d108d9f",
    // ships=10 inFlight=0 p.fired=1 p.hits=208 b.fired=0 b.hits=0 contacts=330 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=43.4t · 134.5 µs/step
    torpedoesWarheadGunPlatform: "9887a59f",
    // ships=11 inFlight=0 p.fired=1 p.hits=64 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=15.3t · 104.1 µs/step
    torpedoesShapedGunPlatform: "d42e800a",
    // ships=8 inFlight=0 p.fired=22 p.hits=351 b.fired=0 b.hits=0 contacts=6 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=1 culled=0 scrap=37.4t · 497.9 µs/step
    torpedoBoatTorpedoes: "5e540524",
    // ships=5 inFlight=19 p.fired=117 p.hits=315 b.fired=0 b.hits=0 contacts=700 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=32.8t · 82.7 µs/step
    disarm: "23e80876",
    // ships=3 inFlight=0 p.fired=55 p.hits=137 b.fired=61 b.hits=2153 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=48.7t · 84.8 µs/step
    disarmBeams: "aef642a5",
    // ships=3 inFlight=1 p.fired=79 p.hits=280 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=26.0t · 51.0 µs/step
    disarmRails: "d2d6f20d",
    // ships=9 inFlight=119 p.fired=210 p.hits=505 b.fired=0 b.hits=0 contacts=776 bumps=6 rams=0 crashes=0 crippledCrashes=0 severed=16 culled=2 scrap=54.5t · 80.9 µs/step
    ordering: "6f93fe4d",
    // ships=10 inFlight=0 p.fired=128 p.hits=325 b.fired=29 b.hits=981 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=1 scrap=95.1t · 177.1 µs/step
    standoff: "49662f1f",
    // ships=13 inFlight=0 p.fired=256 p.hits=1077 b.fired=59 b.hits=2370 contacts=1056 bumps=12 rams=0 crashes=0 crippledCrashes=4 severed=17 culled=0 scrap=241.4t · 197.1 µs/step
    column: "5607f5aa",
    // ships=4 inFlight=0 p.fired=15 p.hits=57 b.fired=0 b.hits=0 contacts=3 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=36.8t · 87.3 µs/step
    split: "c5a1a45f",
    // ships=7 inFlight=7 p.fired=0 p.hits=27 b.fired=0 b.hits=0 contacts=4522 bumps=8 rams=0 crashes=0 crippledCrashes=28 severed=26 culled=0 scrap=68109.8t · 766.3 µs/step
    crash: "580e3d26",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=39 b.hits=1622 contacts=2434 bumps=1 rams=0 crashes=4 crippledCrashes=2 severed=4 culled=0 scrap=30.6t · 135.7 µs/step
    torchRun: "da821f27",
    // ships=5 inFlight=74 p.fired=313 p.hits=1063 b.fired=0 b.hits=0 contacts=347 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=66.5t · 118.8 µs/step
    hooked: "80772ce0",
    // ships=2 inFlight=0 p.fired=12 p.hits=64 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=16.4t · 39.0 µs/step
    broadside: "3ec4caa1",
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
    // ships=4 inFlight=0 p.fired=75 p.hits=57 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.8t · 60.3 µs/step
    factory: "92b6cad4",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 11.1 µs/step
    shipyard: "ce9b0c62",
    // ships=5 inFlight=0 p.fired=49 p.hits=58 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=0.4t · 117.4 µs/step
    rearm: "dd965ca3",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=1 p.fired=269 p.hits=645 b.fired=239 b.hits=2426 contacts=12 bumps=0 rams=0 crashes=3 crippledCrashes=0 severed=2 culled=0 scrap=8.6t · 450.7 µs/step
    beamCarrier: "efe5cf67",
    // ships=2 inFlight=3 p.fired=75 p.hits=173 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 18.6 µs/step
    passes: "16350e26",
    // ships=2 inFlight=1 p.fired=62 p.hits=108 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 17.5 µs/step
    circling: "8b455c9c",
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
