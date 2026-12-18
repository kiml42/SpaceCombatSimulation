import { describe, expect, it } from "vitest";
import {
    blueprintProblems,
    budgetMass,
    compileBlueprint,
    DEFAULT_DOCTRINE,
    parseBlueprint,
    serialiseBlueprint,
    inWeaponsLayer,
    moduleStats,
    PAD_PUMP_PER_METRE,
    readsThick,
    subDesign,
    weldDesigns,
    type Blueprint,
    type ShipDesign,
} from "../sim/index.js";
import { makeBattle } from "../scenarios/battle.js";
import { CORVETTE, DINKY } from "../scenarios/blueprints.js";
import { OrderCancelCondition } from "../sim/ships.js";
import { give } from "../scenarios/commands.js";
import { dockFighter } from "../editor/edit.js";
import { capture, Snapshot, type ShipView } from "../sim/snapshot.js";
import { ANY_RANGE, QUARRY } from "./fixtures/quarry.js";

/** Fighters landing on a friend's pad to be filled from it (ROADMAP.md §8 step 9). */

/** A core, a big tank, and a pad on its bow big enough for a Dinky. */
function carrierOf(pad = 20, refuelBelow = 0): ShipDesign {
    const blueprint: Blueprint = {
        name: "Carrier",
        modules: [
            { kind: "core", x: 0, y: 0, length: 6, width: 6 },
            { kind: "tank", x: -13, y: 0, length: 20, width: 10 },
            { kind: "pad", x: 3 + pad / 2, y: 0, length: pad, width: pad },
        ],
    };
    const design = compileBlueprint(blueprint);
    return compileBlueprint({ ...blueprint, doctrine: { ...design.doctrine, approach: { ...design.doctrine.approach, refuelBelow } } });
}
const PAD = 2;
const TANK = 1;

/** A Dinky that, once full, sorties for a target however far off. */
function fighterOf(refuelBelow: number): ShipDesign {
    const doctrine = compileBlueprint(DINKY).doctrine;
    return compileBlueprint({
        ...DINKY,
        doctrine: { ...doctrine, approach: { ...doctrine.approach, refuelBelow, sortieRange: ANY_RANGE } },
    });
}

interface Setup {
    carrier?: ShipDesign;
    fighter?: ShipDesign;
    /** The carrier is on the other side. */
    enemy?: boolean;
    /** How much of the fighter's fuel is gone. */
    spent?: number;
    /** A second fighter, as low. */
    pair?: boolean;
    /** Leave out the far-off quarry, so there is nothing to fight. */
    alone?: boolean;
}

function scene(setup: Setup = {}): ReturnType<typeof makeBattle<{ c: number; f: number; g: number }>> {
    return makeBattle({ seed: 3 }, (ships, world) => {
        const c = ships.spawn(world, { design: setup.carrier ?? carrierOf(), x: 0, y: 0, angle: 0.3, team: setup.enemy === true ? 1 : 0 });
        const lower = (i: number): void => {
            const b = world.bodies.indexOf(ships.body(i));
            const design = ships.currentStructure(i);
            for (let m = 0; m < design.modules.length; m++) ships.fuel.vent(b, m, ships.fuel.held(b, m) * (setup.spent ?? 0.8));
        };
        const fighter = setup.fighter ?? fighterOf(0.5);
        const f = ships.spawn(world, { design: fighter, x: -300, y: 200, angle: 0 });
        lower(f);
        let g = -1;
        if (setup.pair === true) {
            g = ships.spawn(world, { design: fighter, x: -300, y: -200, angle: 0 });
            lower(g);
        }
        if (setup.alone !== true) ships.spawn(world, { design: QUARRY, x: 0, y: 5000, team: 1 });
        return { c, f, g };
    });
}

type Run = ReturnType<typeof scene>;
const aboard = (run: Run, i: number): boolean => run.ships.parkedCarrier(i) === run.c;
function runUntil(run: Run, done: () => boolean, seconds: number): void {
    for (let s = 0; s < seconds * 60 && !done(); s++) run.step();
}

