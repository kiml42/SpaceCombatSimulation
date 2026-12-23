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
    // ships=3 inFlight=0 p.fired=148 p.hits=269 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=44.5t · 242.3 µs/step
    duel: "d70cf743",
    // ships=4 inFlight=0 p.fired=30 p.hits=64 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=56.7t · 165.1 µs/step
    railDuel: "a9bc2aca",
    // ships=3 inFlight=0 p.fired=21 p.hits=63 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=40.5t · 96.8 µs/step
    armourCorvettes: "8f1209b5",
    // ships=2 inFlight=0 p.fired=12 p.hits=26 b.fired=23 b.hits=1171 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=16.6t · 121.0 µs/step
    armourBeamCorvettes: "29e6da40",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.8 µs/step
    armourRailCorvettes: "8cbacfd7",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=284 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=45.9t · 46.0 µs/step
    armourLanceCorvettes: "3654b348",
    // ships=7 inFlight=9 p.fired=142 p.hits=213 b.fired=2 b.hits=221 contacts=583 bumps=5 rams=0 crashes=0 crippledCrashes=4 severed=8 culled=0 scrap=124.5t · 152.2 µs/step
    lanceDuel: "5c7bd471",
    // ships=6 inFlight=0 p.fired=0 p.hits=9 b.fired=30 b.hits=2562 contacts=76 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=69.4t · 115.1 µs/step
    beamDuel: "b425b127",
    // ships=4 inFlight=34 p.fired=206 p.hits=320 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=76.9t · 258.0 µs/step
    farDuel: "dd99f71e",
    // ships=3 inFlight=24 p.fired=200 p.hits=248 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=38.0t · 155.1 µs/step
    farEvadingDuel: "f9207d1b",
    // ships=2 inFlight=29 p.fired=82 p.hits=116 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=17.3t · 98.0 µs/step
    binary: "d181e48d",
    // ships=7 inFlight=0 p.fired=107 p.hits=208 b.fired=0 b.hits=0 contacts=117 bumps=0 rams=0 crashes=2 crippledCrashes=12 severed=10 culled=0 scrap=256.3t · 167.5 µs/step
    kernels: "3a58e60f",
    // ships=12 inFlight=0 p.fired=175 p.hits=308 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=51.7t · 156.4 µs/step
    asteroidField: "8e0c6df3",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=22 inFlight=20 p.fired=675 p.hits=1432 b.fired=0 b.hits=0 contacts=309 bumps=8 rams=0 crashes=1 crippledCrashes=0 severed=3 culled=3 scrap=-0.1t · 816.2 µs/step
    rivalMines: "67599b67",
    // ships=22 inFlight=59 p.fired=77 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.0t · 651.3 µs/step
    swarm: "763b1ec7",
    // ships=21 inFlight=258 p.fired=298 p.hits=214 b.fired=0 b.hits=0 contacts=140 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=3 scrap=8.8t · 692.4 µs/step
    ciwsSwarm: "bb2c06ed",
    // ships=302 inFlight=172 p.fired=565 p.hits=698 b.fired=0 b.hits=0 contacts=45 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=1 culled=1 scrap=11.2t · 14058.3 µs/step
    superSwarm: "5e666cf8",
    // ships=6 inFlight=0 p.fired=0 p.hits=128 b.fired=5 b.hits=860 contacts=146 bumps=0 rams=2 crashes=3 crippledCrashes=0 severed=1 culled=0 scrap=19.9t · 84.1 µs/step
    torpedoes: "d4dc049c",
    // ships=9 inFlight=0 p.fired=0 p.hits=421 b.fired=6 b.hits=59 contacts=78 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=38.7t · 155.9 µs/step
    torpedoesWarhead: "964f07d7",
    // ships=10 inFlight=0 p.fired=0 p.hits=274 b.fired=8 b.hits=204 contacts=5 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=11.5t · 105.3 µs/step
    torpedoesShaped: "337d56ee",
    // ships=3 inFlight=0 p.fired=2 p.hits=93 b.fired=0 b.hits=0 contacts=10 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=51.7t · 138.1 µs/step
    torpedoesGunPlatform: "8528590e",
    // ships=4 inFlight=0 p.fired=2 p.hits=448 b.fired=0 b.hits=0 contacts=7 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=68.2t · 190.8 µs/step
    torpedoesWarheadGunPlatform: "be037424",
    // ships=9 inFlight=0 p.fired=2 p.hits=226 b.fired=0 b.hits=0 contacts=4 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=23.7t · 187.8 µs/step
    torpedoesShapedGunPlatform: "80a9cddd",
    // ships=12 inFlight=0 p.fired=47 p.hits=727 b.fired=0 b.hits=0 contacts=365 bumps=1 rams=0 crashes=1 crippledCrashes=5 severed=2 culled=0 scrap=87.6t · 534.0 µs/step
    torpedoBoatTorpedoes: "38939e70",
    // ships=4 inFlight=22 p.fired=103 p.hits=186 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=32.8t · 66.3 µs/step
    disarm: "d383d6ea",
    // ships=3 inFlight=0 p.fired=28 p.hits=38 b.fired=48 b.hits=2178 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=40.1t · 71.0 µs/step
    disarmBeams: "1938c10d",
    // ships=3 inFlight=0 p.fired=18 p.hits=34 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=48.9t · 32.5 µs/step
    disarmRails: "b25cf5aa",
    // ships=5 inFlight=18 p.fired=36 p.hits=19 b.fired=0 b.hits=0 contacts=656 bumps=3 rams=0 crashes=1 crippledCrashes=0 severed=4 culled=0 scrap=25.4t · 60.5 µs/step
    ordering: "33eb8722",
    // ships=14 inFlight=28 p.fired=268 p.hits=515 b.fired=14 b.hits=880 contacts=1 bumps=0 rams=1 crashes=0 crippledCrashes=0 severed=4 culled=0 scrap=134.3t · 234.5 µs/step
    standoff: "62f08357",
    // ships=24 inFlight=21 p.fired=213 p.hits=390 b.fired=28 b.hits=2432 contacts=802 bumps=7 rams=0 crashes=0 crippledCrashes=10 severed=20 culled=0 scrap=204.2t · 161.1 µs/step
    column: "9545b08d",
    // ships=4 inFlight=8 p.fired=16 p.hits=100 b.fired=0 b.hits=0 contacts=9 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=1 scrap=42.5t · 65.2 µs/step
    split: "4866de0a",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 195.6 µs/step
    torchRun: "fb1e784c",
    // ships=5 inFlight=32 p.fired=77 p.hits=558 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=14.7t · 88.9 µs/step
    hooked: "d5b6ab67",
    // ships=2 inFlight=0 p.fired=37 p.hits=209 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=19.0t · 32.5 µs/step
    broadside: "711c5f0d",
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
    // ships=5 inFlight=5 p.fired=42 p.hits=36 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.3t · 78.4 µs/step
    rearm: "2c670e40",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=0 p.fired=65 p.hits=136 b.fired=299 b.hits=7834 contacts=167 bumps=2 rams=0 crashes=2 crippledCrashes=0 severed=2 culled=0 scrap=9.6t · 464.1 µs/step
    beamCarrier: "7d1e556c",
    // ships=2 inFlight=2 p.fired=71 p.hits=155 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 17.9 µs/step
    passes: "01e9703d",
    // ships=2 inFlight=1 p.fired=62 p.hits=95 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 17.3 µs/step
    circling: "1b44c7b5",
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
