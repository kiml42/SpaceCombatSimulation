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
    // ships=3 inFlight=20 p.fired=146 p.hits=297 b.fired=0 b.hits=0 contacts=733 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=56.3t · 248.2 µs/step
    duel: "6cdbb703",
    // ships=5 inFlight=5 p.fired=51 p.hits=97 b.fired=0 b.hits=0 contacts=9 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=219.1t · 154.4 µs/step
    railDuel: "51d088e8",
    // ships=2 inFlight=0 p.fired=21 p.hits=68 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=40.3t · 61.0 µs/step
    armourCorvettes: "d1c0c552",
    // ships=2 inFlight=0 p.fired=12 p.hits=15 b.fired=25 b.hits=1125 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.0t · 67.4 µs/step
    armourBeamCorvettes: "83abbb9e",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.8 µs/step
    armourRailCorvettes: "8cbacfd7",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=287 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=48.3t · 48.4 µs/step
    armourLanceCorvettes: "4beea37a",
    // ships=3 inFlight=8 p.fired=165 p.hits=291 b.fired=3 b.hits=278 contacts=256 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=184.0t · 118.4 µs/step
    lanceDuel: "2463abe5",
    // ships=6 inFlight=0 p.fired=0 p.hits=9 b.fired=30 b.hits=2562 contacts=76 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=69.4t · 115.1 µs/step
    beamDuel: "b425b127",
    // ships=3 inFlight=0 p.fired=110 p.hits=196 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=75.1t · 39.2 µs/step
    farDuel: "8b33a5b1",
    // ships=3 inFlight=0 p.fired=159 p.hits=223 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=54.7t · 46.6 µs/step
    farEvadingDuel: "71e11b87",
    // ships=2 inFlight=32 p.fired=85 p.hits=126 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.1t · 53.7 µs/step
    binary: "7fac4547",
    // ships=4 inFlight=0 p.fired=59 p.hits=104 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=32.6t · 57.5 µs/step
    kernels: "c4971af4",
    // ships=12 inFlight=0 p.fired=98 p.hits=169 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=31.1t · 58.8 µs/step
    asteroidField: "833d1086",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=18 inFlight=0 p.fired=520 p.hits=1204 b.fired=0 b.hits=0 contacts=1039 bumps=4 rams=0 crashes=11 crippledCrashes=7 severed=3 culled=2 scrap=27.0t · 743.6 µs/step
    rivalMines: "7b6d964b",
    // ships=22 inFlight=12 p.fired=56 p.hits=34 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.6t · 451.8 µs/step
    swarm: "6441a91e",
    // ships=23 inFlight=260 p.fired=295 p.hits=910 b.fired=0 b.hits=0 contacts=117 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=1 scrap=5.3t · 450.3 µs/step
    ciwsSwarm: "a362aaf7",
    // ships=302 inFlight=186 p.fired=559 p.hits=863 b.fired=0 b.hits=0 contacts=45 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=1 culled=1 scrap=11.4t · 17385.7 µs/step
    superSwarm: "d343935b",
    // ships=6 inFlight=0 p.fired=0 p.hits=128 b.fired=5 b.hits=860 contacts=146 bumps=0 rams=2 crashes=3 crippledCrashes=0 severed=1 culled=0 scrap=19.9t · 84.1 µs/step
    torpedoes: "d4dc049c",
    // ships=9 inFlight=0 p.fired=0 p.hits=421 b.fired=6 b.hits=59 contacts=78 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=38.7t · 155.9 µs/step
    torpedoesWarhead: "964f07d7",
    // ships=10 inFlight=0 p.fired=0 p.hits=274 b.fired=8 b.hits=204 contacts=5 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=11.5t · 105.3 µs/step
    torpedoesShaped: "337d56ee",
    // ships=2 inFlight=0 p.fired=2 p.hits=100 b.fired=0 b.hits=0 contacts=11 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=64.0t · 76.7 µs/step
    torpedoesGunPlatform: "380cbb12",
    // ships=3 inFlight=0 p.fired=2 p.hits=449 b.fired=0 b.hits=0 contacts=9 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=72.7t · 99.8 µs/step
    torpedoesWarheadGunPlatform: "d8f718ef",
    // ships=6 inFlight=0 p.fired=2 p.hits=560 b.fired=0 b.hits=0 contacts=10 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=66.4t · 78.1 µs/step
    torpedoesShapedGunPlatform: "87384844",
    // ships=11 inFlight=0 p.fired=34 p.hits=704 b.fired=0 b.hits=0 contacts=853 bumps=5 rams=0 crashes=0 crippledCrashes=2 severed=3 culled=0 scrap=93.5t · 283.2 µs/step
    torpedoBoatTorpedoes: "6786a507",
    // ships=4 inFlight=18 p.fired=137 p.hits=272 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=36.2t · 81.0 µs/step
    disarm: "82925989",
    // ships=3 inFlight=0 p.fired=28 p.hits=32 b.fired=50 b.hits=2234 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=36.9t · 78.7 µs/step
    disarmBeams: "9cb99cee",
    // ships=3 inFlight=0 p.fired=18 p.hits=34 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=47.3t · 35.3 µs/step
    disarmRails: "084e9244",
    // ships=2 inFlight=140 p.fired=158 p.hits=42 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 58.8 µs/step
    ordering: "80fba9d8",
    // ships=10 inFlight=1 p.fired=102 p.hits=233 b.fired=14 b.hits=688 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=90.1t · 193.3 µs/step
    standoff: "2ae30132",
    // ships=23 inFlight=0 p.fired=211 p.hits=463 b.fired=25 b.hits=1682 contacts=1200 bumps=16 rams=0 crashes=1 crippledCrashes=11 severed=20 culled=0 scrap=311.5t · 153.1 µs/step
    column: "fdf42d46",
    // ships=3 inFlight=2 p.fired=18 p.hits=88 b.fired=0 b.hits=0 contacts=121 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=39.5t · 77.4 µs/step
    split: "d6808f99",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 195.6 µs/step
    torchRun: "fb1e784c",
    // ships=5 inFlight=34 p.fired=83 p.hits=558 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=14.6t · 121.0 µs/step
    hooked: "1151b4b5",
    // ships=2 inFlight=0 p.fired=46 p.hits=233 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=17.9t · 41.4 µs/step
    broadside: "2616f2b2",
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
    // ships=5 inFlight=5 p.fired=42 p.hits=37 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.3t · 75.0 µs/step
    rearm: "390b7bd6",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=0 p.fired=51 p.hits=135 b.fired=275 b.hits=8076 contacts=116 bumps=2 rams=0 crashes=5 crippledCrashes=0 severed=2 culled=0 scrap=10.2t · 449.7 µs/step
    beamCarrier: "6e21f6c1",
    // ships=2 inFlight=1 p.fired=71 p.hits=162 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 18.9 µs/step
    passes: "2cc6e676",
    // ships=2 inFlight=1 p.fired=62 p.hits=95 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 18.5 µs/step
    circling: "2561128a",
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
