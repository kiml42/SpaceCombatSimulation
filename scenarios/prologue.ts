import {
    blueprintOf,
    compileBlueprint,
    DAMAGE_ENERGY_PER_KG,
    DEFAULT_DOCTRINE,
    math,
    NO_TARGET,
    type ProbeView,
    settleIds,
    topId,
    type Blueprint,
    type Doctrine,
    type ModuleSpec,
    type ShipModuleKind,
    type DesignModule,
    type ShipView,
    type Snapshot,
} from "../sim/index.js";
import { OrderCancelCondition } from "../sim/ships.js";
import type { Battle } from "./types.js";
import { makeBattle } from "./battle.js";
import { GUNSHIP } from "./blueprints.js";
import type { Command, Order } from "./commands.js";
import {
    type Arrival,
    type Call,
    type Goal,
    type Hint,
    type Orders,
    playScene,
    type Scene,
    type ScenePlay,
    type SceneStep,
    type Script,
    shipIn,
} from "../campaign/scene.js";
import { isStopped, type Handling, type Verdict } from "../campaign/handling.js";
import { experienceOf } from "../campaign/experience.js";
import { canFight, holdsStill, turnsBothWays, working } from "../campaign/ship.js";

/**
 * The campaign's prologue (campaign/campaign.allium), playing itself: a
 * scripted player gives only the orders a player could, and waits for what
 * each step asks before the next. It ends with the ship lost to a gunship,
 * until there is an FTL probe to leave by (SCS-426).
 *
 * Its derelicts and raider are stand-ins until SCS-421 and SCS-425.
 */

export const PLAYER = 0;
export const CLAW_DERELICT = 1;
export const GUN_DERELICT = 2;
/** The derelicts are on their side too, since a claw takes nothing from a neutral but rock. */
const RAIDERS = 1;

/** Stops the spin that taking hold of a wreck starts, and strips the gun off one before the rest. */
const STEADY: Doctrine = { ...DEFAULT_DOCTRINE, approach: { ...DEFAULT_DOCTRINE.approach, spinResist: 1, stripPriority: 2 } };

/** The player's core. Metal to try a few designs with, and some room left to take in what is stripped. */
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
            fill: 0.75,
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
/** The companion's idea of a cure: right beside the first, so that it only spins the ship faster. */
const NO_BETTER = engine(-2.25, -1.25, math.PI);
/** Its opposite number, built before the bow pair as it is what stops the spin. */
const COUNTER: ModuleSpec = { ...engine(-2.25, 1.75, math.PI), priority: 4 };
/** A pair astern and a pair ahead, so it can turn either way without gathering speed. */
const PAIRS = [LOPSIDED, COUNTER, engine(2.25, 1.75, 0), engine(2.25, -1.75, 0)];
/** Pushing sideways through its middle, without which it cannot line its claw up. */
const SIDES = [engine(0, -2.25, -math.HALF_PI), engine(0, 2.25, math.HALF_PI)];
const CLAW: ModuleSpec = { kind: "claw", x: 2.25, y: 0, angle: 0, length: 0.5, width: 1 };
/** Firing astern, clear of whatever the claw has hold of, which could come to rest where a gun at the bow is to go. */
const GUN: ModuleSpec = { kind: "hullGun", x: -1.25, y: -2.25, angle: math.PI, length: 1, width: 0.5 };
/** On the other side, and as big as leaves metal enough for its rounds. */
const BIG_GUN: ModuleSpec = { kind: "hullGun", x: -1.15, y: 2.4, angle: math.PI, length: 1.7, width: 0.8 };

const steady = (name: string, modules: readonly ModuleSpec[]): Blueprint => ({ ...on(name, modules), doctrine: STEADY });
const FIRST_ENGINE = on("First Engine", [LOPSIDED]);
/** With the second beside it, under an id no later design has. */
const SECOND_ENGINE: Blueprint = { ...FIRST_ENGINE, name: "Two Engines", modules: [...FIRST_ENGINE.modules, { ...NO_BETTER, id: 100 }] };
export const REDESIGN = steady("Two Pairs", PAIRS);
/** That, and engines to push sideways with, for a leap to be shown off by a ship that is quick to settle. */
export const LEAPT_FROM = steady("Two Pairs and Sides", [...PAIRS, ...SIDES]);
export const CLAWED = steady("Clawed", [...PAIRS, ...SIDES, CLAW]);
const ARMED = steady("Armed", [...PAIRS, ...SIDES, CLAW, GUN]);
const TWO_GUNS = steady("Two Guns", [...PAIRS, ...SIDES, CLAW, GUN, BIG_GUN]);

export const CLAW_WRECK: Blueprint = {
    name: "Claw Derelict",
    modules: [
        { kind: "core", x: 0, y: 0, length: 1.5, width: 1.5 },
        { kind: "structure", x: 1.5, y: 0, length: 1.5, width: 1.5 },
        { kind: "claw", x: 2.5, y: 0, angle: 0, length: 0.5, width: 1 },
        engine(-1, 0.5, math.PI),
        engine(-1, -0.5, math.PI),
    ],
};

/**
 * Heavy enough to grip: a lighter one is knocked tumbling before the claw closes on it. Either gun is enough to learn
 * from, and they face apart so that one knock does not spoil both.
 */
export const GUN_WRECK: Blueprint = {
    name: "Gun Derelict",
    modules: [
        { kind: "core", x: 0, y: 0, length: 2, width: 2, fill: 0 },
        { kind: "structure", x: 1.75, y: 0, length: 1.5, width: 2 },
        { kind: "hullGun", x: 3.25, y: 0, angle: 0, length: 1.5, width: 0.5, priority: 4 },
        { kind: "hullGun", x: 0, y: -1.75, angle: -math.HALF_PI, length: 1.5, width: 0.5, priority: 4 },
        { kind: "tank", x: -1.75, y: 0, length: 1.5, width: 2, fill: 1 },
        { kind: "hold", x: 0, y: 1.75, length: 2, width: 1.5, fill: 0 },
        engine(-2.75, 0.6, math.PI),
        engine(-2.75, -0.6, math.PI),
    ],
};

/** How much of a derelict's parts is shot away: all of the claw, so that no knock can damage it further. */
const WEAR: Readonly<Partial<Record<ShipModuleKind, number>>> = { core: 1, claw: 1, engine: 0.8 };

/** With no gun left, it rams instead, from as far off as it is. */
const RAMS: Doctrine = { ...DEFAULT_DOCTRINE, approach: { ...DEFAULT_DOCTRINE.approach, ramRadii: 1000 } };

