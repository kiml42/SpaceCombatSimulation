import { Quaternion, Vector3, type Ray } from "three";
import {
    axesOf,
    facesOutward,
    instancesOf,
    isPlate,
    layout,
    quad,
    trains,
    arcOf,
    restOf,
    isTurret,
    barrelsOf,
    isDomed,
    triple,
    turnTo,
    type Box,
    type Instance,
    type Part,
    type Ship,
    type Triple,
} from "./model";

/** SPIKE: picking, snapping, overlaps, welds and how deep a part is buried, all worked out from the blocks. */

/** What is cut away: everything on the side of the plane `normal` points to. */
export interface Cut {
    readonly normal: Vector3;
    readonly at: number;
}

export interface Hit {
    readonly instance: Instance;
    readonly distance: number;
    readonly point: Vector3;
    readonly normal: Vector3;
    /** Hit on the face a slice cut through it. */
    readonly cut: boolean;
    /** Which of its boxes: its block, or what reaches out in front. */
    readonly box: Box;
}

export function rayBox(ray: Ray, box: Box, cut: Cut | null): Omit<Hit, "instance" | "box"> | null {
    let near = -Infinity;
    let far = Infinity;
    let normal: Vector3 | null = null;
    const offset = box.centre.clone().sub(ray.origin);
    for (let k = 0; k < 3; k++) {
        const axis = box.axes[k]!;
        const along = axis.dot(offset);
        const speed = axis.dot(ray.direction);
        const half = box.half[k]!;
        if (Math.abs(speed) < 1e-9) {
            if (Math.abs(along) > half) return null;
            continue;
        }
        const a = (along - half * Math.sign(speed)) / speed;
        const b = (along + half * Math.sign(speed)) / speed;
        if (a > near) {
            near = a;
            normal = axis.clone().multiplyScalar(-Math.sign(speed));
        }
        if (b < far) far = b;
    }
    let capped = false;
    if (cut !== null) {
        const height = cut.normal.dot(ray.origin) - cut.at;
        const speed = cut.normal.dot(ray.direction);
        if (Math.abs(speed) < 1e-9) {
            if (height > 0) return null;
        } else {
            const t = -height / speed;
            if (speed < 0) {
                if (t > near) {
                    near = t;
                    normal = cut.normal.clone();
                    capped = true;
                }
            } else if (t < far) far = t;
        }
    }
    if (near > far || near < 0 || normal === null) return null;
    return { distance: near, point: ray.at(near, new Vector3()), normal, cut: capped };
}

/** Everything a ray goes through, nearest first. */
export function pierce(ray: Ray, instances: readonly Instance[], cut: Cut | null = null): Hit[] {
    const hits: Hit[] = [];
    for (const instance of instances) {
        let first: Hit | null = null;
        for (const box of instance.boxes) {
            const hit = rayBox(ray, box, cut);
            if (hit !== null && (first === null || hit.distance < first.distance)) first = { ...hit, instance, box };
        }
        if (first !== null) hits.push(first);
    }
    return hits.sort((a, b) => a.distance - b.distance);
}

/** How far a box reaches along a direction either side of its middle. */
export const reachAlong = (axes: readonly Vector3[], half: Triple, direction: Vector3): number =>
    Math.abs(axes[0]!.dot(direction)) * half[0] + Math.abs(axes[1]!.dot(direction)) * half[1] + Math.abs(axes[2]!.dot(direction)) * half[2];

const TOUCH = 0.01;

/** Whether two boxes share room, by more than a touch. */
export function boxesOverlap(a: Box, b: Box): boolean {
    const between = b.centre.clone().sub(a.centre);
    const apart = (axis: Vector3): boolean =>
        Math.abs(between.dot(axis)) >= reachAlong(a.axes, a.half, axis) + reachAlong(b.axes, b.half, axis) - TOUCH;
    if (a.axes.some(apart) || b.axes.some(apart)) return false;
    for (const u of a.axes)
        for (const v of b.axes) {
            const axis = new Vector3().crossVectors(u, v);
            if (axis.lengthSq() < 1e-6) continue;
            if (apart(axis.normalize())) return false;
        }
    return true;
}

export const overlap = (a: Instance, b: Instance): boolean => a.boxes.some((p) => b.boxes.some((q) => boxesOverlap(p, q)));

