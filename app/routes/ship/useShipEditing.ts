import { useReducer, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { EditorDocument } from "~/editor/document";
import { arrivingModule, removeCopy, removeInstance } from "~/editor/edit";
import { HULL_SNAP_PIXELS } from "~/editor/hullSnap";
import { mirrorSelection } from "~/editor/mirrorMode";
import { arrival, arriveAt, arriveOnHull, settled, type Arrival } from "~/editor/placing";
import type { ShipCanvas as Engine } from "~/editor/shipCanvas";
import { SNAP_WITHIN_PIXELS } from "~/editor/snapping";
import { designWarnings, ignoring, type DesignWarning } from "~/editor/warnings";
import { useStorage } from "~/features/storage/StorageContext";
import { cornerCut, shapeModule, type Blueprint, type ModuleSpec, type ShipModuleKind } from "~/sim/index";
import type { ShipEditing } from "./shipEditing";
import { DEFAULTS } from "./shipFields";

/** How far a press in Add a module moves, pixels, before it carries the module rather than clicking it. */
const CARRY_SLOP_PX = 4;
/** Whether mirror mode was last left on, for the next ship opened. */
const MIRROR_KEY = "scs2d.mirrorMode";

/** A ship's document being edited, its drawing, and what the page round them does to it. */
export interface ShipEdits {
    readonly editing: ShipEditing;
    /** The drawing, once it exists. */
    readonly engine: Engine | null;
    readonly setEngine: (engine: Engine | null) => void;
    /** Redraw the panels: the document, or the drawing, changed in place. */
    readonly changed: () => void;
    /** Redraw the panels and the ship. */
    readonly refresh: () => void;
    /** Go on with another ship. */
    readonly reopen: (blueprint: Blueprint) => void;
    /** Turn mirror mode on or off, for this ship and any opened after it: on, what is selected is mirrored too, where it can be. */
    readonly mirror: (on: boolean) => void;
    readonly undo: () => void;
    readonly redo: () => void;
    readonly deleteSelected: () => void;
    /** Everything it warns of as it stands. */
    readonly warnings: () => DesignWarning[];
    /** Ignore the warnings with these texts until they get worse, or stop ignoring them. */
    readonly ignoreWarnings: (texts: readonly string[], ignore: boolean) => void;
    readonly arriving: (kind: ShipModuleKind, triangle?: boolean) => ModuleSpec;
    readonly add: (kind: ShipModuleKind, triangle: boolean) => void;
    readonly carry: (kind: ShipModuleKind, triangle: boolean, pressed: ReactPointerEvent<HTMLElement>) => void;
}

/** Edit `doc`, each version kept as `filed` makes it. */
export function useShipEditing(doc: EditorDocument, filed: (blueprint: Blueprint) => Blueprint = (blueprint) => blueprint): ShipEdits {
    // The document is changed in place; this is what re-renders the panels when it is.
    const [, changed] = useReducer((n: number) => n + 1, 0);
    const [engine, setEngine] = useState<Engine | null>(null);
    const storage = useStorage();
    // Before the first render reads it.
    useState(() => doc.setMirrorMode(storage.getItem(MIRROR_KEY) === "on"));
    // Whether the next edit continues the last: a drag or a held arrow key is one undo step, not hundreds.
    const gesture = useRef(false);

    const refresh = (): void => {
        changed();
        engine?.changed();
    };
    const editing: ShipEditing = {
        doc,
        change: (next, continues = false) => {
            if (next === null) return;
            if (continues && gesture.current) doc.amend(filed(next));
            else doc.apply(filed(next));
            gesture.current = continues;
            refresh();
        },
        refresh,
        endGesture: () => {
            gesture.current = false;
        },
        snapMetres: () => engine?.snapMetres() ?? 0.5,
    };
    const deleteSelected = (): void => {
        const assembly = doc.selectedAssemblyPath();
        if (assembly !== null) return editing.change(removeInstance(doc.blueprint, assembly));
        const origin = doc.selectedOrigin();
        if (origin !== null) editing.change(removeCopy(doc.blueprint, origin));
    };
    const reopen = (blueprint: Blueprint): void => {
        doc.replace(filed(blueprint));
        engine?.easeToNext();
        gesture.current = false;
        refresh();
    };

    const mirror = (on: boolean): void => {
        doc.setMirrorMode(on);
        if (on) mirrorSelection(doc);
        gesture.current = false;
        storage.setItem(MIRROR_KEY, on ? "on" : "off");
        refresh();
    };

    const undo = (): void => {
        doc.undo();
        gesture.current = false;
        refresh();
    };
    const redo = (): void => {
        doc.redo();
        gesture.current = false;
        refresh();
    };

    /** A module of this kind as it arrives, sized for the ship (`sizedToShip`), as a triangle cut from that box where asked. */
    const arriving = (kind: ShipModuleKind, triangle = false): ModuleSpec => {
        const box = arrivingBox(kind);
        return triangle ? (shapeModule(box, cornerCut(box)) ?? box) : box;
    };
    const arrivingBox = (kind: ShipModuleKind): ModuleSpec => {
        const spec: ModuleSpec = { ...DEFAULTS[kind], x: 0, y: 0 };
        // The first module of a new ship is where it starts, at the size it starts at: the view is still the last ship's.
        if ((doc.blueprint.modules ?? []).length === 0) return spec;
        return arrivingModule(
            spec,
            engine?.visible() ?? { x: 0, y: 0, width: 100, height: 100 },
            editing.snapMetres(),
            doc.view.modules,
            doc.lastPicked(kind),
        );
    };

    /** Clicked in the list: on the hull wherever its kind goes, or where it arrives on a ship with no hull yet. */
    const add = (kind: ShipModuleKind, triangle: boolean): void => {
        if (carried.current) return;
        const arrived = arrival(doc, arriving(kind, triangle));
        if (arrived === null) return;
        const placed = settled(
            arrived,
            arriveOnHull(arrived, SNAP_WITHIN_PIXELS / (engine?.cssScale() ?? 1), editing.snapMetres()) ?? arrived.blueprint,
        );
        doc.apply(placed.blueprint);
        doc.selectAt(placed.drawn, placed.path);
        gesture.current = false;
        refresh();
    };

    // Set while a module carried in from the list is let go of, so the click that follows adds no second one.
    const carried = useRef(false);

    /**
     * Pressed in the list: a drag carries the module onto the drawing, snapping
     * onto the hull as it goes, and a press that goes nowhere is a click. Off
     * the drawing it is not on the ship, and let go of there it is not added.
     */
    const carry = (kind: ShipModuleKind, triangle: boolean, pressed: ReactPointerEvent<HTMLElement>): void => {
        if (pressed.button !== 0 || engine === null) return;
        const { clientX: x0, clientY: y0 } = pressed;
        const before = doc.selections.slice();
        const putBack = (): void => {
            doc.withdraw();
            doc.select(null);
            for (const path of before) doc.togglePath(path);
        };
        let arrived: Arrival | null = null;
        let started = false;
        let shown = false;
        const move = (event: PointerEvent): void => {
            if (!started) {
                if (Math.hypot(event.clientX - x0, event.clientY - y0) < CARRY_SLOP_PX) return;
                started = true;
                arrived = arrival(doc, arriving(kind, triangle));
            }
            if (arrived === null) return;
            const at = engine.pointAt(event.clientX, event.clientY);
            if (at === null) {
                if (!shown) return;
                putBack();
                shown = false;
            } else {
                const scale = engine.cssScale();
                const next = settled(
                    arrived,
                    arriveAt(
                        arrived,
                        at.x,
                        at.y,
                        HULL_SNAP_PIXELS / scale,
                        SNAP_WITHIN_PIXELS / scale,
                        editing.snapMetres(),
                        event.altKey || !engine.snapsToHull(arrived.spec),
                    ),
                );
                if (shown) doc.amend(next.blueprint);
                else doc.apply(next.blueprint);
                shown = true;
                doc.selectAt(next.drawn, next.path);
            }
            refresh();
        };
        const end = (cancelled: boolean): void => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", cancel);
            if (!started) return;
            if (cancelled && shown) putBack();
            gesture.current = false;
            carried.current = true;
            window.setTimeout(() => (carried.current = false));
            refresh();
        };
        const up = (): void => end(false);
        const cancel = (): void => end(true);
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", cancel);
    };

    const warnings = (): DesignWarning[] => designWarnings(doc.view.design, engine?.envelope() ?? null, doc.view.faulty);
    const ignoreWarnings = (texts: readonly string[], ignore: boolean): void =>
        editing.change(
            ignoring(
                doc.blueprint,
                warnings().filter((warning) => texts.includes(warning.text)),
                ignore,
            ),
        );

    return {
        warnings,
        ignoreWarnings,
        editing,
        engine,
        setEngine,
        changed,
        refresh,
        reopen,
        mirror,
        undo,
        redo,
        deleteSelected,
        arriving,
        add,
        carry,
    };
}
