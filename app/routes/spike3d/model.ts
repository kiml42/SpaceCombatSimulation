import { Matrix4, Quaternion, Vector3 } from "three";
import {
    bodySpec,
    engineGeometry,
    firingPeriod,
    hullMountGeometry,
    isHullMount,
    math,
    moduleStats,
    type ModuleSpec,
    type ShipModuleKind,
} from "~/sim/index";
import { BASE_WALL_THICKNESS, HULL_DENSITY, HULL_GEAR_BASE, HULL_GEAR_PER_RADIAN } from "~/sim/modules";
import { KIND_NAMES } from "~/skirmish/techTree";

/**
 * SPIKE: a ship of true 3D blocks. X is forward, Y to port and Z up, in metres.
 * A part's size is along its own axes: the way it faces, across, and up.
 */

export type Triple = readonly [number, number, number];
export type Quad = readonly [number, number, number, number];

/** What a part's kind reads of the game's own module settings. */
export type Settings = Partial<Omit<ModuleSpec, "kind" | "x" | "y" | "length" | "width" | "angle">> & {
    /** Where a gun points at rest, from straight out of its face towards its own top, radians. */
    readonly rest?: number;
    /** How far it swings any way from there, radians. */
    readonly arc?: number;
};

export interface Part {
    readonly id: number;
    readonly kind: ShipModuleKind;
    readonly name?: string;
    readonly pos: Triple;
    readonly turn: Quad;
    readonly size: Triple;
    /** Reflected across the ship's centre planes: a part standing on one stays single there. */
    readonly mirrorY: boolean;
    readonly mirrorZ: boolean;
    readonly settings: Settings;
}

export interface Ship {
    readonly name: string;
    readonly parts: readonly Part[];
    readonly nextId: number;
    /** Which way of writing a design down this is (`updated`). */
    readonly version?: number;
}

/** One block as it stands on the ship: a part, or one of its reflections. `side` says which: 1 across Y, 2 across Z. */
export interface Instance {
    readonly key: string;
    readonly part: Part;
    readonly side: number;
    readonly pos: Vector3;
    readonly turn: Quaternion;
    /** Its own axes in the ship's frame. */
    readonly axes: readonly [Vector3, Vector3, Vector3];
    readonly size: Triple;
    /** The way it points: out of its face, or for a gun wherever it rests. */
    readonly aim: Vector3;
    /** What takes up room: its block, then its bell or barrel where it has one. */
    readonly boxes: readonly Box[];
}

export interface Box {
    readonly centre: Vector3;
    readonly axes: readonly [Vector3, Vector3, Vector3];
    readonly half: Triple;
}

const VERSION = 3;
export const EMPTY: Ship = { name: "Untitled", parts: [], nextId: 1, version: VERSION };
const ON_PLANE = 1e-3;

/** Kinds that go onto the hull by their back, facing out of it. */
const OUTWARD: ReadonlySet<ShipModuleKind> = new Set<ShipModuleKind>([
    "engine",
    "hullGun",
    "railGun",
    "hullBeam",
    "plasmaLance",
    "claw",
    "warhead",
    "port",
    "slipway",
    "fighterBay",
]);

export const facesOutward = (kind: ShipModuleKind): boolean => OUTWARD.has(kind);

/** Kinds with a rest angle and an arc: what a turret and a hull gun both are. */
export const trains = (kind: ShipModuleKind): boolean => kind === "hullGun" || kind === "hullBeam";
export const restOf = (part: Pick<Part, "kind" | "settings">): number => (trains(part.kind) ? (part.settings.rest ?? 0) : 0);
export const arcOf = (part: Pick<Part, "kind" | "settings">): number => (trains(part.kind) ? (part.settings.arc ?? 0) : 0);
/** Resting nearer along its face than out of it: it goes round before it tips, as a turret does. */
export const isTurret = (part: Pick<Part, "kind" | "settings">): boolean => restOf(part) > math.PI / 4;
/** Whether a gun stands in a dome: any that swings or leans. */
export const isDomed = (part: Pick<Part, "kind" | "settings">): boolean => arcOf(part) > 0 || restOf(part) > 0;
/** A slab: structure much thinner one way than the others, which is what armour is. */
export const isPlate = (part: Pick<Part, "kind" | "size">): boolean =>
    part.kind === "structure" && Math.min(...part.size) * 3 <= [...part.size].sort((a, b) => a - b)[1]!;

