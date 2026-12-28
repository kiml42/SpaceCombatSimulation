import { describe, expect, it } from "vitest";
import { makeBattle } from "../scenarios/battle.js";
import { BEAM_CARRIER, CORVETTE, GUNSHIP, GUN_PLATFORM, RAIL_GUNSHIP, REPLICATOR, X_WING } from "../scenarios/blueprints.js";
import { beamCarrier } from "../scenarios/beamCarrier.js";
import { cloneBattle } from "../scenarios/clone.js";
import { NO_TARGET } from "../sim/ships.js";
import { give, parseLog, type Command } from "../scenarios/commands.js";
import { duel } from "../scenarios/duel.js";
import { hooked } from "../scenarios/hooked.js";
import { mining } from "../scenarios/mining.js";
import { probe, probeDuel, PROBE_STOP, ProbeCast } from "../scenarios/probe.js";
import type { Battle } from "../scenarios/types.js";
import { checksumWorld } from "../sim/checksum.js";
import { capture, compileBlueprint, PROBE_RADIUS, ProbeState, Snapshot, type Blueprint, type ModuleSpec } from "../sim/index.js";
import { snapshotIn } from "../render/frame.js";
import { JUMP_FLASH, jumpFlash, pushGlow } from "../render/probe.js";
import { SPARES_NONE } from "../sim/projectiles.js";
import { steadyHeight } from "../sim/probe.js";
import { moduleOutline } from "../sim/modules.js";
import type { Leaper } from "../sim/shipLeap.js";

const run = (battle: Battle, steps: number): void => {
    for (let n = 0; n < steps; n++) battle.step();
};
const visit = (over: Partial<Extract<Command, { kind: "probe" }>> = {}): Command => ({
    kind: "probe",
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    radius: 100,
    comesIn: 1,
    stays: 1,
    ...over,
});

/** How far the nearest and furthest corners of every module of every ship are from the middle of the probe's circle. */
function corners(battle: Battle): { ship: number; module: number; kernel: boolean; least: number; most: number }[] {
    const { ships, world, probe } = battle;
    const bodies = world.bodies;
    const out: ReturnType<typeof corners> = [];
    for (let i = 0; i < ships.alive.length; i++) {
        if (!ships.isAlive(i) || i === probe.ship) continue;
        const b = bodies.indexOf(ships.body(i));
        const design = ships.currentStructure(i);
        design.modules.forEach((m, module) => {
            const outline: number[] = [];
            const n = moduleOutline(m.spec, outline);
            let least = Infinity;
            let most = 0;
            for (let k = 0; k < n; k++) {
                const x = outline[2 * k]! - design.centreOfMassX;
                const y = outline[2 * k + 1]! - design.centreOfMassY;
                const c = Math.cos(bodies.angle[b]!);
                const s = Math.sin(bodies.angle[b]!);
                const far = Math.hypot(bodies.x[b]! + x * c - y * s - probe.middle.x, bodies.y[b]! + x * s + y * c - probe.middle.y);
                least = Math.min(least, far);
                most = Math.max(most, far);
            }
            out.push({ ship: i, module, kernel: m.spec.kind === "kernel", least, most });
        });
    }
    return out;
}

/** What a ship is, was doing and holds, to be the same wherever it has gone. */
function stateOf(battle: Battle, i: number): unknown {
    const { ships, world } = battle;
    const b = world.bodies.indexOf(ships.body(i));
    const { x, y, vx, vy, angle, angularVel, mass } = world.bodies;
    return {
        at: [x, y, vx, vy, angle, angularVel, mass].map((each) => each[b]),
        damage: ships.currentStructure(i).modules.map((_, m) => ships.damage.absorbedAt(b, m)),
        fuel: ships.currentStructure(i).modules.map((_, m) => ships.fuel.held(b, m)),
        metal: ships.currentStructure(i).modules.map((_, m) => ships.metal.held(b, m)),
        robots: ships.robots.on(b)?.length ?? 0,
        name: ships.nameOf(i),
    };
}

const block = (x: number, y = 0): ModuleSpec => ({ kind: "structure", x, y, length: 4, width: 4 });
const SPAR: Blueprint = {
    name: "Spar",
    modules: [{ kind: "core", x: 0, y: 0, length: 4, width: 4 }, block(4), block(8), block(12), block(16)],
};

