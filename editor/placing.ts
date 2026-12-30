import {
    blockCentre,
    expandWithOrigins,
    math,
    moduleOutline,
    samePlacement,
    type Blueprint,
    type ModuleKind,
    type ModuleOrigin,
    type ModulePath,
    type ModuleSpec,
} from "../sim/index.js";
import type { EditorDocument } from "./document.js";
import { addModule, addModuleTo, instanceOf, snap, toPlacementAngle } from "./edit.js";
import { halfTurnPositive, hullSpot, movedTo, type HullSpot } from "./hullSnap.js";
import { addMirrored, drawnAt, sortPlaced } from "./mirrorMode.js";
import { exhaustLeaving } from "./stats.js";

/**
 * Putting a new module on the ship: clicked in the list, it goes somewhere
 * sensible on the hull for its kind; dragged in, wherever the pointer takes it,
 * snapping onto the hull as a drag of one already there does.
 */

/** A module about to be added: the blueprint with it in, and where and how it is drawn there. */
export interface Arrival {
    readonly blueprint: Blueprint;
    readonly path: ModulePath;
    /** Which drawn module it is, in the layout `blueprint` expands to. */
    readonly drawn: number;
    readonly spec: ModuleSpec;
    readonly origin: ModuleOrigin;
    /** The modules drawn before it arrived, which it lands against. */
    readonly others: readonly ModuleSpec[];
    /** Whether it went into the mirror group, and so is single again where it lands centred (`settled`). */
    readonly mirrored: boolean;
}

/**
 * The blueprint with `spec` added to it, and where it is drawn, or null where
 * it cannot be added. With an assembly selected it goes into that assembly, at
 * its origin, facing the way it would on the ship, and so into every copy;
 * otherwise in mirror mode, into the mirror group.
 */
export function arrival(doc: EditorDocument, spec: ModuleSpec): Arrival | null {
    const into = doc.selectedAssemblyPath();
    let added: { blueprint: Blueprint; path: ModulePath } | null;
    let copy: ModulePath | null = null;
    if (into !== null) {
        const member = memberOf(doc, into);
        const frame = member < 0 ? null : doc.view.origins[member]!;
        const written = {
            ...spec,
            x: 0,
            y: 0,
            ...(frame === null ? {} : { angle: halfTurnPositive(toPlacementAngle(frame, spec.angle ?? 0)) }),
        };
        added = addModuleTo(doc.blueprint, into, written);
        copy = frame?.path.slice(0, into.length) ?? null;
    } else if (doc.mirrorMode) {
        added = addMirrored(doc.blueprint, spec);
        // The unreflected copy, which is drawn where the module is written.
        if (added !== null) copy = added.path.slice(0, 1);
    } else {
        added = addModule(doc.blueprint, spec);
    }
    if (added === null) return null;
    let expansion;
    try {
        expansion = expandWithOrigins(added.blueprint);
    } catch {
        return null;
    }
    // The copy that was selected, not whichever one the layout drew first.
    const sameCopy = (path: ModulePath): boolean =>
        copy === null || copy.every((step, k) => step.index === path[k]?.index && step.copy === path[k]?.copy);
    const drawn = expansion.origins.findIndex((origin) => samePlacement(origin.path, added.path) && sameCopy(origin.path));
    if (drawn < 0) return null;
    return {
        blueprint: added.blueprint,
        path: added.path,
        drawn,
        spec: expansion.modules[drawn]!,
        origin: expansion.origins[drawn]!,
        others: doc.view.modules,
        mirrored: into === null && doc.mirrorMode,
    };
}

/**
 * Where an arrived module has been put, settled: one in the mirror group goes on
 * the side it was put on, or single where it is meant for the centreline (`sortPlaced`).
 */
export function settled(arrived: Arrival, blueprint: Blueprint): { blueprint: Blueprint; path: ModulePath; drawn: number } {
    const same = { blueprint, path: arrived.path, drawn: arrived.drawn };
    if (!arrived.mirrored) return same;
    try {
        const sorted = sortPlaced(blueprint, arrived.path, true);
        if (sorted.blueprint === blueprint) return same;
        const drawn = drawnAt(sorted.blueprint, sorted.path);
        return drawn < 0 ? same : { ...sorted, drawn };
    } catch {
        return same;
    }
}

