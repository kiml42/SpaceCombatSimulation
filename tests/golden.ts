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
    // ships=3 inFlight=34 p.fired=124 p.hits=187 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=28.1t · 124.5 µs/step
    duel: "14eb98dd",
    // ships=3 inFlight=0 p.fired=30 p.hits=62 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=54.2t · 73.4 µs/step
    railDuel: "0e261082",
    // ships=2 inFlight=0 p.fired=21 p.hits=59 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=40.9t · 70.1 µs/step
    armourCorvettes: "72d7d6b1",
    // ships=2 inFlight=0 p.fired=12 p.hits=13 b.fired=25 b.hits=1115 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=15.2t · 60.9 µs/step
    armourBeamCorvettes: "2b7face5",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 16.8 µs/step
    armourRailCorvettes: "8cbacfd7",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=285 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=46.8t · 40.9 µs/step
    armourLanceCorvettes: "e6b3584f",
    // ships=4 inFlight=0 p.fired=179 p.hits=302 b.fired=3 b.hits=488 contacts=110 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=229.5t · 120.5 µs/step
    lanceDuel: "3495611d",
    // ships=5 inFlight=0 p.fired=0 p.hits=6 b.fired=30 b.hits=2614 contacts=119 bumps=0 rams=1 crashes=0 crippledCrashes=1 severed=3 culled=0 scrap=68.1t · 81.2 µs/step
    beamDuel: "05931ce7",
    // ships=4 inFlight=0 p.fired=123 p.hits=185 b.fired=0 b.hits=0 contacts=2 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=60.7t · 168.7 µs/step
    farDuel: "91b5ca02",
    // ships=3 inFlight=0 p.fired=176 p.hits=236 b.fired=0 b.hits=0 contacts=121 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=62.7t · 163.8 µs/step
    farEvadingDuel: "d9282cfe",
    // ships=2 inFlight=28 p.fired=82 p.hits=132 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=17.1t · 47.8 µs/step
    binary: "7131ab3e",
    // ships=5 inFlight=0 p.fired=74 p.hits=127 b.fired=0 b.hits=0 contacts=185 bumps=0 rams=0 crashes=0 crippledCrashes=12 severed=8 culled=0 scrap=195.0t · 41.0 µs/step
    kernels: "d15f7084",
    // ships=12 inFlight=0 p.fired=81 p.hits=362 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=34.4t · 53.7 µs/step
    asteroidField: "9fd0e21e",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=22 inFlight=23 p.fired=750 p.hits=1492 b.fired=0 b.hits=0 contacts=2266 bumps=8 rams=0 crashes=15 crippledCrashes=5 severed=5 culled=1 scrap=-52.2t · 808.3 µs/step
    rivalMines: "c6663dc7",
    // ships=22 inFlight=67 p.fired=81 p.hits=57 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.1t · 387.7 µs/step
    swarm: "ea761c6e",
    // ships=23 inFlight=302 p.fired=329 p.hits=129 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=4.2t · 526.8 µs/step
    ciwsSwarm: "1254c846",
    // ships=302 inFlight=251 p.fired=599 p.hits=828 b.fired=0 b.hits=0 contacts=45 bumps=0 rams=0 crashes=5 crippledCrashes=0 severed=1 culled=1 scrap=11.2t · 16152.1 µs/step
    superSwarm: "defd35ee",
    // ships=10 inFlight=0 p.fired=0 p.hits=76 b.fired=5 b.hits=840 contacts=224 bumps=2 rams=2 crashes=3 crippledCrashes=0 severed=3 culled=0 scrap=22.9t · 108.3 µs/step
    torpedoes: "0aeec2b0",
    // ships=9 inFlight=0 p.fired=0 p.hits=421 b.fired=6 b.hits=57 contacts=78 bumps=0 rams=1 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=38.7t · 129.5 µs/step
    torpedoesWarhead: "665581f7",
    // ships=10 inFlight=0 p.fired=0 p.hits=284 b.fired=11 b.hits=219 contacts=5 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=0 culled=0 scrap=11.1t · 84.5 µs/step
    torpedoesShaped: "bae5feb2",
    // ships=4 inFlight=0 p.fired=3 p.hits=90 b.fired=0 b.hits=0 contacts=14 bumps=0 rams=4 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=43.3t · 75.1 µs/step
    torpedoesGunPlatform: "e3c090ba",
    // ships=5 inFlight=0 p.fired=2 p.hits=451 b.fired=0 b.hits=0 contacts=10 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=62.5t · 91.7 µs/step
    torpedoesWarheadGunPlatform: "2706b3c4",
    // ships=8 inFlight=0 p.fired=1 p.hits=232 b.fired=0 b.hits=0 contacts=5 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=33.5t · 86.4 µs/step
    torpedoesShapedGunPlatform: "cfe9d23b",
    // ships=10 inFlight=0 p.fired=28 p.hits=544 b.fired=0 b.hits=0 contacts=8 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=0 culled=0 scrap=93.6t · 251.0 µs/step
    torpedoBoatTorpedoes: "0154e782",
    // ships=6 inFlight=17 p.fired=116 p.hits=243 b.fired=0 b.hits=0 contacts=92 bumps=0 rams=0 crashes=2 crippledCrashes=0 severed=2 culled=0 scrap=68.1t · 73.0 µs/step
    disarm: "8d6dcf41",
    // ships=3 inFlight=0 p.fired=27 p.hits=35 b.fired=53 b.hits=2627 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=37.7t · 72.3 µs/step
    disarmBeams: "cf326db0",
    // ships=3 inFlight=9 p.fired=117 p.hits=219 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=47.3t · 55.9 µs/step
    disarmRails: "4b42d003",
    // ships=2 inFlight=137 p.fired=158 p.hits=32 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.0t · 49.7 µs/step
    ordering: "a0c1ec66",
    // ships=10 inFlight=1 p.fired=64 p.hits=143 b.fired=12 b.hits=811 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=1 scrap=93.0t · 157.6 µs/step
    standoff: "c5bc93e9",
    // ships=21 inFlight=9 p.fired=199 p.hits=395 b.fired=28 b.hits=2376 contacts=996 bumps=9 rams=0 crashes=0 crippledCrashes=17 severed=19 culled=0 scrap=221.4t · 155.3 µs/step
    column: "442b6f81",
    // ships=4 inFlight=9 p.fired=18 p.hits=93 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=33.7t · 69.0 µs/step
    split: "7d77c444",
    // ships=20 inFlight=9 p.fired=0 p.hits=28 b.fired=0 b.hits=0 contacts=25 bumps=0 rams=0 crashes=0 crippledCrashes=3 severed=0 culled=0 scrap=74700.1t · 1496.7 µs/step
    crash: "d5a12216",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=6 b.hits=928 contacts=580 bumps=3 rams=0 crashes=4 crippledCrashes=0 severed=4 culled=0 scrap=30.5t · 148.8 µs/step
    torchRun: "0ac33d4d",
    // ships=4 inFlight=3 p.fired=32 p.hits=231 b.fired=0 b.hits=0 contacts=177 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=19.7t · 109.3 µs/step
    hooked: "a6d73ea4",
    // ships=2 inFlight=6 p.fired=27 p.hits=134 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=22.0t · 38.1 µs/step
    broadside: "59816c32",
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
    // ships=5 inFlight=2 p.fired=57 p.hits=53 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=0.3t · 73.0 µs/step
    rearm: "a052532b",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=8 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=0.3t · 35.3 µs/step
    tanker: "b1e98203",
    // ships=20 inFlight=0 p.fired=92 p.hits=212 b.fired=274 b.hits=7749 contacts=109 bumps=2 rams=0 crashes=2 crippledCrashes=1 severed=2 culled=0 scrap=9.0t · 424.9 µs/step
    beamCarrier: "4e499181",
    // ships=2 inFlight=2 p.fired=71 p.hits=155 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 18.8 µs/step
    passes: "132df4af",
    // ships=2 inFlight=1 p.fired=62 p.hits=95 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=14.2t · 18.4 µs/step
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
