import { describe, expect, it } from "vitest";
import {
    blueprintProblem,
    compileBlueprint,
    complexityOf,
    MAX_TARGET_RATE,
    mountRethinkSeconds,
    nextLook,
    NO_TARGET,
    parseBlueprint,
    serialiseBlueprint,
    Ships,
    targetRateOf,
    TARGET_RATE_COMPLEXITY,
    World,
    type Blueprint,
    type ModuleKind,
    type ModuleSpec,
} from "../sim/index.js";
import { Rng } from "../sim/rng.js";
import { mutate } from "../evolution/mutate.js";
import { QUASAR } from "../scenarios/blueprints.js";
import { TURRET_GUNSHIP } from "./fixtures.js";

/** `blueprint` with `targetRate` on every module of the kinds given. */
function quickened(blueprint: Blueprint, kinds: readonly ModuleKind[], targetRate: number): Blueprint {
    return { ...blueprint, modules: blueprint.modules.map((m) => ("kind" in m && kinds.includes(m.kind) ? { ...m, targetRate } : m)) };
}

/** A ship facing one enemy, and how often it and its first turret looked for a target in ten seconds. */
function looks(blueprint: Blueprint): { ship: number; turret: number } {
    const world = new World({ dt: 1 / 60, seed: 5 });
    const ships = new Ships();
    world.addForceProvider(ships.forceProvider());
    ships.spawn(world, { design: compileBlueprint(blueprint), x: 0, y: 0, team: 0 });
    ships.spawn(world, { design: compileBlueprint(TURRET_GUNSHIP), x: 600, y: 0, team: 1 });
    const count = { ship: 0, turret: 0 };
    let ship = -1;
    let turret = -1;
    for (let k = 0; k < 600; k++) {
        ships.command(1 / 60, world);
        if (ships.rethinkAt[0] !== ship) count.ship++;
        if (ships.turretRethinkAt[0]![0] !== turret) count.turret++;
        ship = ships.rethinkAt[0]!;
        turret = ships.turretRethinkAt[0]![0]!;
        world.step();
    }
    return count;
}

const TURRETS: readonly ModuleKind[] = ["turret", "beamTurret"];

describe("target rate", () => {
    it("costs a gun and a core complexity for each step past the first, and nothing else any", () => {
        const at = (kind: ModuleKind, targetRate?: number): number => {
            const spec: ModuleSpec = { kind, x: 0, y: 0, length: 4, width: 4 };
            return complexityOf(targetRate === undefined ? spec : { ...spec, targetRate });
        };
        for (const kind of ["turret", "beamTurret", "hullGun", "core"] as const) {
            expect(at(kind, 1)).toBe(at(kind));
            expect(at(kind, 4)).toBe(at(kind) + 3 * TARGET_RATE_COMPLEXITY);
        }
        expect(at("tank", 4)).toBe(at("tank"));
    });

    it("looks more often at every rate, even with a few steps between looks", () => {
        // The shortest usual interval: a fighter's core.
        const counted = Array.from({ length: MAX_TARGET_RATE }, (_, k) => {
            let count = 0;
            let due = 0;
            for (let tick = 0; tick < 6000; tick++) {
                if (tick < due) continue;
                count++;
                due = nextLook(due, tick, 0.25, k + 1, 1 / 60);
            }
            return count;
        });
        counted.forEach((count, k) => expect(count).toBeCloseTo(400 * (k + 1), -1));
    });

    it("speeds up a gun's own choice, and leaves its ship's alone", () => {
        const usual = looks(TURRET_GUNSHIP);
        const quick = looks(quickened(TURRET_GUNSHIP, TURRETS, 4));
        expect(quick.turret).toBeGreaterThan(usual.turret * 2);
        expect(quick.ship).toBe(usual.ship);
    });

    it("speeds up the ship's choice from its core, until that core is out", () => {
        const usual = looks(TURRET_GUNSHIP);
        const core = quickened(TURRET_GUNSHIP, ["core"], 4);
        expect(looks(core).ship).toBeGreaterThan(usual.ship * 2);
        const rateWithout = (): number => {
            const world = new World({ dt: 1 / 60, seed: 5 });
            const ships = new Ships();
            const i = ships.spawn(world, { design: compileBlueprint(core), x: 0, y: 0 });
            expect(ships.targetRate(i)).toBe(4);
            const b = world.bodies.indexOf(ships.body(i));
            for (const c of ships.designs[i]!.cores) ships.damage.absorb(b, c, 1e15);
            return ships.targetRate(i);
        };
        expect(rateWithout()).toBe(1);
    });

    it("goes by the quickest core still working", () => {
        const [first] = QUASAR.modules.filter((m) => "kind" in m && m.kind === "core");
        const design = compileBlueprint({ ...QUASAR, modules: QUASAR.modules.map((m) => (m === first ? { ...m, targetRate: 4 } : m)) });
        const world = new World({ dt: 1 / 60, seed: 5 });
        const ships = new Ships();
        const i = ships.spawn(world, { design, x: 0, y: 0 });
        const b = world.bodies.indexOf(ships.body(i));
        expect(ships.targetRate(i)).toBe(4);
        ships.damage.absorb(
            b,
            design.cores.find((c) => targetRateOf(design.modules[c]!.spec) === 4)!,
            1e15,
        );
        expect(ships.hasControl(i)).toBe(true);
        expect(ships.targetRate(i)).toBe(1);
    });

    it("keeps a gun to its interval with its target lost, or with nothing it can fire on", () => {
        const world = new World({ dt: 1 / 60, seed: 5 });
        const ships = new Ships();
        const design = compileBlueprint(TURRET_GUNSHIP);
        const me = ships.spawn(world, { design, x: 0, y: 0, team: 0 });
        // Far out of every gun's reach, so tracked and never fired on.
        const first = ships.spawn(world, { design, x: 0, y: 30_000, team: 1 });
        ships.spawn(world, { design, x: 0, y: 31_000, team: 1 });
        const step = (): void => {
            ships.command(1 / 60, world);
            world.step();
        };
        for (let k = 0; k < 10; k++) step();
        const due = ships.turretRethinkAt[me]![0]!;
        const mount = design.turrets[0]!;
        const interval = mountRethinkSeconds(mount.mount, mount.gun) * 60;
        expect(ships.turretTarget[me]![0]).toBe(first);
        expect(due).toBeGreaterThan(interval - 1);
        const b = world.bodies.indexOf(ships.body(first));
        for (const core of design.cores) ships.damage.absorb(b, core, 1e15);
        while (world.tick < due) {
            step();
            expect(ships.turretTarget[me]![0]).toBe(NO_TARGET);
        }
        step();
        expect(ships.turretTarget[me]![0]).not.toBe(NO_TARGET);
    });

    it("is written to a file and read back, and refused outside 1 to 8", () => {
        const file = JSON.parse(JSON.stringify(serialiseBlueprint(quickened(TURRET_GUNSHIP, ["core"], 3)))) as unknown;
        const read = compileBlueprint(parseBlueprint(file));
        expect(read.cores.map((c) => targetRateOf(read.modules[c]!.spec))).toEqual(read.cores.map(() => 3));
        for (const bad of [0, 1.5, 9]) expect(blueprintProblem(quickened(TURRET_GUNSHIP, ["core"], bad))).toContain("target rate");
    });

    it("is open to evolution", () => {
        let found = false;
        for (let seed = 1; seed <= 400 && !found; seed++) {
            found = JSON.stringify(mutate(TURRET_GUNSHIP, new Rng(seed)).blueprint).includes("targetRate");
        }
        expect(found).toBe(true);
    });
});