describe("an FTL probe", () => {
    it("destroys what is in its circle as it comes, and cuts what is across the edge", () => {
        const battle = probe();
        run(battle, battle.probe.comesAt - 1);
        expect(battle.probe.state).toBe(ProbeState.Coming);
        const whole = battle.ships.currentStructure(ProbeCast.Clipped).modules.length;
        run(battle, 1);
        expect(battle.probe.state).toBe(ProbeState.Here);
        expect(battle.ships.isAlive(ProbeCast.Doomed)).toBe(false);
        const left = battle.ships.currentStructure(ProbeCast.Clipped).modules.length;
        expect(left).toBeGreaterThan(0);
        expect(left).toBeLessThan(whole);
        for (const { least } of corners(battle)) expect(least).toBeGreaterThanOrEqual(PROBE_STOP.radius - 1e-6);
    });

    it("finds the Dinky that started in its circle out of it, whole", () => {
        const battle = probe();
        const { ships, world, probe: coming } = battle;
        const out = (): number => {
            const b = world.bodies.indexOf(ships.body(ProbeCast.Fleer));
            return Math.hypot(world.bodies.x[b]! - coming.middle.x, world.bodies.y[b]! - coming.middle.y);
        };
        const { radius, modules } = ships.currentStructure(ProbeCast.Fleer);
        expect(out()).toBeLessThan(PROBE_STOP.radius / 2);
        run(battle, coming.comesAt);
        expect(coming.state).toBe(ProbeState.Here);
        expect(ships.isAlive(ProbeCast.Fleer)).toBe(true);
        expect(ships.currentStructure(ProbeCast.Fleer).modules.length).toBe(modules.length);
        expect(out()).toBeGreaterThan(PROBE_STOP.radius + radius);
    });

    it("comes to an empty circle, with no debris or fuel left in it", () => {
        const battle = probe();
        const { debris } = battle.ships;
        battle.impacts.log.watched = true;
        run(battle, battle.probe.comesAt - 1);
        // Some of each there already, and some outside.
        const { x, y } = battle.probe.middle;
        for (const out of [10, PROBE_STOP.radius + 40]) {
            const [left, right, top] = [x + out, x + out + 8, y + 8];
            debris.emit([left, y, right, y, right, top, left, top], 4, 0, 0, 0, left, y);
            debris.vent(left, y, 0, 0, 100, 1, 8);
        }
        const inside = (): number => {
            let n = 0;
            for (let k = 0; k < debris.count; k++) if (battle.probe.holds(debris.x[k]!, debris.y[k]!)) n++;
            for (let k = 0; k < debris.cloudCount; k++) if (battle.probe.holds(debris.cloudX[k]!, debris.cloudY[k]!)) n++;
            return n;
        };
        expect(inside()).toBeGreaterThan(1);
        const bits = debris.count;
        run(battle, 1);
        expect(inside()).toBe(0);
        expect(debris.watched).toBe(true);
        // Only what was outside is left: the ships it destroyed made none.
        expect(debris.count).toBeGreaterThan(0);
        expect(debris.count).toBeLessThan(bits);
        expect(debris.cloudCount).toBe(1);
    });

    it("takes what is inside with it just as it was, and leaves the rest", () => {
        const battle = probe();
        run(battle, battle.probe.leavesAt - 1);
        // The same step with no probe to leave, for what it should be like.
        const without = cloneBattle(battle);
        without.probe.leavesAt = Infinity;
        run(battle, 1);
        run(without, 1);
        const carried = battle.carried!;
        expect(battle.probe.state).toBe(ProbeState.Gone);
        expect(battle.ships.isAlive(ProbeCast.Traveller)).toBe(false);
        expect(battle.ships.isAlive(battle.probe.ship)).toBe(false);
        expect(stateOf(carried, ProbeCast.Traveller)).toEqual(stateOf(without, ProbeCast.Traveller));
        expect(carried.ships.isAlive(carried.probe.ship)).toBe(true);
        expect(carried.ships.isAlive(ProbeCast.Clipped)).toBe(false);
        // Whatever its wave does to where it is.
        const left = (each: Battle): unknown => ({ ...(stateOf(each, ProbeCast.Clipped) as object), at: null });
        expect(left(battle)).toEqual(left(without));
        // The hulk across the edge is in both, less what was on it.
        const straddler = (each: Battle): number => corners(each).filter(({ ship }) => each.ships.nameOf(ship) === "4").length;
        expect(straddler(battle)).toBeGreaterThan(0);
        expect(straddler(carried)).toBeGreaterThan(0);
        expect(straddler(battle) + straddler(carried)).toBeLessThan(straddler(without));
        for (const { least } of corners(battle)) expect(least).toBeGreaterThanOrEqual(PROBE_STOP.radius - 1e-6);
        for (const { most } of corners(carried)) expect(most).toBeLessThanOrEqual(PROBE_STOP.radius + 1e-6);
    });

    it("destroys a module it is in the middle of, however far off its corners are", () => {
        const battle = makeBattle({ seed: 1, pilots: false }, (ships, world) => {
            ships.spawn(world, {
                design: compileBlueprint({
                    name: "Slab",
                    modules: [
                        { kind: "core", x: 22, y: 0, length: 4, width: 4 },
                        { ...block(0), length: 40, width: 40 },
                    ],
                }),
            });
        });
        give(battle, visit({ radius: 5, comesIn: 0.1 }));
        run(battle, 10);
        expect(battle.ships.currentStructure(0).modules.map((m) => m.spec.kind)).toEqual(["core"]);
    });

    it("cuts a ship as cleanly whichever way it points", () => {
        for (const angle of [0, 0.7, Math.PI / 2, 2.5, -1.9]) {
            const battle = makeBattle({ seed: 1, pilots: false }, (ships, world) => {
                const design = compileBlueprint(SPAR);
                // Its core inside, and its third block across the edge.
                const out = 89 + design.centreOfMassX;
                ships.spawn(world, { design, x: out * Math.cos(angle), y: out * Math.sin(angle), angle });
            });
            give(battle, visit({ x: 0, y: 0, comesIn: 0.1, stays: 0.1 }));
            // Put there once it has come, so only its leaving cuts it.
            const { ships, world } = battle;
            const b = world.bodies.indexOf(ships.body(0));
            const x = world.bodies.x[b]!;
            world.bodies.x[b] = 5000;
            run(battle, 6);
            world.bodies.x[b] = x;
            run(battle, 6);
            const carried = battle.carried!;
            expect(carried.ships.currentStructure(0).modules).toHaveLength(3);
            expect(carried.ships.hasControl(0)).toBe(true);
            const stays = corners(battle);
            expect(stays).toHaveLength(1);
            expect(battle.ships.hasControl(stays[0]!.ship)).toBe(false);
        }
    });

    it("keeps its place, its pace and its times once it has been seen", () => {
        const battle = makeBattle({ seed: 1 }, () => {});
        give(battle, visit({ x: 50, vx: 6, vy: -3 }));
        const { comesAt, leavesAt } = battle.probe;
        give(battle, visit({ x: 900, comesIn: 30 }));
        run(battle, 60);
        give(battle, visit({ x: 900, comesIn: 30 }));
        expect([battle.probe.comesAt, battle.probe.leavesAt]).toEqual([comesAt, leavesAt]);
        run(battle, 30);
        const b = battle.world.bodies.indexOf(battle.ships.body(battle.probe.ship));
        expect(battle.world.bodies.x[b]).toBeCloseTo(50 + 6 * 1.5, 9);
        expect(battle.world.bodies.y[b]).toBeCloseTo(-3 * 1.5, 9);
        run(battle, 30);
        expect(battle.probe.state).toBe(ProbeState.Gone);
        // One that has gone can come again.
        give(battle, visit({ x: 900 }));
        expect(battle.probe.state).toBe(ProbeState.Coming);
    });

    it("comes and goes the same from a copy of the battle", () => {
        const battle = probe();
        run(battle, 300);
        const copy = cloneBattle(battle);
        for (const each of [battle, copy]) run(each, battle.probe.leavesAt - 300 + 120);
        for (const each of [battle, copy]) run(each.carried!, 300);
        expect(checksumWorld(copy.world)).toBe(checksumWorld(battle.world));
        expect(checksumWorld(copy.carried!.world)).toBe(checksumWorld(battle.carried!.world));
    });

    it("is told of by a command a log can hold", () => {
        const log = [{ step: 4, command: visit() }];
        expect(parseLog(JSON.parse(JSON.stringify(log)))).toEqual(log);
        expect(() => parseLog([{ step: 4, command: { ...visit(), radius: 0 } }])).toThrow("a probe wants");
        expect(() => parseLog([{ step: 4, command: { ...visit(), stays: undefined } }])).toThrow("a probe wants");
    });
});

describe("a battle that goes with a probe", () => {
    it("has room in its bubble for the Corvette to hold still, and to get out of the wreckage's way whole", () => {
        const battle = probe(2, true);
        run(battle, battle.probe.leavesAt);
        const { bodies } = battle.world;
        const modules = (): number => battle.ships.currentStructure(ProbeCast.Traveller).modules.length;
        const whole = modules();
        let still = 0;
        for (let n = 0; n < 60; n++) {
            run(battle, 60);
            const b = bodies.indexOf(battle.ships.body(ProbeCast.Traveller));
            const { vx, vy } = battle.probe.middle;
            if (Math.hypot(bodies.vx[b]! - vx, bodies.vy[b]! - vy) < 1) still++;
        }
        expect(modules()).toBe(whole);
        expect(still).toBeGreaterThan(20);
    });

    it("is what the probe carried off, from the moment it leaves", () => {
        const stays = probe();
        const goes = probe(undefined, true);
        for (const each of [stays, goes]) run(each, each.probe.leavesAt);
        const carried = stays.carried!;
        expect(goes.carried).toBeNull();
        expect(goes.ships.isAlive(ProbeCast.Traveller)).toBe(true);
        expect(goes.ships.isAlive(ProbeCast.Clipped)).toBe(false);
        for (const each of [carried, goes]) run(each, 300);
        expect(checksumWorld(goes.world)).toBe(checksumWorld(carried.world));
    });
});

