import {
    BufferAttribute,
    BufferGeometry,
    DirectionalLight,
    DoubleSide,
    GridHelper,
    Group,
    HemisphereLight,
    Mesh,
    MeshBasicMaterial,
    PerspectiveCamera,
    Plane,
    Raycaster,
    Scene,
    Vector2,
    Vector3,
    WebGLRenderer,
    type Ray,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { balance, pushSurface } from "./control";
import { boundsOf, burial, fieldOf, overlap, pierce, reachAlong, seat, snapMove, snapTo, type Cut, type Field, type Hit } from "./geometry";
import {
    barrelsOf,
    instancesOf,
    isPlate,
    layout,
    nameOf,
    reflected,
    triple,
    vec,
    type Box,
    type Instance,
    type Part,
    type Ship,
    type Triple,
} from "./model";
import { colourOf, modelOf, type Model } from "./models";
import { offered, type Offer } from "./starters";
import { AXES, type Store } from "./store";

/**
 * SPIKE: the 3D view on its own canvas, with what is drawn over it on another.
 * It draws only when something has changed, and turns the pointer into edits.
 */

const WORLD = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)] as const;
const AXIS_COLOURS = ["#ff7b72", "#7ee787", "#79b8ff"];
/** How far the pointer goes before a press is a drag, and how near is near enough to a handle or a face's edge, px. */
const DRAG_PX = 5;
const GRAB_PX = 11;
const SNAP_PX = 14;
const LEAST = 0.1;

interface Handle {
    readonly kind: "size" | "move" | "turn";
    readonly axis: number;
    readonly side: number;
    readonly at: Vector3;
    readonly to: Vector3;
    /** The near side of a ring to turn it by. */
    readonly ring?: readonly Vector3[];
}

interface Drag {
    readonly gesture: string;
    move(x: number, y: number, event: { altKey: boolean; shiftKey: boolean }): void;
}

/** A part in hand: where it is comes from the pointer, how it is turned from its face and the keys. */
interface Carry {
    readonly part: Part;
    readonly side: number;
    /** From the part's middle to where it was grabbed. */
    readonly grab: Vector3;
    readonly fresh: boolean;
    twist: number;
    keep: boolean;
    /** Takes the size of the face it is put on: a slab does unless told otherwise, a block when asked. */
    fit: boolean;
    placed: boolean;
}

export type Look = "corner" | "top" | "side" | "front";

export class Engine {
    private readonly renderer: WebGLRenderer;
    private readonly scene = new Scene();
    private readonly camera = new PerspectiveCamera(40, 1, 0.05, 2000);
    private readonly controls: OrbitControls;
    private readonly over: HTMLCanvasElement;
    private readonly ink: CanvasRenderingContext2D;
    private readonly models = new Map<Instance, Model>();
    private readonly caps = new Group();
    private readonly sun = new DirectionalLight("#ffffff", 1.6);
    private readonly arc = new Group();
    private arcOf: { instance: Instance; ship: Ship; field: Field } | null = null;
    private surface: Mesh | null = null;
    private surfaceOf: Ship | null = null;
    private frame = 0;
    private readonly watching: ResizeObserver;
    private readonly unsubscribe: () => void;
    private pressed: { x: number; y: number; button: number; hits: Hit[]; handle: Handle | null; moved: boolean } | null = null;
    private drag: Drag | null = null;
    private carry: Carry | null = null;
    private pointer = { x: -1, y: -1 };
    /** The last click, which another in the same place goes on from. */
    private clicked = { x: -99, y: -99 };
    private under: string | null = null;
    private handleUnder: Handle | null = null;
    private depths: { ship: Ship; depth: Map<number, number> } | null = null;
    private overlapping: { ship: Ship; keys: Set<string> } | null = null;
    private between = new Set<string>();
    private gestures = 0;
    private readonly removers: (() => void)[] = [];

    constructor(
        private readonly host: HTMLElement,
        private readonly store: Store,
    ) {
        this.renderer = new WebGLRenderer({ antialias: true });
        this.renderer.setPixelRatio(window.devicePixelRatio);
        this.renderer.localClippingEnabled = true;
        this.renderer.setClearColor("#10161f");
        const canvas = this.renderer.domElement;
        canvas.setAttribute("aria-label", "The ship in 3D");
        canvas.style.cssText = "position:absolute;inset:0;touch-action:none;outline:none";
        this.over = document.createElement("canvas");
        this.over.style.cssText = "position:absolute;inset:0;pointer-events:none";
        this.ink = this.over.getContext("2d")!;
        host.append(canvas, this.over);

        const grid = new GridHelper(80, 20, "#222e40", "#161e2b");
        grid.rotateX(Math.PI / 2);
        grid.position.z = -12;
        this.scene.add(grid, new HemisphereLight("#dfe9ff", "#2a3240", 1.5), this.camera, this.caps, this.arc);
        this.camera.add(this.sun);
        this.sun.position.set(3, 5, 4);
        this.camera.up.set(0, 0, 1);

        this.listen(canvas, "pointerdown", (event) => this.down(event as PointerEvent));
        this.controls = new OrbitControls(this.camera, canvas);
        this.controls.mouseButtons = { LEFT: 0, MIDDLE: 2, RIGHT: 0 };
        this.controls.zoomToCursor = true;
        this.controls.addEventListener("change", () => this.draw());
        this.listen(window, "pointermove", (event) => this.moved(event as PointerEvent));
        this.listen(window, "pointerup", (event) => this.up(event as PointerEvent));
        this.listen(canvas, "contextmenu", (event) => event.preventDefault());
        // Shift and the wheel work the way of looking: the slice's depth, the layers off, how far it is blown apart.
        this.listen(
            host,
            "wheel",
            (event) => {
                const { deltaY, deltaX, shiftKey } = event as WheelEvent;
                if (!shiftKey) return;
                event.preventDefault();
                event.stopPropagation();
                this.adjust(Math.sign(deltaY || deltaX) * -1);
            },
            { capture: true, passive: false },
        );
        this.watching = new ResizeObserver(() => this.resize());
        this.watching.observe(host);
        this.unsubscribe = store.subscribe(() => this.draw());
        this.look("corner");
        this.resize();
    }

    dispose(): void {
        cancelAnimationFrame(this.frame);
        this.watching.disconnect();
        this.unsubscribe();
        for (const remove of this.removers) remove();
        this.controls.dispose();
        for (const model of this.models.values()) model.dispose();
        this.renderer.dispose();
        this.host.replaceChildren();
    }

    private listen(target: EventTarget, type: string, listener: (event: Event) => void, options?: AddEventListenerOptions): void {
        target.addEventListener(type, listener, options);
        this.removers.push(() => target.removeEventListener(type, listener, options));
    }

