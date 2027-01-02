import { describe, expect, it } from "vitest";
import {
    AMMO_RESERVE,
    ammoKept,
    blueprintProblem,
    parseBlueprint,
    serialiseBlueprint,
    shotMetal,
    capture,
    compileBlueprint,
    DEFAULT_DOCTRINE,
    refitPlan,
    REPAIR_WASTE,
    settleIds,
    Snapshot,
    topId,
    type Blueprint,
    type Placement,
} from "../sim/index.js";
import { shipMetal } from "../editor/battleShip.js";
import { refitMetal } from "../editor/refitMetal.js";
import { makeBattle } from "../scenarios/battle.js";
import { RAIL_CORVETTE, SALVAGER } from "../scenarios/blueprints.js";
import { give } from "../scenarios/commands.js";
import { RAIDER_SHIP } from "../scenarios/prologue.js";

/** What robots do first on a ship being refitted with a wreck in its claw, and the metal they leave its guns. */

const doctrine = { ...DEFAULT_DOCTRINE, approach: { ...DEFAULT_DOCTRINE.approach, ...SALVAGER.doctrine?.approach, stripPriority: 2 } };
const DRY: Blueprint = {
    ...RAIDER_SHIP,
    modules: [{ ...RAIDER_SHIP.modules[0]!, fill: 0 } as Placement, ...RAIDER_SHIP.modules.slice(1)],
};
const PLATE = { kind: "structure", length: 1, width: 1 } as const;

describe("a refit with a wreck in the claw", () => {
    it("takes down what is in its way before the rest of the wreck, whatever the wreck's parts are worth", { timeout: 60_000 }, () => {
        const plain = settleIds({ ...SALVAGER, doctrine });
        // Astern of one of its holds.
        const old = { ...PLATE, x: -9, y: 3.5, id: topId(plain) + 1 };
        const from: Blueprint = { ...plain, modules: [...plain.modules, old] };
        const to: Blueprint = {
            ...from,
            name: "Refitted",
            modules: [...plain.modules, { ...old, kind: "tank", width: 1.5 }],
        };
        const run = makeBattle({ seed: 3 }, (ships, world) => ({
            s: ships.spawn(world, { design: compileBlueprint(from), x: -150, y: 0, angle: 0 }),
            w: ships.spawn(world, { design: compileBlueprint(DRY), x: 0, y: 60, angle: 1, team: 1 }),
        }));
        const { ships, world } = run;
        give(run, { kind: "order", ships: [run.s], order: { kind: "scavenge", target: run.w }, append: false });
        const taken = (): number => Object.values(ships.takenApart[run.s]!).reduce((sum, { parts }) => sum + parts, 0);
        for (let s = 0; s < 240 * 60 && !(taken() > 0); s++) run.step();
        expect(taken()).toBeGreaterThan(0);

        expect(ships.refit(world, run.s, compileBlueprint(to))).toBeNull();
        const stands = (): boolean =>
            ships.currentStructure(run.s).modules.some(({ spec }) => spec.kind === "structure" && spec.length === 1 && spec.width === 1);
        expect(stands()).toBe(true);
        // Long enough for one robot to do it, and not for them to finish with the wreck's guns first.
        for (let s = 0; s < 20 * 60 && stands(); s++) run.step();
        expect(stands()).toBe(false);
        for (let s = 0; s < 240 * 60 && ships.isRefitting(run.s); s++) run.step();
        expect(ships.isRefitting(run.s)).toBe(false);
    });
});

