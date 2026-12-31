import {
    inReachDesign,
    isInstance,
    blockCentre,
    math,
    moduleOutline,
    placementAt,
    samePlacement,
    Snapshot,
    type AssemblyInstance,
    type Blueprint,
    type ModuleOrigin,
    type ModulePath,
    type ModuleSpec,
    type ShipDesign,
    isHullGun,
    readsReach,
} from "../sim/index.js";
import { HULL_SNAP_PIXELS, hullSpot, movedTo, snapsToHull } from "./hullSnap.js";
import { sortSelection } from "./mirrorMode.js";
import { ARCS_KEY, draw, nextArcs, type Arcs } from "../render/canvas2d.js";
import { fromFrame } from "../render/frame.js";
import type { Seat } from "../render/swing.js";
import { sidesOf, withSides } from "../render/teams.js";
import { BUILDER_LIGHT } from "../render/light.js";
import { fromMiddle, layerUnder, panBetween, worldAt as worldUnder } from "../render/layerView.js";
import {
    easeScale,
    EDITOR_COVER_GAP,
    EDITOR_FIT_MARGIN,
    EDITOR_SHOW_MARGIN,
    editorOpenWidth,
    fitEditor,
    fitScale,
    snapStep,
    type Camera,
} from "../render/camera.js";
import type { EditorDocument } from "./document.js";
import {
    instanceHandle,
    instancePose,
    LEFT_OUT_RADIUS_PX,
    moduleAt,
    movePlacement,
    shiftRepeatStep,
    turnRepeatStep,
    positionHandle,
    reshapePlacement,
    resizePlacement,
    snap,
    toPlacementAngle,
    updatePlacement,
    type InstancePose,
} from "./edit.js";
import { Demonstration } from "./demonstrate.js";
import { ShipSound, SOUND_KEY } from "../host/shipSound.js";
import {
    attackBearingAt,
    drawOverlay,
    envelopeBearingAt,
    envelopeSnapAt,
    envelopeReachAt,
    overAttack,
    overEnvelope,
    envelopeBox,
    type AttackRosette,
} from "./overlay.js";
import {
    assemblyTurnArrow,
    barrelCalibresTo,
    centreLineAxes,
    clawReachTo,
    facingTo,
    cursorFor,
    handleAt,
    handlesFor,
    nozzleTo,
    resizedTo,
    seamBetween,
    seamTo,
    vertexTo,
    type Handle,
    type Seam,
} from "./handles.js";
import {
    alignment,
    centring,
    cornersOf,
    drawnAngles,
    faceLanding,
    landing,
    landOrGrid,
    offsetBy,
    snapField,
    SNAP_WITHIN_PIXELS,
    tidyMetres,
    type SnapField,
} from "./snapping.js";
import { attackRosette as measureAttack, gunsBearing, landOnSelf, lightSelfBurning, previewSnapshot } from "./preview.js";
import { amidBattle, wear, type HeldBattle } from "./battleShip.js";
import type { Aim } from "./demonstrate.js";
import { burnFigures, burnThrottles, burnTurn, envelopes, pointedThrust, type Envelopes } from "./stats.js";

/**
 * The ship drawn, and the pointer and keys on it: select, move, size, shape
 * and turn modules and assemblies, pan, zoom, undo, and the engines and guns
 * of what is selected shown working. The panels round it are the page's; this
 * tells it when the ship, the selection or the zoom has changed under it.
 */

const { max } = math;

/** How far a press on a module moves, pixels, before it is a drag onto the hull rather than a click. */
const CLICK_SLOP_PX = 4;
/** Kept between a selection panned clear and what covers the view, CSS pixels. */
const REVEAL_MARGIN_PX = EDITOR_COVER_GAP;
/** The share of the way to a selection shown that each frame pans. */
const PAN_EASE = 0.3;

/** How much of the way a refit to another ship closes on its scale each frame. */
const FIT_EASE = 0.15;

/**
 * Rotation snap, degrees.
 *
 * Fixed where the position grid is not, because a right angle is a right angle
 * on any size of ship: an angle has no scale for the zoom to tell us about.
 */
export const ANGLE_SNAP_DEGREES = 15;

/** How far round from a row's second copy's +x its turn arrow stands: off its side, clear of the next copy. */
const STEP_TURN_ARROW_OFFSET = math.PI / 2;

/** Where the selected copy's position is written, and in what frame. */
export function selectedPosition(doc: EditorDocument): ReturnType<typeof positionHandle> | null {
    // A selected assembly is dragged as one thing, which is the point of having
    // selected the assembly rather than a part of it.
    const assembly = doc.selectedAssemblyPath();
    if (assembly !== null) {
        const handle = instanceHandle(doc.view.origins, assembly);
        return handle === null ? null : { origin: handle, perCopy: true };
    }
    // A module moves itself, within its assembly where it is in one, so every copy alike.
    const origin = doc.selectedOrigin();
    return origin === null ? null : { origin, perCopy: false };
}

export interface ShipCanvas {
    readonly camera: Camera;
    /** CSS pixels a metre, which sizes held on screen are measured in. */
    cssScale(): number;
    /** What is laid over the view, CSS pixels from its top left, kept clear of a new selection where there is room; null for nothing. */
    setCovered(box: DiagramBox | null): void;
    /** The firing arcs drawn. The editor is where a mount's arcs are decided, so it starts showing them all. */
    readonly arcs: Arcs;
    /** Whether a refit's built and taken-down modules are marked: off until toggled, but for a ship in a battle. */
    readonly showRefit: boolean;
    /**
     * The grid an edit snaps to, metres: a tenth of the grid on screen, so it
     * always suits the ship being looked at rather than the ship the constant
     * was picked for.
     */
    snapMetres(): number;
    /** The ship's thrust envelope, measured once per layout rather than per frame. */
    envelope(): Envelopes | null;
    /** The part of the ship's frame in view, metres. */
    visible(): { x: number; y: number; width: number; height: number };
    /** The point in the ship's frame under a point on the page, or null off the canvas. */
    pointAt(clientX: number, clientY: number): { x: number; y: number } | null;
    /** Whether a drag of `spec` snaps onto the hull at this zoom, rather than on the grid. */
    snapsToHull(spec: ModuleSpec): boolean;
    /** The ship or the selection changed outside: draw it, and show what is selected working. */
    changed(): void;
    /** Frame the ship at once, at the next draw. */
    fit(): void;
    /** Move the view to frame these drawn modules, clear of what is laid over it. */
    show(modules: readonly number[]): void;
    /** Another ship opened: ease from this one's scale to its, so switching shows which is bigger. */
    easeToNext(): void;
    cycleArcs(): void;
    toggleRefit(): void;
    /** CSS pixels along the canvas's foot that something drawn over it covers, which the rosettes keep clear of. */
    setBottomInset(px: number): void;
    /** How far down the canvas the rosettes' tops are, CSS pixels, as it is laid out now: what lies above them is clear of them. */
    rosettesTop(): number;
    /** Once it has first been drawn, or cannot be. */
    readonly drawn: Promise<unknown>;
    /** How it shows the battle its ship is in, for the battle's own view to be swung to match; null with no battle. */
    seat(): Seat | null;
    dispose(): void;
}

/** A ship in a battle, whose refit is being drawn. */
export interface Refitting {
    /** How much is left of each part it is built to, by key (`shipIntegrity`), drawn as the battle has it. */
    readonly integrity: ReadonlyMap<string, number>;
    /** The battle it is in, held, drawn round it; on its own without. */
    readonly battle?: HeldBattle | undefined;
}

