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
    // ships=12 inFlight=16 p.fired=119 p.hits=243 b.fired=0 b.hits=0 contacts=232 bumps=1 rams=0 crashes=6 crippledCrashes=10 severed=9 culled=0 scrap=83.7t · 227.9 µs/step
    duel: "7c1c580b",
    // ships=3 inFlight=3 p.fired=68 p.hits=121 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=71.3t · 81.4 µs/step
    railDuel: "069e3aeb",
    // ships=2 inFlight=0 p.fired=22 p.hits=68 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.3t · 33.1 µs/step
    armourCorvettes: "78dd164a",
    // ships=2 inFlight=0 p.fired=12 p.hits=20 b.fired=24 b.hits=1075 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=15.9t · 48.7 µs/step
    armourBeamCorvettes: "879da095",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 12.6 µs/step
    armourRailCorvettes: "bbcad816",
    // ships=2 inFlight=0 p.fired=12 p.hits=17 b.fired=3 b.hits=285 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=46.6t · 34.4 µs/step
    armourLanceCorvettes: "492ca901",
    // ships=9 inFlight=9 p.fired=136 p.hits=250 b.fired=2 b.hits=252 contacts=571 bumps=4 rams=0 crashes=5 crippledCrashes=14 severed=9 culled=0 scrap=142.2t · 130.5 µs/step
    lanceDuel: "ba21df8c",
    // ships=8 inFlight=0 p.fired=0 p.hits=8 b.fired=38 b.hits=2913 contacts=46 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=5 culled=0 scrap=62.6t · 86.4 µs/step
    beamDuel: "5000b611",
    // ships=2 inFlight=32 p.fired=89 p.hits=151 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=21.7t · 49.6 µs/step
    binary: "a2d2db1b",
    // ships=4 inFlight=0 p.fired=103 p.hits=166 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=30.4t · 29.9 µs/step
    kernels: "d0fe48ce",
    // ships=12 inFlight=0 p.fired=80 p.hits=135 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=33.8t · 36.2 µs/step
    asteroidField: "d691c900",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-26.4t · 33.5 µs/step
    mining: "277fe15e",
    // ships=17 inFlight=12 p.fired=856 p.hits=1744 b.fired=0 b.hits=0 contacts=129 bumps=5 rams=0 crashes=0 crippledCrashes=3 severed=2 culled=2 scrap=-27.5t · 476.0 µs/step
    rivalMines: "97e65eca",
    // ships=22 inFlight=22 p.fired=87 p.hits=48 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.7t · 402.6 µs/step
    swarm: "68b414d2",
    // ships=303 inFlight=272 p.fired=879 p.hits=930 b.fired=0 b.hits=0 contacts=111 bumps=2 rams=0 crashes=7 crippledCrashes=0 severed=6 culled=5 scrap=22.7t · 12758.1 µs/step
    superSwarm: "ed9aa724",
    // ships=7 inFlight=0 p.fired=0 p.hits=1197 b.fired=6 b.hits=927 contacts=109 bumps=1 rams=0 crashes=2 crippledCrashes=0 severed=2 culled=0 scrap=25.8t · 110.6 µs/step
    torpedoes: "34f7ea83",
    // ships=9 inFlight=0 p.fired=0 p.hits=403 b.fired=5 b.hits=61 contacts=262 bumps=0 rams=0 crashes=3 crippledCrashes=1 severed=2 culled=0 scrap=35.2t · 115.5 µs/step
    torpedoesWarhead: "26e1d901",
    // ships=10 inFlight=0 p.fired=0 p.hits=387 b.fired=7 b.hits=275 contacts=59 bumps=0 rams=0 crashes=2 crippledCrashes=2 severed=1 culled=0 scrap=18.6t · 103.2 µs/step
    torpedoesShaped: "74952338",
    // ships=2 inFlight=0 p.fired=5 p.hits=90 b.fired=0 b.hits=0 contacts=11 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=68.2t · 87.5 µs/step
    torpedoesGunPlatform: "8d1558d7",
    // ships=4 inFlight=0 p.fired=2 p.hits=486 b.fired=0 b.hits=0 contacts=11 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=62.3t · 96.8 µs/step
    torpedoesWarheadGunPlatform: "2fcba252",
    // ships=8 inFlight=0 p.fired=1 p.hits=103 b.fired=0 b.hits=0 contacts=9 bumps=0 rams=0 crashes=3 crippledCrashes=0 severed=0 culled=0 scrap=32.9t · 84.4 µs/step
    torpedoesShapedGunPlatform: "38079028",
    // ships=6 inFlight=0 p.fired=21 p.hits=133 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=16.8t · 155.9 µs/step
    torpedoBoatTorpedoes: "1d796afa",
    // ships=4 inFlight=14 p.fired=109 p.hits=203 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.2t · 91.8 µs/step
    disarm: "ed7d8380",
    // ships=3 inFlight=0 p.fired=28 p.hits=40 b.fired=45 b.hits=2186 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=46.9t · 84.0 µs/step
    disarmBeams: "69afdb25",
    // ships=3 inFlight=4 p.fired=44 p.hits=111 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=8.6t · 51.0 µs/step
    disarmRails: "4aec4151",
    // ships=2 inFlight=0 p.fired=141 p.hits=335 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 57.0 µs/step
    ordering: "22faa09e",
    // ships=12 inFlight=0 p.fired=107 p.hits=289 b.fired=11 b.hits=654 contacts=1 bumps=0 rams=1 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=88.3t · 221.2 µs/step
    standoff: "b8c8ae6b",
    // ships=14 inFlight=13 p.fired=166 p.hits=443 b.fired=23 b.hits=1709 contacts=465 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=13 culled=0 scrap=327.0t · 182.4 µs/step
    column: "06e24a1b",
    // ships=4 inFlight=1 p.fired=17 p.hits=97 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=4 culled=2 scrap=47.4t · 87.2 µs/step
    split: "25ea3a13",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74709.7t · 1977.8 µs/step
    crash: "c79a4c97",
    // ships=7 inFlight=0 p.fired=0 p.hits=1 b.fired=6 b.hits=1313 contacts=546 bumps=2 rams=0 crashes=2 crippledCrashes=0 severed=5 culled=0 scrap=48.5t · 155.6 µs/step
    torchRun: "86630183",
    // ships=4 inFlight=55 p.fired=167 p.hits=596 b.fired=0 b.hits=0 contacts=5 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.9t · 124.4 µs/step
    hooked: "63d4baa2",
    // ships=2 inFlight=0 p.fired=55 p.hits=292 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=19.7t · 46.5 µs/step
    broadside: "5c0e05d2",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 19.1 µs/step
    salvageRun: "822112db",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 20.2 µs/step
    mending: "f63e907e",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 5.9 µs/step
    refitting: "8761e37c",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=144.1t · 25.5 µs/step
    catamaranRefits: "84832eb4",
    // ships=5 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=29 bumps=3 rams=0 crashes=0 crippledCrashes=0 severed=3 culled=0 scrap=108.3t · 31.7 µs/step
    scavenge: "94b9e86c",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 24.7 µs/step
    padRebuild: "cb9fb3a3",
    // ships=5 inFlight=0 p.fired=66 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.7t · 69.2 µs/step
    factory: "b0194408",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=33.5t · 11.1 µs/step
    shipyard: "ce9b0c62",
    // ships=5 inFlight=7 p.fired=39 p.hits=40 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.3t · 62.0 µs/step
    rearm: "412ab357",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "80a14db0",
    // ships=20 inFlight=1 p.fired=91 p.hits=215 b.fired=273 b.hits=7366 contacts=110 bumps=3 rams=0 crashes=2 crippledCrashes=0 severed=2 culled=0 scrap=9.7t · 400.7 µs/step
    beamCarrier: "bfea48cf",
    // ships=2 inFlight=2 p.fired=75 p.hits=162 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 17.2 µs/step
    passes: "3af0d345",
    // ships=2 inFlight=1 p.fired=62 p.hits=108 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.3t · 18.5 µs/step
    circling: "04262cd1",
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