type Flat = [number, number][];
function clipHalf(points: Flat, nx: number, ny: number, d: number): Flat {
    const out: Flat = [];
    points.forEach((p, i) => {
        const q = points[(i + 1) % points.length]!;
        const a = p[0] * nx + p[1] * ny - d;
        const b = q[0] * nx + q[1] * ny - d;
        if (a <= 0) out.push(p);
        if (a < 0 !== b < 0 && a !== b) out.push([p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)]);
    });
    return out;
}
const area = (points: Flat): number =>
    Math.abs(
        points.reduce((sum, p, i) => sum + p[0] * points[(i + 1) % points.length]![1] - points[(i + 1) % points.length]![0] * p[1], 0),
    ) / 2;

/** The least share of the smaller face that has to be against the other for a weld, as the game asks of a side. */
const WELD_SHARE = 0.1;

/** Whether two blocks are welded: a face of one flat against a face of the other. */
export function welded(a: Instance, b: Instance): boolean {
    const p = a.boxes[0]!;
    const q = b.boxes[0]!;
    for (let i = 0; i < 3; i++)
        for (let j = 0; j < 3; j++) {
            const n = p.axes[i]!;
            const facing = n.dot(q.axes[j]!);
            if (Math.abs(facing) < 0.9999) continue;
            const between = q.centre.clone().sub(p.centre);
            if (Math.abs(Math.abs(between.dot(n)) - p.half[i]! - q.half[j]!) > 2 * TOUCH) continue;
            const u = p.axes[(i + 1) % 3]!;
            const v = p.axes[(i + 2) % 3]!;
            const qu = q.axes[(j + 1) % 3]!.clone().multiplyScalar(q.half[(j + 1) % 3]!);
            const qv = q.axes[(j + 2) % 3]!.clone().multiplyScalar(q.half[(j + 2) % 3]!);
            const corner = (s: number, t: number): [number, number] => {
                const at = between.clone().addScaledVector(qu, s).addScaledVector(qv, t);
                return [at.dot(u), at.dot(v)];
            };
            let face: Flat = [corner(1, 1), corner(-1, 1), corner(-1, -1), corner(1, -1)];
            const hu = p.half[(i + 1) % 3]!;
            const hv = p.half[(i + 2) % 3]!;
            const smaller = Math.min(area(face), 4 * hu * hv);
            face = clipHalf(face, 1, 0, hu);
            face = clipHalf(face, -1, 0, hu);
            face = clipHalf(face, 0, 1, hv);
            face = clipHalf(face, 0, -1, hv);
            if (face.length > 2 && area(face) >= WELD_SHARE * smaller) return true;
        }
    return false;
}

/** The pieces a ship is in, largest first, each as the keys of its instances. */
export function pieces(instances: readonly Instance[]): string[][] {
    const left = new Set(instances);
    const out: string[][] = [];
    for (const start of instances) {
        if (!left.delete(start)) continue;
        const piece = [start];
        for (const from of piece) for (const to of [...left]) if (welded(from, to) && left.delete(to)) piece.push(to);
        out.push(piece.map((i) => i.key));
    }
    return out.sort((a, b) => b.length - a.length);
}

export function overlaps(instances: readonly Instance[]): [Instance, Instance][] {
    const out: [Instance, Instance][] = [];
    instances.forEach((a, i) => instances.slice(i + 1).forEach((b) => overlap(a, b) && out.push([a, b])));
    return out;
}

/** How much of a part's surface has to see out for it to count as outside. */
const SEEN_SHARE = 0.25;

/**
 * How deep each part is buried: 0 on the outside, 1 once those are off, and so
 * on inwards. A part is outside while enough of it sees straight out.
 */
