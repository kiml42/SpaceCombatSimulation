import {
    capture,
    compileBlueprint,
    IMPACT_PLUME,
    IMPACT_SHATTER,
    IMPACT_STRAIN,
    NEUTRAL_TEAM,
    Snapshot,
    WAYPOINT_REACH,
    type Blueprint,
    type ImpactLog,
    type ShipView,
} from "../sim/index.js";
import { NO_TARGET, OrderCancelCondition } from "../sim/ships.js";
import { Flashes } from "../render/flashes.js";
import { AutoSpeed, SLOW_VIEW_M, SlowMotion, strikeSoon, targetSpeed, type AutoView } from "./autoSpeed.js";
import {
    ARCS_KEY,
    closeUps,
    draw,
    drawCloseUps,
    comparedWith,
    drawFleetStrips,
    StripCache,
    coverBeyond,
    drawProbeCountdown,
    drawTargetRange,
    fleetStrips,
    nextArcs,
    shipArcs,
    overlayAt,
    overlayTileAt,
    openArea,
    STRIPS_KEY,
    stripsWidth,
    TEAM_SHOTS_KEY,
    viewPoint,
    ALL_PARTS,
    cleanPicture,
    NO_PARTS,
    type Arcs,
    type MotionParts,
} from "../render/canvas2d.js";
import { StripLosses, StripZoom, type Strips } from "../render/fleetStrip.js";
import { PROBE_COMING, type Inset } from "../render/inset.js";
import {
    frameClear,
    jumpAnchors,
    moveAcrossJump,
    moveWithVisibleShips,
    selectionBounds,
    type Bounds,
    withProbe,
    frameOpening,
    type Camera,
    type Covered,
    type JumpAnchor,
} from "../render/camera.js";
import { boxed, clicked, sameDesign, shiftTile, shipViewAt, sideOf, stillThere, toldBy, viewOf, wholeSide } from "../render/picking.js";
import type { Command, Held, Logged, Order } from "../scenarios/commands.js";
import type { Battle } from "../scenarios/types.js";
import { drawPaths, drawPlanning, nextPaths, PATHS_KEY, type Paths } from "../render/planning.js";
import { canRecordClips, CLIP_FPS, ClipRecorder } from "./clip.js";
import { BACKGROUND } from "../render/backdrop.js";
import { Drama } from "../render/drama.js";
import { Rewind, type Resumed } from "../scenarios/rewind.js";
import { BattleEvents, type BattleEvent } from "../scenarios/battleEvents.js";
import { modalOpen } from "./modal.js";
import { viewGestures } from "./viewGestures.js";
import { DEFAULT_LIGHT } from "../render/light.js";
import { flashesIn, lightIn, snapshotIn, toFrame } from "../render/frame.js";
import { eased, SWING_S, swungTo, type Seat, type Swung } from "../render/swing.js";
import { sidesOf, STOCK, teamName, withSides, type Sides } from "../render/teams.js";
import { canvasAt, fromMiddle, layerUnder, worldAt as worldUnder, type LayerView } from "../render/layerView.js";
import { loadView, saveView, type ViewSettings } from "./viewSettings.js";
import { ShipSound, SOUND_KEY } from "./shipSound.js";
import type { SoundParts } from "../render/hearing.js";

/**
 * A battle drawn on a canvas and run on the wall clock: the camera, the
 * flashes, picking a ship out, and the keys that go with them. The page
 * decides what battle it is and what else to show.
 *
 * **The wall clock lives here and only here.** The simulation takes a fixed
 * step and has no idea what time it is (DESIGN.md non-negotiable 2); this
 * accumulates real elapsed time and decides how many fixed steps to run for it.
 * That is what lets the same battle run at half speed, at eight times speed, or
 * flat out in a headless test, and come out identical.
 */

/**
 * Cap on steps per frame. A tab left in the background must not try to catch
 * up; twice what the fastest speed asks at 60 Hz, so a slow frame at 16x is
 * made up rather than dropped.
 */
const MAX_STEPS_PER_FRAME = 32;

/** The keys that arm a verb, and the one that stops. */
const VERB_KEYS: Readonly<Record<string, Verb>> = {
    k: "attack",
    d: "defend",
    r: "ram",
    h: "dock",
    g: "scavenge",
    u: "deliver",
    w: "flee",
};
const STOP_KEY = "s";
/** Picks the whole side of the selection, or the first side. */
const SIDE_KEY = "a";
const BOX_COLOUR = "#9fb4cc";

/** The ship drawn as a body, or null. */
function viewByBody(view: Snapshot, body: number): ShipView | null {
    for (let i = 0; i < view.shipCount; i++) if (view.ships[i]!.body === body) return view.ships[i]!;
    return null;
}

/** The longest a double-click takes, ms. */
const DOUBLE_CLICK_MS = 500;

/** What framing a selection takes in: each picked ship, and what each is fighting, escorting, scavenging, docking with or keeping clear of. */
function pickedBounds(view: Snapshot, picked: readonly number[]): Bounds | null {
    let out: Bounds | null = null;
    for (const ship of picked) {
        const bounds = selectionBounds(view, viewOf(view, ship)?.body ?? -1);
        if (bounds === null) continue;
        out =
            out === null
                ? { ...bounds }
                : {
                      minX: Math.min(out.minX, bounds.minX),
                      minY: Math.min(out.minY, bounds.minY),
                      maxX: Math.max(out.maxX, bounds.maxX),
                      maxY: Math.max(out.maxY, bounds.maxY),
                  };
    }
    return out;
}

/** How long the frame rate is counted over before it is read again. */
const FPS_WINDOW_MS = 500;

/** What a battle view draws besides the battle, set from its page's menu or by key. */
export type Look = Pick<ViewSettings, "arcs" | "teamShots" | "strips"> & {
    paths: Paths;
    parts: MotionParts;
    drama: boolean;
    closeUps: number;
    /** Whether the picked ship's hull is heard (`M`); kept for every page alike. */
    sound: boolean;
    /** Which of its sounds are, to get each right on its own. */
    soundParts: SoundParts;
};

