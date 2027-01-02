import { describe, expect, it } from "vitest";
import { compileBlueprint, expandBlueprint, refitPlan, settleIds, subDesign, type Blueprint } from "../sim/index.js";
import { RobotMode } from "../sim/robots.js";
import { EditorDocument } from "../editor/document.js";
import { makeBattle } from "../scenarios/battle.js";
import { catamaranRefits, MENDER, REBUILDER, REFITTED, refitting } from "../scenarios/mending.js";
import { BEAM_CATAMARAN, CATAMARAN } from "../scenarios/blueprints.js";

/** Refitting a ship from one design to another (ROADMAP.md §8 step 12, slice 2). */

const FROM: Blueprint = settleIds(REBUILDER);

function alone(): ReturnType<typeof makeBattle> & { a: number } {
    return makeBattle({ seed: 1, pilots: false }, (ships, world) => {
        const a = ships.spawn(world, { design: compileBlueprint(FROM), x: 0, y: 0 });
        return { a };
    });
}

const kinds = (list: readonly { spec: { kind: string } }[]): string[] => list.map((m) => m.spec.kind).sort();

describe("a refit", () => {
    it("moves its core: the new one goes up first, the old comes down last, and it is flown throughout", () => {
        const run = alone();
        const top = Math.max(...FROM.modules.map((m) => m.id ?? 0));
        // The core moved from the bow to beside the spine.
        const moved: Blueprint = {
            ...FROM,
            name: "Moved core",
            modules: FROM.modules.map((m) => ("kind" in m && m.kind === "core" ? { ...m, id: top + 1, x: 9, y: 3 } : m)),
        };
        expect(run.ships.refit(run.world, run.a, compileBlueprint(moved))).toBeNull();
        const cores = (): number =>
            run.ships.currentStructure(run.a).modules.filter((m) => m.spec.kind === "core" && m.shell === undefined).length;
        let most = 0;
        for (let s = 0; s < 600 * 60 && run.ships.isRefitting(run.a); s++) {
            run.step();
            if (s % 30 === 0) {
                expect(run.ships.isAlive(run.a)).toBe(true);
                expect(run.ships.hasControl(run.a)).toBe(true);
                most = Math.max(most, cores());
            }
        }
        expect(run.ships.isRefitting(run.a)).toBe(false);
        // Both at once, for a while: the new built before the old came down.
        expect(most).toBe(2);
        expect(cores()).toBe(1);
        const core = run.ships.currentStructure(run.a).modules.find((m) => m.spec.kind === "core")!;
        expect(core.y).toBeGreaterThan(1);
    });

    it("moves its robot bay: the new one up first, the old one emptied and its robots taken apart before it comes down", () => {
        const from: Blueprint = settleIds({
            name: "Bay astern",
            modules: [
                { kind: "core", x: 0, y: 0, length: 3, width: 3 },
                { kind: "structure", x: 4, y: 0, length: 5, width: 3 },
                { kind: "structure", x: 9, y: 0, length: 5, width: 3 },
                { kind: "structure", x: 14, y: 0, length: 5, width: 3 },
                { kind: "robotBay", x: 18.5, y: 0, length: 4, width: 4 },
                { kind: "hold", x: 9, y: 3, length: 5, width: 3 },
                { kind: "battery", x: 9, y: -3, length: 5, width: 3 },
            ],
        });
        const top = Math.max(...from.modules.map((m) => m.id ?? 0));
        const to: Blueprint = {
            ...from,
            name: "Bay forward",
            modules: from.modules.map((m) => ("kind" in m && m.kind === "robotBay" ? { ...m, id: top + 1, x: 4, y: 3.5 } : m)),
        };
        const run = makeBattle({ seed: 1, pilots: false }, (ships, world) => ({
            a: ships.spawn(world, { design: compileBlueprint(from), x: 0, y: 0 }),
        }));
        expect(run.ships.refit(run.world, run.a, compileBlueprint(to))).toBeNull();
        const b = (): number => run.world.bodies.indexOf(run.ships.body(run.a));
        const bays = (): number =>
            run.ships.currentStructure(run.a).modules.filter((m) => m.spec.kind === "robotBay" && m.shell === undefined).length;
        let most = 0;
        for (let s = 0; s < 900 * 60 && run.ships.isRefitting(run.a); s++) {
            run.step();
            if (s % 30 === 0) {
                expect(run.ships.robots.on(b())?.length ?? 0).toBeGreaterThan(0);
                most = Math.max(most, bays());
            }
        }
        expect(run.ships.isRefitting(run.a)).toBe(false);
        expect(most).toBe(2);
        expect(bays()).toBe(1);
        const design = run.ships.currentStructure(run.a);
        const bay = design.modules.findIndex((m) => m.spec.kind === "robotBay");
        expect(design.modules[bay]!.y).toBeGreaterThan(1);
        // Every robot left is the new bay's.
        for (const robot of run.ships.robots.on(b()) ?? []) expect(robot.bay).toBe(bay);
    });

    it("is refused to a design not compiled from a blueprint, which has no keys to match by", () => {
        const run = alone();
        const piece = subDesign(compileBlueprint(FROM), [0, 1]);
        expect(run.ships.refit(run.world, run.a, piece)).toMatch(/not compiled from a blueprint/);
    });

    it("builds what is new before it takes down what is gone, and ends as the design it was refitted to", () => {
        const run = refitting();
        const to = compileBlueprint(REFITTED);
        const engines = (): number => run.ships.currentStructure(0).modules.filter((m) => m.spec.kind === "engine").length;
        expect(run.ships.isRefitting(0)).toBe(true);
        // The new fin first, the engine still aboard.
        for (let s = 0; s < 120 * 60 && run.ships.currentStructure(0).modules.length < 11; s++) run.step();
        expect(run.ships.currentStructure(0).modules.length).toBe(11);
        expect(engines()).toBe(1);
        for (let s = 0; s < 600 * 60 && run.ships.isRefitting(0); s++) run.step();
        expect(run.ships.isRefitting(0)).toBe(false);
        expect(kinds(run.ships.currentStructure(0).modules)).toEqual(kinds(to.modules));
        expect(engines()).toBe(0);
    });

    it("keeps what it shares with the design it is refitted to, as it was", () => {
        const run = alone();
        const before = run.ships.currentStructure(run.a);
        expect(run.ships.refit(run.world, run.a, compileBlueprint({ ...FROM, name: "Same" }))).toBeNull();
        expect(run.ships.isRefitting(run.a)).toBe(false);
        expect(run.ships.currentStructure(run.a).modules.map((m) => m.spec)).toEqual(before.modules.map((m) => m.spec));
    });

    describe("of settings", () => {
        const armed = (gun: object): Blueprint => ({
            ...FROM,
            modules: [...FROM.modules, { kind: "turret", x: 9, y: 3, length: 3, width: 3, id: 200, ...gun }],
        });
        const refitted = (to: Blueprint) => {
            const run = makeBattle({ seed: 1, pilots: false }, (ships, world) => ({
                a: ships.spawn(world, { design: compileBlueprint(armed({})), x: 0, y: 0 }),
            }));
            const b = run.world.bodies.indexOf(run.ships.body(run.a));
            const mass = run.world.bodies.mass[b]!;
            expect(run.ships.refit(run.world, run.a, compileBlueprint(to))).toBeNull();
            expect(run.world.bodies.mass[b]).toBeCloseTo(mass, 6);
            return run;
        };

        it("makes them at once, on the modules as they stand", () => {
            const to = armed({
                targeting: { focusWeight: 9 },
                main: false,
                priority: 7,
                ammoReserve: 30,
                fuse: 0.9,
                burstSpeed: 900,
                traverse: 0.5,
            });
            const run = refitted(to);
            expect(run.ships.isRefitting(run.a)).toBe(false);
            const now = run.ships.currentStructure(run.a);
            const [turret, want] = [now.turrets[0]!, compileBlueprint(to).turrets[0]!];
            expect(turret.targeting).toEqual(want.targeting);
            expect(turret.main).toBe(false);
            expect(turret.gun).toEqual(want.gun);
            expect(turret.mount.leftArc).toBe(want.mount.leftArc);
            expect(now.modules[turret.module]!.spec.priority).toBe(7);
            expect(now.modules[turret.module]!.spec.ammoReserve).toBe(30);
            for (let s = 0; s < 120; s++) run.step();
            expect(run.ships.isAlive(run.a)).toBe(true);
            expect(refitPlan(armed({}), to)).toMatchObject({ built: [], takenDown: [] });
        });

        it("takes no account of one said to be what it is unsaid", () => {
            expect(refitPlan(armed({}), armed({ bore: 1, barrels: 1, thick: false }))).toMatchObject({ built: [], takenDown: [] });
        });

        it("rebuilds a module made differently, and says in what", () => {
            const to = armed({ bore: 1.5, targetRate: 2, priority: 7 });
            const run = refitted(to);
            expect(run.ships.isRefitting(run.a)).toBe(true);
            const plan = refitPlan(armed({}), to)!;
            expect(plan.rebuilt.get(plan.built[0]!)).toEqual(["bore", "targetRate"]);
            // One new to the ship is not rebuilt.
            expect(refitPlan(FROM, to)!.rebuilt.size).toBe(0);
        });
    });

    it("finishes one gun before it starts the next, however often a robot goes home from it", { timeout: 60_000 }, () => {
        const from: Blueprint = settleIds({
            name: "Unarmed",
            modules: [
                { kind: "core", x: 0, y: 0, length: 3, width: 3 },
                { kind: "robotBay", x: 2.5, y: 0, length: 2, width: 2 },
                { kind: "hold", x: -4, y: 0, length: 5, width: 3 },
                { kind: "generator", x: -9, y: 0, length: 5, width: 3 },
            ],
        });
        const gun = { kind: "hullGun", x: -8, angle: Math.PI, length: 3, width: 1 } as const;
        const to: Blueprint = {
            ...from,
            name: "Armed",
            modules: [...from.modules, { ...gun, y: 2, id: 100 }, { ...gun, y: -2, id: 101 }],
        };
        const run = makeBattle({ seed: 1, pilots: false }, (ships, world) => ({
            a: ships.spawn(world, { design: compileBlueprint(from), x: 0, y: 0 }),
        }));
        expect(run.ships.refit(run.world, run.a, compileBlueprint(to))).toBeNull();
        const b = run.world.bodies.indexOf(run.ships.body(run.a));
        const robots = run.ships.robots.on(b)!;
        let trips = 0;
        let was = -1;
        let working = 0;
        for (let s = 0; s < 600 * 60 && working < 1; s++) {
            run.step();
            const guns = run.ships
                .currentStructure(run.a)
                .modules.flatMap((m, k) => (m.shell !== undefined || m.spec.kind === "hullGun" ? [k] : []));
            const { modules } = run.ships.currentStructure(run.a);
            working = guns.filter((k) => modules[k]!.shell === undefined && run.ships.damage.unbuiltAt(b, k) === 0).length;
            if (working === 0) expect(guns.length).toBeLessThan(2);
            const mode = robots[0]!.mode;
            if (mode !== was && mode === RobotMode.Home) trips++;
            was = mode;
        }
        expect(working).toBe(1);
        expect(trips).toBeGreaterThan(1);
    });

    // A bay this size holds one robot.
    const LONE: Blueprint = {
        ...MENDER,
        modules: [
            ...MENDER.modules.filter((m) => "kind" in m && (m.kind === "core" || m.kind === "structure")),
            { kind: "robotBay", x: 22.5, y: 0, length: 2, width: 2 },
            { kind: "hold", x: 19, y: -3, length: 4, width: 3 },
            { kind: "battery", x: 14, y: -3, length: 4, width: 3 },
        ],
    };

    it.each([
        ["several robots", MENDER],
        ["a lone robot", LONE],
    ])("builds what it can with %s while something is in the way of a module begun", { timeout: 60_000 }, (_, mender) => {
        const from: Blueprint = settleIds(mender);
        const plate = { kind: "structure", y: 3, length: 4, width: 3 } as const;
        const to: Blueprint = {
            ...from,
            name: "Plated",
            modules: [...from.modules, { ...plate, x: 14, id: 100 }, { ...plate, x: 4, id: 101 }],
        };
        const small: Blueprint = { name: "In the way", modules: [{ kind: "core", x: 0, y: 0, length: 1, width: 1 }] };
        const run = makeBattle({ seed: 1, pilots: false }, (ships, world) => {
            const a = ships.spawn(world, { design: compileBlueprint(from), x: 0, y: 0 });
            const { x, y } = ships.designs[world.bodies.indexOf(ships.body(a))]!.modules[3]!.spec;
            // Over the last of the first plate's steps, which is the nearer to the bay.
            const hull = ships.currentStructure(a);
            ships.spawn(world, { design: compileBlueprint(small), x: x - hull.centreOfMassX, y: y + 4.4 - hull.centreOfMassY });
            return { a };
        });
        expect(run.ships.refit(run.world, run.a, compileBlueprint(to))).toBeNull();
        const plates = () => run.ships.currentStructure(run.a).modules.filter((m) => m.spec.y > 1.5 && m.spec.x < 20);
        let clear = -1;
        for (let s = 0; s < 900 * 60 && clear < 0; s++) {
            run.step();
            if (plates().some((m) => m.shell === undefined && m.spec.x < 9)) clear = s / 60;
        }
        expect(clear).toBeGreaterThan(0);
    });
});