export function burial(ship: Ship): Map<number, number> {
    const depth = new Map<number, number>();
    let left = layout(ship);
    for (let level = 0; left.length > 0; level++) {
        const seen = new Map<number, number>();
        for (const instance of left) {
            const others = left.filter((other) => other !== instance);
            const box = instance.boxes[0]!;
            let open = 0;
            let all = 0;
            for (let k = 0; k < 3; k++)
                for (const side of [-1, 1]) {
                    const u = (k + 1) % 3;
                    const v = (k + 2) % 3;
                    const weight = box.half[u]! * box.half[v]!;
                    for (const s of [-0.7, 0, 0.7])
                        for (const t of [-0.7, 0, 0.7]) {
                            const direction = box.axes[k]!.clone().multiplyScalar(side);
                            const origin = box.centre
                                .clone()
                                .addScaledVector(direction, box.half[k]! - 0.02)
                                .addScaledVector(box.axes[u]!, s * box.half[u]!)
                                .addScaledVector(box.axes[v]!, t * box.half[v]!);
                            all += weight;
                            const ray = {
                                origin,
                                direction,
                                at: (d: number, out: Vector3) => out.copy(origin).addScaledVector(direction, d),
                            } as Ray;
                            if (pierce(ray, others).length === 0) open += weight;
                        }
                }
            const share = open / all;
            seen.set(instance.part.id, Math.max(share, seen.get(instance.part.id) ?? 0));
        }
        const outer = [...seen].filter(([, share]) => share >= SEEN_SHARE).map(([id]) => id);
        // Something always comes off, so this always ends.
        const off = new Set(outer.length > 0 ? outer : [[...seen].sort((a, b) => b[1] - a[1])[0]![0]]);
        for (const id of off) depth.set(id, level);
        left = left.filter((instance) => !off.has(instance.part.id));
    }
    return depth;
}

export interface Bounds {
    readonly min: Vector3;
    readonly max: Vector3;
}
const WORLD = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)] as const;

export function boundsOf(instances: readonly Instance[]): Bounds {
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const instance of instances) {
        const half: Triple = [instance.size[0] / 2, instance.size[1] / 2, instance.size[2] / 2];
        const reach = new Vector3(...(WORLD.map((axis) => reachAlong(instance.axes, half, axis)) as [number, number, number]));
        min.min(instance.pos.clone().sub(reach));
        max.max(instance.pos.clone().add(reach));
    }
    return { min, max };
}

export const snapTo = (value: number, step: number): number => (step > 0 ? Math.round(value / step) * step : value);

/** The nearest of `lines` to `value` within `reach`, or the grid. */
function settle(value: number, lines: readonly number[], reach: number, step: number): number {
    let best = snapTo(value, step);
    let apart = reach;
    for (const line of lines) {
        const d = Math.abs(line - value);
        if (d < apart) {
            apart = d;
            best = line;
        }
    }
    return best;
}

/**
 * Where along one direction something `half` either side of `value` lines up
 * with the others: against a side of one, flush with it, or middle to middle.
 */
function linesAlong(others: readonly Instance[], direction: Vector3, half: number, origin: Vector3): number[] {
    const lines: number[] = [];
    for (const other of others) {
        const box = other.boxes[0]!;
        const middle = box.centre.clone().sub(origin).dot(direction);
        const reach = reachAlong(box.axes, box.half, direction);
        lines.push(middle - reach - half, middle + reach + half, middle - reach + half, middle + reach - half, middle);
    }
    return lines;
}

/** A block moved to `to`, lined up with its neighbours along each of `along`, or on the grid. */
export function snapMove(
    moving: readonly Instance[],
    by: Vector3,
    along: readonly Vector3[],
    others: readonly Instance[],
    reach: number,
    step: number,
): Vector3 {
    const { min, max } = boundsOf(moving);
    const middle = min.clone().add(max).multiplyScalar(0.5);
    const out = by.clone();
    for (const direction of along) {
        const half = max.clone().sub(min).multiplyScalar(0.5);
        const reachHere = Math.abs(half.x * direction.x) + Math.abs(half.y * direction.y) + Math.abs(half.z * direction.z);
        const from = middle.dot(direction);
        const wanted = from + by.dot(direction);
        const near = others.filter((other) => {
            // Only what it would be beside: something lined up across the ship is noise.
            const at = middle.clone().add(by);
            return WORLD.every(
                (axis) =>
                    Math.abs(axis.dot(direction)) > 0.5 ||
                    Math.abs(other.pos.clone().sub(at).dot(axis)) <=
                        reachAlong(other.axes, other.boxes[0]!.half, axis) + Math.abs(half.dot(axis)) + 0.5,
            );
        });
        const lines = linesAlong(near, direction, reachHere, new Vector3());
        // The centre planes, for what belongs on them.
        if (Math.abs(direction.x) < 0.5) lines.push(0);
        const landed = settle(wanted, lines, reach, 0);
        out.addScaledVector(direction, (landed === wanted ? from + snapTo(wanted - from, step) : landed) - wanted);
    }
    return out;
}

