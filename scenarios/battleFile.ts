import { AttackArcs, AttackRegion } from "../sim/attack.js";
import { Beams, BeamHits } from "../sim/beams.js";
import { blueprintOf, blueprintProblem, compileBlueprint, compiledFrom, type Blueprint, type ShipDesign } from "../sim/blueprint.js";
import { BLUEPRINT_FORMAT_VERSION } from "../sim/blueprintFile.js";
import { Bodies } from "../sim/bodies.js";
import { Charge } from "../sim/charge.js";
import { Collisions, Contacts } from "../sim/collision.js";
import { newBody } from "../sim/companionBody.js";
import { ContactGrades } from "../sim/contactGrades.js";
import { Credit, Damage, ImpactLog, Impacts } from "../sim/damage.js";
import { Debris } from "../sim/debris.js";
import { Allocation, EngineLayout } from "../sim/engines.js";
import { Plumes } from "../sim/exhaust.js";
import { fixed, isFixed } from "../sim/fixed.js";
import { Fuel } from "../sim/fuel.js";
import { GravityWell } from "../sim/gravity.js";
import { HullPath, Hulls } from "../sim/hull.js";
import { Metal } from "../sim/metal.js";
import { FtlProbe } from "../sim/probe.js";
import { ProjectileHits, Projectiles } from "../sim/projectiles.js";
import { Railway } from "../sim/rails.js";
import { Rng } from "../sim/rng.js";
import { Robots, type Robot } from "../sim/robots.js";
import { Scars } from "../sim/scars.js";
import { ClawTubes } from "../sim/clawTubes.js";
import { Ships } from "../sim/ships.js";
import { RayHit, SpatialGrid } from "../sim/spatialGrid.js";
import { Supply } from "../sim/supply.js";
import { Choice } from "../sim/targeting.js";
import { FiringSolution, Turrets } from "../sim/turrets.js";
import { World } from "../sim/world.js";
import { Later } from "./battle.js";
import { cloneBattle, isDesign } from "./clone.js";
import { pipe } from "./pipe.js";
import type { Battle } from "./types.js";

/**
 * A battle written out whole, and read back to step on exactly as it would
 * have: what a campaign's saves are made of.
 *
 * Everything reachable is written, keeping which objects are the same object,
 * as `clone.ts` copies it. What cannot be written is found again in a
 * `BattleForm`, taken from a new battle of the same scene: its functions, and
 * what each kind of object holds. The form written beside a battle is what
 * tells a field added since, which is filled in, from one never there.
 *
 * Only what the form has can be filled in. A field added to something a new
 * battle has none of, such as an order or a leak, comes back undefined, and
 * something new that has to be wired up, such as a force provider, is missing.
 * Either needs reading older battles its own way here.
 */

/** Raised for a file that is not a battle this version of the game can read. */
export class BattleFileError extends Error {}

/** Raise it when a battle is written in a way older code could not read, or older files can no longer be. */
const FORMAT_VERSION = 2;

/** Every class a battle is made of, by the name it is written under: never rename one, as saves hold it. */
const CLASSES: Readonly<Record<string, { readonly prototype: object }>> = {
    Allocation,
    AttackArcs,
    AttackRegion,
    BeamHits,
    Beams,
    Bodies,
    Charge,
    Choice,
    ClawTubes,
    Collisions,
    ContactGrades,
    Contacts,
    Credit,
    Damage,
    Debris,
    EngineLayout,
    FiringSolution,
    FtlProbe,
    Fuel,
    GravityWell,
    HullPath,
    Hulls,
    ImpactLog,
    Impacts,
    Later,
    Metal,
    Plumes,
    ProjectileHits,
    Projectiles,
    Railway,
    RayHit,
    Rng,
    Robots,
    Scars,
    Ships,
    SpatialGrid,
    Supply,
    Turrets,
    World,
};
const NAMES = new Map(Object.entries(CLASSES).map(([name, { prototype }]) => [prototype, name]));

/** By the number each is written as: only ever add to the end. */
const VIEWS = [
    Float64Array,
    Float32Array,
    Int32Array,
    Uint32Array,
    Int16Array,
    Uint16Array,
    Int8Array,
    Uint8Array,
    Uint8ClampedArray,
] as const;
type View = InstanceType<(typeof VIEWS)[number]>;

