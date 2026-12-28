import { describe, expect, it } from "vitest";
import { leap } from "../scenarios/leap.js";
import { refitting } from "../scenarios/mending.js";
import { mining } from "../scenarios/mining.js";
import { prologue } from "../scenarios/prologue.js";
import { compileBlueprint, DAMAGE_ENERGY_PER_KG, ROBOT_VIEW_STRIDE, Ships, type Blueprint, type ShipDesign } from "../sim/index.js";
import { CompanionTask, hullAt } from "../sim/companionBody.js";
import { blockIn, robotsOn, ROBOT_WORK_AREA } from "../sim/modules.js";
import { shellOf } from "../sim/rebuild.js";
import { passSpot, spotOn as shipSpotOn } from "../sim/shipRobotViews.js";
import {
    crawl,
    doorBetween,
    footholdOf,
    pathTo,
    RobotMode,
    robotOn,
    sharesOut,
    spot,
    spotOn,
    standsBy,
    walk,
    walkTime,
    type Robot,
} from "../sim/robots.js";

/** Three hull plates in a row along x, 10 m long and 6 m wide, and a core beside the first. */
const ROW: Blueprint = {
    name: "Row",
    modules: [
        { kind: "core", x: 0, y: 8, length: 6, width: 10 },
        { kind: "structure", x: 0, y: 0, length: 10, width: 6 },
        { kind: "structure", x: 10, y: 0, length: 10, width: 6 },
        { kind: "structure", x: 20, y: 0, length: 10, width: 6 },
    ],
};

describe("a robot passing over a module", () => {
    it("keeps near the straight way through it, not out at its own spot", () => {
        const design = compileBlueprint(ROW);
        const ships = new Ships();
        const path = Int32Array.of(1, 2, 3);
        for (let tag = 0; tag < 20; tag++) {
            expect(passSpot(ships, design, path, 1, tag)).toBe(true);
            const pass = { x: ships.spotX, y: ships.spotY };
            shipSpotOn(ships, design, 2, tag);
            // Across the row, a fifth of how far its own spot strays.
            expect(Math.abs(pass.y)).toBeLessThanOrEqual(Math.abs(ships.spotY) * 0.2 + 1e-9);
            expect(Math.abs(pass.x)).toBeLessThanOrEqual(Math.abs(ships.spotX) * 0.2 + 1e-9);
        }
    });

    it("is walked at a steady pace along the way it is drawn, so arrives just as planned", () => {
        const design = compileBlueprint(ROW);
        const n = design.modules.length;
        const dist = new Float64Array(n);
        const prev = new Int32Array(n);
        walk(design, 1, dist, prev, () => true);
        const path = pathTo(prev, dist, 3)!;
        for (let tag = 0; tag < 10; tag++) {
            const robot = { path, leg: 0, along: 0, at: 1, tag } as unknown as Robot;
            const time = walkTime(design, prev, 3, tag);
            crawl(design, robot, time * 0.999);
            expect(robot.leg).toBeLessThan(path.length - 1);
            crawl(design, robot, time * 0.002);
            expect(robot.leg).toBe(path.length - 1);
            expect(robot.at).toBe(3);
        }
    });
});

/** A core with a part too small to stand on behind it, one big enough beside that, and a boom of two thin struts ahead. */
const FITTED: Blueprint = {
    name: "Fitted",
    modules: [
        { kind: "core", x: 0, y: 0, length: 4, width: 4 },
        { kind: "structure", x: -2.375, y: 1, length: 0.75, width: 0.5 },
        { kind: "structure", x: -2.5, y: -1, length: 1, width: 1 },
        { kind: "structure", x: 3, y: 0, length: 2, width: 0.5 },
        { kind: "structure", x: 5, y: 0, length: 2, width: 0.5 },
    ],
};