describe("a gun's ammo reserve", () => {
    const { turrets, modules } = compileBlueprint(RAIDER_SHIP);
    const { gun, module } = turrets[0]!;
    const { spec } = modules[module]!;
    const left = (ammoReserve: number): number => ammoKept(gun, { ...spec, ammoReserve });

    it("is the metal for as long as it says, a shot's at the least, and none at zero", () => {
        expect(ammoKept(gun, spec)).toBe(left(AMMO_RESERVE));
        expect(left(60)).toBeCloseTo(6 * left(10), 9);
        expect(left(1e-6)).toBe(shotMetal(gun));
        expect(left(0)).toBe(0);
    });

    it.each([RAIDER_SHIP, RAIL_CORVETTE])("is kept in a file, on every gun that loads metal and nothing else: $name", (ship) => {
        const saying = (ammoReserve: number): Blueprint => ({
            ...ship,
            modules: ship.modules.map((m) => ("kind" in m ? { ...m, ammoReserve } : m)),
        });
        const back = compileBlueprint(parseBlueprint(serialiseBlueprint(saying(0))));
        const loads = new Set(back.turrets.filter((turret) => shotMetal(turret.gun) > 0).map((turret) => turret.module));
        expect(loads.size).toBeGreaterThan(0);
        back.modules.forEach((m, i) => expect(m.spec.ammoReserve).toBe(loads.has(i) ? 0 : undefined));
        expect(blueprintProblem(saying(-1))).toContain("ammo reserve");
    });
});

describe("a refit short of metal", () => {
    const GUN = { kind: "hullGun", x: -8, y: 2, angle: Math.PI, length: 3, width: 1 } as const;
    const FROM = settleIds({
        name: "Armed",
        modules: [
            { kind: "core", x: 0, y: 0, length: 3, width: 3 },
            { kind: "robotBay", x: 2.5, y: 0, length: 2, width: 2 },
            { kind: "hold", x: -4, y: 0, length: 5, width: 3 },
            { kind: "generator", x: -9, y: 0, length: 5, width: 3 },
            GUN,
        ],
    });
    const PLATE_ON = { ...GUN, kind: "structure", y: -2, id: 100 } as const;

    it.each([
        ["leaves its gun the metal to go on firing", true, {}],
        ["uses all it needs without a gun", false, null],
        ["uses all it needs with a gun to be left none", false, { ammoReserve: 0 }],
    ])("%s", { timeout: 60_000 }, (_, waits, gunned) => {
        const { gun } = compileBlueprint(FROM).turrets[0]!;
        const kept = ammoKept(gun, GUN);
        expect(kept).toBeGreaterThan(0);
        const from: Blueprint = {
            ...FROM,
            modules: FROM.modules.flatMap((m) =>
                !("kind" in m) || m.kind !== "hullGun" ? [m] : gunned === null ? [] : [{ ...m, ...gunned }],
            ),
        };
        const to = compileBlueprint({ ...from, name: "Plated", modules: [...from.modules, PLATE_ON] });
        const run = makeBattle({ seed: 1, pilots: false }, (ships, world) => ({
            a: ships.spawn(world, { design: compileBlueprint(from), x: 0, y: 0 }),
        }));
        const { ships, world } = run;
        const b = world.bodies.indexOf(ships.body(run.a));
        const plate = to.modules.find(({ spec }) => spec.kind === "structure")!.stats.structureMass * (1 + REPAIR_WASTE);
        // Enough for the plate, but not for what a gun is left as well.
        ships.metal.drain(b, 0, ships.metal.pieceHeld(b, 0) - plate - kept / 2);
        // As the ship editor says it will.
        const now = capture(new Snapshot(), world, ships, run.projectiles, run.beams, run.wells).ships[0]!;
        const said = refitMetal(refitPlan(from, { ...from, modules: [...from.modules, PLATE_ON] })!, to, shipMetal(now));
        expect(said.short > 0).toBe(waits);
        expect(ships.refit(world, run.a, to)).toBeNull();
        for (let s = 0; s < 300 * 60 && ships.isRefitting(run.a); s++) run.step();
        expect(ships.isRefitting(run.a)).toBe(waits);
        const held = ships.metal.pieceHeld(b, 0);
        if (waits) expect(held).toBeGreaterThanOrEqual(kept - 1e-6);
        else expect(held).toBeLessThan(kept);
    });
});