/** Its gun is small and fires solid shot, as anything more strips a ship this size of its engines. */
export const RAIDER_SHIP: Blueprint = {
    name: "Raider",
    doctrine: RAMS,
    modules: [
        { kind: "core", x: 0, y: 0, length: 1.5, width: 1.5 },
        { kind: "hullGun", x: 1, y: 0, angle: 0, length: 0.5, width: 0.1, fragments: 1 },
        { kind: "engine", x: -1, y: 0.4, angle: math.PI, length: 0.5, width: 0.5, nozzle: 0.5 },
        { kind: "engine", x: -1, y: -0.4, angle: math.PI, length: 0.5, width: 0.5, nozzle: 0.5 },
        { kind: "engine", x: 1, y: 0.55, angle: 0, length: 0.5, width: 0.4, nozzle: 0.5 },
        { kind: "engine", x: 1, y: -0.55, angle: 0, length: 0.5, width: 0.4, nozzle: 0.5 },
    ],
};

/** With little left in its tank, so that a player who never got a gun can outlast it and take that one. */
const DRY_RAIDER: Blueprint = {
    ...RAIDER_SHIP,
    modules: [{ kind: "core", x: 0, y: 0, length: 1.5, width: 1.5, fill: 0.1 }, ...RAIDER_SHIP.modules.slice(1)],
};

