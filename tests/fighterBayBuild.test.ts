import { describe, expect, it } from "vitest";
import {
    bayHandling,
    billOf,
    budgetMass,
    catapultCharge,
    catapultRecharge,
    catapultSpeed,
    compileBlueprint,
    footprintOf,
    type Blueprint,
    type ShipDesign,
} from "../sim/index.js";
import { makeBattle } from "../scenarios/battle.js";
import { DINKY } from "../scenarios/blueprints.js";
import { fielded } from "../sim/shipBay.js";
import { capture, Snapshot } from "../sim/snapshot.js";
import { ANY_RANGE, QUARRY } from "./fixtures/quarry.js";

/** A fighter bay setting out with fighters stowed, and building the ones it keeps (SCS-330). */

const BAY = 3;

/** A core, a big tank and hold, and a bay on its bow with two slots for Dinkies, so its mass does not change with what it sets out with. */
function carrierOf(docked: number, keep: number): ShipDesign {
    const doctrine = compileBlueprint(DINKY).doctrine;
    const dinky: Blueprint = { ...DINKY, doctrine: { ...doctrine, approach: { ...doctrine.approach, sortieRange: ANY_RANGE } } };
    return compileBlueprint({
        name: "Carrier",
        modules: [
            { kind: "core", x: 0, y: 0, length: 6, width: 6 },
            { kind: "tank", x: -13, y: 0, length: 20, width: 10 },
            { kind: "hold", x: -13, y: 8, length: 20, width: 6 },
            { kind: "fighterBay", x: 3 + 7, y: 0, angle: 0, length: 14, width: 6, craft: DINKY.name, docked, keep, slots: 2 },
        ],
        hangar: { [DINKY.name]: dinky },
    });
}

function scene(docked: number, keep: number, alone = false) {
    return makeBattle({ seed: 5 }, (ships, world) => {
        const c = ships.spawn(world, { design: carrierOf(docked, keep), x: 0, y: 0, angle: 0.3 });
        if (!alone) ships.spawn(world, { design: QUARRY, x: 0, y: 5000, team: 1 });
        return { c };
    });
}

type Run = ReturnType<typeof scene>;
const stowed = (run: Run): number => run.ships.stowed[run.c]?.length ?? 0;
const flying = (run: Run): number => {
    let n = 0;
    for (let i = run.c + 1; i < run.ships.alive.length; i++) if (run.ships.alive[i] === 1 && run.ships.home[i] === run.c) n++;
    return n;
};
function runUntil(run: Run, done: () => boolean, seconds: number): void {
    for (let s = 0; s < seconds * 60 && !done(); s++) run.step();
}

