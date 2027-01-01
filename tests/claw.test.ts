import { describe, expect, it } from "vitest";
import {
    CLAW_FIRM,
    CLAW_GRIP_RATE,
    clawRate,
    compileBlueprint,
    DAMAGE_ENERGY_PER_KG,
    DOCK_HOLD,
    joints,
    JOINT_IMPULSE_PER_AREA,
    moduleStats,
    CLAW_PUMP_PER_METRE,
    CLAW_TUBE_CUT_TIME,
    CLAW_TUBE_REACH_TIME,
    capture,
    NEUTRAL_TEAM,
    rockModule,
    Snapshot,
    TubeFlow,
    type Blueprint,
    type Ships,
    weldFactor,
    bodySpec,
    clawReach,
    MAX_CLAW_REACH,
    moduleProblem,
    modulesAlong,
    HullPath,
    type ModuleSpec,
} from "../sim/index.js";
import { ARMS_A, ARMS_B, Stab } from "../sim/collision.js";
import { makeBattle } from "../scenarios/battle.js";
import { CORVETTE } from "../scenarios/blueprints.js";
import type { World } from "../sim/world.js";

/** A core, a tank behind it and a claw on its bow: something that drinks from wrecks. */
const LEECH: Blueprint = {
    name: "Leech",
    modules: [
        { kind: "core", x: 0, y: 0, length: 3, width: 3 },
        { kind: "tank", x: -3.5, y: 0, length: 4, width: 3 },
        { kind: "claw", x: 2, y: 0, angle: 0, length: 1, width: 2 },
    ],
};
/** Steps from a claw taking hold to its tube being through. */
const THROUGH = (CLAW_TUBE_REACH_TIME + CLAW_TUBE_CUT_TIME) * 60;
const TANK = 1;
const CLAW = 2;
/** What the leech's tanks have room for, kg. */
const ROOM = 500;

const leech = compileBlueprint(LEECH);
const corvette = compileBlueprint(CORVETTE);

/** Bring a module down to this integrity, 1 whole and 0 spent. */
function wear(ships: Ships, world: World, ship: number, module: number, integrity: number): void {
    const body = world.bodies.indexOf(ships.body(ship));
    const capacity = ships.currentStructure(ship).modules[module]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG;
    ships.damage.absorb(body, module, capacity * (1 - integrity) - ships.damage.absorbedAt(body, module));
}

/** Knock out every core and spend everything else, so whatever the claw meets it takes. */
function wreck(ships: Ships, world: World, ship: number, cores = 0.3): void {
    const design = ships.currentStructure(ship);
    for (let m = 0; m < design.modules.length; m++) wear(ships, world, ship, m, design.modules[m]!.spec.kind === "core" ? cores : 0);
}

interface Setup {
    /** Turn the leech round, so its stern meets the other hull. */
    astern?: boolean;
    /** The other hull is a live ship on the leech's side. */
    friend?: boolean;
    /** The other hull is a live enemy, its cores sound. */
    live?: boolean;
}

/** A dry leech drifting bow first into a corvette's stern at `closing` m/s: its bow is all gun barrel, which no claw closes on. */
function approach(closing: number, setup: Setup = {}): ReturnType<typeof makeBattle<{ a: number; b: number }>> {
    return makeBattle({ seed: 1, pilots: false }, (ships, world) => {
        const gap = leech.radius + corvette.radius + 1;
        const a = ships.spawn(world, { design: leech, x: -gap / 2, y: 0, angle: setup.astern === true ? Math.PI : 0, vx: closing / 2 });
        const b = ships.spawn(world, {
            design: corvette,
            x: gap / 2,
            y: 0,
            angle: 0,
            vx: -closing / 2,
            team: setup.friend === true ? 0 : 1,
        });
        // Room for a few seconds' pumping.
        const body = world.bodies.indexOf(ships.body(a));
        ships.fuel.vent(body, TANK, ROOM);
        if (setup.friend !== true) wreck(ships, world, b, setup.live === true ? 1 : 0.3);
        return { a, b };
    });
}