/** Armoured all over, its gun and engines too, so that a small gun takes too long to stop it. */
export const HEAVY_RAIDER: Blueprint = {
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

/** Closes slowly, so that the fighters it comes with are there first, and from far enough off that its guns do not reach before the probe leaves. */
const SLOW_GUNSHIP: Blueprint = {
    ...GUNSHIP,
    doctrine: {
        ...DEFAULT_DOCTRINE,
        ...GUNSHIP.doctrine,
        approach: { ...DEFAULT_DOCTRINE.approach, ...GUNSHIP.doctrine?.approach, approachSpeed: 15 },
    },
};

const tell = (order: Order): Command => ({ kind: "order", ships: [PLAYER], order, append: false });
const build = (blueprint: Blueprint): Command => ({ kind: "remodel", ships: [PLAYER], blueprint });
/** Done building, with at least `count` working modules of `kind`: a ship told to build nothing is done too, and has none. */
const isBuilt = (player: ShipView, kind: string, count: number): boolean => player.refitting !== true && working(player, kind) >= count;
const has =
    (kind: string, count = 1): Goal =>
    (player) =>
        isBuilt(player, kind, count);

/** A raider coming in facing the player. */
const raider = (blueprint: Blueprint, x: number, y: number): Arrival => ({ blueprint, team: RAIDERS, x, y, angle: math.PI });
/** The raiders not beaten yet: the derelicts on their side have no working core. */
const raiders = (seen: Snapshot): ShipView[] => {
    const player = shipIn(seen, PLAYER);
    return seen.ships.slice(0, seen.shipCount).filter((ship) => ship.team === RAIDERS && canFight(ship, player));
};
const hostile = (seen: Snapshot): readonly number[] => raiders(seen).map((ship) => ship.ship!);
const fight: Orders = (_, seen) =>
    raiders(seen).map((ship, k) => ({
        kind: "order",
        ships: [PLAYER],
        order: { kind: "attack", target: ship.ship!, cancelOn: OrderCancelCondition.CompleteDisable },
        append: k > 0,
    }));
const beaten: Goal = (_, seen) => raiders(seen).length === 0;
/** Whether every raider left is out of fuel, which is as good as a player with no gun can do. */
const allStranded: Goal = (_, seen) => raiders(seen).every(({ stranded }) => stranded === true);

/** More trouble than this to get hold of is too much, m. */
const TOO_FAR = 1500;
/** The raider's wreck that is least trouble to get hold of from where the player's ship is, being near and slow beside it, if any is little enough. */
function easiestWreck(player: ShipView, seen: Snapshot): ShipView | undefined {
    const trouble = ({ x, y, vx, vy }: ShipView): number =>
        math.distance(player.x, player.y, x, y) + 20 * math.distance(player.vx, player.vy, vx, vy);
    return seen.ships
        .slice(0, seen.shipCount)
        .filter(({ team, ship, body, hasControl, currentStructure }) => {
            const isRaider = team === RAIDERS && ship! > GUN_DERELICT && body !== player.body;
            return isRaider && !hasControl && currentStructure.cores.length > 0;
        })
        .filter((wreck) => trouble(wreck) < TOO_FAR)
        .sort((a, b) => trouble(a) - trouble(b))[0];
}
/** How far from that wreck the FTL probe is to come, m. It drifts as the wreck does, or stripping it would carry the player off. */
const PROBE_OFF = 500;
/** Off to the side of the way there from the player's ship, and away from where the raiders come from. */
const callProbe: Orders = (player, seen) => {
    const { x, y, vx, vy } = easiestWreck(player, seen) ?? player;
    const far = math.distance(player.x, player.y, x, y);
    const [nx, ny] = far > 0 ? [(player.y - y) / far, (x - player.x) / far] : [-1, 0];
    const off = nx > 0 ? -PROBE_OFF : PROBE_OFF;
    return [{ kind: "probe", x: x + nx * off, y: y + ny * off, vx, vy, ...PROBE_STOP }];
};
/** Its circle, m, and how long until it comes and then stays, s: time to strip a raider, then to get inside, and too little for the gunship to arrive. */
const PROBE_STOP = { radius: 200, comesIn: 150, stays: 150 };
/** How long the flash as it comes or goes hides what is there, s. */
const FLASH_FADES = 3;
/** Whether the probe has been, and gone without the player. */
const isLeftBehind = ({ probe, jump }: Snapshot): boolean => probe === null && jump !== null && !jump.along;
const fromProbe = (player: ShipView, probe: ProbeView): number => math.distance(player.x, player.y, probe.x, probe.y);
const isOutside = (player: ShipView, probe: ProbeView): boolean => fromProbe(player, probe) > probe.radius + player.currentStructure.radius;
/** Whether the player's ship has already been told to go to the probe. */
const isApproaching = (player: ShipView): boolean => player.orders?.[0]?.kind === "approachProbe";
/** Whether it will soon be too late to get back to it before it leaves, with time to turn round and stop. */
const isStraying = (player: ShipView, probe: ProbeView): boolean => {
    const left = probe.seconds + (probe.coming ? PROBE_STOP.stays : 0);
    return fromProbe(player, probe) - probe.radius > 30 * (left - 50);
};
const isInside = (player: ShipView, probe: ProbeView): boolean => fromProbe(player, probe) < probe.radius - player.currentStructure.radius;

/** Metal for both guns, and rounds for them, kg. */
const ENOUGH_METAL = 13000;
/** What a module is, or was before it was taken apart as far as its walls, which are structure. */
const kindOf = ({ spec, origin }: DesignModule): string => origin?.design.modules[origin.module]!.spec.kind ?? spec.kind;
const metal = ({ currentStructure, metal }: ShipView): number =>
    currentStructure.modules.reduce((kg, { stats }, m) => kg + (stats.metal > 0 ? metal![m]! * stats.metal : 0), 0);
/** Whether enough of the gun derelict's guns has been taken apart to learn how to build one: one of them, if it was not knocked about. */
const gunLearnt = (player: ShipView): boolean => experienceOf(player, "hullGun") === 1;
/** The guns there are to learn from, on the derelict, what has broken off it, or a raider run dry. */
const withGuns = (seen: Snapshot): number[] =>
    seen.ships
        .slice(0, seen.shipCount)
        .filter(({ currentStructure }) => currentStructure.modules.some((m) => kindOf(m) === "hullGun"))
        .map((ship) => ship.ship!);

/** Whether the player's ship has hold of a wreck with one of those guns on it. */
const holdsGuns = (player: ShipView, seen: Snapshot): boolean => withGuns(seen).some((ship) => shipIn(seen, ship)!.body === player.body);
/** Whether there is no gun left to learn from, and not enough learnt. */
const gunsGone = (player: ShipView, seen: Snapshot): boolean => withGuns(seen).length === 0 && !gunLearnt(player);
/** Whether there is a gun adrift, off its ship, sound enough to be worth grabbing by itself. */
const isGunLoose = (player: ShipView, seen: Snapshot): boolean =>
    withGuns(seen)
        .map((ship) => shipIn(seen, ship)!)
        .some(
            ({ body, integrity, currentStructure: { modules } }) =>
                body !== player.body &&
                !modules.some(({ spec }) => spec.kind === "core") &&
                modules.some(({ spec }, m) => spec.kind === "hullGun" && integrity[m]! > 0.5),
        );
/** Whether what the player's ship has hold of is a gun that came off its ship, rather than the ship: no core but their own. */
const holdsLooseGun = (player: ShipView, seen: Snapshot): boolean =>
    holdsGuns(player, seen) && player.currentStructure.modules.filter(({ spec }) => spec.kind === "core").length < 2;
const LOOSE_GUN = "We've knocked a gun off, but it looks like it's in one piece! I've circled it. Right-click it to grab it.";
const OTHER_GUN = "That one was too knocked about to learn it all from. There's another, though. Right-click it to grab it.";
const LET_GO = "We've lost hold of it. Right-click it to grab it again.";
/** What is said to a player with no hold of a gun, `otherwise` where none has come off. */
const pointsToGun = (player: ShipView, seen: Snapshot, otherwise?: string): string | undefined => {
    if (holdsGuns(player, seen) || withGuns(seen).length === 0) return undefined;
    if (isGunLoose(player, seen)) return LOOSE_GUN;
    // One has been taken apart to the last, to no use.
    return (player.takenApart?.hullGun?.parts ?? 0) > 0.99 ? OTHER_GUN : otherwise;
};
/** Whether a raider with a gun is still flown, its tanks empty. */
const hasRunDry = (seen: Snapshot): boolean =>
    withGuns(seen)
        .map((ship) => shipIn(seen, ship)!)
        .some(({ team, hasControl, fuel, currentStructure: { modules } }) => {
            const isEmpty = modules.every(({ stats }, m) => stats.fuel === 0 || fuel![m]! < 0.02);
            return team === RAIDERS && hasControl && isEmpty;
        });
/** Whether there is metal enough to build a gun, or no more being fetched. */
const hasGunMetal: Goal = (player) => metal(player) >= ENOUGH_METAL || player.orders === undefined;
/** How long the companion's words on having no gun are left to sink in before anything comes of it, s. */
const SINKS_IN = 4;
const GENTLY = "I guess we should have come in a bit more gently, so I could have salvaged more of the guns.";
/** How long a player with no gun has to last against the final two raiders, s: one of them may use up its shells and not its fuel. */
const HOLDS_OUT = 420;
/** Whether the player never got a gun: the final two raiders have been already, and what is left is the FTL probe. */
const isUnarmed: SceneStep["skips"] = (_, __, went) => went("still_unarmed");
const LAST_RAIDERS = [raider(HEAVY_RAIDER, 5000, -300), raider(RAIDER_SHIP, 5000, 700)];

/** Whether the claw derelict's claw has been taken apart, down to the last of its walls: no less of a smashed one is enough. */
const clawLearnt: Goal = (player) => experienceOf(player, "claw") === 1;
/** Whether the claw derelict has none left, taken apart or knocked off: the companion fetches from nowhere else. */
const clawGone = (_: ShipView, seen: Snapshot): boolean =>
    shipIn(seen, CLAW_DERELICT)?.currentStructure.modules.some((m) => kindOf(m) === "claw") !== true;
/** Whether the companion is on the player's ship. */
const companionHome: Goal = (player) => player.leap === undefined && player.aboard?.some((n) => n > 0) === true;

/** Whether the player's ship has every module of its design, and none needs mending. */
const whole = ({ refitting, integrity }: ShipView): boolean => refitting !== true && integrity.every((left) => left > 0.95);
/** How far off the nearest raider is, m. */
const closest = (player: ShipView, seen: Snapshot): number =>
    raiders(seen).reduce((near, { x, y }) => math.min(near, math.distance(player.x, player.y, x, y)), Infinity);

/** What one engine off to the side has a ship at by the time it has turned right round, rad/s. */
const SPINNING = 1.5;
const spin = (ship: ShipView): number => math.abs(ship.angularVel!);

/** The player's own design, told to resist spinning now that it can: what every later one they make of it starts with. */
const steadied = ({ blueprint, currentStructure }: ShipView): Command[] => {
    const own = blueprintOf(blueprint ?? currentStructure);
    if (own === undefined) return [];
    const { approach, ...rest } = own.doctrine ?? DEFAULT_DOCTRINE;
    const { spinResist, stripPriority } = STEADY.approach;
    return [build({ ...own, doctrine: { ...rest, approach: { ...approach, spinResist, stripPriority } } })];
};

/**
 * Whether the player's ship is being built to engines other than `theirs`, the companion's so far: the player has
 * sent a design of their own, and it gives up on its own.
 */
const isOwnDesign = ({ blueprint, currentStructure }: ShipView, theirs: readonly ModuleSpec[]): boolean => {
    // As it was drawn: compiled, an engine is laid out with its nozzle.
    const drawn = blueprintOf(blueprint ?? currentStructure)?.modules.filter((m) => !("kind" in m) || m.kind === "engine") ?? [];
    return (
        drawn.length !== theirs.length ||
        !theirs.every((their) => drawn.some((m) => "kind" in m && m.x === their.x && m.y === their.y && m.angle === their.angle))
    );
};
const BOTH = [LOPSIDED, NO_BETTER];

/** What the companion makes of how a redesign has the ship moving. */
const VERDICTS: Readonly<Record<Verdict, string>> = {
    same: "It's stopped getting worse, but it's not getting any better. Try something different.",
    faster: "That doesn't seem to have helped. Try something different.",
    slower: "That seems to be working, the spin is slowing down.",
    reversed: "Oh, now we're spinning the other way. Maybe you should combine the two.",
};
const judged = (player: ShipView, _seen: Snapshot, _spent: number, handling?: Handling | null): string | undefined => {
    if (handling?.isChanged !== true) return player.refitting === true ? "On it. Give me a minute." : undefined;
    return handling.builtAt === null ? "Okay, let's try that." : handling.verdict === null ? undefined : VERDICTS[handling.verdict];
};
/** How long the companion leaves a player to try again before it nudges them, s. */
const NUDGES_AFTER = 15;
const BALANCE: Hint = {
    after: 45,
    when: (player, _seen, spent, handling) =>
        player.refitting !== true &&
        !turnsBothWays(player) &&
        (handling?.isChanged !== true ||
            (handling.verdict !== null && handling.verdict !== "slower" && spent - handling.judgedAt > NUDGES_AFTER)),
    says: "I'm sure I've heard people talk about balanced thrust. Maybe try that?",
};
/** Whether the ship has been got under control: however still it is, one that could not stop another spin has not. */
const isSteady = (player: ShipView, _seen: Snapshot, spent: number, handling?: Handling | null): boolean =>
    player.refitting !== true && turnsBothWays(player) && handling != null && isStopped(handling, spent);

/** Slower than this past the wreck, a ship told to hold by it is as near still as it will get, m/s. */
const SETTLED = 0.5;
/** Whether the player's ship has been told to hold by the claw derelict, and so is seeing to it. */
const isHolding = ({ orders }: ShipView, seen: Snapshot): boolean =>
    orders?.[0]?.kind === "waypoint" && orders[0].target === shipIn(seen, CLAW_DERELICT)?.body;
/** How the companion's leap is going, and what it needs of the ship; only once, while the ship is seeing to that. */
const leaping = (player: ShipView, seen: Snapshot): string | undefined => {
    const { leap } = player;
    if (leap?.at === "flying") return "Jumping!";
    if (leap?.asks === undefined) return undefined;
    const wreck = shipIn(seen, CLAW_DERELICT);
    const drift = wreck === undefined ? 0 : math.distance(player.vx, player.vy, wreck.vx, wreck.vy);
    if (isHolding(player, seen) && drift > SETTLED) return "Steady. I'll jump back as soon as we're still.";
    return leap.asks === "closer" ? "A bit closer, and I'll jump back." : "Hold still by the wreck, and I'll jump back.";
};
/** How long a ship by the wreck has to settle before the companion says anything of it, s. */
const SETTLES_IN = 10;
/** The same on the way to the claw, and once it is on the wreck: nothing while the ship may yet settle of itself. */
const fetching = (player: ShipView, seen: Snapshot, spent: number): string | undefined => {
    const { leap } = player;
    if (leap?.at === "across") return "Made it! I'm on. Now, how does this come apart?";
    if (leap?.at === "flying") return "Jumping!";
    if (leap?.asks === undefined || spent < SETTLES_IN || isHolding(player, seen)) return undefined;
    return leap.asks === "closer"
        ? "We're too far away. Right-click the wreck to approach it. Redesign the engines if we're not managing to get close."
        : "Close enough, but we're moving too much. Hold still by it.";
};
/** For a ship slow to settle beside something, or to line up with it, for want of engines to do it with. */
const LOOK_AT_OTHERS =
    "Space ships I've seen in the past had engines pointing forwards, or even sideways. There must be a reason. Maybe we should try it?";
/** Nearer than this, a ship is trying to settle rather than still on its way, m. */
const SETTLING = 100;
const near = (player: ShipView, wreck: ShipView | undefined, within = SETTLING): boolean =>
    wreck !== undefined && math.distance(player.x, player.y, wreck.x, wreck.y) < within;
/** Near enough to the claw derelict to make out its claw, and not much further than the companion can jump, m. */
const CLOSE = 50;
const isClose = (player: ShipView, seen: Snapshot): boolean => near(player, shipIn(seen, CLAW_DERELICT), CLOSE);
/** For a player who has knocked the claw off, whichever step they are at. */
const CLAW_LOST: Hint = {
    after: 1,
    when: clawGone,
    says: "That's knocked the claw clean off, and I can't learn it from what's left. I guess we should have gone in slower.",
};

/** The spec's steps, as far as the gunship. Some are parts of its `first_move`, `claiming_gun_derelict`, `attacked` and `leaving`. */
export const PROLOGUE_STEPS: readonly SceneStep[] = [
    {
        name: "waking",
        sight: 0,
        lights: [],
        // The core comes on partway through the first.
        repeats: (n) => (n === 0 ? "rt: attempt 41" : `core restart: attempt ${41 + n}`),
        goal: "readOn",
    },
    {
        name: "greeting",
        sight: 0,
        lights: [],
        says: [
            "Wait. That one did something.",
            "Oh. Hello! I'd nearly given up.",
            "Let me introduce myself. I'm a repair robot, and I've been trying to get you working for quite some time now.",
            "You're on backup power. Switching you over to your main generator.",
        ],
        goal: () => true,
    },
    // Its core's lights one at a time, with nothing else to look at, to teach what each colour is.
    {
        name: "generator",
        sight: 0,
        lights: ["generator"],
        // As long as it takes to come up (`host/coreLights.ts`), and a moment more.
        goal: (_player, _seen, spent) => spent > 2.7,
    },
    {
        name: "battery",
        sight: 0,
        lights: ["generator", "battery"],
        begins: () => [{ kind: "flatten", ships: [PLAYER] }],
        // Nothing waits for it to be read, so that the battery is filling as it is pointed out.
        remarks: (_player, _seen, spent) => (spent > 2 ? "And it looks like your battery's working, you can see it charging." : undefined),
        goal: (_player, _seen, spent) => spent > 9,
    },
    {
        name: "fuel",
        sight: 0,
        lights: ["generator", "battery", "fuel"],
        says: ["I've found your fuel tank. There's a fair bit left."],
        // The battery goes on filling behind the words.
        runsOn: true,
        goal: "readOn",
    },
    {
        name: "metal",
        sight: 0,
        lights: ["generator", "battery", "fuel", "metal"],
        says: [
            "And I've worked out how to get into your hold. There's some metal in there. I can work with metal.",
            "Let me see about the short-range sensors.",
        ],
        runsOn: true,
        goal: "readOn",
    },
    {
        name: "looking_round",
        sight: 3.6,
        lights: ["generator", "battery", "fuel", "metal"],
        says: [
            "There you are! I think I might have wiped your memory, so I should probably introduce you too.",
            "You're the core of a powerful starship. At least, I hope you are. The rest of the starship seems to be missing at the moment.",
        ],
        runsOn: true,
        goal: "readOn",
    },
    {
        name: "control",
        sight: 3.6,
        says: [
            "That green light shows that you have control, not of much at the moment, I'm afraid.",
            "Finally, your long-range sensors, let's see what's out there.",
        ],
        goal: (_player, _seen, spent) => spent > 0.5,
    },
    {
        name: "first_move",
        shows: () => [CLAW_DERELICT],
        says: [
            "Looks like we have some company. There are two wrecks, we might be able to scavenge something useful.",
            "I've marked the nearer one. Right-click it to move closer, so we can get a better look at it.",
        ],
        asks: "Right-click the ringed wreck to go to it",
        goal: (player) => (player.orders?.length ?? 0) > 0 || isOwnDesign(player, []),
    },
    {
        name: "setting_off",
        skips: (player) => isOwnDesign(player, []),
        shows: () => [CLAW_DERELICT],
        remarks: () => "Here we go!",
        goal: (player, _seen, spent) => spent > 5 || isOwnDesign(player, []),
    },
    {
        name: "first_engine",
        skips: (player) => isOwnDesign(player, []),
        shows: () => [CLAW_DERELICT],
        says: [
            "Looks like you've set the course, but we're still not moving.",
            "Ah. We don't have an engine, we'll need one of those.",
            "I'll use some of your metal to build one. Just give me a minute.",
            "Point at me and scroll to zoom in, if you want to watch me work.",
        ],
        asks: "Wait while the companion builds an engine",
        job: true,
        begins: () => [build(FIRST_ENGINE)],
        goal: (player) => isBuilt(player, "engine", 1) || isOwnDesign(player, [LOPSIDED]),
    },
    {
        name: "setting_off_again",
        skips: (player) => isOwnDesign(player, [LOPSIDED]),
        shows: () => [CLAW_DERELICT],
        // Held for this with the engine just done, to be looked at before it spins the ship.
        says: ["There you go, one engine."],
        remarks: (player) => ((player.orders?.length ?? 0) === 0 ? "Tell us to go over there again." : "And we're off!"),
        // Its orders still stand, so it is off as soon as that is read, and once round before anything is said of it.
        goal: (player) => spin(player) > SPINNING || isOwnDesign(player, [LOPSIDED]),
    },
    {
        name: "spinning",
        skips: (player) => isOwnDesign(player, [LOPSIDED]),
        shows: () => [CLAW_DERELICT],
        remarks: () => "Oh, but we're spinning.",
        goal: (player, _seen, spent) => spent > 2.5 || isOwnDesign(player, [LOPSIDED]),
    },
    {
        name: "second_engine",
        skips: (player) => isOwnDesign(player, [LOPSIDED]),
        shows: () => [CLAW_DERELICT],
        says: ["I've heard about pairs of engines, so let's try that."],
        asks: "Wait while the companion builds another engine",
        job: true,
        begins: () => [build(SECOND_ENGINE)],
        goal: (player) => isBuilt(player, "engine", 2) || isOwnDesign(player, BOTH),
    },
    {
        name: "both_engines",
        skips: (player) => isOwnDesign(player, BOTH),
        shows: () => [CLAW_DERELICT],
        remarks: (_player, _seen, spent) => (spent < 3.5 ? "Done, let's see if that helps." : "If anything, that's just making it worse."),
        // Long enough to see it spin faster, and to read that.
        goal: (player, _seen, spent) => spent > 7 || isOwnDesign(player, BOTH),
    },
    {
        // In place of the rest of the companion's own attempts, whenever the player gets in first.
        name: "own_design",
        skips: (player) => !isOwnDesign(player, BOTH),
        says: ["Oh, it looks like you've updated your own blueprint. I'll go with what you've planned."],
        watchesHandling: true,
        remarks: (player, seen, spent, handling) =>
            handling?.isChanged === true
                ? judged(player, seen, spent, handling)
                : player.refitting !== true && spin(player) > SPINNING
                  ? "Now we're spinning. Try a different arrangement of engines."
                  : undefined,
        hints: [BALANCE],
        asks: "Get your ship under control with engines of your own design",
        goal: isSteady,
    },
    {
        name: "redesigning",
        skips: (_, __, went) => went("own_design"),
        says: [
            "I'm good at fixing things, but I've always had a blueprint to follow for building things before.",
            "Maybe you'd do a better job. Press Redesign at the bottom of your screen. Move the engines to the right places, and I'll take apart the old ones and build new ones for you.",
        ],
        // Its engines are left burning, as they are the player's to command. The spin levels off, and can always be stopped.
        watchesHandling: true,
        remarks: judged,
        hints: [BALANCE],
        asks: "Redesign your ship so that it stops spinning",
        goal: isSteady,
    },
    {
        name: "closing_in",
        shows: () => [CLAW_DERELICT],
        begins: steadied,
        says: ["It looks like you have a bit more control now, good job."],
        remarks: (player, seen) =>
            (player.orders?.length ?? 0) === 0 && !isClose(player, seen) ? "Let's get a closer look at that wreck." : undefined,
        hints: [CLAW_LOST, { after: 90, when: (player) => !holdsStill(player), says: LOOK_AT_OTHERS }],
        asks: "Right-click the ringed wreck to go up close to it",
        // However fast it is going past.
        goal: (player, seen) => isClose(player, seen) && !clawGone(player, seen),
    },
    {
        name: "spotting_claw",
        shows: () => [CLAW_DERELICT],
        says: [
            "That wreck has a claw, which is essential for us to be able to scavenge parts from wrecks.",
            "I could take it apart to work out how to build one for you, but there's no safe way to get over there without us having a claw already.",
        ],
        hints: [CLAW_LOST],
        // Long enough for that to sink in.
        goal: (_player, _seen, spent) => spent > 3,
    },
    {
        name: "taking_claw",
        shows: () => [CLAW_DERELICT],
        says: ["I'm going to have to jump, aren't I? Hold as steady as you can while I jump. Promise to catch me if I miss."],
        remarks: fetching,
        hints: [
            CLAW_LOST,
            {
                after: SETTLES_IN,
                when: (player, seen) =>
                    player.refitting !== true &&
                    player.leap?.at === "aboard" &&
                    player.leap.asks !== undefined &&
                    isHolding(player, seen) &&
                    near(player, shipIn(seen, CLAW_DERELICT)),
                says: "We're not settling. Maybe work on the design of the ship some more, so that it can hold still?",
            },
            { after: 90, when: (player, seen) => near(player, shipIn(seen, CLAW_DERELICT)) && !holdsStill(player), says: LOOK_AT_OTHERS },
        ],
        asks: "Right-click the ringed wreck to hold close to it, so the companion can jump across and take its claw apart",
        fetch: { from: CLAW_DERELICT, kind: "claw" },
        goal: clawLearnt,
    },
    {
        name: "bringing_claw",
        shows: () => [CLAW_DERELICT],
        says: [
            "I've finished taking the claw apart, I can see how it's supposed to work now.",
            "I'm coming back. Hold us steady while I jump.",
        ],
        remarks: leaping,
        asks: "Hold steady by the wreck while the companion jumps back",
        goal: companionHome,
    },
    {
        name: "fitting_claw",
        says: [
            "Phew. I'm back. I hope I never have to do that again.",
            "Now I can build a claw, click Redesign again to tell me where to put one.",
        ],
        asks: "Redesign your ship with a claw at the front",
        goal: has("claw"),
    },
    {
        name: "grabbing_wreck",
        shows: withGuns,
        says: [
            "Finished. Now we can grab onto a wreck to salvage it, and I can keep my feet on solid plating the whole time.",
            "Let's go and see if the other wreck is worth salvaging. Right-clicking on it will grab it with the claw, now we have one.",
        ],
        asks: "Right-click the ringed wreck to grab it",
        remarks: (player, seen) => pointsToGun(player, seen),
        hints: [
            { after: 45, when: (player, seen) => near(player, shipIn(seen, GUN_DERELICT)) && !holdsStill(player), says: LOOK_AT_OTHERS },
        ],
        job: true,
        goal: (player, seen) => holdsGuns(player, seen) || gunLearnt(player) || gunsGone(player, seen),
    },
    {
        name: "claiming_loose_gun",
        skips: (player, seen) => !holdsLooseGun(player, seen),
        shows: withGuns,
        says: ["Got it. It's just the gun, and that's the part we want. I'll take it apart."],
        remarks: (player, seen) => pointsToGun(player, seen, LET_GO),
        remarksAgain: true,
        asks: "Keep hold of the gun while the companion takes it apart",
        job: true,
        goal: (player, seen) => gunLearnt(player) || gunsGone(player, seen),
    },
    {
        name: "claiming_gun_derelict",
        skips: (player, seen, went) => went("claiming_loose_gun") || gunLearnt(player) || gunsGone(player, seen),
        shows: withGuns,
        says: [
            "Got it. This one has two guns on it, and I only need one to learn from, if it's in good shape. I'll go across and take it apart.",
        ],
        remarks: (player, seen) => pointsToGun(player, seen, LET_GO),
        remarksAgain: true,
        asks: "Keep hold of the wreck while the companion takes a gun off it",
        job: true,
        goal: (player, seen) => gunLearnt(player) || gunsGone(player, seen),
    },
    {
        name: "guns_wasted",
        skips: (player, seen) => !gunsGone(player, seen) || experienceOf(player, "hullGun") === 0,
        says: [
            "I've taken the guns apart completely, but there wasn't enough left for me to work out how to build one. Hopefully we're not going to have to fight anything.",
            GENTLY,
        ],
        goal: (_, __, spent) => spent >= SINKS_IN,
    },
    {
        name: "guns_destroyed",
        skips: (player, seen) => !gunsGone(player, seen) || experienceOf(player, "hullGun") > 0,
        says: ["Looks like we destroyed the guns in our approach. There's nothing left for me to salvage.", GENTLY],
        goal: (_, __, spent) => spent >= SINKS_IN,
    },
    {
        name: "outlasting_raider",
        skips: gunLearnt,
        says: [
            "Company, 3 km out, and not the friendly sort. And we've nothing to shoot it with.",
            "It's nearly out of fuel, though. If we can stay out of its way until it runs dry, it can't come after us any more.",
        ],
        asks: "Hold out until the raider runs out of fuel",
        shows: hostile,
        arrives: [raider(DRY_RAIDER, 3000, 660)],
        hints: [
            {
                after: 20,
                when: (player) => player.orders?.[0]?.kind !== "flee",
                says: "We could make a run for it. Press Flee, then click the raider.",
            },
        ],
        goal: (player, seen, spent) => gunLearnt(player) || allStranded(player, seen, spent),
    },
    {
        // Rammed, say, before it could run dry.
        name: "taking_wrecks_gun",
        skips: (player, seen, went) => !went("outlasting_raider") || gunLearnt(player) || hasRunDry(seen) || gunsGone(player, seen),
        says: ["Well, that's stopped it! And there's still a gun on it. Right-click it to grab it, gently this time."],
        asks: "Grab the raider, and keep hold while the companion takes its gun off",
        shows: withGuns,
        job: true,
        goal: (player, seen) => gunLearnt(player) || gunsGone(player, seen),
    },
    {
        name: "taking_raiders_gun",
        skips: (player, seen, went) =>
            !went("outlasting_raider") || gunLearnt(player) || went("taking_wrecks_gun") || gunsGone(player, seen),
        says: [
            "It's out of fuel! It's not going anywhere now, and it's got a gun on it.",
            "Let's take it. Right-click it to grab it, gently this time. It can still shoot, but only until its charge runs out.",
        ],
        asks: "Grab the raider, and keep hold while the companion takes its gun off",
        shows: withGuns,
        job: true,
        goal: (player, seen) => gunLearnt(player) || gunsGone(player, seen),
    },
    {
        name: "learning_raiders_gun",
        skips: (player, _, went) => !went("outlasting_raider") || !gunLearnt(player),
        says: [
            "I've taken apart enough to know how to build a gun now. Press Redesign, and show me where you want it.",
            "If we stay connected to the raider, I can get more metal off it for a bigger one.",
        ],
        asks: "Redesign your ship with a hull gun",
        job: true,
        goal: has("hullGun"),
    },
    {
        name: "still_unarmed",
        skips: gunLearnt,
        givesUpOn: ["hullGun"],
        says: [
            "That's its gun gone as well. We'll have to do without one.",
            "And there are two more coming. One's armoured all over. I don't like our chances.",
        ],
        asks: "Survive the raiders",
        shows: hostile,
        arrives: LAST_RAIDERS,
        goal: (player, seen, spent) => spent >= HOLDS_OUT || allStranded(player, seen, spent),
    },
    {
        // The gun alone would leave it without the metal to build one.
        name: "company",
        skips: (_, __, went) => went("outlasting_raider") || !went("claiming_loose_gun"),
        says: [
            "That's the gun done, and I think I see how it works.",
            "Company, 3 km out, and not the friendly sort. We need a gun of our own.",
        ],
        arrives: [raider(RAIDER_SHIP, 3000, 660)],
        goal: () => true,
    },
    {
        name: "stripping_on",
        skips: (_, __, went) => went("outlasting_raider") || went("company"),
        says: [
            "That's the gun off, and I think I see how it works.",
            "Company, 3 km out, and not the friendly sort. Hold on here while I get the metal for a gun of our own.",
        ],
        asks: "Stay on the wreck until there is metal enough for a gun",
        job: true,
        arrives: [raider(RAIDER_SHIP, 3000, 660)],
        goal: hasGunMetal,
    },
    {
        name: "building_gun",
        skips: (_, __, went) => went("outlasting_raider"),
        says: ["We've metal enough. Design a hull gun on, please, and quickly."],
        asks: "Redesign your ship with a hull gun",
        job: true,
        goal: has("hullGun"),
    },
    {
        name: "fighting_back",
        skips: (_, __, went) => went("outlasting_raider"),
        says: [
            "It's loaded. Right-click the raider, or press Attack and click it.",
            "I'll patch us up as we go. If we need something different, redesign us and I'll build it, shooting or not.",
        ],
        asks: "Attack the raider",
        shows: hostile,
        goal: beaten,
    },
    {
        name: "winning",
        skips: (_, __, went) => went("outlasting_raider"),
        says: ["We won! I didn't expect that. I didn't say so at the time."],
        goal: () => true,
    },
    {
        name: "building_big_gun",
        skips: isUnarmed,
        says: [
            "Two more coming. One's armoured all over, and our gun won't get through that.",
            "Design a second, bigger one on the other side.",
        ],
        asks: "Redesign your ship with a second hull gun, bigger than the first",
        job: true,
        arrives: LAST_RAIDERS,
        goal: has("hullGun", 2),
    },
    {
        name: "mending",
        skips: isUnarmed,
        says: ["Good. Let me patch us up while they're on their way."],
        asks: "Wait while the companion mends your ship",
        goal: (player, seen) => whole(player) || closest(player, seen) < 1200,
    },
    { name: "more_raiders", skips: isUnarmed, says: ["Here they come."], asks: "Beat both raiders", shows: hostile, goal: beaten },
    {
        name: "beating_both",
        skips: isUnarmed,
        says: [
            "We've knocked them both out. Looks like we might be okay after all.",
            "It would probably be a good idea to scavenge the wrecks for some extra metal.",
        ],
        goal: () => true,
    },
    {
        name: "scavenging",
        was: "gunship",
        says: [
            "Hold on. There's something coming that isn't here yet. The sensors are quite sure about both halves of that.",
            "It's an FTL probe! They're older than anyone. They jump from place to place, and take along whatever is round them when they go.",
            "It lands in the middle of that white ring, and there'll be nothing left of anything already in there. Keep us out until it's down.",
        ],
        begins: callProbe,
        hints: [
            {
                after: 0,
                when: (player, { probe }) => probe?.coming === true && probe.seconds < 25 && !isOutside(player, probe),
                says: "We're too close to that ring. Get us out of there!",
            },
            {
                after: 0,
                when: (player, { probe }) => probe?.coming === true && !isApproaching(player) && isStraying(player, probe),
                says: "We're getting a long way from that ring, and I'd like to be able to get back. Leave the scrap, and press Approach probe.",
            },
        ],
        asks: "Scavenge what you can, and keep out of the white ring until the FTL probe arrives",
        // Once the flash has faded, as what is said next holds the battle still.
        goal: (_, { probe, jump }) => probe?.coming === false && jump !== null && jump.age > FLASH_FADES,
    },
    {
        // Too strong to fight, and too slow to get there before the probe goes.
        name: "leaving",
        says: [
            "It's down! And that's a gunship, over there, with friends. We can't beat that.",
            "So let's not be here. The ring has a new countdown: when it runs out the probe goes, and so does everything inside.",
            "All of us inside, please. It cuts through whatever is across the edge. Press Approach probe, or right-click it.",
        ],
        asks: "Be inside the white ring when the FTL probe leaves",
        arrives: [...[-120, 120, 200].map((y) => raider(RAIDER_SHIP, 4940, y)), raider(SLOW_GUNSHIP, 8000, 0)],
        hints: [
            {
                after: 0,
                when: (player, { probe }) =>
                    probe?.coming === false && probe.seconds < 45 && !isApproaching(player) && !isInside(player, probe),
                says: "We're not all inside yet, and it won't wait. Approach probe, down at the bottom!",
            },
        ],
        goal: (_, { probe, jump }) => probe === null && jump !== null && jump.age > FLASH_FADES,
    },
    {
        name: "left_behind",
        skips: (_, seen) => !isLeftBehind(seen),
        says: [
            "It's gone. We missed it, and now we're stuck here.",
            "And that gunship's still after us. We can run, but we'll run out of fuel first, so we'll need to fight it eventually. I'll keep you working as long as I can, but it's looking pretty hopeless.",
        ],
        asks: "Survive as long as you can",
        shows: hostile,
        goal: beaten,
    },
    {
        // Another probe, as the one that went was the way on.
        name: "gunship_beaten",
        skips: (_, seen) => !isLeftBehind(seen),
        says: [
            "We beat it! We actually won! Maybe you really are meant to be a powerful warship.",
            "Looks like there's another probe arriving soon, so we won't be stuck here forever.",
        ],
        begins: callProbe,
        // However many go without them, there is always another.
        keeps: (player, seen) => (isLeftBehind(seen) && seen.jump!.age > FLASH_FADES ? callProbe(player, seen) : []),
        remarks: (_, { probe }, spent) =>
            probe?.coming === true && spent > PROBE_STOP.comesIn + PROBE_STOP.stays && probe.seconds > PROBE_STOP.comesIn - 20
                ? "That one's gone without us too. There's another ring, though. They must run to a timetable."
                : undefined,
        remarksAgain: true,
        // Worded afresh, as nothing is said twice.
        hints: [
            {
                after: 0,
                when: (player, { probe }) => probe?.coming === true && probe.seconds < 25 && !isOutside(player, probe),
                says: "We're too close to this ring as well. Out, quickly!",
            },
            {
                after: 0,
                when: (player, { probe }) => probe?.coming === true && !isApproaching(player) && isStraying(player, probe),
                says: "We're drifting too far from this ring. Press Approach probe, or we'll miss this one too.",
            },
            {
                after: 0,
                when: (player, { probe }) =>
                    probe?.coming === false && probe.seconds < 45 && !isApproaching(player) && !isInside(player, probe),
                says: "Not again! Press Approach probe, and let's be inside this time.",
            },
        ],
        asks: "Keep out of the white ring until the FTL probe arrives, then be inside it when it leaves",
        goal: (_, { jump }) => jump !== null && jump.along && jump.age > FLASH_FADES,
    },
    {
        name: "stowaways",
        shows: hostile,
        remarks: (_, seen) =>
            raiders(seen).length > 0 ? "We've brought company, and there's nowhere for either of us to go. Finish it off!" : undefined,
        goal: beaten,
    },
    {
        name: "bubble",
        says: [
            "We're through. No gunship. No anything, in fact.",
            "This is the probe's bubble. It's all the space there is until it gets where it's going, so keep off the edge.",
            "Nobody can get at us in here. You, me, and most of a ship. That's more than we woke up with.",
        ],
        // Not at once, or the scene would be over before the battle could be held for the words.
        goal: (_, __, spent) => spent >= 2,
    },
];

/** A player who reads on past whatever waits for it. */
export const READS_ON: Script = Object.fromEntries(
    PROLOGUE_STEPS.filter(({ goal }) => goal === "readOn").map(({ name }) => [name, () => [{ kind: "readOn" }]]),
);

/** What the scripted player does. */
const PLAYTHROUGH: Script = {
    ...READS_ON,
    first_move: () => [tell({ kind: "waypoint", target: CLAW_DERELICT })],
    redesigning: () => [build(REDESIGN)],
    closing_in: () => [tell({ kind: "waypoint", target: CLAW_DERELICT })],
    taking_claw: () => [tell({ kind: "waypoint", target: CLAW_DERELICT })],
    fitting_claw: () => [build(CLAWED)],
    grabbing_wreck: () => [tell({ kind: "scavenge", target: GUN_DERELICT })],
    outlasting_raider: (_, seen) => raiders(seen).map((ship) => tell({ kind: "flee", target: ship.ship! })),
    still_unarmed: (_, seen) =>
        raiders(seen)
            .slice(0, 1)
            .map((ship) => tell({ kind: "flee", target: ship.ship! })),
    taking_wrecks_gun: (_, seen) => withGuns(seen).map((ship) => tell({ kind: "scavenge", target: ship })),
    taking_raiders_gun: (_, seen) => withGuns(seen).map((ship) => tell({ kind: "scavenge", target: ship })),
    learning_raiders_gun: () => [build(ARMED)],
    building_gun: () => [{ kind: "stop", ships: [PLAYER] }, build(ARMED)],
    fighting_back: fight,
    building_big_gun: () => [build(TWO_GUNS)],
    more_raiders: fight,
    scavenging: (player, seen) => {
        const wreck = easiestWreck(player, seen);
        const wait = { kind: "approachProbe", target: NO_TARGET } as const;
        if (wreck === undefined) return [tell(wait)];
        return [tell({ kind: "scavenge", target: wreck.ship! }), { kind: "order", ships: [PLAYER], order: wait, append: true }];
    },
    leaving: () => [tell({ kind: "approachProbe", target: NO_TARGET })],
    stowaways: fight,
};

function start(seed: number): Battle {
    return makeBattle({ seed, projectiles: 64, beams: 16, ridesProbe: PLAYER }, (ships, world) => {
        ships.spawn(world, { design: compileBlueprint(BARE), x: 0, y: 0, angle: 0, team: 0 });
        for (const [x, y, wreck] of [
            [300, 80, CLAW_WRECK],
            [450, -60, GUN_WRECK],
        ] as const) {
            const design = compileBlueprint(wreck);
            const derelict = ships.spawn(world, { design, x, y, angle: 2, team: RAIDERS });
            const body = world.bodies.indexOf(ships.body(derelict));
            design.modules.forEach(({ spec, stats }, m) => {
                const wear = WEAR[spec.kind as ShipModuleKind] ?? 0;
                if (wear > 0) ships.damage.absorb(body, m, wear * stats.hitPoints * DAMAGE_ENERGY_PER_KG);
            });
        }
    });
}

/** Whether the player's ship is after a wreck spinning faster than it can well keep up with, and has not caught it. */
const chasesSpinning = (player: ShipView, seen: Snapshot): boolean => {
    const order = player.orders?.[0];
    if (order?.kind !== "scavenge" || order.target === player.body) return false;
    return seen.ships.slice(0, seen.shipCount).some((ship) => ship.body === order.target && spin(ship) > SPINNING);
};

/** Whichever wreck it is: most are ships the player has just beaten, which spin the worst. */
const HINTS: readonly Hint[] = [
    { after: 0, when: chasesSpinning, says: "That one's spinning fast. You can try to grab it, but it might give us quite a bump." },
];

/** What it is called in a save: never renamed. */
export const PROLOGUE_NAME = "prologue";

/** What the companion calls out for whenever it happens. */
const CALLS: readonly Call[] = [
    {
        when: ({ refitting, blueprint, currentStructure }) =>
            refitting === true && blueprint !== undefined && blueprint.engines.length === 0 && currentStructure.engines.length > 0,
        says: ["We're definitely going to need some engines. Are you sure you want me to remove them all?"],
    },
    {
        when: ({ leap }) => leap?.at === "stranded",
        says: [
            "Um. This bit has come off, and I'm on it.",
            "Right-click me to come close and hold still, and I'll jump back. Or grab the whole thing with the claw. Don't leave me here!",
        ],
    },
    {
        when: ({ leap }) => leap?.at === "adrift" && leap.thrown === true,
        says: [
            "There's nothing under me any more!",
            "I'm all right, but I'm floating off. Come and get me: right-click me, and be quick about it.",
        ],
    },
    {
        when: ({ leap }) => leap?.at === "adrift",
        says: ["I missed. I missed!", "I've nothing to push against out here. Come and get me: right-click me, and be quick about it."],
    },
];

export const PROLOGUE: Scene = {
    player: PLAYER,
    start,
    steps: PROLOGUE_STEPS,
    calls: CALLS,
    hints: HINTS,
    circling: {
        says: [
            "Looks like we're spinning again. Try a different arrangement of engines to help us settle.",
            "We need engines that can turn us either way. Press Redesign again and try something different.",
        ],
        from: "own_design",
        until: "stripping_on",
    },
    crash: {
        says: "Oops, we hit the wreck! I'll fix the damage, but you really need to work on getting full control with your engines.",
        until: "stripping_on",
    },
    mishaps: [
        { name: "claw", when: (player, seen) => clawGone(player, seen) && experienceOf(player, "claw") < 1 },
        { name: "guns", when: (player, seen) => !gunLearnt(player) && withGuns(seen).every((ship) => shipIn(seen, ship)!.hasControl) },
        { name: "companion", when: ({ leap }) => leap?.at === "adrift" || leap?.at === "stranded" },
        { name: "probe", when: (_, seen) => isLeftBehind(seen) && seen.jump!.age > FLASH_FADES },
    ],
    introducedBy: "first_move",
    redesignsFrom: "first_move",
    tellsOf: ["engine", "claw", "hullGun"],
};

const SEED = 20261223;

/** For a person to play. */
export const startPrologue = (seed = SEED): ScenePlay => playScene(PROLOGUE, seed);

/** Playing itself. */
export const prologue = (seed = SEED): ScenePlay => playScene(PROLOGUE, seed, PLAYTHROUGH);
