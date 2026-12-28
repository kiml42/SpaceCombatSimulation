import { describe, expect, it } from "vitest";
import { BEATEN_AFTER, playScene, shipIn, type Scene, type ScenePlay, type Script } from "../campaign/scene.js";
import { turnsOnTheSpot } from "../campaign/ship.js";
import { makeBattle } from "../scenarios/battle.js";
import { CORVETTE } from "../scenarios/blueprints.js";
import { cloneBattle } from "../scenarios/clone.js";
import { give, parseLog } from "../scenarios/commands.js";
import { capture, checksumWorld, compileBlueprint, Snapshot, type ModuleSpec, type ShipView } from "../sim/index.js";
import { PROLOGUE } from "../scenarios/prologue.js";
import { DAMAGE_ENERGY_PER_KG } from "../sim/damage.js";
import { OrderCancelCondition } from "../sim/ships.js";

const away = (player: ShipView, seen: Snapshot): number => {
    const other = shipIn(seen, 1)!;
    return Math.hypot(other.x - player.x, other.y - player.y);
};

/** A corvette is told to wait, meets a friend, closes with it, and turns on an enemy. */
const SCENE: Scene = {
    player: 0,
    start: (seed) =>
        makeBattle({ seed }, (ships, world) => {
            ships.spawn(world, { design: compileBlueprint(CORVETTE), x: 100, y: 50, vx: 5, vy: 0, angle: 0, team: 0 });
        }),
    steps: [
        { name: "waking", says: ["Are you there?"], goal: "readOn" },
        {
            name: "meeting",
            says: ["Someone is out there.", "Go and see."],
            job: true,
            arrives: [{ blueprint: CORVETTE, team: 0, x: 600, y: 0, angle: 0 }],
            goal: (player, seen) => away(player, seen) < 300,
        },
        {
            name: "attacked",
            arrives: [{ blueprint: CORVETTE, team: 1, x: 900, y: 0, angle: Math.PI }],
            begins: () => [{ kind: "stop", ships: [0] }],
            goal: (_, seen) => shipIn(seen, 2)?.hasControl !== true || shipIn(seen, 2)?.disarmed === true,
        },
    ],
};

const SCRIPT: Script = {
    meeting: () => [{ kind: "order", ships: [0], order: { kind: "waypoint", target: 1 }, append: false }],
    attacked: () => [
        {
            kind: "order",
            ships: [0, 1],
            order: { kind: "attack", target: 2, cancelOn: OrderCancelCondition.CompleteDisable },
            append: false,
        },
    ],
};

const run = (play: ScenePlay, steps: number): ScenePlay => {
    for (let i = 0; i < steps; i++) play.step();
    return play;
};
const playTo = (play: ScenePlay, to: number, limit = 9000): ScenePlay => {
    while (play.playing < to && play.ran < limit) play.step();
    expect(play.playing).toBe(to);
    return play;
};
const started = (seed = 1): ScenePlay => {
    const play = run(playScene(SCENE, seed, SCRIPT), 30);
    give(play, { kind: "readOn" });
    return play;
};

describe("a scene", () => {
    it("plays from its first step to its last", () => {
        const play = playTo(started(), SCENE.steps.length);
        expect(play.finished).toHaveLength(SCENE.steps.length);
        // Over, the battle runs on with nothing left to finish.
        run(play, 60);
        expect(play.playing).toBe(SCENE.steps.length);
        expect(play.ships.scripted[0]).toBe(0);
    });

    it("waits for the player to read on where a step asks", () => {
        const play = run(playScene(SCENE, 1, SCRIPT), 120);
        expect(play.playing).toBe(0);
        give(play, { kind: "readOn" });
        run(play, 1);
        expect(play.playing).toBe(1);
        // Used up, so the next step to ask waits afresh.
        expect(play.readOn).toBe(false);
    });

    it("brings in who arrives beside the player's ship, moving as it does, and gives the companion its job", () => {
        const play = run(started(), 1);
        const { bodies } = play.world;
        const [player, other] = [0, 1].map((i) => bodies.indexOf(play.ships.body(i))) as [number, number];
        expect(bodies.x[other]! - bodies.x[player]!).toBeCloseTo(600);
        expect(bodies.vx[other]).toBe(bodies.vx[player]);
        expect(play.ships.scripted[0]).toBe(1);
        playTo(play, 2);
        expect(play.ships.scripted[0]).toBe(0);
    });

    it("plays the same from the same seed and commands, and in a copy", () => {
        const [a, b] = [started(), started()];
        playTo(a, 2);
        const copy = cloneBattle(a);
        for (const play of [a, b, copy]) playTo(play, SCENE.steps.length);
        expect(b.finished).toEqual(a.finished);
        expect(copy.finished).toEqual(a.finished);
        expect(checksumWorld(b.world)).toBe(checksumWorld(a.world));
        expect(checksumWorld(copy.world)).toBe(checksumWorld(a.world));
    });

    it("finishes no step without the player's ship, but one that waits for it to be lost", () => {
        const { start } = SCENE;
        const lost = (goal: "lost" | (() => boolean)): number => {
            const play = playScene({ player: 0, start, steps: [{ name: "only", goal }] }, 1);
            const b = play.world.bodies.indexOf(play.ships.body(0));
            play.ships.currentStructure(0).modules.forEach((_, m) => play.ships.damage.absorb(b, m, 1e15));
            run(play, 12);
            expect(play.ships.hasControl(0)).toBe(false);
            return play.playing;
        };
        expect(lost("lost")).toBe(1);
        for (const goal of [() => true, "readOn"] as const) {
            const play = playScene({ player: 7, start, steps: [{ name: "only", goal }] }, 1);
            give(play, { kind: "readOn" });
            expect(run(play, 12).playing).toBe(0);
        }
    });
});