/** A drawn module of the selected assembly: the one picked out where there is one. */
export function memberOf(doc: EditorDocument, instance: ModulePath): number {
    const own = (i: number) => {
        const inner = instanceOf(doc.view.origins[i]!);
        return inner !== null && samePlacement(inner, instance);
    };
    const grabbed = doc.highlightedModules().find(own);
    return grabbed ?? doc.view.origins.findIndex((_, i) => own(i));
}

/**
 * The module arrived with its block's middle at `x, y`: on the hull where that
 * is within `reach` metres of it, and otherwise just there, as it came.
 * `free` leaves the hull out, as Alt does.
 */
export function arriveAt(arrived: Arrival, x: number, y: number, reach: number, within: number, step: number, free = false): Blueprint {
    const spot =
        (free ? null : hullSpot(arrived.others, arrived.spec, x, y, { reach, within, step, centreLine: true })) ??
        under(arrived.spec, x, y, step);
    return movedTo(arrived.blueprint, arrived.origin, arrived.spec, spot) ?? arrived.blueprint;
}

/** Where a module goes with its block's middle at a point, turned as it is, its position on the grid. */
function under(spec: ModuleSpec, x: number, y: number, step: number): HullSpot {
    const block = blockCentre(spec);
    return { x: snap(spec.x + x - block.x, step), y: snap(spec.y + y - block.y, step), angle: spec.angle ?? 0 };
}

/** Kinds that go at the bow: what fires or reaches forward. */
const BOW: ReadonlySet<ModuleKind> = new Set<ModuleKind>(["hullGun", "railGun", "hullBeam", "plasmaLance", "claw", "warhead"]);
/** Kinds that go on top: turrets, which see all round from there. */
const TOP: ReadonlySet<ModuleKind> = new Set<ModuleKind>(["turret", "beamTurret"]);

/** The share of an engine's exhaust that must leave the ship for a clicked engine to go flame aft there. */
const CLEAR_FLAME = 0.999;

/**
 * The module arrived somewhere sensible on the hull for its kind, or null on a
 * ship with nothing to put it against: an engine behind, a forward weapon or
 * a claw ahead, a turret on one side, and anything else on the other.
 */
export function arriveOnHull(arrived: Arrival, within: number, step: number): Blueprint | null {
    const { others, spec } = arrived;
    if (others.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    // The back of the hull, not of the engines already on it.
    let hullX = Infinity;
    const outline: number[] = [];
    for (const module of others) {
        const corners = moduleOutline(module, outline);
        for (let k = 0; k < corners; k++) {
            const px = outline[k * 2]!;
            const py = outline[k * 2 + 1]!;
            if (module.kind !== "engine" && px < hullX) hullX = px;
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
        }
    }
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const reach = maxX - minX + maxY - minY;
    if (spec.kind === "engine") {
        // Flame aft against the back of the hull, hanging past a corner where the back is full, before any other way round.
        const back = Number.isFinite(hullX) ? hullX : minX;
        // Only where its flame gets clear of the ship: a spot facing aft partway up the hull would fire into it.
        const clear = (spot: HullSpot): boolean => exhaustLeaving([...others, { ...spec, ...spot }], others.length) > CLEAR_FLAME;
        const aft = hullSpot(others, { ...spec, angle: math.PI }, back, midY, { reach, within, step, facingOnly: true, accept: clear });
        if (aft !== null) return movedTo(arrived.blueprint, arrived.origin, spec, aft);
    }
    const target =
        spec.kind === "engine"
            ? { x: minX, y: midY }
            : BOW.has(spec.kind)
              ? { x: maxX, y: midY }
              : TOP.has(spec.kind)
                ? { x: midX, y: maxY }
                : { x: midX, y: minY };
    // Anywhere on the ship will do, the nearest face to where its kind goes first.
    const spot = hullSpot(others, spec, target.x, target.y, { reach, within, step });
    return spot === null ? null : movedTo(arrived.blueprint, arrived.origin, spec, spot);
}
