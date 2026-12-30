import { beforeAll, describe, expect, it } from "vitest";
import { lossOf, shipIn } from "../campaign/scene.js";
import { cloneBattle } from "../scenarios/clone.js";
import { give, parseLog } from "../scenarios/commands.js";
import { leap, LEAPING, LEAPT_TO } from "../scenarios/leap.js";
import { capture, Snapshot, type ShipView } from "../sim/index.js";
import { NO_TARGET } from "../sim/ships.js";
import { merge } from "../sim/shipWeld.js";
import type { Battle } from "../scenarios/types.js";

/** A round flying straight up the page. */
const ROUND = { width: 0.16, ttl: 5, mass: 5, vx: 0, vy: 1500 };

const see = (run: Battle, ship = LEAPING): ShipView =>
    shipIn(capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells), ship)!;
const kinds = (run: Battle, ship: number): string[] => run.ships.currentStructure(ship).modules.map((m) => m.spec.kind);
const body = (run: Battle, ship: number): number => run.world.bodies.indexOf(run.ships.body(ship));

/** Step until `done`, for `seconds` at the most; says whether it was. */
function until(run: Battle, seconds: number, done: () => boolean): boolean {
    for (let i = 0; i < seconds * 60 && !done(); i++) run.step();
    return done();
}
const flying = (run: Battle) => (): boolean => run.ships.leapers[0]?.on === -1;
const across = (run: Battle) => (): boolean => (run.ships.leapers[0]?.on ?? -1) >= 0;
const home = (run: Battle) => (): boolean => run.ships.leapers.length === 0;