    private resize(): void {
        const { clientWidth: w, clientHeight: h } = this.host;
        if (w === 0 || h === 0) return;
        this.renderer.setSize(w, h);
        const ratio = window.devicePixelRatio;
        this.over.width = w * ratio;
        this.over.height = h * ratio;
        this.over.style.width = `${w}px`;
        this.over.style.height = `${h}px`;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.draw();
    }

    draw(): void {
        if (this.frame !== 0) return;
        this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            this.render();
        });
    }

    // --- Looking -------------------------------------------------------------------------------------------------

    look(way: Look): void {
        const { min, max } = this.extent();
        const middle = min.clone().add(max).multiplyScalar(0.5);
        const from = { corner: [1, 1.1, 0.8], top: [0, 0.001, 1], side: [0, 1, 0.001], front: [1, 0, 0.001] }[way] as [
            number,
            number,
            number,
        ];
        // From the port side the bow is on the left; from starboard it is on the right, as the 2D editor has it.
        if (way === "corner" || way === "side") from[1] *= -1;
        const away = Math.max(max.distanceTo(min) * 1.35, 12);
        this.controls.target.copy(middle);
        this.camera.position.copy(middle).addScaledVector(new Vector3(...from).normalize(), away);
        this.controls.update();
        this.draw();
    }

    /** Of a part and its reflections, the one nearest the camera. */
    nearest(part: Part): string {
        const away = (instance: Instance): number => instance.pos.distanceTo(this.camera.position);
        return instancesOf(part).reduce((best, one) => (away(one) < away(best) ? one : best)).key;
    }

    /** The orbit moved onto what is picked, close enough to work on. */
    focus(): void {
        const chosen = this.store.selected();
        if (chosen.length === 0) return this.look("corner");
        const { min, max } = boundsOf(chosen);
        const way = this.camera.position.clone().sub(this.controls.target).normalize();
        this.controls.target.copy(min).add(max).multiplyScalar(0.5);
        this.camera.position.copy(this.controls.target).addScaledVector(way, Math.max(8, max.distanceTo(min) * 2.4));
        this.controls.update();
        this.draw();
    }

    private extent(): { min: Vector3; max: Vector3 } {
        const all = layout(this.store.state.ship);
        return all.length > 0 ? boundsOf(all) : { min: new Vector3(-5, -5, -3), max: new Vector3(5, 5, 3) };
    }

    adjust(by: number): void {
        const { looking } = this.store.state;
        if (looking.view === "slice") this.store.look({ slice: snapTo(looking.slice + by * 0.5, 0.5) });
        if (looking.view === "peel") this.store.look({ peel: Math.max(0, Math.min(this.layers() - 1, looking.peel - by)) });
        if (looking.view === "explode") this.store.look({ explode: Math.max(0, Math.min(3, looking.explode + by * 0.1)) });
    }

    private depth(): Map<number, number> {
        const { ship } = this.store.state;
        if (this.depths?.ship !== ship && (this.depths === null || this.drag === null)) this.depths = { ship, depth: burial(ship) };
        return this.depths!.depth;
    }

    layers(): number {
        return Math.max(0, ...this.depth().values()) + 1;
    }

    /** What the slice takes off: always the camera's side of it, so it never has to be turned round. */
    private cut(): Cut | null {
        const { looking } = this.store.state;
        if (looking.view !== "slice") return null;
        if (looking.axis === "camera") {
            const normal = this.camera.position.clone().sub(this.controls.target).normalize();
            return { normal, at: this.controls.target.dot(normal) + looking.slice };
        }
        const normal = new Vector3(...AXES[looking.axis]);
        if (this.camera.position.dot(normal) < looking.slice) return { normal: normal.negate(), at: -looking.slice };
        return { normal, at: looking.slice };
    }

    private spread(instance: Instance, centre: Vector3): Vector3 {
        const { looking } = this.store.state;
        if (looking.view !== "explode") return new Vector3();
        return instance.pos.clone().sub(centre).multiplyScalar(looking.explode);
    }

    private ghosted(instance: Instance): boolean {
        const { looking } = this.store.state;
        if (instance.key === this.carriedKey()) return false;
        if (looking.view === "through") return instance.part.kind === "structure";
        return looking.view === "lookIn" && this.between.has(instance.key);
    }

    private shown(instance: Instance): boolean {
        const { hiddenParts, hiddenKinds, looking } = this.store.state;
        if (this.carry?.part.id === instance.part.id) return this.carry.placed;
        if (hiddenParts.has(instance.part.id) || hiddenKinds.has(instance.part.kind)) return false;
        return looking.view !== "peel" || (this.depth().get(instance.part.id) ?? 0) >= looking.peel;
    }

    private carriedKey(): string | null {
        return this.carry === null ? null : `${this.carry.part.id}:${this.carry.side}`;
    }

    // --- Picking -------------------------------------------------------------------------------------------------

    private readonly caster = new Raycaster();
    private ray(x: number, y: number): Ray {
        const { clientWidth: w, clientHeight: h } = this.host;
        this.camera.updateMatrixWorld();
        this.caster.setFromCamera(new Vector2((x / w) * 2 - 1, 1 - (y / h) * 2), this.camera);
        return this.caster.ray;
    }

    /** Everything under a point, what is solid before what is seen through, and the nearest first of each. */
    private hits(x: number, y: number, without: number | null = null, everything = false): Hit[] {
        const ray = this.ray(x, y);
        const { ship, looking } = this.store.state;
        const all = layout(ship).filter((i) => i.part.id !== without && (everything || this.shown(i)));
        let hits: Hit[];
        if (looking.view === "explode") {
            const { centre } = balance(layout(ship));
            hits = all
                .flatMap((instance) => {
                    const by = this.spread(instance, centre);
                    const moved = {
                        ...instance,
                        boxes: instance.boxes.map((box): Box => ({ ...box, centre: box.centre.clone().add(by) })),
                    };
                    return pierce(ray, [moved]).map((hit) => ({ ...hit, instance }));
                })
                .sort((a, b) => a.distance - b.distance);
        } else hits = pierce(ray, all, everything ? null : this.cut());
        if (everything) return hits;
        return [...hits.filter((hit) => !this.ghosted(hit.instance)), ...hits.filter((hit) => this.ghosted(hit.instance))];
    }

    private place(at: Vector3): { x: number; y: number; ahead: boolean } {
        const p = at.clone().project(this.camera);
        const { clientWidth: w, clientHeight: h } = this.host;
        return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h, ahead: p.z < 1 };
    }

    /** Metres a pixel is worth at a point. */
    private metres(at: Vector3): number {
        const away = this.camera.position.distanceTo(at);
        return (2 * away * Math.tan((this.camera.fov * Math.PI) / 360)) / this.host.clientHeight;
    }

    private local(event: PointerEvent): { x: number; y: number } {
        const box = this.host.getBoundingClientRect();
        return { x: event.clientX - box.left, y: event.clientY - box.top };
    }

    // --- Handles ------------------------------------------------------------------------------------------------

    private handles(): Handle[] {
        const { selection, looking } = this.store.state;
        const instance = this.store.primary();
        if (instance === null || this.carry !== null || looking.view === "explode") return [];
        const out: Handle[] = [];
        const chosen = this.store.selected();
        const eye = this.camera.position.clone().sub(instance.pos).normalize();
        if (selection.length === 1)
            for (let axis = 0; axis < 3; axis++)
                for (const side of [1, -1]) {
                    if (Math.abs(instance.axes[axis]!.dot(eye)) > 0.985) continue;
                    const at = instance.pos.clone().addScaledVector(instance.axes[axis]!, (side * instance.size[axis]!) / 2);
                    out.push({ kind: "size", axis, side, at, to: at });
                }
        const { min, max } = boundsOf(chosen);
        const middle = min.clone().add(max).multiplyScalar(0.5);
        const px = this.metres(middle);
        for (let axis = 0; axis < 3; axis++) {
            if (Math.abs(WORLD[axis]!.dot(eye)) > 0.985) continue;
            const from = middle.clone().addScaledVector(WORLD[axis]!, max.getComponent(axis) - middle.getComponent(axis) + 16 * px);
            out.push({ kind: "move", axis, side: 1, at: from, to: from.clone().addScaledVector(WORLD[axis]!, 46 * px) });
        }
        // Clear of the arrows' tips, so the two are never grabbed for one another.
        const size = max.clone().sub(min);
        const radius = Math.max(max.distanceTo(min) / 2 + 12 * px, Math.max(size.x, size.y, size.z) / 2 + 80 * px);
        for (let axis = 0; axis < 3; axis++) {
            // Edge on, there is no telling how far round it the pointer has gone.
            if (Math.abs(WORLD[axis]!.dot(eye)) < 0.12) continue;
            const u = WORLD[(axis + 1) % 3]!;
            const v = WORLD[(axis + 2) % 3]!;
            const from = Math.atan2(v.dot(eye), u.dot(eye)) - Math.PI / 2;
            const ring = Array.from({ length: 33 }, (_, k) => {
                const angle = from + (k * Math.PI) / 32;
                return middle
                    .clone()
                    .addScaledVector(u, Math.cos(angle) * radius)
                    .addScaledVector(v, Math.sin(angle) * radius);
            });
            out.push({ kind: "turn", axis, side: 1, at: middle, to: middle, ring });
        }
        return out;
    }

    private handleAt(x: number, y: number): Handle | null {
        let best: Handle | null = null;
        let nearest = GRAB_PX;
        const apartFrom = (from: Vector3, to: Vector3): number => {
            const a = this.place(from);
            const b = this.place(to);
            const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
            const t = length < 1 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / length));
            return Math.hypot(x - a.x - t * (b.x - a.x), y - a.y - t * (b.y - a.y));
        };
        for (const handle of this.handles()) {
            // The rings go round the rest, so they give way to them.
            if (handle.ring !== undefined && best !== null && best.kind !== "turn") break;
            const { ring } = handle;
            const apart =
                ring === undefined
                    ? apartFrom(handle.at, handle.to)
                    : Math.min(...ring.slice(1).map((point, k) => apartFrom(ring[k]!, point))) + 3;
            if (apart < nearest) {
                nearest = apart;
                best = handle;
            }
        }
        return best;
    }

    /** How far along a line the pointer is: where the two pass nearest. */
    private along(x: number, y: number, origin: Vector3, direction: Vector3): number {
        const ray = this.ray(x, y);
        const w = origin.clone().sub(ray.origin);
        const b = direction.dot(ray.direction);
        const bottom = 1 - b * b;
        return bottom < 1e-4 ? 0 : (b * w.dot(ray.direction) - w.dot(direction)) / bottom;
    }

    private onPlane(x: number, y: number, at: Vector3, normal: Vector3): Vector3 | null {
        const plane = new Plane().setFromNormalAndCoplanarPoint(normal, at);
        return this.ray(x, y).intersectPlane(plane, new Vector3());
    }

    private others(ids: ReadonlySet<number>): Instance[] {
        return layout(this.store.state.ship).filter((i) => !ids.has(i.part.id));
    }

    // --- The pointer ---------------------------------------------------------------------------------------------

    private down(event: PointerEvent): void {
        const { x, y } = this.local(event);
        if (this.store.state.stack !== null) this.store.set({ stack: null, hover: null });
        if (this.carry === null) this.store.endGesture();
        if (this.carry !== null) {
            this.controls.enabled = event.button !== 0;
            this.pressed = { x, y, button: event.button, hits: [], handle: null, moved: false };
            return;
        }
        const handle = event.button === 0 ? this.handleAt(x, y) : null;
        const hits = this.hits(x, y);
        // A left press on the ship works on it; anywhere else, or with another button, the camera turns.
        this.controls.enabled = event.button !== 0 || (handle === null && hits.length === 0);
        this.pressed = { x, y, button: event.button, hits, handle, moved: false };
    }

    private moved(event: PointerEvent): void {
        const { x, y } = this.local(event);
        this.pointer = { x, y };
        if (this.carry !== null && (this.pressed === null || this.pressed.button === 0)) {
            this.bring(x, y, event.altKey);
            return;
        }
        const { pressed } = this;
        if (pressed !== null) {
            if (!pressed.moved && Math.hypot(x - pressed.x, y - pressed.y) > DRAG_PX) {
                pressed.moved = true;
                if (pressed.button === 0) this.start(pressed);
            }
            this.drag?.move(x, y, event);
            this.draw();
            return;
        }
        const inside = event.target === this.renderer.domElement;
        this.handleUnder = inside ? this.handleAt(x, y) : null;
        const under = inside && this.handleUnder === null ? (this.hits(x, y)[0]?.instance.key ?? null) : null;
        this.renderer.domElement.style.cursor = this.handleUnder !== null ? "grab" : under !== null ? "pointer" : "";
        this.under = under;
        this.draw();
    }

    private up(event: PointerEvent): void {
        const { pressed } = this;
        this.pressed = null;
        this.controls.enabled = true;
        const { x, y } = this.local(event);
        if (this.carry !== null) {
            const overView = x >= 0 && y >= 0 && x <= this.host.clientWidth && y <= this.host.clientHeight;
            // Let go over the view after a drag, or clicked there: put down. Clicked on the palette: still in hand.
            if (pressed !== null ? pressed.button === 0 : overView) this.drop();
            return;
        }
        if (this.drag !== null) {
            this.drag = null;
            this.store.endGesture();
            this.draw();
            return;
        }
        if (pressed === null || pressed.moved || event.target !== this.renderer.domElement) return;
        if (pressed.button === 2) {
            const hits = this.hits(x, y, null, true);
            if (hits.length > 0) this.store.set({ stack: { x, y, hits } });
            return;
        }
        if (pressed.button !== 0) return;
        // A handle pressed and let go is in the way of a click, not the point of one.
        this.click(x, y, pressed.hits, event.shiftKey);
    }

    /** A click picks what is there; again in the same place, what is behind it, and so on through the ship. */
    private click(x: number, y: number, hits: readonly Hit[], more: boolean): void {
        const { selection } = this.store.state;
        if (more) {
            const key = hits[0]?.instance.key;
            if (key !== undefined) this.store.select(selection.includes(key) ? selection.filter((k) => k !== key) : [...selection, key]);
            return;
        }
        const again = Math.hypot(x - this.clicked.x, y - this.clicked.y) < DRAG_PX;
        this.clicked = { x, y };
        // On from what is solid here to whatever is behind it, shown or not.
        const all = again
            ? [...hits, ...this.hits(x, y, null, true).filter((far) => !hits.some((h) => h.instance.key === far.instance.key))]
            : hits;
        const now = all.findIndex((hit) => hit.instance.key === selection.at(-1));
        const next = again && now >= 0 ? (now + 1) % all.length : 0;
        const hit = all[next];
        this.store.set({
            said:
                hit === undefined || all.length < 2
                    ? ""
                    : again
                      ? `${nameOf(hit.instance.part)}: ${next + 1} of ${all.length} here. Click again for the next one in`
                      : "Click again for what is behind it, or right-click for everything here",
        });
        this.store.select(hit === undefined ? [] : [hit.instance.key]);
    }

    private start(pressed: { x: number; y: number; hits: Hit[]; handle: Handle | null }): void {
        const gesture = `drag${this.gestures++}`;
        const { handle, x, y } = pressed;
        if (handle !== null) {
            const begin = { size: this.sizing, move: this.pushing, turn: this.turning }[handle.kind];
            this.drag = begin.call(this, gesture, handle, x, y);
            return;
        }
        if (this.store.state.looking.view === "explode") {
            this.store.set({ said: "Parts stay put while it is blown apart: use the arrow keys, or another view" });
            return;
        }
        // What was clicked through to is what is dragged, where the drag starts on that same spot.
        const deep = Math.hypot(x - this.clicked.x, y - this.clicked.y) < DRAG_PX * 2 ? this.store.primary() : null;
        const chosen = this.store.state.selection;
        let hit = pressed.hits[0];
        if (deep !== null) hit = this.hits(x, y, null, true).find((h) => h.instance.key === deep.key) ?? hit;
        if (hit === undefined) return;
        const { instance } = hit;
        if (!chosen.includes(instance.key)) this.store.select([instance.key]);
        const cut = this.cut();
        if (this.store.state.selection.length > 1 || cut !== null || deep !== null) {
            this.drag = this.sliding(gesture, hit, cut);
            return;
        }
        const part = reflected(instance.part, instance.side);
        this.carry = {
            part,
            side: instance.side,
            grab: hit.point.clone().sub(instance.pos),
            fresh: false,
            twist: 0,
            keep: true,
            fit: false,
            placed: true,
        };
        this.store.set({ carrying: nameOf(part) });
    }

    private sizing(gesture: string, handle: Handle, x: number, y: number): Drag {
        const instance = this.store.primary()!;
        const { key } = instance;
        const part = reflected(instance.part, instance.side);
        const direction = instance.axes[handle.axis]!.clone().multiplyScalar(handle.side);
        const from = this.along(x, y, handle.at, direction);
        const near = this.others(new Set([part.id]));
        // Standing on a centre plane it is mirrored across, it grows both ways, or it would leave the plane.
        const both =
            (part.mirrorY && part.pos[1] === 0 && Math.abs(direction.y) > 0.9) ||
            (part.mirrorZ && part.pos[2] === 0 && Math.abs(direction.z) > 0.9);
        return {
            gesture,
            move: (px, py, { altKey }) => {
                const { step } = this.store.state;
                const by = this.along(px, py, handle.at, direction) - from;
                const face = handle.at.dot(direction) + by;
                const reach = SNAP_PX * this.metres(handle.at);
                let grown = by;
                let best = reach;
                const half: Triple = [part.size[0] / 2, part.size[1] / 2, part.size[2] / 2];
                for (const other of near) {
                    const box = other.boxes[0]!;
                    const beside = [1, 2].every((k) => {
                        const across = instance.axes[(handle.axis + k) % 3]!;
                        return (
                            Math.abs(box.centre.clone().sub(instance.pos).dot(across)) <
                            half[(handle.axis + k) % 3]! + reachAlong(box.axes, box.half, across) + 1
                        );
                    });
                    if (!beside) continue;
                    const middle = box.centre.dot(direction);
                    const r = reachAlong(box.axes, box.half, direction);
                    for (const line of [middle - r, middle + r])
                        if (Math.abs(line - face) < best) {
                            best = Math.abs(line - face);
                            grown = by + line - face;
                        }
                }
                const even = both || altKey ? 2 : 1;
                const old = part.size[handle.axis]!;
                let size = old + grown * even;
                if (grown === by) size = snapTo(size, step);
                size = Math.round(Math.max(LEAST, size) * 1e4) / 1e4;
                const shift = even === 2 ? 0 : (size - old) / 2;
                this.store.edit(
                    [key],
                    (now) => {
                        const next: [number, number, number] = [...now.size];
                        next[handle.axis] = size;
                        return { ...now, size: next, pos: triple(vec(part.pos).addScaledVector(direction, shift)) };
                    },
                    gesture,
                );
                this.store.set({ said: `${size.toFixed(2)} m` });
            },
        };
    }

    /** What is picked moved by `by`, from where it all was when the drag began. */
    private shift(gesture: string, chosen: readonly Instance[], by: Vector3): void {
        const from = new Map(chosen.map((i) => [i.part.id, i.pos]));
        this.store.edit(
            chosen.map((i) => i.key),
            (part) => ({ ...part, pos: triple(from.get(part.id)!.clone().add(by)) }),
            gesture,
        );
        this.store.set({
            said: `moved ${by
                .toArray()
                .map((v) => v.toFixed(2))
                .join(", ")} m`,
        });
    }

    private pushing(gesture: string, handle: Handle, x: number, y: number): Drag {
        const chosen = this.store.selected();
        const direction = WORLD[handle.axis]!;
        const from = this.along(x, y, handle.at, direction);
        const near = this.others(new Set(chosen.map((i) => i.part.id)));
        return {
            gesture,
            move: (px, py, { altKey }) => {
                const by = direction.clone().multiplyScalar(this.along(px, py, handle.at, direction) - from);
                const reach = altKey ? 0 : SNAP_PX * this.metres(handle.at);
                this.shift(gesture, chosen, snapMove(chosen, by, [direction], near, reach, this.store.state.step));
            },
        };
    }

    /** Turned by a ring, 15° at a time, or freely with Alt. */
    private turning(gesture: string, handle: Handle, x: number, y: number): Drag {
        const axis = WORLD[handle.axis]!;
        const u = WORLD[(handle.axis + 1) % 3]!;
        const v = WORLD[(handle.axis + 2) % 3]!;
        const angleAt = (px: number, py: number): number | null => {
            const at = this.onPlane(px, py, handle.at, axis)?.sub(handle.at);
            return at === undefined ? null : Math.atan2(at.dot(v), at.dot(u));
        };
        let last = angleAt(x, y) ?? 0;
        let wanted = 0;
        let turned = 0;
        return {
            gesture,
            move: (px, py, { altKey }) => {
                const now = angleAt(px, py);
                if (now === null) return;
                // The short way round from the last place, so it can go past half a turn.
                wanted += Math.atan2(Math.sin(now - last), Math.cos(now - last));
                last = now;
                const to = altKey ? wanted : snapTo(wanted, Math.PI / 12);
                if (to !== turned) this.store.turn(axis, to - turned, gesture);
                turned = to;
                this.store.set({ said: `turned ${Math.round((to * 180) / Math.PI)}°` });
            },
        };
    }

    /** Turn what is picked a quarter turn, as seen on the screen. */
    quarter(way: "right" | "up" | "eye", by: number): void {
        this.store.turn(this.toward(way), (by * Math.PI) / 2);
    }

    /** Moved in a plane: the slice's, or the ship's own that faces the camera most. */
    private sliding(gesture: string, hit: Hit, cut: Cut | null): Drag {
        const chosen = this.store.selected();
        const eye = cut?.normal ?? this.camera.position.clone().sub(hit.point).normalize();
        const facing = [...WORLD].sort((a, b) => Math.abs(b.dot(eye)) - Math.abs(a.dot(eye)))[0]!;
        const near = this.others(new Set(chosen.map((i) => i.part.id)));
        return {
            gesture,
            move: (px, py, { altKey }) => {
                const at = this.onPlane(px, py, hit.point, facing);
                if (at === null) return;
                const by = at.sub(hit.point);
                const reach = altKey ? 0 : SNAP_PX * this.metres(hit.point);
                const along = WORLD.filter((axis) => axis !== facing);
                this.shift(gesture, chosen, snapMove(chosen, by, along, near, reach, this.store.state.step));
            },
        };
    }

    // --- A part in hand -------------------------------------------------------------------------------------------

    /** Pick a new part up from the palette. */
    take(offer: Offer): void {
        this.cancel();
        this.store.endGesture();
        // There is no putting a part on a hull that is drawn where it is not.
        if (this.store.state.looking.view === "explode") this.store.view("solid");
        const { ship, mirrorY, mirrorZ } = this.store.state;
        const part = offered(offer, ship.nextId, mirrorY, mirrorZ);
        this.carry = {
            part,
            side: 0,
            grab: new Vector3(),
            fresh: true,
            twist: 0,
            keep: false,
            fit: this.store.state.fit && isPlate(part),
            placed: false,
        };
        this.store.set({
            carrying: nameOf(part),
            selection: [],
            said: "Put it on a face. F fits it to the face, Q and E turn it, W A S D tip it, Alt leaves the hull, Esc drops it",
        });
    }

    private bring(x: number, y: number, free: boolean): void {
        const { carry } = this;
        if (carry === null) return;
        const { clientWidth: w, clientHeight: h } = this.host;
        const gesture = "carry";
        if (x < 0 || y < 0 || x > w || y > h) {
            if (carry.fresh && carry.placed) {
                carry.placed = false;
                this.store.cancelGesture();
            }
            return;
        }
        const { ship, step } = this.store.state;
        const near = this.others(new Set([carry.part.id]));
        const hit = free ? undefined : this.hits(x, y, carry.part.id)[0];
        let part = carry.part;
        if (hit !== undefined) {
            const lean = carry.grab.clone().addScaledVector(hit.normal, -carry.grab.dot(hit.normal));
            const point = carry.fresh ? hit.point : hit.point.clone().sub(lean);
            part = seat(part, { ...hit, point }, near, {
                reach: SNAP_PX * this.metres(hit.point),
                step,
                twist: carry.twist,
                keep: carry.keep,
                fit: carry.fit,
            });
        } else if (near.length === 0) {
            // The first part of a ship is its middle.
            part = { ...part, pos: [0, 0, 0] };
        } else {
            const cut = this.cut();
            const normal = cut?.normal ?? this.camera.position.clone().sub(this.controls.target).normalize();
            const through =
                cut !== null
                    ? cut.normal.clone().multiplyScalar(cut.at)
                    : carry.fresh
                      ? this.controls.target
                      : vec(carry.part.pos).add(carry.grab);
            const at = this.onPlane(x, y, through, normal);
            if (at === null) return;
            at.sub(carry.grab);
            part = { ...part, pos: [snapTo(at.x, step), snapTo(at.y, step), snapTo(at.z, step)] };
        }
        if (carry.fresh) {
            const parts = [...ship.parts.filter((p) => p.id !== part.id), part];
            this.store.change({ ...ship, parts, nextId: part.id + 1 }, gesture);
        } else this.store.edit([`${part.id}:${carry.side}`], () => part, gesture);
        carry.placed = true;
        this.draw();
    }

    private drop(): void {
        const { carry } = this;
        if (carry === null) return;
        this.carry = null;
        this.store.endGesture();
        const instance = this.store.instance(`${carry.part.id}:${carry.side}`);
        if (carry.placed && instance !== null) this.store.select([instance.key]);
        const floating = carry.placed && instance !== null && this.others(new Set([carry.part.id])).length > 0;
        this.store.set({ carrying: null, said: floating && this.clashes().has(instance.key) ? "It overlaps something" : "" });
    }

    cancel(): void {
        if (this.carry !== null || this.drag !== null) this.store.cancelGesture();
        this.carry = null;
        this.drag = null;
        this.store.set({ carrying: null, said: "", stack: null, hover: null });
    }

    /** The ship's own direction nearest to one on the screen. */
    private toward(screen: "right" | "up" | "eye"): Vector3 {
        const own = new Vector3(screen === "right" ? 1 : 0, screen === "up" ? 1 : 0, screen === "eye" ? 1 : 0).applyQuaternion(
            this.camera.quaternion,
        );
        const axis = [...WORLD].sort((a, b) => Math.abs(b.dot(own)) - Math.abs(a.dot(own)))[0]!;
        return axis.clone().multiplyScalar(Math.sign(axis.dot(own)));
    }

    /** A key the page has not dealt with; whether it meant anything here. */
    key(event: KeyboardEvent): boolean {
        const key = event.key.toLowerCase();
        const fine = event.shiftKey;
        const angle = fine ? Math.PI / 12 : Math.PI / 2;
        const turns: Record<string, readonly ["right" | "up" | "eye", number]> = {
            q: ["eye", 1],
            e: ["eye", -1],
            a: ["up", 1],
            d: ["up", -1],
            w: ["right", -1],
            s: ["right", 1],
        };
        if (key === "f" && this.carry !== null) {
            this.carry.fit = !this.carry.fit;
            this.bring(this.pointer.x, this.pointer.y, event.altKey);
            return true;
        }
        const turn = turns[key];
        if (turn !== undefined) {
            const { carry } = this;
            if (carry !== null) {
                if (turn[0] === "eye" && !carry.keep) carry.twist += turn[1];
                else {
                    const shown = this.store.instance(this.carriedKey());
                    const now = shown === null ? carry.part : reflected(shown.part, shown.side);
                    const by = this.toward(turn[0]);
                    const turned = instancesOf({ ...now, mirrorY: false, mirrorZ: false })[0]!.turn.clone();
                    turned.premultiply(turned.clone().setFromAxisAngle(by, turn[1] * angle)).normalize();
                    this.carry = {
                        ...carry,
                        part: { ...carry.part, turn: [turned.x, turned.y, turned.z, turned.w] },
                        keep: true,
                        twist: 0,
                    };
                }
                this.bring(this.pointer.x, this.pointer.y, event.altKey);
            } else this.store.turn(this.toward(turn[0]), turn[1] * angle);
            return true;
        }
        const nudges: Record<string, readonly ["right" | "up" | "eye", number]> = {
            arrowright: ["right", 1],
            arrowleft: ["right", -1],
            arrowup: ["up", 1],
            arrowdown: ["up", -1],
            pageup: ["eye", -1],
            pagedown: ["eye", 1],
        };
        const nudge = nudges[key];
        if (nudge !== undefined && this.store.selected().length > 0) {
            const by = this.toward(nudge[0]).multiplyScalar(nudge[1] * (fine ? 0.1 : this.store.state.step || 0.5));
            this.store.edit(this.store.state.selection, (part) => ({ ...part, pos: triple(vec(part.pos).add(by)) }), "nudge");
            return true;
        }
        return false;
    }

    // --- Drawing ------------------------------------------------------------------------------------------------

    private clashes(): Set<string> {
        const { ship } = this.store.state;
        if (this.overlapping?.ship !== ship) {
            const all = layout(ship);
            const keys = new Set<string>();
            all.forEach((a, i) =>
                all.slice(i + 1).forEach((b) => {
                    if (overlap(a, b)) keys.add(a.key).add(b.key);
                }),
            );
            this.overlapping = { ship, keys };
        }
        return this.overlapping.keys;
    }

    /** What stands between the camera and what is picked, and a little round it, so there is a hole to see in by. */
    private occluders(): Set<string> {
        const out = new Set<string>();
        const instance = this.store.primary();
        if (instance === null || this.store.state.looking.view !== "lookIn") return out;
        const all = layout(this.store.state.ship).filter((i) => i.key !== instance.key);
        const samples = [-1.25, -0.6, 0, 0.6, 1.25];
        const eye = this.camera.position.clone().sub(instance.pos).normalize();
        for (const s of samples)
            for (const t of samples)
                for (const u of [-1, 1]) {
                    const at = instance.pos.clone();
                    [s, t, u].forEach((k, axis) => at.addScaledVector(instance.axes[axis]!, (k * instance.size[axis]!) / 2));
                    const direction = at.clone().sub(this.camera.position);
                    const distance = direction.length();
                    this.caster.ray.origin.copy(this.camera.position);
                    this.caster.ray.direction.copy(direction.normalize());
                    // Only what is wholly in front of its middle, so what stands beside it stays.
                    for (const hit of pierce(this.caster.ray, all))
                        if (hit.distance < distance - 0.05 && hit.instance.pos.clone().sub(instance.pos).dot(eye) > 0)
                            out.add(hit.instance.key);
                }
        return out;
    }

    private render(): void {
        const { ship, looking, push } = this.store.state;
        const all = layout(ship);
        const wanted = new Set(all);
        for (const [instance, model] of this.models)
            if (!wanted.has(instance)) {
                this.scene.remove(model.group);
                model.dispose();
                this.models.delete(instance);
            }
        this.between = this.occluders();
        const cut = this.cut();
        // A hair past it, so a face lying in the slice goes with what is cut away.
        const planes = cut === null ? [] : [new Plane(cut.normal.clone().negate(), cut.at - 0.004)];
        const whole = balance(all);
        for (const instance of all) {
            let model = this.models.get(instance);
            if (model === undefined) {
                model = modelOf(instance);
                this.models.set(instance, model);
                this.scene.add(model.group);
            }
            model.group.visible = this.shown(instance);
            model.group.position.copy(instance.pos).add(this.spread(instance, whole.centre));
            model.show({ ghost: this.ghosted(instance), planes });
        }
        const labels = this.section(all, cut);
        this.arcDrawn(all);
        this.pushDrawn(push, ship, whole.centre);
        this.renderer.render(this.scene, this.camera);
        this.overlay(all, whole.centre, labels, looking.view === "through");
    }

    /** How far from where it turns a gun's arc is drawn: a little past its muzzle. */
    private arcReach(instance: Instance): number {
        return Math.max(...instance.size, (barrelsOf(instance.part)?.length ?? 0) * 1.1) + 1;
    }

    /** Where the picked gun can point: gold where it is clear, red where the ship is in the way. */
    private arcDrawn(all: readonly Instance[]): void {
        const { selection, ship, looking } = this.store.state;
        const instance = selection.length === 1 && this.carry === null && looking.view !== "explode" ? this.store.primary() : null;
        if (this.arcOf?.instance === instance && this.arcOf?.ship === ship) return;
        this.arc.traverse((thing) => {
            if (!(thing instanceof Mesh)) return;
            thing.geometry.dispose();
            (thing.material as MeshBasicMaterial).dispose();
        });
        this.arc.clear();
        this.arcOf = null;
        const field = instance === null ? null : fieldOf(instance, all);
        if (instance === null || field === null) return;
        this.arcOf = { instance, ship, field };
        const far = this.arcReach(instance);
        for (const clear of [true, false]) {
            const points = field.patches
                .filter((patch) => patch.clear === clear)
                .flatMap(({ corners: [a, b, c, d] }) => [a, b, c, a, c, d])
                .flatMap((direction) => direction.clone().multiplyScalar(far).add(field.from).toArray());
            const geometry = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
            const colour = clear ? "#ffd866" : "#ff5c50";
            this.arc.add(
                new Mesh(
                    geometry,
                    new MeshBasicMaterial({
                        color: colour,
                        transparent: true,
                        opacity: clear ? 0.16 : 0.3,
                        side: DoubleSide,
                        depthWrite: false,
                    }),
                ),
            );
        }
    }

    private pushDrawn(push: boolean, ship: Ship, centre: Vector3): void {
        if (!push || (this.surfaceOf !== ship && this.drag === null && this.carry === null)) {
            if (this.surface !== null) {
                this.scene.remove(this.surface);
                this.surface.geometry.dispose();
            }
            this.surface = null;
        }
        if (!push || this.surface !== null) return;
        const { geometry, most } = pushSurface(ship);
        this.surfaceOf = ship;
        geometry.computeVertexNormals();
        this.surface = new Mesh(
            geometry,
            new MeshBasicMaterial({ color: "#ffb347", transparent: true, opacity: 0.13, side: DoubleSide, depthWrite: false }),
        );
        // Its mesh over it gives it a shape: a plain fill is a flat blot.
        const mesh = new MeshBasicMaterial({ color: "#ffd08a", transparent: true, opacity: 0.3, depthWrite: false, wireframe: true });
        this.surface.add(new Mesh(geometry, mesh));
        const { min, max } = this.extent();
        this.surface.scale.setScalar(most > 0 ? (max.distanceTo(min) * 0.42) / most : 1);
        this.surface.position.copy(centre);
        this.surface.renderOrder = 5;
        this.scene.add(this.surface);
    }

    /** The face the slice cuts through every block, and where each one's name goes. */
    private section(all: readonly Instance[], cut: Cut | null): { at: Vector3; text: string; wide: number }[] {
        for (const child of [...this.caps.children]) {
            (child as Mesh).geometry.dispose();
            this.caps.remove(child);
        }
        if (cut === null) return [];
        const labels: { at: Vector3; text: string; wide: number }[] = [];
        for (const instance of all) {
            if (!this.shown(instance)) continue;
            instance.boxes.slice(0, 1).forEach((box) => {
                const points = sliceOf(box, cut);
                if (points.length < 3) return;
                const middle = points.reduce((sum, p) => sum.add(p), new Vector3()).multiplyScalar(1 / points.length);
                const flat = points.flatMap((p, i) => [middle, p, points[(i + 1) % points.length]!]).flatMap((p) => p.toArray());
                const geometry = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(flat), 3));
                this.caps.add(new Mesh(geometry, new MeshBasicMaterial({ color: colourOf(instance.part), side: DoubleSide })));
                const xs = points.map((p) => this.place(p).x);
                labels.push({ at: middle, text: nameOf(instance.part), wide: Math.max(...xs) - Math.min(...xs) });
            });
        }
        return labels;
    }

    private wire(instance: Instance, by: Vector3, colour: string, width: number, dash: number[] = []): void {
        const corner = (k: number): Vector3 => {
            const at = instance.pos.clone().add(by);
            for (let axis = 0; axis < 3; axis++)
                at.addScaledVector(instance.axes[axis]!, ((k >> axis) & 1 ? 0.5 : -0.5) * instance.size[axis]!);
            return at;
        };
        const { ink } = this;
        ink.strokeStyle = colour;
        ink.lineWidth = width;
        ink.setLineDash(dash);
        ink.beginPath();
        for (let k = 0; k < 8; k++)
            for (let axis = 0; axis < 3; axis++) {
                if ((k >> axis) & 1) continue;
                const a = this.place(corner(k));
                const b = this.place(corner(k | (1 << axis)));
                if (!a.ahead || !b.ahead) continue;
                ink.moveTo(a.x, a.y);
                ink.lineTo(b.x, b.y);
            }
        ink.stroke();
        ink.setLineDash([]);
    }

    /** What is picked: on a slice, by the face cut through it, with the whole of it only faint. */
    private picked(instance: Instance, by: Vector3): void {
        const cut = this.cut();
        const face = cut === null ? [] : sliceOf(instance.boxes[0]!, cut).map((at) => this.place(at));
        if (face.length < 3) return this.wire(instance, by, "#ffd866", 2);
        this.wire(instance, by, "#ffd86670", 1, [3, 4]);
        const { ink } = this;
        ink.strokeStyle = "#ffd866";
        ink.lineWidth = 3;
        ink.beginPath();
        face.forEach((p, i) => (i === 0 ? ink.moveTo(p.x, p.y) : ink.lineTo(p.x, p.y)));
        ink.closePath();
        ink.stroke();
    }

    private label(text: string, x: number, y: number, colour = "#e6edf5"): void {
        const { ink } = this;
        const wide = ink.measureText(text).width + 8;
        ink.fillStyle = "rgb(11 15 22 / 78%)";
        ink.fillRect(x - wide / 2, y - 8, wide, 16);
        ink.fillStyle = colour;
        ink.fillText(text, x, y + 0.5);
    }

    private overlay(
        all: readonly Instance[],
        centre: Vector3,
        labels: readonly { at: Vector3; text: string; wide: number }[],
        names: boolean,
    ): void {
        const { ink } = this;
        const { selection, hover, ship } = this.store.state;
        const ratio = window.devicePixelRatio;
        ink.setTransform(ratio, 0, 0, ratio, 0, 0);
        ink.clearRect(0, 0, this.host.clientWidth, this.host.clientHeight);
        ink.font = "11px ui-monospace, Menlo, Consolas, monospace";
        ink.textAlign = "center";
        ink.textBaseline = "middle";
        for (const { at, text, wide } of labels) {
            const p = this.place(at);
            if (wide > ink.measureText(text).width + 6) this.label(text, p.x, p.y);
        }
        if (names)
            for (const instance of all) {
                if (this.ghosted(instance) || !this.shown(instance)) continue;
                const p = this.place(instance.pos);
                const wide = Math.max(...instance.size) / this.metres(instance.pos);
                if (wide > ink.measureText(nameOf(instance.part)).width + 6) this.label(nameOf(instance.part), p.x, p.y, "#c8d3e0");
            }
        const clashes = this.clashes();
        const chosen = new Set(this.store.selected().map((i) => i.part.id));
        for (const instance of all) {
            const by = this.spread(instance, centre);
            const carried = this.carry?.part.id === instance.part.id;
            if (clashes.has(instance.key) && (carried || this.shown(instance))) this.wire(instance, by, "#ff5c50", 1.5);
            else if (carried) this.wire(instance, by, "#7fd6a0", 1.5);
            if (selection.includes(instance.key)) this.picked(instance, by);
            else if (chosen.has(instance.part.id)) this.wire(instance, by, "#ffd86680", 1, [4, 4]);
            if (hover === instance.key || (this.under === instance.key && !selection.includes(instance.key) && this.carry === null))
                this.wire(instance, by, "#ffffff", 1.2);
        }
        if (this.arcOf !== null) {
            const { field, instance } = this.arcOf;
            for (const direction of field.slow) {
                const p = this.place(field.from.clone().addScaledVector(direction, this.arcReach(instance)));
                if (!p.ahead) continue;
                ink.fillStyle = "#ff9df5";
                ink.beginPath();
                ink.arc(p.x, p.y, 4, 0, Math.PI * 2);
                ink.fill();
                this.label("tracks badly", p.x, p.y - 14, "#ff9df5");
            }
        }
        for (const handle of this.handles()) {
            const a = this.place(handle.at);
            const b = this.place(handle.to);
            if (!a.ahead || !b.ahead) continue;
            const { ring } = handle;
            const lit =
                this.handleUnder?.kind === handle.kind && this.handleUnder.axis === handle.axis && this.handleUnder.side === handle.side;
            const colour = handle.kind !== "size" ? AXIS_COLOURS[handle.axis]! : "#ffd866";
            ink.fillStyle = lit ? "#ffffff" : colour;
            ink.strokeStyle = lit ? "#ffffff" : colour;
            if (ring !== undefined) {
                ink.lineWidth = lit ? 4 : 2;
                ink.beginPath();
                ring.map((point) => this.place(point)).forEach((p, k) => (k === 0 ? ink.moveTo(p.x, p.y) : ink.lineTo(p.x, p.y)));
                ink.stroke();
            } else if (handle.kind === "size") {
                ink.fillRect(a.x - 4.5, a.y - 4.5, 9, 9);
                ink.strokeStyle = "#0b0f16";
                ink.lineWidth = 1;
                ink.strokeRect(a.x - 4.5, a.y - 4.5, 9, 9);
            } else {
                const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
                const ux = (b.x - a.x) / long;
                const uy = (b.y - a.y) / long;
                ink.lineWidth = 3;
                ink.beginPath();
                ink.moveTo(a.x, a.y);
                ink.lineTo(b.x - ux * 8, b.y - uy * 8);
                ink.stroke();
                ink.beginPath();
                ink.moveTo(b.x, b.y);
                ink.lineTo(b.x - ux * 11 - uy * 6, b.y - uy * 11 + ux * 6);
                ink.lineTo(b.x - ux * 11 + uy * 6, b.y - uy * 11 - ux * 6);
                ink.fill();
            }
        }
        if (all.length > 0) {
            const p = this.place(centre);
            ink.strokeStyle = "#ffffff";
            ink.lineWidth = 1.5;
            ink.beginPath();
            ink.arc(p.x, p.y, 6, 0, Math.PI * 2);
            ink.moveTo(p.x - 9, p.y);
            ink.lineTo(p.x + 9, p.y);
            ink.moveTo(p.x, p.y - 9);
            ink.lineTo(p.x, p.y + 9);
            ink.stroke();
        }
        const { min, max } = this.extent();
        const bow = this.place(new Vector3(max.x + 3, 0, (min.z + max.z) / 2));
        if (bow.ahead) this.label("bow ▸", bow.x, bow.y, "#8fa2b8");
        const pointed = this.under === null || this.carry !== null ? null : this.store.instance(this.under);
        if (pointed !== null && ship.parts.includes(pointed.part)) this.label(nameOf(pointed.part), this.pointer.x, this.pointer.y - 20);
    }

    /** Where a part's middle, or one of its faces, is on the page: what a script drives the view by. */
    screenOf(key: string, face?: readonly [number, number, number]): { x: number; y: number } | null {
        const instance = this.store.instance(key);
        if (instance === null) return null;
        const at = instance.pos.clone();
        face?.forEach((k, axis) =>
            at.setComponent(
                axis,
                at.getComponent(axis) + k * (boundsOf([instance]).max.getComponent(axis) - instance.pos.getComponent(axis)),
            ),
        );
        const p = this.place(at);
        const box = this.host.getBoundingClientRect();
        return { x: p.x + box.left, y: p.y + box.top };
    }

    handlesOnScreen(): { kind: string; axis: number; side: number; x: number; y: number }[] {
        const box = this.host.getBoundingClientRect();
        return this.handles().map((h) => {
            const p = this.place(h.ring !== undefined ? h.ring[6]! : h.kind === "move" ? h.at.clone().lerp(h.to, 0.6) : h.at);
            return { kind: h.kind, axis: h.axis, side: h.side, x: p.x + box.left, y: p.y + box.top };
        });
    }
}

