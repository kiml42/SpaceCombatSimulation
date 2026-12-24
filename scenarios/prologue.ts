import {
    compileBlueprint,
    DAMAGE_ENERGY_PER_KG,
    DEFAULT_DOCTRINE,
    math,
    settleIds,
    topId,
    type Blueprint,
    type Doctrine,
    type ModuleSpec,
} from "../sim/index.js";
import { OrderCancelCondition } from "../sim/ships.js";
import type { Battle } from "./types.js";
import { makeBattle } from "./battle.js";
import { GUNSHIP } from "./blueprints.js";
import { give, type Command, type Order } from "./commands.js";

/**
 * The campaign's prologue (campaign/campaign.allium), playing itself: a
 * scripted player gives only the orders a player could, and waits for what
 * each step asks before the next. It ends with the ship lost to a gunship,
 * until there is an FTL probe to leave by (SCS-426).
 *
 * Stand-ins, each until the issue named builds the real thing:
 * - a claw built from the core's own metal, for one robots cross to a derelict to take (SCS-423);
 * - nothing locked, the script building in the story's order (SCS-420);
 * - derelicts and a raider made for this scene (SCS-421, SCS-425).
 */

export const PLAYER = 0;
export const CLAW_DERELICT = 1;
export const GUN_DERELICT = 2;
/** The derelicts are on their side too, since a claw takes nothing from a neutral but rock. */
const RAIDERS = 1;

/** The player's core. Half full, for room to take in what is stripped. */
const BARE = settleIds({
    name: "Bare Core",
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
            batteryShare: 0.18,
            fill: 0.5,
        },
    ],
});

/** `modules` built on the bare core. Ids go by place in the list, so each design keeps what the last one built. */
function on(name: string, modules: readonly ModuleSpec[]): Blueprint {
    const next = topId(BARE) + 1;
    return { ...BARE, name, modules: [...BARE.modules, ...modules.map((m, k) => ({ ...m, id: next + k }))] };
}

const engine = (x: number, y: number, angle: number): ModuleSpec => ({ kind: "engine", x, y, angle, length: 0.5, width: 0.5, nozzle: 0.5 });
/** Off to one side, so that it spins the ship as it pushes. */
const LOPSIDED = engine(-2.25, -1.75, math.PI);
/** Its opposite number, built before the bow pair as it is what stops the spin. */
const COUNTER: ModuleSpec = { ...engine(-2.25, 1.75, math.PI), priority: 4 };
/** A pair astern and a pair ahead, so it can turn either way without gathering speed. */
const PAIRS = [LOPSIDED, COUNTER, engine(2.25, 1.75, 0), engine(2.25, -1.75, 0)];
/** Pushing sideways through its middle, without which it cannot line its claw up. */
const SIDES = [engine(0, -2.25, -math.HALF_PI), engine(0, 2.25, math.HALF_PI)];
const CLAW: ModuleSpec = { kind: "claw", x: 2.5, y: 0, angle: 0, length: 1, width: 1 };
const GUN: ModuleSpec = { kind: "hullGun", x: 1.25, y: -2.25, angle: 0, length: 1, width: 0.5 };
/** On the other side, and as big as leaves metal enough for its rounds. */
const BIG_GUN: ModuleSpec = { kind: "hullGun", x: 1.15, y: 2.4, angle: 0, length: 1.7, width: 0.8 };

const FIRST_ENGINE = on("First Engine", [LOPSIDED]);
/** Stops the spin that taking hold of a wreck starts, and strips the gun off one before the rest. */
const STEADY: Doctrine = { ...DEFAULT_DOCTRINE, approach: { ...DEFAULT_DOCTRINE.approach, spinResist: 1, stripPriority: 2 } };
const REDESIGN = { ...on("Two Pairs", PAIRS), doctrine: STEADY };
const CLAWED = { ...on("Clawed", [...PAIRS, ...SIDES, CLAW]), doctrine: STEADY };
const ARMED = { ...on("Armed", [...PAIRS, ...SIDES, CLAW, GUN]), doctrine: STEADY };
const TWO_GUNS = { ...on("Two Guns", [...PAIRS, ...SIDES, CLAW, GUN, BIG_GUN]), doctrine: STEADY };

