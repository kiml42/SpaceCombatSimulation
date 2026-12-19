import {
    isInstance,
    moduleOutline,
    placementAt,
    type AssemblyInstance,
    type Blueprint,
    type ModuleOrigin,
    type ModulePath,
    type ModuleSpec,
    type Placement,
} from "../sim/index.js";
import { addModuleTo, cloneBlueprint, instanceOf } from "./edit.js";

/**
 * Mirror mode: every part added goes into one assembly, the mirror group, placed
 * twice at the origin with the second copy reflected, so building one side of a
 * ship builds the other. The group is never picked as an assembly, so it cannot
 * be moved off the centreline; its parts are picked as parts. A part taken out
 * leaves a loose copy on each side, as taking a part out of any assembly does.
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

/** The unreflected copy of the mirror group, on the ship's own list. */
function plainCopy(blueprint: Blueprint, name: string): ModulePath | null {
    const index = blueprint.modules.findIndex((entry) => isInstance(entry) && entry.use === name && entry.mirror !== true);
    return index < 0 ? null : [{ index, copy: 0 }];
}

/**
 * Add a module to the mirror group, making the group if there is none. The
 * unreflected copy sits at the origin unturned, so the module is written where
 * it is to be drawn. The path is the module in that copy.
 */
export function addMirrored(blueprint: Blueprint, spec: ModuleSpec): { blueprint: Blueprint; path: ModulePath } | null {
    const name = mirrorGroup(blueprint);
    const existing = name === null ? null : plainCopy(blueprint, name);
    if (existing !== null) return addModuleTo(blueprint, existing, spec);

    const copy = cloneBlueprint(blueprint) as unknown as Writable;
    // A group with no plain copy left to add to, as only a hand-edited file has, is replaced rather than repaired.
    if (name !== null) {
        delete copy.assemblies![name];
        copy.modules = copy.modules.filter((entry) => !(isInstance(entry) && entry.use === name));
    }
    let made = "mirrored";
    for (let i = 2; copy.assemblies?.[made] !== undefined; i++) made = `mirrored ${i}`;
    copy.assemblies = { ...copy.assemblies, [made]: { modules: [spec], mirrorMode: true } };
    const index = copy.modules.length;
    copy.modules.push({ use: made, x: 0, y: 0 } as AssemblyInstance, { use: made, x: 0, y: 0, mirror: true } as AssemblyInstance);
    return {
        blueprint: copy as unknown as Blueprint,
        path: [
            { index, copy: 0, into: "assembly", assembly: made },
            { index: 0, copy: 0 },
        ],
    };
}

/** Whether a module overlaps its own reflection across the centreline by more than half its height. */
export function centred(spec: ModuleSpec): boolean {
    const outline: number[] = [];
    const corners = moduleOutline(spec, outline);
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < corners; k++) {
        const y = outline[k * 2 + 1]!;
        if (y < lo) lo = y;
        if (y > hi) hi = y;
    }
    const overlap = Math.min(hi, -lo) - Math.max(lo, -hi);
    return overlap > (hi - lo) / 2;
}

/**
 * A module of the mirror group made a single loose one, where its unreflected
 * copy is: what a centred part is, since its reflection would sit on it. A group
 * left empty goes. The path is the loose module.
 */
export function singleOut(blueprint: Blueprint, path: ModulePath): { blueprint: Blueprint; path: ModulePath } | null {
    const name = path[0]?.assembly;
    if (path.length !== 2 || name === undefined || blueprint.assemblies?.[name]?.mirrorMode !== true) return null;
    const spec = placementAt(blueprint, path);
    if (spec === null || isInstance(spec)) return null;

    const copy = cloneBlueprint(blueprint) as unknown as Writable;
    const group = copy.assemblies![name]!;
    group.modules.splice(path[1]!.index, 1);
    if (group.modules.length === 0) {
        delete copy.assemblies![name];
        if (Object.keys(copy.assemblies!).length === 0) delete copy.assemblies;
        copy.modules = copy.modules.filter((entry) => !(isInstance(entry) && entry.use === name));
    }
    const index = copy.modules.length;
    copy.modules.push(spec);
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