export function nameOf(part: Part): string {
    if (part.name !== undefined) return part.name;
    if (isPlate(part)) return "Armour";
    if (isTurret(part)) return part.kind === "hullBeam" ? "Beam turret" : "Turret";
    return KIND_NAMES[part.kind];
}

export const vec = (t: Triple): Vector3 => new Vector3(t[0], t[1], t[2]);
export const quat = (q: Quad): Quaternion => new Quaternion(q[0], q[1], q[2], q[3]);
const tidy = (v: number): number => Math.round(v * 1e6) / 1e6 + 0;
export const triple = (v: Vector3): Triple => [tidy(v.x), tidy(v.y), tidy(v.z)];
export const quad = (q: Quaternion): Quad => [q.x, q.y, q.z, q.w];

export function axesOf(turn: Quaternion): [Vector3, Vector3, Vector3] {
    return [
        new Vector3(1, 0, 0).applyQuaternion(turn),
        new Vector3(0, 1, 0).applyQuaternion(turn),
        new Vector3(0, 0, 1).applyQuaternion(turn),
    ];
}

/** The turn that points a part's own forward along `forward` and its own top along `up`. */
export function turnTo(forward: Vector3, up: Vector3): Quaternion {
    const x = forward.clone().normalize();
    const z = up.clone().addScaledVector(x, -up.dot(x)).normalize();
    const y = new Vector3().crossVectors(z, x);
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z)).normalize();
}

const flip = (v: Vector3, side: number): Vector3 => new Vector3(v.x, side & 1 ? -v.y : v.y, side & 2 ? -v.z : v.z);

/** A part reflected: every kind is the same on its left as its right, so the reflection is a plain turn. */
export function reflected(part: Part, side: number): Part {
    if (side === 0) return part;
    const [x, , z] = axesOf(quat(part.turn));
    return { ...part, pos: triple(flip(vec(part.pos), side)), turn: quad(turnTo(flip(x, side), flip(z, side))) };
}

/** Which reflections of a part are drawn: those that would not land where it already is. */
export function sidesOf(part: Part): number[] {
    const across = part.mirrorY && Math.abs(part.pos[1]) > ON_PLANE;
    const over = part.mirrorZ && Math.abs(part.pos[2]) > ON_PLANE;
    return [0, 1, 2, 3].filter((side) => (across || !(side & 1)) && (over || !(side & 2)));
}

/** The part as the game's module settings, laid flat: its height is the caller's to allow for. */
export function specOf(part: Part): ModuleSpec {
    return { ...part.settings, kind: part.kind, x: 0, y: 0, length: part.size[0], width: part.size[1], thick: true };
}

const reaches = new WeakMap<Part, number>();
/** How far a bell, barrel or claw reaches out in front of a part's block, which is what its size is of. */
export function reachOf(part: Part): number {
    let reach = reaches.get(part);
    if (reach === undefined) {
        try {
            reach = bodySpec(specOf(part)).length - part.size[0];
        } catch {
            // Settings that make no module: just its block.
            reach = 0;
        }
        reaches.set(part, reach);
    }
    return reach;
}

/** How far a gun's dome stands out of its face, and out from its middle: half the face's narrower side, however deep the block. */
export function domeOf(part: Pick<Part, "kind" | "size" | "settings">): number {
    return isDomed(part) ? Math.min(part.size[1], part.size[2]) / 2 : 0;
}

/** Where in its dome a gun turns, as a share of the dome: high enough to lie along the face. */
const PIVOT = 0.45;

export interface Barrels {
    readonly count: number;
    /** Across each one, outside, m. */
    readonly thick: number;
    readonly apart: number;
    /** From where they turn. */
    readonly length: number;
    /** How far in front of the block's middle they turn. */
    readonly out: number;
}