function runUntil(run: ReturnType<typeof approach>, done: () => boolean, seconds = 30): void {
    for (let s = 0; s < seconds * 60 && !done(); s++) run.step();
}

describe("a claw", () => {
    it("is a box with jaws and a pump, pumping more the wider it is", () => {
        const narrow = moduleStats({ kind: "claw", x: 0, y: 0, angle: 0, length: 1, width: 2, reach: 1 });
        const wide = moduleStats({ kind: "claw", x: 0, y: 0, angle: 0, length: 1, width: 4, reach: 1 });
        expect(narrow.pumpRate).toBeCloseTo(2 * CLAW_PUMP_PER_METRE, 9);
        expect(wide.pumpRate).toBeCloseTo(2 * narrow.pumpRate, 9);
        expect(narrow.fuel).toBe(0);
        expect(narrow.fittingMass).toBeGreaterThan(0);
    });

    it("is likelier to take torn metal than sound", () => {
        expect(clawRate(1, CLAW_FIRM, 0)).toBeCloseTo(CLAW_GRIP_RATE, 9);
        expect(clawRate(0, CLAW_FIRM, 0)).toBeGreaterThan(clawRate(1, CLAW_FIRM, 0));
    });

    it("is likeliest to close pressed in firmly, but not harder than its arms can stop", () => {
        const best = clawRate(1, CLAW_FIRM, 0);
        expect(clawRate(1, 0, 0)).toBeGreaterThan(0);
        expect(clawRate(1, 0, 0)).toBeLessThan(best / 2);
        expect(clawRate(1, 10 * CLAW_FIRM, 0)).toBeCloseTo(best, 9);
        expect(clawRate(1, 10 * CLAW_FIRM, 1)).toBeLessThan(best / 2);
    });
});

describe("gripping a wreck", () => {
    it("closes on it faster than torn metal hooks, with a seam that holds harder", () => {
        const run = approach(3);
        runUntil(run, () => run.totalWelded > 0);
        expect(run.totalWelded).toBe(1);
        expect(run.ships.body(run.a)).toBe(run.ships.body(run.b));
        const design = run.ships.currentStructure(run.a);
        const seam = design.seams!.find((s) => s.dock === "claw")!;
        expect(design.modules[seam.a]!.spec.kind).toBe("claw");
        const joint = joints(design).find((j) => j.dock === true)!;
        const thickness = Math.min(design.modules[joint.a]!.stats.wallThickness, design.modules[joint.b]!.stats.wallThickness);
        // Across the whole jaw.
        expect(joint.width).toBe(leech.modules[CLAW]!.spec.width);
        const [a, b] = [design.modules[joint.a]!, design.modules[joint.b]!];
        const factor = weldFactor(a, b);
        expect(joint.strength).toBeCloseTo(joint.width * thickness * JOINT_IMPULSE_PER_AREA * DOCK_HOLD * factor, 3);
    });

    it("pumps the wreck dry into its own tanks, the hull weighing the same, and lets go when full", () => {
        const run = approach(3);
        runUntil(run, () => run.totalWelded > 0);
        const body = (): number => run.world.bodies.indexOf(run.ships.body(run.a));
        const own = (): number => run.ships.fuel.pieceHeld(body(), CLAW);
        const mass = run.world.bodies.mass[body()]!;
        const held = own();
        for (let s = 0; s < THROUGH + 2; s++) run.step();
        expect(own()).toBeGreaterThan(held);
        expect(run.world.bodies.mass[body()]!).toBeCloseTo(mass, 3);
        runUntil(run, () => run.ships.body(run.a) !== run.ships.body(run.b));
        expect(run.ships.body(run.a)).not.toBe(run.ships.body(run.b));
        // Let go full.
        expect(run.ships.fuel.left(body())).toBeCloseTo(
            leech.modules.reduce((sum, m) => sum + m.stats.fuel, 0),
            3,
        );
    });

    it("takes hold coming in at half a metre a second", () => {
        const slow = approach(0.5);
        runUntil(slow, () => holding(slow), 20);
        expect(holding(slow)).toBe(true);
    });

    it("bends its arms coming in too hard, and hardly at all coming in gently", () => {
        const worn = (speed: number): number => {
            const run = approach(speed);
            let most = 0;
            for (let t = 0; t < 30 * 60 && run.totalWelded === 0; t++) {
                run.step();
                if (run.totalWelded === 0) most = run.ships.damage.absorbedAt(run.world.bodies.indexOf(run.ships.body(run.a)), CLAW);
            }
            return most;
        };
        expect(worn(7)).toBeGreaterThan(10 * worn(1.5));
    });

    it("bites what it closes on", () => {
        const sound = approach(3);
        const before = new Map<number, number>();
        const wreckBody = sound.world.bodies.indexOf(sound.ships.body(sound.b));
        for (let m = 0; m < corvette.modules.length; m++) before.set(m, sound.ships.damage.absorbedAt(wreckBody, m));
        runUntil(sound, () => sound.totalWelded > 0);
        const merged = sound.world.bodies.indexOf(sound.ships.body(sound.a));
        const seam = sound.ships.currentStructure(sound.a).seams!.find((s) => s.dock === "claw")!;
        const offset = leech.modules.length;
        expect(sound.ships.damage.absorbedAt(merged, seam.b)).toBeGreaterThan(before.get(seam.b - offset)!);
    });
});