describe("a ship out of control", () => {
    /** The prologue's bare core, with a corvette far enough off never to reach it, or none. */
    const alone = (enemy: boolean): ScenePlay => {
        const arrives = enemy ? [{ blueprint: CORVETTE, team: 1, x: 200_000, y: 0, angle: 0 }] : [];
        return playScene({ player: 0, start: PROLOGUE.start, steps: [{ name: "only", arrives, goal: () => false }] }, 1);
    };
    /** Run for `seconds` with its core held at about a quarter of its strength, too little to fly on. */
    const down = (play: ScenePlay, seconds: number): ScenePlay => {
        const { damage } = play.ships;
        const b = play.world.bodies.indexOf(play.ships.body(0));
        const { hitPoints } = play.ships.currentStructure(0).modules[0]!.stats;
        for (let i = 0; i < seconds * 60; i++) {
            const over = damage.integrity(b, 0) - 0.25;
            if (over > 0) damage.absorb(b, 0, over * hitPoints * DAMAGE_ENERGY_PER_KG);
            play.step();
        }
        return play;
    };

    it("is beaten after a minute with an enemy about, and not before", () => {
        const play = down(alone(true), BEATEN_AFTER - 1);
        expect(play.lost).toBeNull();
        expect(down(play, 2).lost).toBe("ship");
    });

    it("is given its minute again once the companion has it flying", () => {
        const play = down(alone(true), 10);
        for (let i = 0; i < 60 * (BEATEN_AFTER - 11) && !play.ships.hasControl(0); i++) play.step();
        expect(play.ships.hasControl(0)).toBe(true);
        run(play, 6);
        expect(down(play, BEATEN_AFTER - 5).lost).toBeNull();
    });

    it("is not beaten with nobody there to beat it", () => {
        expect(down(alone(false), BEATEN_AFTER + 30).lost).toBeNull();
    });
});

describe("a ship that turns on the spot", () => {
    const engine = (x: number, y: number, angle: number): ModuleSpec => ({
        kind: "engine",
        x,
        y,
        angle,
        length: 0.5,
        width: 0.5,
        nozzle: 0.5,
    });
    const turns = (...engines: ModuleSpec[]): boolean => {
        const modules: ModuleSpec[] = [{ kind: "core", x: 0, y: 0, length: 4, width: 4 }, ...engines];
        const { ships, world, projectiles, beams, wells } = makeBattle({ seed: 1 }, (s, w) => {
            s.spawn(w, { design: compileBlueprint({ name: "Turner", modules }), x: 0, y: 0, angle: 0, team: 0 });
        });
        return turnsOnTheSpot(shipIn(capture(new Snapshot(), world, ships, projectiles, beams, wells), 0)!);
    };
    const [port, middle, starboard] = [1.75, 0, -1.75].map((y) => engine(-2.25, y, Math.PI)) as [ModuleSpec, ModuleSpec, ModuleSpec];

    it("needs pushes that cancel, turning it each way", () => {
        expect(turns()).toBe(false);
        expect(turns(port)).toBe(false);
        // Either way, but gathering speed.
        expect(turns(port, starboard)).toBe(false);
        // One way only.
        expect(turns(port, engine(2.25, -1.75, 0))).toBe(false);
        // Through its middle, so not at all.
        expect(turns(middle, engine(2.25, 0, 0))).toBe(false);
    });

    it("can do it with three engines, or two pairs", () => {
        expect(turns(port, starboard, engine(2.25, 0, 0))).toBe(true);
        expect(turns(port, starboard, engine(2.25, 1.75, 0), engine(2.25, -1.75, 0))).toBe(true);
    });
});

describe("a scene's commands", () => {
    it("are read back from a log, and refused when malformed", () => {
        const log = [
            { step: 1, command: { kind: "readOn" } },
            { step: 2, command: { kind: "job", ships: [0], on: true } },
        ];
        expect(parseLog(JSON.parse(JSON.stringify(log)))).toEqual(log);
        expect(() => parseLog([{ step: 1, command: { kind: "job", ships: [0] } }])).toThrow();
        const held = [{ step: 3, command: { kind: "holdFire", ships: [0, 1], on: true } }];
        expect(parseLog(held)).toEqual(held);
        expect(() => parseLog([{ step: 1, command: { kind: "holdFire", ships: [0] } }])).toThrow();
    });

    it("mean nothing outside a scene", () => {
        const battle = SCENE.start(1);
        give(battle, { kind: "readOn" });
        expect(battle.readOn).toBeUndefined();
    });
});