describe("a refit planned in the editor", () => {
    it("says what would be built and what taken down, matched as a refit matches", () => {
        const plan = refitPlan(FROM, REFITTED)!;
        const now = expandBlueprint(REFITTED);
        expect(plan.built.map((k) => now[k]!.kind).sort()).toEqual(["structure", "tank"]);
        expect(plan.takenDown.map((m) => m.kind).sort()).toEqual(["engine", "structure"]);
        expect(plan.refused).toBeNull();
        expect(plan.bay).toBe(true);
    });

    it("is nothing between a design and itself, says when it could not be done, and when it could not be finished", () => {
        expect(refitPlan(FROM, FROM)).toMatchObject({ built: [], takenDown: [], refused: null, bay: true });
        const coreless: Blueprint = { ...FROM, modules: FROM.modules.filter((m) => !("kind" in m) || m.kind !== "core") };
        expect(refitPlan(FROM, coreless)!.refused).toMatch(/no core/);
        const bayless: Blueprint = { ...FROM, modules: FROM.modules.filter((m) => !("kind" in m) || m.kind !== "robotBay") };
        expect(refitPlan(FROM, bayless)!.bay).toBe(false);
    });

    it("is shown against the design as it was opened, once it differs", () => {
        const doc = new EditorDocument(FROM);
        expect(doc.refit).toBeNull();
        doc.apply(REFITTED);
        expect(doc.refit?.built.length).toBe(2);
        expect(doc.refit?.takenDown.length).toBe(2);
        doc.undo();
        expect(doc.refit).toBeNull();
    });

    it("is not shown for a design opened blank, which has no ship to refit", () => {
        const doc = new EditorDocument({ ...FROM, modules: [] });
        doc.apply(FROM);
        expect(doc.refit).toBeNull();
    });
});

