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
    // ships=3 inFlight=0 p.fired=128 p.hits=235 b.fired=0 b.hits=0 contacts=239 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=72.3t · 244.6 µs/step
    duel: "7ffedbf5",
    // ships=3 inFlight=0 p.fired=30 p.hits=63 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=53.3t · 89.8 µs/step
    railDuel: "e12f0d97",
    // ships=2 inFlight=0 p.fired=20 p.hits=70 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=40.1t · 43.7 µs/step
    armourCorvettes: "d54f32d6",
    // ships=2 inFlight=0 p.fired=12 p.hits=13 b.fired=25 b.hits=1115 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=15.2t · 66.8 µs/step
    armourBeamCorvettes: "2b7face5",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.8 µs/step
    armourRailCorvettes: "8cbacfd7",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=285 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=46.8t · 45.4 µs/step
    armourLanceCorvettes: "e6b3584f",
    // ships=5 inFlight=0 p.fired=119 p.hits=227 b.fired=2 b.hits=396 contacts=120 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=191.9t · 118.4 µs/step
    lanceDuel: "d6d21668",
    // ships=5 inFlight=0 p.fired=0 p.hits=6 b.fired=30 b.hits=2614 contacts=119 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=68.1t · 95.4 µs/step
    beamDuel: "05931ce7",
    // ships=7 inFlight=19 p.fired=189 p.hits=367 b.fired=0 b.hits=0 contacts=277 bumps=3 rams=0 crashes=1 crippledCrashes=0 severed=5 culled=0 scrap=98.9t · 276.7 µs/step
    farDuel: "324a0074",
    // ships=3 inFlight=0 p.fired=129 p.hits=183 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=40.3t · 130.0 µs/step
    farEvadingDuel: "affa1e42",
    // ships=2 inFlight=29 p.fired=82 p.hits=135 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.6t · 45.5 µs/step
    binary: "388f3d11",
    // ships=5 inFlight=0 p.fired=106 p.hits=159 b.fired=0 b.hits=0 contacts=78 bumps=0 rams=0 crashes=0 crippledCrashes=10 severed=7 culled=0 scrap=207.7t · 41.1 µs/step
    kernels: "fd745ae3",
    // ships=12 inFlight=0 p.fired=96 p.hits=231 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=37.7t · 62.6 µs/step
    asteroidField: "864ce962",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=23 inFlight=3 p.fired=909 p.hits=1788 b.fired=0 b.hits=0 contacts=4699 bumps=9 rams=0 crashes=12 crippledCrashes=10 severed=6 culled=2 scrap=110.2t · 923.0 µs/step
    rivalMines: "5378e85e",
    // ships=22 inFlight=29 p.fired=56 p.hits=43 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.8t · 439.4 µs/step
    swarm: "fac4b19b",
    // ships=22 inFlight=352 p.fired=388 p.hits=116 b.fired=0 b.hits=0 contacts=40 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=1 scrap=5.0t · 533.0 µs/step
    ciwsSwarm: "71ec0046",
    // ships=302 inFlight=254 p.fired=609 p.hits=716 b.fired=0 b.hits=0 contacts=45 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=1 culled=1 scrap=11.4t · 17325.5 µs/step
    superSwarm: "74da4aaa",
    // ships=10 inFlight=0 p.fired=0 p.hits=76 b.fired=5 b.hits=840 contacts=224 bumps=2 rams=2 crashes=3 crippledCrashes=0 severed=3 culled=0 scrap=22.9t · 84.4 µs/step
    torpedoes: "0aeec2b0",
    // ships=9 inFlight=0 p.fired=0 p.hits=421 b.fired=6 b.hits=57 contacts=78 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=38.7t · 110.0 µs/step
    torpedoesWarhead: "665581f7",
    // ships=10 inFlight=0 p.fired=0 p.hits=284 b.fired=11 b.hits=219 contacts=5 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=11.1t · 84.1 µs/step
    torpedoesShaped: "bae5feb2",
    // ships=4 inFlight=0 p.fired=3 p.hits=90 b.fired=0 b.hits=0 contacts=14 bumps=0 rams=4 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=43.3t · 73.7 µs/step
    torpedoesGunPlatform: "e3c090ba",
    // ships=5 inFlight=0 p.fired=2 p.hits=451 b.fired=0 b.hits=0 contacts=10 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=62.5t · 104.1 µs/step
    torpedoesWarheadGunPlatform: "2706b3c4",
    // ships=8 inFlight=0 p.fired=1 p.hits=232 b.fired=0 b.hits=0 contacts=5 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=33.5t · 85.7 µs/step
    torpedoesShapedGunPlatform: "cfe9d23b",
    // ships=12 inFlight=0 p.fired=23 p.hits=633 b.fired=0 b.hits=0 contacts=203 bumps=0 rams=2 crashes=1 crippledCrashes=0 severed=3 culled=0 scrap=77.1t · 255.4 µs/step
    torpedoBoatTorpedoes: "5711b8ce",
    // ships=5 inFlight=12 p.fired=153 p.hits=310 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=37.7t · 80.6 µs/step
    disarm: "6b2f8f48",
    // ships=3 inFlight=0 p.fired=28 p.hits=32 b.fired=53 b.hits=2573 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=34.5t · 75.9 µs/step
    disarmBeams: "73cf3834",
    // ships=3 inFlight=0 p.fired=18 p.hits=38 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=70.1t · 35.6 µs/step
    disarmRails: "251a0f79",
    // ships=2 inFlight=141 p.fired=158 p.hits=40 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 134.8 µs/step
    ordering: "5346735a",
    // ships=10 inFlight=26 p.fired=261 p.hits=545 b.fired=15 b.hits=798 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=121.5t · 196.1 µs/step
    standoff: "68f65d95",
    // ships=21 inFlight=25 p.fired=202 p.hits=375 b.fired=24 b.hits=1955 contacts=961 bumps=9 rams=0 crashes=0 crippledCrashes=17 severed=20 culled=0 scrap=278.5t · 149.6 µs/step
    column: "0b3f36a1",
    // ships=5 inFlight=9 p.fired=18 p.hits=97 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=34.5t · 77.1 µs/step
    split: "a8eb7183",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 146.3 µs/step
    torchRun: "0ac33d4d",
    // ships=4 inFlight=3 p.fired=33 p.hits=233 b.fired=0 b.hits=0 contacts=178 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=19.8t · 109.8 µs/step
    hooked: "f44014bd",
    // ships=2 inFlight=0 p.fired=36 p.hits=163 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=22.0t · 37.3 µs/step
    broadside: "7f3e80fd",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 35.7 µs/step
    salvageRun: "25a2b1fd",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 5.7 µs/step
    mending: "ae2f4204",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 5.9 µs/step
    refitting: "8761e37c",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=144.1t · 34.4 µs/step
    catamaranRefits: "a803ed0c",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=33 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=108.3t · 73.1 µs/step
    scavenge: "21622bb3",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 76.5 µs/step
    padRebuild: "fe61cff2",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.4t · 26.6 µs/step
    factory: "aacb6e3c",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 11.1 µs/step
    shipyard: "ce9b0c62",
    // ships=5 inFlight=2 p.fired=57 p.hits=53 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.3t · 85.2 µs/step
    rearm: "a052532b",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=0 p.fired=92 p.hits=212 b.fired=274 b.hits=7749 contacts=109 bumps=2 rams=0 crashes=2 crippledCrashes=1 severed=2 culled=0 scrap=9.0t · 462.1 µs/step
    beamCarrier: "4e499181",
    // ships=2 inFlight=2 p.fired=71 p.hits=155 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 31.7 µs/step
    passes: "132df4af",
    // ships=2 inFlight=1 p.fired=62 p.hits=95 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 18.2 µs/step
    circling: "6cd0b14c",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 43.7 µs/step
    orbiting: "c47c9245",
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
