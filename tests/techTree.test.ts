import { describe, expect, it } from "vitest";
import { Rng, shipFleet, type ShipModuleKind } from "../sim/index.js";
import { BARE_CORE, GUNSHIP } from "../scenarios/blueprints.js";
import {
    canFight,
    enemyTech,
    lost,
    newSkirmish,
    overLimit,
    parseSkirmish,
    playerTech,
    serialiseSkirmish,
    type Skirmish,
} from "../scenarios/skirmish.js";
import { cardById, drawHand, drawWeight, offerable, UNLOCK_CARDS, type Limits } from "../skirmish/cards.js";
import {
    ALL_TECH,
    canUnlock,
    fleetKinds,
    lockedIn,
    PREREQUISITES,
    STARTING_TECH,
    TECH_STEPS,
    toggled,
    unlockable,
} from "../skirmish/techTree.js";
import { nearKinds, type KindWeights } from "../evolution/mutate.js";
import { breeding } from "../evolution/mutationFields.js";
import { withTech } from "../evolution/answer.js";

const core = shipFleet(BARE_CORE);
const gunship = shipFleet(GUNSHIP);
/** A core and a hull beam, which a new player has not unlocked. */
const beamer = shipFleet({
    name: "Beamer",
    modules: [
        { kind: "core", x: 0, y: 0, length: 4, width: 4 },
        { kind: "hullBeam", x: 4, y: 0, length: 4, width: 4 },
    ],
});

describe("the tech tree", () => {
    it("names only kinds there are, and every one can be reached from a core", () => {
        for (const groups of Object.values(PREREQUISITES))
            for (const group of groups) for (const kind of group) expect(ALL_TECH).toContain(kind);
        let have: ShipModuleKind[] = ["core"];
        for (let next = unlockable(have); next.length > 0; next = unlockable(have)) have = [...have, ...next];
        expect([...have].sort()).toEqual([...ALL_TECH].sort());
    });

    it("needs every group, and any one kind of a group", () => {
        expect(canUnlock("battery", ["core"])).toBe(false);
        expect(canUnlock("battery", ["core", "generator"])).toBe(true);
        expect(canUnlock("hullBeam", ["hullGun", "battery"])).toBe(true);
        expect(canUnlock("hullBeam", ["hullGun"])).toBe(false);
    });

    it("offers a new player what their start leads to", () => {
        expect(unlockable(STARTING_TECH)).toEqual(["port", "hold", "generator", "warhead"]);
    });

    it("finds what a fleet is built of, and what of that is locked", () => {
        expect(fleetKinds(core)).toEqual(["core"]);
        expect(fleetKinds(gunship)).toContain("hullGun");
        expect(lockedIn(beamer, STARTING_TECH)).toEqual(["hullBeam"]);
        expect(lockedIn(gunship, STARTING_TECH)).not.toContain("engine");
        expect(lockedIn(core, STARTING_TECH)).toEqual([]);
    });
});

describe("a skirmish with a tech tree", () => {
    const start = (): Skirmish => newSkirmish(gunship, core, 5, undefined, undefined, undefined, STARTING_TECH);

    it("locks nothing in one started without it", () => {
        expect(playerTech(newSkirmish(gunship, core, 5))).toBeNull();
        expect(enemyTech(newSkirmish(gunship, core, 5))).toBeNull();
    });

    it("refuses a fleet built of a kind the player has not unlocked", () => {
        const skirmish = { ...start(), player: beamer };
        expect(overLimit(skirmish)).toMatch(/not unlocked: .*Hull beam/);
        expect(canFight(skirmish)).toBe(false);
        expect(overLimit(start())).toBeNull();
    });

    it("unlocks a kind with its card", () => {
        const skirmish = { ...start(), cards: ["unlock-hold"] };
        expect(playerTech(skirmish)).toEqual(["structure", "tank", "core", "engine", "hullGun", "hold"]);
    });

    it("gives the enemy what it started with and whatever the player has unlocked", () => {
        const skirmish = { ...start(), cards: ["unlock-hold"] };
        const tech = enemyTech(skirmish)!;
        for (const kind of fleetKinds(gunship)) expect(tech).toContain(kind);
        expect(tech).toContain("hold");
    });

    it("offers only unlocks the player has the prerequisites for and lacks", () => {
        for (let seed = 0; seed < 40; seed++) {
            const dealt = lost(lost(lost({ ...start(), seed, streak: 2, cards: ["unlock-hold"] })));
            for (const id of dealt.hand ?? []) {
                const unlocks = cardById(id)?.unlocks;
                if (unlocks === undefined) continue;
                expect(unlocks).not.toBe("hold");
                expect(canUnlock(unlocks, playerTech(dealt)!)).toBe(true);
            }
        }
    });

    it("offers no unlock in a skirmish without the tree", () => {
        for (let seed = 0; seed < 40; seed++) {
            const dealt = lost({ ...newSkirmish(gunship, core, seed), streak: 2 });
            for (const id of dealt.hand ?? []) expect(cardById(id)?.unlocks).toBeUndefined();
        }
    });

    it("keeps its tech through a file", () => {
        const skirmish = start();
        const back = parseSkirmish(JSON.parse(JSON.stringify(serialiseSkirmish(skirmish))));
        expect(back.tech).toEqual(skirmish.tech);
        expect(back.enemyTech).toEqual(skirmish.enemyTech);
    });
});

