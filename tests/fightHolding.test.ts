import { describe, expect, it } from "vitest";
import { compileBlueprint, DAMAGE_ENERGY_PER_KG, DEFAULT_DOCTRINE, type Blueprint, type ModuleSpec } from "../sim/index.js";
import { OrderCancelCondition } from "../sim/ships.js";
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
function gripped(told = true, away = 400) {
    const run = makeBattle({ seed: 5 }, (ships, world) => {
        const holder = ships.spawn(world, { design: compileBlueprint(HOLDER), x: 0, y: 0, vx: 2, angle: 0, team: 0 });
        const design = compileBlueprint(WRECK);
        const wreck = ships.spawn(world, { design, x: 5.2, y: 0, angle: 0, team: 1 });
        ships.damage.absorb(world.bodies.indexOf(ships.body(wreck)), 0, design.modules[0]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        return { holder, wreck };
    });
    const { ships } = run;
    const order = (given: Order, append = false): void => give(run, { kind: "order", ships: [run.holder], order: given, append });
    const holds = (): boolean => ships.isAlive(run.wreck) && ships.body(run.wreck) === ships.body(run.holder);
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

    it.each(["stop", "flee"] as const)("lets go of it on %s, with an armed enemy in reach", (told) => {
        const { run, enemy, holder, order, holds, play } = gripped();
        if (told === "stop") give(run, { kind: "stop", ships: [holder] });
        else order({ kind: "flee", target: enemy });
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