describe("a pad", () => {
    it("is a deck: never thick, never in the weapons layer, with a pump that grows with its width", () => {
        const narrow = moduleStats({ kind: "pad", x: 0, y: 0, length: 20, width: 10 });
        const wide = moduleStats({ kind: "pad", x: 0, y: 0, length: 20, width: 20 });
        expect(readsThick("pad")).toBe(false);
        expect(inWeaponsLayer({ kind: "pad", x: 0, y: 0, length: 20, width: 20, thick: true })).toBe(false);
        expect(narrow.pumpRate).toBeCloseTo(10 * PAD_PUMP_PER_METRE, 9);
        expect(wide.pumpRate).toBeCloseTo(2 * narrow.pumpRate, 9);
        expect(narrow.fuel).toBe(0);
    });

    it("gives back a fighter as a fighter when it lets it go", () => {
        const carrier = carrierOf();
        const dinky = compileBlueprint(DINKY);
        const docked = weldDesigns(carrier, dinky, 15, 0, 0, PAD, dinky.cores[0]!, 20, { at: "a", kind: "pad" });
        expect(docked.fighter).toBe(false);
        const n = carrier.modules.length;
        const own = dinky.modules.map((_, m) => n + m);
        expect(subDesign(docked, own).fighter).toBe(true);
        expect(
            subDesign(
                docked,
                carrier.modules.map((_, m) => m),
            ).fighter,
        ).toBe(false);
    });
});

