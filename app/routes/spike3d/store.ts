import { Quaternion, Vector3 } from "three";
import type { ShipModuleKind } from "~/sim/index";
import { boundsOf, burial, reachAlong, wrap, type Hit } from "./geometry";
import { instancesOf, layout, quad, quat, reflected, triple, updated, vec, type Instance, type Part, type Ship } from "./model";

/** SPIKE: the design being edited, its history, what is picked, and how it is being looked at. No DOM. */

export const VIEWS = ["solid", "through", "slice", "peel", "explode", "lookIn"] as const;
export type View = (typeof VIEWS)[number];
export type Axis = "x" | "y" | "z" | "camera";

export interface Looking {
    readonly view: View;
    readonly axis: Axis;
    /** Where the slice is along its axis, m; from the orbit's middle for one facing the camera. */
    readonly slice: number;
    /** How many layers are off. */
    readonly peel: number;
    readonly explode: number;
}

export interface State {
    readonly ship: Ship;
    /** Keys of the instances picked, the last of them the one the panel shows. */
    readonly selection: readonly string[];
    /** Lit up from the list or the stack menu. */
    readonly hover: string | null;
    readonly looking: Looking;
    readonly mirrorY: boolean;
    readonly mirrorZ: boolean;
    readonly fit: boolean;
    readonly step: number;
    readonly hiddenParts: ReadonlySet<number>;
    readonly hiddenKinds: ReadonlySet<ShipModuleKind>;
    readonly push: boolean;
    /** Everything under a right click, nearest first, and where it was. */
    readonly stack: { readonly x: number; readonly y: number; readonly hits: readonly Hit[] } | null;
    /** A part in hand: from the palette, or being dragged. */
    readonly carrying: string | null;
    readonly said: string;
    readonly undo: number;
    readonly redo: number;
}

const KEPT = "spike3d.ship";

export function keptShip(): Ship | null {
    try {
        const ship = JSON.parse(localStorage.getItem(KEPT) ?? "null") as Ship | null;
        return ship !== null && Array.isArray(ship.parts) ? updated(ship) : null;
    } catch {
        return null;
    }
}

export class Store {
    state: State;
    private readonly listeners = new Set<() => void>();
    private past: Ship[] = [];
    private future: Ship[] = [];
    /** The edit under way, whose steps are one undo. */
    private gesture: string | null = null;