const CLAW_WRECK: Blueprint = {
    name: "Claw Derelict",
    modules: [
        { kind: "core", x: 0, y: 0, length: 1.5, width: 1.5 },
        { kind: "structure", x: 1.5, y: 0, length: 1.5, width: 1.5 },
        { kind: "claw", x: 2.75, y: 0, angle: 0, length: 1, width: 1 },
        engine(-1, 0.5, math.PI),
        engine(-1, -0.5, math.PI),
    ],
};

/** Heavy enough to grip: a lighter one is knocked tumbling before the claw closes on it. */
const GUN_WRECK: Blueprint = {
    name: "Gun Derelict",
    modules: [
        { kind: "core", x: 0, y: 0, length: 2, width: 2, fill: 0 },
        { kind: "structure", x: 1.75, y: 0, length: 1.5, width: 2 },
        { kind: "hullGun", x: 3.25, y: 0, angle: 0, length: 1.5, width: 0.5, priority: 4 },
        { kind: "tank", x: -1.75, y: 0, length: 1.5, width: 2, fill: 1 },
        { kind: "hold", x: 0, y: 1.75, length: 2, width: 1.5, fill: 0 },
        engine(-2.75, 0.6, math.PI),
        engine(-2.75, -0.6, math.PI),
    ],
};

/** How much of a derelict's engines is shot away. */
const ENGINE_WEAR = 0.8;

/** Its gun is small and fires solid shot, as anything more strips a ship this size of its engines. */
const RAIDER_SHIP: Blueprint = {
    name: "Raider",
    modules: [
        { kind: "core", x: 0, y: 0, length: 1.5, width: 1.5 },
        { kind: "hullGun", x: 1, y: 0, angle: 0, length: 0.5, width: 0.1, fragments: 1 },
        { kind: "engine", x: -1, y: 0.4, angle: math.PI, length: 0.5, width: 0.5, nozzle: 0.5 },
        { kind: "engine", x: -1, y: -0.4, angle: math.PI, length: 0.5, width: 0.5, nozzle: 0.5 },
        { kind: "engine", x: 1, y: 0.55, angle: 0, length: 0.5, width: 0.4, nozzle: 0.5 },
        { kind: "engine", x: 1, y: -0.55, angle: 0, length: 0.5, width: 0.4, nozzle: 0.5 },
    ],
};

/** Armoured all over, its gun and engines too, so that a small gun takes too long to stop it. */
const HEAVY_RAIDER: Blueprint = {
    name: "Heavy Raider",
    modules: [
        { kind: "core", x: 0, y: 0, length: 2, width: 2, reinforcement: 4 },
        { kind: "structure", x: 1.5, y: 0, length: 1, width: 3, reinforcement: 6 },
        { kind: "structure", x: 0, y: 1.25, length: 2, width: 0.5, reinforcement: 6 },
        { kind: "structure", x: 0, y: -1.25, length: 2, width: 0.5, reinforcement: 6 },
        { kind: "hullGun", x: 1.25, y: 1.7, angle: 0, length: 1.5, width: 0.4, fragments: 1, reinforcement: 8 },
        { kind: "engine", x: -1.25, y: 0.5, angle: math.PI, length: 0.5, width: 0.8, nozzle: 0.5, reinforcement: 8 },
        { kind: "engine", x: -1.25, y: -0.5, angle: math.PI, length: 0.5, width: 0.8, nozzle: 0.5, reinforcement: 8 },
        { kind: "engine", x: 2.25, y: 1, angle: 0, length: 0.5, width: 0.5, nozzle: 0.5, reinforcement: 8 },
        { kind: "engine", x: 2.25, y: -1, angle: 0, length: 0.5, width: 0.5, nozzle: 0.5, reinforcement: 8 },
    ],
};

/** Closes slowly, so that the fighters it comes with are there first. */
const SLOW_GUNSHIP: Blueprint = {
    ...GUNSHIP,
    doctrine: {
        ...DEFAULT_DOCTRINE,
        ...GUNSHIP.doctrine,
        approach: { ...DEFAULT_DOCTRINE.approach, ...GUNSHIP.doctrine?.approach, approachSpeed: 15 },
    },
};