/** Whether the leech's claw holds anything: torn metal may still hook on a slow bounce. */
function holding(run: ReturnType<typeof approach>): boolean {
    return run.ships.currentStructure(run.a).seams?.some((seam) => seam.dock === "claw") === true;
}

describe("gripping a live enemy", () => {
    it("drinks from it while both ride the one body", () => {
        const run = approach(3, { live: true });
        runUntil(run, () => run.totalWelded > 0);
        expect(run.ships.body(run.a)).toBe(run.ships.body(run.b));
        expect(run.ships.isAlive(run.b)).toBe(true);
        const body = run.world.bodies.indexOf(run.ships.body(run.a));
        const held = run.ships.fuel.pieceHeld(body, CLAW);
        for (let s = 0; s < THROUGH + 2; s++) run.step();
        expect(run.ships.fuel.pieceHeld(body, CLAW)).toBeGreaterThan(held);
    });
});

describe("a claw's fuel tube", () => {
    const tube = (run: ReturnType<typeof approach>): { stage: number; flow: TubeFlow } => {
        const snapshot = new Snapshot();
        capture(snapshot, run.world, run.ships, run.projectiles, run.beams);
        const view = snapshot.ships.slice(0, snapshot.shipCount).find((s) => s.ship === run.a)!;
        const claw = view.currentStructure.modules.findIndex((m) => m.spec.kind === "claw");
        return { stage: view.clawTube![claw]!, flow: view.clawFlow![claw]! };
    };
    const own = (run: ReturnType<typeof approach>): number =>
        run.ships.fuel.pieceHeld(run.world.bodies.indexOf(run.ships.body(run.a)), CLAW);

    it("goes out and cuts in before any fuel comes, and comes back in before the claw lets go", () => {
        const run = approach(3);
        runUntil(run, () => run.totalWelded > 0);
        const held = own(run);
        let last = tube(run).stage;
        expect(last).toBeLessThan(0.1);
        for (let s = 0; s < THROUGH - 2; s++) {
            run.step();
            expect(tube(run).stage).toBeGreaterThanOrEqual(last);
            last = tube(run).stage;
            expect(tube(run).flow).toBe(TubeFlow.None);
            expect(own(run)).toBe(held);
        }
        expect(last).toBeGreaterThan(1.9);
        for (let s = 0; s < 4; s++) run.step();
        expect(tube(run)).toEqual({ stage: 2, flow: TubeFlow.Fuel });
        expect(own(run)).toBeGreaterThan(held);
        // Done, its tube comes in while it still holds on, and only then does it let go.
        runUntil(run, () => tube(run).stage < 1);
        let steps = 0;
        for (; holding(run) && steps < 200; steps++) {
            const before = tube(run).stage;
            // Burning some does not send it out again.
            const body = run.world.bodies.indexOf(run.ships.body(run.a));
            run.ships.fuel.drain(body, CLAW, 1);
            run.step();
            expect(tube(run).stage).toBeLessThanOrEqual(before);
            expect(tube(run).flow).toBe(TubeFlow.None);
        }
        expect(steps).toBeGreaterThan(CLAW_TUBE_REACH_TIME * 60 - 5);
        expect(steps).toBeLessThan(CLAW_TUBE_REACH_TIME * 60 + 5);
        expect(tube(run).stage).toBe(0);
    });

    it("comes in first when the claw is told to let go with fuel still to be had", () => {
        const run = approach(3);
        runUntil(run, () => run.totalWelded > 0);
        runUntil(run, () => tube(run).flow === TubeFlow.Fuel);
        run.ships.lettingGo[run.a] = 1;
        run.step();
        const held = own(run);
        for (let s = 0; s < CLAW_TUBE_REACH_TIME * 60 - 5; s++) run.step();
        expect(holding(run)).toBe(true);
        expect(own(run)).toBe(held);
        for (let s = 0; s < 10; s++) run.step();
        expect(holding(run)).toBe(false);
    });

    it("comes in before a claw melting ice lets go of its rock", () => {
        const rock = compileBlueprint({ name: "Rock", modules: [rockModule([0, -10, 20, -10, 20, 10, 0, 10], 0, 0.5)] });
        const run = makeBattle({ seed: 1, pilots: false }, (ships, world) => {
            const a = ships.spawn(world, { design: leech, x: -leech.radius - 2, y: 0, angle: 0, vx: 3 });
            const b = ships.spawn(world, { design: rock, x: rock.centreOfMassX, y: 0, angle: 0, team: NEUTRAL_TEAM });
            ships.fuel.vent(world.bodies.indexOf(ships.body(a)), TANK, ROOM);
            return { a, b };
        });
        runUntil(run, () => tube(run).flow === TubeFlow.Ice);
        expect(tube(run)).toEqual({ stage: 2, flow: TubeFlow.Ice });
        expect(run.ships.mooredClaw[run.a]).toBe(CLAW);
        // Full, it has no more to do there.
        run.ships.fuel.add(run.world.bodies.indexOf(run.ships.body(run.a)), TANK, 2 * ROOM);
        for (let s = 0; s < CLAW_TUBE_REACH_TIME * 60 - 5; s++) run.step();
        expect(run.ships.mooredClaw[run.a]).toBe(CLAW);
        for (let s = 0; s < 10; s++) run.step();
        expect(run.ships.mooredClaw[run.a]).toBe(-1);
        expect(tube(run).stage).toBe(0);
    });

    it("stays in with no fuel to be had", () => {
        const run = approach(3);
        runUntil(run, () => run.totalWelded > 0);
        const body = run.world.bodies.indexOf(run.ships.body(run.a));
        const seam = run.ships.currentStructure(run.a).seams!.find((s) => s.dock === "claw")!;
        run.ships.fuel.drain(body, seam.b, 1e9);
        // What it set out in the step before the wreck was drained, it takes back.
        run.step();
        for (let s = 0; s < 30; s++) {
            run.step();
            expect(tube(run).stage).toBe(0);
        }
    });
});