export interface ShipCanvasHooks {
    /** After the canvas changed the ship or the selection. */
    changed(): void;
    /** The edit being made has ended, so the next is an undo step of its own. */
    gestureEnded(): void;
    /** Delete or Backspace, with something selected. */
    deleteSelected(): void;
    /** The scale changed, which sets how far a box's arrows step. */
    zoomed?(): void;
    /** The arcs or the refit marks were changed by a key. */
    viewChanged?(): void;
    /** The thrust diagram moved, CSS pixels from the canvas's top left, as drawn and grown; null with none drawn. */
    diagramMoved?(boxes: DiagramBoxes | null): void;
    /** A rosette grew, being pointed at, or went back to its size. */
    rosetteGrown?(grown: boolean): void;
}

export interface DiagramBox {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

export interface DiagramBoxes {
    readonly shown: DiagramBox;
    readonly grown: DiagramBox;
}

type Pair = {
    a: { spec: ModuleSpec; origin: ModuleOrigin };
    b: { spec: ModuleSpec; origin: ModuleOrigin };
    seam: Seam;
};

/** Metres from the centre line within which something is on it. */
const ON_LINE = 1e-6;

type Drag =
    | {
          kind: "pan";
          x: number;
          y: number;
          /** Whether releasing without having panned clears the selection. */
          deselect: boolean;
          /** The part a refit would take down that was pressed, for a click to keep; -1 for none. */
          keep: number;
      }
    | {
          kind: "module";
          from: Blueprint;
          startX: number;
          startY: number;
          /**
           * The corners of everything the drag is carrying, where they were when
           * it took hold. Read once rather than per move: the layout under the
           * pointer is the moved one, so corners taken from it and offset again
           * would count the drag twice.
           */
          corners: readonly number[];
          moved: boolean;
          /** The module pressed on, and whether releasing without a drag goes in a level. */
          hit: number;
          drill: boolean;
          /**
           * A single module dragged onto the hull, as it was drawn when taken
           * hold of, with where its block's middle was; null for a drag on the grid.
           */
          hull: { spec: ModuleSpec; origin: ModuleOrigin; cx: number; cy: number } | null;
      }
    | {
          /** The turn arrow on a selected assembly, dragged to turn it about its origin. */
          kind: "turn";
          from: Blueprint;
          path: ModulePath;
          pose: InstancePose;
          moved: boolean;
      }
    | {
          /** The square on a repeated row's second copy, dragged to set the step. */
          kind: "step";
          from: Blueprint;
          path: ModulePath;
          first: InstancePose;
          startX: number;
          startY: number;
          moved: boolean;
      }
    | {
          /** The turn arrow on a repeated row's second copy, dragged to turn the step. */
          kind: "stepTurn";
          from: Blueprint;
          path: ModulePath;
          first: InstancePose;
          second: InstancePose;
          moved: boolean;
      }
    | {
          /** The face two selected modules share, moved to size both. */
          kind: "seam";
          from: Blueprint;
          pair: Pair;
          moved: boolean;
      }
    | {
          /**
           * A corner or edge is dragged to size the module, one of a shaped
           * module's own corners to move that corner alone, the turn arrow to turn it,
           * the split to share its length between block and bell or barrel.
           */
          kind: "size" | "vertex" | "rotate" | "tip";
          from: Blueprint;
          /** The handle grabbed, which says which faces, or which corner, move. */
          handle: Handle;
          /**
           * The module as it was drawn when the handle was grabbed.
           *
           * Held rather than re-read, because it is the frame every position the
           * pointer reaches is measured in — and re-reading it mid-drag would
           * measure against a module the drag itself has just changed.
           */
          spec: ModuleSpec;
          moved: boolean;
      };

export function shipCanvas(canvas: HTMLCanvasElement, doc: EditorDocument, hooks: ShipCanvasHooks, refitting?: Refitting): ShipCanvas {
    const ctx = canvas.getContext("2d");
    if (ctx === null) throw new Error("no 2d context");
    // Drawn with Pixi underneath, as the battle is.
    const stacked = layerUnder(canvas, true);
    const camera: Camera = { x: 0, y: 0, scale: 8 };
    const pixelRatio = (): number => window.devicePixelRatio || 1;
    /** CSS pixels a metre: what sizes held on screen, such as a snap's reach, are measured against. */
    const cssScale = (): number => camera.scale / pixelRatio();
    const snapMetres = (): number => snapStep(cssScale());
    /**
     * How far from a corner, an edge or a drawn angle a drag lands on it, in
     * metres: a fixed distance on screen, so it is a reach of the hand rather
     * than a distance on the ship, whatever the zoom. Alt passes 0, which is no
     * snapping at all.
     */
    const snapWithin = (event: { altKey: boolean }): number => (event.altKey ? 0 : SNAP_WITHIN_PIXELS / cssScale());
    /**
     * What the drag may land on: everything the selection is not carrying.
     *
     * Rebuilt per move rather than held for the drag, since an edit mid-drag —
     * a resize pushing its neighbours along — moves the targets as it goes.
     */
    const fieldNow = (): SnapField => snapField(doc.view.modules, (i) => doc.covers(i), true);
    /** Whether what is selected is centred on the centre line, or has a side against it. */
    const selectionOnLine = (): boolean => {
        const ys = cornersOf(doc.view.modules.filter((_, i) => doc.covers(i))).filter((_, k) => k % 2 === 1);
        if (ys.length === 0) return false;
        const lo = Math.min(...ys);
        const hi = Math.max(...ys);
        return [lo, hi, (lo + hi) / 2].some((y) => Math.abs(y) < ON_LINE);
    };
    /** What a face being sized lined up with, as `x0, y0, x1, y1` runs, drawn while it is. */
    let guides: readonly number[] = [];
    /** The angles the rest of the design is drawn at, which a facing may land on. */
    const anglesNow = (): number[] => drawnAngles(doc.view.modules, (i) => doc.covers(i));
    const held = refitting?.battle;
    if (held !== undefined) Object.assign(camera, { frame: held.frame, vx: held.moving.x, vy: held.moving.y });
    const snapshot = new Snapshot();
    const demonstration = new Demonstration();
    // The selected engine or gun heard as a battle's picked ship would hear it, on the same setting (`M`).
    const sound = new ShipSound();
    let soundTime = 0;
    let soundDesign: ShipDesign | null = null;
    let fitPending = true;
    /** Drawn modules to frame on the next paint (`show`), or null. */
    let showPending: readonly number[] | null = null;
    let arcs: Arcs = "trigger";
    let showRefit = refitting !== undefined;
    let easeFit = false;
    /** What is laid over the view, CSS pixels from its top left, which a new selection is panned out from under. */
    let covered: DiagramBox | null = null;
    /** The selection last panned clear of `covered`, so it is panned for once. */
    let revealed = "";
    /** The camera's x being eased to, to show a selection, or null. */
    let panTo: number | null = null;
    let grownShown = false;
    /** Wall time of the last animated frame, or 0 when nothing is animating. */
    let lastFrame = 0;
    let frameRequested = false;
    let disposed = false;
    // Measured when the layout changes, not when the view moves. The holding
    // curve costs thousands of allocations; panning must not pay for them.
    let measured: unknown = undefined;
    let measuredEnvelope: Envelopes | null = null;
    const envelope = (): Envelopes | null => {
        const design = doc.view.design;
        if (design !== measured) {
            measured = design;
            measuredEnvelope = design === null ? null : envelopes(inReachDesign(design));
        }
        return measuredEnvelope;
    };
    let attackMeasured: unknown = undefined;
    let measuredAttack: AttackRosette | null = null;
    const attackRosette = (): AttackRosette | null => {
        const design = doc.view.design;
        if (design !== attackMeasured) {
            attackMeasured = design;
            measuredAttack = design === null ? null : measureAttack(design);
        }
        return measuredAttack;
    };

    const resize = (): void => {
        const ratio = pixelRatio();
        const rect = canvas.getBoundingClientRect();
        const width = max(1, Math.round(rect.width * ratio));
        const height = max(1, Math.round(rect.height * ratio));
        // Its left edge held still, so a panel opening or closing beside it does not move the ship under the pointer.
        if (width !== canvas.width) camera.x += (width - canvas.width) / 2 / camera.scale;
        // Setting either clears the canvas, even to the size it already is.
        for (const each of [canvas, stacked.canvas]) {
            if (each.width !== width) each.width = width;
            if (each.height !== height) each.height = height;
        }
    };

    /**
     * Two selected modules that share a face, and the seam between them — or
     * null. Each is the exact copy picked, and two copies of one shared part are
     * not offered, since sizing one sizes the other.
     */
    const seamPair = (): Pair | null => {
        if (doc.selections.length !== 2) return null;
        const [first, second] = doc.selections as [ModulePath, ModulePath];
        if (samePlacement(first, second)) return null;
        const picked = (path: ModulePath) => {
            const placement = placementAt(doc.blueprint, path);
            if (placement === null || isInstance(placement)) return null;
            const key = JSON.stringify(path);
            const drawn = doc.view.origins.findIndex((o) => JSON.stringify(o.path) === key);
            if (drawn < 0) return null;
            return { spec: doc.view.modules[drawn]!, origin: doc.view.origins[drawn]! };
        };
        const a = picked(first);
        const b = picked(second);
        if (a === null || b === null) return null;
        const seam = seamBetween(a.spec, b.spec);
        return seam === null ? null : { a, b, seam };
    };

    /** The selected assembly's pose in one drawn copy of it, the one picked unless `copy` says, and the modules it draws there. */
    const selectedAssemblyPose = (copy?: number): { path: ModulePath; pose: InstancePose; modules: ModuleSpec[] } | null => {
        const picked = doc.selectedAssemblyPath();
        if (picked === null) return null;
        const last = picked[picked.length - 1]!;
        const path = copy === undefined ? picked : [...picked.slice(0, -1), { ...last, copy }];
        // The outlines are of every placement of the assembly; the ones that are
        // this copy's are those whose modules it accounts for.
        const under = (drawn: number) => {
            const at = doc.view.origins[drawn]?.path;
            return at !== undefined && path.every((step, k) => step.index === at[k]?.index && step.copy === at[k]?.copy);
        };
        const own = doc.selectedAssemblies().filter((each) => !each.context && under(each.modules[0]!));
        const outline = own.find((each) => each.primary) ?? own[0];
        const near = outline === undefined ? null : doc.view.origins[outline.modules[0]!]!.path;
        const pose = instancePose(doc.blueprint, path, near);
        if (pose === null) return null;
        return { path, pose, modules: (outline?.modules ?? []).map((i) => doc.view.modules[i]!) };
    };

    /** How many copies the selected assembly is placed as. */
    const selectedRepeat = (): number => {
        const path = doc.selectedAssemblyPath();
        const placement = path === null ? null : placementAt(doc.blueprint, path);
        return placement !== null && isInstance(placement) ? (placement.repeat ?? 1) : 1;
    };

    /**
     * A selected assembly's turn arrow, on its first copy when it repeats; and on a
     * repeated row's second copy, a square to move it and a turn arrow to turn it,
     * which set the row's step.
     */
    const assemblyHandles = (): Handle[] | null => {
        if (selectedRepeat() < 2) {
            const assembly = selectedAssemblyPose();
            return assembly === null ? null : [assemblyTurnArrow(assembly.pose, assembly.modules, cssScale())];
        }
        const first = selectedAssemblyPose(0);
        const second = selectedAssemblyPose(1);
        if (first === null || second === null) return null;
        const row = Array.from({ length: selectedRepeat() }, (_, copy) => selectedAssemblyPose(copy)?.modules ?? []).flat();
        // The row's turn arrow reaches past every copy, and the second copy's stands off its side, so neither sits on a copy.
        const side = { ...second.pose, rotation: second.pose.rotation + STEP_TURN_ARROW_OFFSET };
        return [
            assemblyTurnArrow(first.pose, row, cssScale()),
            { kind: "step", x: second.pose.x, y: second.pose.y, along: 0, across: 0, angle: second.pose.rotation },
            { ...assemblyTurnArrow(side, second.modules, cssScale()), turnsStep: true },
        ];
    };

    /**
     * The grab points on the selection, or none.
     *
     * Only for a single module: an assembly has no size, and several modules picked
     * at once have no one box to size or turn. The copy they sit on is the one
     * under the pointer, which is the copy the highlight draws brightest and the
     * one a drag would move.
     */
    const currentHandles = (): Handle[] => {
        const seam = seamPair();
        if (seam !== null) return [seam.seam.handle];
        if (doc.selections.length !== 1) return [];
        const assembly = assemblyHandles();
        if (assembly !== null) return assembly;
        const drawn = doc.selectedLoose()[0];
        if (drawn === undefined) return [];
        const spec = doc.view.modules[drawn];
        return spec === undefined ? [] : handlesFor(spec, cssScale());
    };

    /** The bearing on the envelope the pointer is over, radians from the bow, or null. */
    let thrustBearing: number | null = null;
    /** How far out on the envelope the pointer is, over its radius, which sets how hard the engines burn. */
    let thrustReach = 1;
    /** The throttles burning for `thrustBearing` and `thrustReach`, kept while neither changes. */
    let burningFor: { design: unknown; bearing: number; reach: number; throttles: Float64Array } | null = null;
    /** Whether the pointer is over the thrust rosette, which is drawn larger while it is. */
    let thrustExpanded = false;
    /** The bearing on the attack rosette the pointer is over, and whether it is over it. */
    let attackBearing: number | null = null;
    let attackExpanded = false;
    /** The main guns turned to `attackBearing`, and the weapon engines that bear on it. */
    let attackAim: (Aim & { turrets: readonly boolean[]; engines: readonly boolean[] }) | null = null;
    /** The rosette a press opened, which stays grown with its point pinned until a press off it. */
    let opened: "thrust" | "attack" | null = null;
    /** Whether a press on the opened rosette is being dragged, moving the pin with it. */
    let pinning = false;
    let bottomInsetCss = 0;
    const insetPx = (): number => Math.round(bottomInsetCss * pixelRatio());
    /** The canvas's height above what covers its foot. */
    const roomPx = (): number => max(1, canvas.height - insetPx());
    /** The canvas's width, and its height above its foot, in the CSS pixels the rosettes are laid out in. */
    const widthCss = (): number => canvas.width / pixelRatio();
    const roomCss = (): number => roomPx() / pixelRatio();
    let attackAimFor: ShipDesign | null = null;
    const pointAttack = (bearing: number | null): void => {
        attackBearing = bearing;
        const design = doc.view.design;
        attackAimFor = design;
        attackAim = bearing === null || design === null ? null : { bearing, ...gunsBearing(design, bearing) };
    };

    // In its livery where it has one, and grey where not, being on nobody's side.
    /** Whether the burn pointed at turns the ship, whose arrows then want frames. */
    let turning = false;
    let diagramAt = "";
    /** Tells the page where the thrust diagram is, when that changes. */
    const placeDiagram = (): void => {
        const box = (expanded: boolean): DiagramBox => {
            const b = envelopeBox(widthCss(), roomCss(), expanded);
            return { left: b.left, top: b.top, width: b.right - b.left, height: b.bottom - b.top };
        };
        const boxes = envelope() === null ? null : { shown: box(thrustExpanded), grown: box(true) };
        const at = JSON.stringify(boxes);
        if (at === diagramAt) return;
        diagramAt = at;
        hooks.diagramMoved?.(boxes);
    };
    const render = (): void => {
        turning = false;
        const livery = doc.blueprint.livery;
        // In a battle, in its side's colours, as it is there.
        withSides(held?.sides ?? sidesOf([livery]), () => paint(livery !== undefined));
        placeDiagram();
        const grown = thrustExpanded || attackExpanded;
        if (grown !== grownShown) {
            grownShown = grown;
            hooks.rosetteGrown?.(grown);
        }
        // A turn shown spins its arrows, whatever drew it.
        if (turning) requestFrame();
    };
    const paint = (dressed: boolean): void => {
        if (disposed) return;
        const view = doc.view;
        const scale = camera.scale;
        if (view.design !== null) {
            previewSnapshot(view.design, snapshot, true);
            if (refitting !== undefined) wear(snapshot.ships[0]!, refitting.integrity, doc.refit?.built ?? []);
            // Its fighters on their pads too, which wear its livery.
            if (dressed) for (let i = 0; i < snapshot.shipCount; i++) snapshot.ships[i]!.team = 0;
            if (fitPending) {
                // Measured now, as the page round it may have changed its size since.
                resize();
                // Snap rather than ease: a layout being fitted has no motion to follow. Into what a panel
                // laid over the view leaves of it, so nothing fitted is under the panel.
                const ratio = pixelRatio();
                const open = editorOpenWidth(canvas.width, covered === null ? null : covered.left * ratio, EDITOR_COVER_GAP * ratio);
                fitEditor(camera, snapshot, canvas.width, canvas.height, open);
                fitPending = false;
                easeFit = false;
            } else if (showPending !== null) {
                const bounds = modulesBounds(showPending);
                showPending = null;
                if (bounds !== null) {
                    resize();
                    const ratio = pixelRatio();
                    const open = editorOpenWidth(canvas.width, covered === null ? null : covered.left * ratio, EDITOR_COVER_GAP * ratio);
                    fitEditor(camera, bounds, canvas.width, canvas.height, open, EDITOR_SHOW_MARGIN);
                    panTo = null;
                    easeFit = false;
                }
            } else if (easeFit) {
                const want = fitScale(snapshot, canvas.width, canvas.height, EDITOR_FIT_MARGIN);
                camera.x = (snapshot.minX + snapshot.maxX) / 2;
                camera.y = (snapshot.minY + snapshot.maxY) / 2;
                camera.scale = easeScale(camera.scale, want, FIT_EASE);
                easeFit = camera.scale !== want;
                if (easeFit) requestFrame();
            }
        } else {
            snapshot.shipCount = 0;
        }
        if (drag === null && !easeFit) reveal();
        if (panTo !== null) {
            camera.x += (panTo - camera.x) * PAN_EASE;
            if (Math.abs(panTo - camera.x) * cssScale() < 0.5) {
                camera.x = panTo;
                panTo = null;
            } else requestFrame();
        }
        if (view.design !== null) demonstration.writeInto(snapshot);
        if (view.design !== null && snapshot.ships[0] !== undefined) lightSelfBurning(snapshot.ships[0]);
        // Pointing at the envelope burns the engines the way the ship would to
        // push that way, on top of whatever is selected.
        const shown = snapshot.ships[0];
        let burn: { isp: number; endurance: number; turn: number } | null = null;
        if (thrustBearing !== null && view.design !== null && shown !== undefined) {
            const measured = envelope();
            if (
                measured !== null &&
                (burningFor === null ||
                    burningFor.design !== view.design ||
                    burningFor.bearing !== thrustBearing ||
                    burningFor.reach !== thrustReach)
            ) {
                // As the battle would allocate this push, not the full burn scaled down.
                const pointed = pointedThrust(measured, thrustBearing, thrustReach);
                const throttles = burnThrottles(view.design, thrustBearing, pointed.acceleration, pointed.holding);
                burningFor = { design: view.design, bearing: thrustBearing, reach: thrustReach, throttles };
            }
            const burning = burningFor?.throttles ?? new Float64Array(0);
            burn = { ...burnFigures(view.design, burning), turn: burnTurn(view.design, burning) };
            turning = burn.turn !== 0;
            for (let t = 0; t < shown.throttles.length; t++) {
                shown.throttles[t] = Math.max(shown.throttles[t] ?? 0, burning[t] ?? 0);
            }
        }
        // Pointing at the attack rosette burns the weapon engines that bear that
        // way; the guns slew and fire in the demonstration.
        if (attackBearing !== null && attackAimFor !== view.design) pointAttack(attackBearing);
        if (attackAim !== null && view.design !== null && shown !== undefined) {
            attackAim.engines.forEach((bears, t) => {
                if (bears) shown.throttles[t] = 1;
            });
        }
        if (shown !== undefined && view.design !== null) landOnSelf(shown);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        // Nothing until Pixi has started, which draws it then.
        const light = held?.light ?? BUILDER_LIGHT;
        const scene = held === undefined ? snapshot : amidBattle(snapshot, held);
        let flashes = demonstration.flashes;
        if (held !== undefined) {
            flashes = held.flashes.copy();
            flashes.append(demonstration.flashes);
        }
        const pixi = stacked.view.ready ? stacked.view.begin(scene, camera, canvas.width, canvas.height, light) : null;
        if (pixi !== null) {
            // Pixi's context draws as a canvas does (render/pixiCanvas.ts).
            const into = pixi as unknown as CanvasRenderingContext2D;
            draw(into, scene, camera, canvas.width, canvas.height, flashes, arcs, false, -1, [], null, true, light);
            drawOverlay(
                into,
                {
                    design: view.design,
                    modules: view.modules,
                    selected: doc.selectedLoose(),
                    assemblies: doc.selectedAssemblies(),
                    faulty: view.faulty,
                    refitBuilt: showRefit ? (doc.refit?.built ?? []) : [],
                    refitDown: showRefit ? (doc.refit?.takenDown ?? []) : [],
                    handles: currentHandles(),
                    hullSnap: hullHeld() !== null,
                    guides,
                    onCentreLine: drag !== null && (drag.kind === "module" || drag.kind === "size") && drag.moved && selectionOnLine(),
                    envelope: envelope(),
                    envelopeBearing: thrustBearing,
                    envelopeReach: thrustReach,
                    envelopeBurn: burn,
                    time: performance.now() / 1000,
                    envelopeExpanded: thrustExpanded,
                    attack: attackRosette(),
                    attackBearing,
                    attackExpanded,
                    bottomInsetPx: insetPx(),
                    pixelRatio: pixelRatio(),
                    attackBearingGuns:
                        attackAim === null || view.design === null
                            ? 0
                            : attackAim.turrets.filter((bears, t) => bears && view.design!.turrets[t]!.main).length +
                              attackAim.engines.filter(Boolean).length,
                    attackBearingSecondaries:
                        attackAim === null || view.design === null
                            ? 0
                            : attackAim.turrets.filter((bears, t) => bears && !view.design!.turrets[t]!.main).length,
                },
                camera,
                canvas.width,
                canvas.height,
            );
            stacked.view.end();
        }
        if (camera.scale !== scale) hooks.zoomed?.();
    };

    /**
     * Animate for as long as there is something to animate.
     *
     * Frames are asked for only while an engine is spooling or a round is in the
     * air, so a still picture costs nothing. There is no fixed step and nothing
     * to reproduce: this is a picture of a module, not a state of the world.
     */
    const animate = (now: number): void => {
        frameRequested = false;
        if (disposed) return;
        const design = doc.view.design;
        if (design === null) {
            lastFrame = 0;
            sound.hush();
            return;
        }
        const dt = lastFrame === 0 ? 0 : Math.min((now - lastFrame) / 1000, 0.1);
        lastFrame = now;
        demonstration.step(design, doc.selectedModules(), dt, attackAim);
        render();
        if (design !== soundDesign) {
            soundDesign = design;
            sound.redesigned();
        }
        // Sound's clock moves on a frame with none elapsed too, so a round fired on it is heard.
        soundTime += dt > 0 ? dt : 1 / 60;
        for (const t of demonstration.fired) sound.hearShot(design, t, design.turrets[t]?.gun.muzzleEnergy ?? 0, soundTime);
        demonstration.fired.length = 0;
        // Pointing at the thrust envelope burns the engines without the demonstration running.
        const sounding = demonstration.running || (sound.playing && thrustBearing !== null);
        sound.frame(snapshot, snapshot.ships[0] ?? null, 1, sounding, soundTime);
        if (sounding || turning) requestFrame();
        else lastFrame = 0;
    };

    function requestFrame(): void {
        if (frameRequested || disposed) return;
        frameRequested = true;
        window.requestAnimationFrame(animate);
    }

    /** Draw, and ask for frames again: a newly selected engine or gun has something to show, and a deselected one a plume to wind down. */
    const redraw = (): void => {
        render();
        requestFrame();
    };
    const changed = (): void => {
        hooks.changed();
        redraw();
    };

    const worldAt = (event: PointerEvent | WheelEvent): { x: number; y: number } => {
        const at = fromMiddle(canvas, event.clientX, event.clientY);
        return worldUnder(canvas, camera, at.px, at.py);
    };

    let drag: Drag | null = null;

    const sizes = (r: ReturnType<typeof resizedTo>): [number, number, number, number] => [r.length, r.width, r.dx, r.dy];

    /**
     * Size or turn the selected module to wherever the pointer is.
     *
     * Written through the same `updatePlacement` the panel's boxes use, so a
     * module sized by dragging and one sized by typing are the same edit — and a
     * shared part's size and facing change every copy, exactly as the panel says
     * they do. A resize also moves the module within its assembly so the
     * opposite face stays put, so every copy moves the same way — mirrored where
     * the copy is.
     * The facing has to be converted on the way in: what the pointer names is a
     * direction on screen, and a module inside a turned or mirrored assembly is
     * written in another frame.
     */
    const dragHandle = (event: PointerEvent): void => {
        if (drag === null || drag.kind === "pan" || drag.kind === "module") return;
        if (drag.kind === "turn") {
            const world = worldAt(event);
            const { pose } = drag;
            // The bearing the assembly's +x should take on screen, then the angle
            // that gives it written in the frame the instance is placed in.
            const bearing = facingTo(
                { kind: "structure", x: pose.x, y: pose.y, length: 0, width: 0 },
                world.x,
                world.y,
                event.altKey ? 0 : ANGLE_SNAP_DEGREES,
                anglesNow(),
            );
            const origin: ModuleOrigin = { path: drag.path, ...pose.written, instanceFrame: null };
            const angle = toPlacementAngle(origin, bearing);
            const next = updatePlacement(drag.from, drag.path, (p) => {
                const turned = { ...p } as AssemblyInstance;
                if (angle === 0) delete turned.angle;
                else turned.angle = angle;
                return turned;
            });
            if (next === null) return;
            if (drag.moved) doc.amend(next);
            else doc.apply(next);
            drag = { ...drag, moved: true };
            changed();
            return;
        }
        if (drag.kind === "step" || drag.kind === "stepTurn") {
            const world = worldAt(event);
            let next: Blueprint | null;
            if (drag.kind === "step") {
                const step = event.altKey ? 0 : snapMetres();
                const dx = snap(world.x - drag.startX, step);
                const dy = snap(world.y - drag.startY, step);
                if (dx === 0 && dy === 0 && !drag.moved) return;
                next = shiftRepeatStep(drag.from, drag.path, drag.first, dx, dy);
            } else {
                const { second } = drag;
                const bearing = facingTo(
                    { kind: "structure", x: second.x, y: second.y, length: 0, width: 0 },
                    world.x,
                    world.y,
                    event.altKey ? 0 : ANGLE_SNAP_DEGREES,
                    anglesNow(),
                );
                next = turnRepeatStep(drag.from, drag.path, drag.first, bearing - STEP_TURN_ARROW_OFFSET);
            }
            if (next === null) return;
            if (drag.moved) doc.amend(next);
            else doc.apply(next);
            drag = { ...drag, moved: true };
            changed();
            return;
        }
        if (drag.kind === "seam") {
            const { a, b, seam } = drag.pair;
            const world = worldAt(event);
            const moved = seamTo(a.spec, b.spec, seam, world.x, world.y, event.altKey ? 0 : snapMetres());
            const one = resizePlacement(drag.from, a.origin, ...sizes(moved.a), false);
            const both = one === null ? null : resizePlacement(one, b.origin, ...sizes(moved.b), false);
            if (both === null) return;
            if (drag.moved) doc.amend(both);
            else doc.apply(both);
            drag = { ...drag, moved: true };
            changed();
            return;
        }
        const path = doc.selection;
        const origin = doc.selectedOrigin();
        if (path === null || origin === null) return;
        const world = worldAt(event);
        let next: Blueprint | null;
        if (drag.kind === "tip") {
            if (isHullGun(drag.spec.kind)) {
                const barrelCalibres = barrelCalibresTo(drag.spec, world.x, world.y, event.altKey);
                next = updatePlacement(drag.from, path, (p) => ({ ...p, barrelCalibres }));
            } else if (readsReach(drag.spec.kind)) {
                const reach = clawReachTo(drag.spec, world.x, world.y, event.altKey ? 0 : snapMetres());
                next = updatePlacement(drag.from, path, (p) => ({ ...p, reach }));
            } else {
                const nozzle = nozzleTo(drag.spec, world.x, world.y, event.altKey ? 0 : snapMetres());
                next = updatePlacement(drag.from, path, (p) => ({ ...p, nozzle }));
            }
        } else if (drag.kind === "vertex") {
            // One corner to wherever the pointer is, the other two left alone. No
            // neighbour is pushed: a corner moves two edges at once and neither of
            // them squarely, so there is no face to carry one by.
            const point = landOrGrid(fieldNow(), world.x, world.y, snapWithin(event), event.altKey ? 0 : snapMetres());
            const moved = vertexTo(drag.spec, drag.handle.vertex ?? -1, point.x, point.y, 0);
            // A corner dragged onto the line between the other two is no module at
            // all, so the drag simply stops there rather than refusing the shape.
            if (moved === null) return;
            next = reshapePlacement(drag.from, origin, moved.vertices, moved.dx, moved.dy);
        } else if (drag.kind === "size") {
            const step = event.altKey ? 0 : snapMetres();
            const field = fieldNow();
            const within = snapWithin(event);
            // Neighbours move with the face unless Ctrl (⌘) asks for this module alone.
            const alone = event.ctrlKey || event.metaKey;
            // Shift sizes about the middle, keeping it where it was; a module on the
            // centre line is sized about it across the line, to stay on it, unless
            // Ctrl holds the opposite face where it is.
            const centred = event.shiftKey
                ? { along: true, across: true }
                : alone
                  ? { along: false, across: false }
                  : centreLineAxes(drag.spec);
            // A face lines up with any edge parallel to it, or the centre line; failing
            // that, the pointer may land on a corner or an edge it is near. Either way
            // a face landed on something is sized by where that is, not the grid.
            const lined = faceLanding(drag.spec, drag.handle, world.x, world.y, field, within, centred);
            const landed = lined.along || lined.across ? null : landing(field, world.x, world.y, within);
            const point = landed ?? lined;
            guides = lined.guides;
            const { length, width, dx, dy } = resizedTo(
                drag.spec,
                drag.handle,
                point.x,
                point.y,
                landed !== null ? 0 : { along: lined.along ? 0 : step, across: lined.across ? 0 : step },
                centred,
            );
            const push = !alone;
            next = resizePlacement(drag.from, origin, length, width, dx, dy, push);
        } else {
            const angle = toPlacementAngle(
                origin,
                facingTo(drag.spec, world.x, world.y, event.altKey ? 0 : ANGLE_SNAP_DEGREES, anglesNow()),
            );
            next = updatePlacement(drag.from, path, (p) => ({ ...p, angle }));
        }
        if (next === null) return;
        if (drag.moved) doc.amend(next);
        else doc.apply(next);
        drag = { ...drag, moved: true };
        changed();
    };

    /** Where an event is on the canvas, CSS pixels from its top left, as the rosettes are laid out. */
    const canvasPoint = (event: PointerEvent): { x: number; y: number } => {
        const rect = canvas.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    /** Pin the opened rosette's bearing to a point on it; its centre, or off it, leaves the pin where it was. */
    const pin = (x: number, y: number): void => {
        if (opened === "thrust") {
            const curve = envelope();
            const bearing =
                curve === null ? envelopeBearingAt(widthCss(), roomCss(), x, y, true) : envelopeSnapAt(curve, widthCss(), roomCss(), x, y);
            if (bearing === null) return;
            thrustBearing = bearing;
            thrustReach = envelopeReachAt(widthCss(), roomCss(), x, y, true);
            render();
        } else if (opened === "attack") {
            const bearing = attackBearingAt(widthCss(), roomCss(), x, y, true);
            if (bearing === null) return;
            pointAttack(bearing);
            redraw();
        }
    };

    const closeRosette = (): void => {
        opened = null;
        thrustBearing = null;
        thrustExpanded = false;
        attackExpanded = false;
        pointAttack(null);
        redraw();
    };

    /**
     * A press on a rosette opens it and pins the point pressed, so the pointer
     * is free to go elsewhere, and a touch screen, which has no hover, can use
     * it. A press off it while it is open closes it, and does nothing more.
     */
    const rosettePressed = (event: PointerEvent): boolean => {
        const { x, y } = canvasPoint(event);
        const width = widthCss();
        const room = roomCss();
        if (opened !== null) {
            const on = opened === "thrust" ? overEnvelope(width, room, x, y, true) : overAttack(width, room, x, y, true);
            if (!on) {
                closeRosette();
                return true;
            }
        } else if (event.button !== 0) {
            return false;
        } else if (envelope() !== null && overEnvelope(width, room, x, y, thrustExpanded)) {
            opened = "thrust";
            thrustExpanded = true;
        } else if (!thrustExpanded && attackRosette() !== null && overAttack(width, room, x, y, attackExpanded)) {
            opened = "attack";
            attackExpanded = true;
        } else {
            return false;
        }
        canvas.setPointerCapture(event.pointerId);
        pinning = true;
        pin(x, y);
        render();
        return true;
    };

    const pointerDown = (event: PointerEvent): void => {
        // A canvas is not focusable, so clicking it does not move focus off a
        // properties box on its own. Leaving focus there would keep that box out
        // of every refresh, and would swallow Delete, Escape and F, which are all
        // held back while something is being typed into.
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        if (rosettePressed(event)) return;
        const world = worldAt(event);
        canvas.setPointerCapture(event.pointerId);
        // The selection's own handles are tested before the layout under them: a
        // corner handle sits on the module's corner, and often over the neighbour
        // it abuts, so whichever is on top would otherwise decide whether a
        // resize or a drag of something else began.
        const handles = currentHandles();
        const grabbed = event.button === 1 ? -1 : handleAt(handles, world.x, world.y, cssScale());
        const pair = seamPair();
        if (grabbed >= 0 && pair !== null) {
            hooks.gestureEnded();
            drag = { kind: "seam", from: doc.blueprint, pair, moved: false };
            return;
        }
        const repeated = selectedRepeat() >= 2;
        const assembly = grabbed >= 0 ? selectedAssemblyPose(repeated ? 0 : undefined) : null;
        if (assembly !== null) {
            hooks.gestureEnded();
            const handle = handles[grabbed]!;
            const second = repeated ? selectedAssemblyPose(1) : null;
            if (second !== null && handle.kind === "step") {
                drag = {
                    kind: "step",
                    from: doc.blueprint,
                    path: assembly.path,
                    first: assembly.pose,
                    startX: world.x,
                    startY: world.y,
                    moved: false,
                };
            } else if (second !== null && handle.turnsStep === true) {
                drag = {
                    kind: "stepTurn",
                    from: doc.blueprint,
                    path: assembly.path,
                    first: assembly.pose,
                    second: second.pose,
                    moved: false,
                };
            } else {
                drag = { kind: "turn", from: doc.blueprint, path: assembly.path, pose: assembly.pose, moved: false };
            }
            return;
        }
        const spec = doc.view.modules[doc.selectedLoose()[0] ?? -1];
        if (grabbed >= 0 && spec !== undefined) {
            hooks.gestureEnded();
            const kind = handles[grabbed]!.kind;
            drag = {
                kind: kind === "rotate" ? "rotate" : kind === "tip" ? "tip" : kind === "vertex" ? "vertex" : "size",
                from: doc.blueprint,
                handle: handles[grabbed]!,
                spec,
                moved: false,
            };
            return;
        }
        const hit = moduleAt(doc.view.modules, world.x, world.y, LEFT_OUT_RADIUS_PX / cssScale());
        // Shift over a module adds it to the selection; shift over empty space
        // still pans, as does the middle button and a plain drag on empty space.
        // The one gesture this costs is panning by shift-dragging *from* a module,
        // which the other two cover.
        if (hit >= 0 && event.shiftKey && event.button !== 1) {
            doc.togglePath(doc.resolveClick(hit));
            changed();
            return;
        }
        // Panning leaves the selection alone; only a plain click on empty space
        // clears it, and that is decided on release.
        if (hit < 0 || event.button === 1 || event.shiftKey) {
            const deselect = hit < 0 && event.button === 0 && !event.shiftKey;
            const keep = deselect && refitting !== undefined && showRefit ? doc.takenDownAt(world.x, world.y) : -1;
            drag = { kind: "pan", x: event.clientX, y: event.clientY, deselect, keep };
            return;
        }
        // Pressing on something the selection already covers leaves the selection
        // alone, so that an assembly can be dragged as an assembly. Going *in* a level is
        // what a click does, and a click is a press that did not become a drag —
        // otherwise selecting a wing and then dragging it would quietly drag one
        // part of it instead, which is the difference between the two operations.
        const drill = doc.covers(hit);
        if (!drill) doc.selectAt(hit, doc.resolveClick(hit));
        hooks.gestureEnded();
        drag = moduleDrag(world.x, world.y, hit, drill);
        changed();
    };

    const hullAtZoom = (spec: ModuleSpec): boolean => snapsToHull(spec, camera.scale, Math.min(canvas.width, roomPx()));

    /** The selected module a drag would snap onto the hull, or null where it would go on the grid. */
    const hullHeld = (): number | null => {
        const loose = doc.selectedLoose();
        const spec = doc.view.modules[loose[0] ?? -1];
        if (spec === undefined || doc.selections.length !== 1 || doc.selectedAssemblyPath() !== null) return null;
        return hullAtZoom(spec) ? loose[0]! : null;
    };

    /**
     * A drag of whatever is selected, from a press at `x, y` on drawn module
     * `hit`. A single module goes onto the hull unless zoomed in close on it;
     * anything else goes on the grid.
     */
    const moduleDrag = (x: number, y: number, hit: number, drill: boolean): Drag => {
        const held = hullHeld();
        const grabbed = held === null ? -1 : doc.selectedLoose().includes(hit) ? hit : held;
        const spec = doc.view.modules[grabbed];
        const origin = doc.view.origins[grabbed];
        const mid = spec === undefined ? null : blockCentre(spec);
        return {
            kind: "module",
            from: doc.blueprint,
            startX: x,
            startY: y,
            corners: cornersOf(doc.view.modules.filter((_, i) => doc.covers(i))),
            moved: false,
            hit,
            drill,
            hull: spec === undefined || origin === undefined || mid === null ? null : { spec, origin, cx: mid.x, cy: mid.y },
        };
    };

    /**
     * Where a module dragged onto the hull lands, as the edit that puts it
     * there, or null where it is too far from the hull to snap and goes on the
     * grid instead.
     */
    const ontoHull = (moving: Extract<Drag, { kind: "module" }>, world: { x: number; y: number }): Blueprint | null => {
        const held = moving.hull;
        if (held === null) return null;
        const others = doc.view.modules.filter((_, i) => !doc.covers(i));
        const spot = hullSpot(others, held.spec, held.cx + world.x - moving.startX, held.cy + world.y - moving.startY, {
            reach: HULL_SNAP_PIXELS / cssScale(),
            within: SNAP_WITHIN_PIXELS / cssScale(),
            step: snapMetres(),
            keepFacing: true,
            centreLine: true,
        });
        return spot === null ? null : movedTo(moving.from, held.origin, held.spec, spot);
    };

    /** The pointer over a handle says what dragging it does. */
    const hoverCursor = (event: PointerEvent): void => {
        const world = worldAt(event);
        const handles = currentHandles();
        const cursor = cursorFor(handles[handleAt(handles, world.x, world.y, cssScale())]) ?? "";
        if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
    };

    /** The bounds of these drawn modules' outlines, or null if none of them is drawn. */
    const modulesBounds = (indices: readonly number[]): { minX: number; minY: number; maxX: number; maxY: number } | null => {
        const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        const corners: number[] = [];
        for (const i of indices) {
            const spec = doc.view.modules[i];
            if (spec === undefined) continue;
            const count = moduleOutline(spec, corners);
            for (let k = 0; k < count; k++) {
                bounds.minX = Math.min(bounds.minX, corners[k * 2]!);
                bounds.maxX = Math.max(bounds.maxX, corners[k * 2]!);
                bounds.minY = Math.min(bounds.minY, corners[k * 2 + 1]!);
                bounds.maxY = Math.max(bounds.maxY, corners[k * 2 + 1]!);
            }
        }
        return bounds.minX <= bounds.maxX ? bounds : null;
    };

    /** Pan a selection newly made out from under what is laid over the view, where there is room beside it. */
    const reveal = (): void => {
        const key = JSON.stringify(doc.selections);
        if (key === revealed) return;
        revealed = key;
        const box = covered;
        if (box === null) return;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        const corners: number[] = [];
        for (const i of doc.selectedModules()) {
            const spec = doc.view.modules[i];
            if (spec === undefined) continue;
            const count = moduleOutline(spec, corners);
            for (let k = 0; k < count; k++) {
                minX = Math.min(minX, corners[k * 2]!);
                maxX = Math.max(maxX, corners[k * 2]!);
                minY = Math.min(minY, corners[k * 2 + 1]!);
                maxY = Math.max(maxY, corners[k * 2 + 1]!);
            }
        }
        if (minX > maxX) return;
        const scale = cssScale();
        const cx = panTo ?? camera.x;
        const left = widthCss() / 2 + (minX - cx) * scale;
        const right = widthCss() / 2 + (maxX - cx) * scale;
        const top = canvas.height / pixelRatio() / 2 - (maxY - camera.y) * scale;
        const bottom = canvas.height / pixelRatio() / 2 - (minY - camera.y) * scale;
        if (right <= box.left - REVEAL_MARGIN_PX || bottom <= box.top || top >= box.top + box.height) return;
        // Clear of it on its left, as far as the view's left edge allows.
        const by = Math.min(right - (box.left - REVEAL_MARGIN_PX), left - REVEAL_MARGIN_PX);
        if (by > 0) panTo = cx + by / scale;
    };

    const pointerMove = (event: PointerEvent): void => {
        if (drag === null) {
            hoverCursor(event);
            const { x, y } = canvasPoint(event);
            if (pinning) {
                pin(x, y);
                return;
            }
            // An opened rosette shows its pin, not what the pointer passes over.
            if (opened !== null) return;
            const width = widthCss();
            const room = roomCss();
            // Grown while pointed at, and so kept until the pointer leaves it at the larger size.
            const curve = envelope();
            const expanded = curve !== null && overEnvelope(width, room, x, y, thrustExpanded);
            // Snapped to a thin spike of the holding curve the pointer is beside.
            const bearing = expanded ? envelopeSnapAt(curve, width, room, x, y) : null;
            const reach = expanded ? envelopeReachAt(width, room, x, y, true) : 1;
            if (bearing !== thrustBearing || expanded !== thrustExpanded || reach !== thrustReach) {
                thrustBearing = bearing;
                thrustReach = reach;
                thrustExpanded = expanded;
                render();
                // Frames while it burns, for the sound of it.
                requestFrame();
            }
            const onAttack = !expanded && attackRosette() !== null && overAttack(width, room, x, y, attackExpanded);
            const aimed = onAttack ? attackBearingAt(width, room, x, y, true) : null;
            if (aimed !== attackBearing || onAttack !== attackExpanded) {
                attackExpanded = onAttack;
                pointAttack(aimed);
                // Frames, for the guns firing.
                redraw();
            }
            return;
        }
        if (drag.kind === "pan") {
            if (event.clientX === drag.x && event.clientY === drag.y) return;
            const from = fromMiddle(canvas, drag.x, drag.y);
            const to = fromMiddle(canvas, event.clientX, event.clientY);
            panBetween(canvas, camera, from.px, from.py, to.px, to.py);
            drag = { kind: "pan", x: event.clientX, y: event.clientY, deselect: false, keep: -1 };
            easeFit = false;
            panTo = null;
            render();
            return;
        }
        if (drag.kind !== "module") {
            dragHandle(event);
            return;
        }
        const moving = drag;
        const world = worldAt(event);
        // Alt is no snapping at all, onto the hull or the grid.
        const hulled = event.altKey ? null : ontoHull(moving, world);
        if (hulled !== null) {
            // A click wobbles: it only becomes a drag once it has gone somewhere.
            const px = (world.x - moving.startX) * cssScale();
            const py = (world.y - moving.startY) * cssScale();
            if (!moving.moved && px * px + py * py < CLICK_SLOP_PX * CLICK_SLOP_PX) return;
            if (moving.moved) doc.amend(hulled);
            else doc.apply(hulled);
            drag = { ...moving, moved: true };
            changed();
            return;
        }
        const handle = selectedPosition(doc);
        if (handle === null) return;
        // The *displacement* snaps, not the position. A layout drawn on half-metre
        // offsets — which the authored ships are, since modules abut exactly —
        // would be dragged onto whole metres by an absolute grid and every abutting
        // face would part company. Snapping the movement keeps whatever offsets a
        // ship was designed with, and Alt escapes it entirely.
        const step = event.altKey ? 0 : snapMetres();
        let dx = snap(world.x - moving.startX, step);
        let dy = snap(world.y - moving.startY, step);
        // What should land on a neighbour is one of the moving modules' own
        // corners, wherever within them the drag was taken hold of, so the field
        // is tried against those rather than against the pointer.
        // Centred on the centre line first, then a corner on a neighbour or the line;
        // once centred, only a pull that keeps it so.
        const field = fieldNow();
        const within = snapWithin(event);
        const centre = centring(offsetBy(moving.corners, dx, dy), within);
        if (centre !== null) dy += centre;
        const pull = alignment(field, offsetBy(moving.corners, dx, dy), within);
        if (centre === null || pull.dy === 0) {
            dx = tidyMetres(dx + pull.dx);
            dy = tidyMetres(dy + pull.dy);
        } else dy = tidyMetres(dy);
        if (dx === 0 && dy === 0 && !moving.moved) return;
        const next = movePlacement(moving.from, handle.origin, dx, dy);
        if (next === null) return;
        if (moving.moved) doc.amend(next);
        else doc.apply(next);
        drag = { ...moving, moved: true };
        changed();
    };

    const endDrag = (): void => {
        pinning = false;
        // A press that never became a drag is a click, and a click on something
        // already selected goes in a level: assembly, then part of the assembly, then
        // nothing further.
        if (drag !== null && drag.kind === "module" && drag.drill && !drag.moved) {
            doc.selectAt(drag.hit, doc.resolveClick(drag.hit));
            changed();
        }
        if (drag !== null && drag.kind === "pan" && drag.deselect) {
            if (drag.keep >= 0) doc.keep(drag.keep);
            else doc.select(null);
            changed();
        }
        // Dropped on the other side of the centreline, or onto it or off it in mirror mode.
        if (drag !== null && drag.kind === "module" && drag.moved && sortSelection(doc)) changed();
        drag = null;
        if (guides.length > 0) {
            guides = [];
            render();
        }
        hooks.gestureEnded();
    };

    const pointerLeave = (): void => {
        if (opened !== null) return;
        if (thrustBearing === null && !thrustExpanded && attackBearing === null && !attackExpanded) return;
        thrustBearing = null;
        thrustExpanded = false;
        attackExpanded = false;
        pointAttack(null);
        render();
        requestFrame();
    };

    // A middle-drag pans, and is not the browser's scrolling, which starts with this rather than the pointer event.
    const mouseDown = (event: MouseEvent): void => {
        if (event.button === 1) event.preventDefault();
    };

    const wheel = (event: WheelEvent): void => {
        event.preventDefault();
        easeFit = false;
        panTo = null;
        const before = worldAt(event);
        camera.scale *= Math.exp(-event.deltaY * 0.0015);
        const after = worldAt(event);
        camera.x += before.x - after.x;
        camera.y += before.y - after.y;
        render();
        hooks.zoomed?.();
    };

    const cycleArcs = (): void => {
        arcs = nextArcs(arcs);
        render();
    };

    const keyDown = (event: KeyboardEvent): void => {
        const typing =
            document.activeElement instanceof HTMLInputElement ||
            document.activeElement instanceof HTMLTextAreaElement ||
            document.activeElement instanceof HTMLSelectElement;
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
            event.preventDefault();
            if (event.shiftKey) doc.redo();
            else doc.undo();
            hooks.gestureEnded();
            changed();
            return;
        }
        if (typing) return;
        if (event.key === "f" || event.key === "F") {
            fitPending = true;
            redraw();
        } else if (event.key.toLowerCase() === ARCS_KEY && !event.ctrlKey && !event.metaKey) {
            cycleArcs();
            hooks.viewChanged?.();
        } else if (event.key.toLowerCase() === SOUND_KEY && !event.ctrlKey && !event.metaKey) {
            sound.setEnabled(!sound.enabled);
            requestFrame();
        } else if (event.key === "Delete" || event.key === "Backspace") {
            if (doc.selection === null) return;
            event.preventDefault();
            hooks.deleteSelected();
        } else if (event.key === "Escape") {
            if (opened !== null) {
                event.preventDefault();
                closeRosette();
                return;
            }
            // Taken only with something to let go, so the page's menu opens on the next.
            if (doc.selection === null) return;
            event.preventDefault();
            doc.select(null);
            changed();
        }
    };

    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("pointermove", pointerMove);
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener("pointerleave", pointerLeave);
    canvas.addEventListener("mousedown", mouseDown);
    canvas.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", keyDown);
    // The canvas, not the window: the header rewrapping resizes it too.
    const resized = new ResizeObserver(() => {
        resize();
        render();
    });
    resized.observe(canvas);
    // Drawn once Pixi has started.
    const drawn = stacked.view.started.then((started) => started && render());
    stacked.onChange(render);

    return {
        camera,
        cssScale,
        get arcs() {
            return arcs;
        },
        get showRefit() {
            return showRefit;
        },
        snapMetres,
        envelope,
        visible: () => ({ x: camera.x, y: camera.y, width: canvas.width / camera.scale, height: canvas.height / camera.scale }),
        snapsToHull: hullAtZoom,
        pointAt: (clientX: number, clientY: number) => {
            const box = canvas.getBoundingClientRect();
            if (clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom) return null;
            const at = fromMiddle(canvas, clientX, clientY);
            return worldUnder(canvas, camera, at.px, at.py);
        },
        changed: redraw,
        fit: () => {
            fitPending = true;
            redraw();
        },
        show: (modules: readonly number[]) => {
            showPending = modules;
            redraw();
        },
        easeToNext: () => {
            demonstration.reset();
            easeFit = true;
        },
        cycleArcs,
        toggleRefit: () => {
            showRefit = !showRefit;
            render();
        },
        setBottomInset: (px: number) => {
            if (px === bottomInsetCss) return;
            bottomInsetCss = px;
            render();
        },
        setCovered: (box: DiagramBox | null) => {
            // Newly laid over the view, it is laid over the selection that brought it.
            if (covered === null) revealed = "";
            covered = box;
            redraw();
        },
        rosettesTop: () => {
            const rect = canvas.getBoundingClientRect();
            return envelopeBox(rect.width, max(1, rect.height - bottomInsetCss), false).top;
        },
        drawn,
        seat: () => {
            if (held === undefined) return null;
            const rect = canvas.getBoundingClientRect();
            const middle = { left: rect.left + rect.width / 2, top: rect.top + rect.height / 2 };
            return { ...fromFrame(held.frame, camera.x, camera.y), angle: held.frame.angle, scale: camera.scale / pixelRatio(), ...middle };
        },
        dispose: () => {
            disposed = true;
            canvas.removeEventListener("pointerdown", pointerDown);
            canvas.removeEventListener("pointermove", pointerMove);
            canvas.removeEventListener("pointerup", endDrag);
            canvas.removeEventListener("pointercancel", endDrag);
            canvas.removeEventListener("pointerleave", pointerLeave);
            canvas.removeEventListener("mousedown", mouseDown);
            canvas.removeEventListener("wheel", wheel);
            window.removeEventListener("keydown", keyDown);
            sound.dispose();
            resized.disconnect();
            stacked.remove();
        },
    };
}
