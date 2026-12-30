import { describe, expect, it } from "vitest";
import { lossOf, playScene, shipIn } from "../campaign/scene.js";
import { makeBattle } from "../scenarios/battle.js";
import { cloneBattle } from "../scenarios/clone.js";
import { give } from "../scenarios/commands.js";
import { leap, LEAPING, LEAPT_TO } from "../scenarios/leap.js";
import { LEAPT_FROM } from "../scenarios/prologue.js";
import type { Battle } from "../scenarios/types.js";
import { capture, compileBlueprint, DAMAGE_ENERGY_PER_KG, settleIds, Snapshot, type Blueprint, type ShipView } from "../sim/index.js";
import type { Robot } from "../sim/robots.js";
import { lostFooting } from "../sim/shipLeap.js";
import { breakApart } from "../sim/shipBreakup.js";
import { NO_TARGET } from "../sim/ships.js";
import { merge } from "../sim/shipWeld.js";

const see = (run: Battle): ShipView =>
    shipIn(capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells), LEAPING)!;
const body = (run: Battle, ship: number): number => run.world.bodies.indexOf(run.ships.body(ship));
const companion = (run: Battle): Robot | undefined => run.ships.robots.on(body(run, LEAPING))?.find((r) => r.companion);
const until = (run: Battle, seconds: number, done: () => boolean): boolean => {
    for (let i = 0; i < seconds * 60 && !done(); i++) run.step();
    return done();
};
const recover = (run: Battle): void =>
    give(run, { kind: "order", ships: [LEAPING], order: { kind: "recover", target: NO_TARGET }, append: false });
const destroy = (run: Battle, b: number, m: number): void => {
    run.ships.damage.absorb(b, m, 2 * run.ships.damage.capacityOf(b, m));
};

const BLOCK = { kind: "structure", y: 0, length: 3, width: 3 } as const;
/** The leaping ship with a boom out ahead, wide enough to stand on. */
const BOOMED: Blueprint = settleIds({ ...LEAPT_FROM, modules: [...LEAPT_FROM.modules, { ...BLOCK, x: 3.5 }, { ...BLOCK, x: 6.5 }] });