describe("a fighter low on fuel", () => {
    it("lands on a friend's pad, is filled from its tanks, and lifts off a fighter, touching nothing", () => {
        const run = scene();
        const carrierFuel = (): number => run.ships.fuel.held(run.world.bodies.indexOf(run.ships.body(run.c)), TANK);
        const before = carrierFuel();
        runUntil(run, () => aboard(run, run.f), 60);
        expect(aboard(run, run.f)).toBe(true);
        runUntil(run, () => !aboard(run, run.f), 30);
        expect(aboard(run, run.f)).toBe(false);
        const b = run.world.bodies.indexOf(run.ships.body(run.f));
        expect(run.ships.fuel.pieceRoom(b, run.ships.currentStructure(run.f).cores[0]!)).toBeCloseTo(0, 3);
        expect(carrierFuel()).toBeLessThan(before);
        expect(run.ships.currentStructure(run.f).fighter).toBe(true);
        expect(run.totalContacts).toBe(0);
    });

    it("comes round to a pad from the far side of its carrier rather than through what is in the way", () => {
        // A thick block, which a fighter can hit, across the carrier from its pad, and the fighter behind it.
        const blueprint: Blueprint = {
            name: "Shielded carrier",
            modules: [
                { kind: "core", x: 0, y: 0, length: 6, width: 6 },
                { kind: "pad", x: 13, y: 0, length: 20, width: 20 },
                { kind: "structure", x: -4, y: 0, angle: 0, length: 2, width: 6, thick: true },
                { kind: "tank", x: 0, y: -8, length: 6, width: 10 },
            ],
        };
        const carrier = compileBlueprint(blueprint);
        const run = makeBattle({ seed: 3 }, (ships, world) => {
            const c = ships.spawn(world, { design: carrier, x: 0, y: 0, angle: 0 });
            const f = ships.spawn(world, { design: fighterOf(0.5), x: -60, y: 0, angle: 0 });
            const b = world.bodies.indexOf(ships.body(f));
            const design = ships.currentStructure(f);
            for (let m = 0; m < design.modules.length; m++) ships.fuel.vent(b, m, ships.fuel.held(b, m) * 0.8);
            return { c, f, g: -1 };
        });
        runUntil(run, () => aboard(run, run.f), 90);
        expect(aboard(run, run.f)).toBe(true);
        expect(run.totalContacts).toBe(0);
    });

    it("lifts off at once when given an order", () => {
        const run = scene();
        runUntil(run, () => aboard(run, run.f), 60);
        expect(aboard(run, run.f)).toBe(true);
        run.ships.pushOrder(run.f, run.c, 200, 300, 20, OrderCancelCondition.None);
        for (let s = 0; s < 5; s++) run.step();
        expect(aboard(run, run.f)).toBe(false);
    });

    /** A fighter with a sortie range of 2, aboard and full with nobody about, and then an enemy Corvette `at` reaches off. */
    function sortie(at: number): { run: ReturnType<typeof scene>; aboardWithNobody: boolean } {
        const doctrine = compileBlueprint(DINKY).doctrine;
        const fighter = compileBlueprint({
            ...DINKY,
            doctrine: { ...doctrine, approach: { ...doctrine.approach, refuelBelow: 0.5, sortieRange: 2, dockDanger: 0 } },
        });
        const run = scene({ fighter, alone: true });
        runUntil(run, () => aboard(run, run.f), 60);
        // Long after it is full, with nothing to fight, it is still aboard.
        for (let s = 0; s < 60 * 60; s++) run.step();
        const aboardWithNobody = aboard(run, run.f);
        run.ships.spawn(run.world, { design: compileBlueprint(CORVETTE), x: at * fighter.reach, y: 0, team: 1 });
        runUntil(run, () => !aboard(run, run.f), 5);
        return { run, aboardWithNobody };
    }

    it("waits aboard with nothing to fight, and goes, full, for a target within its sortie range", () => {
        const { run, aboardWithNobody } = sortie(1.5);
        expect(aboardWithNobody).toBe(true);
        expect(aboard(run, run.f)).toBe(false);
        const b = run.world.bodies.indexOf(run.ships.body(run.f));
        expect(run.ships.fuel.pieceRoom(b, run.ships.currentStructure(run.f).cores[0]!)).toBeCloseTo(0, 3);
    });

    it("stays aboard for a target further off than its sortie range", () => {
        const { run } = sortie(3);
        expect(aboard(run, run.f)).toBe(true);
    });

    it("does not land on a pad it does not fit inside", () => {
        const run = scene({ carrier: carrierOf(4) });
        runUntil(run, () => aboard(run, run.f), 60);
        expect(aboard(run, run.f)).toBe(false);
    });

    it("lands by default once down to a quarter of a load, and not before", () => {
        const plain = compileBlueprint({ ...DINKY, doctrine: DEFAULT_DOCTRINE });
        const low = scene({ fighter: plain, spent: 0.8 });
        runUntil(low, () => aboard(low, low.f), 60);
        expect(aboard(low, low.f)).toBe(true);
        const half = scene({ fighter: plain, spent: 0.5 });
        runUntil(half, () => aboard(half, half.f), 60);
        expect(aboard(half, half.f)).toBe(false);
    });

    it("keeps its own doctrine after a carrier has carried it, and comes back again", () => {
        // The carrier never docks itself: a fighter flying on its doctrine would not either.
        const run = scene();
        runUntil(run, () => aboard(run, run.f), 60);
        runUntil(run, () => !aboard(run, run.f), 30);
        expect(aboard(run, run.f)).toBe(false);
        const b = run.world.bodies.indexOf(run.ships.body(run.f));
        const design = run.ships.currentStructure(run.f);
        for (let m = 0; m < design.modules.length; m++) run.ships.fuel.vent(b, m, run.ships.fuel.held(b, m) * 0.8);
        runUntil(run, () => aboard(run, run.f), 60);
        expect(aboard(run, run.f)).toBe(true);
    });

    it("stays out of it with doctrine that never docks", () => {
        const run = scene({ fighter: fighterOf(0) });
        runUntil(run, () => aboard(run, run.f), 60);
        expect(aboard(run, run.f)).toBe(false);
    });

    it("leaves an enemy's pad alone", () => {
        const run = scene({ enemy: true });
        runUntil(run, () => aboard(run, run.f), 60);
        expect(aboard(run, run.f)).toBe(false);
    });

    it("takes no more than the carrier can spare", () => {
        // A carrier that keeps all but a sliver of its fuel for itself.
        const run = scene({ carrier: carrierOf(20, 0.999) });
        const carrierFuel = (): number => run.ships.fuel.left(run.world.bodies.indexOf(run.ships.body(run.c)));
        const reserve = 0.999 * carrierFuel();
        runUntil(run, () => aboard(run, run.f), 60);
        for (let s = 0; s < 600; s++) run.step();
        expect(carrierFuel()).toBeGreaterThanOrEqual(reserve - 1e-6);
    });

    it("shares one pad with another only by taking turns", () => {
        // Fuel enough for the second to wait its turn and still come in.
        const run = scene({ pair: true, spent: 0.7 });
        let both = false;
        const landed = new Set<number>();
        for (let s = 0; s < 90 * 60; s++) {
            run.step();
            for (const i of [run.f, run.g]) if (aboard(run, i)) landed.add(i);
            if (aboard(run, run.f) && aboard(run, run.g)) both = true;
        }
        expect(both).toBe(false);
        expect([...landed].sort()).toEqual([run.f, run.g].sort());
    });

    it("makes for the nearer of two pads that would fill it alike, not across its carrier to the other", () => {
        // Two pads either side; the fighter comes in on the second's side.
        const carrier = compileBlueprint({
            name: "Two-pad carrier",
            modules: [
                { kind: "core", x: 0, y: 0, length: 6, width: 14 },
                { kind: "tank", x: -13, y: 0, length: 20, width: 10 },
                { kind: "pad", x: 0, y: 12, length: 10, width: 10 },
                { kind: "pad", x: 0, y: -12, length: 10, width: 10 },
            ],
        });
        const run = makeBattle({ seed: 3 }, (ships, world) => {
            const c = ships.spawn(world, { design: carrier, x: 0, y: 0, angle: 0 });
            const f = ships.spawn(world, { design: fighterOf(0.5), x: 0, y: -60, angle: 0 });
            const b = world.bodies.indexOf(ships.body(f));
            const design = ships.currentStructure(f);
            for (let m = 0; m < design.modules.length; m++) ships.fuel.vent(b, m, ships.fuel.held(b, m) * 0.8);
            return { c, f, g: -1 };
        });
        runUntil(run, () => aboard(run, run.f), 60);
        expect(aboard(run, run.f)).toBe(true);
        const bodies = run.world.bodies;
        const fb = bodies.indexOf(run.ships.body(run.f));
        const cb = bodies.indexOf(run.ships.body(run.c));
        const angle = bodies.angle[cb]!;
        // Where it sits, across the carrier's own frame: on the second pad's side.
        const across = -(bodies.x[fb]! - bodies.x[cb]!) * Math.sin(angle) + (bodies.y[fb]! - bodies.y[cb]!) * Math.cos(angle);
        expect(across).toBeLessThan(0);
    });
});