/** A gun's barrels, or a beam's lenses, or null for anything else. */
export function barrelsOf(part: Part): Barrels | null {
    if (!isHullMount(part.kind) || part.kind === "plasmaLance") return null;
    try {
        const mount = hullMountGeometry(specOf(part));
        const dome = domeOf(part);
        const count = mount.outlets;
        const thick = dome > 0 ? Math.min(mount.outletWidth, dome * 0.8) : mount.outletWidth;
        return {
            count,
            thick,
            apart: dome > 0 ? Math.min(mount.outletSpacing, (1.6 * dome) / count) : mount.outletSpacing,
            // A lens is short, so in a dome it still has to come out of it.
            length: Math.max(mount.reach, dome * 1.15),
            out: part.size[0] / 2 + dome * PIVOT,
        };
    } catch {
        return null;
    }
}

/** How much of a turret's height was its block, in a design whose turrets' sizes counted their domes. */
const OLD_BLOCK = 0.35;
/** The bore that gives a hull gun, or a beam, what a turret of the same width had. */
const TURRET_BORE = { turret: 0.4, beamTurret: 0.5 } as const;

/** A kept design brought up to date: its turrets are guns resting along their face, standing where they did. */
export function updated(ship: Ship): Ship {
    if (ship.version === VERSION) return ship;
    const parts = ship.parts.map((part): Part => {
        if (part.kind !== "turret" && part.kind !== "beamTurret") return part;
        const [length, width, height] = part.size;
        const block = ship.version === 2 ? height : height * OLD_BLOCK;
        const [ahead, , up] = axesOf(quat(part.turn));
        const { traverse: _, turning: _turning, ...settings } = part.settings;
        return {
            ...part,
            kind: part.kind === "turret" ? "hullGun" : "hullBeam",
            size: [block, width, length],
            turn: quad(turnTo(up, ahead)),
            pos: triple(vec(part.pos).addScaledVector(up, (block - height) / 2)),
            settings: { ...settings, bore: (settings.bore ?? 1) * TURRET_BORE[part.kind], rest: math.PI / 2, arc: math.PI },
        };
    });
    return { ...ship, parts, version: VERSION };
}

const made = new WeakMap<Part, Instance[]>();
export function instancesOf(part: Part): readonly Instance[] {
    let list = made.get(part);
    if (list !== undefined) return list;
    list = sidesOf(part).map((side) => {
        const own = reflected(part, side);
        const pos = vec(own.pos);
        const turn = quat(own.turn);
        const axes = axesOf(turn);
        const [length, width, height] = part.size;
        const boxes: Box[] = [{ centre: pos, axes, half: [length / 2, width / 2, height / 2] }];
        // What reaches out in front of the block, which nothing is welded to.
        const aim = axes[0]
            .clone()
            .multiplyScalar(Math.cos(restOf(part)))
            .addScaledVector(axes[2], Math.sin(restOf(part)));
        const barrels = barrelsOf(part);
        const reach = reachOf(part);
        if (barrels !== null) {
            const { count, thick, apart, length: long, out } = barrels;
            boxes.push({
                centre: pos
                    .clone()
                    .addScaledVector(axes[0], out)
                    .addScaledVector(aim, long / 2),
                axes: [aim, axes[1], new Vector3().crossVectors(aim, axes[1])],
                half: [long / 2, ((count - 1) * apart + thick) / 2, thick / 2],
            });
        } else if (reach > 1e-3)
            boxes.push({
                centre: pos.clone().addScaledVector(axes[0], (length + reach) / 2),
                axes,
                half: part.kind === "engine" ? [reach / 2, width / 2, height / 2] : [reach / 2, width / 5, height / 8],
            });
        const dome = domeOf(part);
        if (dome > 0)
            boxes.push({
                centre: pos.clone().addScaledVector(axes[0], (length + dome) / 2),
                axes,
                half: [dome / 2, dome, dome],
            });
        return { key: `${part.id}:${side}`, part, side, pos, turn, axes, aim, size: part.size, boxes };
    });
    made.set(part, list);
    return list;
}

