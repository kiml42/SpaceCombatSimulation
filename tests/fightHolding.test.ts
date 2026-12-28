import { describe, expect, it } from "vitest";
import { compileBlueprint, DAMAGE_ENERGY_PER_KG, DEFAULT_DOCTRINE, type Blueprint, type ModuleSpec } from "../sim/index.js";
import { NO_TARGET, OrderCancelCondition } from "../sim/ships.js";
import { makeBattle } from "../scenarios/battle.js";
import { give, type Order } from "../scenarios/commands.js";

/** A ship with a wreck in its claw, fighting and flying without letting go of it. */

const engine = (x: number, y: number, angle: number): ModuleSpec => ({ kind: "engine", x, y, angle, length: 0.5, width: 0.5, nozzle: 0.5 });

/** Its gun points astern, away from an enemy ahead. */
const HOLDER: Blueprint = {
    name: "Holder",
    modules: [
        {
            kind: "core",
            companion: true,
            x: 0,
            y: 0,
            length: 4,
            width: 4,
            fuelShare: 0.45,
            holdShare: 0.27,
            generatorShare: 0.1,
            fill: 0.5,
        },
        engine(-2.25, -1.75, Math.PI),
        engine(-2.25, 1.75, Math.PI),
        engine(2.25, 1.75, 0),
        engine(2.25, -1.75, 0),
        { kind: "claw", x: 2.25, y: 0, angle: 0, length: 0.5, width: 1 },
        { kind: "port", x: 0, y: 2.25, angle: Math.PI / 2, length: 0.5, width: 1 },
        { kind: "hullGun", x: -2.5, y: 0, angle: Math.PI, length: 1, width: 0.5 },
    ],
    doctrine: { ...DEFAULT_DOCTRINE, approach: { ...DEFAULT_DOCTRINE.approach, spinResist: 1 } },
};
const WRECK: Blueprint = {
    name: "Wreck",
    modules: [
        { kind: "core", x: 0, y: 0, length: 3, width: 3 },
        { kind: "structure", x: 3, y: 0, length: 3, width: 3 },
    ],
};
/** Armed, so that it is a danger, and going nowhere. */
const ENEMY: Blueprint = {
    name: "Enemy",
    modules: [
        { kind: "core", x: 0, y: 0, length: 3, width: 3 },
        { kind: "hullGun", x: 2, y: 0, angle: 0, length: 1, width: 0.5 },
    ],
};

