import { IcosahedronGeometry, Matrix3, Vector3 } from "three";
import { figuresOf, layout, reachOf, type Instance, type Ship } from "./model";
import { burial, overlaps, pierce, pieces } from "./geometry";

/** SPIKE: what the design comes to as a whole: its mass, its faults, and what its engines can do in six directions of freedom. */

export interface Balance {
    readonly mass: number;
    readonly centre: Vector3;
    /** Moment of inertia about the centre of mass, kg·m². */
    readonly inertia: Matrix3;
}

export function balance(instances: readonly Instance[]): Balance {
    const centre = new Vector3();
    let mass = 0;
    const at = instances.map((instance) => {
        const own = figuresOf(instance.part);
        const place = instance.pos.clone().addScaledVector(instance.axes[0], own.along);
        centre.addScaledVector(place, own.mass);
        mass += own.mass;
        return { place, mass: own.mass };
    });
    if (mass > 0) centre.multiplyScalar(1 / mass);
    const sum = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    instances.forEach((instance, i) => {
        const { place, mass: m } = at[i]!;
        const r = place.clone().sub(centre);
        const [a, b, c] = instance.size;
        const about = [(m * (b * b + c * c)) / 12, (m * (a * a + c * c)) / 12, (m * (a * a + b * b)) / 12];
        for (let p = 0; p < 3; p++)
            for (let q = 0; q < 3; q++) {
                let own = m * ((p === q ? r.lengthSq() : 0) - r.getComponent(p) * r.getComponent(q));
                for (let k = 0; k < 3; k++) own += about[k]! * instance.axes[k]!.getComponent(p) * instance.axes[k]!.getComponent(q);
                sum[p * 3 + q]! += own;
            }
    });
    return {
        mass,
        centre,
        inertia: new Matrix3().set(...(sum as [number, number, number, number, number, number, number, number, number])),
    };
}

/** A push and turn, as one column of six. */
type Wrench = readonly number[];

export function wrenches(instances: readonly Instance[], centre: Vector3): Wrench[] {
    return instances
        .filter((instance) => instance.part.kind === "engine" && figuresOf(instance.part).thrust > 0)
        .map((instance) => {
            const push = instance.axes[0].clone().multiplyScalar(-figuresOf(instance.part).thrust);
            const turn = new Vector3().crossVectors(instance.pos.clone().sub(centre), push);
            return [push.x, push.y, push.z, turn.x, turn.y, turn.z];
        });
}

/**
 * The most of `aim` some engines can make between them, each between off and
 * full, with nothing left over: a small linear programme, by simplex.
 */
export function most(engines: readonly Wrench[], aim: Wrench): number {
    const n = engines.length;
    if (n === 0) return 0;
    // In even units, so a newton and a newton-metre weigh much the same.
    const scale = [0, 1, 2, 3, 4, 5].map((k) => Math.max(...engines.map((w) => Math.abs(w[k]!)), 0));
    for (let k = 0; k < 6; k++) if (scale[k] === 0 && aim[k] !== 0) return 0;
    const force = Math.max(scale[0]!, scale[1]!, scale[2]!);
    const torque = Math.max(scale[3]!, scale[4]!, scale[5]!, 1e-9 * force);
    const unit = (k: number): number => (k < 3 ? force : torque);
    const size = Math.hypot(...aim.map((a, k) => a / unit(k)));
    const target = aim.map((a, k) => a / unit(k) / size);
    const columns = n + 1;
    const rows: number[][] = [];
    // A hair of slack each row, all different, so no two tie and it cannot go round in circles.
    for (let k = 0; k < 6; k++)
        for (const sign of [1, -1])
            rows.push([...engines.map((w) => (sign * w[k]!) / unit(k)), -sign * target[k]!, 1e-7 * (1 + rows.length * 0.37)]);
    for (let j = 0; j < n; j++) rows.push([...Array.from({ length: columns }, (_, i) => (i === j ? 1 : 0)), 1 + 1e-7 * j]);
    const goal = [...Array.from({ length: columns }, (_, i) => (i === n ? -1 : 0)), 0];
    // Condensed tableau: each pivot swaps a column's variable with a row's slack.
    for (let step = 0; step < 400; step++) {
        let enter = -1;
        let least = -1e-9;
        for (let j = 0; j < columns; j++)
            if (goal[j]! < least) {
                least = goal[j]!;
                enter = j;
            }
        if (enter < 0) break;
        let leave = -1;
        let ratio = Infinity;
        rows.forEach((row, i) => {
            if (row[enter]! > 1e-9 && row[columns]! / row[enter]! < ratio) {
                ratio = row[columns]! / row[enter]!;
                leave = i;
            }
        });
        if (leave < 0) return 0;
        const pivotRow = rows[leave]!;
        const pivot = pivotRow[enter]!;
        for (let j = 0; j <= columns; j++) if (j !== enter) pivotRow[j]! /= pivot;
        pivotRow[enter] = 1 / pivot;
        for (const row of [...rows, goal]) {
            if (row === pivotRow) continue;
            const by = row[enter]!;
            if (by === 0) continue;
            for (let j = 0; j <= columns; j++) if (j !== enter) row[j]! -= by * pivotRow[j]!;
            row[enter] = -by / pivot;
        }
    }
    const found = goal[columns]! / size;
    return goal[columns]! < 1e-4 ? 0 : found;
}