export interface Seating {
    readonly reach: number;
    readonly step: number;
    /** Quarter turns about the face, as the player has asked for. */
    readonly twist: number;
    /** Keep how it is turned where one of its sides lies flat, as for a part already placed. */
    readonly keep: boolean;
    /** It takes the size of the face it is put on, but for how far it stands off it. */
    readonly fit: boolean;
}

/** Of the ship's own directions, the one lying nearest along a face, to turn a part by. */
function alongFace(normal: Vector3, first: Vector3, second: Vector3): Vector3 {
    const pick = Math.abs(normal.dot(first)) < 0.9 ? first : second;
    return pick.clone().addScaledVector(normal, -pick.dot(normal)).normalize();
}

/** The part put on the face a hit is on: flat against it, facing out where its kind does. */
export function seat(
    part: Part,
    hit: Pick<Hit, "instance" | "point" | "normal" | "cut" | "box">,
    others: readonly Instance[],
    how: Seating,
): Part {
    let { normal } = hit;
    const { box, point } = hit;
    let face = -1;
    if (hit.cut) {
        // On a cut the faces to go against are its edges: the nearest that runs into the cut.
        let nearest = Infinity;
        for (let k = 0; k < 3; k++)
            for (const side of [-1, 1]) {
                const axis = box.axes[k]!;
                if (Math.abs(axis.dot(hit.normal)) > 0.3) continue;
                const gap = box.half[k]! - side * point.clone().sub(box.centre).dot(axis);
                if (gap < nearest) {
                    nearest = gap;
                    face = k;
                    normal = axis.clone().multiplyScalar(side);
                }
            }
        if (face < 0) return part;
    } else {
        face = [0, 1, 2].sort((a, b) => Math.abs(box.axes[b]!.dot(normal)) - Math.abs(box.axes[a]!.dot(normal)))[0]!;
    }
    const u = box.axes[(face + 1) % 3]!;
    const v = box.axes[(face + 2) % 3]!;
    let turn = new Quaternion(...part.turn);
    const own = axesOf(turn);
    const flat = own.some((axis) => Math.abs(axis.dot(normal)) > 0.9999);
    const into = facesOutward(part.kind) && own[0].dot(normal) < -0.5;
    const upside = isDomed(part) && own[0].dot(normal) < 0.9999;
    if (!how.keep || !flat || into || upside) {
        const up = alongFace(normal, new Vector3(0, 0, 1), new Vector3(1, 0, 0));
        const ahead = alongFace(normal, new Vector3(1, 0, 0), new Vector3(0, 0, 1));
        if (facesOutward(part.kind)) turn = turnTo(normal, isDomed(part) ? ahead : up);
        else if (isPlate(part)) turn = turnTo(ahead, normal);
        else {
            // A plain box squares up with what it is put on.
            const axes = [...box.axes].flatMap((axis) => [axis, axis.clone().negate()]);
            const toward = (d: Vector3): Vector3 => axes.reduce((best, axis) => (axis.dot(d) > best.dot(d) + 1e-9 ? axis : best));
            const x = toward(new Vector3(1, 0, 0));
            const z = axes.filter((axis) => Math.abs(axis.dot(x)) < 0.5).reduce((best, axis) => (axis.z > best.z + 1e-9 ? axis : best));
            turn = turnTo(x, z);
        }
        turn = new Quaternion().setFromAxisAngle(normal, (how.twist * Math.PI) / 2).multiply(turn);
    }
    const axes = axesOf(turn);
    let size = part.size;
    if (how.fit) {
        // The two sides along the face take the face's own.
        const broad = (axis: Vector3, own: number): number =>
            Math.abs(axis.dot(normal)) > 0.9
                ? own
                : 2 * (Math.abs(axis.dot(u)) > Math.abs(axis.dot(v)) ? box.half[(face + 1) % 3]! : box.half[(face + 2) % 3]!);
        size = [broad(axes[0], size[0]), broad(axes[1], size[1]), broad(axes[2], size[2])];
    }
    const half: Triple = [size[0] / 2, size[1] / 2, size[2] / 2];
    const surface = box.centre.clone().addScaledVector(normal, box.half[face]!);
    const centre = surface.clone().addScaledVector(normal, reachAlong(axes, half, normal));
    const made = (at: Vector3): Part => ({
        ...part,
        size: [tidy(size[0]), tidy(size[1]), tidy(size[2])],
        pos: triple(at),
        turn: quad(turn),
    });
    if (how.fit) return made(centre);
    // What stands on the same face, which it lines up with and has to stay clear of.
    const beside = others.filter((other) =>
        other.boxes.some(
            (body) =>
                Math.abs(body.centre.clone().sub(centre).dot(normal)) <
                reachAlong(axes, half, normal) + reachAlong(body.axes, body.half, normal) - TOUCH,
        ),
    );
    const slides = [u, v].map((direction) => {
        const own = reachAlong(axes, half, direction);
        const span = reachAlong(box.axes, box.half, direction);
        const lines = [0, span - own, own - span, ...linesAlong(beside, direction, own, surface)];
        // The centre plane it is mirrored across: standing on it, or up against its own reflection.
        const world = Math.abs(direction.y) > 0.99 ? 1 : Math.abs(direction.z) > 0.99 ? 2 : 0;
        if (world > 0) {
            const plane = -surface.getComponent(world) / direction.getComponent(world);
            lines.push(plane, plane - own, plane + own);
        }
        // At least half of its own side stays against the face.
        const most = Math.max(own, span);
        const wanted = Math.max(-most, Math.min(most, point.clone().sub(surface).dot(direction)));
        const on = lines.filter((line) => Math.abs(line) <= most + 1e-6);
        const first = settle(wanted, on, how.reach, how.step);
        return { all: [first, ...on.filter((line) => Math.abs(line - wanted) <= 3 * own)] };
    });
    const place = (s: number, t: number): Vector3 => centre.clone().addScaledVector(u, s).addScaledVector(v, t);
    const clear = (at: Vector3): boolean => {
        const own = instancesOf(made(at));
        return !own.some((one, i) => own.some((twin, j) => j > i && overlap(one, twin)) || beside.some((other) => overlap(one, other)));
    };
    const [across, along] = slides as [(typeof slides)[number], (typeof slides)[number]];
    const wanted = place(across.all[0]!, along.all[0]!);
    if (clear(wanted)) return made(wanted);
    // Where it would run into something, the nearest place alongside that it does not.
    const spots = across.all.flatMap((s) => along.all.map((t) => place(s, t))).sort((p, q) => p.distanceTo(wanted) - q.distanceTo(wanted));
    return made(spots.find(clear) ?? wanted);
}
const tidy = (v: number): number => Math.round(v * 1e4) / 1e4;