/** The type of the battle itself, which is a plain object. */
const BATTLE = "Battle";
const DESIGN = "Design";

type Fields = Record<string, unknown>;

/** What a kind of object holds: `every` the fields all those met had, and `all` of them. */
interface Kind {
    readonly every: Set<string>;
    readonly all: Fields[];
}

export interface BattleForm {
    readonly kinds: ReadonlyMap<string, Kind>;
}

/** The form of battles like `battle`, a new one not yet stepped. */
export function formOf(battle: Battle): BattleForm {
    const kinds = new Map<string, Kind>();
    walk(battle, (type, value) => {
        const keys = Object.keys(value);
        const known = kinds.get(type);
        if (known === undefined) kinds.set(type, { every: new Set(keys), all: [value] });
        else {
            for (const key of known.every) if (!(key in value)) known.every.delete(key);
            known.all.push(value);
        }
    });
    return { kinds };
}

/**
 * What `value` is called: its class, or for a plain object where it was found,
 * such as `Design.modules[].stats`.
 */
function typeOf(value: object, path: string): string {
    if (isDesign(value)) return DESIGN;
    // What a probe carried off is a battle too.
    if (path === `${BATTLE}.carried`) return BATTLE;
    const prototype = Object.getPrototypeOf(value) as object | null;
    if (prototype === Object.prototype || prototype === null) return path;
    const name = NAMES.get(prototype);
    if (name === undefined) throw new Error(`battleFile: ${path} is of a class it does not know; add it to CLASSES`);
    return name;
}

/** Tell `visit` of every object with fields that `battle` reaches, once each, and what it is called. */
function walk(battle: Battle, visit: (type: string, value: Fields) => void): void {
    const seen = new Set<object>();
    const queue: [unknown, string][] = [[battle, BATTLE]];
    for (let i = 0; i < queue.length; i++) {
        const [value, path] = queue[i]!;
        if (typeof value !== "object" || value === null || seen.has(value)) continue;
        seen.add(value);
        if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || value instanceof WeakMap) continue;
        if (Array.isArray(value) || value instanceof Set) {
            for (const item of value) queue.push([item, path + "[]"]);
        } else if (value instanceof Map) {
            for (const [k, v] of value) queue.push([k, path + "{}"], [v, path + "[]"]);
        } else {
            const type = typeOf(value, path);
            visit(type, value as Fields);
            for (const [key, item] of Object.entries(value)) queue.push([item, `${type}.${key}`]);
        }
    }
}

/**
 * How a value is written: itself if JSON holds it exactly, else in an array, as
 * no array is ever written in place: `[id]` an object, `[]` undefined,
 * `["NaN"]` a number JSON has none for, and `[0, "Fuel.capacityOf"]` a function.
 */
type Written = number | string | boolean | null | readonly (number | string)[];

/** An object, by its place in the list. */
type Node =
    | readonly ["buffer", at: number, bytes: number]
    | readonly ["view", kind: number, buffer: Written, at: number, length: number, fixed: 0 | 1]
    | readonly ["array", length: number, items: readonly Written[], fixed: 0 | 1]
    /** One with holes, as an array indexed by body may have. */
    | readonly ["sparse", length: number, items: Readonly<Record<string, Written>>]
    | readonly ["map" | "weak", readonly (readonly [Written, Written])[]]
    | readonly ["set", readonly Written[]]
    | readonly ["object", type: string, fields: Readonly<Record<string, Written>>];

interface BattleFile {
    readonly formatVersion: number;
    /**
     * The blueprint format of the game that wrote it. A battle holds its designs as they were compiled, so one from
     * before what a module's figures mean was changed would load with parts of another size, and nothing to show it.
     */
    readonly blueprintFormat: number;
    /** The fields of each kind of object, as the game that wrote it had them. */
    readonly kinds: Readonly<Record<string, readonly string[]>>;
    readonly nodes: readonly Node[];
    /** What each design that was compiled was compiled from. */
    readonly sources: readonly (readonly [Written, Written])[];
}