describe("a probe's gravity wave", () => {
    /** Blocks at these distances from the circle's middle, with nobody flying them. */
    const loose = (outs: readonly number[], over: Parameters<typeof visit>[0] = {}): Battle => {
        const battle = makeBattle({ seed: 1, pilots: false }, (ships, world) => {
            const design = compileBlueprint({ name: "Core", modules: [SPAR.modules[0]!] });
            for (const out of outs) ships.spawn(world, { design, x: out, y: 0 });
        });
        give(battle, visit({ comesIn: 6, stays: 6, ...over }));
        return battle;
    };
    const speed = (battle: Battle, i: number): number => battle.world.bodies.vx[battle.world.bodies.indexOf(battle.ships.body(i))]!;

    it("pushes outwards harder and harder until it comes, then pulls hard, taking back much of the speed it gave", () => {
        const battle = loose([30, 110, 260], { comesIn: 11 });
        run(battle, 60);
        expect(speed(battle, 1)).toBe(0);
        const gained: number[] = [];
        for (let s = 0; s < 5; s++) {
            const was = speed(battle, 1);
            run(battle, 60);
            gained.push(speed(battle, 1) - was);
        }
        expect(gained).toEqual([...gained].sort((a, b) => a - b));
        run(battle, 5 * 60 - 1);
        const thrown = speed(battle, 1);
        expect(thrown).toBeGreaterThan(20);
        // Less in the middle and further off.
        expect(speed(battle, 0)).toBeLessThan(thrown);
        expect(speed(battle, 2)).toBeLessThan(thrown / 2);
        expect(speed(battle, 2)).toBeGreaterThan(0);
        run(battle, 60);
        const settled = speed(battle, 1);
        // Still outwards, so it does not fall into the empty circle.
        expect(settled).toBeGreaterThan(0);
        expect(settled).toBeLessThan(0.7 * thrown);
        run(battle, 30);
        expect(speed(battle, 1)).toBe(settled);
    });

    it("throws clear all but what is near the middle", () => {
        const battle = loose([30, 60, 80, 100], { comesIn: 11 });
        run(battle, 11 * 60 + 1);
        expect([0, 1, 2, 3].map((i) => battle.ships.isAlive(i))).toEqual([false, true, true, true]);
        run(battle, 5 * 60);
        // Nor do any fall back in.
        for (const { least } of corners(battle)) expect(least).toBeGreaterThan(100);
    });

    it("glows from the middle as hard as it pushes, until it comes", () => {
        const battle = loose([], { comesIn: 11 });
        const seen = new Snapshot();
        const building = (): number =>
            capture(seen, battle.world, battle.ships, battle.projectiles, battle.beams, [], undefined, battle.probe).probe!.building;
        run(battle, 30);
        expect(building()).toBe(0);
        const steps = [];
        for (let s = 0; s < 10; s++) {
            run(battle, 60);
            steps.push(building());
        }
        expect(steps).toEqual([...steps].sort((a, b) => a - b));
        expect(steps[0]).toBeGreaterThan(0);
        expect(steps.at(-1)).toBeGreaterThan(0.85);
        expect(steps.at(-1)).toBeLessThan(1);
        run(battle, 60);
        expect(building()).toBe(0);
    });

    it("pulls as it is about to leave, then kicks outwards, and is not felt inside", () => {
        const battle = loose([5000, 5000]);
        run(battle, 7 * 60);
        const { ships, world } = battle;
        const put = (i: number, x: number): void => {
            const b = world.bodies.indexOf(ships.body(i));
            world.bodies.x[b] = x;
            world.bodies.vx[b] = 0;
        };
        put(0, 50);
        put(1, 140);
        run(battle, battle.probe.leavesAt - world.tick - 1);
        const pulled = speed(battle, 1);
        expect(pulled).toBeLessThan(-2);
        expect(speed(battle, 0)).toBe(0);
        run(battle, 60);
        expect(speed(battle, 1)).toBeGreaterThan(0);
        const carried = battle.carried!;
        run(carried, 60);
        expect(speed(carried, 0)).toBe(0);
    });

    it("throws rounds and debris as it does hulls", () => {
        const battle = loose([5000]);
        const { projectiles, impacts } = battle;
        const { debris } = battle.ships;
        impacts.log.watched = true;
        battle.step();
        debris.emit([136, 50, 144, 50, 144, 58, 136, 58], 4, 0, 0, 0, 140, 54);
        debris.vent(140, -50, 0, 0, 100, 1, 8);
        const round = projectiles.spawn({ x: 140, y: 0, vx: 0, vy: 0, width: 0.1, ttl: 60 });
        const speeds = (): number[] => [projectiles.vx[round]!, ...debris.vx.slice(0, debris.count)];
        const before = speeds();
        // A cloud lasts only a few seconds.
        run(battle, 3 * 60);
        expect(debris.cloudVx[0]!).toBeGreaterThan(0.3);
        run(battle, 2 * 60 + 50);
        const now = speeds();
        expect(now).toHaveLength(before.length);
        now.forEach((vx, k) => expect(vx - before[k]!).toBeGreaterThan(5));
    });

    it("keeps count of the momentum it gives a robot leaping between hulls", () => {
        const battle = loose([5000]);
        const { ships, probe: coming, projectiles } = battle;
        const leaper = { robot: { cargo: 20, cargoFuel: 0 }, kg: 1000, on: -1, x: 60, y: 80, vx: 0, vy: 0 } as Leaper;
        run(battle, 5 * 60);
        ships.leapers.push(leaper);
        const from = [ships.discardedPx, ships.discardedPy, ships.discardedL];
        coming.sweep(ships, projectiles, 1 / 60);
        ships.leapers.pop();
        expect(leaper.vx).toBeGreaterThan(0);
        expect(ships.discardedPx - from[0]!).toBeCloseTo(1020 * leaper.vx, 9);
        expect(ships.discardedPy - from[1]!).toBeCloseTo(1020 * leaper.vy, 9);
        // Straight out from the middle, so it turns nothing about it.
        expect(ships.discardedL - from[2]!).toBeCloseTo(0, 9);
    });

    it("is ridden out by a pilot it is too strong for, not fought", () => {
        const battle = makeBattle({ seed: 1 }, (ships, world) => {
            ships.spawn(world, { design: compileBlueprint(GUN_PLATFORM), x: 160, y: 0, team: 0 });
        });
        give(battle, visit({ comesIn: 6, stays: 60 }));
        const { ships, world } = battle;
        const held = (): number => {
            const b = world.bodies.indexOf(ships.body(0));
            return ships.currentStructure(0).modules.reduce((sum, _, m) => sum + ships.fuel.held(b, m), 0);
        };
        run(battle, 4 * 60);
        const from = held();
        run(battle, 2 * 60 + 30);
        // Turning, at most.
        expect(from - held()).toBeLessThan(3);
    });
});