/** The outline a cut makes through a box, in order round it. */
function sliceOf(box: Box, cut: Cut): Vector3[] {
    const corners = Array.from({ length: 8 }, (_, k) => {
        const at = box.centre.clone();
        for (let axis = 0; axis < 3; axis++) at.addScaledVector(box.axes[axis]!, (k >> axis) & 1 ? box.half[axis]! : -box.half[axis]!);
        return at;
    });
    const points: Vector3[] = [];
    for (let k = 0; k < 8; k++)
        for (let axis = 0; axis < 3; axis++) {
            if ((k >> axis) & 1) continue;
            const a = corners[k]!;
            const b = corners[k | (1 << axis)]!;
            const p = a.dot(cut.normal) - cut.at;
            const q = b.dot(cut.normal) - cut.at;
            if (p < -1e-6 !== q < -1e-6) points.push(a.clone().lerp(b, p / (p - q)));
        }
    if (points.length < 3) return [];
    const middle = points.reduce((sum, p) => sum.add(p), new Vector3()).multiplyScalar(1 / points.length);
    const u = points[0]!.clone().sub(middle).normalize();
    const v = new Vector3().crossVectors(cut.normal, u);
    const angle = (p: Vector3): number => Math.atan2(p.clone().sub(middle).dot(v), p.clone().sub(middle).dot(u));
    return points.sort((a, b) => angle(a) - angle(b));
}