describe("a refit taking a tank down", () => {
    it("pours what it holds into the rest of the ship first", () => {
        // A Mender with an empty tank and a full one beside it, refitted without the full one.
        const tanked: Blueprint = settleIds({
            ...MENDER,
            name: "Tanked",
            modules: [
                ...MENDER.modules,
                { kind: "tank", x: 9, y: 3.5, length: 5, width: 4, fill: 0 },
                { kind: "tank", x: 14, y: 3.5, length: 5, width: 4 },
            ],
        });
        const lighter: Blueprint = { ...tanked, name: "Lighter", modules: tanked.modules.slice(0, -1) };
        const run = makeBattle({ seed: 1, pilots: false }, (ships, world) => {
            const a = ships.spawn(world, { design: compileBlueprint(tanked), x: 0, y: 0 });
            return { a };
        });
        const b = (): number => run.world.bodies.indexOf(run.ships.body(run.a));
        const before = run.ships.fuel.left(b());
        expect(before).toBeGreaterThan(0);
        expect(run.ships.refit(run.world, run.a, compileBlueprint(lighter))).toBeNull();
        for (let s = 0; s < 600 * 60 && run.ships.isRefitting(run.a); s++) run.step();
        expect(run.ships.isRefitting(run.a)).toBe(false);
        expect(run.ships.currentStructure(run.a).modules.filter((m) => m.spec.kind === "tank").length).toBe(1);
        expect(run.ships.fuel.left(b())).toBeCloseTo(before, 6);
    });

    it("keeps emptying it into the rest as they make room, before it comes down", () => {
        const tank = { kind: "tank", y: 3.5, length: 5, width: 4 } as const;
        const tanked = settleIds({
            ...MENDER,
            name: "Tanked",
            modules: [...MENDER.modules, { ...tank, x: 9, fill: 0.9 }, { ...tank, x: 14 }, { ...tank, x: 19 }],
        });
        const lighter: Blueprint = { ...tanked, name: "Lighter", modules: tanked.modules.slice(0, -2) };
        const run = makeBattle({ seed: 1, pilots: false }, (ships, world) => ({
            a: ships.spawn(world, { design: compileBlueprint(tanked), x: 0, y: 0 }),
        }));
        const { ships } = run;
        const b = run.world.bodies.indexOf(ships.body(run.a));
        const tanks = ships.currentStructure(run.a).modules.flatMap(({ spec }, m) => (spec.kind === "tank" && spec.y > 1 ? [m] : []));
        const [stays, ...go] = tanks.sort(
            (p, q) => ships.currentStructure(run.a).modules[p]!.x - ships.currentStructure(run.a).modules[q]!.x,
        );
        const held = (): number => go.reduce((sum, m) => sum + ships.fuel.held(b, m), 0);
        const room = ships.fuel.held(b, go[0]!) - ships.fuel.held(b, stays!);
        const before = held();
        expect(room).toBeGreaterThan(1);
        expect(ships.refit(run.world, run.a, compileBlueprint(lighter))).toBeNull();
        run.step();
        expect(held()).toBeCloseTo(before - room, 3);
        // More room made, and more goes in.
        ships.fuel.setHeld(b, stays!, ships.fuel.held(b, stays!) - 100);
        run.step();
        expect(held()).toBeCloseTo(before - room - 100, 3);
    });
});

