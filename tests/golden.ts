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
    // ships=4 inFlight=26 p.fired=123 p.hits=226 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=92.8t · 575.1 µs/step
    duel: "a3c0b039",
    // ships=4 inFlight=2 p.fired=66 p.hits=131 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=155.8t · 152.9 µs/step
    railDuel: "1aab9649",
    // ships=2 inFlight=1 p.fired=21 p.hits=60 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.7t · 79.0 µs/step
    armourCorvettes: "dd2f1775",
    // ships=2 inFlight=0 p.fired=12 p.hits=17 b.fired=25 b.hits=1163 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=15.1t · 82.8 µs/step
    armourBeamCorvettes: "0eb47d5d",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 12.6 µs/step
    armourRailCorvettes: "bbcad816",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=285 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=46.7t · 37.3 µs/step
    armourLanceCorvettes: "2938ba39",
    // ships=9 inFlight=9 p.fired=126 p.hits=205 b.fired=1 b.hits=199 contacts=564 bumps=3 rams=0 crashes=2 crippledCrashes=2 severed=8 culled=0 scrap=101.2t · 164.0 µs/step
    lanceDuel: "dfbb98d9",
    // ships=6 inFlight=0 p.fired=0 p.hits=9 b.fired=30 b.hits=2562 contacts=76 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=69.4t · 115.1 µs/step
    beamDuel: "b425b127",
    // ships=5 inFlight=0 p.fired=85 p.hits=127 b.fired=0 b.hits=0 contacts=343 bumps=5 rams=0 crashes=0 crippledCrashes=0 severed=4 culled=0 scrap=88.2t · 178.0 µs/step
    farDuel: "0203b0ce",
    // ships=3 inFlight=0 p.fired=106 p.hits=121 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=70.8t · 136.2 µs/step
    farEvadingDuel: "99fc7f33",
    // ships=2 inFlight=37 p.fired=88 p.hits=129 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=21.7t · 169.6 µs/step
    binary: "03684b4d",
    // ships=4 inFlight=11 p.fired=144 p.hits=251 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 230.6 µs/step
    kernels: "8f9e297a",
    // ships=13 inFlight=0 p.fired=103 p.hits=154 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=48.9t · 166.6 µs/step
    asteroidField: "b326e070",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=24 inFlight=0 p.fired=1420 p.hits=2947 b.fired=0 b.hits=0 contacts=5113 bumps=2 rams=0 crashes=4 crippledCrashes=5 severed=4 culled=2 scrap=-31.4t · 830.2 µs/step
    rivalMines: "525cda76",
    // ships=23 inFlight=19 p.fired=79 p.hits=142 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=0.6t · 920.4 µs/step
    swarm: "2b9e5eac",
    // ships=23 inFlight=380 p.fired=438 p.hits=359 b.fired=0 b.hits=0 contacts=8 bumps=0 rams=0 crashes=0 crippledCrashes=1 severed=2 culled=1 scrap=6.1t · 561.7 µs/step
    ciwsSwarm: "f8b85170",
    // ships=302 inFlight=208 p.fired=653 p.hits=839 b.fired=0 b.hits=0 contacts=45 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=1 culled=1 scrap=11.8t · 29882.9 µs/step
    superSwarm: "dd5b079b",
    // ships=6 inFlight=0 p.fired=0 p.hits=128 b.fired=5 b.hits=860 contacts=146 bumps=0 rams=2 crashes=3 crippledCrashes=0 severed=1 culled=0 scrap=19.9t · 84.1 µs/step
    torpedoes: "d4dc049c",
    // ships=9 inFlight=0 p.fired=0 p.hits=421 b.fired=6 b.hits=59 contacts=78 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=38.7t · 155.9 µs/step
    torpedoesWarhead: "964f07d7",
    // ships=10 inFlight=0 p.fired=0 p.hits=274 b.fired=8 b.hits=204 contacts=5 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=11.5t · 105.3 µs/step
    torpedoesShaped: "337d56ee",
    // ships=5 inFlight=0 p.fired=3 p.hits=124 b.fired=0 b.hits=0 contacts=21 bumps=0 rams=2 crashes=2 crippledCrashes=0 severed=1 culled=0 scrap=56.2t · 91.3 µs/step
    torpedoesGunPlatform: "cbccb452",
    // ships=5 inFlight=0 p.fired=2 p.hits=372 b.fired=0 b.hits=0 contacts=10 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=62.8t · 108.8 µs/step
    torpedoesWarheadGunPlatform: "88dc5e0e",
    // ships=8 inFlight=0 p.fired=2 p.hits=277 b.fired=0 b.hits=0 contacts=230 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=37.7t · 100.9 µs/step
    torpedoesShapedGunPlatform: "84c8ad90",
    // ships=10 inFlight=0 p.fired=38 p.hits=671 b.fired=0 b.hits=0 contacts=113 bumps=0 rams=1 crashes=0 crippledCrashes=2 severed=2 culled=0 scrap=94.7t · 315.0 µs/step
    torpedoBoatTorpedoes: "87725349",
    // ships=4 inFlight=16 p.fired=140 p.hits=284 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=38.2t · 254.8 µs/step
    disarm: "d3bf5457",
    // ships=3 inFlight=0 p.fired=28 p.hits=36 b.fired=46 b.hits=2078 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=35.8t · 229.9 µs/step
    disarmBeams: "7d61e53f",
    // ships=3 inFlight=3 p.fired=43 p.hits=108 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=8.0t · 68.2 µs/step
    disarmRails: "36a1393d",
    // ships=7 inFlight=87 p.fired=106 p.hits=37 b.fired=0 b.hits=0 contacts=273 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=7 culled=0 scrap=40.3t · 147.2 µs/step
    ordering: "5c1dd7ce",
    // ships=10 inFlight=2 p.fired=79 p.hits=183 b.fired=12 b.hits=650 contacts=85 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=1 scrap=89.2t · 374.8 µs/step
    standoff: "e9f749aa",
    // ships=10 inFlight=0 p.fired=222 p.hits=538 b.fired=23 b.hits=1845 contacts=569 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=10 culled=0 scrap=219.2t · 451.6 µs/step
    column: "670632c1",
    // ships=4 inFlight=1 p.fired=16 p.hits=113 b.fired=0 b.hits=0 contacts=47 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=5 culled=2 scrap=42.2t · 91.5 µs/step
    split: "525b0fa9",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 195.6 µs/step
    torchRun: "fb1e784c",
    // ships=5 inFlight=57 p.fired=200 p.hits=662 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=31.5t · 116.0 µs/step
    hooked: "f7998df5",
    // ships=3 inFlight=0 p.fired=34 p.hits=189 b.fired=0 b.hits=0 contacts=47 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=18.5t · 74.4 µs/step
    broadside: "7b624c0f",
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
    // ships=5 inFlight=4 p.fired=28 p.hits=32 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.2t · 103.8 µs/step
    rearm: "24d88b2d",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=0 p.fired=89 p.hits=236 b.fired=277 b.hits=7958 contacts=109 bumps=2 rams=0 crashes=3 crippledCrashes=0 severed=2 culled=0 scrap=9.8t · 387.8 µs/step
    beamCarrier: "deec3a3e",
    // ships=2 inFlight=1 p.fired=72 p.hits=171 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 25.3 µs/step
    passes: "820ae39f",
    // ships=2 inFlight=1 p.fired=62 p.hits=91 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 28.6 µs/step
    circling: "2c6bde78",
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
