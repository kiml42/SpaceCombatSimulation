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
    // ships=3 inFlight=26 p.fired=110 p.hits=206 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=43.6t · 225.8 µs/step
    duel: "224337fd",
    // ships=4 inFlight=2 p.fired=66 p.hits=131 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=155.8t · 152.9 µs/step
    railDuel: "1aab9649",
    // ships=2 inFlight=8 p.fired=21 p.hits=56 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.5t · 122.3 µs/step
    armourCorvettes: "617b06b7",
    // ships=2 inFlight=0 p.fired=12 p.hits=14 b.fired=25 b.hits=1402 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.7t · 113.3 µs/step
    armourBeamCorvettes: "67014a44",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 12.6 µs/step
    armourRailCorvettes: "bbcad816",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=285 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=46.7t · 37.3 µs/step
    armourLanceCorvettes: "2938ba39",
    // ships=9 inFlight=9 p.fired=126 p.hits=205 b.fired=1 b.hits=199 contacts=564 bumps=3 rams=0 crashes=2 crippledCrashes=2 severed=8 culled=0 scrap=101.2t · 164.0 µs/step
    lanceDuel: "dfbb98d9",
    // ships=6 inFlight=0 p.fired=0 p.hits=5 b.fired=30 b.hits=2663 contacts=70 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=68.3t · 111.4 µs/step
    beamDuel: "ef7b1f0b",
    // ships=2 inFlight=34 p.fired=83 p.hits=126 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=22.6t · 71.5 µs/step
    binary: "765e431a",
    // ships=4 inFlight=0 p.fired=110 p.hits=191 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=31.5t · 57.8 µs/step
    kernels: "62d95cab",
    // ships=12 inFlight=0 p.fired=96 p.hits=137 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=31.3t · 69.7 µs/step
    asteroidField: "ceb7baca",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=16 inFlight=3 p.fired=812 p.hits=1644 b.fired=0 b.hits=0 contacts=98 bumps=3 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=1 scrap=-69.0t · 769.9 µs/step
    rivalMines: "502fd44a",
    // ships=22 inFlight=75 p.fired=114 p.hits=94 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.1t · 548.8 µs/step
    swarm: "89bce642",
    // ships=305 inFlight=280 p.fired=865 p.hits=1185 b.fired=0 b.hits=0 contacts=515 bumps=3 rams=0 crashes=5 crippledCrashes=0 severed=4 culled=1 scrap=15.4t · 19310.7 µs/step
    superSwarm: "f3bb371e",
    // ships=7 inFlight=0 p.fired=0 p.hits=688 b.fired=6 b.hits=853 contacts=26 bumps=1 rams=2 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=22.5t · 100.3 µs/step
    torpedoes: "9c430d42",
    // ships=8 inFlight=0 p.fired=0 p.hits=403 b.fired=5 b.hits=90 contacts=144 bumps=0 rams=2 crashes=4 crippledCrashes=0 severed=2 culled=0 scrap=41.4t · 169.6 µs/step
    torpedoesWarhead: "f7e6421f",
    // ships=10 inFlight=0 p.fired=0 p.hits=315 b.fired=6 b.hits=147 contacts=3 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=15.3t · 121.8 µs/step
    torpedoesShaped: "bdbff510",
    // ships=5 inFlight=0 p.fired=3 p.hits=124 b.fired=0 b.hits=0 contacts=21 bumps=0 rams=2 crashes=2 crippledCrashes=0 severed=1 culled=0 scrap=56.2t · 91.3 µs/step
    torpedoesGunPlatform: "cbccb452",
    // ships=5 inFlight=0 p.fired=2 p.hits=372 b.fired=0 b.hits=0 contacts=10 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=62.8t · 108.8 µs/step
    torpedoesWarheadGunPlatform: "88dc5e0e",
    // ships=8 inFlight=0 p.fired=2 p.hits=277 b.fired=0 b.hits=0 contacts=230 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=37.7t · 100.9 µs/step
    torpedoesShapedGunPlatform: "84c8ad90",
    // ships=7 inFlight=0 p.fired=21 p.hits=202 b.fired=0 b.hits=0 contacts=104 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=23.5t · 236.0 µs/step
    torpedoBoatTorpedoes: "73ec82f9",
    // ships=4 inFlight=15 p.fired=122 p.hits=218 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=25.2t · 112.3 µs/step
    disarm: "5ff75685",
    // ships=3 inFlight=0 p.fired=32 p.hits=44 b.fired=41 b.hits=2268 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=46.1t · 107.4 µs/step
    disarmBeams: "442510c2",
    // ships=3 inFlight=3 p.fired=43 p.hits=111 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=11.6t · 73.0 µs/step
    disarmRails: "4aa4c0d3",
    // ships=3 inFlight=2 p.fired=22 p.hits=2 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=68.1t · 58.8 µs/step
    ordering: "d087def5",
    // ships=12 inFlight=0 p.fired=83 p.hits=220 b.fired=10 b.hits=525 contacts=252 bumps=2 rams=1 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=91.0t · 239.5 µs/step
    standoff: "94059c41",
    // ships=10 inFlight=20 p.fired=213 p.hits=581 b.fired=24 b.hits=1645 contacts=404 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=10 culled=0 scrap=283.8t · 300.0 µs/step
    column: "11868bb7",
    // ships=3 inFlight=8 p.fired=15 p.hits=52 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=31.6t · 89.4 µs/step
    split: "9a039db9",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74709.4t · 2306.0 µs/step
    crash: "0ce090df",
    // ships=8 inFlight=0 p.fired=0 p.hits=1 b.fired=6 b.hits=1146 contacts=251 bumps=2 rams=0 crashes=2 crippledCrashes=0 severed=5 culled=0 scrap=44.8t · 215.6 µs/step
    torchRun: "27525bd1",
    // ships=4 inFlight=50 p.fired=196 p.hits=651 b.fired=0 b.hits=0 contacts=35 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=28.9t · 144.4 µs/step
    hooked: "1a23c338",
    // ships=2 inFlight=5 p.fired=31 p.hits=145 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=13.3t · 60.1 µs/step
    broadside: "725c70ea",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 28.1 µs/step
    salvageRun: "5c19454e",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 5.7 µs/step
    mending: "ae2f4204",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 5.9 µs/step
    refitting: "8761e37c",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=144.1t · 34.4 µs/step
    catamaranRefits: "a803ed0c",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=39 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=107.9t · 45.8 µs/step
    scavenge: "da3587a2",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 39.9 µs/step
    padRebuild: "f70df477",
    // ships=5 inFlight=0 p.fired=65 p.hits=54 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.7t · 74.3 µs/step
    factory: "2f3fde68",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 11.1 µs/step
    shipyard: "ce9b0c62",
    // ships=5 inFlight=4 p.fired=59 p.hits=61 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.4t · 90.7 µs/step
    rearm: "0794a7f2",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=0 p.fired=42 p.hits=97 b.fired=289 b.hits=7619 contacts=116 bumps=1 rams=1 crashes=4 crippledCrashes=0 severed=2 culled=0 scrap=9.7t · 579.4 µs/step
    beamCarrier: "b2ad626f",
    // ships=2 inFlight=3 p.fired=75 p.hits=165 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.0t · 27.1 µs/step
    passes: "11c43ce0",
    // ships=2 inFlight=1 p.fired=63 p.hits=104 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.0t · 24.9 µs/step
    circling: "3c53ebc6",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 45.7 µs/step
    orbiting: "6a6efcc0",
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