describe("the companion's leap", () => {
    /** On its way out, with the wreck ahead of it. */
    let out: Battle;
    beforeAll(() => {
        out = leap();
        expect(until(out, 90, flying(out))).toBe(true);
    });

    it("lands on the wreck, takes its claw and brings the metal home", () => {
        const run = cloneBattle(out);
        const held = (): number => run.ships.metal.pieceHeld(body(run, LEAPING), 0);
        const before = held();
        expect(until(run, 20, across(run))).toBe(true);
        expect(run.ships.leapers[0]!.on).toBe(LEAPT_TO);
        // Off its ship, it is not lost.
        expect(lossOf(see(run))).toBeNull();
        expect(see(run).leap?.at).toBe("across");
        expect(until(run, 60, home(run))).toBe(true);
        expect(kinds(run, LEAPT_TO)).toEqual(["core", "structure", "engine", "engine"]);
        expect(until(run, 20, () => see(run).berthed!.some((n) => n > 0))).toBe(true);
        for (let i = 0; i < 60; i++) run.step();
        expect(held() - before).toBeGreaterThan(1000);
        expect(see(run).leap).toBeUndefined();
        // Nothing left to go for.
        expect(until(run, 10, flying(run))).toBe(false);
    });

    it("leaps home from whichever side its ship is on, over what is left of the wreck", () => {
        const back = cloneBattle(out);
        expect(until(back, 20, across(back))).toBe(true);
        expect(until(back, 60, () => !kinds(back, LEAPT_TO).includes("claw"))).toBe(true);
        give(back, { kind: "stop", ships: [LEAPING] });
        for (let i = 0; i < 12; i++) {
            const run = cloneBattle(back);
            const { bodies } = run.world;
            const [from, to] = [body(run, LEAPING), body(run, LEAPT_TO)];
            const bearing = (i * Math.PI) / 6;
            for (const b of [from, to]) bodies.vx[b] = bodies.vy[b] = bodies.angularVel[b] = 0;
            bodies.x[from] = bodies.x[to]! + 24 * Math.cos(bearing);
            bodies.y[from] = bodies.y[to]! + 24 * Math.sin(bearing);
            expect(until(run, 40, flying(run)), `from bearing ${i * 30}`).toBe(true);
        }
    });

    it("stays aboard with no job to do, whatever is near", () => {
        const run = leap();
        give(run, { kind: "job", ships: [LEAPING], on: true });
        expect(until(run, 60, flying(run))).toBe(false);
        expect(see(run).leap).toBeUndefined();
    });

    it("asks for its ship to be closer, or slower, and stays until it is", () => {
        const run = leap(1, 60);
        give(run, { kind: "stop", ships: [LEAPING] });
        expect(until(run, 20, () => see(run).leap?.asks === "closer")).toBe(true);
        expect(until(run, 20, flying(run))).toBe(false);
        const { bodies } = run.world;
        bodies.x[body(run, LEAPING)] = bodies.x[body(run, LEAPT_TO)]! - 18;
        bodies.vy[body(run, LEAPT_TO)] = 1.5;
        run.step();
        expect(see(run).leap?.asks).toBe("slower");
        bodies.vy[body(run, LEAPT_TO)] = 0;
        expect(until(run, 20, flying(run))).toBe(true);
    });

    it("pushes what it leaves back, and what it lands on along", () => {
        const run = cloneBattle(out);
        const { bodies } = run.world;
        const leaper = run.ships.leapers[0]!;
        const { kg } = leaper;
        const b = body(run, LEAPT_TO);
        expect(leaper.vx * (bodies.x[b]! - leaper.x)).toBeGreaterThan(0);
        const mass = bodies.mass[b]! + run.ships.damage.shedMass(b);
        expect(until(run, 20, () => leaper.over >= 0)).toBe(true);
        // Out of its ship's exhaust, which reaches the wreck too.
        const home = body(run, LEAPING);
        bodies.x[home] = bodies.x[home]! - 1000;
        const momentum = (): number => bodies.mass[b]! * bodies.vx[b]! + (leaper.over >= 0 ? kg * leaper.vx : 0);
        const was = momentum();
        const slow = bodies.vx[b]!;
        expect(until(run, 20, across(run))).toBe(true);
        // Less what its feet scraped off it.
        expect(bodies.mass[b]).toBeCloseTo(mass + kg - run.ships.damage.shedMass(b), 6);
        expect(Math.abs(bodies.vx[b]! - slow)).toBeGreaterThan(0.01);
        expect(momentum()).toBeCloseTo(was, 0);
    });

    // Thrown off its line by an angle, and its ship sent for it after a while adrift: some lie across the ship's bow,
    // where it has to turn to stop its drift or it circles for ever.
    it.each([
        [0.3, 0],
        [-0.9, 20],
        [1.6, 5],
        [2.6, 20],
    ])("drifts if it misses, thrown off by %f rad, and is fetched when its ship is sent for it %i s later", (off, wait) => {
        const run = cloneBattle(out);
        const lost = run.ships.leapers[0]!;
        const { vx, vy } = lost;
        lost.vx = vx * Math.cos(off) - vy * Math.sin(off);
        lost.vy = vx * Math.sin(off) + vy * Math.cos(off);
        expect(until(run, 60, () => lost.adrift)).toBe(true);
        for (let i = 0; i < wait * 60; i++) run.step();
        expect(see(run).leap?.at).toBe("adrift");
        expect(lossOf(see(run))).toBeNull();
        give(run, { kind: "order", ships: [LEAPING], order: { kind: "recover", target: NO_TARGET }, append: false });
        expect(see(run).orders?.map((o) => o.kind)).toEqual(["recover"]);
        expect(until(run, 60, home(run))).toBe(true);
        run.step();
        expect(see(run).orders).toBeUndefined();
        expect(lossOf(see(run))).toBeNull();
    });

    it("is destroyed by a round in open space, and with it the scene's companion", () => {
        const run = cloneBattle(out);
        // Clear of both hulls.
        for (let i = 0; i < 150; i++) run.step();
        const { x, y } = run.ships.leapers[0]!;
        run.projectiles.spawn({ ...ROUND, x: x + 1, y: y - 20 });
        run.step();
        expect(run.ships.leapers).toHaveLength(1);
        run.projectiles.spawn({ ...ROUND, x: run.ships.leapers[0]!.x, y: y - 20 });
        run.step();
        expect(run.ships.leapers).toHaveLength(0);
        expect(lossOf(see(run))).toBe("companion");
    });

    describe("close to the wreck", () => {
        /** Fire at the companion from `back` metres off, on the wreck's side of it if negative, and say whether it lives. */
        const survives = (back: number, muzzle: number, mass: number): boolean => {
            const run = cloneBattle(out);
            const { bodies } = run.world;
            const b = body(run, LEAPT_TO);
            const off = (): number => {
                const { x, y } = run.ships.leapers[0]!;
                return Math.hypot(bodies.x[b]! - x, bodies.y[b]! - y);
            };
            expect(until(run, 20, () => off() < 5)).toBe(true);
            const { x, y } = run.ships.leapers[0]!;
            const ux = (bodies.x[b]! - x) / off();
            const uy = (bodies.y[b]! - y) / off();
            const speed = muzzle * Math.sign(back);
            run.projectiles.spawn({ ...ROUND, mass, x: x - ux * back, y: y - uy * back, vx: ux * speed, vy: uy * speed });
            for (let i = 0; i < 6; i++) run.step();
            expect(run.totalProjectileHits).toBeGreaterThan(0);
            return run.ships.leapers.length > 0;
        };

        it("is destroyed by a round that goes on into the hull behind it, wherever in a step that falls", () => {
            for (let i = 0; i < 12; i++) expect(survives(8, 300 + i * 110, 5)).toBe(false);
        });

        it("is covered by a hull that stops the round first", () => {
            for (let i = 0; i < 12; i++) expect(survives(-12, 300 + i * 110, 0.02)).toBe(true);
        });
    });

    it("walks home if its ship takes hold of what it is on", () => {
        const run = cloneBattle(out);
        expect(until(run, 20, across(run))).toBe(true);
        merge(run.ships, run.world, LEAPING, LEAPT_TO, 0, 0);
        run.step();
        expect(home(run)()).toBe(true);
        expect(until(run, 60, () => see(run).berthed!.some((n) => n > 0))).toBe(true);
    });

    it("is read back from a log", () => {
        const log = [
            { step: 0, command: { kind: "job", ships: [0], on: true, fetch: { from: 1, kind: "claw" } } },
            { step: 1, command: { kind: "order", ships: [0], order: { kind: "recover", target: -1 }, append: false } },
        ];
        expect(parseLog(log)).toEqual(log);
        expect(() => parseLog([{ step: 0, command: { kind: "job", ships: [0], on: true, fetch: { from: "x" } } }])).toThrow(/fetch/);
    });
});