/** Six slabs closing a box round some blocks, less any that would run into something else. */
export function wrap(ship: Ship, around: readonly Instance[], thickness: number, reinforcement: number): Part[] {
    const { min, max } = boundsOf(around);
    const middle = min.clone().add(max).multiplyScalar(0.5);
    const size = max.clone().sub(min);
    const t = thickness;
    const inside = new Set(around.map((i) => i.key));
    const others = layout(ship).filter((i) => !inside.has(i.key));
    // Top and bottom cover the sides, and the ends cover both, so the corners are closed and nothing overlaps.
    const slabs: { normal: Vector3; ahead: Vector3; size: Triple }[] = [];
    for (const side of [1, -1]) {
        slabs.push({ normal: new Vector3(0, 0, side), ahead: WORLD[0], size: [size.x, size.y + 2 * t, t] });
        slabs.push({ normal: new Vector3(0, side, 0), ahead: WORLD[0], size: [size.x, size.z, t] });
        slabs.push({ normal: new Vector3(side, 0, 0), ahead: WORLD[2], size: [size.z + 2 * t, size.y + 2 * t, t] });
    }
    let id = ship.nextId;
    const parts: Part[] = [];
    for (const { normal, ahead, size: slab } of slabs) {
        const out = Math.abs(size.dot(normal)) / 2 + t / 2;
        const part: Part = {
            id: id++,
            kind: "structure",
            name: "Armour",
            pos: triple(middle.clone().addScaledVector(normal, out)),
            turn: quad(turnTo(ahead, normal)),
            size: [tidy(slab[0]), tidy(slab[1]), tidy(slab[2])],
            mirrorY: false,
            mirrorZ: false,
            settings: { reinforcement },
        };
        if (!instancesOf(part).some((own) => others.some((other) => overlap(own, other)))) parts.push(part);
    }
    return parts;
}

