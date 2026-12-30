import {
    expandWithOrigins,
    isCompanionCore,
    isInstance,
    moduleOutline,
    modulesOverlap,
    placementAt,
    type AssemblyInstance,
    type Blueprint,
    type ModuleOrigin,
    type ModulePath,
    type ModuleSpec,
    type Placement,
} from "../sim/index.js";
import type { EditorDocument } from "./document.js";
import { cloneBlueprint, instanceOf } from "./edit.js";

/**
 * Mirror mode: every part added goes into one assembly, the mirror group, placed
 * twice at the origin with the second copy reflected, so building one side of a
 * ship builds the other. The group holds the left side, +y, and its reflected copy
 * is the right; a part put on the right is written as its left-hand twin. The group
 * is never picked as an assembly, so it cannot be moved off the centreline; its
 * parts are picked as parts. A part taken out leaves a loose copy on each side, as
 * taking a part out of any assembly does.
 */

interface Writable {
    modules: Placement[];
    assemblies?: Record<string, { modules: Placement[]; mirrorMode?: boolean }>;
}

/** The name of the mirror group, or null on a ship without one. */
export function mirrorGroup(blueprint: Blueprint): string | null {
    for (const [name, assembly] of Object.entries(blueprint.assemblies ?? {})) if (assembly.mirrorMode === true) return name;
    return null;
}

/** Whether a path names a placed copy of the mirror group, which is never picked. */
export function isMirrorGroupInstance(blueprint: Blueprint, path: ModulePath): boolean {
    const placed = placementAt(blueprint, path);
    return placed !== null && isInstance(placed) && blueprint.assemblies?.[placed.use]?.mirrorMode === true;
}

/** The assembly a module was placed through, unless that is the mirror group. */
export function pickableInstanceOf(blueprint: Blueprint, origin: ModuleOrigin): ModulePath | null {
    const inner = instanceOf(origin);
    return inner === null || isMirrorGroupInstance(blueprint, inner) ? null : inner;
}

/** The index on the ship's own list of the mirror group's left copy, or its right one. */
function copyIndex(blueprint: Blueprint, name: string, left: boolean): number {
    return blueprint.modules.findIndex((entry) => isInstance(entry) && entry.use === name && (entry.mirror === true) !== left);
}

/** A module of the mirror group, in its left copy or its right one. */
function memberPath(blueprint: Blueprint, name: string, member: number, left: boolean): ModulePath {
    return [
        { index: copyIndex(blueprint, name, left), copy: 0, into: "assembly", assembly: name },
        { index: member, copy: 0 },
    ];
}

/** The middle of a module's height: above zero on the left of the centreline, below on the right. */
export function sideOf(spec: ModuleSpec): number {
    const { lo, hi } = heightOf(spec);
    return (lo + hi) / 2;
}

function heightOf(spec: ModuleSpec): { lo: number; hi: number } {
    const outline: number[] = [];
    const corners = moduleOutline(spec, outline);
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < corners; k++) {
        const y = outline[k * 2 + 1]!;
        if (y < lo) lo = y;
        if (y > hi) hi = y;
    }
    return { lo, hi };
}

/** A module written in the ship's frame, reflected across the centreline, as expansion reflects one. */
export function reflectSpec(spec: ModuleSpec): ModuleSpec {
    const out: ModuleSpec = { ...spec, y: spec.y === 0 ? 0 : -spec.y };
    if (spec.angle !== undefined) out.angle = spec.angle === 0 ? 0 : -spec.angle;
    if (spec.craftAngle !== undefined) out.craftAngle = spec.craftAngle === 0 ? 0 : -spec.craftAngle;
    const v = spec.vertices;
    if (v !== undefined) out.vertices = [v[0]!, -v[1]!, v[4]!, -v[5]!, v[2]!, -v[3]!];
    return out;
}

/**
 * Add a module to the mirror group, making the group if there is none. Its
 * copies sit at the origin, so the module is written where it is drawn, or as
 * its left-hand twin when it is on the right. The path is the module in the copy
 * it is drawn where it was put.
 */