    constructor(ship: Ship) {
        this.state = {
            ship,
            selection: [],
            hover: null,
            looking: { view: "solid", axis: "y", slice: 0, peel: 1, explode: 1 },
            mirrorY: true,
            mirrorZ: false,
            fit: true,
            step: 0.5,
            hiddenParts: new Set(),
            hiddenKinds: new Set(),
            push: false,
            stack: null,
            carrying: null,
            said: "",
            undo: 0,
            redo: 0,
        };
    }

    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };
    readonly get = (): State => this.state;

    set(change: Partial<State>): void {
        this.state = { ...this.state, ...change };
        for (const listener of this.listeners) listener();
    }

    /** A new version of the ship; steps of one gesture undo together. */
    change(ship: Ship, gesture: string | null = null): void {
        if (ship === this.state.ship) return;
        if (gesture === null || gesture !== this.gesture) this.past.push(this.state.ship);
        this.gesture = gesture;
        this.future = [];
        this.show(ship);
    }

    endGesture(): void {
        this.gesture = null;
    }

    /** Back to before the gesture under way, as though it had not begun. */
    cancelGesture(): void {
        if (this.gesture === null) return;
        this.gesture = null;
        const before = this.past.pop();
        if (before !== undefined) this.show(before);
    }

    private show(ship: Ship): void {
        const known = new Set(ship.parts.map((part) => String(part.id)));
        const selection = this.state.selection.filter((key) => known.has(key.split(":")[0]!));
        this.set({ ship, selection, undo: this.past.length, redo: this.future.length });
        try {
            localStorage.setItem(KEPT, JSON.stringify(ship));
        } catch {
            // Nowhere to keep it: the design lasts as long as the page.
        }
    }

    undo(): void {
        this.gesture = null;
        const ship = this.past.pop();
        if (ship === undefined) return;
        this.future.push(this.state.ship);
        this.show(ship);
    }

    redo(): void {
        this.gesture = null;
        const ship = this.future.pop();
        if (ship === undefined) return;
        this.past.push(this.state.ship);
        this.show(ship);
    }

    load(ship: Ship): void {
        this.set({ selection: [], hiddenParts: new Set(), hiddenKinds: new Set(), hover: null, stack: null });
        this.change(ship);
    }

    instance(key: string | null | undefined): Instance | null {
        if (key === null || key === undefined) return null;
        const [id, side] = key.split(":").map(Number);
        const part = this.state.ship.parts.find((p) => p.id === id);
        if (part === undefined) return null;
        const list = instancesOf(part);
        return list.find((i) => i.side === side) ?? list[0]!;
    }

    primary(): Instance | null {
        return this.instance(this.state.selection.at(-1));
    }

    selected(): Instance[] {
        return this.state.selection.map((key) => this.instance(key)).filter((i) => i !== null);
    }

    /** Pick these, and bring the last of them into view where the way of looking hides it. */
    select(keys: readonly string[], reveal = false): void {
        if (this.state.carrying === null) this.gesture = null;
        this.set({ selection: keys, stack: null });
        if (reveal) this.reveal();
    }

    reveal(): void {
        const instance = this.primary();
        if (instance === null) return;
        const { looking, hiddenParts, hiddenKinds, ship } = this.state;
        const { id, kind } = instance.part;
        if (hiddenParts.has(id)) this.set({ hiddenParts: new Set([...hiddenParts].filter((other) => other !== id)) });
        if (hiddenKinds.has(kind)) this.set({ hiddenKinds: new Set([...hiddenKinds].filter((other) => other !== kind)) });
        if (looking.view === "peel") this.look({ peel: burial(ship).get(id) ?? 0 });
        if (looking.view === "slice" && looking.axis !== "camera") {
            const axis = new Vector3(...AXES[looking.axis]);
            const middle = instance.pos.dot(axis);
            const reach = reachAlong(instance.axes, [instance.size[0] / 2, instance.size[1] / 2, instance.size[2] / 2], axis);
            if (Math.abs(looking.slice - middle) > reach * 0.9) this.look({ slice: middle });
        }
    }

    look(change: Partial<Looking>): void {
        this.set({ looking: { ...this.state.looking, ...change } });
    }

    view(view: View): void {
        this.look({ view });
        this.reveal();
    }

    /** Change some parts as they stand where they were picked: a reflection's change is reflected back. */
    edit(keys: readonly string[], change: (part: Part) => Part, gesture: string | null = null): void {
        const { ship } = this.state;
        const sides = new Map(keys.map((key) => key.split(":").map(Number) as [number, number]));
        const parts = ship.parts.map((part) => {
            const side = sides.get(part.id);
            return side === undefined ? part : reflected(change(reflected(part, side)), side);
        });
        this.change({ ...ship, parts }, gesture);
    }

    remove(): void {
        const ids = new Set(this.selected().map((i) => i.part.id));
        if (ids.size === 0) return;
        this.change({ ...this.state.ship, parts: this.state.ship.parts.filter((part) => !ids.has(part.id)) });
    }

    duplicate(): void {
        const { ship } = this.state;
        const chosen = [...new Set(this.selected().map((i) => i.part))];
        if (chosen.length === 0) return;
        let id = ship.nextId;
        // Aft of what it copies, clear of it: along the one way nothing is mirrored.
        const { min, max } = boundsOf(chosen.map((part) => instancesOf(part)[0]!));
        const back = max.x - min.x + 0.5;
        const copies = chosen.map((part): Part => ({ ...part, id: id++, pos: [part.pos[0] - back, part.pos[1], part.pos[2]] }));
        this.change({ ...ship, parts: [...ship.parts, ...copies], nextId: id });
        this.select(copies.map((part) => `${part.id}:0`));
    }

    /** Turn what is picked about the middle of it, keeping it against whatever it was flat on. */
    turn(axis: Vector3, radians: number, gesture: string | null = null): void {
        const chosen = this.selected();
        if (chosen.length === 0) return;
        const middle = chosen.reduce((sum, i) => sum.add(i.pos), new Vector3()).multiplyScalar(1 / chosen.length);
        const by = new Quaternion().setFromAxisAngle(axis, radians);
        const kept = chosen.length === 1 ? this.against(chosen[0]!) : null;
        this.edit(
            this.state.selection,
            (part) => {
                const pos = vec(part.pos).sub(middle).applyQuaternion(by).add(middle);
                const turned = { ...part, pos: triple(pos), turn: quad(by.clone().multiply(quat(part.turn)).normalize()) };
                if (kept === null) return turned;
                const half = [part.size[0] / 2, part.size[1] / 2, part.size[2] / 2] as const;
                const before = reachAlong(chosen[0]!.axes, half, kept);
                const after = reachAlong(instancesOf({ ...turned, mirrorY: false, mirrorZ: false })[0]!.axes, half, kept);
                return { ...turned, pos: triple(pos.addScaledVector(kept, after - before)) };
            },
            gesture,
        );
    }

    /** A new size one way, still standing on whatever it stands on: only its far side moves. */
    resize(key: string, axis: number, length: number, gesture: string): void {
        const instance = this.instance(key);
        if (instance === null) return;
        const out = this.against(instance);
        const along = out === null ? 0 : out.dot(instance.axes[axis]!);
        const shift = out !== null && Math.abs(along) > 0.9 ? out.multiplyScalar((length - instance.size[axis]!) / 2) : new Vector3();
        this.edit(
            [key],
            (part) => {
                const size: [number, number, number] = [...part.size];
                size[axis] = length;
                return { ...part, size, pos: triple(vec(part.pos).add(shift)) };
            },
            gesture,
        );
    }

    /** The way out of whatever a block stands flat against, or null where it touches nothing. */
    private against(instance: Instance): Vector3 | null {
        const box = instance.boxes[0]!;
        const on: Vector3[] = [];
        // What was there first is what it was put on.
        const others = layout(this.state.ship)
            .filter((other) => other.part.id !== instance.part.id)
            .sort((a, b) => a.part.id - b.part.id);
        for (const other of others) {
            const hull = other.boxes[0]!;
            for (let k = 0; k < 3; k++)
                for (const side of [1, -1]) {
                    const normal = hull.axes[k]!.clone().multiplyScalar(side);
                    const gap = box.centre.clone().sub(hull.centre).dot(normal) - hull.half[k]! - reachAlong(box.axes, box.half, normal);
                    const beside = [1, 2].every((step) => {
                        const along = hull.axes[(k + step) % 3]!;
                        return (
                            Math.abs(box.centre.clone().sub(hull.centre).dot(along)) <
                            hull.half[(k + step) % 3]! + reachAlong(box.axes, box.half, along) - 0.02
                        );
                    });
                    if (Math.abs(gap) < 0.02 && beside && other.part.id < instance.part.id) on.push(normal);
                }
        }
        // Held from both sides, there is no one way to give.
        const first = on[0];
        return first === undefined || on.some((normal) => normal.dot(first) < -0.9) ? null : first;
    }

    armour(thickness: number, reinforcement: number): void {
        const { ship } = this.state;
        const chosen = this.selected();
        if (chosen.length === 0) return;
        const ids = new Set(chosen.map((i) => i.part.id));
        const slabs = wrap(
            ship,
            layout(ship).filter((i) => ids.has(i.part.id)),
            thickness,
            reinforcement,
        );
        if (slabs.length === 0) return this.set({ said: "No room for armour there" });
        this.change({ ...ship, parts: [...ship.parts, ...slabs], nextId: ship.nextId + slabs.length });
        this.set({ said: `${slabs.length} slabs put round it${slabs.length < 6 ? "; the other sides have something in the way" : ""}` });
    }

    hide(only = false): void {
        const ids = new Set(this.selected().map((i) => i.part.id));
        if (ids.size === 0) return;
        const { ship, hiddenParts } = this.state;
        const hidden = only ? ship.parts.filter((part) => !ids.has(part.id)).map((part) => part.id) : [...hiddenParts, ...ids];
        this.set({ hiddenParts: new Set(hidden), ...(only ? {} : { selection: [] }) });
    }

    showAll(): void {
        this.set({ hiddenParts: new Set(), hiddenKinds: new Set() });
    }
}

export const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const;
