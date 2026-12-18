import {
    degreesToRadians,
    hasAsteroids,
    mapProblem,
    math,
    NEUTRAL_TEAM,
    parseFleet,
    radiansToDegrees,
    Rng,
    serialiseFleet,
    writeMap,
    type Fleet,
    type MapSettings,
    type Yard,
} from "../sim/index.js";
import { fleetBattle } from "./fleetBattle.js";
import type { Battle } from "./types.js";

/**
 * A battle somebody sets up rather than one written as code: fleets, how far
 * apart they start, how fast they arrive, and a seed. The setup is a file, so
 * a battle can be sent to someone and fought again exactly.
 */

export const BATTLE_FORMAT_VERSION = 1;

export interface BattleSetup {
    /** Each its own side. One alone is a battle with nobody to fight, which is how an escort is watched. */
    fleets: Fleet[];
    /** Across the ring the fleets start on, metres. */
    range: number;
    /** Each fleet's own speed towards the centre, m/s. */
    closingSpeed: number;
    /** Each fleet's own speed to its left, m/s. */
    crossingSpeed: number;
    /** How far each fleet is turned from facing the centre, radians anticlockwise. Degrees in the file. */
    rotation: number;
    seed: number;
    /**
     * How far either side of `range`, the speeds and `rotation` the battle may
     * be drawn, evenly, from its seed; absent or zero holds them. Rotation's in
     * radians, degrees in the file. So a battle file can stand for a family of
     * battles, and the seed picks one.
     */
    spread?: BattleSpread;
    /** Asteroids to fight among, drawn once the fleets are placed; none if left out. */
    map?: MapSettings;
    /** The seed the map is drawn from, where it is not `seed`: a skirmish's search shares its round's. */
    mapSeed?: number;
    /** What builds each fleet before the battle, by fleet; ready for anything where not given. Not kept in a file. */
    yards?: readonly Yard[];
}

export interface BattleSpread {
    range?: number;
    closingSpeed?: number;
    crossingSpeed?: number;
    rotation?: number;
}

const SPREAD_KEYS: readonly (keyof BattleSpread)[] = ["range", "closingSpeed", "crossingSpeed", "rotation"];

export const DEFAULT_SETUP: Omit<BattleSetup, "fleets"> = {
    range: 2000,
    closingSpeed: 0,
    crossingSpeed: 0,
    rotation: 0,
    seed: 1,
};

const FILE_KEYS: readonly string[] = [
    "formatVersion",
    "fleets",
    "range",
    "closingSpeed",
    "crossingSpeed",
    "rotation",
    "seed",
    "spread",
    "map",
    "mapSeed",
];

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown, what: string): string | null {
    return typeof value === "number" && Number.isFinite(value) ? null : `${what} must be a finite number, got ${JSON.stringify(value)}`;
}