describe("what a claw will not take", () => {
    it("a ram hard enough to drive it in to its full depth", () => {
        const run = approach(30);
        runUntil(run, () => holding(run), 10);
        expect(holding(run)).toBe(false);
        expect(run.totalContacts).toBeGreaterThan(0);
    });

    it("anything its bow does not meet", () => {
        const run = approach(3, { astern: true });
        runUntil(run, () => holding(run), 10);
        expect(holding(run)).toBe(false);
        expect(run.totalContacts).toBeGreaterThan(0);
    });

    it("a friend", () => {
        const run = approach(3, { friend: true });
        runUntil(run, () => holding(run), 10);
        expect(holding(run)).toBe(false);
        expect(run.totalContacts).toBeGreaterThan(0);
    });
});

describe("a claw's arms", () => {
    const CLAW_SHIP: Blueprint = {
        name: "Claw",
        modules: [
            { kind: "core", x: 0, y: 0, length: 3, width: 3 },
            { kind: "claw", x: 2, y: 0, angle: 0, length: 1, width: 2, reach: 1 },
        ],
    };
    const design = compileBlueprint(CLAW_SHIP);
    const claw = design.modules[1]!;

    it("reach out of its block, as far as it is wide where it does not say", () => {
        const spec: ModuleSpec = { kind: "claw", x: 0, y: 0, angle: 0, length: 1, width: 3 };
        expect(clawReach(spec)).toBe(3);
        expect(bodySpec(spec)).toMatchObject({ length: 4, x: 1.5 });
        expect(bodySpec({ ...spec, reach: 4 }).length).toBe(5);
        expect(moduleProblem({ ...spec, reach: 0 })).toMatch(/reach/);
        expect(moduleProblem({ ...spec, reach: MAX_CLAW_REACH + 1 })).toMatch(/reach/);
    });

    it("let shots through, and its block does not", () => {
        const path = new HullPath();
        // Across the arms, then across the block behind them.
        const across = (along: number): number => {
            const x = claw.x + along;
            modulesAlong(design, x, -5, x, 5, path);
            return path.count;
        };
        expect(across(0.5)).toBe(0);
        expect(across(-0.5)).toBe(1);
    });

    /** A claw ship at `gap` from bow tip to a plate's face, coming on at `speed`, and how deep its arms got. */
    function sink(speed: number, mass = 20): { deepest: number; hard: boolean } {
        const plate = compileBlueprint({
            name: "Plate",
            modules: [{ kind: "core", x: 0, y: 0, length: 4, width: mass }],
        });
        const run = makeBattle({ seed: 1, pilots: false }, (ships, world) => {
            const front = claw.x + claw.spec.length / 2;
            const a = ships.spawn(world, { design, x: -2 - front - 0.2, y: 0, angle: 0, vx: speed });
            // A friend, so the claw never closes on it.
            const b = ships.spawn(world, { design: plate, x: 0, y: 0, angle: 0 });
            return { a, b };
        });
        let deepest = 0;
        let hard = false;
        for (let s = 0; s < 600; s++) {
            run.step();
            const contacts = run.collisions.contacts;
            for (let k = 0; k < contacts.count; k++) {
                if ((contacts.outlet[k]! & (ARMS_A | ARMS_B)) === 0) hard = true;
                else deepest = Math.max(deepest, contacts.depth[k]!);
            }
        }
        return { deepest, hard };
    }

    it("sink in halfway to stop a slow ship, and its block meets nothing", () => {
        const { deepest, hard } = sink(1.5);
        expect(deepest).toBeGreaterThan(0.4);
        expect(deepest).toBeLessThan(0.6);
        expect(hard).toBe(false);
    });

    it("cannot stop a fast one, whose block meets it hard", () => {
        expect(sink(30).hard).toBe(true);
    });

    it.each([0.5, 5, 20, 60])("drag on what crosses them at %s m/s, and never close on it", (speed) => {
        const plate = compileBlueprint({ name: "Plate", modules: [{ kind: "core", x: 0, y: 0, length: 4, width: 4 }] });
        const front = claw.x + claw.spec.length / 2;
        for (const deep of [0.1, 0.5, 0.9]) {
            const run = makeBattle({ seed: 1, pilots: false }, (ships, world) => {
                const a = ships.spawn(world, { design, x: 0, y: 0, angle: 0 });
                const b = ships.spawn(world, { design: plate, x: front - deep + 2, y: -3.1, angle: 0, vy: speed, team: 1 });
                wreck(ships, world, b);
                return { a, b };
            });
            let met = false;
            for (let s = 0; s < 60; s++) {
                run.step();
                const contacts = run.collisions.contacts;
                for (let k = 0; k < contacts.count; k++) {
                    met = true;
                    expect(contacts.stab[k]).toBe(Stab.None);
                }
            }
            expect(met).toBe(true);
        }
    });

    it("are gone with the claw", () => {
        const run = approach(1);
        const body = run.world.bodies.indexOf(run.ships.body(run.a));
        expect(run.ships.armsGone(body, CLAW)).toBe(false);
        wear(run.ships, run.world, run.a, CLAW, 0);
        expect(run.ships.armsGone(body, CLAW)).toBe(true);
    });
});