describe("a fighter bay", () => {
    it("sets out with fighters stowed, whole and full, weighing on its carrier", () => {
        const empty = makeBattle({ seed: 5 }, (ships, world) => ({ c: ships.spawn(world, { design: carrierOf(0, 0) }) }));
        const run = scene(2, 0, true);
        expect(stowed(run)).toBe(2);
        const mass = (r: { world: Run["world"]; ships: Run["ships"]; c: number }): number =>
            r.world.bodies.mass[r.world.bodies.indexOf(r.ships.body(r.c))]!;
        const dinky = compileBlueprint(DINKY);
        expect(mass(run) - mass(empty)).toBeCloseTo(2 * dinky.mass, -2);
        for (const record of run.ships.stowed[run.c]!) expect(record.work).toBe(0);
    });

    it("lets them out one at a time once there is a fight to go to", () => {
        const run = scene(2, 0);
        runUntil(run, () => flying(run) === 2, 30);
        expect(flying(run)).toBe(2);
        expect(stowed(run)).toBe(0);
    });

    it("lets each drift clear with its engines off while they would burn the carrier, and the next out only after", () => {
        const run = scene(2, 0);
        runUntil(run, () => flying(run) === 1, 30);
        let first = run.c + 1;
        while (run.ships.alive[first] !== 1 || run.ships.home[first] !== run.c) first++;
        expect(run.ships.clearing[first]).toBe(run.c);
        // The next waits while the first is still drifting clear.
        while (run.ships.clearing[first] === run.c) {
            expect(flying(run)).toBe(1);
            run.step();
        }
        runUntil(run, () => flying(run) === 2, 30);
        expect(flying(run)).toBe(2);
    });

    it("keeps a fighter's engines off while its catapult carries it out across its carrier's middle", () => {
        // A bay beside the core, its door aft and its catapult the whole bay, so a fighter starts ahead of the middle.
        const doctrine = compileBlueprint(DINKY).doctrine;
        const dinky: Blueprint = { ...DINKY, doctrine: { ...doctrine, approach: { ...doctrine.approach, sortieRange: ANY_RANGE } } };
        const design = compileBlueprint({
            name: "Carrier",
            modules: [
                { kind: "core", x: 0, y: 0, length: 6, width: 6 },
                { kind: "fighterBay", x: 0, y: 6, angle: Math.PI, length: 14, width: 6, craft: DINKY.name, docked: 1, catapult: 1 },
            ],
            hangar: { [DINKY.name]: dinky },
        });
        const run = makeBattle({ seed: 5 }, (ships, world) => {
            const c = ships.spawn(world, { design, x: 0, y: 0 });
            ships.spawn(world, { design: QUARRY, x: 0, y: 5000, team: 1 });
            return { c };
        });
        let carried = 0;
        for (let s = 0; s < 30 * 60 && !(carried > 0 && flying(run) > 0 && run.ships.leavingBay[run.c + 2]! < 0); s++) {
            run.step();
            for (let f = run.c + 1; f < run.ships.alive.length; f++) {
                if (run.ships.alive[f] !== 1 || run.ships.leavingBay[f]! < 0) continue;
                carried++;
                expect(run.ships.clearing[f]).toBe(run.c);
            }
        }
        expect(carried).toBeGreaterThan(10);
    });

    it("lets the next out no sooner than its catapult charges up again and the next is brought onto it", () => {
        const run = scene(2, 0);
        const launchedAt: number[] = [];
        for (let s = 0; s < 60 * 60 && launchedAt.length < 2; s++) {
            const before = flying(run);
            run.step();
            if (flying(run) > before) launchedAt.push(run.world.tick);
        }
        expect(launchedAt.length).toBe(2);
        const order = carrierOf(2, 0).bays![0]!;
        const spec = carrierOf(2, 0).modules[BAY]!.spec;
        const speed = catapultSpeed(order.layout.force, order.layout.stroke, order.design.launchMass);
        const wait = Math.max(
            bayHandling(footprintOf(order.design), spec),
            catapultRecharge(order.layout, catapultCharge(order.design.launchMass, speed)),
        );
        expect(wait).toBeGreaterThan(1);
        expect((launchedAt[1]! - launchedAt[0]!) * run.world.dt).toBeGreaterThanOrEqual(wait - 2 * run.world.dt);
    });

    it("is counted in the budget with what it sets out with", () => {
        const dinky = compileBlueprint(DINKY);
        expect(budgetMass(carrierOf(2, 0)) - budgetMass(carrierOf(0, 0))).toBeCloseTo(2 * dinky.launchMass, 6);
        expect(billOf(carrierOf(2, 0)).metal).toBeGreaterThan(billOf(carrierOf(0, 0)).metal);
        // Nothing builds them before the battle, so their build time is the carrier's.
        expect(billOf(carrierOf(2, 0)).build - billOf(carrierOf(0, 0)).build).toBeCloseTo(2 * billOf(compileBlueprint(DINKY)).build, 6);
    });

    it("builds the fighters it keeps, one at a time, from its carrier's metal", () => {
        const run = scene(0, 2, true);
        run.step();
        expect(stowed(run)).toBe(1);
        expect(run.ships.stowed[run.c]![0]!.building).toBe(true);
        runUntil(run, () => fielded(run.ships, run.c, BAY) === 2 && run.ships.stowed[run.c]!.every((r) => !r.building), 600);
        expect(fielded(run.ships, run.c, BAY)).toBe(2);
        expect(stowed(run)).toBe(2);
        expect(run.ships.stowed[run.c]!.every((r) => r.work === 0)).toBe(true);
    });

    it("keeps one it is building that runs out of metal until it is built, however much there is to fight", () => {
        const run = scene(0, 1);
        run.step();
        // Half built, then no more metal.
        const owed = run.ships.stowed[run.c]![0]!.work;
        runUntil(run, () => run.ships.stowed[run.c]![0]!.work < owed / 2, 600);
        const cb = run.world.bodies.indexOf(run.ships.body(run.c));
        const carrier = run.ships.currentStructure(run.c);
        for (let m = 0; m < carrier.modules.length; m++) run.ships.metal.setHeld(cb, m, 0);
        runUntil(run, () => run.ships.stowed[run.c]![0]?.stalled === true, 30);
        expect(run.ships.stowed[run.c]![0]!.stalled).toBe(true);
        runUntil(run, () => flying(run) > 0, 30);
        expect(flying(run)).toBe(0);
        expect(stowed(run)).toBe(1);
    });

    it("shows how many it holds and has stowed", () => {
        const run = scene(2, 0, true);
        const snapshot = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams);
        const view = snapshot.ships.find((ship) => ship.ship === run.c)!;
        expect(view.bayStowed?.[BAY]).toBe(2);
        expect(view.bayHolds?.[BAY]).toBeGreaterThanOrEqual(2);
    });

    it("brings nothing stowed when it is made or let out in the battle", () => {
        const run = makeBattle({ seed: 5 }, (ships, world) => ({ c: ships.spawn(world, { design: carrierOf(2, 0), madeInBattle: true }) }));
        expect(run.ships.stowed[run.c]?.length ?? 0).toBe(0);
    });
});