describe("ships with a probe about to come", () => {
    const RADIUS = 120;
    const COMES = 30;
    /** A ship at (`x`, `y`), and a hulk at `hulkX` if given for it to go to; with how near the ship's middle comes to the circle's from `after` seconds. */
    const nearest = (blueprint: Blueprint, x: number, y: number, vx = 0, hulkX?: number, after = 0): { battle: Battle; least: number } => {
        const battle = makeBattle({ seed: 1 }, (ships, world) => {
            ships.spawn(world, { design: compileBlueprint(blueprint), x, y, vx, team: 0 });
            if (hulkX !== undefined) ships.spawn(world, { design: compileBlueprint(SPAR), x: hulkX, y: 0, team: 0 });
        });
        give(battle, visit({ radius: RADIUS, comesIn: COMES, stays: 20 }));
        if (hulkX !== undefined) give(battle, { kind: "order", ships: [0], order: { kind: "waypoint", target: 1 }, append: false });
        const { bodies } = battle.world;
        let least = Infinity;
        for (let n = 0; n < COMES * 60 - 1; n++) {
            battle.step();
            const b = bodies.indexOf(battle.ships.body(0));
            if (n >= after * 60) least = Math.min(least, Math.hypot(bodies.x[b]!, bodies.y[b]!));
        }
        battle.step();
        return { battle, least };
    };
    const whole = ({ battle }: { battle: Battle }, blueprint: Blueprint): void => {
        expect(battle.probe.state).toBe(ProbeState.Here);
        expect(battle.ships.isAlive(0)).toBe(true);
        expect(battle.ships.currentStructure(0).modules.length).toBe(compileBlueprint(blueprint).modules.length);
    };

    it.each([X_WING, CORVETTE, GUNSHIP])("leave its circle before it comes ($name)", (blueprint) => {
        const run = nearest(blueprint, 20, 10, 0, undefined, 20);
        expect(run.least).toBeGreaterThan(RADIUS + compileBlueprint(blueprint).radius);
        whole(run, blueprint);
    });

    it.each([X_WING, CORVETTE])("go round it to what is on the far side ($name)", (blueprint) => {
        const run = nearest(blueprint, -450, 5, 0, 450);
        expect(run.least).toBeGreaterThan(RADIUS + compileBlueprint(blueprint).radius);
        const b = run.battle.world.bodies.indexOf(run.battle.ships.body(0));
        expect(run.battle.world.bodies.x[b]).toBeGreaterThan(200);
        whole(run, blueprint);
    });

    it.each([X_WING, CORVETTE, GUNSHIP])("wait outside for what is in it ($name)", (blueprint) => {
        const run = nearest(blueprint, -450, 5, 0, 0);
        expect(run.least).toBeGreaterThan(RADIUS + compileBlueprint(blueprint).radius);
        const { bodies } = run.battle.world;
        const b = bodies.indexOf(run.battle.ships.body(0));
        expect(Math.hypot(bodies.x[b]!, bodies.y[b]!)).toBeLessThan(RADIUS + 300);
        whole(run, blueprint);
    });
});

describe("a ship ordered by a probe", () => {
    const RADIUS = 120;
    /** A Corvette at (`x`, 20) given `kind` as the countdown starts, flown for `seconds`, with the probe here from 20 s to 50 s. */
    const told = (kind: "approachProbe" | "fleeProbe", x: number, seconds: number, ridesProbe = false): Battle => {
        const battle = makeBattle({ seed: 1, ridesProbe }, (ships, world) => {
            ships.spawn(world, { design: compileBlueprint(CORVETTE), x, y: 20, team: 0 });
        });
        give(battle, visit({ radius: RADIUS, comesIn: 20, stays: 30 }));
        give(battle, { kind: "order", ships: [0], order: { kind, target: NO_TARGET }, append: false });
        run(battle, seconds * 60);
        return battle;
    };
    const out = (battle: Battle): number => {
        const { bodies } = battle.world;
        const b = bodies.indexOf(battle.ships.body(0));
        return Math.hypot(bodies.x[b]!, bodies.y[b]!);
    };

    it("to approach waits outside until it comes, goes in, and holds between it and the edge", () => {
        const battle = told("approachProbe", -450, 19);
        expect(out(battle)).toBeGreaterThan(RADIUS + 18);
        run(battle, 28 * 60);
        expect(out(battle)).toBeGreaterThan(40);
        expect(out(battle)).toBeLessThan(80);
    });

    it("to approach keeps to it in the bubble", () => {
        const battle = told("approachProbe", -450, 80, true);
        expect(battle.probe.along).toBe(true);
        expect(battle.ships.orderCount(0)).toBe(1);
        expect(out(battle)).toBeGreaterThan(40);
        expect(out(battle)).toBeLessThan(80);
    });

    it("to flee gets out of the circle and stays out, until the probe has gone", () => {
        const battle = told("fleeProbe", 60, 19);
        expect(out(battle)).toBeGreaterThan(RADIUS + 18);
        run(battle, 30 * 60);
        expect(out(battle)).toBeGreaterThan(RADIUS + 18);
        expect(battle.ships.orderCount(0)).toBe(1);
        run(battle, 2 * 60);
        expect(battle.ships.isAlive(0)).toBe(true);
        expect(battle.ships.orderCount(0)).toBe(0);
    });

    it("is not told so with no probe, nor to flee in a bubble", () => {
        const none = makeBattle({ seed: 1 }, (ships, world) => {
            ships.spawn(world, { design: compileBlueprint(CORVETTE), x: 0, y: 0, team: 0 });
        });
        expect(none.ships.pushProbe(0, "in")).toBe(false);
        const along = told("approachProbe", -450, 55, true);
        expect(along.ships.pushProbe(0, "out")).toBe(false);
        expect(along.ships.orderCount(0)).toBe(1);
    });

    it("has its order read back from a log", () => {
        const log = [
            { step: 3, command: { kind: "order", ships: [0], order: { kind: "approachProbe", target: NO_TARGET }, append: false } },
            { step: 9, command: { kind: "order", ships: [0], order: { kind: "fleeProbe", target: NO_TARGET }, append: true } },
        ];
        expect(parseLog(log)).toEqual(log);
    });
});

