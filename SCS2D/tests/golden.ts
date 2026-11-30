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
    // ships=3 inFlight=5 p.fired=129 p.hits=221 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=55.0t · 135.4 µs/step
    duel: "b5dd849e",
    // ships=3 inFlight=2 p.fired=51 p.hits=101 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=21.8t · 70.4 µs/step
    railDuel: "653fdcc6",
    // ships=2 inFlight=0 p.fired=22 p.hits=64 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=42.3t · 65.4 µs/step
    armourCorvettes: "a85bc9e8",
    // ships=2 inFlight=0 p.fired=12 p.hits=17 b.fired=24 b.hits=1165 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=15.7t · 62.1 µs/step
    armourBeamCorvettes: "2c438789",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=39.9t · 15.4 µs/step
    armourRailCorvettes: "67edea38",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=284 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=45.6t · 39.3 µs/step
    armourLanceCorvettes: "49d3e244",
    // ships=5 inFlight=25 p.fired=159 p.hits=288 b.fired=1 b.hits=164 contacts=41 bumps=0 crashes=0 severed=2 culled=0 scrap=113.5t · 176.1 µs/step
    lanceDuel: "383f2a51",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=43 b.hits=3725 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=34.7t · 150.5 µs/step
    beamDuel: "a6c54581",
    // ships=2 inFlight=13 p.fired=66 p.hits=91 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=4.9t · 56.4 µs/step
    binary: "d8e0a348",
    // ships=5 inFlight=0 p.fired=50 p.hits=104 b.fired=0 b.hits=0 contacts=250 bumps=0 crashes=11 severed=5 culled=0 scrap=125.7t · 69.2 µs/step
    kernels: "dcd95b88",
    // ships=12 inFlight=0 p.fired=105 p.hits=179 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=28.1t · 71.0 µs/step
    asteroidField: "c44cdfd6",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 crashes=0 severed=0 culled=0 scrap=-25.2t · 34.5 µs/step
    mining: "4d523235",
    // ships=14 inFlight=0 p.fired=589 p.hits=1285 b.fired=0 b.hits=0 contacts=4923 bumps=4 crashes=9 severed=3 culled=1 scrap=141.8t · 702.0 µs/step
    rivalMines: "9121fd06",
    // ships=22 inFlight=30 p.fired=128 p.hits=70 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=1.2t · 450.8 µs/step
    swarm: "dd3c35bc",
    // ships=302 inFlight=145 p.fired=721 p.hits=1024 b.fired=0 b.hits=0 contacts=90 bumps=3 crashes=6 severed=5 culled=5 scrap=26.9t · 18401.9 µs/step
    superSwarm: "de1668a3",
    // ships=8 inFlight=0 p.fired=0 p.hits=71 b.fired=6 b.hits=943 contacts=134 bumps=1 crashes=6 severed=2 culled=0 scrap=24.8t · 113.1 µs/step
    torpedoes: "f710d794",
    // ships=11 inFlight=0 p.fired=0 p.hits=252 b.fired=6 b.hits=73 contacts=6 bumps=0 crashes=3 severed=1 culled=0 scrap=18.3t · 154.1 µs/step
    torpedoesWarhead: "8cb4ea86",
    // ships=11 inFlight=0 p.fired=0 p.hits=650 b.fired=6 b.hits=160 contacts=14 bumps=0 crashes=1 severed=1 culled=0 scrap=15.4t · 130.0 µs/step
    torpedoesShaped: "13dea3e7",
    // ships=2 inFlight=0 p.fired=3 p.hits=90 b.fired=0 b.hits=0 contacts=11 bumps=0 crashes=1 severed=0 culled=0 scrap=67.7t · 90.0 µs/step
    torpedoesGunPlatform: "c4360658",
    // ships=8 inFlight=0 p.fired=2 p.hits=382 b.fired=0 b.hits=0 contacts=6 bumps=0 crashes=0 severed=1 culled=0 scrap=49.8t · 120.8 µs/step
    torpedoesWarheadGunPlatform: "85005162",
    // ships=7 inFlight=0 p.fired=2 p.hits=156 b.fired=0 b.hits=0 contacts=6 bumps=0 crashes=0 severed=0 culled=0 scrap=41.8t · 112.5 µs/step
    torpedoesShapedGunPlatform: "c4216836",
    // ships=6 inFlight=0 p.fired=19 p.hits=176 b.fired=0 b.hits=0 contacts=2 bumps=0 crashes=0 severed=0 culled=0 scrap=20.9t · 171.8 µs/step
    torpedoBoatTorpedoes: "8ba7809b",
    // ships=5 inFlight=20 p.fired=95 p.hits=152 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=1 culled=0 scrap=25.1t · 80.4 µs/step
    disarm: "8081ba4c",
    // ships=3 inFlight=0 p.fired=38 p.hits=43 b.fired=40 b.hits=2211 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=58.9t · 74.0 µs/step
    disarmBeams: "c6a6c221",
    // ships=3 inFlight=0 p.fired=51 p.hits=88 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=11.3t · 63.4 µs/step
    disarmRails: "21c9afb9",
    // ships=2 inFlight=0 p.fired=150 p.hits=346 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=17.4t · 102.5 µs/step
    ordering: "1de31bcf",
    // ships=10 inFlight=0 p.fired=78 p.hits=146 b.fired=12 b.hits=577 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=78.7t · 239.4 µs/step
    standoff: "1f4227c9",
    // ships=17 inFlight=35 p.fired=251 p.hits=420 b.fired=27 b.hits=2237 contacts=564 bumps=6 crashes=1 severed=19 culled=0 scrap=294.6t · 197.3 µs/step
    column: "1daabf77",
    // ships=4 inFlight=0 p.fired=15 p.hits=74 b.fired=0 b.hits=0 contacts=13 bumps=0 crashes=0 severed=2 culled=0 scrap=40.9t · 77.6 µs/step
    split: "081d3c1f",
    // ships=20 inFlight=2 p.fired=0 p.hits=10 b.fired=0 b.hits=0 contacts=25 bumps=0 crashes=3 severed=0 culled=0 scrap=74345.9t · 2049.1 µs/step
    crash: "63f34837",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=10 b.hits=1350 contacts=244 bumps=2 crashes=5 severed=6 culled=0 scrap=34.4t · 160.6 µs/step
    torchRun: "3d3d8b08",
    // ships=4 inFlight=56 p.fired=159 p.hits=574 b.fired=0 b.hits=0 contacts=21 bumps=2 crashes=0 severed=1 culled=0 scrap=43.7t · 111.6 µs/step
    hooked: "ea3eeed9",
    // ships=2 inFlight=0 p.fired=14 p.hits=74 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=23.4t · 36.1 µs/step
    broadside: "baab0195",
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
    // ships=5 inFlight=0 p.fired=66 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=1.7t · 63.2 µs/step
    factory: "7b6e55bd",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=1 culled=0 scrap=33.5t · 12.8 µs/step
    shipyard: "b5d153a6",
    // ships=5 inFlight=4 p.fired=39 p.hits=35 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=0.2t · 89.6 µs/step
    rearm: "676779b7",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=9 bumps=2 crashes=0 severed=2 culled=0 scrap=0.3t · 47.2 µs/step
    tanker: "258c3353",
    // ships=20 inFlight=0 p.fired=27 p.hits=54 b.fired=297 b.hits=8808 contacts=122 bumps=2 crashes=3 severed=1 culled=0 scrap=9.7t · 474.0 µs/step
    beamCarrier: "c56be596",
    // ships=2 inFlight=0 p.fired=75 p.hits=182 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=14.3t · 20.5 µs/step
    passes: "bc9d6628",
    // ships=2 inFlight=0 p.fired=61 p.hits=116 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=14.3t · 24.1 µs/step
    circling: "bb7366dc",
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