/** Its companion out on the end of the boom, module `m`, mending it. */
function outOnItsHull(): { run: Battle; m: number } {
    const run = makeBattle({ seed: 5, projectiles: 4, beams: 2 }, (ships, world) => {
        ships.spawn(world, { design: compileBlueprint(BOOMED), x: 0, y: 0, angle: 0, team: 0 });
    });
    const { modules } = run.ships.currentStructure(LEAPING);
    const m = modules.reduce((far, { x }, k) => (x > modules[far]!.x ? k : far), 0);
    run.ships.damage.absorb(body(run, LEAPING), m, 0.6 * modules[m]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
    expect(until(run, 60, () => companion(run)?.stoodOn === m && companion(run)!.path === null)).toBe(true);
    return { run, m };
}

describe("the companion when what it is on goes", () => {
    it("is thrown clear when the part under it is destroyed, and its ship picks it up", () => {
        const { run, m } = outOnItsHull();
        destroy(run, body(run, LEAPING), m);
        run.step();
        run.step();
        expect(companion(run)).toBeUndefined();
        expect(see(run).leap).toMatchObject({ at: "adrift", thrown: true });
        expect(lossOf(see(run))).toBeNull();
        // Off it goes, rather than straight back on.
        for (let i = 0; i < 10 * 60; i++) run.step();
        expect(see(run).leap?.at).toBe("adrift");
        recover(run);
        expect(until(run, 90, () => run.ships.leapers.length === 0)).toBe(true);
        expect(companion(run)).toBeDefined();
        expect(lossOf(see(run))).toBeNull();
    });

    it("is picked up by a ship sent for it at once", () => {
        const { run, m } = outOnItsHull();
        destroy(run, body(run, LEAPING), m);
        run.step();
        run.step();
        recover(run);
        expect(until(run, 60, () => run.ships.leapers.length === 0)).toBe(true);
        expect(companion(run)).toBeDefined();
    });

    it("is thrown off a wreck when the part under it there is destroyed", () => {
        const run = leap();
        expect(until(run, 120, () => (run.ships.leapers[0]?.on ?? -1) === LEAPT_TO && run.ships.leapers[0]!.robot.stoodOn === 1)).toBe(
            true,
        );
        run.step();
        const { robot } = run.ships.leapers[0]!;
        destroy(run, body(run, LEAPT_TO), robot.stoodOn);
        run.step();
        run.step();
        expect(see(run).leap?.at).toBe("adrift");
        expect(lossOf(see(run))).toBeNull();
    });

    describe("on a piece broken off its ship", () => {
        /** Broken off, with the piece given a push out by `away` m/s. */
        const severed = (away = 1): { run: Battle; piece: number } => {
            const { run, m } = outOnItsHull();
            const { bodies } = run.world;
            const design = run.ships.currentStructure(LEAPING);
            const rest = design.modules.map((_, k) => k).filter((k) => k !== m);
            const momentum = (): number =>
                [...Array(bodies.highWater).keys()].reduce(
                    (sum, b) => sum + (bodies.alive[b] === 1 ? bodies.mass[b]! * bodies.vx[b]! : 0),
                    0,
                );
            const was = momentum();
            const mass = bodies.mass[body(run, LEAPING)]!;
            breakApart(run.ships, run.world, LEAPING, design, [rest, [m]]);
            const piece = run.ships.leapers[0]!.on;
            expect(piece).toBeGreaterThan(LEAPING);
            expect(momentum()).toBeCloseTo(was, 3);
            // The companion's own weight has gone with it.
            expect(bodies.mass[body(run, LEAPING)]! + bodies.mass[body(run, piece)]!).toBeCloseTo(mass, 3);
            const b = body(run, piece);
            const far = Math.hypot(bodies.x[b]! - bodies.x[0]!, bodies.y[b]! - bodies.y[0]!);
            bodies.vx[b] = bodies.vx[b]! + (away * (bodies.x[b]! - bodies.x[0]!)) / far;
            bodies.vy[b] = bodies.vy[b]! + (away * (bodies.y[b]! - bodies.y[0]!)) / far;
            return { run, piece };
        };

        it("stays on it, and jumps back once its ship comes close and holds still", () => {
            const { run } = severed();
            for (let i = 0; i < 5; i++) run.step();
            expect(see(run).leap?.at).toBe("stranded");
            expect(lossOf(see(run))).toBeNull();
            recover(run);
            expect(until(run, 180, () => run.ships.leapers.length === 0)).toBe(true);
            expect(companion(run)).toBeDefined();
            run.step();
            expect(see(run).orders).toBeUndefined();
        });

        it("walks home if its ship takes the piece in its claw", () => {
            const { run, piece } = severed(0);
            merge(run.ships, run.world, LEAPING, piece, 0, 0);
            run.step();
            expect(run.ships.leapers).toHaveLength(0);
            expect(companion(run)).toBeDefined();
        });

        it("lets go of one whirling too fast to jump from, to be picked up", () => {
            const { run, piece } = severed(0.3);
            const { bodies } = run.world;
            bodies.angularVel[body(run, piece)] = 6;
            recover(run);
            expect(until(run, 60, () => run.ships.leapers[0]?.adrift === true)).toBe(true);
            const flung = run.ships.leapers[0]!;
            expect(Math.hypot(flung.vx, flung.vy)).toBeGreaterThan(1);
            expect(until(run, 120, () => run.ships.leapers.length === 0)).toBe(true);
            expect(lossOf(see(run))).toBeNull();
        });

        it("goes the same way in a copy", () => {
            const { run } = severed();
            const copy = cloneBattle(run);
            for (let i = 0; i < 600; i++) {
                run.step();
                copy.step();
            }
            expect(copy.ships.leapers[0]?.x).toBe(run.ships.leapers[0]?.x);
            expect(copy.world.bodies.x[0]).toBe(run.world.bodies.x[0]);
        });
    });

    it("is still gone for by a scene playing itself once the step changes", () => {
        const away = { kind: "order", ships: [LEAPING], order: { kind: "waypoint", target: 1 }, append: false } as const;
        const run = playScene(
            {
                player: LEAPING,
                start: () => leap(3, 400),
                steps: [
                    { name: "first", goal: (_, __, spent) => spent > 3 },
                    { name: "second", goal: () => false },
                ],
            },
            3,
            { second: () => [away] },
        );
        for (let i = 0; i < 60; i++) run.step();
        const robots = run.ships.robots.on(body(run, LEAPING))!;
        const at = robots.findIndex((r) => r.companion);
        lostFooting(run.ships, run.world.bodies, body(run, LEAPING), robots, at);
        const orders = (): string[] | undefined => see(run).orders?.map((o) => o.kind);
        expect(until(run, 1, () => orders()?.[0] === "recover")).toBe(true);
        expect(until(run, 5, () => run.playing === 1)).toBe(true);
        expect(see(run).leap?.at).toBe("adrift");
        for (let i = 0; i < 12; i++) run.step();
        expect(orders()).toEqual(["recover"]);
        // Back, it goes on with what that step told it.
        expect(until(run, 120, () => run.ships.leapers.length === 0)).toBe(true);
        for (let i = 0; i < 12; i++) run.step();
        expect(orders()).toEqual(["waypoint"]);
    });

    it("waits rather than step onto a part burning through", () => {
        const { run } = outOnItsHull();
        const robot = companion(run)!;
        const b = body(run, LEAPING);
        give(run, { kind: "job", ships: [LEAPING], on: false });
        expect(until(run, 30, () => robot.path !== null && robot.leg < robot.path.length - 1)).toBe(true);
        const next = robot.path![robot.leg + 1]!;
        const at = robot.along;
        const each = run.ships.damage.capacityOf(b, next) / 100;
        run.ships.damage.absorb(b, next, each);
        run.step();
        const along = robot.along;
        for (let i = 0; i < 20; i++) {
            run.ships.damage.absorb(b, next, each);
            run.step();
        }
        expect(along).toBeGreaterThanOrEqual(at);
        expect(robot.along).toBeCloseTo(along, 6);
        expect(companion(run)).toBeDefined();
    });
});