describe("two enemies a probe takes with it", () => {
    it("hold their fire until it leaves, then fight in its bubble, their shots coming back off its edge", () => {
        const battle = probeDuel();
        run(battle, battle.probe.leavesAt - 1);
        expect(battle.totalProjectilesFired + battle.totalBeamsFired).toBe(0);
        expect(battle.ships.chosenOf(0)).toBe(1);
        expect(battle.ships.chosenOf(1)).toBe(0);
        run(battle, 1);
        expect(battle.probe.along).toBe(true);
        for (const i of [0, 1]) expect(battle.ships.currentStructure(i).modules.length).toBe(battle.ships.blueprint(i).modules.length);

        const { projectiles } = battle;
        let back = false;
        for (let n = 0; n < 10 * 60; n++) {
            battle.step();
            for (let k = 0; k < projectiles.capacity; k++) back ||= projectiles.alive[k] === 1 && projectiles.fromModule[k] === SPARES_NONE;
        }
        expect(battle.totalProjectilesFired).toBeGreaterThan(10);
        expect(battle.totalBeamsFired).toBeGreaterThan(0);
        expect(back).toBe(true);
    });
});

describe("a ship in a probe's bubble", () => {
    /** A ship put 48 m out in a bubble 120 m across the middle, going `vx` across, and `other` across from it, flown for `seconds`. */
    const fly = (blueprint: Blueprint, vx: number, seconds: number, other?: Blueprint): { battle: Battle; most: number } => {
        const battle = makeBattle({ seed: 1, ridesProbe: true }, (ships, world) => {
            ships.spawn(world, { design: compileBlueprint(blueprint), x: 5000, y: 0, team: 0 });
            if (other !== undefined) ships.spawn(world, { design: compileBlueprint(other), x: 5400, y: 0, team: 0 });
        });
        give(battle, visit({ radius: 120, comesIn: 0.1, stays: 0.2 }));
        const { ships, world } = battle;
        const { bodies } = world;
        const put = (i: number, y: number, speed: number): void => {
            const b = bodies.indexOf(ships.body(i));
            bodies.x[b] = 0;
            bodies.y[b] = y;
            bodies.vx[b] = speed;
            bodies.vy[b] = 0;
        };
        run(battle, 12);
        put(0, 48, 0);
        if (other !== undefined) put(1, -72, 0);
        run(battle, 10);
        put(0, 48, vx);
        if (other !== undefined) give(battle, { kind: "order", ships: [0], order: { kind: "waypoint", target: 1 }, append: false });
        let most = 0;
        for (let n = 0; n < seconds * 60; n++) {
            battle.step();
            for (const { ship, most: far } of corners(battle)) if (ship === 0) most = Math.max(most, far);
        }
        return { battle, most };
    };

    it.each([X_WING, CORVETTE, GUNSHIP])("stops short of its edge, however fast it was going, and stays whole ($name)", (blueprint) => {
        const { battle, most } = fly(blueprint, 30, 20);
        expect(most).toBeLessThan(120);
        expect(battle.ships.currentStructure(0).modules.length).toBe(compileBlueprint(blueprint).modules.length);
    });

    it.each([X_WING, CORVETTE, GUNSHIP])("waits at rest between the probe and the edge ($name)", (blueprint) => {
        const { battle } = fly(blueprint, 0, 20);
        const { bodies } = battle.world;
        const b = bodies.indexOf(battle.ships.body(0));
        expect(Math.hypot(bodies.vx[b]!, bodies.vy[b]!)).toBeLessThan(1);
        expect(Math.hypot(bodies.x[b]!, bodies.y[b]!)).toBeGreaterThan(40);
        expect(Math.hypot(bodies.x[b]!, bodies.y[b]!)).toBeLessThan(80);
    });

    it("makes for something near the edge without reaching it itself", () => {
        const { battle, most } = fly(X_WING, 0, 20, SPAR);
        expect(most).toBeLessThan(118);
        expect(battle.ships.currentStructure(0).modules.length).toBe(compileBlueprint(X_WING).modules.length);
    });
});

describe("the push of a probe that is here, and of its edge", () => {
    /** A probe with a circle 120 m across the middle that has just come, or, `along`, that the battle left with 3 s ago, and a spar put `x` out from it at `vx`. */
    const put = (x: number, vx: number, along: boolean): { battle: Battle; at: () => number; speed: () => number } => {
        const battle = makeBattle({ seed: 1, pilots: false, ridesProbe: true }, (ships, world) => {
            ships.spawn(world, { design: compileBlueprint(SPAR), x: 5000, y: 0 });
        });
        give(battle, visit({ radius: 120, comesIn: 0.1, stays: along ? 0.2 : 100 }));
        const { ships, world } = battle;
        const { bodies } = world;
        const b = (): number => bodies.indexOf(ships.body(0));
        run(battle, 12);
        // In it before it leaves, and wherever it is wanted after.
        bodies.x[b()] = 50;
        bodies.vx[b()] = 0;
        run(battle, 180);
        bodies.x[b()] = x;
        bodies.vx[b()] = vx;
        return { battle, at: () => bodies.x[b()]!, speed: () => bodies.vx[b()]! };
    };
    /** How far out the spar's outer end is from its middle, m. */
    const END = compileBlueprint(SPAR).radius;

    it.each([false, true])("gently moves off what is close to it, and nothing further out (in its bubble: %s)", (along) => {
        const near = put(20, 0, along);
        run(near.battle, 60);
        expect(near.speed()).toBeGreaterThan(0.5);
        expect(near.speed()).toBeLessThan(3);
        const far = put(55, 0, along);
        run(far.battle, 60);
        expect(far.speed()).toBeCloseTo(0, 9);
    });

    it.each([
        [170, -8, 1],
        [70, 8, -1],
        [170, -13, -1],
        [70, 13, 1],
    ])("is a hump at its edge that a hull at %d m going %d m/s ends up on side %d of", (x, vx, side) => {
        const spar = put(x, vx, false);
        run(spar.battle, 8 * 60);
        expect(Math.sign(spar.at() - 120)).toBe(side);
    });

    it.each([5, 20, 50])("turns a hull at %d m/s back from the edge of its bubble, whole and no faster", (vx) => {
        const spar = put(50, vx, true);
        let furthest = 0;
        for (let n = 0; n < 60 * 60 && spar.speed() > -0.9 * vx; n++) {
            run(spar.battle, 1);
            furthest = Math.max(furthest, spar.at());
        }
        expect(furthest + END).toBeLessThan(120);
        expect(spar.speed()).toBeLessThan(-0.9 * vx);
        run(spar.battle, 30);
        expect(Math.abs(spar.speed())).toBeLessThan(1.1 * vx);
        expect(spar.battle.ships.currentStructure(0).modules.length).toBe(SPAR.modules.length);
    });

    it("destroys whatever of a hull reaches the edge of its bubble all the same, leaving no trace", () => {
        const { battle, at } = put(50, 0, true);
        const { ships, world } = battle;
        // Its last block across the edge.
        world.bodies.x[world.bodies.indexOf(ships.body(0))] = 120 - END + 2;
        ships.debris.clear();
        run(battle, 1);
        expect(ships.currentStructure(0).modules.length).toBe(SPAR.modules.length - 1);
        expect(ships.debris.count).toBe(0);
        for (const { most } of corners(battle)) expect(most).toBeLessThan(120);
        expect(at()).toBeLessThan(120);
        world.bodies.x[world.bodies.indexOf(ships.body(0))] = 200;
        run(battle, 1);
        expect(ships.isAlive(0)).toBe(false);
        expect(ships.isAlive(battle.probe.ship)).toBe(true);
    });

    it("turns a round back from the edge of its bubble, onto whoever fired it, but not one as fast as a rail gun's", () => {
        const { battle } = put(50, 0, true);
        const { ships, world, projectiles } = battle;
        const shot = (vx: number, vy: number): number =>
            projectiles.spawn({
                x: 70,
                y: 0,
                vx,
                vy,
                width: 0.1,
                ttl: 5,
                mass: 1,
                damage: 1,
                owner: world.bodies.indexOf(ships.body(0)),
                fromModule: 0,
            });
        const fast = shot(1300, 0);
        run(battle, 3);
        expect(projectiles.alive[fast]).toBe(0);
        expect(battle.totalProjectileHits).toBe(0);
        // Aslant, it goes on round the edge as fast as it was.
        const aslant = shot(500, 400);
        for (let n = 0; n < 120; n++) {
            run(battle, 1);
            if (projectiles.alive[aslant] === 0) break;
            expect(Math.hypot(projectiles.x[aslant]!, projectiles.y[aslant]!)).toBeLessThan(120);
            expect(Math.hypot(projectiles.vx[aslant]!, projectiles.vy[aslant]!)).toBeCloseTo(Math.hypot(500, 400), 1);
        }
        projectiles.kill(aslant);
        const hits = battle.totalProjectileHits;
        shot(750, 0);
        run(battle, 12);
        expect(battle.totalProjectileHits).toBeGreaterThan(hits);
    });

    it("comes up to its full strength over a while, so what is near the edge as it leaves is not shot across", () => {
        const battle = makeBattle({ seed: 1, pilots: false, ridesProbe: true }, (ships, world) => {
            ships.spawn(world, { design: compileBlueprint(SPAR), x: 5000, y: 0 });
        });
        give(battle, visit({ radius: 120, comesIn: 0.1, stays: 0.2 }));
        const { bodies } = battle.world;
        const b = (): number => bodies.indexOf(battle.ships.body(0));
        run(battle, 12);
        bodies.x[b()] = 120 - END - 2;
        bodies.vx[b()] = 0;
        let fastest = 0;
        for (let n = 0; n < 240; n++) {
            run(battle, 1);
            fastest = Math.max(fastest, Math.abs(bodies.vx[b()]!));
        }
        expect(fastest).toBeGreaterThan(5);
        expect(fastest).toBeLessThan(30);
    });
});

