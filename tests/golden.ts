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
    // ships=7 inFlight=1 p.fired=125 p.hits=299 b.fired=0 b.hits=0 contacts=155 bumps=1 rams=1 crashes=1 crippledCrashes=3 severed=5 culled=0 scrap=55.5t · 207.7 µs/step
    duel: "33551a66",
    // ships=5 inFlight=19 p.fired=75 p.hits=138 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=142.5t · 100.1 µs/step
    railDuel: "83ae837c",
    // ships=2 inFlight=0 p.fired=20 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=42.4t · 58.2 µs/step
    armourCorvettes: "51ce9ab5",
    // ships=2 inFlight=0 p.fired=12 p.hits=15 b.fired=25 b.hits=1233 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=17.6t · 66.4 µs/step
    armourBeamCorvettes: "24d895b6",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.8 µs/step
    armourRailCorvettes: "8cbacfd7",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=288 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=48.4t · 42.2 µs/step
    armourLanceCorvettes: "5c095ba2",
    // ships=3 inFlight=9 p.fired=172 p.hits=335 b.fired=2 b.hits=67 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=48.8t · 134.2 µs/step
    lanceDuel: "00610165",
    // ships=6 inFlight=0 p.fired=0 p.hits=5 b.fired=30 b.hits=2609 contacts=122 bumps=1 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=68.1t · 65.2 µs/step
    beamDuel: "21163f48",
    // ships=6 inFlight=24 p.fired=192 p.hits=313 b.fired=0 b.hits=0 contacts=348 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=125.6t · 63.3 µs/step
    farDuel: "e0154226",
    // ships=5 inFlight=0 p.fired=115 p.hits=221 b.fired=0 b.hits=0 contacts=66 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=47.8t · 53.8 µs/step
    farEvadingDuel: "f64f5ea3",
    // ships=2 inFlight=27 p.fired=144 p.hits=223 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=13.8t · 50.2 µs/step
    binary: "0555687e",
    // ships=4 inFlight=0 p.fired=180 p.hits=306 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=31.1t · 60.3 µs/step
    kernels: "58859fbd",
    // ships=12 inFlight=0 p.fired=250 p.hits=388 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=40.5t · 52.8 µs/step
    asteroidField: "654032f9",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=105 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.1t · 48.0 µs/step
    mining: "c1d22a0d",
    // ships=23 inFlight=17 p.fired=5153 p.hits=16719 b.fired=0 b.hits=0 contacts=9613 bumps=8 rams=0 crashes=9 crippledCrashes=22 severed=10 culled=2 scrap=330.1t · 743.3 µs/step
    rivalMines: "dd7fff70",
    // ships=22 inFlight=43 p.fired=167 p.hits=98 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 362.0 µs/step
    swarm: "81096288",
    // ships=23 inFlight=379 p.fired=550 p.hits=183 b.fired=0 b.hits=0 contacts=80 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=6.9t · 621.7 µs/step
    ciwsSwarm: "828de43b",
    // ships=302 inFlight=185 p.fired=1067 p.hits=1254 b.fired=0 b.hits=0 contacts=45 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=1 culled=1 scrap=26.1t · 16156.0 µs/step
    superSwarm: "9c53617b",
    // ships=9 inFlight=0 p.fired=0 p.hits=61 b.fired=5 b.hits=911 contacts=89 bumps=2 rams=3 crashes=1 crippledCrashes=1 severed=3 culled=0 scrap=26.6t · 130.5 µs/step
    torpedoes: "6303eaec",
    // ships=9 inFlight=0 p.fired=0 p.hits=491 b.fired=4 b.hits=93 contacts=569 bumps=1 rams=0 crashes=3 crippledCrashes=1 severed=3 culled=0 scrap=42.5t · 118.4 µs/step
    torpedoesWarhead: "d05f69a0",
    // ships=11 inFlight=0 p.fired=0 p.hits=351 b.fired=7 b.hits=136 contacts=7 bumps=0 rams=0 crashes=3 crippledCrashes=0 severed=0 culled=0 scrap=17.0t · 123.7 µs/step
    torpedoesShaped: "d9d403d0",
    // ships=3 inFlight=0 p.fired=3 p.hits=91 b.fired=0 b.hits=0 contacts=13 bumps=0 rams=3 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=51.2t · 78.4 µs/step
    torpedoesGunPlatform: "1f9ac753",
    // ships=4 inFlight=0 p.fired=2 p.hits=425 b.fired=0 b.hits=0 contacts=20 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=67.5t · 94.7 µs/step
    torpedoesWarheadGunPlatform: "aa83feb1",
    // ships=8 inFlight=0 p.fired=2 p.hits=188 b.fired=0 b.hits=0 contacts=8 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=31.9t · 89.7 µs/step
    torpedoesShapedGunPlatform: "542d9bec",
    // ships=12 inFlight=0 p.fired=172 p.hits=683 b.fired=0 b.hits=0 contacts=8 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=58.6t · 390.8 µs/step
    torpedoBoatTorpedoes: "8a260107",
    // ships=17 inFlight=51 p.fired=627 p.hits=129 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=4.5t · 199.9 µs/step
    torpedoBoatCiws: "540e1812",
    // ships=14 inFlight=10 p.fired=489 p.hits=294 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=1 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=43.4t · 216.2 µs/step
    torpedoBoatTorpedoesCiws: "8d79c9ba",
    // ships=13 inFlight=0 p.fired=0 p.hits=50 b.fired=10 b.hits=629 contacts=19 bumps=0 rams=2 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=15.2t · 231.6 µs/step
    torpedoBoatBeams: "63981731",
    // ships=15 inFlight=0 p.fired=0 p.hits=237 b.fired=14 b.hits=443 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.7t · 219.7 µs/step
    torpedoBoatTorpedoesBeams: "3049a19a",
    // ships=4 inFlight=10 p.fired=113 p.hits=212 b.fired=0 b.hits=0 contacts=115 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=59.4t · 74.2 µs/step
    disarm: "8fd4c697",
    // ships=3 inFlight=1 p.fired=28 p.hits=27 b.fired=49 b.hits=2441 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=36.5t · 74.6 µs/step
    disarmBeams: "168b9958",
    // ships=4 inFlight=34 p.fired=146 p.hits=231 b.fired=0 b.hits=0 contacts=59 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=53.5t · 63.3 µs/step
    disarmRails: "f61eb848",
    // ships=2 inFlight=139 p.fired=200 p.hits=38 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 56.9 µs/step
    ordering: "d575f2d7",
    // ships=10 inFlight=0 p.fired=168 p.hits=188 b.fired=15 b.hits=924 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=1 scrap=106.2t · 272.0 µs/step
    standoff: "09d7e660",
    // ships=15 inFlight=18 p.fired=290 p.hits=574 b.fired=25 b.hits=1923 contacts=188 bumps=1 rams=0 crashes=0 crippledCrashes=3 severed=10 culled=1 scrap=235.2t · 162.0 µs/step
    column: "ec568c20",
    // ships=3 inFlight=1 p.fired=16 p.hits=69 b.fired=0 b.hits=0 contacts=3 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=1 scrap=30.9t · 145.7 µs/step
    split: "8ff037f5",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=3 b.fired=6 b.hits=1418 contacts=391 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=6 culled=0 scrap=60.7t · 161.2 µs/step
    torchRun: "192a04eb",
    // ships=4 inFlight=58 p.fired=119 p.hits=579 b.fired=0 b.hits=0 contacts=208 bumps=2 rams=0 crashes=0 crippledCrashes=1 severed=4 culled=0 scrap=29.6t · 119.9 µs/step
    hooked: "06c0c315",
    // ships=3 inFlight=0 p.fired=53 p.hits=237 b.fired=0 b.hits=0 contacts=9 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=10.7t · 51.5 µs/step
    broadside: "c77d86dd",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=54 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=4.9t · 26.6 µs/step
    salvageRun: "f4e99ba9",
    // ships=37 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=966 bumps=6 rams=0 crashes=0 crippledCrashes=2 severed=3 culled=2 scrap=5313.4t · 486.1 µs/step
    probe: "fd7e0751",
    // ships=3 inFlight=129 p.fired=146 p.hits=68 b.fired=9 b.hits=3465 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=56.6t · 171.0 µs/step
    probeDuel: "a4c3c652",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.5t · 115.1 µs/step
    leap: "712c52d0",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 19.3 µs/step
    mending: "6754fa45",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 17.7 µs/step
    refitting: "afd6c9c5",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=144.1t · 94.7 µs/step
    catamaranRefits: "9e15a1f1",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=464 bumps=6 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=107.9t · 102.3 µs/step
    scavenge: "12d1b47d",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 76.5 µs/step
    padRebuild: "fe61cff2",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.4t · 26.6 µs/step
    factory: "aacb6e3c",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=35.2t · 31.3 µs/step
    shipyard: "27c73455",
    // ships=5 inFlight=7 p.fired=57 p.hits=43 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.3t · 83.8 µs/step
    rearm: "ae5ae94c",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=0 p.fired=20 p.hits=44 b.fired=318 b.hits=9547 contacts=101 bumps=1 rams=1 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=9.1t · 1097.7 µs/step
    beamCarrier: "65643207",
    // ships=2 inFlight=4 p.fired=71 p.hits=170 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 17.9 µs/step
    passes: "5e5074f4",
    // ships=2 inFlight=0 p.fired=63 p.hits=120 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 17.7 µs/step
    circling: "fa6eb4fb",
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