/** A carrier whose pad sets out with `fighter` docked on it. */
function laden(pad = 20, fighter: Blueprint = DINKY): Blueprint {
    const blueprint: Blueprint = {
        name: "Carrier",
        modules: [
            { kind: "core", x: 0, y: 0, length: 6, width: 6 },
            { kind: "tank", x: -13, y: 0, length: 20, width: 10 },
            { kind: "pad", x: 3 + pad / 2, y: 0, length: pad, width: pad, craft: fighter.name, docked: true },
        ],
        hangar: { [fighter.name]: fighter },
    };
    return blueprint;
}

describe("a pad set out with a fighter docked on it", () => {
    it("compiles with the fighter aboard, and costs a budget both", () => {
        const design = compileBlueprint(laden());
        expect(design.aboard?.map((a) => a.pad)).toEqual([PAD]);
        const dinky = compileBlueprint(DINKY);
        expect(budgetMass(design)).toBeCloseTo(design.launchMass + dinky.launchMass, 6);
    });

    it("is a problem when the fighter is too big for it, or it is shrunk under one", () => {
        expect(blueprintProblems(laden(4)).some((p) => /too big for this pad/.test(p))).toBe(true);
        const fits = laden();
        const shrunk: Blueprint = {
            ...fits,
            modules: fits.modules.map((m, i) => (i === PAD ? { ...m, length: 4, width: 4, x: 5 } : m)),
        };
        expect(blueprintProblems(fits)).toEqual([]);
        expect(blueprintProblems(shrunk).some((p) => /module 2 — pad: Dinky .* too big/.test(p))).toBe(true);
    });

    it("is a problem when what it names is missing, or not a fighter", () => {
        const missing: Blueprint = { ...laden(), hangar: {} };
        expect(blueprintProblems(missing).some((p) => /no fighter named Dinky/.test(p))).toBe(true);
        expect(blueprintProblems(laden(60, CORVETTE)).some((p) => /is not a fighter/.test(p))).toBe(true);
    });

    it("is set and cleared in the editor, the hangar keeping only what a pad names", () => {
        const bare: Blueprint = { ...laden(), hangar: {} };
        expect(blueprintProblems(bare).some((p) => /no fighter named Dinky/.test(p))).toBe(true);
        const set = dockFighter(bare, [{ index: PAD, copy: 0 }], DINKY)!;
        expect(blueprintProblems(set)).toEqual([]);
        expect(Object.keys(set.hangar ?? {})).toEqual(["Dinky"]);
        const cleared = dockFighter(set, [{ index: PAD, copy: 0 }], null)!;
        expect(cleared.hangar).toBeUndefined();
        expect(compileBlueprint(cleared).aboard).toBeUndefined();
    });

    it("keeps its fighter through a file", () => {
        const back = parseBlueprint(JSON.parse(JSON.stringify(serialiseBlueprint(laden()))));
        expect(back.hangar?.["Dinky"]?.fighter).toBe(true);
        expect(compileBlueprint(back).aboard?.length).toBe(1);
    });

    it("spawns it docked, and it lifts off full and a fighter, touching nothing", () => {
        const run = makeBattle({ seed: 3 }, (ships, world) => {
            const c = ships.spawn(world, { design: compileBlueprint(laden()), x: 0, y: 0, angle: 0.3, vx: 5 });
            ships.spawn(world, { design: QUARRY, x: 1000, y: 0, team: 1 });
            return { c };
        });
        const f = run.c + 1;
        expect(run.ships.parkedCarrier(f)).toBe(run.c);
        for (let s = 0; s < 60 && run.ships.parkedCarrier(f) === run.c; s++) run.step();
        expect(run.ships.body(f)).not.toBe(run.ships.body(run.c));
        expect(run.ships.currentStructure(f).fighter).toBe(true);
        expect(run.ships.teamOf(f)).toBe(run.ships.teamOf(run.c));
        expect(run.totalContacts).toBe(0);
    });
});