/** Rings and spokes an arc is looked at in. */
const RINGS = 14;
const SPOKES = 48;

/** One patch of what a gun can swing to: its corners as directions, and whether the ship is in the way there. */
export interface Patch {
    readonly corners: readonly [Vector3, Vector3, Vector3, Vector3];
    readonly clear: boolean;
}

export interface Field {
    readonly from: Vector3;
    readonly patches: readonly Patch[];
    /** How much of what it swings to is clear, 0 to 1. */
    readonly share: number;
    /** How much of the whole sky round it that is. */
    readonly sky: number;
    /** What is in the way, the worst first. */
    readonly blockers: readonly Part[];
    /** Along the axis it turns about first, where it has to spin to follow anything across. */
    readonly slow: readonly Vector3[];
}

/** Where a gun can point, and what of the ship is in its way. Nothing behind its own face is counted: it cannot dip into its block. */
export function fieldOf(instance: Instance, all: readonly Instance[]): Field | null {
    const { part, axes, aim } = instance;
    const barrels = barrelsOf(part);
    if (!trains(part.kind) || barrels === null) return null;
    const arc = arcOf(part);
    const out = axes[0];
    const from = instance.pos.clone().addScaledVector(out, barrels.out);
    const others = all.filter((other) => other !== instance);
    const side = axes[1];
    const top = new Vector3().crossVectors(aim, side);
    const toward = (off: number, round: number): Vector3 =>
        aim
            .clone()
            .multiplyScalar(Math.cos(off))
            .addScaledVector(side, Math.sin(off) * Math.cos(round))
            .addScaledVector(top, Math.sin(off) * Math.sin(round));
    const patches: Patch[] = [];
    const blocked = new Map<Part, number>();
    let open = 0;
    let whole = 0;
    if (arc > 0)
        for (let i = 0; i < RINGS; i++)
            for (let j = 0; j < SPOKES; j++) {
                const [a, b] = [(arc * i) / RINGS, (arc * (i + 1)) / RINGS];
                const [p, q] = [(2 * Math.PI * j) / SPOKES, (2 * Math.PI * (j + 1)) / SPOKES];
                const direction = toward((a + b) / 2, (p + q) / 2);
                if (direction.dot(out) < 0) continue;
                const ray = { origin: from, direction, at: (d: number, to: Vector3) => to.copy(from).addScaledVector(direction, d) } as Ray;
                const hit = pierce(ray, others)[0];
                const weight = ((Math.cos(a) - Math.cos(b)) * (q - p)) / (4 * Math.PI);
                whole += weight;
                if (hit === undefined) open += weight;
                else blocked.set(hit.instance.part, (blocked.get(hit.instance.part) ?? 0) + weight);
                // Cut off level with the face, where a patch hangs over its edge.
                const level = (way: Vector3): Vector3 => {
                    const under = way.dot(out);
                    return under < 0 ? way.addScaledVector(out, -under).normalize() : way;
                };
                patches.push({
                    corners: [level(toward(a, p)), level(toward(b, p)), level(toward(b, q)), level(toward(a, q))],
                    clear: hit === undefined,
                });
            }
    const axis = isTurret(part) ? [out] : [side, side.clone().negate()];
    return {
        from,
        patches,
        share: whole > 0 ? open / whole : 0,
        sky: open,
        blockers: [...blocked].sort((a, b) => b[1] - a[1]).map(([part]) => part),
        slow: axis.filter((direction) => direction.angleTo(aim) <= arc + 1e-6),
    };
}

/** What a gun turns about first, in words. */
export const orderOf = (part: Part): string =>
    restOf(part) > Math.PI / 4 ? "goes round its face, then tips up from it" : "tips across its face, then along it";