export function addMirrored(blueprint: Blueprint, spec: ModuleSpec): { blueprint: Blueprint; path: ModulePath } | null {
    const left = sideOf(spec) >= 0;
    const written = left ? spec : reflectSpec(spec);
    const copy = cloneBlueprint(blueprint) as unknown as Writable;
    let name = mirrorGroup(blueprint);
    // A group missing either copy, as only a hand-edited file has, is replaced rather than repaired.
    if (name !== null && (copyIndex(blueprint, name, true) < 0 || copyIndex(blueprint, name, false) < 0)) {
        delete copy.assemblies![name];
        copy.modules = copy.modules.filter((entry) => !(isInstance(entry) && entry.use === name));
        name = null;
    }
    if (name === null) {
        name = "mirrored";
        for (let i = 2; copy.assemblies?.[name] !== undefined; i++) name = `mirrored ${i}`;
        copy.assemblies = { ...copy.assemblies, [name]: { modules: [], mirrorMode: true } };
        copy.modules.push({ use: name, x: 0, y: 0 } as AssemblyInstance, { use: name, x: 0, y: 0, mirror: true } as AssemblyInstance);
    }
    const members = copy.assemblies![name]!.modules;
    members.push(written);
    const out = copy as unknown as Blueprint;
    return { blueprint: out, path: memberPath(out, name, members.length - 1, left) };
}

/** Whether a module overlaps its own reflection across the centreline by more than half its height. */
export function centred(spec: ModuleSpec): boolean {
    const { lo, hi } = heightOf(spec);
    const overlap = Math.min(hi, -lo) - Math.max(lo, -hi);
    return overlap > (hi - lo) / 2;
}

/**
 * A module of the mirror group made a single loose one, where the copy picked
 * is: what a centred part is, since its reflection would sit on it. A group left
 * empty goes. The path is the loose module.
 */
export function singleOut(blueprint: Blueprint, path: ModulePath): { blueprint: Blueprint; path: ModulePath } | null {
    const name = path[0]?.assembly;
    if (path.length !== 2 || name === undefined || blueprint.assemblies?.[name]?.mirrorMode !== true) return null;
    const spec = placementAt(blueprint, path);
    if (spec === null || isInstance(spec)) return null;
    const onRight = path[0]!.index === copyIndex(blueprint, name, false);

    const copy = cloneBlueprint(blueprint) as unknown as Writable;
    const group = copy.assemblies![name]!;
    group.modules.splice(path[1]!.index, 1);
    if (group.modules.length === 0) {
        delete copy.assemblies![name];
        if (Object.keys(copy.assemblies!).length === 0) delete copy.assemblies;
        copy.modules = copy.modules.filter((entry) => !(isInstance(entry) && entry.use === name));
    }
    const index = copy.modules.length;
    copy.modules.push(onRight ? reflectSpec(spec) : spec);
    return { blueprint: copy as unknown as Blueprint, path: [{ index, copy: 0 }] };
}

/** A loose module on the ship's own list moved into the mirror group, where it is, gaining its reflection. */
export function joinMirror(blueprint: Blueprint, path: ModulePath): { blueprint: Blueprint; path: ModulePath } | null {
    const spec = path.length === 1 ? placementAt(blueprint, path) : null;
    if (spec === null || isInstance(spec)) return null;
    const copy = cloneBlueprint(blueprint) as unknown as Writable;
    copy.modules.splice(path[0]!.index, 1);
    return addMirrored(copy as unknown as Blueprint, spec);
}

/**
 * A module put somewhere new, sorted onto the side it is now on: a module of the
 * mirror group that has crossed the centreline is written as its left-hand twin.
 * In mirror mode, one of the group on the centreline is made single, and a
 * loose one off it joins the group. `path` names the copy that was put there.
 */
export function sortPlaced(blueprint: Blueprint, path: ModulePath, mirrorMode: boolean): { blueprint: Blueprint; path: ModulePath } {
    const same = { blueprint, path };
    const placed = placementAt(blueprint, path);
    if (placed === null || isInstance(placed)) return same;
    const name = path.length === 2 ? path[0]!.assembly : undefined;
    if (name !== undefined && blueprint.assemblies?.[name]?.mirrorMode === true) {
        const onRight = path[0]!.index === copyIndex(blueprint, name, false);
        // As drawn: on the right, the reflection of what is written.
        const drawn = onRight ? reflectSpec(placed) : placed;
        if (mirrorMode && centred(drawn)) return singleOut(blueprint, path) ?? same;
        if (sideOf(placed) >= 0) return same;
        const copy = cloneBlueprint(blueprint) as unknown as Writable;
        const member = path[1]!.index;
        copy.assemblies![name]!.modules[member] = reflectSpec(placed);
        const out = copy as unknown as Blueprint;
        // The copy it is drawn in is the other one now, its twin taking its place.
        return { blueprint: out, path: memberPath(out, name, member, onRight) };
    }
    if (mirrorMode && path.length === 1 && !centred(placed)) return joinMirror(blueprint, path) ?? same;
    return same;
}

