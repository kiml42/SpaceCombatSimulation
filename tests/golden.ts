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
    // ships=3 inFlight=22 p.fired=176 p.hits=472 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=81.8t · 283.3 µs/step
    duel: "cd991f06",
    // ships=3 inFlight=3 p.fired=121 p.hits=354 b.fired=0 b.hits=0 contacts=1 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=91.2t · 272.5 µs/step
    railDuel: "0ecfa2d7",
    // ships=2 inFlight=0 p.fired=11 p.hits=33 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=20.2t · 60.6 µs/step
    armourCorvettes: "c7815fe6",
    // ships=2 inFlight=0 p.fired=24 p.hits=31 b.fired=21 b.hits=602 contacts=50 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=27.5t · 102.1 µs/step
    armourBeamCorvettes: "68348334",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=39.9t · 25.3 µs/step
    armourRailCorvettes: "8680b797",
    // ships=2 inFlight=0 p.fired=8 p.hits=13 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=11.3t · 59.5 µs/step
    armourLanceCorvettes: "cdcb9a85",
    // ships=7 inFlight=24 p.fired=257 p.hits=900 b.fired=1 b.hits=197 contacts=1632 bumps=2 rams=0 crashes=2 crippledCrashes=1 severed=4 culled=0 scrap=89.4t · 198.7 µs/step
    lanceDuel: "65ff61ca",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=77 b.hits=3391 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=1 scrap=38.8t · 132.1 µs/step
    beamDuel: "f7b51cb5",
    // ships=2 inFlight=47 p.fired=153 p.hits=336 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=24.6t · 65.4 µs/step
    binary: "597e7d81",
    // ships=10 inFlight=0 p.fired=330 p.hits=1145 b.fired=0 b.hits=0 contacts=1952 bumps=8 rams=0 crashes=1 crippledCrashes=5 severed=8 culled=0 scrap=71.7t · 138.7 µs/step
    kernels: "f90da4f5",
    // ships=12 inFlight=27 p.fired=199 p.hits=769 b.fired=0 b.hits=0 contacts=300 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=45.0t · 92.2 µs/step
    asteroidField: "6ebbd6ef",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=-27.0t · 30.6 µs/step
    mining: "74310668",
    // ships=16 inFlight=0 p.fired=819 p.hits=958 b.fired=0 b.hits=0 contacts=4018 bumps=14 rams=0 crashes=11 crippledCrashes=13 severed=7 culled=3 scrap=136.8t · 1026.2 µs/step
    rivalMines: "30ae839e",
    // ships=22 inFlight=112 p.fired=194 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.0t · 671.9 µs/step
    swarm: "ba3109fa",
    // ships=304 inFlight=206 p.fired=830 p.hits=884 b.fired=0 b.hits=0 contacts=225 bumps=1 rams=0 crashes=7 crippledCrashes=0 severed=4 culled=2 scrap=13.8t · 25531.7 µs/step
    superSwarm: "0f9d17f2",
    // ships=7 inFlight=0 p.fired=0 p.hits=92 b.fired=2 b.hits=99 contacts=14 bumps=0 rams=3 crashes=2 crippledCrashes=0 severed=1 culled=0 scrap=35.8t · 116.7 µs/step
    torpedoes: "cfb03ef9",
    // ships=9 inFlight=0 p.fired=0 p.hits=339 b.fired=1 b.hits=15 contacts=3 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=27.9t · 173.7 µs/step
    torpedoesWarhead: "a32897e9",
    // ships=9 inFlight=0 p.fired=0 p.hits=511 b.fired=4 b.hits=124 contacts=43 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=1 culled=0 scrap=21.8t · 125.9 µs/step
    torpedoesShaped: "c6592d1f",
    // ships=2 inFlight=0 p.fired=4 p.hits=92 b.fired=0 b.hits=0 contacts=11 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=55.6t · 102.4 µs/step
    torpedoesGunPlatform: "6276f621",
    // ships=3 inFlight=0 p.fired=3 p.hits=454 b.fired=0 b.hits=0 contacts=236 bumps=1 rams=0 crashes=0 crippledCrashes=1 severed=1 culled=0 scrap=61.1t · 135.1 µs/step
    torpedoesWarheadGunPlatform: "f72c12e5",
    // ships=5 inFlight=0 p.fired=3 p.hits=627 b.fired=0 b.hits=0 contacts=31 bumps=0 rams=1 crashes=1 crippledCrashes=1 severed=1 culled=1 scrap=76.6t · 112.6 µs/step
    torpedoesShapedGunPlatform: "e2ac0394",
    // ships=11 inFlight=0 p.fired=24 p.hits=824 b.fired=0 b.hits=0 contacts=165 bumps=1 rams=0 crashes=2 crippledCrashes=0 severed=4 culled=0 scrap=108.0t · 374.7 µs/step
    torpedoBoatTorpedoes: "bf9feb21",
    // ships=7 inFlight=27 p.fired=252 p.hits=826 b.fired=0 b.hits=0 contacts=344 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=4 culled=0 scrap=38.3t · 156.4 µs/step
    disarm: "4b039b6b",
    // ships=3 inFlight=0 p.fired=34 p.hits=78 b.fired=62 b.hits=2086 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=44.4t · 115.3 µs/step
    disarmBeams: "c1e4144d",
    // ships=3 inFlight=5 p.fired=168 p.hits=570 b.fired=0 b.hits=0 contacts=116 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=1 culled=0 scrap=36.2t · 100.8 µs/step
    disarmRails: "1d1b795b",
    // ships=3 inFlight=65 p.fired=125 p.hits=340 b.fired=0 b.hits=0 contacts=915 bumps=6 rams=0 crashes=0 crippledCrashes=0 severed=9 culled=1 scrap=35.4t · 89.1 µs/step
    ordering: "b2ddd6d9",
    // ships=10 inFlight=0 p.fired=105 p.hits=227 b.fired=30 b.hits=1043 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=78.5t · 220.5 µs/step
    standoff: "0422f7ea",
    // ships=17 inFlight=0 p.fired=253 p.hits=1269 b.fired=54 b.hits=1975 contacts=1234 bumps=10 rams=0 crashes=2 crippledCrashes=7 severed=20 culled=0 scrap=252.7t · 305.0 µs/step
    column: "cfba65c8",
    // ships=4 inFlight=0 p.fired=16 p.hits=60 b.fired=0 b.hits=0 contacts=3 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=2 culled=0 scrap=32.5t · 165.7 µs/step
    split: "effc358e",
    // ships=24 inFlight=4 p.fired=0 p.hits=21 b.fired=0 b.hits=0 contacts=4682 bumps=15 rams=0 crashes=0 crippledCrashes=28 severed=23 culled=0 scrap=53774.7t · 2192.6 µs/step
    crash: "f57d61f6",
    // ships=9 inFlight=0 p.fired=0 p.hits=0 b.fired=39 b.hits=1622 contacts=2434 bumps=1 rams=0 crashes=4 crippledCrashes=2 severed=4 culled=0 scrap=30.6t · 238.4 µs/step
    torchRun: "da821f27",
    // ships=4 inFlight=70 p.fired=311 p.hits=1096 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=51.9t · 179.1 µs/step
    hooked: "e8bb7c15",
    // ships=2 inFlight=0 p.fired=19 p.hits=89 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=17.1t · 50.4 µs/step
    broadside: "36a2d40c",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=1 bumps=1 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=5.1t · 35.7 µs/step
    salvageRun: "25a2b1fd",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=6.0t · 5.7 µs/step
    mending: "ae2f4204",
    // ships=1 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=1.4t · 5.9 µs/step
    refitting: "8761e37c",
    // ships=2 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 rams=0 crashes=0 crippledCrashes=0 severed=0 culled=0 scrap=204.3t · 60.3 µs/step
    catamaranRefits: "8669cbd3",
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
    // ships=20 inFlight=7 p.fired=237 p.hits=576 b.fired=247 b.hits=2437 contacts=5 bumps=0 rams=0 crashes=1 crippledCrashes=0 severed=2 culled=0 scrap=8.1t · 640.4 µs/step
    beamCarrier: "a824144b",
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
