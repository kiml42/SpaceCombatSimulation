import { describe, expect, it } from "vitest";
import { DEFAULT_DOCTRINE, serialiseFleet, shipFleet, type Fleet } from "../sim/index.js";
import { CORVETTE, KKV } from "../scenarios/blueprints.js";
import { JobRunner } from "../evolution/answer.js";
import { DEFAULT_SKIRMISH_SETTINGS, startingBudget } from "../scenarios/skirmish.js";
import { DOCTRINE_AND_LOADOUT, RoundMeasure, tuneDoctrine, tunedChanges, type RoundReport } from "../evolution/tune.js";

/** A Corvette closing at `speed` m/s, as the answer's tests set one up. */
const closingAt = (speed: number): Fleet =>
    shipFleet({
        ...CORVETTE,
        doctrine: {
            targeting: { ...DEFAULT_DOCTRINE.targeting, ...CORVETTE.doctrine?.targeting },
            approach: { ...DEFAULT_DOCTRINE.approach, ...CORVETTE.doctrine?.approach, approachSpeed: speed },
        },
    });

/** What tuning may change on a module: a weapon's own targeting and its load-out. */
const TUNABLE: readonly string[] = ["targeting", "fuse", "fragments", "burstSpeed", "spread"];

/** What a fleet's designs are built of, as a file says it, what tuning may change left out. */
function hulls(fleet: Fleet): string {
    const raw = serialiseFleet(fleet) as { designs: Record<string, Record<string, unknown>> };
    return JSON.stringify(
        Object.values(raw.designs).map(({ modules, assemblies, hangar, fighter }) => ({ modules, assemblies, hangar, fighter })),
        (key, value: unknown) => (TUNABLE.includes(key) ? undefined : value),
    );
}

describe("tuning a fleet's doctrine", { timeout: 120_000 }, () => {
    it("shuts off every mutation but the doctrine's", () => {
        expect(DOCTRINE_AND_LOADOUT["structural"]).toBe(0);
        expect(DOCTRINE_AND_LOADOUT["kindTurret"]).toBe(0);
        expect(DOCTRINE_AND_LOADOUT["buildTuning"]).toBe(0);
        expect(DOCTRINE_AND_LOADOUT["magnitude"]).toBeUndefined();
        expect(DOCTRINE_AND_LOADOUT["buildLoadout"]).toBeUndefined();
        expect(DOCTRINE_AND_LOADOUT["doctrineApproach"]).toBeUndefined();
    });

    it("finds a version of the player's fleet that wins, differing only in doctrine and load-out", () => {
        // The slower of two Corvettes, which loses the round on seed 1.
        const player = closingAt(30);
        const enemy = closingAt(40);
        const settings = { ...DEFAULT_SKIRMISH_SETTINGS, mutants: 3, seeds: 1, duration: 60 };
        const search = tuneDoctrine(player, enemy, 1, settings, startingBudget(enemy));
        for (let slice = 0; slice < 40 && !search.advance(5000); slice++);
        // A doctrine that closes faster is all it takes, and soon found.
        const found = search.progress.found;
        expect(found).not.toBeNull();
        expect(hulls(found!)).toEqual(hulls(player));
        expect(tunedChanges(player, found!).length).toBeGreaterThan(0);
        // Fought as the round is, the player's fleet first: it lost, and the version found wins.
        const round = (fleet: Fleet): RoundReport => {
            const measure = new RoundMeasure(fleet, enemy, 1, settings);
            while (measure.report === null) measure.advance(5000);
            return measure.report;
        };
        const before = round(player);
        const after = round(found!);
        expect(before.winner).toBe(1);
        expect(after.winner).toBe(0);
        expect(after.left[1]).toBeLessThan(before.left[1]);
    });

    it("says what tuning changed, a line a number", () => {
        expect(tunedChanges(closingAt(30), closingAt(30))).toEqual([]);
        expect(tunedChanges(closingAt(30), closingAt(41.25))).toEqual([`${CORVETTE.name}: approachSpeed 30 → 41.25`]);
    });
});

describe("drills for a fleet with no attack", () => {
    it("end as soon as it is seen to have none, rather than running the match out", () => {
        // A KKV that never rams has nothing to fight with.
        const rammer = shipFleet({
            ...KKV,
            doctrine: {
                targeting: { ...DEFAULT_DOCTRINE.targeting, ...KKV.doctrine?.targeting },
                approach: { ...DEFAULT_DOCTRINE.approach, ...KKV.doctrine?.approach, ramRadii: 0 },
            },
        });
        for (const kind of ["bareCore", "shielded"] as const) {
            const runner = new JobRunner(
                { kind: "drill", enemy: rammer, drill: { kind, seed: 5 } },
                shipFleet(CORVETTE),
                DEFAULT_SKIRMISH_SETTINGS,
                1,
            );
            const steps = runner.advance(1 << 20);
            expect(runner.result).not.toBeNull();
            expect(steps).toBeLessThan(100);
        }
    });
});
