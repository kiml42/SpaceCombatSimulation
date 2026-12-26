import { AttackArcs, AttackRegion } from "../sim/attack.js";
import { Beams, BeamHits } from "../sim/beams.js";
import { blueprintOf, compiledFrom, type Blueprint, type ShipDesign } from "../sim/blueprint.js";
import { Bodies } from "../sim/bodies.js";
import { Charge } from "../sim/charge.js";
import { Collisions, Contacts } from "../sim/collision.js";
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
import { ProjectileHits, Projectiles } from "../sim/projectiles.js";
import { Railway } from "../sim/rails.js";
import { Rng } from "../sim/rng.js";
import { Robots } from "../sim/robots.js";
import { Scars } from "../sim/scars.js";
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
 */

/** Raised for a file that is not a battle this version of the game can read. */
export class BattleFileError extends Error {}

/** Raise it when a battle is written in a way older code could not read, or older files can no longer be. */
const FORMAT_VERSION = 1;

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
    Collisions,
    ContactGrades,
    Contacts,
    Credit,
    Damage,
    Debris,
    EngineLayout,
    FiringSolution,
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

/** What a kind of object holds: `every` the fields all those met had, and `first` one of them. */
interface Kind {
    readonly every: Set<string>;
    readonly first: Fields;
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
        if (known === undefined) kinds.set(type, { every: new Set(keys), first: value });
        else for (const key of known.every) if (!(key in value)) known.every.delete(key);
    });
    return { kinds };
}

/**
 * What `value` is called: its class, or for a plain object where it was found,
 * such as `Design.modules[].stats`.
 */
function typeOf(value: object, path: string): string {
    if (isDesign(value)) return DESIGN;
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

    const write = (value: unknown, path: string): Written => {
        if (typeof value === "number") {
            if (Object.is(value, -0)) return ["-0"];
            return Number.isFinite(value) ? value : [String(value)];
        }
        if (value === undefined) return [];
        if (typeof value === "string" || typeof value === "boolean" || value === null) return value;
        if (typeof value === "function") {
            if (functionIn(form, path) === undefined) throw new Error(`battleFile: ${path} is a function a new battle has none of`);
            return [0, path];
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
    const file: BattleFile = { formatVersion: FORMAT_VERSION, kinds, nodes, sources };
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
    for (const [id, node] of nodes.entries()) {
        if (node[0] === "object") fillIn(made[id] as Fields, node[1], kinds[node[1]], form);
    }
    for (const [design, blueprint] of sources) compiledFrom(read(design) as ShipDesign, read(blueprint) as Blueprint);
    return made[0] as Battle;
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
    const found = form.kinds.get(path.slice(0, dot))?.first[path.slice(dot + 1)];
    return typeof found === "function" ? found : undefined;
}

/** Give `value` each field that its kind has gained since the game that wrote it, whose fields were `had`. */
function fillIn(value: Fields, type: string, had: readonly string[] | undefined, form: BattleForm): void {
    const kind = form.kinds.get(type);
    if (kind === undefined || had === undefined) return;
    for (const key of kind.every) {
        if (key in value || had.includes(key)) continue;
        const isPlain = !(type in CLASSES) && type !== BATTLE;
        value[key] = isPlain ? blank(kind.first[key]) : asNew(kind.first, key, value);
    }
}

/** Nothing, of the sort `like` is. */
function blank(like: unknown): unknown {
    if (typeof like === "number") return 0;
    if (typeof like === "boolean") return false;
    if (typeof like === "string") return "";
    return Array.isArray(like) ? [] : null;
}

/**
 * What a new battle's `first` holds as `key`, for `value` to hold. One with an
 * entry for each ship or body is as long as others of `value`'s that are, each
 * entry as it is for one just made.
 */
function asNew(first: Fields, key: string, value: Fields): unknown {
    const fresh = first[key];
    if (typeof fresh === "function") return fresh;
    const list = listOf(fresh);
    if (list === null || list.length === 0) return copyOf(fresh);
    const alike = Object.keys(first).find((other) => other in value && listOf(first[other])?.length === list.length);
    const length = (alike === undefined ? null : listOf(value[alike]))?.length ?? list.length;
    if (Array.isArray(fresh)) return Array.from({ length }, () => copyOf(fresh[0]));
    return new (fresh as View & { constructor: new (length: number) => View }).constructor(length).fill(list[0] as number);
}

const listOf = (value: unknown): { readonly length: number; readonly [i: number]: unknown } | null =>
    Array.isArray(value) || VIEWS.some((of) => value instanceof of) ? (value as unknown[]) : null;

/** A copy, so that two battles read by one form share nothing. */
const copyOf = (value: unknown): unknown => cloneBattle({ value } as unknown as Battle & { value: unknown }).value;