describe("a refit between the Catamaran and the Beam Catamaran", () => {
    it("keeps a module laid out the same though it has moved out of an assembly", () => {
        const plan = refitPlan(CATAMARAN, BEAM_CATAMARAN)!;
        const built = expandBlueprint(BEAM_CATAMARAN).filter((_, k) => plan.built.includes(k));
        expect(built.map((m) => m.kind).sort()).toEqual(["battery", "battery", "beamTurret", "beamTurret"]);
    });

    it("refits each turret in place, which could not come down without cutting its retro engine loose", { timeout: 60_000 }, () => {
        const run = catamaranRefits();
        const b = (i: number): number => run.world.bodies.indexOf(run.ships.body(i));
        const tanks = (i: number) => run.ships.currentStructure(i).modules.flatMap((m, k) => (m.spec.kind === "tank" ? [k] : []));
        // The Catamaran's tanks that the Beam Catamaran has no room for, by what they hold as it starts.
        const dropped = tanks(0)
            .filter((k) => run.ships.currentStructure(0).modules[k]!.spec.x > 0)
            .reduce((sum, k) => sum + run.ships.fuel.held(b(0), k), 0);
        const before = run.ships.fuel.left(b(0));
        for (let s = 0; s < 20 * 60 * 60 && (run.ships.isRefitting(0) || run.ships.isRefitting(1)); s++) run.step();
        expect(run.ships.isRefitting(0)).toBe(false);
        expect(run.ships.isRefitting(1)).toBe(false);
        expect(kinds(run.ships.currentStructure(0).modules).filter((k) => /urret/.test(k))).toEqual(["beamTurret", "beamTurret"]);
        expect(kinds(run.ships.currentStructure(1).modules).filter((k) => /urret/.test(k))).toEqual(["turret", "turret"]);
        expect(run.ships.fuel.left(b(0))).toBeGreaterThanOrEqual(before - dropped - 1e-6);
    });
});