describe("a fighter launched from a pad turned across its carrier", () => {
    it("points its icon along its own nose, and has none while it rides the pad", () => {
        const turned: Blueprint = {
            ...laden(),
            modules: laden().modules.map((m, i) => (i === PAD ? { ...m, angle: Math.PI / 2 } : m)),
        };
        const run = makeBattle({ seed: 3 }, (ships, world) => {
            const c = ships.spawn(world, { design: compileBlueprint(turned), x: 0, y: 0, angle: 0.3 });
            ships.spawn(world, { design: QUARRY, x: 1000, y: 0, team: 1 });
            return { c };
        });
        const f = run.c + 1;
        const view = (): ShipView => {
            const snapshot = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams);
            return snapshot.ships.slice(0, snapshot.shipCount).find((v) => v.name === run.ships.nameOf(f))!;
        };
        expect(view().riding).toBe(true);
        for (let s = 0; s < 60 && run.ships.parkedCarrier(f) === run.c; s++) run.step();
        expect(run.ships.body(f)).not.toBe(run.ships.body(run.c));
        const v = view();
        expect(v.riding).toBe(false);
        // The Dinky's gun points along its nose.
        const gun = v.currentStructure.modules.find((m) => m.spec.kind === "hullGun")!;
        expect(Math.cos(v.heading! - (v.angle + gun.angle))).toBeCloseTo(1, 6);
    });
});

