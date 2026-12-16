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
    // ships=3 inFlight=28 p.fired=94 p.hits=232 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=32.1t · 257.2 µs/step
    duel: "3e026281",
    // ships=4 inFlight=2 p.fired=65 p.hits=222 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=159.5t · 277.5 µs/step
    railDuel: "0ec32ab6",
    // ships=2 inFlight=0 p.fired=10 p.hits=38 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=28.4t · 80.8 µs/step
    armourCorvettes: "1c38c48d",
    // ships=2 inFlight=0 p.fired=6 p.hits=6 b.fired=10 b.hits=474 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=15.5t · 70.6 µs/step
    armourBeamCorvettes: "88fe55f1",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 12.6 µs/step
    armourRailCorvettes: "bbcad816",
    // ships=2 inFlight=0 p.fired=6 p.hits=6 b.fired=1 b.hits=60 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=24.4t · 47.4 µs/step
    armourLanceCorvettes: "b572c665",
    // ships=6 inFlight=0 p.fired=110 p.hits=337 b.fired=2 b.hits=300 contacts=301 bumps=5 rams=0 crashes=0 crippledCrashes=0 severed=6 culled=0 scrap=144.9t · 195.1 µs/step
    lanceDuel: "24cc7325",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=43 b.hits=5394 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=42.2t · 176.9 µs/step
    beamDuel: "23a11242",
    // ships=2 inFlight=36 p.fired=88 p.hits=202 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=24.4t · 79.5 µs/step
    binary: "172257e1",
    // ships=4 inFlight=0 p.fired=97 p.hits=287 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=29.1t · 64.8 µs/step
    kernels: "c2a860b7",
    // ships=12 inFlight=0 p.fired=142 p.hits=575 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=30.9t · 90.1 µs/step
    asteroidField: "a84605eb",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 54.4 µs/step
    mining: "e7e15bd4",
    // ships=14 inFlight=0 p.fired=265 p.hits=636 b.fired=0 b.hits=0 contacts=4309 bumps=5 rams=0 crashes=12 crippledCrashes=6 severed=4 culled=2 scrap=110.7t · 1061.3 µs/step
    rivalMines: "754b7d9f",
    // ships=22 inFlight=47 p.fired=88 p.hits=55 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.1t · 751.3 µs/step
    swarm: "d40fe14f",
    // ships=304 inFlight=249 p.fired=838 p.hits=1018 b.fired=0 b.hits=0 contacts=49 bumps=1 rams=0 crashes=7 crippledCrashes=0 severed=8 culled=6 scrap=24.2t · 26267.0 µs/step
    superSwarm: "54d93988",
    // ships=6 inFlight=0 p.fired=0 p.hits=305 b.fired=5 b.hits=1115 contacts=95 bumps=0 rams=5 crashes=2 crippledCrashes=0 severed=2 culled=0 scrap=70.4t · 184.8 µs/step
    torpedoes: "9a822e5d",
    // ships=5 inFlight=0 p.fired=0 p.hits=191 b.fired=3 b.hits=35 contacts=10 bumps=0 rams=0 crashes=2 crippledCrashes=1 severed=0 culled=0 scrap=35.9t · 166.6 µs/step
    torpedoesWarhead: "4355856c",
    // ships=7 inFlight=0 p.fired=0 p.hits=261 b.fired=4 b.hits=218 contacts=261 bumps=2 rams=0 crashes=1 crippledCrashes=0 severed=3 culled=0 scrap=49.2t · 114.2 µs/step
    torpedoesShaped: "3bde53d3",
    // ships=2 inFlight=0 p.fired=1 p.hits=88 b.fired=0 b.hits=0 contacts=12 bumps=0 rams=2 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=67.4t · 102.6 µs/step
    torpedoesGunPlatform: "54fce067",
    // ships=4 inFlight=0 p.fired=2 p.hits=608 b.fired=0 b.hits=0 contacts=164 bumps=1 rams=0 crashes=3 crippledCrashes=2 severed=3 culled=1 scrap=87.4t · 156.3 µs/step
    torpedoesWarheadGunPlatform: "7bcd4e40",
    // ships=7 inFlight=0 p.fired=1 p.hits=578 b.fired=0 b.hits=0 contacts=149 bumps=0 rams=0 crashes=6 crippledCrashes=5 severed=3 culled=0 scrap=73.8t · 129.7 µs/step
    torpedoesShapedGunPlatform: "b089434e",
    // ships=9 inFlight=0 p.fired=9 p.hits=76 b.fired=0 b.hits=0 contacts=379 bumps=1 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=5.6t · 207.9 µs/step
    torpedoBoatTorpedoes: "4c49e162",
    // ships=4 inFlight=22 p.fired=130 p.hits=371 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=19.0t · 167.4 µs/step
    disarm: "66a0c192",
    // ships=3 inFlight=0 p.fired=29 p.hits=88 b.fired=50 b.hits=2521 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=46.6t · 132.6 µs/step
    disarmBeams: "ca7332cd",
    // ships=3 inFlight=0 p.fired=85 p.hits=369 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=45.6t · 95.0 µs/step
    disarmRails: "8cded3fe",
    // ships=4 inFlight=116 p.fired=158 p.hits=294 b.fired=0 b.hits=0 contacts=722 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=7 culled=1 scrap=38.5t · 129.2 µs/step
    ordering: "5fcde385",
    // ships=10 inFlight=0 p.fired=84 p.hits=223 b.fired=12 b.hits=895 contacts=120 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=89.2t · 292.7 µs/step
    standoff: "733df54b",
    // ships=18 inFlight=0 p.fired=203 p.hits=764 b.fired=24 b.hits=1785 contacts=1880 bumps=20 rams=0 crashes=2 crippledCrashes=5 severed=23 culled=0 scrap=258.8t · 300.8 µs/step
    column: "2d83e7d0",
    // ships=4 inFlight=8 p.fired=15 p.hits=75 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=1 scrap=48.0t · 117.4 µs/step
    split: "6d43dca5",
    // ships=20 inFlight=2 p.fired=0 p.hits=10 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74356.1t · 1977.8 µs/step
    crash: "e1bdc218",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=9 b.hits=1226 contacts=341 bumps=1 rams=0 crashes=2 crippledCrashes=0 severed=3 culled=0 scrap=34.1t · 232.9 µs/step
    torchRun: "2bf9b809",
    // ships=4 inFlight=49 p.fired=161 p.hits=495 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.3t · 149.6 µs/step
    hooked: "df2dd8cf",
    // ships=2 inFlight=0 p.fired=32 p.hits=104 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=16.0t · 53.2 µs/step
    broadside: "24611a97",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 26.8 µs/step
    salvageRun: "fc5d698f",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 5.7 µs/step
    mending: "ae2f4204",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 5.9 µs/step
    refitting: "8761e37c",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=144.1t · 34.4 µs/step
    catamaranRefits: "a803ed0c",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=29 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=108.3t · 48.8 µs/step
    scavenge: "f2e56c8a",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=1 crippledCrashes=1 severed=2 culled=2 scrap=4.7t · 78.8 µs/step
    padRebuild: "08c18f1f",
    // ships=6 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8212 bumps=3 rams=0 crashes=11 crippledCrashes=3 severed=3 culled=2 scrap=6.4t · 115.8 µs/step
    factory: "4f8eefcb",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 11.1 µs/step
    shipyard: "ce9b0c62",
    // ships=6 inFlight=0 p.fired=16 p.hits=54 b.fired=0 b.hits=0 contacts=785 bumps=1 rams=2 crashes=7 crippledCrashes=2 severed=4 culled=2 scrap=2.6t · 144.1 µs/step
    rearm: "809eb0f2",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 65.3 µs/step
    tanker: "e280a24d",
    // ships=20 inFlight=0 p.fired=234 p.hits=644 b.fired=74 b.hits=4344 contacts=39175 bumps=16 rams=1 crashes=19 crippledCrashes=0 severed=3 culled=0 scrap=12.9t · 1376.1 µs/step
    beamCarrier: "a19afb1c",
    // ships=2 inFlight=0 p.fired=75 p.hits=105 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 32.2 µs/step
    passes: "c28d49b1",
    // ships=2 inFlight=0 p.fired=62 p.hits=108 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 32.0 µs/step
    circling: "0b568e14",
    // ships=4 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 31.0 µs/step
    orbiting: "ff673de5",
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
