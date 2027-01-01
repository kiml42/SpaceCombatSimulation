import { describe, expect, it } from "vitest";
import {
    asteroidBlueprint,
    compileBlueprint,
    DAMAGE_ENERGY_PER_KG,
    NEUTRAL_TEAM,
    parseBlueprint,
    serialiseBlueprint,
    type Blueprint,
    type ModuleSpec,
} from "../sim/index.js";
import { Rng } from "../sim/rng.js";
import { clawArrival, workingClaw } from "../sim/shipClaw.js";
import { makeBattle } from "../scenarios/battle.js";
import { CORVETTE, REPLICATOR, SCAVENGER } from "../scenarios/blueprints.js";
import { give } from "../scenarios/commands.js";
import { CLAWED, GUN_WRECK, HEAVY_RAIDER } from "../scenarios/prologue.js";
import { SPINNING_WRECKS, spinningWreck } from "../scenarios/spinningWreck.js";

/** Claw ships coming in square to what they grip, and building only anchored. */

type Placed = Blueprint["modules"][number];

/** The Replicator with `change` made to every module it places, in its assemblies as well as at the top. */
function changed(change: (m: Placed) => Placed): Blueprint {
    const assemblies: Record<string, NonNullable<Blueprint["assemblies"]>[string]> = {};
    for (const [name, assembly] of Object.entries(REPLICATOR.assemblies ?? {})) {
        assemblies[name] = { ...assembly, modules: assembly.modules.map(change) };
    }
    return { ...REPLICATOR, assemblies, modules: REPLICATOR.modules.map(change) };
}

/** Every module spec a blueprint places, in its assemblies as well as at the top. */
function specsOf(blueprint: Blueprint): Placed[] {
    return [...blueprint.modules, ...Object.values(blueprint.assemblies ?? {}).flatMap((a) => a.modules)];
}

/** The Replicator with its slipway set to build only anchored or not. */
function replicator(buildAnchored: boolean): Blueprint {
    return changed((m) => {
        if (!("kind" in m) || m.kind !== "slipway") return m;
        const { buildAnchored: _, ...rest } = m;
        return buildAnchored ? { ...rest, buildAnchored } : rest;
    });
}

/** A still rock, and a Replicator `x` out from it, facing it. */
function atRock(design: Blueprint, x = 600) {
    return makeBattle({ seed: 7 }, (ships, world) => {
        const rock = asteroidBlueprint("Rock", { radius: 250, kernel: true, ore: 0.35, ice: 0.25, corners: 10, rings: 3 }, new Rng(5));
        const a = ships.spawn(world, { design: compileBlueprint(rock), x: 0, y: 0, team: NEUTRAL_TEAM });
        const m = ships.spawn(world, { design: compileBlueprint(design), x, y: 120, angle: 2.5, team: 0 });
        return { a, m };
    });
}

/** Whether any ship is being printed on a slipway. */
function printing(run: ReturnType<typeof atRock>): boolean {
    for (let i = 0; i < run.ships.highWater; i++) if (run.ships.isAlive(i) && run.ships.isPrinting(i)) return true;
    return false;
}

describe("a slipway that builds only anchored", () => {
    it("builds nothing while its ship flies free, where one that builds anywhere starts at once", () => {
        const free = (anchored: boolean) => {
            const run = makeBattle({ seed: 7 }, (ships, world) => ({
                m: ships.spawn(world, { design: compileBlueprint(replicator(anchored)), x: 0, y: 0, team: 0 }),
            }));
            for (let t = 0; t < 60 * 60; t++) run.step();
            for (let i = 0; i < run.ships.highWater; i++) if (run.ships.isAlive(i) && run.ships.isPrinting(i)) return true;
            return false;
        };
        expect(free(false)).toBe(true);
        expect(free(true)).toBe(false);
    });

    it("sends a ship with nothing to mine to anchor, square to the rock and whole, and builds held", () => {
        const run = atRock(replicator(true));
        const moored = () => run.ships.isMoored(run.m) && run.ships.parkedCarrier(run.m) === run.a;
        for (let t = 0; t < 180 * 60 && !moored(); t++) run.step();
        expect(moored()).toBe(true);
        // Every one of its modules, its claws included, still on it.
        expect(run.ships.currentStructure(run.m).modules.length).toBe(compileBlueprint(REPLICATOR).modules.length);
        for (let s = 0; s < 120 * 60 && !printing(run); s++) run.step();
        expect(printing(run)).toBe(true);
        // Its claw holds on while it builds.
        for (let s = 0; s < 60 * 60; s++) run.step();
        expect(moored()).toBe(true);
    });

    it("keeps whether it builds only anchored in a file", () => {
        const raw = serialiseBlueprint(replicator(true));
        const back = parseBlueprint(JSON.parse(JSON.stringify(raw)));
        expect((specsOf(back).find((m) => "kind" in m && m.kind === "slipway") as ModuleSpec).buildAnchored).toBe(true);
    });
});