/** `battle` written out and compressed. It is read before this returns, so may be stepped on at once. */
export async function writeBattle(battle: Battle, form: BattleForm): Promise<Uint8Array> {
    const ids = new Map<object, number>();
    const types = new Map<object, string>();
    const queue: object[] = [];
    const nodes: Node[] = [];
    const sources: [Written, Written][] = [];
    const weak: [WeakMap<object, unknown>, [Written, Written][], string][] = [];
    const buffers: Uint8Array[] = [];
    let at = 0;
    // By which they are, as a battle carried off steps by one of its own battle's others.
    const functions = new Map(
        Object.entries(battle).flatMap(([key, value]) => (typeof value === "function" ? [[value as unknown, `${BATTLE}.${key}`]] : [])),
    );

    const write = (value: unknown, path: string): Written => {
        if (typeof value === "number") {
            if (Object.is(value, -0)) return ["-0"];
            return Number.isFinite(value) ? value : [String(value)];
        }
        if (value === undefined) return [];
        if (typeof value === "string" || typeof value === "boolean" || value === null) return value;
        if (typeof value === "function") {
            const named = functions.get(value) ?? path;
            if (functionIn(form, named) === undefined) throw new Error(`battleFile: ${path} is a function a new battle has none of`);
            return [0, named];
        }
        if (typeof value !== "object") throw new Error(`battleFile: cannot write ${path}, a ${typeof value}`);
        let id = ids.get(value);
        if (id === undefined) {
            id = ids.size;
            ids.set(value, id);
            types.set(value, path);
            queue.push(value);
        }
        return [id];
    };

    const node = (value: object): Node => {
        const path = types.get(value)!;
        const mark = isFixed(value) ? 1 : 0;
        if (value instanceof ArrayBuffer) {
            const from = at;
            // Copied now, as compressing goes on after the battle has.
            buffers.push(new Uint8Array(value.slice(0)));
            at += value.byteLength;
            return ["buffer", from, value.byteLength];
        }
        if (ArrayBuffer.isView(value)) {
            const kind = VIEWS.findIndex((of) => value instanceof of);
            if (kind < 0) throw new Error(`battleFile: cannot write ${path}`);
            return ["view", kind, write(value.buffer, path), value.byteOffset, (value as View).length, mark];
        }
        if (Array.isArray(value)) {
            const keys = Object.keys(value);
            if (keys.length === value.length) {
                return ["array", value.length, value.map((item) => write(item, path + "[]")), mark];
            }
            return ["sparse", value.length, Object.fromEntries(keys.map((key) => [key, write(value[Number(key)], path + "[]")]))];
        }
        if (value instanceof Set) return ["set", [...value].map((item) => write(item, path + "[]"))];
        if (value instanceof Map) return ["map", [...value].map(([k, v]) => [write(k, path + "{}"), write(v, path + "[]")])];
        if (value instanceof WeakMap) {
            const entries: [Written, Written][] = [];
            weak.push([value, entries, path]);
            return ["weak", entries];
        }
        const type = typeOf(value, path);
        if (type === DESIGN) {
            const source = blueprintOf(value as ShipDesign);
            if (source !== undefined) sources.push([write(value, path), write(source, "Blueprint")]);
        }
        return ["object", type, Object.fromEntries(Object.entries(value).map(([key, item]) => [key, write(item, `${type}.${key}`)]))];
    };
    const drain = (): void => {
        while (nodes.length < queue.length) nodes.push(node(queue[nodes.length]!));
    };

    write(battle, BATTLE);
    drain();
    // A WeakMap cannot be walked, but only what is reached some other way can ever be looked up in it.
    for (let i = 0; i < weak.length; i++) {
        const [map, entries, path] = weak[i]!;
        for (const key of [...queue]) {
            if (map.has(key)) entries.push([write(key, path + "{}"), write(map.get(key), path + "[]")]);
        }
        drain();
    }

    const kinds = Object.fromEntries([...form.kinds].map(([type, { every }]) => [type, [...every]]));
    const file: BattleFile = { formatVersion: FORMAT_VERSION, blueprintFormat: BLUEPRINT_FORMAT_VERSION, kinds, nodes, sources };
    const text = new TextEncoder().encode(JSON.stringify(file));
    // How long the text is, the text, then every buffer.
    const whole = new Uint8Array(4 + text.length + at);
    new DataView(whole.buffer).setUint32(0, text.length, true);
    whole.set(text, 4);
    let to = 4 + text.length;
    for (const buffer of buffers) {
        whole.set(buffer, to);
        to += buffer.length;
    }
    return pipe(whole, new CompressionStream("gzip"));
}