export interface BattleView {
    /**
     * Show this battle from its start, running or held, and if `rewindable`,
     * able to be wound back and given `orders`, as a link carries them. A
     * step is `advance` where something else steps the battle, as a match
     * scoring it does. Wherever `pin` says to as it is wound on, it can always
     * be wound back to exactly there (`pinned`). It goes on `from` where it
     * was saved, if it was.
     */
    show(
        battle: Battle,
        running: boolean,
        rewindable?: boolean,
        orders?: readonly Logged[],
        advance?: () => void,
        pin?: (battle: Battle) => boolean,
        from?: Resumed,
    ): void;
    /** The battle on show, which winding back replaces. */
    readonly battle: Battle | null;
    /** Its sides' colours and names, from their liveries. */
    readonly sides: Sides;
    /** Steps taken, and the furthest reached. */
    readonly at: number;
    readonly reached: number;
    /** The battle as it stood at the start, if it can be wound back: only to be read. */
    readonly start: Battle | null;
    /** The battle as it stood at each step pinned, oldest first: only to be read. */
    readonly pinned: readonly { readonly step: number; readonly battle: Battle }[];
    /** Go to the checkpoint nearest a step, or the furthest reached, if the battle can be wound back. */
    seek(step: number): void;
    /**
     * Record `seconds` of video of the battle alone, running it at its speed, from `back` s of battle before now
     * where it can be wound back: the clip once done, or null where none can be recorded now.
     */
    recordClip(seconds: number, back?: number): Promise<Blob> | null;
    /** Whether a clip is being recorded. */
    readonly recording: boolean;
    setRunning(running: boolean): void;
    readonly running: boolean;
    /** Hold the battle and take one step. */
    step(): void;
    /** A fixed speed, or "auto" for Auto speed to pick it (`autoSpeed.ts`). */
    setSpeed(speed: number | "auto"): void;
    /** The speed the battle runs at: the one set, or the one Auto has picked. */
    readonly speed: number;
    /** Frame the picked ships and what they are about, or everything if none are, and keep it framed. */
    fit(): void;
    /** Remember this page's arcs and shot colours between visits, leaving the speed to the page; `defaults` for a page with none kept. */
    keepView(page: string, defaults?: ViewSettings): void;
    /** What the view draws besides the battle: the arcs, the shots' colours and the fleet strips. */
    readonly look: Look;
    setLook(next: Partial<Look>): void;
    /** Stop the clock and let go of the window, for a page that takes the view away. */
    dispose(): void;
    readonly camera: Readonly<Camera>;
    /** Frames drawn a second, over about the last half second. */
    readonly fps: number;
    /**
     * Let the viewer give orders: right-click, a verb armed from the keys or
     * `arm`, Shift to add to the queue, Stop. Only on a battle that can be
     * wound back, since orders are logged where rewinds are kept. With `side`,
     * only that side's ships take them; with false, none do.
     */
    allowOrders(side?: number | false): void;
    /** The side of the ships told, if one side and one that may be given orders, and orders are taken; else null. */
    orderSide(shown: Snapshot): number | null;
    /** Have `watcher` follow every battle shown from now, through rewinds; null for nothing. */
    watch(watcher: Watcher | null): void;
    /** The ships picked out, by the simulation's index, the first leading. */
    readonly picked: readonly number[];
    /** The ships orders go to: those picked, or the player's own (`playAs`) while what is picked can take none. */
    readonly told: readonly number[];
    /** Pick out these ships, by the simulation's index, and frame them. */
    pick(ships: readonly number[]): void;
    /** Keep these ships framed too, by the simulation's index, while the view frames what is picked. */
    include(ships: readonly number[]): void;
    /** Open the view out no faster than the player (`playAs`) comes to see, `metres` round their ship so far; null once they see everything. */
    openTo(metres: number | null): void;
    /** Frame these ships, by the simulation's index, while none is picked, rather than everything. */
    frameOn(ships: readonly number[]): void;
    /**
     * The ship the player is, or null where they are none in particular: picked whenever nothing else is, told what
     * is ordered while only another side's ship or a wreck is picked, and what the fleet strips compare every other with.
     */
    playAs(ship: number | null): void;
    /** List the wrecks there are to salvage in the fleet strips, across from the ships of side `team`; null for none. */
    listWrecksFor(team: number | null): void;
    /** How many tiles each side has in the fleet strips before its ships share them; undefined for the usual. */
    setStripTiles(most: number | undefined): void;
    /** Frame ships clear of what the page has laid over the view, CSS pixels in from each edge. */
    setCovered(by: Covered): void;
    /** Keep close-ups clear of this much of the bottom of the view, CSS pixels, where the orders are laid over it. */
    setOrdersHeight(height: number): void;
    /** Where a point of the world is on the canvas as drawn, CSS pixels from its top left, and how many of those a metre is. */
    placeOf(x: number, y: number): { left: number; top: number; scale: number };
    /**
     * Pick out and frame these ships as the page's suggestion rather than the
     * viewer's pick: Escape leaves it to the page. Gone once the viewer picks anything.
     */
    offer(ships: readonly number[]): void;
    /** What has decided the battle so far, oldest first, up to the furthest step reached (`scenarios/battleEvents.ts`). */
    readonly events: readonly BattleEvent[];
    /** The verb the next click on a ship gives, or null. */
    readonly armed: Verb | null;
    /** Arm a verb, or with null, disarm; an attack finishing on `cancelOn`. */
    arm(verb: Verb | null, cancelOn?: OrderCancelCondition): void;
    /** How far off and how fast every attack, defence and ram given holds, however given; empty for doctrine's. */
    held: Held;
    /** The same as setting `held`, for a caller that may not assign to the view, as a React prop. */
    hold(next: Held): void;
    /** Give the armed verb, if its target is optional, with none: for doctrine to choose where. */
    nearest(append: boolean): void;
    /** Give a command to the battle now, logged. */
    issue(command: Command): void;
    /**
     * Have a click on a ship asked first whether it picks part of it, at the
     * world point it fell, through a close-up if it was in one; true takes the
     * click. Null to stop.
     */
    pickPart(handler: ((ship: ShipView, x: number, y: number) => boolean) | null): void;
    /** Outline these modules of this ship, by the simulation's index for it, or with null nothing. */
    mark(marked: { readonly ship: number; readonly modules: readonly number[] } | null): void;
    /** Every command given, for a link to carry. */
    readonly orders: readonly Logged[];
    /** Where a ship was last drawn, CSS pixels from the canvas's top left, or null. */
    screenOf(ship: number): { x: number; y: number } | null;
    /**
     * Make the next press on the view put a new ship built to `blueprint` into
     * the battle for `team`, asked as it is let go: where it is pressed, moving
     * as far in `PLACE_SECONDS` as it is dragged, and facing that way. Escape or
     * null gives it up. `ended` is told once it is placed or given up, not when
     * another takes its place. Only on a battle that can take orders, as it is
     * logged as one.
     */
    place(placing: { blueprint: Blueprint; team: () => number; ended?: () => void } | null): void;
    readonly placing: boolean;
    /** What is flashing in the battle as last drawn. */
    readonly flashes: Flashes;
    /**
     * Swing the view round to show the battle as `seat` has it, at once if `now`, or back to its own camera with
     * null; done once it is there. What is drawn over the battle for the player goes meanwhile. The clicks and
     * `camera` are still the view's own, so whatever is swung to should cover it.
     */
    swing(seat: Seat | null, now?: boolean): Promise<void>;
}

