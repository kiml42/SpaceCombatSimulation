import { describe, expect, it } from "vitest";
import { makeBattle } from "../scenarios/battle.js";
import { SALVAGER } from "../scenarios/blueprints.js";
import {
    compileBlueprint,
    DAMAGE_ENERGY_PER_KG,
    DEFAULT_DOCTRINE,
    moduleStats,
    settleIds,
    type Blueprint,
    type ModuleSpec,
    type Ships,
} from "../sim/index.js";
import { comesOff } from "../sim/shipRebuild.js";
import { merge } from "../sim/shipWeld.js";
import { fittingOf } from "../sim/rebuild.js";
import { chargeOf, loadOf, RobotMode, workRate, type Robot } from "../sim/robots.js";

const CORE: ModuleSpec = { kind: "core", companion: true, x: 0, y: 0, length: 4, width: 4 };
const BLOCK: ModuleSpec = { kind: "structure", x: -4, y: 0, length: 4, width: 4 };
const BAY: ModuleSpec = { kind: "robotBay", x: 3, y: 0, length: 2, width: 2 };
const SHIP: Blueprint = settleIds({ name: "Player", modules: [CORE, BLOCK] });
const WITH_BAY: Blueprint = settleIds({ name: "Player and robots", modules: [CORE, BLOCK, BAY] });
const LONG: Blueprint = settleIds({ name: "Long", modules: [CORE, BLOCK, { ...BLOCK, x: -8 }] });
/** The stock Salvager, drawn out to take the player's core, which casts off from its rock when an armed enemy is near. */
const MINER: Blueprint = settleIds({
    ...SALVAGER,
    doctrine: { ...DEFAULT_DOCTRINE, approach: { ...DEFAULT_DOCTRINE.approach, ...SALVAGER.doctrine?.approach, scavengeDanger: 1 } },
    modules: SALVAGER.modules.map((m) => {
        if ("kind" in m && m.kind === "core") return { ...CORE, x: -0.5 };
        // Its side engines move out with the core's sides.
        if (m.x > 0 && m.y !== 0) return { ...m, y: m.y + Math.sign(m.y) / 2 };
        return m.x < 0 ? { ...m, x: m.x - 1 } : m;
    }),
});
const withDanger = (ship: Blueprint, scavengeDanger: number): Blueprint => ({
    ...ship,
    doctrine: {
        ...DEFAULT_DOCTRINE,
        ...ship.doctrine,
        approach: { ...DEFAULT_DOCTRINE.approach, ...ship.doctrine?.approach, scavengeDanger },
    },
});
const HOLD: ModuleSpec = { kind: "hold", x: -4, y: 0, length: 4, width: 4, fill: 0 };
const CLAWED: Blueprint = settleIds({
    name: "Clawed",
    doctrine: {
        ...DEFAULT_DOCTRINE,
        approach: { ...DEFAULT_DOCTRINE.approach, scavengeDanger: 1, scavengeMetalBelow: 1 },
    },
    modules: [CORE, HOLD, { kind: "claw", x: 2.5, y: 0, angle: 0, length: 1, width: 1 }],
});
/** Ready to leave its slipway the moment it is built, taking nothing on. */
const CRAFT: Blueprint = {
    name: "Craft",
    doctrine: { ...DEFAULT_DOCTRINE, approach: { ...DEFAULT_DOCTRINE.approach, launchFuel: 0, launchMetal: 0, launchCharge: 0 } },
    modules: [{ kind: "core", x: 0, y: 0, length: 2, width: 2 }],
};
const YARD: Blueprint = settleIds({
    name: "Yard",
    modules: [CORE, { ...HOLD, fill: 1 }, { kind: "slipway", x: 4, y: 0, angle: 0, length: 4, width: 4, craft: CRAFT.name, keep: 1 }],
    hangar: { [CRAFT.name]: CRAFT },
});
const WRECK: Blueprint = {
    name: "Wreck",
    modules: [
        { kind: "core", x: 0, y: 0, length: 2, width: 2 },
        { kind: "structure", x: -3, y: 0, length: 4, width: 4 },
        { kind: "structure", x: 3, y: 0, length: 4, width: 4 },
    ],
};
const ENEMY: Blueprint = {
    name: "Enemy",
    modules: [
        { kind: "core", x: 0, y: 0, length: 2, width: 2 },
        { kind: "hullGun", x: 2, y: 0, angle: 0, length: 2, width: 0.5 },
    ],
};