describe("a robot at a part too small to stand on", () => {
    const design = compileBlueprint(FITTED);
    const [CORE, SMALL, BIG, STRUT, FAR] = [0, 1, 2, 3, 4] as const;

    it("stands on what it is welded to, or on the part itself where that is big enough or nothing beside it is", () => {
        expect([SMALL, BIG, STRUT, FAR, CORE].map((m) => footholdOf(design, m))).toEqual([CORE, -1, CORE, -1, -1]);
        // The companion is bigger, and needs more room.
        expect(footholdOf(design, BIG, 1.2)).toBe(CORE);
    });

    it("stands by the part, on the core, apart from the others at it", () => {
        const ships = new Ships();
        const part = design.modules[SMALL]!;
        const core = design.modules[CORE]!;
        const spots = new Set<string>();
        for (let tag = 0; tag < 10; tag++) {
            shipSpotOn(ships, design, SMALL, tag);
            const x = part.x + ships.spotX - core.x;
            const y = part.y + ships.spotY - core.y;
            expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThan(2);
            expect(Math.hypot(ships.spotX, ships.spotY)).toBeLessThan(1.5);
            spots.add(`${x.toFixed(3)},${y.toFixed(3)}`);
        }
        expect(spots.size).toBeGreaterThan(5);
    });

    it("goes with the core if that is destroyed, not with the part", () => {
        const robot = { path: null, leg: 0, along: 0, at: SMALL, bay: CORE, away: -1, tag: 3, mode: RobotMode.Working } as unknown as Robot;
        expect(robotOn(design, robot)).toBe(CORE);
        expect(robotOn(design, { ...robot, at: BIG })).toBe(BIG);
        // Too small for the companion, which is bigger, all the same.
        expect(robotOn(design, { ...robot, at: BIG, companion: true })).toBe(CORE);
    });

    it("walks no further than the edge, and takes as long as planned", () => {
        const n = design.modules.length;
        const dist = new Float64Array(n);
        const prev = new Int32Array(n);
        walk(design, CORE, dist, prev, () => true);
        const path = pathTo(prev, dist, SMALL)!;
        const robot = { path, leg: 0, along: 0, at: CORE, tag: 3 } as unknown as Robot;
        const time = walkTime(design, prev, SMALL, 3);
        crawl(design, robot, time * 0.999);
        expect(robot.at).toBe(CORE);
        crawl(design, robot, time * 0.002);
        expect(robot.at).toBe(SMALL);
    });
});

describe("a robot out on a rock", () => {
    it("is left behind as a hull remade without its bay takes the rest", () => {
        const run = mining();
        const b = (): number => run.world.bodies.indexOf(run.ships.body(0));
        const away = (): Robot[] => (run.ships.robots.on(b()) ?? []).filter((r) => r.away >= 0);
        for (let i = 0; i < 120 * 60 && away().length === 0; i++) run.step();
        const bays = new Set(away().map((r) => r.bay));
        expect(bays.size).toBeGreaterThan(0);
        // Out on more rock than its own hull has modules.
        for (const robot of away()) robot.at += 1000;
        const lost = away()[0]!;
        const taken = run.ships.robots.take(b(), (m) => (bays.has(m) ? -1 : m));
        expect(taken).not.toContain(lost);
    });
});

/** A hull with an engine, a gun and a claw each big enough to stand on, two plates either side of the engine's bell, and a small engine. */
const REACHING: Blueprint = {
    name: "Reaching",
    modules: [
        { kind: "core", x: 0, y: 0, length: 6, width: 12 },
        { kind: "engine", x: -5, y: 0, angle: Math.PI, length: 4, width: 4, nozzle: 0.5 },
        { kind: "hullGun", x: 5, y: 3, angle: 0, length: 4, width: 3 },
        { kind: "claw", x: 4.5, y: -3, angle: 0, length: 3, width: 3 },
        { kind: "engine", x: -3.25, y: 5, angle: Math.PI, length: 0.5, width: 0.5, nozzle: 0.5 },
    ],
};