describe("a fighter told to ram while it is parked", () => {
    it("stays above the deck until it is clear, so it turns off the pad without touching its carrier", () => {
        // Its nose along the carrier and its target off the bow: it turns over the deck to go.
        const turned: Blueprint = {
            ...laden(),
            modules: laden().modules.map((m, i) => (i === PAD ? { ...m, angle: Math.PI } : m)),
        };
        const run = makeBattle({ seed: 3 }, (ships, world) => {
            const c = ships.spawn(world, { design: compileBlueprint(turned), x: 0, y: 0 });
            const q = ships.spawn(world, { design: QUARRY, x: 1000, y: 0, team: 1 });
            return { c, q };
        });
        const f = run.c + 1;
        give(run, { kind: "order", ships: [f], order: { kind: "ram", target: run.q }, append: false });
        const b = run.world.bodies;
        const contacts = run.collisions.contacts;
        let touched = false;
        for (let s = 0; s < 20 * 60; s++) {
            run.step();
            if (run.ships.parkedCarrier(f) === run.c) {
                expect(run.ships.isCommitted(f)).toBe(false);
                continue;
            }
            const fb = b.indexOf(run.ships.body(f));
            const cb = b.indexOf(run.ships.body(run.c));
            for (let k = 0; k < contacts.count; k++) {
                touched ||= (contacts.a[k] === fb && contacts.b[k] === cb) || (contacts.a[k] === cb && contacts.b[k] === fb);
            }
        }
        expect(touched).toBe(false);
        const fb = b.indexOf(run.ships.body(f));
        const cb = b.indexOf(run.ships.body(run.c));
        expect(Math.hypot(b.x[fb]! - b.x[cb]!, b.y[fb]! - b.y[cb]!)).toBeGreaterThan(100);
    });
});

describe("a pad passing charge", () => {
    /** A fighter that is a core and an empty battery, too small a core to make much. */
    const SPARK: Blueprint = {
        name: "Spark",
        fighter: true,
        modules: [
            { kind: "core", x: 0, y: 0, length: 1, width: 1 },
            { kind: "battery", x: 1, y: 0, length: 1, width: 1, fill: 0 },
        ],
    };

    it("is gone to for charge alone once a fighter's batteries are down to its refuelBelow", () => {
        // A Dinky with a battery where its hold was, setting out a tenth charged and full of fuel.
        const modules = DINKY.modules!.map((m) =>
            (m as { kind?: string }).kind === "hold" ? { ...m, kind: "battery" as const, fill: 0.1 } : m,
        );
        const doctrine = compileBlueprint(DINKY).doctrine;
        const sparky = compileBlueprint({
            ...DINKY,
            modules,
            doctrine: { ...doctrine, approach: { ...doctrine.approach, sortieRange: ANY_RANGE } },
        });
        const battery = sparky.modules.findIndex((m) => m.spec.kind === "battery");
        const run = scene({ fighter: sparky, spent: 0 });
        runUntil(run, () => aboard(run, run.f), 60);
        expect(aboard(run, run.f)).toBe(true);
        runUntil(run, () => !aboard(run, run.f), 30);
        const b = run.world.bodies.indexOf(run.ships.body(run.f));
        expect(run.ships.power.held(b, battery)).toBeCloseTo(sparky.modules[battery]!.stats.charge, -2);
    });

    it("fills a fighter aboard from its carrier, and lets it go once full", () => {
        const run = makeBattle({ seed: 3 }, (ships, world) => ({
            c: ships.spawn(world, { design: compileBlueprint(laden(20, SPARK)), x: 0, y: 0 }),
        }));
        const f = run.c + 1;
        const battery = compileBlueprint(SPARK).modules[1]!.stats.charge;
        expect(battery).toBeGreaterThan(0);
        const held = (): number =>
            run.ships.power.held(run.world.bodies.indexOf(run.ships.body(f)), run.ships.currentStructure(f).modules.length - 1);
        expect(run.ships.parkedCarrier(f)).toBe(run.c);
        for (let s = 0; s < 600 && run.ships.parkedCarrier(f) === run.c; s++) run.step();
        expect(run.ships.body(f)).not.toBe(run.ships.body(run.c));
        expect(held()).toBeCloseTo(battery, 0);
    });
});