/** Where the script has got to. Plain data, so that a copy of the battle plays on by itself. */
export interface Prologue extends Battle {
    /** The step being played, by its place in `PROLOGUE_STEPS`, or their number once it is over. */
    playing: number;
    /** When each step reached so far was finished, in steps of the battle. */
    readonly finished: number[];
    /** Steps the battle has run. */
    ran: number;
}

interface Step {
    /** The spec's own name for it, or for a part of its `claiming_gun_derelict`, `attacked` or `leaving`. */
    readonly name: string;
    /** Who comes in as the step begins. */
    readonly arrives?: readonly ((run: Prologue) => Command)[];
    /** Whether building or stripping is the companion's job in it, done ahead of anything else and under fire. */
    readonly job?: true;
    readonly orders: (run: Prologue) => Command[];
    readonly done: (run: Prologue) => boolean;
}

const tell = (order: Order): Command => ({ kind: "order", ships: [PLAYER], order, append: false });
const build = (blueprint: Blueprint): Command => ({ kind: "remodel", ships: [PLAYER], blueprint });
const built = (battle: Battle): boolean => !battle.ships.isRefitting(PLAYER);

/** A ship that comes in `x`, `y` metres from the player's, moving as it does, as a fight leaves the player anywhere. */
const arrive =
    (blueprint: Blueprint, x: number, y: number) =>
    ({ ships, world }: Battle): Command => {
        const b = world.bodies.indexOf(ships.body(PLAYER));
        const { bodies } = world;
        return {
            kind: "spawn",
            blueprint,
            team: RAIDERS,
            x: bodies.x[b]! + x,
            y: bodies.y[b]! + y,
            vx: bodies.vx[b]!,
            vy: bodies.vy[b]!,
            angle: math.PI,
        };
    };
/** The raiders that can still fight: the derelicts on their side have no working core. */
const raiders = ({ ships }: Battle): number[] =>
    ships.alive.flatMap((_, i) =>
        ships.teamOf(i) === RAIDERS && ships.isAlive(i) && ships.hasControl(i) && !ships.isDisarmed(i) ? [i] : [],
    );
const fight = (battle: Battle): Command[] =>
    raiders(battle).map((target, k) => ({
        kind: "order",
        ships: [PLAYER],
        order: { kind: "attack", target, cancelOn: OrderCancelCondition.CompleteDisable },
        append: k > 0,
    }));
const beaten = (battle: Battle): boolean => raiders(battle).length === 0;

/** Metal for both guns, and rounds for them, kg. */
const ENOUGH_METAL = 13000;
const metal = ({ ships, world }: Battle): number => ships.metal.left(world.bodies.indexOf(ships.body(PLAYER)));
/** Whether the gun derelict's gun has been stripped off it. */
const gunTaken = ({ ships, world }: Battle): boolean => {
    const b = world.bodies.indexOf(ships.body(PLAYER));
    return (
        b === world.bodies.indexOf(ships.body(GUN_DERELICT)) &&
        !ships.currentStructure(PLAYER).modules.some((m) => m.spec.kind === "hullGun")
    );
};

/** Whether the player's ship has every module of its two-gun design, and none needs mending. */
const whole = ({ ships, world }: Battle): boolean => {
    const b = world.bodies.indexOf(ships.body(PLAYER));
    const { modules } = ships.currentStructure(PLAYER);
    return modules.length === TWO_GUNS.modules.length && modules.every((_, m) => ships.damage.integrity(b, m) > 0.95);
};
/** How far off the nearest raider is, m. */
const closest = (battle: Battle): number => {
    const { bodies } = battle.world;
    const b = bodies.indexOf(battle.ships.body(PLAYER));
    return raiders(battle).reduce((near, i) => {
        const e = bodies.indexOf(battle.ships.body(i));
        return math.min(near, math.distance(bodies.x[b]!, bodies.y[b]!, bodies.x[e]!, bodies.y[e]!));
    }, Infinity);
};

/** Faster than a ship that can steer ever turns itself, rad/s. */
const SPINNING = 1;
const spin = ({ ships, world }: Battle): number => math.abs(world.bodies.angularVel[world.bodies.indexOf(ships.body(PLAYER))]!);