describe("a robot at a part with a bell, a barrel or a claw's arms", () => {
    const design = compileBlueprint(REACHING);
    const [CORE, ENGINE, GUN, CLAW, SMALL] = [0, 1, 2, 3, 4] as const;
    /** How far along and across module `m` from its block's middle a point from the module's own middle is, m. */
    const inBlock = (m: number, x: number, y: number): [number, number] => {
        const { angle, spec } = design.modules[m]!;
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        return [x * c + y * s - blockIn(spec).along, y * c - x * s];
    };

    it("works on its block alone, wherever on it", () => {
        for (const m of [ENGINE, GUN, CLAW]) {
            const { spec } = design.modules[m]!;
            const { length } = blockIn(spec);
            expect(length).toBeLessThan(spec.length - 0.1);
            const along: number[] = [];
            for (let tag = 0; tag < 40; tag++) {
                spotOn(design, m, tag);
                const [u, v] = inBlock(m, spot.x, spot.y);
                expect(Math.abs(u)).toBeLessThanOrEqual(length / 2);
                expect(Math.abs(v)).toBeLessThanOrEqual(spec.width / 2);
                along.push(u);
            }
            // Either side of its middle, not all up against the end the rest reaches from.
            expect(Math.min(...along)).toBeLessThan(-0.1 * length);
            expect(Math.max(...along)).toBeGreaterThan(0.1 * length);
        }
    });

    it("crosses onto its block, and as many as fit on that may work on it", () => {
        for (const m of [ENGINE, GUN, CLAW]) {
            const module = design.modules[m]!;
            const [x, y] = doorBetween(design, CORE, m)!;
            const [u] = inBlock(m, x - module.x, y - module.y);
            expect(Math.abs(u)).toBeCloseTo(blockIn(module.spec).length / 2, 6);
            expect(robotsOn(module.spec)).toBe(Math.floor((blockIn(module.spec).length * module.spec.width) / ROBOT_WORK_AREA));
        }
    });

    it("judges whether it has room to stand by its block", () => {
        expect(footholdOf(design, SMALL)).toBe(CORE);
        // Long enough only with its bell.
        const { spec } = design.modules[ENGINE]!;
        const between = (blockIn(spec).length + Math.max(spec.length, spec.width)) / 2;
        expect(footholdOf(design, ENGINE, blockIn(spec).length - 0.01)).toBe(-1);
        expect(footholdOf(design, ENGINE, between)).toBe(CORE);
    });

    it("works on all of it while it is only walls, as it is going up", () => {
        const { spec, stats } = design.modules[ENGINE]!;
        const walls = shellOf(spec, stats, 0, 1).spec;
        expect(blockIn(walls)).toEqual({ along: 0, length: spec.length });
    });
});

describe("the companion at a part that is destroyed", () => {
    const energy = (design: ShipDesign, m: number): number => design.modules[m]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG;

    it.each([
        ["just destroyed", 1.01],
        ["blown off the hull", 4],
    ])("lives on, on the core it was building an engine from, with the engine %s", (_, share) => {
        const run = prologue();
        const companion = (): Robot | undefined => (run.ships.robots.on(0) ?? []).find((r) => r.companion);
        const robot = companion()!;
        while (run.ships.hullDesign[0]!.modules[robot.at]!.spec.kind !== "engine") run.step();
        run.ships.damage.absorb(0, robot.at, share * energy(run.ships.hullDesign[0]!, robot.at));
        for (let i = 0; i < 120; i++) run.step();
        expect(companion()).toBe(robot);
        expect(run.ships.hullDesign[0]!.modules[robot.at]).toBeDefined();
    });

    it("lives on, on what a wreck's claw is welded to, with the claw destroyed", () => {
        const run = leap();
        while ((run.ships.leapers[0]?.on ?? -1) < 0 || run.ships.leapers[0]!.robot.mode !== RobotMode.Working) run.step();
        const { robot, on } = run.ships.leapers[0]!;
        const b = run.world.bodies.indexOf(run.ships.body(on));
        const design = run.ships.hullDesign[b]!;
        expect(design.modules[robot.at]!.spec.kind).toBe("claw");
        expect(robotOn(design, robot)).not.toBe(robot.at);
        // Seen standing there, as it is while it works.
        run.step();
        run.ships.damage.absorb(b, robot.at, 1.01 * energy(design, robot.at));
        for (let i = 0; i < 10; i++) run.step();
        expect(run.ships.leapers.length).toBe(1);
        expect(run.ships.leapers[0]!.adrift).toBe(false);
    });
});

