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
    // ships=3 inFlight=22 p.fired=65 p.hits=99 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=35.7t · 207.2 µs/step
    duel: "fbc4e5c5",
    // ships=7 inFlight=2 p.fired=63 p.hits=143 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=4 culled=0 scrap=207.9t · 167.2 µs/step
    railDuel: "a964f0e3",
    // ships=2 inFlight=0 p.fired=21 p.hits=73 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=42.1t · 54.3 µs/step
    armourCorvettes: "a6d14cee",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=25 b.hits=1144 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=13.8t · 58.6 µs/step
    armourBeamCorvettes: "c33cffc1",
    // ships=2 inFlight=0 p.fired=1 p.hits=1 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=39.9t · 14.5 µs/step
    armourRailCorvettes: "68354488",
    // ships=2 inFlight=0 p.fired=12 p.hits=10 b.fired=3 b.hits=287 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=47.9t · 41.8 µs/step
    armourLanceCorvettes: "08635a4d",
    // ships=5 inFlight=13 p.fired=152 p.hits=288 b.fired=2 b.hits=328 contacts=252 bumps=3 crashes=1 severed=5 culled=0 scrap=144.7t · 91.1 µs/step
    lanceDuel: "85d48b34",
    // ships=5 inFlight=0 p.fired=0 p.hits=3 b.fired=30 b.hits=2562 contacts=70 bumps=0 crashes=2 severed=2 culled=0 scrap=68.7t · 104.6 µs/step
    beamDuel: "4570e794",
    // ships=2 inFlight=31 p.fired=66 p.hits=83 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=8.7t · 54.9 µs/step
    binary: "f92bbb35",
    // ships=4 inFlight=0 p.fired=91 p.hits=129 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=26.0t · 41.8 µs/step
    kernels: "16929574",
    // ships=12 inFlight=0 p.fired=96 p.hits=159 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=32.5t · 55.7 µs/step
    asteroidField: "142871c4",
    // ships=7 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=2 bumps=2 crashes=0 severed=0 culled=0 scrap=-25.2t · 34.5 µs/step
    mining: "4d523235",
    // ships=17 inFlight=17 p.fired=781 p.hits=1657 b.fired=0 b.hits=0 contacts=18 bumps=2 crashes=2 severed=0 culled=0 scrap=38.3t · 528.6 µs/step
    rivalMines: "4d9ea2df",
    // ships=22 inFlight=75 p.fired=110 p.hits=46 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=1.0t · 443.9 µs/step
    swarm: "2fa05a62",
    // ships=303 inFlight=185 p.fired=640 p.hits=735 b.fired=0 b.hits=0 contacts=209 bumps=2 crashes=5 severed=3 culled=2 scrap=16.1t · 15516.1 µs/step
    superSwarm: "fa019dbc",
    // ships=8 inFlight=0 p.fired=0 p.hits=1327 b.fired=5 b.hits=876 contacts=185 bumps=2 crashes=2 severed=2 culled=0 scrap=20.5t · 100.2 µs/step
    torpedoes: "e92ced7f",
    // ships=10 inFlight=0 p.fired=0 p.hits=300 b.fired=7 b.hits=42 contacts=4 bumps=0 crashes=2 severed=0 culled=0 scrap=27.3t · 119.8 µs/step
    torpedoesWarhead: "68cc3d8a",
    // ships=10 inFlight=0 p.fired=0 p.hits=376 b.fired=4 b.hits=194 contacts=25 bumps=0 crashes=1 severed=1 culled=0 scrap=34.3t · 95.5 µs/step
    torpedoesShaped: "d3fe00ae",
    // ships=3 inFlight=0 p.fired=2 p.hits=118 b.fired=0 b.hits=0 contacts=20 bumps=0 crashes=4 severed=1 culled=0 scrap=52.8t · 74.1 µs/step
    torpedoesGunPlatform: "13db8e27",
    // ships=5 inFlight=0 p.fired=1 p.hits=457 b.fired=0 b.hits=0 contacts=61 bumps=1 crashes=1 severed=2 culled=0 scrap=60.2t · 129.6 µs/step
    torpedoesWarheadGunPlatform: "95b3db29",
    // ships=8 inFlight=0 p.fired=1 p.hits=176 b.fired=0 b.hits=0 contacts=7 bumps=0 crashes=2 severed=0 culled=0 scrap=20.9t · 117.7 µs/step
    torpedoesShapedGunPlatform: "8f7b9fac",
    // ships=7 inFlight=0 p.fired=19 p.hits=207 b.fired=0 b.hits=0 contacts=108 bumps=0 crashes=0 severed=1 culled=0 scrap=27.0t · 165.4 µs/step
    torpedoBoatTorpedoes: "b30ae000",
    // ships=4 inFlight=0 p.fired=82 p.hits=165 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=42.4t · 87.1 µs/step
    disarm: "32ddc514",
    // ships=3 inFlight=0 p.fired=30 p.hits=32 b.fired=50 b.hits=2557 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=35.5t · 90.2 µs/step
    disarmBeams: "39c2003c",
    // ships=3 inFlight=0 p.fired=19 p.hits=44 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=60.8t · 38.2 µs/step
    disarmRails: "0f4d80fa",
    // ships=2 inFlight=33 p.fired=175 p.hits=392 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=23.1t · 61.9 µs/step
    ordering: "9ab99e10",
    // ships=10 inFlight=3 p.fired=90 p.hits=204 b.fired=9 b.hits=513 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=81.1t · 170.3 µs/step
    standoff: "6758a9ad",
    // ships=16 inFlight=2 p.fired=199 p.hits=365 b.fired=20 b.hits=1648 contacts=1209 bumps=18 crashes=5 severed=19 culled=1 scrap=266.0t · 231.3 µs/step
    column: "a50d9a4d",
    // ships=4 inFlight=2 p.fired=15 p.hits=74 b.fired=0 b.hits=0 contacts=1 bumps=0 crashes=0 severed=2 culled=0 scrap=32.0t · 87.5 µs/step
    split: "9e370d8f",
    // ships=20 inFlight=2 p.fired=0 p.hits=10 b.fired=0 b.hits=0 contacts=25 bumps=0 crashes=3 severed=0 culled=0 scrap=74345.9t · 2049.1 µs/step
    crash: "63f34837",
    // ships=10 inFlight=0 p.fired=0 p.hits=18 b.fired=8 b.hits=1140 contacts=1493 bumps=2 crashes=8 severed=5 culled=0 scrap=158.7t · 184.4 µs/step
    torchRun: "e94d1dd3",
    // ships=4 inFlight=51 p.fired=184 p.hits=627 b.fired=0 b.hits=0 contacts=1 bumps=1 crashes=0 severed=0 culled=0 scrap=27.6t · 117.1 µs/step
    hooked: "3565c3b9",
    // ships=2 inFlight=0 p.fired=46 p.hits=240 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=18.2t · 44.8 µs/step
    broadside: "be31e7c2",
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
    // ships=5 inFlight=0 p.fired=66 p.hits=58 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=1.7t · 74.5 µs/step
    factory: "6b1852fd",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=1 culled=0 scrap=33.5t · 12.8 µs/step
    shipyard: "b5d153a6",
    // ships=5 inFlight=3 p.fired=39 p.hits=34 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=0.2t · 95.5 µs/step
    rearm: "213e6917",
    // ships=3 inFlight=0 p.fired=0 p.hits=0 b.fired=0 b.hits=0 contacts=9 bumps=2 crashes=0 severed=2 culled=0 scrap=0.3t · 47.2 µs/step
    tanker: "258c3353",
    // ships=20 inFlight=0 p.fired=46 p.hits=122 b.fired=276 b.hits=7880 contacts=126 bumps=2 crashes=5 severed=1 culled=0 scrap=9.5t · 558.8 µs/step
    beamCarrier: "c3c669ae",
    // ships=2 inFlight=2 p.fired=75 p.hits=171 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=14.3t · 23.5 µs/step
    passes: "1d202557",
    // ships=2 inFlight=0 p.fired=61 p.hits=111 b.fired=0 b.hits=0 contacts=0 bumps=0 crashes=0 severed=0 culled=0 scrap=14.3t · 19.7 µs/step
    circling: "58c04b2c",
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