describe("the enemy's breeding under a tech tree", () => {
    it("never reaches for a kind it has not unlocked", () => {
        const bred = withTech(
            breeding(() => undefined),
            ["core", "engine", "hullGun"],
        );
        expect(bred.ship.kinds.hullBeam).toBe(0);
        expect(bred.ship.kinds.engine).toBeGreaterThan(0);
        expect(
            withTech(
                breeding(() => undefined),
                null,
            ).ship.kinds.hullBeam,
        ).toBeGreaterThan(0);
    });

    it("has an unlock card for every kind but the core", () => {
        expect(UNLOCK_CARDS.map((card) => card.unlocks)).toEqual(ALL_TECH.filter((kind) => kind !== "core"));
    });
});

describe("drawing unlock cards", () => {
    const START: Limits = { budget: { metal: 1000, fuel: 100, build: 50 }, maxShips: 4, radius: 500 };

    it("draws the common modules most, by how few groups of prerequisites they have", () => {
        const weight = (kind: ShipModuleKind): number => drawWeight(cardById(`unlock-${kind}`)!);
        expect(weight("structure")).toBeGreaterThan(weight("hullBeam"));
        expect(weight("hullBeam")).toBeGreaterThan(weight("railGun"));
        expect(weight("railGun")).toBeGreaterThan(weight("plasmaLance"));
        expect(weight("plasmaLance")).toBeGreaterThanOrEqual(drawWeight(cardById("fuel")!));
    });

    it("offers a new module in most hands from the starting modules", () => {
        let withUnlock = 0;
        for (let seed = 0; seed < 100; seed++) {
            const hand = drawHand(new Rng(seed), START, [], (card) => offerable(card, STARTING_TECH));
            if (hand.some((id) => cardById(id)!.unlocks !== undefined)) withUnlock++;
        }
        expect(withUnlock).toBeGreaterThan(75);
    });
});

describe("choosing starting modules", () => {
    it("brings what a kind needs when it is ticked, and takes what needs one when it is unticked", () => {
        const withBattery = toggled(STARTING_TECH, "battery", true);
        expect(withBattery).toContain("generator");
        expect(withBattery).toContain("battery");
        expect(toggled(withBattery, "generator", false)).not.toContain("battery");
        expect(toggled(STARTING_TECH, "core", false)).toContain("core");
        for (const kind of toggled(STARTING_TECH, "slipway", true))
            expect(canUnlock(kind, toggled(STARTING_TECH, "slipway", true))).toBe(true);
    });
});

describe("refits along the tech tree", () => {
    it("counts a kind and what it needs, or what needs it, a step apart, either way", () => {
        expect(TECH_STEPS.hullGun.hullBeam).toBe(1);
        expect(TECH_STEPS.hullBeam.hullGun).toBe(1);
        expect(TECH_STEPS.hullGun.hullGun).toBe(0);
        for (const a of ALL_TECH) for (const b of ALL_TECH) expect(TECH_STEPS[a][b]).toBe(TECH_STEPS[b][a]);
        for (const a of ALL_TECH) for (const b of ALL_TECH) expect(Number.isFinite(TECH_STEPS[a][b])).toBe(true);
    });

    it("makes a refit to a near kind likelier than to a far one", () => {
        const even = Object.fromEntries(ALL_TECH.map((kind) => [kind, 1])) as unknown as KindWeights;
        const near = nearKinds(even, "hullGun");
        expect(near.hullBeam).toBe(1);
        expect(near.hullBeam).toBeGreaterThan(near.slipway);
        expect(near.slipway).toBeGreaterThan(0);
    });
});