describe("robots starting a new module", () => {
    it("walk to the edge it will join on to and reach over that, apart from one another, rather than into what they stand on", () => {
        const run = refitting();
        const { bodies } = run.world;
        const view: number[] = [];
        let starting = 0;
        let last: [Robot, number, number][] = [];
        for (let i = 0; i < 60 * 12; i++) {
            run.step();
            const b = bodies.indexOf(run.ships.body(0));
            const design = run.ships.hullDesign[b]!;
            run.ships.robotViews(0, view);
            const out = (run.ships.robots.on(b) ?? []).filter((r) => r.mode !== RobotMode.Berthed);
            const now: typeof last = [];
            const lit: [number, number][] = [];
            out.forEach((robot, k) => {
                const [x, y, heading] = view.slice(k * ROBOT_VIEW_STRIDE);
                // From the core's middle, as the hull's own moves as it grows.
                const at: [number, number] = [x! + design.centreOfMassX, y! + design.centreOfMassY];
                now.push([robot, ...at]);
                const was = last.find(([r]) => r === robot);
                if (was !== undefined) expect(Math.hypot(at[0] - was[1], at[1] - was[2])).toBeLessThan(0.2);
                if (robot.build < 0 || view[k * ROBOT_VIEW_STRIDE + 6] === CompanionTask.None) return;
                starting++;
                expect(hullAt(design, x!, y!)).toBe(true);
                expect(hullAt(design, x! + 0.7 * Math.cos(heading!), y! + 0.7 * Math.sin(heading!))).toBe(false);
                for (const [ox, oy] of lit) expect(Math.hypot(ox - x!, oy - y!)).toBeGreaterThan(0.3);
                lit.push([x!, y!]);
            });
            last = now;
        }
        expect(starting).toBeGreaterThan(100);
    });
});

describe("robots building a module and taking one apart", () => {
    it("walk onto it one at a time as there is room, back off it as there is not, and on from there, never jumping", () => {
        const run = refitting();
        const { bodies } = run.world;
        const view: number[] = [];
        const sides = { on: 0, beside: 0 };
        let last = new Map<Robot, readonly [number, number, number]>();
        let modules = Infinity;
        let gone = 0;
        let part = -1;
        let size = 0;
        let stood: Robot[] = [];
        for (let i = 0; i < 60 * 130; i++) {
            run.step();
            const b = bodies.indexOf(run.ships.body(0));
            const design = run.ships.hullDesign[b]!;
            if (design.modules.length < modules && i > 0) gone++;
            modules = design.modules.length;
            run.ships.robotViews(0, view);
            const now = new Map<Robot, readonly [number, number, number]>();
            const out = (run.ships.robots.on(b) ?? []).filter((r) => r.mode !== RobotMode.Berthed);
            out.forEach((robot, k) => {
                const [x, y, heading] = view.slice(k * ROBOT_VIEW_STRIDE);
                const at = [x! + design.centreOfMassX, y! + design.centreOfMassY, heading!] as const;
                const was = last.get(robot);
                if (was !== undefined) {
                    if (Math.hypot(at[0] - was[0], at[1] - was[1]) > 0.2) expect.fail(`robot ${robot.tag} jumps at ${i / 60} s`);
                    if (Math.cos(at[2] - was[2]) < Math.cos(0.6)) expect.fail(`robot ${robot.tag} spins at ${i / 60} s`);
                }
                now.set(robot, at);
            });
            last = now;
            const at = out.find((r) => r.mode === RobotMode.Working && r.at === r.target && sharesOut(design, r, r.at))?.at;
            if (at === undefined) {
                part = -1;
                continue;
            }
            const works = out.filter((r) => r.mode === RobotMode.Working && r.target === at && r.build < 0);
            const on = works.filter((r) => standsBy(design, r, at) < 0);
            sides.on += on.length;
            sides.beside += works.length - on.length;
            const { spec } = design.modules[at]!;
            expect(on.length).toBeLessThanOrEqual((blockIn(spec).length * spec.width) / ROBOT_WORK_AREA);
            if (part === at && modules === size) expect(on.filter((r) => !stood.includes(r)).length).toBeLessThanOrEqual(1);
            [part, size, stood] = [at, modules, on];
        }
        expect(gone).toBeGreaterThan(0);
        expect(Math.min(sides.on, sides.beside)).toBeGreaterThan(100);
    });
});