export interface Motion {
    readonly name: string;
    /** Acceleration in m/s², or in degrees/s² for a turn; 0 where it cannot. */
    readonly rate: number;
    readonly turn: boolean;
}

const MOTIONS: readonly (readonly [string, Triple6])[] = [
    ["Forward", [1, 0, 0, 0, 0, 0]],
    ["Back", [-1, 0, 0, 0, 0, 0]],
    ["Port", [0, 1, 0, 0, 0, 0]],
    ["Starboard", [0, -1, 0, 0, 0, 0]],
    ["Up", [0, 0, 1, 0, 0, 0]],
    ["Down", [0, 0, -1, 0, 0, 0]],
    ["Yaw left", [0, 0, 0, 0, 0, 1]],
    ["Yaw right", [0, 0, 0, 0, 0, -1]],
    ["Nose down", [0, 0, 0, 0, 1, 0]],
    ["Nose up", [0, 0, 0, 0, -1, 0]],
    ["Roll right", [0, 0, 0, 1, 0, 0]],
    ["Roll left", [0, 0, 0, -1, 0, 0]],
];
type Triple6 = readonly [number, number, number, number, number, number];

export interface Report {
    readonly mass: number;
    readonly centre: Vector3;
    readonly fuel: number;
    readonly metal: number;
    readonly engines: number;
    readonly cores: number;
    readonly overlaps: readonly (readonly [Instance, Instance])[];
    readonly pieces: readonly (readonly string[])[];
    /** Engines whose flame goes into the ship. */
    readonly choked: readonly Instance[];
    readonly invalid: readonly { readonly instance: Instance; readonly problem: string }[];
    readonly motions: readonly Motion[];
    /** Any push and any turn at once, which is what full control is. */
    readonly controlled: boolean;
    readonly depth: ReadonlyMap<number, number>;
}

/** How far behind an engine has to be clear, in widths of its bells. */
const CLEAR_WIDTHS = 3;

export function reportOn(ship: Ship): Report {
    const instances = layout(ship);
    const whole = balance(instances);
    const engines = wrenches(instances, whole.centre);
    const motions = MOTIONS.map(([name, way]) => {
        const turn = way.slice(3).some((v) => v !== 0);
        const effort = most(engines, way);
        const axis = new Vector3(way[3], way[4], way[5]);
        const inertia = axis.dot(axis.clone().applyMatrix3(whole.inertia));
        return {
            name,
            turn,
            rate: turn ? (inertia > 0 ? (effort / inertia) * (180 / Math.PI) : 0) : whole.mass > 0 ? effort / whole.mass : 0,
        };
    });
    const choked = instances.filter((instance) => {
        if (instance.part.kind !== "engine") return false;
        const [x, y] = instance.axes;
        const direction = x;
        return [-0.3, 0, 0.3].some((across) => {
            const origin = instance.pos
                .clone()
                .addScaledVector(x, instance.size[0] / 2 + reachOf(instance.part) + 0.02)
                .addScaledVector(y, across * instance.size[1]);
            const ray = { origin, direction, at: (d: number, out: Vector3) => out.copy(origin).addScaledVector(direction, d) };
            const first = pierce(
                ray as Parameters<typeof pierce>[0],
                instances.filter((other) => other !== instance),
            )[0];
            return first !== undefined && first.distance < CLEAR_WIDTHS * Math.min(instance.size[1], instance.size[2]);
        });
    });
    const sum = (key: "fuel" | "metal"): number => instances.reduce((total, i) => total + figuresOf(i.part)[key], 0);
    return {
        mass: whole.mass,
        centre: whole.centre,
        fuel: sum("fuel"),
        metal: sum("metal"),
        engines: engines.length,
        cores: instances.filter((i) => i.part.kind === "core").length,
        overlaps: overlaps(instances),
        pieces: pieces(instances),
        choked,
        invalid: instances.flatMap((instance) => {
            const { problem } = figuresOf(instance.part);
            return problem === null ? [] : [{ instance, problem }];
        }),
        motions,
        // Every one of the twelve pure motions is within reach exactly when the engines span all six freedoms both ways.
        controlled: motions.every((motion) => motion.rate > 0),
        depth: burial(ship),
    };
}

/** The push the ship has in every direction while it holds its heading: points on a surface about its centre of mass, m/s². */
export function pushSurface(ship: Ship, detail = 3): { geometry: IcosahedronGeometry; most: number } {
    const instances = layout(ship);
    const whole = balance(instances);
    const engines = wrenches(instances, whole.centre);
    const geometry = new IcosahedronGeometry(1, detail * 3);
    const at = geometry.getAttribute("position");
    const known = new Map<string, number>();
    let highest = 0;
    const v = new Vector3();
    for (let i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i).normalize();
        const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
        let push = known.get(key);
        if (push === undefined) {
            push = whole.mass > 0 ? most(engines, [v.x, v.y, v.z, 0, 0, 0]) / whole.mass : 0;
            known.set(key, push);
        }
        highest = Math.max(highest, push);
        at.setXYZ(i, v.x * push, v.y * push, v.z * push);
    }
    return { geometry, most: highest };
}