export const layout = (ship: Ship): Instance[] => ship.parts.flatMap((part) => [...instancesOf(part)]);

/** The rows of bells up an engine's height, each as near square as the height allows. */
export function engineRows(part: Part): { across: number; up: number } {
    const across = part.settings.barrels ?? 1;
    return { across, up: Math.max(1, Math.round(part.size[2] / (part.size[1] / across))) };
}

export interface PartFigures {
    readonly problem: string | null;
    readonly mass: number;
    /** Along the way it points from its middle to its centre of mass, m. */
    readonly along: number;
    readonly thrust: number;
    readonly fuel: number;
    readonly metal: number;
    readonly charge: number;
    readonly generation: number;
    /** A gun's bore, m, and how long it takes over each shot, s. */
    readonly gun: { readonly calibre: number; readonly period: number } | null;
}

const NOTHING = { mass: 0, along: 0, thrust: 0, fuel: 0, metal: 0, charge: 0, generation: 0, gun: null };
const figures = new WeakMap<Part, PartFigures>();
/**
 * What a part comes to: the game's own figures for its plan, with the walls
 * worked out for its real height and what is inside scaled by the room there.
 */
export function figuresOf(part: Part): PartFigures {
    let found = figures.get(part);
    if (found !== undefined) return found;
    const [length, width, height] = part.size;
    const wall = BASE_WALL_THICKNESS * (part.settings.reinforcement ?? 1);
    try {
        if (2 * wall >= Math.min(length, width, height)) throw new Error(`walls ${wall.toFixed(2)} m thick leave no room inside`);
        const stats = moduleStats(specOf(part));
        const outer = length * width * height;
        const inner = (length - 2 * wall) * (width - 2 * wall) * (height - 2 * wall);
        const flatOuter = length * width * stats.thickness;
        const flatInner = (length - 2 * wall) * (width - 2 * wall) * (stats.thickness - 2 * wall);
        const room = flatInner > 0 ? inner / flatInner : 1;
        // Bells and mechanisms go with the face they are on, not with the room inside.
        const dome = domeOf(part);
        // A gun goes by its face's width and its block's depth, not by the face's other side.
        const works = stats.gun !== null ? 1 : part.kind === "engine" ? height / stats.thickness : room;
        // The gear to swing a gun with, as the game weighs it.
        const gear = arcOf(part) > 0 ? 1 + HULL_GEAR_BASE + HULL_GEAR_PER_RADIAN * arcOf(part) : 1;
        const extras = Math.max(0, stats.structureMass - (flatOuter - flatInner) * HULL_DENSITY);
        const structure = (outer - inner) * HULL_DENSITY + extras * works + 2 * math.PI * dome * dome * wall * HULL_DENSITY;
        found = {
            problem: null,
            mass: structure + stats.fittingMass * works * gear + (stats.fuel + stats.metal) * room,
            // The game measures along the way an engine pushes, not the way it faces.
            along: reachOf(part) / 2 + (part.kind === "engine" ? -1 : 1) * stats.massAlong,
            thrust: stats.thrust * works,
            fuel: stats.fuel * room,
            metal: stats.metal * room,
            charge: stats.charge * room,
            generation: stats.generation * room,
            gun: stats.gun === null ? null : { calibre: stats.gun.calibre, period: firingPeriod(stats.gun) },
        };
    } catch (error) {
        found = { ...NOTHING, problem: (error instanceof Error ? error.message : String(error)).replace(/^Invalid module — /, "") };
    }
    figures.set(part, found);
    return found;
}

/** How wide a bell is at its throat, as a share of its mouth. */
export function throatShare(part: Part): number {
    try {
        const bell = engineGeometry(specOf(part));
        return bell.throatWidth / bell.exitWidth;
    } catch {
        return 0.4;
    }
}

export const degrees = (radians: number): number => (radians * 180) / math.PI;