/**
 * The battle `bytes` holds, to step on. `form` is of a new battle of the same
 * scene. Throws a `BattleFileError` for one it cannot read.
 */
export async function readBattle(bytes: Uint8Array, form: BattleForm): Promise<Battle> {
    try {
        const whole = await pipe(bytes, new DecompressionStream("gzip"));
        const length = new DataView(whole.buffer).getUint32(0, true);
        const file = JSON.parse(new TextDecoder().decode(whole.subarray(4, 4 + length))) as BattleFile;
        if (file.formatVersion !== FORMAT_VERSION) {
            throw new BattleFileError(`the battle is in format ${file.formatVersion}, and this game reads ${FORMAT_VERSION}`);
        }
        if (file.blueprintFormat !== BLUEPRINT_FORMAT_VERSION) {
            throw new BattleFileError(
                `the battle's ships are in format ${file.blueprintFormat}, and this game's in ${BLUEPRINT_FORMAT_VERSION}`,
            );
        }
        return rebuilt(file, whole.subarray(4 + length), form);
    } catch (error) {
        if (error instanceof BattleFileError) throw error;
        throw new BattleFileError(`the battle could not be read: ${String(error)}`, { cause: error });
    }
}

function rebuilt({ kinds, nodes, sources }: BattleFile, buffers: Uint8Array, form: BattleForm): Battle {
    // Made empty first, so that what refers to each other can.
    const made: object[] = [];
    const read = (value: Written): unknown => {
        if (!Array.isArray(value)) return value;
        const [first, name] = value as readonly (number | string)[];
        if (first === undefined) return undefined;
        if (typeof first === "string") return Number(first);
        if (name === undefined) return made[first];
        const found = functionIn(form, String(name));
        if (found === undefined) throw new BattleFileError(`nothing does what ${name} did`);
        return found;
    };
    for (const [id, node] of nodes.entries()) {
        if (node[0] === "buffer") made[id] = buffers.slice(node[1], node[1] + node[2]).buffer;
    }
    for (const [id, node] of nodes.entries()) {
        switch (node[0]) {
            case "buffer":
                break;
            case "view": {
                const view = new VIEWS[node[1]]!(read(node[2]) as ArrayBuffer, node[3], node[4]);
                made[id] = node[5] === 1 ? fixed(view) : view;
                break;
            }
            case "array": {
                const array = new Array<unknown>(node[1]);
                made[id] = node[3] === 1 ? fixed(array) : array;
                break;
            }
            case "sparse":
                made[id] = new Array<unknown>(node[1]);
                break;
            case "map":
                made[id] = new Map();
                break;
            case "weak":
                made[id] = new WeakMap();
                break;
            case "set":
                made[id] = new Set();
                break;
            case "object":
                made[id] = Object.create(prototypeOf(node[1])) as object;
        }
    }
    for (const [id, node] of nodes.entries()) {
        const value = made[id]!;
        if (node[0] === "array") for (const [i, item] of node[2].entries()) (value as unknown[])[i] = read(item);
        else if (node[0] === "sparse") for (const key in node[2]) (value as unknown[])[Number(key)] = read(node[2][key]!);
        else if (node[0] === "map") for (const [k, v] of node[1]) (value as Map<unknown, unknown>).set(read(k), read(v));
        else if (node[0] === "weak") for (const [k, v] of node[1]) (value as WeakMap<object, unknown>).set(read(k) as object, read(v));
        else if (node[0] === "set") for (const item of node[1]) (value as Set<unknown>).add(read(item));
        else if (node[0] === "object") for (const key in node[2]) (value as Fields)[key] = read(node[2][key]!);
    }
    const gained = gainedSince(kinds, form);
    for (const [design, blueprint] of sources) {
        const compiled = read(design) as ShipDesign;
        const source = read(blueprint) as Blueprint;
        compiledFrom(compiled, source);
        // What a design has gained follows from its blueprint, unless this game can no longer build it.
        if (gained.size > 0 && blueprintProblem(source) === null) graft(compiled, compileBlueprint(source));
    }
    for (const [id, node] of nodes.entries()) {
        if (node[0] !== "object") continue;
        const value = made[id] as Fields;
        for (const key of gained.get(node[1]) ?? []) if (!(key in value)) value[key] = filled(value, node[1], key, form);
    }
    for (const value of made) {
        if (isRobot(value)) embody(value);
        // A new battle has nothing in flight to fill these in from.
        if (value instanceof Ships) for (const leaper of value.leapers) Object.assign(leaper, { ...LEAPER_SINCE, ...leaper });
    }
    const battle = made[0] as Battle;
    // From before ships knew of their battle's probe, they were given a new one of their own.
    for (const each of [battle, battle.carried]) if (each) each.ships.probe = each.probe;
    return battle;
}