describe("a claw ship closing on a source", () => {
    it("takes hold of a wreck turning slowly, on its first run in", () => {
        const run = makeBattle({ seed: 3 }, (ships, world) => {
            const s = ships.spawn(world, { design: compileBlueprint(SCAVENGER), x: -300, y: 0, angle: 0 });
            ships.fuel.vent(world.bodies.indexOf(ships.body(s)), 1, 15_000);
            const corvette = compileBlueprint(CORVETTE);
            const w = ships.spawn(world, { design: corvette, x: 0, y: 0, angle: 1, angularVel: 0.05, team: 1 });
            const body = world.bodies.indexOf(ships.body(w));
            for (const core of corvette.cores)
                ships.damage.absorb(body, core, corvette.modules[core]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
            return { s, w };
        });
        for (let t = 0; t < 120 * 60 && run.ships.body(run.s) !== run.ships.body(run.w); t++) run.step();
        expect(run.ships.body(run.s)).toBe(run.ships.body(run.w));
        expect(run.ships.hasControl(run.s)).toBe(true);
    });

    /** The Spinning Wreck scene's `name`, run for 90 s: how many of its ships took hold with their claws, how many were welded on some other way, and the share of all their and their wrecks' dry mass still on them. */
    function caughtOf(name: string): { caught: number; welded: number; kept: number } {
        const run = spinningWreck(
            7,
            SPINNING_WRECKS.find((trial) => trial.name === name),
        );
        const { bodies } = run.world;
        const bodyOf = (ship: number): number => bodies.indexOf(run.ships.body(ship));
        const dry = (b: number): number => bodies.mass[b]! - run.ships.fuel.left(b);
        let out = 0;
        for (const ship of [...run.catchers, ...run.wrecks]) out += dry(bodyOf(ship));
        const held = new Map<number, number>();
        let welded = 0;
        for (let t = 0; t < 90 * 60; t++) {
            run.step();
            run.catchers.forEach((ship, k) => {
                const b = bodyOf(ship);
                if (held.has(k) || b < 0 || b !== bodyOf(run.wrecks[k]!)) return;
                held.set(k, dry(b));
                if (!run.ships.hullDesign[b]!.seams!.some((seam) => seam.dock === "claw")) welded++;
            });
        }
        let kept = 0;
        run.catchers.forEach((ship, k) => (kept += held.get(k) ?? dry(bodyOf(ship)) + dry(bodyOf(run.wrecks[k]!))));
        return { caught: held.size - welded, welded, kept: kept / out };
    }

    it("goes round to a face with a clear way in, rather than flying its hull into a gun beside a nearer one", () => {
        expect(caughtOf("Prologue ship, gun wreck still").kept).toBeGreaterThan(0.97);
    });

    it("settles at its gate and goes in on a turning wreck, rather than circling the gate", () => {
        expect(caughtOf("Scavenger, Corvette at 0.3 rad/s").caught).toBeGreaterThanOrEqual(7);
    });

    it("takes a wreck only by its claw, however torn the edges it knocks against", () => {
        expect(caughtOf("Prologue ship, raider at 0.3 rad/s").welded).toBe(0);
    });

    it("with nothing to push sideways with, turns to burn off its way across and goes straight in", () => {
        expect(caughtOf("No sideways engines, gun wreck still").caught).toBeGreaterThanOrEqual(6);
    });

    it("brings its claw to a small wreck, not its middle, with the claw off to one side", () => {
        expect(caughtOf("Off-centre claw, raider's core still").caught).toBe(8);
    });

    it("with nothing to push it on towards its claw, turns to burn up to speed, and back to take hold", () => {
        const [core, claw] = ["core", "claw"].map((kind) => CLAWED.modules.find((m) => "kind" in m && m.kind === kind)!);
        const engine = (x: number, y: number, angle: number): ModuleSpec => ({
            kind: "engine",
            x,
            y,
            angle,
            length: 0.5,
            width: 0.5,
            nozzle: 0.5,
        });
        const design: Blueprint = {
            ...CLAWED,
            modules: [
                core!,
                { ...claw!, y: 1.25 },
                engine(-1.75, 2.25, Math.PI / 2),
                engine(-1.25, 2.25, Math.PI / 2),
                engine(0.75, 2.25, Math.PI / 2),
                engine(2.25, 0.25, 0),
                engine(-1.5, -2.25, -Math.PI / 2),
            ],
        };
        const caught = [0.5, 2, 3.5, 5].filter((angle) => {
            const run = makeBattle({ seed: 1 }, (ships, world) => {
                const wreck = compileBlueprint(GUN_WRECK);
                const w = ships.spawn(world, { design: wreck, x: 0, y: 0, angle: 2, team: 1 });
                for (const c of wreck.cores)
                    ships.damage.absorb(world.bodies.indexOf(ships.body(w)), c, wreck.modules[c]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
                return { w, s: ships.spawn(world, { design: compileBlueprint(design), x: -200, y: 200, angle, team: 0 }) };
            });
            give(run, { kind: "order", ships: [run.s], order: { kind: "scavenge", target: run.w }, append: false });
            for (let t = 0; t < 120 * 60 && run.ships.body(run.s) !== run.ships.body(run.w); t++) run.step();
            return run.ships.body(run.s) === run.ships.body(run.w);
        });
        expect(caught.length).toBeGreaterThanOrEqual(3);
    });

    it("lets its claw finish going in to an armed raider out of fuel, rather than backing off as it touches", () => {
        const engine = (x: number, y: number, angle: number): ModuleSpec => ({
            kind: "engine",
            x,
            y,
            angle,
            length: 0.5,
            width: 0.5,
            nozzle: 0.5,
        });
        const core = CLAWED.modules.find((m) => "kind" in m && m.kind === "core")!;
        const design: Blueprint = {
            ...CLAWED,
            modules: [
                { ...core, fill: 0.6 } as Placed,
                { kind: "claw", x: 2.25, y: 1.25, angle: 0, length: 0.5, width: 1 },
                ...[-0.25, -1.75].map((y) => engine(2.25, y, 0)),
                ...[1.75, -1.75].map((y) => engine(-2.25, y, Math.PI)),
                ...[1.25, -1.25].flatMap((x) => [engine(x, 2.25, Math.PI / 2), engine(x, -2.25, -Math.PI / 2)]),
            ],
        };
        const took = [1, 2, 3, 4, 5].map((seed) => {
            const run = makeBattle({ seed }, (ships, world) => {
                const raider = ships.spawn(world, { design: compileBlueprint(HEAVY_RAIDER), x: 0, y: 0, angle: 2, team: 1 });
                ships.fuel.vent(world.bodies.indexOf(ships.body(raider)), 0, 1e9);
                return { raider, s: ships.spawn(world, { design: compileBlueprint(design), x: -200, y: 30, angle: 0, team: 0 }) };
            });
            for (let t = 0; t < 5; t++) run.step();
            give(run, { kind: "order", ships: [run.s], order: { kind: "scavenge", target: run.raider }, append: false });
            while (run.world.tick < 120 * 60 && run.ships.body(run.s) !== run.ships.body(run.raider)) run.step();
            return Math.round(run.world.tick / 60);
        });
        expect(Math.max(...took), took.join()).toBeLessThan(70);
    });

    it("shows where it will meet a turning wreck's face, not where that is now", () => {
        const run = spinningWreck(
            7,
            SPINNING_WRECKS.find((trial) => trial.name === "Prologue ship, Corvette at 0.1 rad/s"),
        );
        const ship = run.catchers[0]!;
        while (run.world.tick < 18 * 60) run.step();
        const module = run.ships.gripModule[ship];
        const [x, y] = [run.ships.destX[ship]!, run.ships.destY[ship]!];
        // The face itself goes some 8 m round in this time.
        while (run.world.tick < 24 * 60) run.step();
        expect(run.ships.gripModule[ship]).toBe(module);
        expect(Math.hypot(run.ships.destX[ship]! - x, run.ships.destY[ship]! - y)).toBeLessThan(2);
    });

    it("brings a heavy ship in slower than a light one, so its claw is not driven home and torn off", () => {
        const speed = (design: Blueprint) => {
            const run = atRock(design, 400);
            const b = run.world.bodies.indexOf(run.ships.body(run.m));
            return clawArrival(run.ships, run.world.bodies, run.m, b, workingClaw(run.ships, run.m, b));
        };
        // The same hull, its holds full and all but empty, on arms short enough to be what limits it.
        const loaded = (fill: number): Blueprint =>
            changed((m) => {
                if (!("kind" in m)) return m;
                return m.kind === "hold" ? { ...m, fill } : m.kind === "claw" ? { ...m, reach: 0.3 } : m;
            });
        expect(speed(loaded(1))).toBeLessThan(speed(loaded(0.1)));
        // The Scavenger is light enough for its arms to stop it from either speed: slower with engines to brake and to push sideways on.
        const without = (lost: (angle: number) => boolean): Blueprint => ({
            ...SCAVENGER,
            modules: SCAVENGER.modules.filter((m) => !("kind" in m && m.kind === "engine" && lost(m.angle ?? 0))),
        });
        expect(speed(SCAVENGER)).toBeCloseTo(1.5, 6);
        expect(speed(without((angle) => Math.cos(angle) > 0.5))).toBeCloseTo(2.5, 6);
        expect(speed(without((angle) => Math.abs(Math.sin(angle)) > 0.5))).toBeCloseTo(2.5, 6);
    });

    it("touches down no faster than it planned to, rather than lagging its stopping curve, and holds on first time", () => {
        const run = atRock(REPLICATOR);
        const bodies = run.world.bodies;
        const b = bodies.indexOf(run.ships.body(run.m));
        const arrival = clawArrival(run.ships, bodies, run.m, b, workingClaw(run.ships, run.m, b));
        // How fast it was closing when it first touched.
        let touched = -1;
        const weld = run.ships.weld.bind(run.ships);
        run.ships.weld = (world, contacts) => {
            const mine = world.bodies.indexOf(run.ships.body(run.m));
            for (let k = 0; k < contacts.count && touched < 0; k++) {
                if (contacts.a[k] === mine || contacts.b[k] === mine) touched = contacts.closing[k]!;
            }
            return weld(world, contacts);
        };
        for (let t = 0; t < 120 * 60 && !run.ships.isMoored(run.m); t++) run.step();
        expect(run.ships.isMoored(run.m)).toBe(true);
        // It had run in at twice this.
        expect(touched).toBeGreaterThan(0);
        expect(touched).toBeLessThan(1.2 * arrival);
        expect(run.ships.currentStructure(run.m).modules.length).toBe(compileBlueprint(REPLICATOR).modules.length);
    });

    it("grips clear of a hulk lying in its way in, as its keeping clear of the hulk would otherwise turn it off every time", () => {
        // A claw broken off, its core gone.
        const piece: Blueprint = {
            name: "Piece",
            modules: [
                { kind: "core", x: -1, y: 0, length: 1, width: 2 },
                { kind: "claw", x: 0, y: 0, length: 1, width: 2, reach: 1.5 },
            ],
        };
        const run = atRock(REPLICATOR);
        const ships = run.ships as unknown as {
            gripModule: number[];
            gripX: number[];
            gripY: number[];
            gripNx: number[];
            gripNy: number[];
        };
        while (ships.gripModule[run.m]! < 0) run.step();
        // Lying 30 m out from where it first means to grip.
        const x = ships.gripX[run.m]! + 30 * ships.gripNx[run.m]!;
        const y = ships.gripY[run.m]! + 30 * ships.gripNy[run.m]!;
        const h = run.ships.spawn(run.world, { design: compileBlueprint(piece), x, y, team: 0 });
        run.ships.damage.absorb(
            run.world.bodies.indexOf(run.ships.body(h)),
            0,
            compileBlueprint(piece).modules[0]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG,
        );
        expect(run.ships.hasControl(h)).toBe(false);
        for (let t = 0; t < 120 * 60 && !run.ships.isMoored(run.m); t++) run.step();
        expect(run.ships.isMoored(run.m)).toBe(true);
        const bodies = run.world.bodies;
        const at = (i: number) => bodies.indexOf(run.ships.body(i));
        expect(Math.hypot(bodies.x[at(h)]! - bodies.x[at(run.m)]!, bodies.y[at(h)]! - bodies.y[at(run.m)]!)).toBeGreaterThan(100);
    });
});