/**
 * The selected modules sorted onto their sides after a drag (`sortPlaced`), in
 * the same undo step, and still selected. Whether anything changed.
 */
export function sortSelection(doc: EditorDocument): boolean {
    return changeSelected(
        doc,
        (blueprint, path) => sortPlaced(blueprint, path, doc.mirrorMode),
        (blueprint) => doc.amend(blueprint),
    );
}

/**
 * The selected loose modules moved into the mirror group, as turning mirror mode
 * on does, in one undo step and still selected: those off the centreline, with
 * nothing where their reflections would go. Whether any were.
 */
export function mirrorSelection(doc: EditorDocument): boolean {
    return changeSelected(
        doc,
        (blueprint, path) => (canJoin(blueprint, path) ? joinMirror(blueprint, path) : null) ?? { blueprint, path },
        (blueprint) => doc.apply(blueprint),
    );
}

/** Whether a loose module may join the mirror group with its reflection clear of every module, itself included. */
function canJoin(blueprint: Blueprint, path: ModulePath): boolean {
    const spec = path.length === 1 ? placementAt(blueprint, path) : null;
    if (spec === null || isInstance(spec) || isCompanionCore(spec)) return false;
    const reflected = reflectSpec(spec);
    return !expandWithOrigins(blueprint).modules.some((other) => modulesOverlap(reflected, other));
}

/** Each selected module changed in turn, then what came of it all kept, with the same modules selected. Whether anything changed. */
function changeSelected(
    doc: EditorDocument,
    change: (blueprint: Blueprint, path: ModulePath) => { blueprint: Blueprint; path: ModulePath },
    keep: (blueprint: Blueprint) => void,
): boolean {
    const before = doc.blueprint;
    const picked = doc.selections.slice();
    let blueprint = before;
    const sorted: { id: number | undefined; path: ModulePath; left: boolean }[] = [];
    for (const each of picked) {
        const id = placementAt(before, each)?.id;
        // Found again by id, since sorting one can move another along its list.
        const path = id === undefined ? each : (pathOf(blueprint, id, isLeft(before, each)) ?? each);
        const next = change(blueprint, path);
        blueprint = next.blueprint;
        sorted.push({ id, path: next.path, left: isLeft(blueprint, next.path) });
    }
    if (blueprint === before) return false;
    keep(blueprint);
    const paths = sorted.map(({ id, path, left }) => (id === undefined ? path : (pathOf(doc.blueprint, id, left) ?? path)));
    doc.select(null);
    const first = paths[0];
    if (first !== undefined) {
        doc.selectAt(drawnAt(doc.blueprint, first), first);
    }
    for (const path of paths.slice(1)) doc.togglePath(path);
    return true;
}

/** Whether a path goes through the mirror group's left copy, or through no copy of it. */
function isLeft(blueprint: Blueprint, path: ModulePath): boolean {
    const name = path.length === 2 ? path[0]!.assembly : undefined;
    return name === undefined || blueprint.assemblies?.[name]?.mirrorMode !== true || path[0]!.index !== copyIndex(blueprint, name, false);
}

/** Where a placement with this id is now, on the ship's own list or in the mirror group's left or right copy, or null. */
function pathOf(blueprint: Blueprint, id: number, left: boolean): ModulePath | null {
    const top = blueprint.modules.findIndex((entry) => entry.id === id);
    if (top >= 0) return [{ index: top, copy: 0 }];
    const name = mirrorGroup(blueprint);
    if (name === null) return null;
    const member = blueprint.assemblies![name]!.modules.findIndex((entry) => entry.id === id);
    return member < 0 ? null : memberPath(blueprint, name, member, left);
}

/** Which drawn module a path names, through the very copies it names; -1 for none. */
export function drawnAt(blueprint: Blueprint, path: ModulePath): number {
    return expandWithOrigins(blueprint).origins.findIndex(
        (origin) =>
            origin.path.length === path.length &&
            origin.path.every((step, k) => step.index === path[k]!.index && step.copy === path[k]!.copy),
    );
}

/** Which side of the mirror group a path picks a module on, or null for one not directly in it. */
export function mirrorSide(blueprint: Blueprint, path: ModulePath): "left" | "right" | null {
    const name = path.length === 2 ? path[0]!.assembly : undefined;
    if (name === undefined || blueprint.assemblies?.[name]?.mirrorMode !== true) return null;
    return isLeft(blueprint, path) ? "left" : "right";
}