/** What a leaper has gained since battles were first saved, as it is when it leaps. */
const LEAPER_SINCE = { spin: 0, aloft: 0, lost: 0, over: -1, skidded: 0 };

const isRobot = (value: object): value is Robot => "companion" in value && "bay" in value && "mode" in value;

/** Give a companion whatever its body has gained since, wherever it is, and no other robot one: a new battle has only a companion's, and only aboard, to fill it in from. */
function embody(robot: Robot): void {
    const body = robot.companion ? Object.assign(newBody(), robot.body) : null;
    Object.assign(robot, { body });
}

/** The prototype of what is called `type`: a class's, or a plain object's for one called by where it was found. */
function prototypeOf(type: string): object {
    if (type in CLASSES) return CLASSES[type]!.prototype;
    if (type !== BATTLE && type !== DESIGN && !/[.[{]/.test(type) && type !== "Blueprint") {
        throw new BattleFileError(`there is no ${type} any more`);
    }
    return Object.prototype;
}

/** The function a new battle has at `path`, such as `Fuel.capacityOf`. */
function functionIn(form: BattleForm, path: string): unknown {
    const dot = path.lastIndexOf(".");
    const found = form.kinds.get(path.slice(0, dot))?.all[0]![path.slice(dot + 1)];
    return typeof found === "function" ? found : undefined;
}

/** The fields each kind has gained since the game that wrote a battle, whose fields were `had`. */
function gainedSince(had: BattleFile["kinds"], form: BattleForm): ReadonlyMap<string, readonly string[]> {
    const gained = new Map<string, readonly string[]>();
    for (const [type, { every }] of form.kinds) {
        const before = had[type];
        const keys = before === undefined ? [] : [...every].filter((key) => !before.includes(key));
        if (keys.length > 0) gained.set(type, keys);
    }
    return gained;
}

/** Give `value` what `like`, the same design compiled by this game, has that it has not, and so on for all it holds. */
function graft(value: object, like: object, seen = new Set<object>()): void {
    if (seen.has(value) || ArrayBuffer.isView(value)) return;
    seen.add(value);
    for (const [key, theirs] of Object.entries(like)) {
        const ours = (value as Fields)[key];
        if (!(key in value)) (value as Fields)[key] = theirs;
        else if (typeof ours === "object" && ours !== null && typeof theirs === "object" && theirs !== null) graft(ours, theirs, seen);
    }
}

/**
 * Fill in a field `value` has not, its kind having gained it since: with what
 * a new battle has, sized to what `value` holds. Throws a `BattleFileError`
 * where that cannot be told, as a battle that loads wrong breaks as it plays.
 */
function filled(value: Fields, type: string, key: string, { kinds }: BattleForm): unknown {
    const { all } = kinds.get(type)!;
    const fresh = all[0]![key];
    if (typeof fresh === "function") return fresh;
    // Worked out from a design's own modules, as a gun's rate of fire or which way an engine pushes is: no other's will do.
    if (type === DESIGN || type.startsWith(`${DESIGN}.`) || type === "EngineLayout") {
        throw new BattleFileError(`there is no blueprint to work out ${type}.${key} from`);
    }
    const lists = all.map((each) => listOf(each[key]));
    if (lists.every((list) => list !== null)) {
        // A list of what is yet to happen, as anything with an entry for each ship or body has some.
        if (lists.every((list) => list.length === 0)) return copyOf(fresh);
        const beside = Object.keys(all[0]!).filter((other) => other in value && all.every((each) => listOf(each[other]) !== null));
        const length = lengthOf(
            `${type}.${key}`,
            lists.map((list) => list.length),
            beside.map((other) => ({ fresh: all.map((each) => listOf(each[other])!.length), saved: listOf(value[other])?.length ?? 0 })),
        );
        const items = lists.flatMap((list) => (Array.isArray(list) ? (list as unknown[]) : []));
        // An entry for each ship or body, itself a list, as of its modules or engines, or null for one that has none.
        if (items.some((item) => listOf(item) !== null) && items.every(isListOrNull)) {
            const alike = beside.filter((other) =>
                all.every((each, n) => {
                    const theirs = listOf(each[other])!;
                    return theirs.length === lists[n]!.length && Array.from(theirs).every(isListOrNull);
                }),
            );
            const sizes = items.map(sizeOf);
            // One ship's alone, of a module, a bay or whatever else it has one of, does not say which it goes by.
            if (sizes.includes(NONE) && new Set(sizes).size < 3) {
                throw new BattleFileError(`there is nothing to say how long ${type}.${key}[] is to be`);
            }
            const inner = items.map(listOf);
            return Array.from({ length }, (_, i) => {
                const size = lengthOf(
                    `${type}.${key}[]`,
                    sizes,
                    alike.map((other) => ({
                        fresh: all.flatMap((each) => Array.from(listOf(each[other])!, sizeOf)),
                        saved: sizeOf(listOf(value[other])?.[i]),
                    })),
                );
                return size === NONE ? null : listLike(inner, size);
            });
        }
        return listLike(lists, length);
    }
    if (type in CLASSES || type === BATTLE) return copyOf(fresh);
    // Whatever all of them have, as a doctrine's new number at its default is.
    if (all.every((each) => isSame(each[key], fresh))) return copyOf(fresh);
    throw new BattleFileError(`there is nothing to fill in ${type}.${key} with`);
}

/** How long a list is, or `NONE` for null in place of one. */
const NONE = -1;
const sizeOf = (item: unknown): number => (item === null ? NONE : (listOf(item)?.length ?? 0));
const isListOrNull = (item: unknown): boolean => item === null || listOf(item) !== null;

/** Whether two values hold the same all through. */
function isSame(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true;
    if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => key in b && isSame((a as Fields)[key], (b as Fields)[key]));
}

/**
 * How long a list is to be, those a new battle has being as long as `fresh`:
 * as long as the lists beside it that are always as long as it there. The
 * longest of those, as one too long is only not read to its end.
 */
function lengthOf(what: string, fresh: readonly number[], beside: readonly { fresh: readonly number[]; saved: number }[]): number {
    const alike = beside.filter((other) => other.fresh.length === fresh.length && other.fresh.every((length, i) => length === fresh[i]));
    if (alike.length > 0) return alike.reduce((most, { saved }) => (saved > most ? saved : most), NONE);
    if (fresh.every((length) => length === fresh[0])) return fresh[0] ?? 0;
    throw new BattleFileError(`there is nothing to say how long ${what} is to be`);
}

/** A list like those in `lists`, `length` long, each entry as the first of any is. */
function listLike(lists: readonly (List | null)[], length: number): unknown {
    const like = lists.find((list) => list !== null && list.length > 0) ?? lists[0]!;
    if (Array.isArray(like)) {
        if (length > 0 && like.length === 0) throw new BattleFileError("there is nothing to fill a list in with");
        return Array.from({ length }, () => copyOf(like[0]));
    }
    const { constructor } = like as unknown as { constructor: new (length: number) => View };
    return new constructor(length).fill((like[0] as number | undefined) ?? 0);
}

type List = { readonly length: number; readonly [i: number]: unknown };

const listOf = (value: unknown): List | null => (Array.isArray(value) || VIEWS.some((of) => value instanceof of) ? (value as List) : null);

/** A copy, so that two battles read by one form share nothing. */
const copyOf = (value: unknown): unknown => cloneBattle({ value } as unknown as Battle & { value: unknown }).value;