/** The player's ship, module `broken` of it half broken, and an enemy with nothing to aim at it by, `off` metres ahead. */
function scene(off: number, blueprint = SHIP, broken = 1) {
    const battle = makeBattle({ seed: 1, projectiles: 16, beams: 4 }, (ships, world) => {
        const player = ships.spawn(world, { design: compileBlueprint(blueprint), x: 0, y: 0, angle: 0, team: 0 });
        // Facing away, so it never fires.
        const enemy = ships.spawn(world, { design: compileBlueprint(ENEMY), x: off, y: 0, angle: 0, team: 1 });
        return { player, enemy };
    });
    const { ships, world, player } = battle;
    const body = (): number => world.bodies.indexOf(ships.body(player));
    const hurt = (): void => {
        const stats = ships.designs[player]!.modules[broken]!.stats;
        ships.damage.absorb(body(), broken, stats.hitPoints * DAMAGE_ENERGY_PER_KG * 0.5);
    };
    const companion = (): Robot | undefined => ships.robots.on(body())!.find((robot) => robot.companion);
    const run = (seconds: number): void => {
        for (let t = 0; t < seconds * 60; t++) battle.step();
    };
    hurt();
    return { ...battle, body, companion, run };
}

/** A ship whose claw holds a wreck to strip, and an enemy out of reach. */
function holdingWreck() {
    const battle = makeBattle({ seed: 1, projectiles: 16, beams: 4 }, (s, w) => ({
        player: s.spawn(w, { design: compileBlueprint(CLAWED), x: 0, y: 0, angle: 0, team: 0 }),
        wreck: s.spawn(w, { design: compileBlueprint(WRECK), x: 8, y: 0, angle: 0, team: 1 }),
        enemy: s.spawn(w, { design: compileBlueprint(ENEMY), x: FAR, y: 0, angle: Math.PI, team: 1 }),
    }));
    const { ships, world, player, wreck, enemy } = battle;
    const { hitPoints } = ships.designs[wreck]!.modules[0]!.stats;
    ships.damage.absorb(world.bodies.indexOf(ships.body(wreck)), 0, hitPoints * DAMAGE_ENERGY_PER_KG);
    merge(ships, world, player, wreck, 2, 1, { at: "a", kind: "claw" });
    const body = (): number => world.bodies.indexOf(ships.body(player));
    const companion = (): Robot | undefined => ships.robots.on(body())!.find((robot) => robot.companion);
    return { battle, player, wreck, enemy, body, companion };
}

/** Whether a robot of body `b` stands on another piece of hull than its core's. */
function onWreck(ships: Ships, b: number, robot: Robot | undefined): boolean {
    const pieces = ships.hullDesign[b]!.pieces;
    return robot !== undefined && pieces !== undefined && pieces[robot.at] !== pieces[robot.bay];
}

const FAR = 50_000;
const NEAR = 100;