/** The spec's steps, from the first engine to the gunship. */
export const PROLOGUE_STEPS: readonly Step[] = [
    { name: "first_engine", job: true, orders: () => [build(FIRST_ENGINE)], done: built },
    { name: "first_move", orders: () => [tell({ kind: "waypoint", target: CLAW_DERELICT })], done: (b) => spin(b) > SPINNING },
    { name: "redesigning", orders: () => [build(REDESIGN)], done: (b) => built(b) && spin(b) < 0.1 },
    { name: "fitting_claw", orders: () => [build(CLAWED)], done: built },
    {
        name: "claiming_gun_derelict",
        job: true,
        orders: () => [tell({ kind: "scavenge", target: GUN_DERELICT })],
        done: gunTaken,
    },
    {
        // The gun alone would leave it without the metal to build one.
        name: "stripping_on",
        job: true,
        arrives: [arrive(RAIDER_SHIP, 3000, 660)],
        orders: () => [],
        done: (run) => metal(run) >= ENOUGH_METAL || run.ships.getCurrentOrder(PLAYER) === undefined,
    },
    {
        name: "building_gun",
        job: true,
        orders: () => [{ kind: "stop", ships: [PLAYER] }, build(ARMED)],
        done: built,
    },
    { name: "fighting_back", orders: fight, done: beaten },
    {
        name: "building_big_gun",
        job: true,
        arrives: [arrive(HEAVY_RAIDER, 5000, -300), arrive(RAIDER_SHIP, 5000, 700)],
        orders: () => [build(TWO_GUNS)],
        done: built,
    },
    { name: "mending", orders: () => [], done: (run) => whole(run) || closest(run) < 1200 },
    { name: "more_raiders", orders: fight, done: beaten },
    {
        // Too strong to fight, and the time to run for the probe, once there is one (SCS-426). Until then it ends the scene.
        name: "gunship",
        arrives: [...[-120, 120, 200].map((y) => arrive(RAIDER_SHIP, 4940, y)), arrive(SLOW_GUNSHIP, 5000, 0)],
        orders: fight,
        done: ({ ships }) => !ships.hasControl(PLAYER),
    },
];

function begin(run: Prologue): void {
    const step = PROLOGUE_STEPS[run.playing];
    run.ships.scripted[PLAYER] = step?.job === true ? 1 : 0;
    if (step === undefined) return;
    for (const comes of step.arrives ?? []) give(run, comes(run));
    for (const command of step.orders(run)) give(run, command);
}

export function prologue(seed = 20261223): Prologue {
    const battle = makeBattle({ seed, projectiles: 64, beams: 16 }, (ships, world) => {
        ships.spawn(world, { design: compileBlueprint(BARE), x: 0, y: 0, angle: 0, team: 0 });
        for (const [x, y, wreck] of [
            [300, 80, CLAW_WRECK],
            [450, -60, GUN_WRECK],
        ] as const) {
            const design = compileBlueprint(wreck);
            const derelict = ships.spawn(world, { design, x, y, angle: 2, team: RAIDERS });
            const body = world.bodies.indexOf(ships.body(derelict));
            design.modules.forEach(({ spec, stats }, m) => {
                const wear = spec.kind === "core" ? 1 : spec.kind === "engine" ? ENGINE_WEAR : 0;
                if (wear > 0) ships.damage.absorb(body, m, wear * stats.hitPoints * DAMAGE_ENERGY_PER_KG);
            });
        }
    });
    const advance = battle.step;
    const run: Prologue = Object.assign(battle, {
        playing: 0,
        finished: [],
        ran: 0,
        // Through `this`, so a copy of the battle plays its own (`clone.ts`).
        step(this: Prologue): void {
            advance.call(this);
            this.ran++;
            const step = PROLOGUE_STEPS[this.playing];
            // Lost: only the gunship's step is over by it.
            if (!this.ships.isAlive(PLAYER) && step?.name !== "gunship") return;
            if (step?.done(this) !== true) return;
            this.finished.push(this.ran);
            this.playing++;
            begin(this);
        },
    });
    begin(run);
    return run;
}