/** What makes a battle file unreadable, or null. Fleets are checked as fleet files. */
export function battleSetupProblem(value: unknown): string | null {
    if (!isObject(value)) return `a battle file must be an object, got ${JSON.stringify(value)}`;
    const extra = Object.keys(value).filter((key) => !FILE_KEYS.includes(key));
    if (extra.length > 0) return `unknown ${extra.length > 1 ? "keys" : "key"} ${extra.join(", ")}`;
    if (value["formatVersion"] !== BATTLE_FORMAT_VERSION) {
        return `formatVersion must be ${BATTLE_FORMAT_VERSION}, got ${JSON.stringify(value["formatVersion"])}`;
    }
    const fleets = value["fleets"];
    if (!Array.isArray(fleets) || fleets.length < 1) return "fleets must be a list of at least one fleet";
    for (let i = 0; i < fleets.length; i++) {
        try {
            parseFleet(fleets[i]);
        } catch (error) {
            return `fleets[${i}]: ${(error as Error).message}`;
        }
    }
    const problem =
        finite(value["range"], "range") ??
        finite(value["closingSpeed"], "closingSpeed") ??
        finite(value["crossingSpeed"], "crossingSpeed") ??
        (value["rotation"] === undefined ? null : finite(value["rotation"], "rotation")) ??
        finite(value["seed"], "seed");
    if (problem !== null) return problem;
    if (!((value["range"] as number) > 0)) return "range must be greater than zero";
    const spread = value["spread"];
    if (spread !== undefined) {
        if (!isObject(spread)) return "spread must be an object";
        const unknown = Object.keys(spread).filter((key) => !(SPREAD_KEYS as readonly string[]).includes(key));
        if (unknown.length > 0) return `spread: unknown ${unknown.length > 1 ? "keys" : "key"} ${unknown.join(", ")}`;
        for (const key of SPREAD_KEYS) {
            if (spread[key] === undefined) continue;
            const bad = finite(spread[key], `spread.${key}`);
            if (bad !== null) return bad;
            if ((spread[key] as number) < 0) return `spread.${key} must not be negative`;
        }
    }
    if (!Number.isInteger(value["seed"])) return "seed must be a whole number";
    if (value["map"] !== undefined) {
        const map = mapProblem(value["map"]);
        if (map !== null) return map;
    }
    if (value["mapSeed"] !== undefined && !Number.isInteger(value["mapSeed"])) return "mapSeed must be a whole number";
    return null;
}

export function parseBattleSetup(value: unknown): BattleSetup {
    const problem = battleSetupProblem(value);
    if (problem !== null) throw new Error(`Invalid battle file — ${problem}`);
    const file = value as Record<string, unknown>;
    return {
        fleets: (file["fleets"] as unknown[]).map((fleet) => parseFleet(fleet)),
        range: file["range"] as number,
        closingSpeed: file["closingSpeed"] as number,
        crossingSpeed: file["crossingSpeed"] as number,
        rotation: file["rotation"] === undefined ? 0 : degreesToRadians(file["rotation"] as number),
        seed: file["seed"] as number,
        ...(file["spread"] === undefined ? {} : { spread: readSpread(file["spread"] as Record<string, number>) }),
        ...(file["map"] === undefined ? {} : { map: { ...(file["map"] as MapSettings) } }),
        ...(file["mapSeed"] === undefined ? {} : { mapSeed: file["mapSeed"] as number }),
    };
}

function readSpread(raw: Record<string, number>): BattleSpread {
    const out: BattleSpread = {};
    for (const key of SPREAD_KEYS) {
        if (raw[key] !== undefined) out[key] = key === "rotation" ? degreesToRadians(raw[key]) : raw[key];
    }
    return out;
}

/** Whether a setup varies at all from one seed to the next. */
function spreads(spread: BattleSpread | undefined): spread is BattleSpread {
    return spread !== undefined && SPREAD_KEYS.some((key) => (spread[key] ?? 0) > 0);
}

/**
 * The battle a setup's seed picks out of its spread: each figure drawn evenly
 * within its spread either side, from a generator of its own so the battle's
 * other draws are the ones an unspread setup would make. Unchanged where
 * nothing spreads.
 */
export function drawnSetup(setup: BattleSetup): BattleSetup {
    if (!spreads(setup.spread)) return setup;
    const draw = new Rng(setup.seed ^ 0x5b4ead);
    // All four, always in this order, so one spread widening leaves the rest.
    const off = (key: keyof BattleSpread): number => (setup.spread![key] ?? 0) * draw.nextRange(-1, 1);
    const range = setup.range + off("range");
    const closingSpeed = setup.closingSpeed + off("closingSpeed");
    const crossingSpeed = setup.crossingSpeed + off("crossingSpeed");
    const rotation = setup.rotation + off("rotation");
    return { ...setup, range: math.max(1, range), closingSpeed, crossingSpeed, rotation };
}