describe("what a probe carried off", () => {
    it("drifts on together, the probe with it", () => {
        const battle = makeBattle({ seed: 1, pilots: false }, (ships, world) => {
            ships.spawn(world, { design: compileBlueprint(SPAR), x: 45, y: 0, vx: 4, vy: 0 });
        });
        give(battle, visit({ x: 0, y: 0, vx: 4, vy: 0, comesIn: 0.1, stays: 0.1 }));
        // Put there once it has come, so it is not destroyed.
        const { ships, world } = battle;
        world.bodies.x[world.bodies.indexOf(ships.body(0))] = 5000;
        run(battle, 6);
        const b = world.bodies.indexOf(ships.body(0));
        // Clear of both the probe's push and the edge's.
        world.bodies.x[b] = 45;
        world.bodies.vx[b] = 4;
        run(battle, 6);
        const carried = battle.carried!;
        const at = (ship: number): number => carried.world.bodies.x[carried.world.bodies.indexOf(carried.ships.body(ship))]!;
        const first = carried.probe.ship;
        const gap = at(0) - at(first);
        const from = at(first);
        run(carried, 600);
        expect(at(first) - from).toBeCloseTo(40, 6);
        expect(at(0) - at(first)).toBeCloseTo(gap, 6);
        // Nor is it moved by the next one's coming.
        give(carried, visit({ x: 3000, y: 0, vx: 0, comesIn: 5 }));
        run(carried, 60);
        expect(at(first) - from).toBeCloseTo(44, 6);
    });

    // A whole rock; part of one; and one that leaves its kernel behind, with a wreck lodged on it.
    it.each([
        [400, "", false],
        [60, "", false],
        [450, ", a wreck lodged on it", true],
    ])("keeps its miners on their rock with their robots, %d m round one%s", (radius, _, wrecked) => {
        const battle = mining();
        const { ships, world } = battle;
        const out = (each: Battle, f: number): number =>
            (each.ships.robots.on(each.world.bodies.indexOf(each.ships.body(f))) ?? []).filter((robot) => robot.away >= 0).length;
        if (wrecked) {
            // The one that comes apart: a rock on its kernel.
            const major = ships.designs.findIndex((design) => design!.modules.some((m) => m.spec.kind === "kernel"));
            const order = { kind: "scavenge", target: major } as const;
            give(battle, { kind: "order", ships: battle.miners, order, append: false });
        }
        const miner = (): number | undefined => battle.miners.find((f) => ships.mooredClaw[f]! >= 0 && out(battle, f) > 0);
        for (let k = 0; k < 200 && miner() === undefined; k++) run(battle, 60);
        const f = miner()!;
        const b = world.bodies.indexOf(ships.body(f));
        const rock = world.bodies.indexOf(ships.body(ships.parkedOn[f]!));
        const on = radius === 60 ? b : rock;
        const { x, y, vx, vy } = world.bodies;
        if (wrecked) {
            // Drifting onto the far side from the miner, with no core working.
            const angle = Math.atan2(y[rock]! - y[b]!, x[rock]! - x[b]!);
            const away = world.bodies.radius[rock]! + 25;
            const design = compileBlueprint(CORVETTE);
            const wreck = ships.spawn(world, {
                design,
                x: x[rock]! + away * Math.cos(angle),
                y: y[rock]! + away * Math.sin(angle),
                vx: vx[rock]! - 3 * Math.cos(angle),
                vy: vy[rock]! - 3 * Math.sin(angle),
                team: 0,
            });
            for (const core of design.cores) ships.damage.absorb(world.bodies.indexOf(ships.body(wreck)), core, 1e15);
            const lodged = (): boolean => ships.body(wreck) === ships.body(ships.parkedOn[f]!);
            for (let k = 0; k < 60 && !lodged(); k++) run(battle, 60);
            expect(lodged()).toBe(true);
            expect(ships.designs[ships.parkedOn[f]!]!.modules.some((m) => m.spec.kind === "kernel")).toBe(true);
        }
        give(battle, visit({ x: x[on]!, y: y[on]!, vx: vx[on]!, vy: vy[on]!, radius, comesIn: 1 / 60, stays: 1 / 60 }));
        battle.probe.state = ProbeState.Here;
        battle.probe.leavesAt = world.tick + 1;
        const robots = out(battle, f);
        run(battle, 1);
        const carried = battle.carried!;
        const mass = (): number => carried.world.bodies.mass[carried.world.bodies.indexOf(carried.ships.body(f))]!;
        const before = mass();
        run(carried, 1);
        expect(carried.ships.mooredClaw[f]).toBeGreaterThanOrEqual(0);
        expect(carried.ships.isAlive(carried.ships.parkedOn[f]!)).toBe(true);
        expect(carried.ships.isAsteroid(carried.ships.parkedOn[f]!)).toBe(true);
        expect(out(carried, f)).toBe(robots);
        expect(mass()).toBeCloseTo(before, 0);
        run(carried, 600);
        expect(carried.ships.mooredClaw[f]).toBeGreaterThanOrEqual(0);
    });
});