describe("the companion", () => {
    it("is five times as quick as a repair robot and carries 3.4 times as much", () => {
        const { ships, body } = scene(FAR, WITH_BAY);
        const robots = ships.robots.on(body())!;
        const companion = robots.find((robot) => robot.companion)!;
        const robot = robots.find((other) => !other.companion)!;
        expect(workRate(companion) / workRate(robot)).toBe(5);
        expect(loadOf(companion) / loadOf(robot)).toBeCloseTo(3.375, 9);
        expect(chargeOf(companion) / chargeOf(robot)).toBeCloseTo(3.375, 9);
        expect([companion.metal, companion.charge]).toEqual([loadOf(companion), chargeOf(companion)]);
    });

    it("is not counted in what its core takes to build", () => {
        const stats = moduleStats(CORE);
        expect(fittingOf(stats)).toBeCloseTo(stats.fittingMass - 300 * 3.375, 6);
    });

    it("mends its ship while nothing threatens it", () => {
        const { ships, body, run } = scene(FAR);
        run(60);
        expect(ships.damage.absorbedAt(body(), 1)).toBe(0);
    });

    it("stays in its core while an armed enemy can reach it, and comes out once none can", () => {
        const { ships, world, body, companion, enemy, run } = scene(NEAR);
        run(20);
        expect(companion()!.mode).toBe(RobotMode.Berthed);
        expect(ships.damage.absorbedAt(body(), 1)).toBeGreaterThan(0);
        world.bodies.x[world.bodies.indexOf(ships.body(enemy))] = FAR;
        run(60);
        expect(ships.damage.absorbedAt(body(), 1)).toBe(0);
    });

    it("goes home when an enemy comes within reach of it at work", () => {
        const { ships, world, companion, enemy, run } = scene(FAR);
        while (companion()!.mode !== RobotMode.Working) run(1 / 60);
        world.bodies.x[world.bodies.indexOf(ships.body(enemy))] = NEAR;
        run(10);
        expect(companion()!.mode).toBe(RobotMode.Berthed);
    });

    it("turns back when an enemy comes within reach while it is between two modules", () => {
        const { ships, world, companion, enemy, run } = scene(FAR, LONG, 2);
        while (!(companion()!.path !== null && companion()!.path!.length > companion()!.leg + 2 && companion()!.along > 0)) run(1 / 60);
        world.bodies.x[world.bodies.indexOf(ships.body(enemy))] = NEAR;
        const next = companion()!.path![companion()!.leg + 1]!;
        run(1 / 60);
        // It crosses to the next module, and no further.
        expect(companion()!.path!.at(-1)).toBe(next);
        run(10);
        expect(companion()!.mode).toBe(RobotMode.Berthed);
    });

    /** The miner moored, its companion out on the rock, and an armed enemy just come within reach. */
    function mooredUnderThreat(scavengeDanger = 1) {
        const map = { majors: 1, majorSize: 250, minors: 4, minorSize: 50, metal: 0.4, fuel: 0.3 };
        const battle = makeBattle({ seed: 20260905, map, projectiles: 16, beams: 16 }, (s, w) => ({
            miner: s.spawn(w, { design: compileBlueprint(withDanger(MINER, scavengeDanger)), x: -900, y: 0, angle: 0, team: 0 }),
            enemy: s.spawn(w, { design: compileBlueprint(ENEMY), x: FAR, y: 0, angle: 0, team: 1 }),
        }));
        const { ships, world, miner, enemy } = battle;
        const at = (ship: number): number => world.bodies.indexOf(ships.body(ship));
        const companion = (): Robot | undefined => ships.robots.on(at(miner))!.find((robot) => robot.companion);
        for (let t = 0; t < 300 * 60 && !(ships.isMoored(miner) && companion()!.away >= 0); t++) battle.step();
        expect(companion()!.away).toBeGreaterThanOrEqual(0);
        // Clear of the rock, on the miner's side of it.
        const rock = at(companion()!.away);
        const { x, y } = world.bodies;
        x[at(enemy)] = 6 * x[at(miner)]! - 5 * x[rock]!;
        y[at(enemy)] = 6 * y[at(miner)]! - 5 * y[rock]!;
        return { ...battle, companion };
    }

    it("comes in off the rock when an enemy comes within reach, though its ship stays", { timeout: 30_000 }, () => {
        const battle = mooredUnderThreat(0);
        for (let t = 0; t < 30 * 60 && battle.companion()!.mode !== RobotMode.Berthed; t++) battle.step();
        expect(battle.companion()!.mode).toBe(RobotMode.Berthed);
        expect(battle.companion()!.away).toBe(-1);
        expect(battle.ships.isMoored(battle.miner)).toBe(true);
    });

    it("keeps the claw its ship is moored by from being taken down while it is out on the rock", { timeout: 30_000 }, () => {
        const battle = mooredUnderThreat(0);
        const { ships, world, miner, companion } = battle;
        const clawComesOff = (): boolean => {
            const b = world.bodies.indexOf(ships.body(miner));
            return comesOff(ships, miner, b, ships.hullDesign[b]!, ships.mooredClaw[miner]!);
        };
        expect(clawComesOff()).toBe(false);
        for (let t = 0; t < 30 * 60 && companion()!.away >= 0; t++) battle.step();
        expect(clawComesOff()).toBe(true);
    });

    it.each([
        ["with nothing else to do", 0],
        ["with a job to do", 1],
    ])("is waited for by its ship before it casts off from a rock, %s", { timeout: 30_000 }, (_, scripted) => {
        const battle = mooredUnderThreat();
        const { ships, miner, companion } = battle;
        ships.scripted[miner] = scripted;
        battle.step();
        expect(ships.isMoored(miner)).toBe(true);
        for (let t = 0; t < 30 * 60 && ships.isMoored(miner); t++) battle.step();
        expect(ships.isMoored(miner)).toBe(false);
        // The bay's robots it may leave, but never this one.
        expect(ships.stranded.filter(({ robot }) => robot.companion)).toEqual([]);
        expect(companion()!.away).toBe(-1);
    });

    it.each([
        ["with nothing else to do", 0],
        ["with a job to do", 1],
    ])("is waited for by its ship before its claw lets go of a wreck, %s", (_, scripted) => {
        const { battle, body, companion, enemy, player, wreck } = holdingWreck();
        const { ships, world } = battle;
        ships.scripted[player] = scripted;
        for (let t = 0; t < 120 * 60 && !onWreck(ships, body(), companion()); t++) battle.step();
        expect(onWreck(ships, body(), companion())).toBe(true);
        expect(ships.hullDesign[body()]!.seams!.map((seam) => seam.dock)).toEqual(["claw"]);
        const e = world.bodies.indexOf(ships.body(enemy));
        world.bodies.x[e] = world.bodies.x[body()]! - 150;
        world.bodies.y[e] = world.bodies.y[body()]!;
        const held = (): boolean => world.bodies.indexOf(ships.body(wreck)) === body();
        battle.step();
        expect(held()).toBe(true);
        for (let t = 0; t < 60 * 60 && held(); t++) battle.step();
        expect(held()).toBe(false);
        expect(companion()).toBeDefined();
    });

    it("is waited for by its ship before its slipway lets go of what it built", () => {
        const battle = makeBattle({ seed: 1, projectiles: 16, beams: 4 }, (s, w) => ({
            yard: s.spawn(w, { design: compileBlueprint(YARD), x: 0, y: 0, angle: 0, team: 0 }),
        }));
        const { ships, world, yard } = battle;
        const body = (): number => world.bodies.indexOf(ships.body(yard));
        const companion = (): Robot | undefined => ships.robots.on(body())!.find((robot) => robot.companion);
        const craft = 1;
        const onSlip = (): boolean => ships.alive[craft] === 1 && world.bodies.indexOf(ships.body(craft)) === body();
        for (let t = 0; t < 600 * 60 && !(onSlip() && ships.printing[craft] !== 1); t++) battle.step();
        expect(onSlip()).toBe(true);
        // Put to standing on it, as if it had wreckage there to take apart.
        const robot = companion()!;
        const { pieces } = ships.hullDesign[body()]!;
        robot.at = pieces!.findIndex((piece) => piece !== pieces![robot.bay]);
        robot.mode = RobotMode.Working;
        while (ships.unfinished[craft] === 1) {
            robot.at = pieces!.findIndex((piece) => piece !== pieces![robot.bay]);
            robot.path = null;
            robot.mode = RobotMode.Working;
            battle.step();
        }
        expect(onSlip()).toBe(true);
        for (let t = 0; t < 60 * 60 && onSlip(); t++) battle.step();
        expect(onSlip()).toBe(false);
        expect(companion()).toBeDefined();
    });

    it("carries on with a job under attack, on the side away from the enemy", () => {
        const { ships, player, body, companion, run } = scene(NEAR);
        ships.scripted[player] = 1;
        while (companion()!.mode !== RobotMode.Working) run(1 / 60);
        run(1);
        expect(companion()!.mode).toBe(RobotMode.Working);
        expect(companion()!.shelterX).toBeLessThan(-0.5);
        run(60);
        expect(ships.damage.absorbedAt(body(), 1)).toBe(0);
    });

    it("builds a refit it is told to under attack, and mends nothing until the enemy has gone", () => {
        const { ships, world, player, body, companion, run } = scene(NEAR);
        const longer = compileBlueprint({ ...SHIP, modules: [...SHIP.modules, { ...BLOCK, id: 9, x: -7, length: 2 }] });
        expect(ships.refit(world, player, longer)).toBeNull();
        for (let t = 0; t < 120; t++) {
            // Its core holds too little metal to build it all.
            ships.metal.add(body(), 0, Infinity);
            run(1);
        }
        expect(ships.isRefitting(player)).toBe(false);
        expect(ships.damage.absorbedAt(body(), 1)).toBeGreaterThan(0);
        expect(companion()!.mode).toBe(RobotMode.Berthed);
        expect(ships.ordered[player]).toBe(0);
    });

    it("mends once the enemy has gone, though the refit it was building had stalled for want of metal", () => {
        const { ships, world, player, enemy, body, companion, run } = scene(NEAR);
        const longer = compileBlueprint({ ...SHIP, modules: [...SHIP.modules, { ...BLOCK, id: 9, x: -7, length: 2 }] });
        expect(ships.refit(world, player, longer)).toBeNull();
        run(120);
        expect(ships.isRefitting(player)).toBe(true);
        expect(companion()!.mode).toBe(RobotMode.Berthed);
        const hurt = ships.damage.absorbedAt(body(), 1);
        expect(hurt).toBeGreaterThan(0);
        world.bodies.x[world.bodies.indexOf(ships.body(enemy))]! += FAR;
        run(120);
        expect(ships.damage.absorbedAt(body(), 1)).toBeLessThan(hurt);
    });

    it("is never rebuilt, though a robot bay's robots are", () => {
        const { ships, body, companion, run } = scene(FAR, WITH_BAY);
        while (ships.robots.on(body())!.length > 0) ships.robots.lose(body(), 0);
        run(90);
        expect(companion()).toBeUndefined();
        expect(ships.robots.on(body())!).toHaveLength(1);
    });
});