/** Rotation is written only when there is one, so a file from before it existed reads back the same. */
export function serialiseBattleSetup(setup: BattleSetup): Record<string, unknown> {
    return {
        formatVersion: BATTLE_FORMAT_VERSION,
        seed: setup.seed,
        range: setup.range,
        closingSpeed: setup.closingSpeed,
        crossingSpeed: setup.crossingSpeed,
        ...(setup.rotation !== 0 ? { rotation: radiansToDegrees(setup.rotation) } : {}),
        ...(spreads(setup.spread) ? { spread: writeSpread(setup.spread) } : {}),
        ...(setup.map !== undefined && writeMap(setup.map) !== undefined ? { map: writeMap(setup.map) } : {}),
        ...(setup.mapSeed !== undefined && hasAsteroids(setup.map) ? { mapSeed: setup.mapSeed } : {}),
        fleets: setup.fleets.map(serialiseFleet),
    };
}

function writeSpread(spread: BattleSpread): Record<string, number> {
    const out: Record<string, number> = {};
    for (const key of SPREAD_KEYS) {
        const value = spread[key] ?? 0;
        if (value > 0) out[key] = key === "rotation" ? radiansToDegrees(value) : value;
    }
    return out;
}

/** How one side stands. */
export interface SideTally {
    team: number;
    /** Ships still under control: a core that works. Pieces that come off are not counted. */
    ships: number;
    /**
     * Every ship it has had: those still under control, those lost, and those
     * launched, built or added since, so never fewer than `ships`. A ship
     * still going up, or a piece come off one, is not one yet.
     */
    had: number;
    /** Their mass, kg: a hull several of them fly together counted once. */
    mass: number;
    /** Of those, the ones with a gun or a weapon engine still working. */
    armed: number;
    /** And the ones with an engine still working. */
    mobile: number;
}

export interface CustomBattle extends Battle {
    readonly setup: BattleSetup;
    /** Each side as it started. */
    readonly start: readonly SideTally[];
}

export function customBattle(setup: BattleSetup): CustomBattle {
    const drawn = drawnSetup(setup);
    const battle = fleetBattle(setup.fleets, {
        seed: drawn.seed,
        range: drawn.range,
        closingSpeed: drawn.closingSpeed,
        crossingSpeed: drawn.crossingSpeed,
        rotation: drawn.rotation,
        ...(hasAsteroids(setup.map) ? { map: setup.map!, ...(setup.mapSeed === undefined ? {} : { mapSeed: setup.mapSeed }) } : {}),
        ...(setup.yards === undefined ? {} : { yards: setup.yards }),
        projectiles: 1024,
        beams: 256,
    });
    return Object.assign(battle, { setup, start: tally(battle, setup.fleets.length) });
}

/**
 * Each side as it stands now: the ships still under command and their mass,
 * counted with full tanks, and every ship it has had.
 * A hulk is a hull with its cores out, as doctrine has it, so a ship that has
 * lost only its guns still counts.
 */
export function tally(battle: Battle, sides: number): SideTally[] {
    const out: SideTally[] = [];
    for (let team = 0; team < sides; team++) out.push({ team, ships: 0, had: 0, mass: 0, armed: 0, mobile: 0 });
    const { ships, world } = battle;
    // Ships welded together fly one body; each would otherwise count all of it.
    const counted = out.map(() => new Set<number>());
    for (let i = 0; i < ships.highWater; i++) {
        const team = ships.teamOf(i);
        if (team === NEUTRAL_TEAM || out[team] === undefined) continue;
        // A ship's slot is never reused, so one lost is still here to be counted.
        const controlled = ships.hasControl(i);
        if (controlled || !(ships.isDerelict(i) || ships.isUnfinished(i) || ships.isPrinting(i))) out[team]!.had++;
        if (!controlled) continue;
        const body = world.bodies.indexOf(ships.body(i));
        out[team]!.ships++;
        if (ships.canShoot(i)) out[team]!.armed++;
        if (!ships.hasNoEngines(i)) out[team]!.mobile++;
        if (body < 0 || counted[team]!.has(body)) continue;
        counted[team]!.add(body);
        // Fuel burnt and rounds fired are not mass lost to the enemy.
        out[team]!.mass += world.bodies.mass[body]! + ships.fuel.spentMass(body) + ships.metal.spentMass(body);
    }
    return out;
}