describe("a probe in the middle of a battle", () => {
    const BATTLES: Record<string, [make: () => Battle, seconds: number]> = {
        "two ships hooked together": [() => hooked(), 20],
        "ships moored to asteroids": [() => mining(), 120],
        "a carrier and its fighters": [() => beamCarrier(), 15],
        "a duel": [() => duel(), 40],
    };
    for (const [name, [make, seconds]] of Object.entries(BATTLES)) {
        let ready: Battle | undefined;
        // Over the middle of each ship in turn, and across the edge of it.
        it.each([0, 0.5, 1])(`leaves nothing across its edge, ${name}, %d of its radius off`, (share) => {
            if (ready === undefined) run((ready = make()), seconds * 60);
            const started = ready;
            const { ships, world } = started;
            let cuts = 0;
            for (let i = 0; i < ships.alive.length && cuts < 6; i++) {
                if (!ships.isAlive(i)) continue;
                cuts++;
                const battle = cloneBattle(started);
                const b = world.bodies.indexOf(ships.body(i));
                const { x, y, vx, vy, radius } = world.bodies;
                const reach = Math.max(20, 1.2 * radius[b]!);
                const at = { x: x[b]! + share * reach, y: y[b]!, vx: vx[b]!, vy: vy[b]!, radius: reach };
                // Leaving first, as if it had long been there, then coming.
                const leaving = cloneBattle(battle);
                give(leaving, visit({ ...at, comesIn: 1 / 60, stays: 1 / 60 }));
                leaving.probe.state = ProbeState.Here;
                leaving.probe.leavesAt = leaving.world.tick + 1;
                run(leaving, 1);
                const carried = leaving.carried!;
                for (const m of corners(leaving)) if (!m.kernel) expect(m.least).toBeGreaterThanOrEqual(reach - 1e-6);
                for (const m of corners(carried)) expect(m.most).toBeLessThanOrEqual(reach + 1e-6);
                give(battle, visit({ ...at, comesIn: 1 / 60, stays: 5 }));
                run(battle, 1);
                for (const m of corners(battle)) if (!m.kernel) expect(m.least).toBeGreaterThanOrEqual(reach - 1e-6);
                for (const each of [leaving, carried, battle]) {
                    run(each, 240);
                    const { bodies } = each.world;
                    for (let k = 0; k < bodies.highWater; k++) {
                        if (bodies.alive[k] === 1) expect(Number.isFinite(bodies.x[k]! + bodies.vy[k]! + bodies.angle[k]!)).toBe(true);
                    }
                }
            }
            expect(cuts).toBeGreaterThan(0);
        });
    }
});

describe("a snapshot of a probe's stop", () => {
    const seen = (battle: Battle): Snapshot =>
        capture(new Snapshot(), battle.world, battle.ships, battle.projectiles, battle.beams, battle.wells, undefined, battle.probe);
    const probes = (snapshot: Snapshot): number =>
        snapshot.ships.slice(0, snapshot.shipCount).filter((ship) => ship.probe === true && ship.rock === undefined).length;

    it("counts down to its coming, then to its leaving, then shows nothing", () => {
        const battle = probe();
        const { comesIn, stays, radius } = PROBE_STOP;
        run(battle, 60);
        const coming = seen(battle);
        expect(coming.probe).toMatchObject({ coming: true, body: -1, radius });
        expect(coming.probe!.seconds).toBeCloseTo(comesIn - 1, 1);
        expect(probes(coming)).toBe(0);

        run(battle, comesIn * 60);
        const here = seen(battle);
        expect(here.probe!.coming).toBe(false);
        expect(here.probe!.seconds).toBeCloseTo(stays - 1, 1);
        expect(probes(here)).toBe(1);
        const ship = here.ships.find((each) => each.probe === true)!;
        expect(here.probe!.body).toBe(ship.body);
        expect([here.probe!.x, here.probe!.y]).toEqual([ship.x, ship.y]);

        // Seen in a turned frame, the circle stays round the probe.
        const turned = snapshotIn({ x: 300, y: -40, angle: 2 }, here);
        const inFrame = turned.ships.find((each) => each.probe === true)!;
        expect(turned.probe!.x).toBeCloseTo(inFrame.x);
        expect(turned.probe!.y).toBeCloseTo(inFrame.y);

        run(battle, stays * 60);
        expect(seen(battle).probe).toBeNull();
        expect(probes(seen(battle))).toBe(0);
        // It goes on with what it carries off, with no circle there.
        expect(seen(battle.carried!).probe).toBeNull();
        expect(probes(seen(battle.carried!))).toBe(1);
    });

    it("flashes as it comes, and on both sides of its leaving", () => {
        const battle = probe();
        run(battle, battle.probe.comesAt - 1);
        expect(seen(battle).jump).toBeNull();
        run(battle, 1);
        const { middle, radius } = battle.probe;
        const came = seen(battle).jump!;
        expect(came).toEqual({ x: middle.x, y: middle.y, radius, age: 0, along: false });
        expect(jumpFlash(came)).toBe(1);
        const turned = snapshotIn({ x: 300, y: -40, angle: 2 }, seen(battle));
        expect([turned.jump!.x, turned.jump!.y]).toEqual([turned.probe!.x, turned.probe!.y]);
        run(battle, Math.ceil(JUMP_FLASH * 60));
        expect(jumpFlash(seen(battle).jump!)).toBe(0);
        run(battle, battle.probe.leavesAt - battle.world.tick);
        for (const each of [battle, battle.carried!]) expect(jumpFlash(seen(each).jump!)).toBe(1);
        // Only what it carried off is left with nothing but its circle.
        expect(seen(battle).jump!.along).toBe(false);
        expect(seen(battle.carried!).jump!.along).toBe(true);
    });
});