/** Whether the viewer has asked for no needless movement. */
function stillView(): boolean {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The ring and line a ship being placed is drawn as. */
const PLACE_COLOUR = "#e9c05f";

/** How many seconds of travel a drag placing a new ship gives it. */
export const PLACE_SECONDS = 10;

/**
 * Something that follows a battle step by step, as a decision rule does, and
 * goes back with it: told every step the view takes or re-simulates, its
 * state kept with each checkpoint and given back when one is gone back to.
 */
export interface Watcher {
    observe(battle: Battle): void;
    save(): unknown;
    /** Back to what `save` gave, or with undefined, to how it began. */
    restore(saved: unknown): void;
}

/** What a checkpoint keeps of the view's own. */
interface Kept {
    readonly flashes: Flashes;
    readonly watched: unknown;
}

/** How near a companion adrift a right-click counts as on it, m. */
const ADRIFT_REACH = 2;

/** What a click on a ship can be armed to tell the selection. */
export type Verb = "attack" | "defend" | "waypoint" | "ram" | "dock" | "scavenge" | "deliver" | "flee";

/** Verbs given to a friend rather than against an enemy. */
const FRIENDLY: ReadonlySet<Verb> = new Set(["defend", "dock", "deliver"]);
/** Verbs given to a ship of either side. */
const EITHER: ReadonlySet<Verb> = new Set(["waypoint", "scavenge", "flee"]);
/** Verbs that can be given with no target, for doctrine to choose one. */
export const ANYWHERE: ReadonlySet<Verb> = new Set(["dock", "scavenge", "deliver", "flee"]);

/**
 * `stepped` is told after every step, for whatever is judging the battle;
 * `drawn` after every frame, with what was drawn; `runningChanged` whenever
 * it starts or stops; `rewound` when it is wound back, with the copy of the
 * battle it goes on with, whose steps up to there `stepped` is not told of.
 */
export function battleView(
    canvas: HTMLCanvasElement,
    stepped: (battle: Battle) => void,
    drawn: (view: Snapshot) => void,
    runningChanged: (running: boolean) => void,
    rewound: (battle: Battle) => void = () => {},
    /** Whether it answers the keyboard; not for a battle only to be looked at. */
    keys = true,
): BattleView {
    const ctx = canvas.getContext("2d");
    if (ctx === null) throw new Error("no 2d context");

    let battle: Battle | null = null;
    /** Its sides' colours, from their liveries. */
    let sides: Sides = STOCK;
    let advance: (() => void) | null = null;
    let rewind: Rewind<Kept> | null = null;
    let watcher: Watcher | null = null;
    /** A side's name, or a ship's after it, as the events say them. */
    const nameIn = (team: number, ship: number): string => {
        const side = teamName(team, sides) || "Neutral";
        return ship < 0 || battle === null ? side : `${side} ${battle.ships.nameOf(ship)}`;
    };
    let events = new BattleEvents(nameIn);
    /** The one side that takes orders, or null for any. */
    let ownSide: number | null = null;
    const told = (shown: Snapshot): readonly number[] => toldBy(shown, picked, you, ownSide);
    const orderSide = (shown: Snapshot): number | null => {
        if (!ordersAllowed) return null;
        const side = sideOf(shown, told(shown));
        return side !== null && (ownSide === null || side === ownSide) ? side : null;
    };
    /** A step to go to, taken at the next frame, so dragging a scrub bar re-simulates once a frame at most. */
    let seeking = -1;
    const snapshot = new Snapshot();
    const flashes = new Flashes();
    const sound = new ShipSound(undefined, keys);
    const stripCache = new StripCache();
    /** The ships the battle has lost, whose tiles stay in the strips. */
    let losses = new StripLosses();
    let stripZoom = new StripZoom();
    // The fleet strips, on a canvas of their own over the view: left as drawn between frames, so a tile not due
    // a redraw costs nothing. It takes no input; the view under it does.
    const stripCanvas = document.createElement("canvas");
    stripCanvas.id = "strips";
    stripCanvas.setAttribute("aria-hidden", "true");
    Object.assign(stripCanvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" });
    canvas.style.position = "relative";
    canvas.after(stripCanvas);
    const stripCtx = stripCanvas.getContext("2d");
    if (stripCtx === null) throw new Error("no 2d context");
    const camera: Camera = { x: 0, y: 0, scale: 0.1 };
    /** The leading picked ship's body, as the renderer marks it, worked out each frame. */
    let selected = -1;
    let selectedRadius = 0;
    let picked: number[] = [];
    /** The pick `offer` made, while it is still the pick: the same array, as any other pick is a new one. */
    let offered: number[] | null = null;
    let ordersAllowed = false;
    let partPicker: ((ship: ShipView, x: number, y: number) => boolean) | null = null;
    let markedModules: { readonly ship: number; readonly modules: readonly number[] } | null = null;
    let armed: Verb | null = null;
    let armedCancel = OrderCancelCondition.CompleteDisable;
    let held: Held = {};
    /** A box being dragged out, canvas pixels. */
    let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
    let autoFrame = true;
    /** Whether auto-framing takes in the picked ships, as Fit asks, rather than everything; so does picking, while fitted. */
    let framePicked = false;
    /** What the page has laid over the view, CSS pixels. */
    let covered: Covered = { left: 0, top: 0, right: 0, bottom: 0 };
    let ordersHeight = 0;
    let salvager: number | null = null;
    let stripTiles: number | undefined;
    /** When the view was last moved to where the FTL probe will come, on the wall clock: the rest of that double-click is no click on what is now there. */
    let lookedAtProbe = -Infinity;
    /** Ships framed with the picked ones. */
    let included: readonly number[] = [];
    /** How far round the player's ship the view has opened out (`openTo`). */
    let opening: number | null = null;
    /** Ships framed while none is picked (`frameOn`). */
    let home: readonly number[] = [];
    /** The ship the player is (`playAs`). */
    let you: number | null = null;
    /** Whether the player's own ship is all that is picked, as it is when nothing else is. */
    const isYou = (): boolean => picked.length === 1 && picked[0] === you;
    let framed = false;
    let running = false;
    let speed = 1;
    let auto: AutoSpeed | null = null;
    const slowMotion = new SlowMotion();
    const autoView: AutoView = { x: 0, y: 0, turn: 0, halfWidth: 0, halfHeight: 0 };
    let accumulator = 0;
    let last = 0;
    let lastSimTime = 0;
    /** The battle's time the flashes are aged to. */
    let flashesAt = 0;
    let arcs: Arcs = "threat";
    let teamShots = false;
    /** The view shaken by big blasts on the selected ship (`render/drama.ts`). */
    const drama = new Drama();
    /** How big close-ups are, one of `CLOSE_UP_SCALES`. */
    let closeUpScale = 1;
    /** The camera as the battle is drawn through it at `now` ms: shaken, for a big blast. */
    const shaken = (now: number): Camera => {
        const { x, y } = drama.offset(now);
        return x === 0 && y === 0 ? camera : { ...camera, x: camera.x + x / camera.scale, y: camera.y - y / camera.scale };
    };
    /** Where the view is swung to, or back from, and how far. */
    let seat: Seat | null = null;
    let swungShare = 0;
    let swingingTo = 0;
    let swungDone: (() => void) | null = null;
    /** The view as it is swung now, or null while it is not. */
    const swungNow = (): Swung | null => {
        if (seat === null || swungShare === 0) return null;
        const rect = canvas.getBoundingClientRect();
        const middle = { left: rect.left + rect.width / 2, top: rect.top + rect.height / 2 };
        return swungTo(camera, seat, middle, window.devicePixelRatio || 1, eased(swungShare));
    };
    const stepSwing = (elapsed: number): void => {
        if (swungShare !== swingingTo) {
            const step = elapsed / SWING_S;
            swungShare = swingingTo > swungShare ? Math.min(1, swungShare + step) : Math.max(0, swungShare - step);
        }
        // Told on the frame after, so what it was swung to is on screen.
        else if (swungDone !== null) {
            swungDone();
            swungDone = null;
        }
        stacked.lean(eased(swungShare));
    };
    let strips = true;
    let paths: Paths = "target";
    let parts: MotionParts = ALL_PARTS;
    /** What was last drawn over the view, for a tap to find. */
    let shownStrips: Strips | null = null;
    /** How wide the left strip was last drawn, CSS px. */
    let leftStrip = 0;
    let rightStrip = 0;
    let shownInsets: Inset[] = [];
    /** Where the view's settings are kept, once a page has asked for them to be. */
    let kept: { page: string; settings: ViewSettings } | null = null;
    /** Pixi's canvas, under this one, which draws the battle: this one holds only what is dragged or placed. */
    const stacked = layerUnder(canvas);
    /** A clip being recorded: from what battle time, and how many frames it is to have. */
    let clip: { recorder: ClipRecorder; from: number; frames: number } | null = null;
    /** Stop recording, keeping what was recorded. */
    const endClip = (): void => {
        clip?.recorder.stop();
        clip = null;
    };
    const layer: LayerView = stacked.view;
    const remember = (): void => {
        if (kept === null) return;
        // Over what is kept now, whose speed the page may have changed since.
        kept.settings = {
            ...loadView(kept.page, kept.settings),
            arcs,
            teamShots,
            strips,
            paths,
            parts,
            drama: drama.on,
            closeUps: closeUpScale,
        };
        saveView(kept.page, kept.settings);
    };

    const resize = (): void => {
        const ratio = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const width = Math.round(rect.width * ratio);
        const height = Math.round(rect.height * ratio);
        // Setting either clears the canvas, even to the size it already is.
        for (const each of [canvas, stripCanvas, stacked.canvas]) {
            if (each.width !== width) each.width = width;
            if (each.height !== height) each.height = height;
        }
    };
    const resizing = new ResizeObserver(resize);
    resizing.observe(canvas);
    resize();

    const setRunning = (next: boolean): void => {
        // A clip is of the battle running: pausing ends it.
        if (!next) endClip();
        running = next;
        // Drop whatever time passed while paused, rather than running it off in one burst.
        last = 0;
        runningChanged(running);
    };
    const step = (): void => {
        if (battle === null) return;
        if (advance !== null) advance();
        else if (rewind === null) battle.step();
        else {
            // Ordered after a wind back, the battle goes another way: what it did before is gone.
            events.truncate(rewind.reached);
            rewind.step();
        }
        sound.listen(battle.impacts.log, battle.world.tick * battle.world.dt, battle.world.bodies);
        watcher?.observe(battle);
        events.observe(battle);
        stepped(battle);
    };

    /**
     * World point `x`, `y` as the overlays are found by: on screen, as the 2D view lays the battle out, which in 3D is
     * not where it lands on the deck.
     */
    const overlaid = (x: number, y: number): { sx: number; sy: number } => {
        const p = canvasAt(canvas, camera, x, y);
        return { sx: camera.x + p.px / camera.scale, sy: camera.y - p.py / camera.scale };
    };

    viewGestures(
        canvas,
        camera,
        () => {
            autoFrame = false;
        },
        (x, y, reach, shift, queue) => {
            const { sx, sy } = overlaid(x, y);
            // Shift on a tile adds its ships to the selection, or lets them go.
            const shiftedTile =
                shift && armed === null ? overlayTileAt(shownStrips, shownInsets, camera, canvas.width, canvas.height, sx, sy) : null;
            if (shiftedTile !== null) {
                picked = shiftTile(
                    snapshot,
                    picked,
                    shiftedTile.bodies.flatMap((body) => viewByBody(snapshot, body) ?? []),
                );
                return;
            }
            // A tile or close-up first: it is drawn over whatever is under it. Not
            // with Shift, which adds the ship under the pointer in the battle itself.
            if (performance.now() - lookedAtProbe < DOUBLE_CLICK_MS) return;
            const shown = shift ? -1 : overlayAt(shownStrips, shownInsets, camera, canvas.width, canvas.height, sx, sy);
            if (shown === PROBE_COMING) {
                // Nothing there yet to pick or order: look at where it will come.
                if (snapshot.probe !== null) {
                    lookedAtProbe = performance.now();
                    autoFrame = false;
                    camera.x = snapshot.probe.x;
                    camera.y = snapshot.probe.y;
                    camera.scale = (0.4 * Math.min(canvas.width, canvas.height)) / snapshot.probe.radius;
                }
                return;
            }
            const ship = shown >= 0 ? viewByBody(snapshot, shown) : shipViewAt(snapshot, x, y, reach);
            if (armed !== null && ship !== null) {
                order(armed, ship, queue, armedCancel);
                armed = null;
                return;
            }
            if (partPicker !== null && ship !== null && !shift) {
                const inset = viewPoint(shownInsets, camera, canvas.width, canvas.height, sx, sy);
                const at = inset.x === sx && inset.y === sy ? { x, y } : inset;
                if (partPicker(ship, at.x, at.y)) return;
            }
            // A tile standing for several ships picks them all.
            const tile = shift ? null : overlayTileAt(shownStrips, shownInsets, camera, canvas.width, canvas.height, sx, sy);
            picked =
                tile !== null && tile.count > 1
                    ? tile.bodies.flatMap((body) => viewByBody(snapshot, body)?.ship ?? [])
                    : clicked(snapshot, picked, ship, shift);
            // A close-up clicked asks to see its ship, as Fit does.
            if (shown >= 0 && tile === null && picked.length > 0) {
                autoFrame = true;
                framePicked = true;
            }
        },
        {
            commanded(x, y, reach, queue) {
                // As for a click, a tile or close-up before what it covers.
                const { sx, sy } = overlaid(x, y);
                const shown = overlayAt(shownStrips, shownInsets, camera, canvas.width, canvas.height, sx, sy);
                if (shown === PROBE_COMING) return;
                const ship = shown >= 0 ? viewByBody(snapshot, shown) : shipViewAt(snapshot, x, y, reach);
                const side = orderSide(snapshot);
                // A companion adrift, or on a piece that came away, is nobody's ship, but its own can go for it.
                const adrift = snapshot.ships
                    .slice(0, snapshot.shipCount)
                    .find(
                        ({ ship: i, leap }) =>
                            (leap?.at === "adrift" || leap?.at === "stranded") &&
                            told(snapshot).includes(i!) &&
                            Math.hypot(leap.x - x, leap.y - y) <= Math.max(reach, ADRIFT_REACH),
                    );
                // An armed verb goes to a ship there first: the companion may be on the very piece to be scavenged.
                if (shown < 0 && adrift !== undefined && side !== null && ordersAllowed && (armed === null || ship === null)) {
                    issue({ kind: "order", ships: [adrift.ship!], order: { kind: "recover", target: NO_TARGET }, append: false });
                    armed = null;
                    return;
                }
                if (ship === null || side === null) return;
                // An armed verb first: on a Mac, Ctrl and a click arrive as a right-click.
                if (armed !== null) {
                    order(armed, ship, queue, armedCancel);
                    armed = null;
                    return;
                }
                // An asteroid or a wreck, an enemy with nothing flying it among them, is mined by those with a claw, and gone to by
                // the rest, as is anything else on no side.
                const isEnemy = ship.team !== side && ship.team !== NEUTRAL_TEAM;
                const wreck = ship.isDerelict || (!ship.hasControl && isEnemy);
                if (ship.probe === true) order("waypoint", ship, queue, armedCancel);
                else if (ship.rock !== undefined || wreck) {
                    order("scavenge", ship, queue, armedCancel);
                    order("waypoint", ship, queue, armedCancel, (i) => !hasClaw(viewOf(snapshot, i)));
                } else if (isEnemy && ship.stranded === true) {
                    // Unable to get away, it is salvage to those with a claw, though a core still flies it.
                    order("scavenge", ship, queue, armedCancel);
                    order("attack", ship, queue, OrderCancelCondition.CompleteDisable, (i) => !hasClaw(viewOf(snapshot, i)));
                } else if (ship.team === NEUTRAL_TEAM) order("waypoint", ship, queue, armedCancel);
                else order(ship.team === side ? "defend" : "attack", ship, queue, OrderCancelCondition.CompleteDisable);
            },
            doubled(x, y, reach) {
                if (!ordersAllowed || performance.now() - lookedAtProbe < DOUBLE_CLICK_MS) return;
                picked = sameDesign(snapshot, shipViewAt(snapshot, x, y, reach));
            },
            boxed(x0, y0, x1, y1) {
                if (!ordersAllowed) return;
                picked = boxed(snapshot, picked, x0, y0, x1, y1);
            },
            boxing(next) {
                box = ordersAllowed ? next : null;
            },
        },
    );

    /** The picked ships, or those of them `only` passes, told `verb` against `target`, if that makes sense for them. */
    const order = (
        verb: Verb,
        target: ShipView,
        append: boolean,
        cancelOn: OrderCancelCondition,
        only: (i: number) => boolean = () => true,
    ): void => {
        const side = orderSide(snapshot);
        if (!ordersAllowed || side === null || target.ship === undefined) return;
        // On no side is only cover, and asteroids to mine.
        if (target.team === NEUTRAL_TEAM && verb !== "flee" && verb !== "waypoint" && !(verb === "scavenge" && target.rock !== undefined))
            return;
        // A friend is defended or docked with, and an enemy attacked or rammed.
        if (!EITHER.has(verb) && FRIENDLY.has(verb) !== (target.team === side)) return;
        // Only a ship with a claw scavenges: the rest keep what they were doing.
        const ships = told(snapshot).filter((i) => i !== target.ship && only(i) && (verb !== "scavenge" || hasClaw(viewOf(snapshot, i))));
        if (ships.length === 0) return;
        const speed = held.speed === undefined ? {} : { speed: held.speed };
        const byProbe = target.probe === true && (verb === "waypoint" || verb === "flee");
        const given: Order = byProbe
            ? { kind: verb === "flee" ? "fleeProbe" : "approachProbe", target: NO_TARGET }
            : verb === "attack"
              ? { kind: "attack", target: target.ship, cancelOn, ...held }
              : verb === "defend"
                ? { kind: "defend", target: target.ship, ...held }
                : verb === "waypoint"
                  ? // Passed on from once reached, so waypoints queued one after another are a route.
                    { kind: "waypoint", target: target.ship, ...held, reach: WAYPOINT_REACH }
                  : verb === "ram"
                    ? { kind: "ram", target: target.ship, ...speed }
                    : { kind: verb, target: target.ship };
        issue({ kind: "order", ships, order: given, append });
    };

    const nearest = (append: boolean): void => {
        if (armed === null || !ANYWHERE.has(armed) || orderSide(snapshot) === null) return;
        issue({
            kind: "order",
            ships: told(snapshot),
            order: { kind: armed as "dock" | "scavenge" | "deliver" | "flee", target: NO_TARGET },
            append,
        });
        armed = null;
    };

    /** A ship being placed: what and whose, and once pressed, where from and where the drag has got to, world metres. */
    let placing: {
        blueprint: Blueprint;
        team: () => number;
        ended?: () => void;
        radius: number;
        from: { x: number; y: number } | null;
        to: { x: number; y: number };
    } | null = null;
    const worldAt = (event: PointerEvent): { x: number; y: number } => {
        const at = fromMiddle(canvas, event.clientX, event.clientY);
        return worldUnder(canvas, camera, at.px, at.py);
    };
    // Ahead of panning and picking, which a press placing a ship is neither.
    canvas.addEventListener(
        "pointerdown",
        (event) => {
            if (placing === null || event.button !== 0) return;
            event.stopImmediatePropagation();
            canvas.setPointerCapture(event.pointerId);
            placing.from = worldAt(event);
            placing.to = placing.from;
        },
        { capture: true },
    );
    canvas.addEventListener(
        "pointermove",
        (event) => {
            // Until the press, a middle drag still pans.
            if (placing?.from == null) return;
            event.stopImmediatePropagation();
            placing.to = worldAt(event);
        },
        { capture: true },
    );
    canvas.addEventListener(
        "pointerup",
        (event) => {
            if (placing?.from == null) return;
            event.stopImmediatePropagation();
            const { blueprint, team, from, ended } = placing;
            const to = worldAt(event);
            placing = null;
            ended?.();
            const dx = to.x - from.x;
            const dy = to.y - from.y;
            issue({
                kind: "spawn",
                blueprint,
                team: team(),
                x: from.x,
                y: from.y,
                vx: dx / PLACE_SECONDS,
                vy: dy / PLACE_SECONDS,
                angle: dx === 0 && dy === 0 ? 0 : Math.atan2(dy, dx),
            });
        },
        { capture: true },
    );

    const issue = (command: Command): void => {
        // Reading on, or past, is no order.
        const isOrder = command.kind !== "readOn" && command.kind !== "skipIntroduction";
        if ((!ordersAllowed && isOrder) || rewind === null) return;
        // Given where the battle is now, not where a pending seek would have taken it.
        seeking = -1;
        rewind.issue(command);
        battle = rewind.battle;
    };

    const onKey = (event: KeyboardEvent): void => {
        if (modalOpen()) return;
        // Typing in a field is not a command; a list or a slider still answers to Space.
        const focus = document.activeElement;
        if ((focus instanceof HTMLInputElement && focus.type !== "range") || focus instanceof HTMLTextAreaElement) return;
        if (event.key === " ") {
            event.preventDefault();
            setRunning(!running);
        } else if (event.key === ".") {
            setRunning(false);
            step();
        } else if (event.key === "," && rewind !== null) {
            setRunning(false);
            seeking = Math.max(0, (seeking >= 0 ? seeking : rewind.at) - 1);
        } else if (event.key === "Enter" && armed !== null && ANYWHERE.has(armed)) {
            event.preventDefault();
            nearest(event.ctrlKey || event.metaKey || event.shiftKey);
        } else if (event.key === "Escape") {
            // Taken only when there was something to let go, so the page's menu opens on the next. The player's own ship never is.
            const own = picked.length > 0 && picked !== offered && !isYou();
            if (placing !== null || armed !== null || own) event.preventDefault();
            if (placing !== null) {
                const ended = placing.ended;
                placing = null;
                ended?.();
            } else if (armed !== null) armed = null;
            else if (own) picked = [];
        } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === ARCS_KEY) {
            // Not the browser's select-all.
            event.preventDefault();
            arcs = nextArcs(arcs, true);
            remember();
        } else if (ordersAllowed && !event.altKey && event.key.toLowerCase() === SIDE_KEY) {
            const side = ownSide ?? sideOf(snapshot, picked) ?? 0;
            picked = wholeSide(snapshot, side);
        } else if (
            ordersAllowed &&
            !event.ctrlKey &&
            !event.metaKey &&
            orderSide(snapshot) !== null &&
            VERB_KEYS[event.key.toLowerCase()] !== undefined
        ) {
            armed = VERB_KEYS[event.key.toLowerCase()]!;
            armedCancel = OrderCancelCondition.CompleteDisable;
        } else if (ordersAllowed && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === STOP_KEY && told(snapshot).length > 0) {
            if (orderSide(snapshot) !== null) issue({ kind: "stop", ships: told(snapshot) });
        } else if (event.key === "f" || event.key === "F") {
            autoFrame = true;
            framePicked = true;
        } else if (event.key.toLowerCase() === TEAM_SHOTS_KEY && !event.ctrlKey && !event.metaKey) {
            teamShots = !teamShots;
            remember();
        } else if (event.key.toLowerCase() === PATHS_KEY && !event.ctrlKey && !event.metaKey) {
            paths = nextPaths(paths);
            remember();
        } else if (event.key.toLowerCase() === STRIPS_KEY && !event.ctrlKey && !event.metaKey) {
            strips = !strips;
            remember();
        } else if (event.key.toLowerCase() === SOUND_KEY && !event.ctrlKey && !event.metaKey) {
            sound.setEnabled(!sound.enabled);
        }
    };
    if (keys) window.addEventListener("keydown", onKey);

    /** What a step hit, into the flashes, as `capture` hands it over. */
    const drain = (log: ImpactLog): void => {
        addHits(flashes, log);
        log.clear();
    };

    /** The flashes a frame drawn now would show: those on screen, aged to now, and what was hit since. */
    const flashesNow = (on: Battle): Flashes => {
        const out = flashes.copy();
        const time = on.world.tick * on.world.dt;
        if (time > flashesAt) out.step(time - flashesAt);
        addHits(out, on.impacts.log);
        return out;
    };
    /** What a checkpoint keeps of the view's: its flashes, and what is watching the battle, before it sees the step. */
    const keepNow = (on: Battle): Kept => ({ flashes: flashesNow(on), watched: watcher?.save() });

    let frameRequest = 0;
    let fps = 0;
    let framesCounted = 0;
    let countedSince = 0;
    const tick = (now: number): void => {
        frameRequest = window.requestAnimationFrame(tick);
        withSides(sides, () => drawFrame(now));
    };
    const drawFrame = (now: number): void => {
        framesCounted++;
        if (now - countedSince >= FPS_WINDOW_MS) {
            if (countedSince > 0) fps = (framesCounted * 1000) / (now - countedSince);
            framesCounted = 0;
            countedSince = now;
        }
        if (last === 0) last = now;
        const elapsed = Math.min((now - last) / 1000, 0.25);
        last = now;
        stepSwing(elapsed);
        if (battle === null) return;

        // A seek is a jump, not time passing: the camera is carried across it, not run on over it.
        let jumped = false;
        let anchors: JumpAnchor[] | null = null;
        if (seeking >= 0 && rewind !== null) {
            // The ships being followed, from the picture last drawn, before it is replaced.
            if (!autoFrame) anchors = jumpAnchors(camera, snapshot, canvas.width, canvas.height, picked);
            // Flashes are those kept with the checkpoint, then rebuilt across the steps re-simulated.
            const restored = rewind.seek(
                seeking,
                (kept) => {
                    if (kept === undefined) flashes.clear();
                    else flashes.set(kept.flashes);
                    flashesAt = rewind!.battle.world.tick * rewind!.battle.dt;
                    // Kept before it saw the checkpoint's own step, which it sees now.
                    watcher?.restore(kept?.watched);
                    if (rewind!.battle.world.tick > 0) watcher?.observe(rewind!.battle);
                    if (rewind!.battle.world.tick > 0) events.observe(rewind!.battle);
                },
                (on) => {
                    flashes.step(on.dt);
                    drain(on.impacts.log);
                    flashesAt = on.world.tick * on.dt;
                    watcher?.observe(on);
                    events.observe(on);
                },
            );
            battle = rewind.battle;
            if (restored) rewound(battle);
            jumped = true;
            seeking = -1;
            accumulator = 0;
        }

        if (running) {
            if (auto !== null) {
                // As last drawn: the frame about to be drawn is framed after the steps are taken.
                autoView.x = camera.x;
                autoView.y = camera.y;
                autoView.turn = camera.turn ?? 0;
                autoView.halfWidth = canvas.width / 2 / camera.scale;
                autoView.halfHeight = canvas.height / 2 / camera.scale;
                const target = targetSpeed(auto.measure(battle, camera.scale > 0 ? autoView : undefined));
                // Close in on a heavy round about to strike: slow motion.
                const striking = camera.scale > 0 && 2 * autoView.halfWidth <= SLOW_VIEW_M && strikeSoon(snapshot, autoView);
                speed = slowMotion.step(speed, target, striking, elapsed);
            }
            // Recording, each frame is one of the clip's, however long it took to draw.
            accumulator += clip !== null ? speed / CLIP_FPS : elapsed * speed;
            let steps = 0;
            // Stopping at once where a step has it paused.
            while (running && accumulator >= battle.dt && steps < MAX_STEPS_PER_FRAME) {
                step();
                accumulator -= battle.dt;
                steps++;
            }
            // Falling behind slows the battle down rather than queueing up a lurch.
            if (steps === MAX_STEPS_PER_FRAME) accumulator = 0;
        }

        // The blasts on the selected ship in the steps just taken, before the snapshot takes them for flashes.
        const log = battle.impacts.log;
        if (!jumped && selected >= 0) {
            const ratio = window.devicePixelRatio || 1;
            for (let k = 0; k < log.count; k++)
                if (
                    log.body[k] === selected &&
                    log.kind[k] !== IMPACT_PLUME &&
                    log.kind[k] !== IMPACT_SHATTER &&
                    log.kind[k] !== IMPACT_STRAIN
                )
                    drama.blast(log.energy[k]!, selectedRadius, ratio, now);
        }
        const view = capture(snapshot, battle.world, battle.ships, battle.projectiles, battle.beams, battle.wells, log, battle.probe);
        sound.drained();
        const simDt = !jumped && view.time > lastSimTime ? view.time - lastSimTime : 0;
        lastSimTime = view.time;

        const ratio = window.devicePixelRatio || 1;
        // Laid out even while hidden, so `losses` knows which ships are still listed.
        const laidOut = fleetStrips(view, canvas.width, canvas.height, ratio, losses, salvager, stripZoom, now, stripTiles);
        const tiles = strips ? laidOut : null;
        // Framed between the strips, which cover the view's edges.
        const edge = stripsWidth(tiles);
        const clear: Covered = {
            left: Math.max(edge, covered.left * ratio),
            top: covered.top * ratio,
            right: Math.max(edge, covered.right * ratio),
            bottom: covered.bottom * ratio,
        };
        // Before framing, so letting everything go never moves the view off the player's ship.
        if (picked.length === 0 && you !== null && viewOf(view, you) !== null) picked = [you];
        const followed = picked.length > 0 ? picked : home;
        moveWithVisibleShips(camera, view, simDt, canvas.width, canvas.height, followed);
        if (anchors !== null) moveAcrossJump(camera, anchors, view);
        if (autoFrame) {
            // A camera still fitted fits to what is picked; one moved by hand is left where it is.
            if (followed.length > 0) framePicked = true;
            if (!framed) {
                frameClear(camera, view, canvas.width, canvas.height, clear, 1);
                framed = true;
            }
            const around = framePicked ? pickedBounds(view, [...followed, ...included]) : null;
            const framing = around === null ? view.ships.slice(0, view.shipCount) : followed.flatMap((i) => viewOf(view, i) ?? []);
            // Framed exactly across a jump, rather than eased there in real time.
            const bounds = withProbe(around ?? view, view, framing);
            const player = opening === null || you === null ? null : viewOf(view, you);
            if (player === null || jumped) frameClear(camera, bounds, canvas.width, canvas.height, clear, jumped ? 1 : undefined);
            else frameOpening(camera, bounds, player.x, player.y, opening!, canvas.width, canvas.height, clear);
        }

        // Flashes fade on the battle's clock, so a paused battle holds them.
        flashes.step(simDt);
        flashesAt = view.time;
        for (let i = 0; i < view.impactCount; i++) {
            flashes.add(
                view.impactX[i]!,
                view.impactY[i]!,
                view.impactEnergy[i]!,
                view.impactKind[i]!,
                view.impactBody[i]!,
                view.impactLocalX[i]!,
                view.impactLocalY[i]!,
                view.impactVx[i]!,
                view.impactVy[i]!,
                view.impactGrowth[i]!,
                view.impactDirX[i]!,
                view.impactDirY[i]!,
                view.impactNormalX[i]!,
                view.impactNormalY[i]!,
                view.impactSpeed[i]!,
                view.impactHullAngle[i]!,
                view.impactHullVx[i]!,
                view.impactHullVy[i]!,
            );
        }
        // Several picked are let go as their tiles leave the strips, so the camera follows a loss a while.
        // Kept as the same array while nothing goes, so a pick stays offered.
        const kept = stillThere(view, picked, (ship) => losses.listed(ship.body));
        if (kept.length !== picked.length) {
            if (picked === offered) offered = kept;
            picked = kept;
        }
        // Several picked ships are all drawn alike, as `also`: none leads.
        const pickedView = picked.length === 1 ? viewOf(view, picked[0]) : null;
        selected = pickedView?.body ?? -1;
        selectedRadius = pickedView?.currentStructure.radius ?? 0;
        sound.frame(view, pickedView, speed, !jumped);
        const also = picked.length > 1 ? picked.map((i) => viewOf(view, i)?.body ?? -1) : [];
        const markedBody = markedModules === null ? -1 : (viewOf(view, markedModules.ship)?.body ?? -1);
        const marked = markedBody < 0 ? null : { body: markedBody, modules: markedModules!.modules };
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        // Nothing until Pixi has started.
        const swung = swungNow();
        const seen = swung?.camera ?? shaken(now);
        const scene = swung === null ? view : snapshotIn(swung.frame, view);
        const flashing = swung === null ? flashes : flashesIn(swung.frame, flashes);
        const light = swung === null ? battle.light : lightIn(swung.frame, battle.light ?? DEFAULT_LIGHT);
        // A clip is of the battle alone: none of what is drawn over it for the player.
        const clean = clip !== null;
        cleanPicture.on = clean;
        const pixi = layer.ready ? layer.begin(scene, seen, canvas.width, canvas.height, light) : null;
        // Pixi's context draws as a canvas does (render/pixiCanvas.ts).
        const into = pixi as unknown as CanvasRenderingContext2D;
        if (pixi !== null)
            draw(
                into,
                scene,
                seen,
                canvas.width,
                canvas.height,
                flashing,
                clean ? "none" : shipArcs(arcs),
                teamShots,
                clean ? -1 : selected,
                clean ? [] : also,
                clean ? null : marked,
                true,
                light ?? DEFAULT_LIGHT,
                clean ? NO_PARTS : parts,
                clean ? "off" : paths,
            );
        if (pixi !== null && arcs === "threat" && !clean) {
            // The player's own side where it has one: picking an enemy to look at does not change whose guns are a threat.
            const side = ownSide ?? viewOf(view, picked[0] ?? -1)?.team ?? 0;
            drawPlanning(into, scene, seen, canvas.width, canvas.height, side, ratio);
        }
        if (pixi !== null && !clean) {
            const bodies = picked.map((i) => viewOf(view, i)?.body ?? -1);
            drawPaths(into, scene, seen, canvas.width, canvas.height, bodies, paths, ratio);
        }
        if (pixi !== null) coverBeyond(into, scene, seen, canvas.width, canvas.height);
        if (tiles !== null) {
            const compared = comparedWith(view, you, selected, ownSide ?? 0);
            drawFleetStrips(stripCtx, view, tiles, selected, also, ratio, flashes, teamShots, stripCache, compared);
        } else stripCache.begin(stripCtx, null);
        stripCanvas.style.opacity = swung === null ? "" : `${1 - eased(swungShare)}`;
        const place = (x: number, y: number): { x: number; y: number } => {
            const { px, py } = canvasAt(canvas, seen, x, y);
            return { x: canvas.width / 2 + px, y: canvas.height / 2 + py };
        };
        const probeAt = scene.probe === null ? undefined : place(scene.probe.x, scene.probe.y);
        const over = {
            left: covered.left * ratio,
            top: covered.top * ratio,
            right: covered.right * ratio,
            bottom: Math.max(covered.bottom, ordersHeight) * ratio,
        };
        const open = openArea(tiles, over, canvas.width, canvas.height);
        const insets =
            swung !== null ? [] : closeUps(view, camera, canvas.width, canvas.height, selected, ratio, open, also, closeUpScale, place);
        if (pixi !== null) {
            if (!clean && swung === null) {
                drawCloseUps(into, view, insets, selected, ratio, flashes, shipArcs(arcs), teamShots, marked, also);
                drawTargetRange(into, view, seen, canvas.width, canvas.height, selected, insets, ratio);
            }
            if (!clean && probeAt !== undefined)
                drawProbeCountdown(into, scene, probeAt, seen.scale, canvas.width, canvas.height, insets, ratio, open);
            layer.end();
        }
        cleanPicture.on = false;
        shownStrips = tiles;
        shownInsets = insets;
        // So what the page lays over the view's edges can keep clear of the strips down them.
        const stripsLeft = tiles === null ? 0 : tiles.left.width / ratio;
        if (stripsLeft !== leftStrip) {
            leftStrip = stripsLeft;
            canvas.parentElement?.style.setProperty("--strips-left", `${stripsLeft}px`);
        }
        const stripsRight = tiles === null ? 0 : tiles.right.width / ratio;
        if (stripsRight !== rightStrip) {
            rightStrip = stripsRight;
            canvas.parentElement?.style.setProperty("--strips-right", `${stripsRight}px`);
        }
        if (box !== null) {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.strokeStyle = BOX_COLOUR;
            ctx.lineWidth = 1;
            ctx.strokeRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
        }
        if (placing?.from != null) {
            // The new ship's hull as a ring where it will be put, and the line it will travel in `PLACE_SECONDS`.
            const toCanvas = (p: { x: number; y: number }): [number, number] => {
                const at = canvasAt(canvas, camera, p.x, p.y);
                return [at.px + canvas.width / 2, at.py + canvas.height / 2];
            };
            const [fx, fy] = toCanvas(placing.from);
            const [tx, ty] = toCanvas(placing.to);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.strokeStyle = PLACE_COLOUR;
            ctx.lineWidth = ratio;
            ctx.beginPath();
            ctx.arc(fx, fy, Math.max(placing.radius * camera.scale, 4 * ratio), 0, Math.PI * 2);
            ctx.moveTo(fx, fy);
            ctx.lineTo(tx, ty);
            ctx.stroke();
        }
        if (clip !== null) {
            clip.recorder.frame([stacked.canvas], BACKGROUND);
            // Done, or wound back to before it began.
            if (clip.recorder.length >= clip.frames || view.time < clip.from - 1e-3) endClip();
        }
        drawn(view);
    };
    frameRequest = window.requestAnimationFrame(tick);

    return {
        show(next, run, rewindable = false, orders = [], stepper, pin, from) {
            endClip();
            battle = next;
            sides = sidesOf(next.liveries);
            advance = stepper ?? null;
            picked = [];
            armed = null;
            losses = new StripLosses();
            stripZoom = new StripZoom();
            events = new BattleEvents(nameIn, next);
            // Cleared first, so the first checkpoint keeps none of the last battle's.
            flashes.clear();
            flashesAt = 0;
            rewind = rewindable ? new Rewind(next, () => performance.now(), orders, keepNow, pin, from) : null;
            seeking = -1;
            framed = false;
            autoFrame = true;
            framePicked = false;
            accumulator = 0;
            lastSimTime = 0;
            setRunning(run);
        },
        get battle() {
            return battle;
        },
        get sides() {
            return sides;
        },
        get at() {
            return rewind?.at ?? battle?.world.tick ?? 0;
        },
        get reached() {
            return rewind?.reached ?? battle?.world.tick ?? 0;
        },
        get start() {
            return rewind?.start ?? null;
        },
        get pinned() {
            return rewind?.pinned ?? [];
        },
        seek(target) {
            if (rewind !== null) seeking = rewind.snap(target);
        },
        recordClip(seconds, back = 0) {
            if (battle === null || clip !== null || !canRecordClips()) return null;
            const dt = battle.dt;
            let from = battle.world.tick;
            if (back > 0 && rewind !== null) {
                seeking = rewind.snap(Math.max(0, rewind.at - Math.round(back / dt)));
                from = seeking;
            }
            const recorder = new ClipRecorder(canvas.width, canvas.height);
            clip = { recorder, from: from * dt, frames: Math.round(seconds * CLIP_FPS) };
            setRunning(true);
            return recorder.done;
        },
        get recording() {
            return clip !== null;
        },
        allowOrders(side) {
            ordersAllowed = side !== false;
            ownSide = side === undefined || side === false ? null : side;
            if (!ordersAllowed) armed = null;
        },
        orderSide: (shown) => orderSide(shown),
        watch(next) {
            watcher = next;
        },
        get picked() {
            return picked;
        },
        get told() {
            return told(snapshot);
        },
        pick(ships) {
            picked = [...ships];
            framePicked = picked.length > 0;
            if (framePicked) autoFrame = true;
        },
        include(ships) {
            included = [...ships];
        },
        openTo(metres) {
            opening = metres;
        },
        playAs(ship) {
            you = ship;
        },
        frameOn(ships) {
            home = [...ships];
        },
        setCovered(by) {
            covered = by;
        },
        listWrecksFor(team) {
            salvager = team;
        },
        setStripTiles(most) {
            stripTiles = most;
        },
        setOrdersHeight(height) {
            ordersHeight = height;
        },
        placeOf(x, y) {
            const ratio = window.devicePixelRatio || 1;
            const swung = swungNow();
            const through = swung?.camera ?? camera;
            const at = swung === null ? { x, y } : toFrame(swung.frame, x, y);
            const { px, py } = canvasAt(canvas, through, at.x, at.y);
            return { left: (canvas.width / 2 + px) / ratio, top: (canvas.height / 2 + py) / ratio, scale: through.scale / ratio };
        },
        offer(ships) {
            picked = [...ships];
            offered = picked;
            framePicked = picked.length > 0;
            if (framePicked) autoFrame = true;
        },
        get events() {
            return events.events;
        },
        get armed() {
            return armed;
        },
        arm(verb, cancelOn = OrderCancelCondition.CompleteDisable) {
            armed = ordersAllowed && told(snapshot).length > 0 ? verb : null;
            armedCancel = cancelOn;
        },
        get held() {
            return held;
        },
        set held(next) {
            held = next;
        },
        hold(next) {
            held = next;
        },
        nearest,
        issue,
        pickPart(handler) {
            partPicker = handler;
        },
        mark(next) {
            markedModules = next;
        },
        get orders() {
            return rewind?.orders ?? [];
        },
        place(next) {
            const was = placing;
            placing =
                next === null || !ordersAllowed
                    ? null
                    : { ...next, radius: compileBlueprint(next.blueprint).radius, from: null, to: { x: 0, y: 0 } };
            if (placing === null) was?.ended?.();
        },
        get placing() {
            return placing !== null;
        },
        screenOf(ship) {
            const seen = viewOf(snapshot, ship);
            if (seen === null) return null;
            const r = canvas.getBoundingClientRect().width / canvas.width;
            const at = canvasAt(canvas, camera, seen.x, seen.y);
            return { x: (at.px + canvas.width / 2) * r, y: (at.py + canvas.height / 2) * r };
        },
        setRunning,
        step() {
            setRunning(false);
            step();
        },
        get running() {
            return running;
        },
        setSpeed(next) {
            if (next === "auto") auto ??= new AutoSpeed();
            else {
                auto = null;
                speed = next;
            }
        },
        get speed() {
            return speed;
        },
        fit() {
            autoFrame = true;
            framePicked = true;
        },
        keepView(page, defaults) {
            const settings = loadView(
                page,
                defaults ?? { arcs, teamShots, strips, paths, parts, speed, drama: drama.on, closeUps: closeUpScale },
            );
            kept = { page, settings };
            arcs = settings.arcs;
            teamShots = settings.teamShots;
            strips = settings.strips;
            paths = settings.paths ?? "target";
            parts = settings.parts ?? ALL_PARTS;
            drama.on = settings.drama ?? true;
            closeUpScale = settings.closeUps ?? 1;
        },
        get look() {
            return {
                arcs,
                teamShots,
                strips,
                paths,
                parts,
                drama: drama.on,
                closeUps: closeUpScale,
                sound: sound.enabled,
                soundParts: sound.soundParts,
            };
        },
        setLook(next) {
            arcs = next.arcs ?? arcs;
            teamShots = next.teamShots ?? teamShots;
            strips = next.strips ?? strips;
            paths = next.paths ?? paths;
            parts = next.parts ?? parts;
            drama.on = next.drama ?? drama.on;
            closeUpScale = next.closeUps ?? closeUpScale;
            if (next.sound !== undefined && next.sound !== sound.enabled) sound.setEnabled(next.sound);
            if (next.soundParts !== undefined) sound.setSoundParts(next.soundParts);
            remember();
        },
        dispose() {
            endClip();
            window.cancelAnimationFrame(frameRequest);
            resizing.disconnect();
            window.removeEventListener("keydown", onKey);
            sound.dispose();
            stacked.remove();
            stripCanvas.remove();
            battle = null;
            rewind = null;
            swungDone?.();
        },
        get flashes() {
            return flashes;
        },
        swing(to, now = false) {
            if (to !== null) seat = to;
            swingingTo = to === null ? 0 : 1;
            if (now || stillView()) swungShare = swingingTo;
            swungDone?.();
            return new Promise((done) => (swungDone = done));
        },
        camera,
        get fps() {
            return fps;
        },
    };
}

/** What a log of hits holds, as flashes. */
function addHits(flashes: Flashes, log: ImpactLog): void {
    for (let i = 0; i < log.count; i++) {
        flashes.add(
            log.x[i]!,
            log.y[i]!,
            log.energy[i]!,
            log.kind[i]!,
            log.body[i]!,
            log.localX[i]!,
            log.localY[i]!,
            log.vx[i]!,
            log.vy[i]!,
            log.growth[i]!,
            log.dirX[i]!,
            log.dirY[i]!,
            log.normalX[i]!,
            log.normalY[i]!,
            log.speed[i]!,
            log.hullAngle[i]!,
            log.hullVx[i]!,
            log.hullVy[i]!,
        );
    }
}

function hasClaw(ship: ShipView | null): boolean {
    return ship?.currentStructure.modules.some((m) => m.spec.kind === "claw") === true;
}