/** The holder with the wreck just gripped, `told` to scavenge it or not, and an enemy holding its fire `away` metres ahead of it. */
function gripped(told = true, away = 400, severed = false) {
    const run = makeBattle({ seed: 5 }, (ships, world) => {
        const holder = ships.spawn(world, { design: compileBlueprint(HOLDER), x: 0, y: 0, vx: 2, angle: 0, team: 0 });
        const design = compileBlueprint(WRECK);
        const wreck = ships.spawn(world, { design, x: 5.2, y: 0, angle: 0, team: 1 });
        ships.damage.absorb(world.bodies.indexOf(ships.body(wreck)), 0, design.modules[0]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        if (severed) ships.derelict[wreck] = 1;
        return { holder, wreck };
    });
    const { ships } = run;
    const order = (given: Order, append = false): void => give(run, { kind: "order", ships: [run.holder], order: given, append });
    const holds = (): boolean => {
        const { seams } = ships.currentStructure(run.holder);
        return seams?.some((seam) => seam.dock === "claw") === true;
    };
    const play = (seconds: number, done: () => boolean = () => false): void => {
        for (let s = 0; s < seconds * 60 && !done(); s++) run.step();
    };
    if (told) order({ kind: "scavenge", target: run.wreck });
    play(20, holds);
    expect(holds()).toBe(true);
    const enemy = ships.spawn(run.world, { design: compileBlueprint(ENEMY), x: away, y: 0, angle: Math.PI, team: 1 });
    give(run, { kind: "holdFire", ships: [enemy], on: true });
    const attack = (target = enemy): Order => ({ kind: "attack", target, cancelOn: OrderCancelCondition.CompletelyDead });
    const queue = (): (string | number)[][] =>
        ships.ordersOf(run.holder).map((o) => [o.errand ?? (o.defend ? "station" : "attack"), o.target]);
    return { run, ships, enemy, order, attack, holds, play, queue, holder: run.holder, wreck: run.wreck };
}

describe("a ship told to scavenge what is in its claw", () => {
    it("turns its gun on an enemy in reach and fires, holding on", () => {
        const { ships, holder, holds, play } = gripped();
        play(20, () => ships.firedAt[holder]! >= 0);
        expect(ships.firedAt[holder]).toBeGreaterThan(0);
        expect(holds()).toBe(true);
    });

    it("attacks with it in tow, then goes back to taking it apart", () => {
        const { run, ships, holder, wreck, enemy, order, attack, holds, play, queue } = gripped();
        order(attack());
        expect(queue()).toEqual([
            ["attack", enemy],
            ["scavenge", wreck],
        ]);
        play(20, () => ships.firedAt[holder]! >= 0);
        expect(ships.firedAt[holder]).toBeGreaterThan(0);
        expect(holds()).toBe(true);
        give(run, { kind: "drop", ship: holder, index: 0 });
        play(2);
        expect(queue()).toEqual([["scavenge", wreck]]);
        expect(ships.salvaging[holder]).toBe(wreck);
        expect(holds()).toBe(true);
    });

    it("keeps that order last, whatever it is told next", () => {
        const { ships, run, holder, wreck, enemy, order, attack, queue } = gripped();
        const other = ships.spawn(run.world, { design: compileBlueprint(ENEMY), x: 500, y: 50, angle: Math.PI, team: 1 });
        order(attack());
        order(attack(other), true);
        expect(queue()).toEqual([
            ["attack", enemy],
            ["attack", other],
            ["scavenge", wreck],
        ]);
        order({ kind: "waypoint", target: other });
        expect(queue()).toEqual([
            ["station", other],
            ["scavenge", wreck],
        ]);
        // Queued after the scavenging while it is at that, it waits its turn.
        order({ kind: "scavenge", target: wreck });
        order(attack(), true);
        expect(queue()).toEqual([
            ["scavenge", wreck],
            ["attack", enemy],
        ]);
        expect(ships.hasControl(holder)).toBe(true);
    });

    it("takes it along to a waypoint", () => {
        const { run, ships, holder, enemy, order, holds, play } = gripped();
        const { bodies } = run.world;
        const gap = (): number =>
            Math.hypot(
                bodies.x[bodies.indexOf(ships.body(enemy))]! - bodies.x[bodies.indexOf(ships.body(holder))]!,
                bodies.y[bodies.indexOf(ships.body(enemy))]! - bodies.y[bodies.indexOf(ships.body(holder))]!,
            );
        const far = gap();
        order({ kind: "waypoint", target: enemy, distance: 100 });
        play(40, () => gap() < far - 100);
        expect(gap()).toBeLessThan(far - 100);
        expect(holds()).toBe(true);
    });

    /** A friend with a port, another wreck, and an FTL probe coming, for orders about them. */
    function amongOthers(away: number) {
        const scene = gripped(true, away);
        const { run, ships } = scene;
        const friend = ships.spawn(run.world, { design: compileBlueprint({ ...HOLDER, name: "Friend" }), x: 0, y: 300, angle: 0, team: 0 });
        const design = compileBlueprint(WRECK);
        const other = ships.spawn(run.world, { design, x: 0, y: -300, angle: 0, team: 1 });
        ships.damage.absorb(run.world.bodies.indexOf(ships.body(other)), 0, design.modules[0]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        give(run, { kind: "probe", x: 500, y: 500, vx: 0, vy: 0, radius: 200, comesIn: 60, stays: 60 });
        return { ...scene, friend, other };
    }
    type Others = ReturnType<typeof amongOthers>;

    it.each<[string, (among: Others) => Order]>([
        ["attack", ({ attack }) => attack()],
        ["defend", ({ friend }) => ({ kind: "defend", target: friend })],
        ["waypoint", ({ friend }) => ({ kind: "waypoint", target: friend })],
        ["approach the probe", () => ({ kind: "approachProbe", target: NO_TARGET })],
        ["flee the probe", () => ({ kind: "fleeProbe", target: NO_TARGET })],
        ["scavenge anywhere", () => ({ kind: "scavenge", target: NO_TARGET })],
    ])("holds on when told to %s, an armed enemy in reach", (_, told) => {
        const among = amongOthers(400);
        among.order(told(among));
        among.play(5);
        expect(among.queue().at(-1)![0]).toBe("scavenge");
        expect(among.holds()).toBe(true);
    });

    it.each<[string, (among: Others) => Order]>([
        ["flee", ({ enemy }) => ({ kind: "flee", target: enemy })],
        ["ram", ({ enemy }) => ({ kind: "ram", target: enemy })],
        ["dock", ({ friend }) => ({ kind: "dock", target: friend })],
        ["deliver", ({ friend }) => ({ kind: "deliver", target: friend })],
        ["scavenge another", ({ other }) => ({ kind: "scavenge", target: other })],
    ])("lets go when told to %s, no enemy near", (_, told) => {
        const among = amongOthers(20_000);
        among.play(5);
        expect(among.holds()).toBe(true);
        among.order(told(among));
        among.play(20, () => !among.holds());
        expect(among.holds()).toBe(false);
    });

    it("holds on to a severed piece, which is part of it once gripped", () => {
        const { run, ships, holder, wreck, order, attack, holds, play, queue } = gripped(true, 400, true);
        expect(ships.isAlive(wreck)).toBe(false);
        order(attack());
        play(5);
        expect(queue().at(-1)).toEqual(["scavenge", holder]);
        expect(holds()).toBe(true);
        give(run, { kind: "stop", ships: [holder] });
        play(20, () => !holds());
        expect(holds()).toBe(false);
    });
});

describe("Stop, with no enemy near", () => {
    /** Stopped once its companion is over on the wreck. */
    function stoppedAcross() {
        const scene = gripped(true, 20_000);
        const { run, ships, holder, wreck, play } = scene;
        give(run, { kind: "job", ships: [holder], on: true });
        const b = run.world.bodies.indexOf(ships.body(holder));
        const companion = () => ships.robots.on(run.world.bodies.indexOf(ships.body(holder)))?.find((robot) => robot.companion);
        const across = (): boolean => ships.pilotAt(b, companion()!.at) === wreck;
        play(60, across);
        expect(across()).toBe(true);
        play(1);
        give(run, { kind: "stop", ships: [holder] });
        return { ...scene, companion };
    }

    it("lets go of the wreck, its companion called in first", () => {
        const { run, holds, play, companion } = stoppedAcross();
        run.step();
        // Still across, it is waited for.
        expect(holds()).toBe(true);
        play(20, () => !holds());
        expect(holds()).toBe(false);
        expect(companion()).toBeDefined();
        // And it is not taken back.
        play(10);
        expect(holds()).toBe(false);
        expect(companion()).toBeDefined();
    });

    it("holds on after all if told to scavenge it again before it has let go", () => {
        const { order, wreck, holds, play } = stoppedAcross();
        order({ kind: "scavenge", target: wreck });
        play(10);
        expect(holds()).toBe(true);
    });
});

it("a ship holding a wreck it was not told to lets go of it to attack, with an armed enemy in reach", () => {
    const { order, attack, holds, play } = gripped(false);
    order(attack());
    play(20, () => !holds());
    expect(holds()).toBe(false);
});