describe("what runs into a probe", () => {
    it.each([0.5, 1.5, 12])("bounces off at %d m/s, torn open as it is, and never joins onto it", (speed) => {
        const wreck: Blueprint = { name: "Wreck", modules: [{ kind: "core", x: 0, y: 0, length: 4, width: 4 }, block(4)] };
        const battle = makeBattle({ seed: 1, ridesProbe: true }, (ships, world) => {
            ships.spawn(world, { design: compileBlueprint(wreck), x: 400, y: 0, angle: 0, team: 0 });
        });
        give(battle, visit({ stays: 60 }));
        run(battle, 65);
        const { ships, world, probe } = battle;
        const { bodies } = world;
        const b = bodies.indexOf(ships.body(0));
        for (let m = 0; m < 2; m++) ships.damage.absorb(b, m, 0.8 * ships.damage.capacityOf(b, m));
        expect(ships.damage.ragged(b, 0)).toBe(true);
        const p = bodies.indexOf(ships.body(probe.ship));
        const [x, y] = [bodies.x[p]!, bodies.y[p]!];
        // Its near end just against the probe, whichever way that has turned.
        bodies.x[b] = x + 0.86 * PROBE_RADIUS + 2 + ships.currentStructure(0).centreOfMassX;
        bodies.y[b] = y;
        bodies.vx[b] = -speed;
        bodies.vy[b] = 0;
        let touched = false;
        for (let n = 0; n < 120; n++) {
            battle.step();
            for (let k = 0; k < battle.collisions.contacts.count; k++)
                touched ||= battle.collisions.contacts.a[k] === p || battle.collisions.contacts.b[k] === p;
        }
        expect(touched).toBe(true);
        expect(ships.isAlive(0)).toBe(true);
        expect(ships.currentStructure(probe.ship).modules.length).toBe(1);
        expect(bodies.vx[b]).toBeGreaterThan(0);
        expect([bodies.x[p], bodies.y[p]]).toEqual([x, y]);
    });
});

describe("a pilot at the hump at a probe's edge", () => {
    it("asks for exactly what cancels the probe's push where it is, either side of the edge", () => {
        const battle = makeBattle({ seed: 1, ridesProbe: true }, (ships, world) => {
            for (const x of [600, -600]) ships.spawn(world, { design: compileBlueprint(BEAM_CARRIER), x, y: 0, angle: 0, team: 0 });
        });
        give(battle, visit({ radius: 250, stays: 400 }));
        while (battle.probe.state !== ProbeState.Here || battle.probe.wave !== 0) battle.step();
        const { ships, world, probe } = battle;
        for (const i of [0, 1]) {
            const b = world.bodies.indexOf(ships.body(i));
            world.bodies.x[b] = i === 0 ? 270 : -230;
            world.bodies.y[b] = 0;
        }
        battle.step();
        for (const i of [0, 1]) {
            probe.steadyAt(i === 0 ? 270 : -230, 0);
            // Pushed out outside the edge, and in inside it: +x both times.
            expect(probe.pushX).toBeGreaterThan(0.5);
            expect(ships.holdAx[i]).toBeCloseTo(-probe.pushX, 9);
        }
    });
});

describe("a ship that would fight from further off than its bubble has room for", () => {
    it("fights with its bow to its enemy, not backed against the edge and burning outwards", () => {
        const battle = probeDuel(1);
        run(battle, battle.probe.leavesAt - battle.world.tick + 60 * 60);
        const { ships } = battle;
        const { bodies } = battle.world;
        const [us, them] = [0, 1].map((i) => bodies.indexOf(ships.body(i))) as [number, number];
        for (let n = 0; n < 30; n++) {
            run(battle, 60);
            const bearing = Math.atan2(bodies.y[them]! - bodies.y[us]!, bodies.x[them]! - bodies.x[us]!);
            expect(Math.cos(bearing - bodies.angle[us]!)).toBeGreaterThan(0.9);
        }
    });
});

describe("a heavy ship told to approach a probe", () => {
    it.each([
        ["Beam Carrier", BEAM_CARRIER],
        ["Rail Gunship", RAIL_GUNSHIP],
    ])("gets in on the speed it comes with, and settles there, as a %s", (_, blueprint) => {
        const design = compileBlueprint(blueprint);
        const battle = makeBattle({ seed: 1, ridesProbe: true }, (ships, world) => {
            ships.spawn(world, { design, x: 600, y: 0, angle: Math.PI, team: 0 });
        });
        give(battle, visit({ radius: 250, stays: 400 }));
        give(battle, { kind: "order", ships: [0], order: { kind: "approachProbe", target: NO_TARGET }, append: false });
        run(battle, 170 * 60);
        const { bodies } = battle.world;
        const b = bodies.indexOf(battle.ships.body(0));
        expect(Math.hypot(bodies.x[b]!, bodies.y[b]!) + design.radius).toBeLessThan(250);
        expect(Math.hypot(bodies.vx[b]!, bodies.vy[b]!)).toBeLessThan(1);
    });
});

describe("a Replicator by a probe", () => {
    it("does not go to anchor to it, as nothing can take hold of it", () => {
        const battle = makeBattle({ seed: 1, ridesProbe: true }, (ships, world) => {
            ships.spawn(world, { design: compileBlueprint(REPLICATOR), x: 300, y: 0, angle: Math.PI, team: 0 });
        });
        give(battle, visit({ stays: 400 }));
        for (let n = 0; n < 60 * 60; n++) {
            battle.step();
            if (battle.probe.ship >= 0) expect(battle.ships.salvaging[0]).not.toBe(battle.probe.ship);
        }
    });
});

describe("the glow of a probe's pushes", () => {
    it("goes by the height of the hill whose slope is its push there, while it stays and in its bubble", () => {
        const battle = makeBattle({ seed: 1, ridesProbe: true }, (ships, world) => {
            ships.spawn(world, { design: compileBlueprint(CORVETTE), x: 60, y: 0, angle: 0, team: 0 });
        });
        give(battle, visit({ stays: 6 }));
        const { probe } = battle;
        const matches = (): void => {
            for (const out of [5, 20, 50, 76, 90, 97, 110]) {
                if (probe.along && out > 100) continue;
                probe.pushHull(probe.middle.x + out, probe.middle.y);
                const height = (at: number): number => steadyHeight(at, 100, probe.along);
                expect(probe.pushX).toBeCloseTo((height(out - 1e-3) - height(out + 1e-3)) / 2e-3, 4);
            }
        };
        run(battle, 100);
        expect(probe.state).toBe(ProbeState.Here);
        expect(probe.wave).toBe(0);
        matches();
        while (!probe.along) battle.step();
        run(battle, 3 * 60);
        matches();
    });

    it("is brightest right along its circle's edge, level there, and fades either side", () => {
        const glow = (out: number): number => pushGlow(steadyHeight(out, 100, false));
        for (const off of [1, 5, 10, 20]) {
            for (const side of [-1, 1]) expect(glow(100 + side * off)).toBeLessThan(glow(100 + side * (off - 1)));
        }
        expect(glow(100) - glow(100.1)).toBeLessThan(1e-4);
        expect(glow(125)).toBe(0);
    });

    it("is brighter the higher up, and never past solid white", () => {
        const glows = [0, 1, 3, 15, 2000].map(pushGlow);
        expect(glows[0]).toBe(0);
        for (let k = 1; k < glows.length; k++) expect(glows[k]).toBeGreaterThan(glows[k - 1]!);
        expect(glows.at(-1)).toBeLessThanOrEqual(1);
    });
});
