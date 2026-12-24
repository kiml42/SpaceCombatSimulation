import { describe, expect, it } from "vitest";
import { DEFAULT_DOCTRINE, serialiseFleet, shipFleet, type Fleet } from "../sim/index.js";
import { CORVETTE, KKV } from "../scenarios/blueprints.js";
import { JobRunner } from "../evolution/answer.js";
import { DEFAULT_SKIRMISH_SETTINGS, startingBudget } from "../scenarios/skirmish.js";
import {
    ChangeCredit,
    ChangeImpact,
    changesBetween,
    DOCTRINE_AND_LOADOUT,
    rankByImpact,
    rankChanges,
    revertChanges,
    RoundMeasure,
    tuneDoctrine,
    tunedChanges,
    type RoundReport,
} from "../evolution/tune.js";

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
        // The slower of two Corvettes, on the first of a few seeds it loses the round on.
        const player = closingAt(30);
        const enemy = closingAt(40);
        const settings = { ...DEFAULT_SKIRMISH_SETTINGS, mutants: 3, seeds: 1, duration: 60 };
        const round = (fleet: Fleet, seed: number): RoundReport => {
            const measure = new RoundMeasure(fleet, enemy, seed, settings);
            while (measure.report === null) measure.advance(5000);
            return measure.report;
        };
        const seed = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].find((each) => round(player, each).winner === 1);
        expect(seed).toBeDefined();
        const search = tuneDoctrine(player, enemy, seed!, settings, startingBudget(enemy));
        for (let slice = 0; slice < 60 && !search.advance(5000); slice++);
        // A doctrine that closes faster is all it takes, and soon found.
        const found = search.progress.found;
        expect(found).not.toBeNull();
        expect(hulls(found!)).toEqual(hulls(player));
        expect(tunedChanges(player, found!).length).toBeGreaterThan(0);
        // Fought as the round is, the player's fleet first: it lost, and the version found wins.
        const before = round(player, seed!);
        const after = round(found!, seed!);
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

describe("which changes the search's own matches say mattered", () => {
    /** A Corvette with these approach numbers, the rest as stock. */
    const corvette = (approach: Partial<typeof DEFAULT_DOCTRINE.approach>): Fleet =>
        shipFleet({
            ...CORVETTE,
            doctrine: {
                targeting: { ...DEFAULT_DOCTRINE.targeting, ...CORVETTE.doctrine?.targeting },
                approach: { ...DEFAULT_DOCTRINE.approach, ...CORVETTE.doctrine?.approach, ...approach },
            },
        });
    const standing = (enemy: Fleet, margin: number) => ({ enemy, wins: 0, onRound: false, margin });

    it("credits a number that went up in the versions that did better, and down in those that did worse", () => {
        const credit = new ChangeCredit();
        for (let generation = 0; generation < 4; generation++) {
            const parent = corvette({ approachSpeed: 30, tolerance: 0.6 });
            credit.record([
                standing(parent, 0),
                // Faster did better and slower worse, whatever the tolerance did.
                standing(corvette({ approachSpeed: 35, tolerance: 0.7 }), 1),
                standing(corvette({ approachSpeed: 25, tolerance: 0.7 }), -1),
            ]);
        }
        const table = credit.credit;
        const key = (field: string): string => Object.keys(table).find((k) => k.endsWith(`|${field}`))!;
        expect(table[key("approachSpeed")]).toEqual({ net: 8, tries: 8 });
        expect(table[key("tolerance")]).toEqual({ net: 0, tries: 8 });

        // Offered faster and with more tolerance: the speed has the trend, and is listed first.
        const ranked = rankChanges(
            changesBetween(corvette({ approachSpeed: 30, tolerance: 0.6 }), corvette({ approachSpeed: 40, tolerance: 0.7 })),
            table,
        );
        expect(ranked[0]!.text).toContain("approachSpeed");
        expect(ranked[0]!.note).toBe("Higher did better in 8 of 8 tries.");
        expect(ranked[1]!.text).toContain("tolerance");
        expect(ranked[1]!.note).toBeUndefined();
    });

    it("keeps the order changes come in where there is no credit", () => {
        const changes = changesBetween(corvette({ approachSpeed: 30, tolerance: 0.6 }), corvette({ approachSpeed: 40, tolerance: 0.7 }));
        expect(rankChanges(changes).map((change) => change.text)).toEqual(changes.map((change) => change.text));
    });
});

describe("which changes measure as mattering to the round", () => {
    const corvette = (approach: Partial<typeof DEFAULT_DOCTRINE.approach>): Fleet =>
        shipFleet({
            ...CORVETTE,
            doctrine: {
                targeting: { ...DEFAULT_DOCTRINE.targeting, ...CORVETTE.doctrine?.targeting },
                approach: { ...DEFAULT_DOCTRINE.approach, ...CORVETTE.doctrine?.approach, ...approach },
            },
        });
    const settings = { ...DEFAULT_SKIRMISH_SETTINGS, duration: 60 };
    const round = (fleet: Fleet, seed: number): RoundReport => {
        const measure = new RoundMeasure(fleet, closingAt(40), seed, settings);
        while (measure.report === null) measure.advance(5000);
        return measure.report;
    };

    it("puts back only the changes named", () => {
        const from = corvette({ approachSpeed: 30, tolerance: 0.6 });
        const offer = corvette({ approachSpeed: 45, tolerance: 0.7 });
        const speed = changesBetween(from, offer).find((change) => change.text.includes("approachSpeed"))!;
        const back = revertChanges(offer, from, [speed.key]);
        expect(changesBetween(from, back).map((change) => change.text)).toEqual([expect.stringContaining("tolerance")]);
    });

    it("finds the one change that wins the round among others that make no difference", { timeout: 120_000 }, () => {
        // Closing faster wins for the slower Corvette, on the first of a few seeds it does; how escorts
        // guard makes no difference to a ship with nobody to escort.
        const from = corvette({ approachSpeed: 30 });
        const offer = corvette({ approachSpeed: 70, escortInner: 0.6, guardRange: 1.01 });
        const keys = changesBetween(from, offer).map((change) => change.key);
        const seed = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].find((each) => round(from, each).winner === 1 && round(offer, each).winner === 0);
        expect(seed).toBeDefined();
        const withFrom = round(from, seed!);
        const withOffer = round(offer, seed!);
        const impact = new ChangeImpact(from, offer, closingAt(40), seed!, settings, undefined, keys, withOffer, withFrom);
        while (!impact.progress.done) impact.advance(5000);
        const { impacts, none, rounds } = impact.progress;
        expect(impacts.map((found) => found.key)).toEqual([keys.find((key) => key.endsWith("|approachSpeed"))]);
        expect(impacts[0]!.loss).toBeGreaterThan(0);
        expect(none).toHaveLength(keys.length - 1);
        // Fewer rounds than one a change would take, counting the round with them all undone.
        expect(rounds).toBeLessThanOrEqual(keys.length);

        const { ranked, folded } = rankByImpact(changesBetween(from, offer), impacts);
        expect(ranked.map((change) => change.text)).toEqual([expect.stringContaining("approachSpeed")]);
        expect(folded).toHaveLength(keys.length - 1);
    });
});
