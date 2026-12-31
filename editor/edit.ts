import {
    ROBOT_BERTH_PITCH,
    blockCentre,
    bodySpec,
    compileDraft,
    degreesToRadians,
    expandWithOrigins,
    foldAngle,
    isInstance,
    insideOutline,
    moduleCentre,
    moduleOutline,
    moduleProblem,
    triangleBounds,
    samePlacement,
    math,
    placementAt,
    pushNeighbours,
    radiansToDegrees,
    padFighterNames,
    readsCraftAngle,
    readsDocked,
    stowWithin,
    renamePadFighter,
    slipwayProblem,
    type Assembly,
    type AssemblyInstance,
    type AssemblyStep,
    type Frame,
    type Blueprint,
    type ModuleOrigin,
    type ModulePath,
    type ModuleSpec,
    type PathStep,
    type ShipDesign,
    type Placement,
    expandBlueprint,
    isCompanionCore,
} from "../sim/index.js";
import { snapStep } from "../render/camera.js";

const { cos, sin, round, ceil, min, max, normalizeAngle, PI } = math;

/**
 * Edits to a layout, as values.
 *
 * Every operation here takes a blueprint and returns a new one rather than
 * changing the one it was given. That is what makes undo a stack of
 * blueprints rather than a stack of inverse operations, and a stack of
 * inverse operations is where an editor's hardest bugs live: every action
 * needs an exact opposite, and the one that is subtly wrong corrupts the
 * document several steps after the mistake was made. A layout is a few
 * kilobytes of JSON, so keeping whole copies costs nothing worth counting.
 *
 * These are edits to how a layout is *written*, not to what it compiles to,
 * which is why they live out here and not in `sim/`. The rules about what a
 * module is and what it weighs belong to the simulation; where the text of a
 * placement sits in a file belongs to the editor.
 */

/** A blueprint under the editor's hand, with the readonly promises relaxed. */
interface MutableBlueprint {
    name: string;
    modules: Placement[];
    assemblies?: Record<string, { modules: Placement[]; notes?: string }>;
    notes?: string;
}

/** The last hop into an assembly on a path, which is where its definition begins. */
function enteredAssembly(path: ModulePath): { step: PathStep; at: number } | null {
    for (let i = path.length - 1; i >= 0; i--) {
        const step = path[i]!;
        if (step.into === "assembly") return { step, at: i };
    }
    return null;
}

/**
 * Which placement puts *this copy* of a drawn module where it is, and the
 * frame that placement was written in.
 *
 * Usually the module itself. But when a module is the whole of an assembly —
 * which is what a shared part is, and what duplicating one produces — the
 * module sits at its assembly's origin and each instance carries a position of
 * its own, so the unit on the ship is the copy. Deleting, duplicating and
 * mirroring it act on the copy, and resizing it pushes the copy's neighbours.
 *
 * Moving does not: a selected module moves within its assembly, so every copy
 * alike, and a copy is moved and turned by selecting its assembly, which
 * Duplicate and Mirror leave selected.
 */
export interface PositionHandle {
    /** Addressed as an origin, so the same move and edit functions work on it. */
    origin: ModuleOrigin;
    /** Whether it moves this copy alone rather than every copy at once. */
    perCopy: boolean;
}

export function positionHandle(blueprint: Blueprint, origin: ModuleOrigin): PositionHandle {
    const own: PositionHandle = { origin, perCopy: false };
    const entered = enteredAssembly(origin.path);
    // Not placed through an assembly at all, or placed deeper inside one than
    // its own module list — either way the module carries its own position.
    if (entered === null || origin.path.length - entered.at !== 2) return own;

    const assembly = blueprint.assemblies?.[entered.step.assembly ?? ""];
    // An assembly holding more than this one module is a *assembly*, and dragging
    // one part of an assembly has to move that part rather than the whole assembly.
    // The mirror group is never moved, so its parts are moved as parts.
    if (assembly === undefined || assembly.modules.length !== 1 || assembly.mirrorMode === true) return own;

    const frame = origin.instanceFrame;
    if (frame === null) return own;
    return {
        origin: {
            // The instance named as a leaf, with the hop into its assembly dropped:
            // a path ending in that hop would describe the assembly's contents
            // rather than the instance, and would compare equal across every
            // instance of it.
            path: [...origin.path.slice(0, entered.at), { index: entered.step.index, copy: entered.step.copy }],
            rotation: frame.rotation,
            mirrored: frame.mirrored,
            instanceFrame: null,
        },
        perCopy: true,
    };
}

/**
 * A deep copy, through JSON.
 *
 * A blueprint is exactly the data a blueprint file holds — that is the whole
 * point of the format — so a round trip through JSON cannot lose anything that
 * would survive being saved, which makes this the copy with the smallest gap
 * between what it preserves and what matters.
 */
export function cloneBlueprint(blueprint: Blueprint): Blueprint {
    return JSON.parse(JSON.stringify(blueprint)) as Blueprint;
}

/** The list a path's last step indexes into, within a blueprint being edited. */
function containing(blueprint: MutableBlueprint, path: ModulePath): { list: Placement[]; index: number } | null {
    let list: Placement[] = blueprint.modules;
    for (let i = 0; i < path.length; i++) {
        const step = path[i]!;
        const entry = list[step.index];
        if (entry === undefined) return null;
        if (i === path.length - 1) return { list, index: step.index };
        if (!isInstance(entry)) return null;
        const assembly = blueprint.assemblies?.[entry.use];
        if (assembly === undefined) return null;
        list = assembly.modules;
    }
    return null;
}

/**
 * Apply `change` to the placement a path names, returning a new blueprint —
 * or null if the path no longer leads anywhere, which is what a selection held
 * across an edit that removed something looks like.
 */
export function updatePlacement(blueprint: Blueprint, path: ModulePath, change: (placement: Placement) => Placement): Blueprint | null {
    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const found = containing(copy, path);
    if (found === null) return null;
    found.list[found.index] = change(found.list[found.index]!);
    return copy as unknown as Blueprint;
}

/**
 * Set the craft a pad or slipway builds, or clear it with null, which clears
 * whether it sets out docked, how many it keeps, whether it builds only
 * anchored and which way a slipway lays it out too. A pad or fighter bay given its first fighter sets out with one docked, and a
 * slipway is turned to lay its ship out a way it fits (`berthed`). The craft
 * is copied into the hangar unless it is the ship itself, what it builds with
 * it; the hangar is flat, and loses whatever nothing names any more.
 */
export function dockFighter(blueprint: Blueprint, path: ModulePath, fighter: Blueprint | null): Blueprint | null {
    const next = updatePlacement(blueprint, path, (placement) => {
        if (isInstance(placement)) return placement;
        const { craft: was, docked, keep, craftAngle, buildAnchored, ...rest } = placement;
        if (fighter === null) return rest;
        const pointed = {
            ...rest,
            craft: fighter.name,
            ...(!readsDocked(rest.kind)
                ? {}
                : was === undefined
                  ? { docked: rest.kind === "fighterBay" ? 1 : true }
                  : docked === undefined
                    ? {}
                    : { docked }),
            ...(keep === undefined ? {} : { keep }),
            ...(craftAngle === undefined ? {} : { craftAngle }),
            ...(buildAnchored === undefined ? {} : { buildAnchored }),
        };
        // No more set out stowed than the bay holds of what it now names.
        stowWithin(pointed, fighter);
        return pointed;
    });
    if (next === null) return null;
    const hangar: Record<string, Blueprint> = { ...next.hangar };
    if (fighter !== null && fighter.name !== blueprint.name) {
        const { hangar: carried, ...craft } = cloneBlueprint(fighter);
        hangar[fighter.name] = craft;
        for (const [name, design] of Object.entries(carried ?? {})) hangar[name] ??= design;
    }
    const named = new Set<string>();
    const queue: Blueprint[] = [next];
    while (queue.length > 0) {
        for (const name of padFighterNames(queue.pop()!)) {
            if (named.has(name)) continue;
            named.add(name);
            if (hangar[name] !== undefined) queue.push(hangar[name]);
        }
    }
    // One of the ship's own name is never built: the ship builds itself.
    for (const name of Object.keys(hangar)) if (!named.has(name) || name === next.name) delete hangar[name];
    const { hangar: __, ...rest } = next;
    const docked = Object.keys(hangar).length > 0 ? { ...rest, hangar } : rest;
    const kind = (placementAt(docked, path) as ModuleSpec | null)?.kind;
    return fighter !== null && kind !== undefined && readsCraftAngle(kind) ? berthed(docked, path, fighter) : docked;
}

/**
 * The slipway at `path` turned to build `craft`, when it cannot as it lies:
 * bow first if that fits, or else side first, either way round. As it was
 * when it already can, or when no way round can.
 */
function berthed(blueprint: Blueprint, path: ModulePath, craft: Blueprint): Blueprint {
    let design: ShipDesign;
    try {
        design = compileDraft(craft.name === blueprint.name ? blueprint : craft);
    } catch {
        return blueprint;
    }
    const fits = (candidate: Blueprint): boolean => {
        const { modules, origins } = expandWithOrigins(candidate);
        return origins.every((origin, i) => !samePlacement(origin.path, path) || slipwayProblem(design, modules[i]!, modules) === null);
    };
    try {
        if (fits(blueprint)) return blueprint;
        for (const turn of [0, PI / 2, -PI / 2]) {
            const turned = updatePlacement(blueprint, path, (placement) => {
                if (isInstance(placement)) return placement;
                const { craftAngle: _, ...rest } = placement;
                return turn === 0 ? rest : { ...rest, craftAngle: turn };
            });
            if (turned !== null && fits(turned)) return turned;
        }
    } catch {
        // A layout that does not expand has no slipway to fit anything through.
    }
    return blueprint;
}

/** The ship under another name, and building itself still under it. */
export function renameShip(blueprint: Blueprint, name: string): Blueprint {
    const was = blueprint.name;
    const renamed = { ...blueprint, name };
    // A hangar's design of either name makes what the name meant ambiguous, so it is left as it was.
    if (name === was || blueprint.hangar?.[name] !== undefined || blueprint.hangar?.[was] !== undefined) return renamed;
    const out = renamePadFighter(renamed, was, name);
    if (out.hangar === undefined) return out;
    return {
        ...out,
        hangar: Object.fromEntries(Object.entries(out.hangar).map(([k, design]) => [k, renamePadFighter(design, was, name)])),
    };
}

/**
 * Delete the copy that was selected, rather than the part it is a copy of.
 *
 * The same split as `positionHandle`, and for the same reason: when a module
 * is the whole of an assembly, the unit on the ship is the *copy*, so deleting
 * one should leave the others. Deleting the shared module instead made every
 * copy vanish at once, which is never what pressing Delete on one of them
 * meant. When the assembly holds other modules, the module is part of an assembly
 * and deleting it takes it out of every copy of that assembly, which is what
 * deleting part of an assembly has to mean.
 *
 * Taking the last instance takes the assembly with it, so a layout does not
 * accumulate definitions nothing places.
 */
export function removeCopy(blueprint: Blueprint, origin: ModuleOrigin): Blueprint | null {
    const handle = positionHandle(blueprint, origin);
    const removed = removePlacement(blueprint, handle.origin.path);
    if (removed === null || !handle.perCopy) return removed;

    const name = enteredAssembly(origin.path)?.step.assembly;
    if (name === undefined || countInstances(removed, name) > 0) return removed;
    const copy = removed as unknown as MutableBlueprint;
    delete copy.assemblies?.[name];
    return copy as unknown as Blueprint;
}

/**
 * Delete a placed assembly, and any definition that leaves placed by nothing:
 * its own, and those only it placed, however deep.
 */
export function removeInstance(blueprint: Blueprint, path: ModulePath): Blueprint | null {
    const placed = placementAt(blueprint, path);
    if (placed === null || !isInstance(placed)) return null;
    const removed = removePlacement(blueprint, path);
    if (removed === null) return null;
    const copy = removed as unknown as MutableBlueprint;
    const unplaced = [placed.use];
    while (unplaced.length > 0) {
        const name = unplaced.pop()!;
        const definition = copy.assemblies?.[name];
        if (definition === undefined || countInstances(removed, name) > 0) continue;
        delete copy.assemblies![name];
        for (const entry of definition.modules) if (isInstance(entry)) unplaced.push(entry.use);
    }
    return removed;
}

/** Drop the placement a path names. Every copy of it goes with it. */
export function removePlacement(blueprint: Blueprint, path: ModulePath): Blueprint | null {
    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const found = containing(copy, path);
    if (found === null) return null;
    found.list.splice(found.index, 1);
    return copy as unknown as Blueprint;
}

/** What is on screen, in the blueprint's frame: its middle, and its size, metres. */
export interface InView {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** The round factors a new module's usual size is scaled by to fit a ship, in each power of ten. */
const SHIP_SCALES = [1, 2, 5];

/**
 * How much module a ship holds, m², for which every module's usual size is
 * the right one: about a stock corvette, which has room for several of each.
 * What is added to a bare core comes at a fifth of its usual length and width.
 */
const USUAL_SHIP_AREA = 196;

/**
 * The share of the view's narrower side a module must fill across its own
 * narrower side before a drag moves it on the grid rather than onto the hull:
 * zoomed in that close, it is being laid out by hand.
 */
export const GRID_FROM_VIEW = 0.4;

/** An editor view's narrower side, pixels, as `neatSides` reckons the grid a module is laid out on. */
const VIEW_PX = 800;

/**
 * The length that twice every grid step a module this narrow is laid out on
 * divides into: the coarsest step, once it fills `GRID_FROM_VIEW` of the view,
 * and every finer one. A side a multiple of it, centred on the grid, has both
 * edges on the grid at any zoom close enough to place it by hand.
 */
function sideQuantum(narrow: number): number {
    const coarsest = snapStep((GRID_FROM_VIEW * VIEW_PX) / narrow);
    const power = 10 ** Math.floor(Math.log10(coarsest) + 1e-9);
    const lead = Math.round(coarsest / power);
    // Steps run 1, 2, 5 in each power of ten, so a 5 needs 2 × 10 and the 4 of the 2 below it.
    return tidy((lead === 1 ? 2 : lead === 2 ? 4 : 20) * power);
}

/** `spec` with each side rounded to the quantum its grid divides (`sideQuantum`), so its edges land on the grid. */
export function neatSides(spec: ModuleSpec): ModuleSpec {
    const q = sideQuantum(Math.min(spec.length, spec.width));
    const neat = (side: number): number => tidy(Math.max(1, Math.round(side / q)) * q);
    const length = neat(spec.length);
    const width = neat(spec.width);
    return length === spec.length && width === spec.width ? spec : { ...spec, length, width };
}

/** Kinds sized for the craft they take, not the ship they are on. */
const SIZED_FOR_CRAFT: ReadonlySet<ModuleSpec["kind"]> = new Set(["pad", "port", "slipway", "fighterBay"]);

/**
 * How many times its usual length and width a module added to a ship of these
 * modules should be: as though the ship were finished but for it, by the
 * square root of its area against `USUAL_SHIP_AREA`.
 */
export function shipScale(modules: readonly ModuleSpec[]): number {
    let area = 0;
    for (const spec of modules) if (spec.length > 0 && spec.width > 0) area += spec.length * spec.width;
    return area > 0 ? Math.sqrt(area / USUAL_SHIP_AREA) : 1;
}

/** The round factor nearest `scale`, by ratio: 1, 2 or 5 times a power of ten. */
export function roundScale(scale: number): number {
    if (!(scale > 0)) return 1;
    let best = 1;
    let off = Infinity;
    // Ten to the power below and the one it is in, so 0.9 can round up to 1 and 9 up to 10.
    const power = 10 ** (Math.floor(Math.log10(scale)) - 1);
    for (const decade of [power, power * 10, power * 100]) {
        for (const step of SHIP_SCALES) {
            const candidate = step * decade;
            const distance = Math.abs(Math.log(candidate / scale));
            if (distance < off) {
                off = distance;
                best = candidate;
            }
        }
    }
    return tidy(best);
}

/**
 * `spec` sized for the ship it joins: as big as `picked`, the module of its
 * kind last selected, or else the last of its kind on the ship, so a second
 * engine matches the first; and with none at its usual size scaled to the
 * whole ship (`shipScale`) by a round factor, so it is the same size at any
 * zoom and comes out a round number. A ship with nothing on it, and a kind
 * sized for the craft it takes, keep the usual size. Either way its sides are
 * then made to land on the grid (`neatSides`).
 */
export function sizedToShip(spec: ModuleSpec, modules: readonly ModuleSpec[], picked: ModuleSpec | null = null): ModuleSpec {
    let like = picked?.kind === spec.kind ? picked : undefined;
    for (let i = modules.length - 1; i >= 0 && like === undefined; i--) if (modules[i]!.kind === spec.kind) like = modules[i];
    if (like !== undefined) return { ...spec, length: like.length, width: like.width };
    if (modules.length === 0 || SIZED_FOR_CRAFT.has(spec.kind)) return neatSides(spec);
    const k = roundScale(shipScale(modules));
    // A robot bay any smaller berths no robot.
    const least = spec.kind === "robotBay" ? ROBOT_BERTH_PITCH : 0;
    const side = (usual: number): number => Math.max(least, tidy(usual * k));
    return neatSides({ ...spec, length: side(spec.length), width: side(spec.width) });
}

/** Rid of the floating-point dust a product of round numbers picks up. */
function tidy(value: number): number {
    return Math.round(value * 1e9) / 1e9;
}

/**
 * Where a new module arrives, and how big: somewhere it can be seen and taken
 * hold of, sized to the ship it joins (`sizedToShip`).
 *
 * At the layout's origin while that is on screen, since a ship is drawn and
 * typed about its origin and the first module of a new one decides where the
 * rest go. Otherwise in the middle of the view, on the snapping grid, so a
 * module added while working at the far end of a long hull lands there. `step`
 * is the snapping grid's step, metres.
 */
export function arrivingModule(
    spec: ModuleSpec,
    view: InView,
    step: number,
    modules: readonly ModuleSpec[],
    picked: ModuleSpec | null = null,
): ModuleSpec {
    const sized = sizedToShip(spec, modules, picked);
    const onScreen = Math.abs(view.x) <= view.width / 2 && Math.abs(view.y) <= view.height / 2;
    return { ...sized, x: onScreen ? 0 : snap(view.x, step), y: onScreen ? 0 : snap(view.y, step) };
}

/**
 * Add a module to the end of the layout's own list, and say where it landed.
 *
 * The end, and not anywhere else, because module order is part of the ship:
 * engines are allocated over the columns in order and turrets fire in order,
 * so inserting into the middle of a working layout changes how every module
 * after it behaves. Appending is the one placement that leaves the existing
 * ship alone.
 */
export function addModule(blueprint: Blueprint, spec: ModuleSpec): { blueprint: Blueprint; path: ModulePath } {
    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const index = copy.modules.length;
    copy.modules.push(spec);
    return { blueprint: copy as unknown as Blueprint, path: [{ index, copy: 0 }] };
}

/**
 * Add a module to the end of an assembly's own list, given in the assembly's
 * frame, and say where it landed — or null if the path is not an assembly.
 *
 * The definition gains it, so every copy of the assembly does. Appended for
 * the same reason `addModule` appends: module order is part of the ship.
 */
export function addModuleTo(
    blueprint: Blueprint,
    instance: ModulePath,
    spec: ModuleSpec,
): { blueprint: Blueprint; path: ModulePath } | null {
    const placed = placementAt(blueprint, instance);
    if (placed === null || !isInstance(placed)) return null;
    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const definition = copy.assemblies?.[placed.use];
    if (definition === undefined) return null;
    const index = definition.modules.length;
    definition.modules.push(spec);
    const last = instance[instance.length - 1]!;
    return {
        blueprint: copy as unknown as Blueprint,
        path: [
            ...instance.slice(0, -1),
            { index: last.index, copy: last.copy, into: "assembly", assembly: placed.use },
            { index, copy: 0 },
        ],
    };
}

/** Where one drawn copy of an assembly sits on the ship, and how it is turned. */
export interface InstancePose {
    /** The assembly's origin, blueprint frame. */
    x: number;
    y: number;
    /** Which way the assembly's own +x points, and whether its contents are reflected. */
    rotation: number;
    mirrored: boolean;
    /** The frame the instance itself is written in, which an edit to its angle is expressed in. */
    written: Frame;
}

/**
 * The pose of one drawn copy of an assembly, or null if the path is not one.
 *
 * Read off the expansion rather than worked out again: a probe is put at the
 * assembly's origin and the expansion says where it landed, so nesting,
 * turning, reflection and repeats are all exactly as the ship has them.
 * `near` is a drawn module's path in the copy wanted; without it, the first.
 */
export function instancePose(blueprint: Blueprint, instance: ModulePath, near: ModulePath | null = null): InstancePose | null {
    const probe: ModuleSpec = { kind: "structure", x: 0, y: 0, length: 0, width: 0 };
    const added = addModuleTo(blueprint, instance, probe);
    if (added === null) return null;
    let expansion;
    try {
        expansion = expandWithOrigins(added.blueprint);
    } catch {
        return null;
    }
    const depth = instance.length;
    const sameCopy = (path: ModulePath): boolean =>
        near === null || path.slice(0, depth).every((step, k) => step.index === near[k]?.index && step.copy === near[k]?.copy);
    const at = expansion.origins.findIndex((origin) => samePlacement(origin.path, added.path) && sameCopy(origin.path));
    if (at < 0) return null;
    const drawn = expansion.modules[at]!;
    const origin = expansion.origins[at]!;
    return {
        x: drawn.x,
        y: drawn.y,
        rotation: origin.rotation,
        mirrored: origin.mirrored,
        written: origin.instanceFrame ?? { rotation: 0, mirrored: false },
    };
}

/**
 * Turn a movement in the blueprint's frame into one in the frame a placement
 * was written in.
 *
 * A module inside a mirrored, turned assembly is dragged one way on screen and
 * *written* another, and this is the inverse of the transform the expansion
 * applied on the way out. Reflection is undone last because it was applied
 * first: an assembly is built in its own frame, and that frame is what gets
 * turned and placed.
 */
export function toPlacementFrame(origin: ModuleOrigin, dx: number, dy: number): { dx: number; dy: number } {
    const c = cos(-origin.rotation);
    const s = sin(-origin.rotation);
    const localX = dx * c - dy * s;
    const localY = dx * s + dy * c;
    return { dx: localX, dy: origin.mirrored ? -localY : localY };
}

/**
 * Turn a facing in the blueprint's frame into the one to write on a placement.
 *
 * The inverse of what the expansion did: a module in a mirrored assembly is
 * written with the facing that comes out reflected, so turning a drawn copy
 * clockwise turns the written module anticlockwise. Kept beside
 * `toPlacementFrame` because the two are the same conversion for the two
 * things a drag can change.
 */
export function toPlacementAngle(origin: ModuleOrigin, angle: number): number {
    const own = angle - origin.rotation;
    return normalizeAngle(origin.mirrored ? -own : own);
}

/**
 * Move a drawn module by a displacement given in the blueprint's own frame.
 *
 * What moves is the *placement*, so every copy of a shared part moves with it.
 * That is the assembly bargain working rather than failing — a wing placed
 * twice cannot have one copy dragged off the ship — and an editor owes the
 * player a warning that it is about to happen, not a different answer.
 */
export function movePlacement(blueprint: Blueprint, origin: ModuleOrigin, dx: number, dy: number): Blueprint | null {
    const local = toPlacementFrame(origin, dx, dy);
    return updatePlacement(blueprint, origin.path, (placement) => ({
        ...placement,
        x: placement.x + local.dx,
        y: placement.y + local.dy,
    }));
}

/** A repeated instance's step, or null unless `instance` names one that repeats. */
function repeatedStep(blueprint: Blueprint, instance: ModulePath): AssemblyStep | null {
    const placement = placementAt(blueprint, instance);
    if (placement === null || !isInstance(placement) || (placement.repeat ?? 1) < 2) return null;
    return placement.step ?? { x: 0, y: 0 };
}

/**
 * Move a row's second copy by `dx`/`dy` (blueprint frame), and every later one
 * by as much again: the step, written in the first copy's frame, which `first`
 * is the drawn pose of. Null unless `instance` repeats.
 */
export function shiftRepeatStep(blueprint: Blueprint, instance: ModulePath, first: Frame, dx: number, dy: number): Blueprint | null {
    const step = repeatedStep(blueprint, instance);
    if (step === null) return null;
    const c = cos(-first.rotation);
    const s = sin(-first.rotation);
    const x = dx * c - dy * s;
    const y = dx * s + dy * c;
    return updatePlacement(blueprint, instance, (p) => ({
        ...(p as AssemblyInstance),
        step: { ...step, x: step.x + x, y: step.y + (first.mirrored ? -y : y) },
    }));
}

/**
 * Turn a row's second copy about its own origin so its +x points along
 * `bearing` (blueprint frame), and the copies after it round the same arc: the
 * step's angle, from the first copy's drawn pose. Null unless `instance` repeats.
 */
export function turnRepeatStep(blueprint: Blueprint, instance: ModulePath, first: Frame, bearing: number): Blueprint | null {
    const step = repeatedStep(blueprint, instance);
    if (step === null) return null;
    const turn = normalizeAngle(first.mirrored ? first.rotation - bearing : bearing - first.rotation);
    // To a millionth of a degree, so a snapped turn reads back as the whole degrees it was snapped to.
    const angle = degreesToRadians(round(radiansToDegrees(turn) * 1e6) / 1e6);
    return updatePlacement(blueprint, instance, (p) => {
        const { angle: _, ...rest } = step;
        return { ...(p as AssemblyInstance), step: angle === 0 ? rest : { ...rest, angle } };
    });
}

/**
 * Resize a drawn module: its size on the part, and `dx`/`dy` (blueprint frame)
 * on the module within its own frame, as `resizedTo` works them out — so every
 * copy of a shared part moves alike, mirrored where the copy is.
 *
 * With `push`, whatever sits against a face that moved goes with it, among the
 * placements written beside this copy's position (`pushNeighbours`). A copy
 * that is one of a repeated row pushes nothing, since its neighbours differ
 * from copy to copy.
 */
export function resizePlacement(
    blueprint: Blueprint,
    origin: ModuleOrigin,
    length: number,
    width: number,
    dx: number,
    dy: number,
    push: boolean,
): Blueprint | null {
    const position = positionHandle(blueprint, origin).origin;
    const sized = updatePlacement(blueprint, origin.path, (p) => ({ ...p, length, width }));
    if (sized === null) return null;
    const moved = dx === 0 && dy === 0 ? sized : movePlacement(sized, origin, dx, dy);
    if (moved === null || !push) return moved;

    const was = containing(blueprint as unknown as MutableBlueprint, position.path);
    const copy = cloneBlueprint(moved) as unknown as MutableBlueprint;
    const now = containing(copy, position.path);
    if (was === null || now === null) return moved;
    const before = boxOf(was.list[was.index]!, blueprint.assemblies);
    const after = boxOf(now.list[now.index]!, copy.assemblies);
    if (before === null || after === null) return moved;
    const pushed = pushNeighbours(now.list, now.index, copy.assemblies, before, after);
    now.list.splice(0, now.list.length, ...pushed);
    return copy as unknown as Blueprint;
}

/**
 * The selected module reshaped to these corners, moved so the ones that did
 * not change stay where they were.
 *
 * `vertices` are in the module's own frame, as its size is, so a shared part
 * reshapes in every copy at once; `dx`/`dy` are in the frame it is drawn in,
 * as a resize's are, so a mirrored copy moves the way its own frame says.
 *
 * Nothing is pushed aside. A corner moves two edges at once and neither of
 * them squarely, so there is no face for a neighbour to be carried by — the
 * layout rules report whatever has come apart, as they do for a module that
 * has been dragged.
 */
export function reshapePlacement(
    blueprint: Blueprint,
    origin: ModuleOrigin,
    vertices: readonly number[] | null,
    dx: number,
    dy: number,
): Blueprint | null {
    const shaped = updatePlacement(blueprint, origin.path, (p) => {
        if (vertices === null) {
            const squared = { ...p };
            delete (squared as ModuleSpec).vertices;
            return squared;
        }
        const bounds = triangleBounds(vertices);
        return { ...p, vertices: [...vertices], length: bounds.length, width: bounds.width };
    });
    if (shaped === null) return null;
    // Worked out through sines and cosines, so rounded before it reaches a file.
    const movedX = round(dx * 1e9) / 1e9;
    const movedY = round(dy * 1e9) / 1e9;
    if (movedX === 0 && movedY === 0) return shaped;
    return movePlacement(shaped, origin, movedX, movedY);
}

/** A placement as the one box it draws in its list's frame, or null if it is not one. */
function boxOf(placement: Placement, assemblies: Readonly<Record<string, Assembly>> | undefined): ModuleSpec | null {
    if (!isInstance(placement)) return placement;
    if ((placement.repeat ?? 1) > 1) return null;
    const drawn = expandWithOrigins({ name: "", modules: [placement], assemblies: assemblies ?? {} }).modules;
    return drawn.length === 1 ? drawn[0]! : null;
}

/**
 * Make a module into a shared part with two copies of it on the ship.
 *
 * The module becomes an assembly of its own and the layout places that
 * assembly twice, so the two are the *same part* rather than two parts that
 * happen to match: change one's size or facing and both change, with no state
 * in which one of them has been updated and the other has not. Position is the
 * exception and stays per copy, which is what `positionHandle` is about.
 *
 * Wrapping is exact — the module keeps its size, facing and everything else,
 * and the instance takes over its position — so the ship is unchanged at the
 * moment it happens apart from the copy that was asked for. The copy is
 * appended rather than inserted, because module order is part of the ship and
 * appending is the one placement that leaves the existing modules where they
 * were in it.
 *
 * Duplicating a module that is *already* the whole of an assembly places one
 * more instance of that assembly rather than wrapping it again. Without that,
 * pressing the button twice would nest a part inside a copy of itself and
 * quietly produce four.
 */
export function duplicatePlacement(blueprint: Blueprint, origin: ModuleOrigin): { blueprint: Blueprint; path: ModulePath } | null {
    const spec = placementAt(blueprint, origin.path);
    if (spec === null || isInstance(spec)) return null;

    const handle = positionHandle(blueprint, origin);
    if (handle.perCopy) {
        const added = appendCopy(blueprint, handle.origin.path, spec.width);
        return added === null ? null : { blueprint: added, path: origin.path };
    }

    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const found = containing(copy, origin.path);
    if (found === null) return null;

    const name = unusedAssemblyName(copy, spec.kind);
    const definition: Assembly = { modules: [{ ...spec, x: 0, y: 0 }] };
    copy.assemblies = { ...copy.assemblies, [name]: definition as { modules: Placement[] } };

    const instance: AssemblyInstance = { use: name, x: spec.x, y: spec.y };
    found.list[found.index] = instance;
    // Alongside, by the module's own width across the frame it is placed in.
    // Somewhere visible and grabbable is the whole requirement — wherever it
    // lands, the next thing anybody does is drag it.
    found.list.push({ ...instance, y: instance.y + spec.width });

    return {
        blueprint: copy as unknown as Blueprint,
        path: [...origin.path.slice(0, -1), { index: found.index, copy: 0, into: "assembly", assembly: name }, { index: 0, copy: 0 }],
    };
}

/**
 * Where a placement is written: which definition's list it sits in, and
 * whether it sits there directly.
 *
 * Two placements can be assembled only if they answer the same `root` and both
 * sit one step inside it, because that is what "the same list" means — the
 * new instance has to go somewhere, and it goes where they were.
 */
function writtenIn(path: ModulePath): { root: string; direct: boolean } {
    const entered = enteredAssembly(path);
    const from = entered === null ? 0 : entered.at + 1;
    return { root: entered?.step.assembly ?? "", direct: path.length - from === 1 };
}

/** The last instance beside `instance` of the assembly it places: the copy Duplicate or Mirror just appended. */
export function newestInstance(blueprint: Blueprint, instance: ModulePath): ModulePath | null {
    const found = containing(blueprint as unknown as MutableBlueprint, instance);
    const placed = found?.list[found.index];
    if (found === null || placed === undefined || !isInstance(placed)) return null;
    for (let i = found.list.length - 1; i >= 0; i--) {
        const each = found.list[i]!;
        if (isInstance(each) && each.use === placed.use) return [...instance.slice(0, -1), { index: i, copy: instance.at(-1)!.copy }];
    }
    return null;
}

/** The path naming a placement's parent list, which a sibling is appended to. */
function siblingOf(path: ModulePath, index: number): ModulePath {
    return [...path.slice(0, -1), { index, copy: 0 }];
}

/**
 * Why these placements cannot be made into an assembly, or null if they can.
 *
 * Modules and assemblies alike: an assembly picked with others goes inside the
 * new one, which is how assemblies nest. The first path is the one the
 * assembly will be built around, so pass them in the order they were picked.
 */
export function createAssemblyProblem(blueprint: Blueprint, paths: readonly ModulePath[]): string | null {
    if (paths.length < 2) return "Select two or more things to make an assembly of them";

    const first = writtenIn(paths[0]!);
    for (const path of paths) {
        if (placementAt(blueprint, path) === null) return "One of them is no longer there";
        const here = writtenIn(path);
        if (!here.direct || here.root !== first.root) {
            return "All of them have to be in the same assembly: take the others out first";
        }
    }
    return null;
}

/**
 * Make an assembly out of several placements, and place it once where they were.
 *
 * The half of shared parts that `duplicatePlacement` cannot reach: that one
 * makes an assembly out of a *single* module, so a ship can have shared parts
 * but not shared *structures*. This is what a mirrored wing needs — build one
 * side, make an assembly of it, place that again with `mirror` set, and the two
 * sides cannot disagree about anything except which side they are on.
 *
 * **The first one picked is the origin**, and that is a choice worth stating
 * because it is not the obvious one. The centre of the selection would be
 * tidier on screen, but an assembly is usually a thing hanging off a single
 * connecting module — a wing off its root, a turret and its barbette — and
 * that module is the one whose position means something. Making it the origin
 * means mirroring turns the assembly about the part that joins it to the ship,
 * which is where a shipwright would put the hinge.
 *
 * **An assembly among them is nested, not taken apart**: its instance moves
 * into the new definition as it is, turn, reflection and repeat included. The new assembly is placed unturned, so only the position needs
 * re-expressing.
 *
 * **Members keep the order they were written in**, not the order they were
 * clicked, so that the assembly's internals stay as close to the original ship as
 * they can be.
 *
 * **The instance is appended**, like every other placement this editor makes,
 * because module order is part of the ship: engines are allocated over the
 * columns in order and turrets fire in order. Assembling therefore moves the
 * assembled modules to the end of the expansion, and a ship whose layout is
 * order-sensitive will fly slightly differently afterwards. Nothing about its
 * geometry moves.
 */
export function createAssembly(blueprint: Blueprint, paths: readonly ModulePath[]): { blueprint: Blueprint; path: ModulePath } | null {
    if (createAssemblyProblem(blueprint, paths) !== null) return null;

    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const pivot = containing(copy, paths[0]!);
    if (pivot === null) return null;
    const list = pivot.list;
    const at = list[pivot.index]!;
    const originX = at.x;
    const originY = at.y;

    const indices: number[] = [];
    for (const path of paths) {
        const found = containing(copy, path);
        if (found === null || found.list !== list) return null;
        if (!indices.includes(found.index)) indices.push(found.index);
    }
    indices.sort((a, b) => a - b);

    // Re-expressed about the origin, so the assembly is written in its own frame
    // and the instance carries where that frame lands.
    const members: Placement[] = indices.map((index) => {
        const member = list[index]!;
        return { ...member, x: member.x - originX, y: member.y - originY };
    });

    const name = unusedAssemblyName(copy, "assembly");
    copy.assemblies = { ...copy.assemblies, [name]: { modules: members } };

    // Descending, so that removing one does not move the next.
    for (let i = indices.length - 1; i >= 0; i--) list.splice(indices[i]!, 1);
    const index = list.length;
    list.push({ use: name, x: originX, y: originY } as AssemblyInstance);

    return {
        blueprint: copy as unknown as Blueprint,
        path: siblingOf(paths[0]!, index),
    };
}

/** How tall the assembly is, so a second copy can be put clear of the first. */
function assemblySpan(blueprint: Blueprint, name: string): number {
    const modules = blueprint.assemblies?.[name]?.modules ?? [];
    let lo = 0;
    let hi = 0;
    let seen = false;
    for (const member of modules) {
        // An instance has a pose and no size of its own; its own contents would
        // need the whole expansion, and a rough span is all this is for.
        const half = isInstance(member) ? 0 : (member as ModuleSpec).width / 2;
        const low = member.y - half;
        const high = member.y + half;
        if (!seen || low < lo) lo = low;
        if (!seen || high > hi) hi = high;
        seen = true;
    }
    const span = hi - lo;
    // Something rather than nothing, for an assembly with no height to speak of.
    return span > 1 ? span : 1;
}

/**
 * Place an assembly a second time, alongside the copy that was selected.
 *
 * The instance counterpart of `duplicatePlacement`, and the step that makes
 * assembling worth anything: one definition placed twice is a pair that cannot
 * drift apart, and setting `mirror` on the second is what makes it the other
 * side rather than the same side again.
 */
export function duplicateInstance(blueprint: Blueprint, path: ModulePath): { blueprint: Blueprint; path: ModulePath } | null {
    const placement = placementAt(blueprint, path);
    if (placement === null || !isInstance(placement)) return null;

    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const found = containing(copy, path);
    if (found === null) return null;
    const instance = found.list[found.index] as AssemblyInstance;
    const index = found.list.length;
    found.list.push({ ...instance, y: instance.y + assemblySpan(blueprint, instance.use) });
    return { blueprint: copy as unknown as Blueprint, path: siblingOf(path, index) };
}

/**
 * An instance reflected across the frame it is placed in: the same part on the
 * other side of that frame's x-axis, which at the top level is the centreline.
 * Expansion reflects before it turns, so negating the position and the turn
 * and toggling `mirror` lands every module where reflecting it would.
 */
function reflected(instance: AssemblyInstance): AssemblyInstance {
    const { angle, mirror: _mirror, ...rest } = instance;
    // Folded so the centreline gives 0, not -0, which compares equal and has different bits.
    const out: AssemblyInstance = { ...rest, y: instance.y === 0 ? 0 : -instance.y };
    if (angle !== undefined && angle !== 0) out.angle = -angle;
    if (instance.mirror !== true) out.mirror = true;
    return out;
}

/**
 * Place an assembly again, reflected across the frame it sits in: the
 * other side of a ship in one step, rather than a duplicate that then has to
 * be mirrored and dragged to the negative of where the first one is.
 */
export function mirrorInstance(blueprint: Blueprint, path: ModulePath): { blueprint: Blueprint; path: ModulePath } | null {
    const placement = placementAt(blueprint, path);
    if (placement === null || !isInstance(placement)) return null;
    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const found = containing(copy, path);
    if (found === null) return null;
    const index = found.list.length;
    found.list.push(reflected(found.list[found.index] as AssemblyInstance));
    return { blueprint: copy as unknown as Blueprint, path: siblingOf(path, index) };
}

/**
 * Make a module a shared part, and place a reflected copy of it on the other
 * side of the frame it sits in: `duplicatePlacement`, mirrored. A module that
 * is already the whole of an assembly places that assembly again, reflected.
 * The path returned is the module in the new copy.
 */
export function mirrorPlacement(blueprint: Blueprint, origin: ModuleOrigin): { blueprint: Blueprint; path: ModulePath } | null {
    const spec = placementAt(blueprint, origin.path);
    if (spec === null || isInstance(spec)) return null;

    const handle = positionHandle(blueprint, origin);
    if (handle.perCopy) {
        const placed = mirrorInstance(blueprint, handle.origin.path);
        const instance = placed === null ? null : placementAt(placed.blueprint, placed.path);
        return placed === null || instance === null || !isInstance(instance) ? null : { ...placed, path: into(placed.path, instance.use) };
    }

    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const found = containing(copy, origin.path);
    if (found === null) return null;
    const name = unusedAssemblyName(copy, spec.kind);
    const definition: Assembly = { modules: [{ ...spec, x: 0, y: 0 }] };
    copy.assemblies = { ...copy.assemblies, [name]: definition as { modules: Placement[] } };
    const instance: AssemblyInstance = { use: name, x: spec.x, y: spec.y };
    found.list[found.index] = instance;
    const index = found.list.length;
    found.list.push(reflected(instance));
    return { blueprint: copy as unknown as Blueprint, path: into(siblingOf(origin.path, index), name) };
}

/** The one module of the assembly an instance path names. */
function into(instance: ModulePath, assembly: string): ModulePath {
    const last = instance[instance.length - 1]!;
    return [...instance.slice(0, -1), { index: last.index, copy: 0, into: "assembly", assembly }, { index: 0, copy: 0 }];
}

/**
 * Every instance a module was placed through, outermost first.
 *
 * An assembly inside an assembly is reached one level at a time, so clicking picks the
 * outermost and clicking again goes in — which is how a person expects to get
 * at a wing before getting at a bracket on it.
 */
export function instanceChain(path: ModulePath): ModulePath[] {
    const out: ModulePath[] = [];
    for (let i = 0; i < path.length - 1; i++) {
        const step = path[i]!;
        if (step.into === undefined) continue;
        out.push([...path.slice(0, i), { index: step.index, copy: step.copy }]);
    }
    return out;
}

/**
 * An instance addressed as an origin, so that the ordinary move and edit
 * functions work on it.
 *
 * The frame is taken from the expansion rather than worked out again, which is
 * what makes it exact: `instanceFrame` is the frame the innermost instance on
 * a module's path was written in, so any module this instance placed directly
 * carries the answer. An instance placing nothing but other instances has no
 * such module and gets null — it cannot be dragged, which is honest rather
 * than approximate.
 */
export function instanceHandle(origins: readonly ModuleOrigin[], path: ModulePath): ModuleOrigin | null {
    for (const origin of origins) {
        const inner = instanceOf(origin);
        if (inner === null || !samePlacement(inner, path)) continue;
        const frame = origin.instanceFrame;
        if (frame === null) continue;
        return { path, rotation: frame.rotation, mirrored: frame.mirrored, instanceFrame: null };
    }
    return null;
}

/** Whether assembly `outer` places assembly `inner`, at any depth. */
function places(blueprint: Blueprint, outer: string, inner: string, seen = new Set<string>()): boolean {
    if (seen.has(outer)) return false;
    seen.add(outer);
    return (blueprint.assemblies?.[outer]?.modules ?? []).some(
        (entry) => isInstance(entry) && (entry.use === inner || places(blueprint, entry.use, inner, seen)),
    );
}

/**
 * Why these placements cannot be added to this assembly, or null if they can.
 *
 * An assembly may go into another, but never into itself, however deep: a
 * definition that places itself has no end.
 */
export function addToAssemblyProblem(blueprint: Blueprint, instance: ModulePath, paths: readonly ModulePath[]): string | null {
    const placed = placementAt(blueprint, instance);
    if (placed === null || !isInstance(placed)) return "Pick an assembly to add to";
    if (blueprint.assemblies?.[placed.use] === undefined) return "That assembly has no definition";
    if (paths.length === 0) return "Pick something to add to it";

    const where = writtenIn(instance);
    for (const path of paths) {
        const member = placementAt(blueprint, path);
        if (member === null) return "One of them is no longer there";
        if (samePlacement(path, instance)) return "An assembly cannot be added to itself";
        if (isInstance(member) && (member.use === placed.use || places(blueprint, member.use, placed.use))) {
            return `${member.use} would end up inside itself`;
        }
        const here = writtenIn(path);
        if (!here.direct || here.root !== where.root) {
            return "They have to be written alongside the assembly: take them out first";
        }
    }
    return null;
}

/**
 * Move modules or assemblies into an assembly that is already placed.
 *
 * The other way to build up an assembly: rather than picking everything and
 * assembling it at once, add to one that exists. What makes it more than a list
 * operation is the frame — what goes in is written in the parent's frame and
 * the assembly's contents in the assembly's, so each one has to be re-expressed
 * through the instance's pose on the way in. Getting that wrong moves the
 * ship, and moves it in a way that only shows up on a turned or reflected
 * assembly, which is exactly the kind that gets built once and trusted. An
 * assembly going in is re-expressed the same way, and gains the target's
 * reflection on top of its own.
 *
 * **An assembly placed more than once gains a member in every copy**, so adding
 * one part to a wing placed twice puts two parts on the ship. That is the
 * bargain rather than a surprise — it is why the assembly is worth having — but
 * it is the reason this is not simply a tidier way to write the same layout.
 */
export function addToAssembly(
    blueprint: Blueprint,
    instance: ModulePath,
    paths: readonly ModulePath[],
): { blueprint: Blueprint; path: ModulePath } | null {
    if (addToAssemblyProblem(blueprint, instance, paths) !== null) return null;

    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const found = containing(copy, instance);
    if (found === null) return null;
    const placed = found.list[found.index] as AssemblyInstance;
    const definition = copy.assemblies?.[placed.use];
    if (definition === undefined) return null;

    // The instance's own pose, which everything going in has to be expressed
    // through. Both the members and the instance are written in the same frame,
    // so whatever that frame is cancels and only the instance's own pose is left.
    const turn = placed.angle ?? 0;
    const flipped = placed.mirror === true;
    const c = cos(-turn);
    const sn = sin(-turn);

    const indices: number[] = [];
    for (const path of paths) {
        const at = containing(copy, path);
        if (at === null || at.list !== found.list) return null;
        if (!indices.includes(at.index)) indices.push(at.index);
    }
    indices.sort((a, b) => a - b);

    for (const index of indices) {
        const entry = found.list[index]!;
        const dx = entry.x - placed.x;
        const dy = entry.y - placed.y;
        // Undo the placement: translate, then turn back, then unreflect — the
        // reverse of the order `place` applies them in.
        const localX = dx * c - dy * sn;
        const localY = dx * sn + dy * c;
        const own = (entry.angle ?? 0) - turn;
        const member = { ...entry, x: localX, y: flipped ? -localY : localY } as Placement & {
            angle?: number;
            mirror?: boolean;
        };
        if (entry.angle !== undefined || own !== 0) member.angle = flipped ? -own : own;
        if (isInstance(entry) && flipped) {
            // A reflection inside a reflection is none, so the two cancel.
            if (entry.mirror === true) delete member.mirror;
            else member.mirror = true;
        }
        definition.modules.push(member);
    }

    // Descending, so that removing one does not move the next. The instance
    // itself is never among them: `addToAssemblyProblem` refuses that.
    for (let i = indices.length - 1; i >= 0; i--) found.list.splice(indices[i]!, 1);

    // Everything taken out from ahead of the instance moves it down one, so
    // the path handed back is not the one passed in. Without this the caller
    // keeps selecting whatever slid into the old slot.
    const ahead = indices.filter((index) => index < found.index).length;
    const last = instance[instance.length - 1]!;
    const path: ModulePath = [...instance.slice(0, -1), { ...last, index: found.index - ahead }];
    return { blueprint: copy as unknown as Blueprint, path };
}

/**
 * The instance that placed this module, or null if nothing did.
 *
 * What makes an assembly's own properties reachable at all: clicking a module
 * selects the module, and the pose — where the assembly sits, how far it is
 * turned, whether it is reflected — belongs to the instance above it.
 */
export function instanceOf(origin: ModuleOrigin): ModulePath | null {
    const entered = enteredAssembly(origin.path);
    if (entered === null) return null;
    const steps = origin.path.slice(0, entered.at + 1);
    const last = steps[steps.length - 1]!;
    // Named rather than descended through, so the last step drops the hop.
    return [...steps.slice(0, -1), { index: last.index, copy: last.copy }];
}

/** Reflect an instance, or stop reflecting it. */
export function setMirror(blueprint: Blueprint, path: ModulePath, mirror: boolean): Blueprint | null {
    const placement = placementAt(blueprint, path);
    if (placement === null || !isInstance(placement)) return null;
    return updatePlacement(blueprint, path, (current) => {
        const instance = { ...(current as AssemblyInstance) };
        if (mirror) instance.mirror = true;
        else delete instance.mirror;
        return instance;
    });
}

/**
 * Set how many copies an instance places, and the step between them.
 *
 * The two are one edit because the format makes them one thing: a count above
 * one without a step piles every copy on the same spot, and a step without a
 * count does nothing at all, so a layout carrying one and not the other is
 * refused. Dropping back to a single copy therefore takes the step with it.
 *
 * What a repeat *is* worth saying here, since the panel has room for four
 * numbers and not for this: a repeated instance is a long structure written as
 * a count, so a wing of six identical bays is one bay and the number six, and
 * lengthening it is one edit rather than five placements to keep in step. The
 * step is applied in each copy's own frame, so a step angle walks the copies
 * round an arc and a ring of mounts costs no more to write than a row.
 */
export function setRepetition(
    blueprint: Blueprint,
    path: ModulePath,
    repeat: number,
    step: { x: number; y: number; angle?: number } | null,
): Blueprint | null {
    const placement = placementAt(blueprint, path);
    if (placement === null || !isInstance(placement)) return null;
    return updatePlacement(blueprint, path, (current) => {
        const instance = { ...(current as AssemblyInstance) };
        if (repeat > 1 && step !== null) {
            instance.repeat = repeat;
            instance.step = step;
        } else {
            delete instance.repeat;
            delete instance.step;
        }
        return instance;
    });
}

/**
 * How far a set of drawn modules reaches along a direction, metres.
 *
 * What it is for: a step that puts the next copy of an assembly beyond the last
 * one rather than on top of it. Turning a single instance into a repeat needs
 * *some* step, and a step of nothing is the one answer guaranteed to be wrong
 * — every copy would land on the first and the layout would complain about
 * geometry rather than about the number just typed.
 *
 * Measured over every module's own corners after its own rotation, so an assembly
 * of turned parts is measured by what it actually covers.
 */
export function extentAlong(specs: readonly ModuleSpec[], rotation: number): number {
    const ax = cos(rotation);
    const ay = sin(rotation);
    let low = Infinity;
    let high = -Infinity;
    for (const placed of specs) {
        const spec = bodySpec(placed);
        const angle = spec.angle ?? 0;
        const c = cos(angle);
        const s = sin(angle);
        const hl = spec.length / 2;
        const hw = spec.width / 2;
        const mid = moduleCentre(spec);
        for (const [dl, dw] of [
            [hl, hw],
            [hl, -hw],
            [-hl, hw],
            [-hl, -hw],
        ] as const) {
            const x = mid.x + dl * c - dw * s;
            const y = mid.y + dl * s + dw * c;
            const along = x * ax + y * ay;
            if (along < low) low = along;
            if (along > high) high = along;
        }
    }
    return high > low ? high - low : 0;
}

/**
 * How many copies taking this placement out of its assembly would leave
 * behind — one per placed copy of the assembly, counting a repeat's — or 0 when
 * it is not written in an assembly and there is nothing to take it out of.
 */
export function takeOutCount(blueprint: Blueprint, path: ModulePath): number {
    const entered = enteredAssembly(path);
    if (entered === null || path.length - entered.at !== 2) return 0;
    const name = entered.step.assembly ?? "";
    if (blueprint.assemblies?.[name] === undefined) return 0;
    return countInstances(blueprint, name);
}

/**
 * Take a module, or an assembly placed inside another, out of the assembly it
 * is written in, leaving a loose copy of it beside every placed copy of that
 * assembly.
 *
 * It leaves the definition, so a *new* copy of the assembly will not have it,
 * and each copy it was in gets one of its own, written straight after that
 * copy in the list it sits in and in the same place — so the ship's geometry
 * is unchanged and each is separately editable. A loose copy does not move
 * with the assembly afterwards; wrapping the two in a new assembly is how to
 * have that.
 *
 * Written after the copy it came out of, so it moves down the expansion order
 * a little: module order is part of the ship, since engine allocation and
 * firing run over it. An assembly left empty goes, and its copies are replaced
 * by what came out of them. Returns the path of the loose copy left by the copy
 * `path` came through, so what was picked can stay picked.
 */
export function takeOutOfAssembly(blueprint: Blueprint, path: ModulePath): { blueprint: Blueprint; path: ModulePath } | null {
    const entered = enteredAssembly(path);
    if (entered === null || path.length - entered.at !== 2) return null;
    const name = entered.step.assembly ?? "";
    const assembly = blueprint.assemblies?.[name];
    if (assembly === undefined) return null;
    const index = path[path.length - 1]!.index;
    const member = assembly.modules[index];
    if (member === undefined) return null;

    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const through = containing(copy, path.slice(0, -1));
    if (through === null) return null;
    const picked = through.list[through.index];
    const copyOf = path[path.length - 2]!.copy;
    let left: Placement | undefined;

    const definition = copy.assemblies![name]!;
    definition.modules.splice(index, 1);
    const emptied = definition.modules.length === 0;
    eachList(copy, (list) => {
        for (let i = list.length - 1; i >= 0; i--) {
            const entry = list[i]!;
            if (!isInstance(entry) || entry.use !== name) continue;
            const loose = loosen(entry, [member]);
            if (entry === picked) left = loose[copyOf];
            if (emptied) list.splice(i, 1, ...loose);
            else list.splice(i + 1, 0, ...loose);
        }
    });
    if (emptied) delete copy.assemblies![name];
    const found = left === undefined ? null : pathTo(copy as unknown as Blueprint, left);
    if (found === null) return null;
    return { blueprint: copy as unknown as Blueprint, path: found };
}

/** A path to this very placement object, through the first copy that reaches it. */
function pathTo(blueprint: Blueprint, target: Placement): ModulePath | null {
    const search = (list: readonly Placement[], trail: PathStep[], seen: Set<string>): ModulePath | null => {
        for (let index = 0; index < list.length; index++) {
            const entry = list[index]!;
            if (entry === target) return [...trail, { index, copy: 0 }];
            if (!isInstance(entry) || seen.has(entry.use)) continue;
            const inner = blueprint.assemblies?.[entry.use];
            if (inner === undefined) continue;
            seen.add(entry.use);
            const found = search(inner.modules, [...trail, { index, copy: 0, into: "assembly", assembly: entry.use }], seen);
            seen.delete(entry.use);
            if (found !== null) return found;
        }
        return null;
    };
    return search(blueprint.modules, [], new Set());
}

/**
 * `members`, written in the frame of the list `placed` sits in rather than in
 * its assembly's — once per copy of a repeat, in expansion order. An assembly
 * among them stays an assembly, with this copy's turn and reflection folded in.
 * Exact up to round-off from composing the frames.
 */
function loosen(placed: AssemblyInstance, members: readonly Placement[]): Placement[] {
    const out: Placement[] = [];
    const flipped = placed.mirror === true;
    let cx = placed.x;
    let cy = placed.y;
    let turn = foldAngle(placed.angle ?? 0);
    const copies = placed.repeat ?? 1;
    for (let k = 0; k < copies; k++) {
        const c = cos(turn);
        const s = sin(turn);
        for (const member of members) {
            const localY = flipped ? -member.y : member.y;
            const own = member.angle ?? 0;
            const angle = foldAngle(turn + (flipped ? -own : own));
            const loose = {
                ...member,
                x: cx + member.x * c - localY * s,
                y: cy + member.x * s + localY * c,
            } as Placement & { angle?: number; mirror?: boolean };
            if (angle !== 0 || member.angle !== undefined) loose.angle = angle;
            else delete loose.angle;
            if (isInstance(member) && flipped) {
                if (member.mirror === true) delete loose.mirror;
                else loose.mirror = true;
            }
            out.push(loose);
        }
        const step = placed.step;
        if (step === undefined) continue;
        // Each copy steps on in its own frame, as the expansion walks a repeat.
        const stepY = flipped ? -step.y : step.y;
        cx += step.x * c - stepY * s;
        cy += step.x * s + stepY * c;
        turn = foldAngle(turn + (flipped ? -(step.angle ?? 0) : (step.angle ?? 0)));
    }

    return out;
}

/**
 * Replace one placed copy of an assembly with what it is made of, written
 * where the copy was: its modules and the assemblies it places.
 *
 * One level only — an assembly inside stays an assembly, so taking a ship
 * apart is one step at a time. Every other copy stays linked, which makes this
 * the way to free one copy of a shared part. A repeat comes out as each of its
 * copies, in turn.
 *
 * The contents land in expansion order, so the ship flies the same; geometry
 * is exact up to round-off from composing the frames. The definition goes if
 * nothing else places it. Returns the new placements' paths, first to last.
 */
export function dissolveInstance(blueprint: Blueprint, path: ModulePath): { blueprint: Blueprint; paths: ModulePath[] } | null {
    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const found = containing(copy, path);
    if (found === null) return null;
    const placed = found.list[found.index]!;
    if (!isInstance(placed)) return null;
    const definition = copy.assemblies?.[placed.use];
    if (definition === undefined) return null;

    const out = loosen(placed, definition.modules);
    found.list.splice(found.index, 1, ...out);
    if (countInstances(copy as unknown as Blueprint, placed.use) === 0) delete copy.assemblies![placed.use];
    return {
        blueprint: copy as unknown as Blueprint,
        paths: out.map((_, i) => siblingOf(path, found.index + i)),
    };
}

/** Every placement list in a layout: the ship's, and each assembly's. */
function eachList(blueprint: MutableBlueprint, visit: (list: Placement[]) => void): void {
    visit(blueprint.modules);
    for (const assembly of Object.values(blueprint.assemblies ?? {})) visit(assembly.modules);
}

/** Whether an edit leaves the player's core as it was, as a refit must (`refitPlan`): not changed, moved, removed or copied. */
export function keepsCompanionCore(was: Blueprint, now: Blueprint): boolean {
    const written = (blueprint: Blueprint): boolean =>
        [blueprint.modules, ...Object.values(blueprint.assemblies ?? {}).map((a) => a.modules)].some((list) =>
            list.some((entry) => !isInstance(entry) && isCompanionCore(entry)),
        );
    if (!written(was) && !written(now)) return true;
    const cores = (blueprint: Blueprint): string => JSON.stringify(expandBlueprint(blueprint).filter(isCompanionCore));
    try {
        return cores(was) === cores(now);
    } catch {
        // Not a layout that resolves: its faults say so.
        return true;
    }
}

/** How many times a layout places a named assembly, counting every copy of a repeat. */
export function countInstances(blueprint: Blueprint, name: string): number {
    let total = 0;
    const count = (list: readonly Placement[]): void => {
        for (const entry of list) if (isInstance(entry) && entry.use === name) total += entry.repeat ?? 1;
    };
    count(blueprint.modules);
    for (const assembly of Object.values(blueprint.assemblies ?? {})) count(assembly.modules);
    return total;
}

/** Place one more copy of the instance a path names, alongside it. */
function appendCopy(blueprint: Blueprint, path: ModulePath, across: number): Blueprint | null {
    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const found = containing(copy, path);
    if (found === null) return null;
    const instance = found.list[found.index]!;
    found.list.push({ ...instance, y: instance.y + across });
    return copy as unknown as Blueprint;
}

/**
 * What stops an assembly being called this, or null if nothing does.
 *
 * An assembly's name is its key in the assemblies table and the `use` every
 * instance names it by, so the only rules are the ones that keep the table a
 * table: something has to be written, and two assemblies cannot share a name
 * without one of them disappearing into the other.
 */
export function renameProblem(blueprint: Blueprint, path: ModulePath, name: string): string | null {
    const placed = placementAt(blueprint, path);
    if (placed === null || !isInstance(placed)) return "Only an assembly has a name";
    const wanted = name.trim();
    if (wanted === "") return "An assembly needs a name";
    if (wanted === placed.use) return null;
    if (blueprint.assemblies?.[wanted] !== undefined) return `Another assembly is already called ${wanted}`;
    return null;
}

/**
 * Rename the assembly an instance places, everywhere it is named.
 *
 * The name is worth editing because it is the only thing about an assembly that
 * says what it is *for* — an assembly is otherwise a list of modules and a
 * number of copies — and a layout accumulates `assembly`, `assembly2`, `assembly3`
 * faster than anyone can keep track of.
 *
 * Every instance is renamed with it, at every depth, because the name is a
 * reference rather than a label: a `use` left pointing at the old name places
 * nothing at all. The table keeps its order, so the file's diff is the name
 * and not a reshuffle.
 */
export function renameAssembly(blueprint: Blueprint, path: ModulePath, name: string): Blueprint | null {
    if (renameProblem(blueprint, path, name) !== null) return null;
    const placed = placementAt(blueprint, path) as AssemblyInstance;
    const wanted = name.trim();
    if (wanted === placed.use) return blueprint;

    const copy = cloneBlueprint(blueprint) as unknown as MutableBlueprint;
    const definitions = copy.assemblies;
    if (definitions?.[placed.use] === undefined) return null;

    const renamed: Record<string, { modules: Placement[]; notes?: string }> = {};
    for (const [key, assembly] of Object.entries(definitions)) {
        renamed[key === placed.use ? wanted : key] = assembly;
    }
    copy.assemblies = renamed;

    eachList(copy, (list) => {
        for (const entry of list) {
            if (isInstance(entry) && entry.use === placed.use) (entry as { use: string }).use = wanted;
        }
    });

    return copy as unknown as Blueprint;
}

/** A name for a new assembly that the layout is not already using. */
function unusedAssemblyName(blueprint: MutableBlueprint, kind: string): string {
    const taken = blueprint.assemblies ?? {};
    if (taken[kind] === undefined) return kind;
    for (let i = 2; ; i++) {
        const name = `${kind}${i}`;
        if (taken[name] === undefined) return name;
    }
}

/**
 * Round to the nearest multiple of `step`, which is what the grid is for.
 *
 * The answer is then rounded to the step's own precision as well. A step like
 * 0.02 has no exact binary form, so the multiplication alone lands on
 * 3.0000000000000004 — a number nobody typed, appearing in the box beside the
 * ship and in the file it saves to.
 */
export function snap(value: number, step: number): number {
    if (!(step > 0)) return value;
    const places = min(12, max(0, ceil(-Math.log10(step))));
    const unit = 10 ** places;
    return round(round(value / step) * step * unit) / unit;
}

/** How far out a module left out of the ship is marked and picked, pixels. */
export const LEFT_OUT_RADIUS_PX = 8;

/**
 * Whether a module is one `compileDraft` leaves out — shrunk to nothing, say —
 * and so has no body on the canvas to click.
 */
export function leftOut(spec: ModuleSpec): boolean {
    return moduleProblem(spec) !== null;
}

/** The last module left out of the ship whose marker, `reach` around its middle, covers a point, or -1. */
function leftOutAt(modules: readonly ModuleSpec[], x: number, y: number, reach: number): number {
    for (let i = modules.length - 1; i >= 0; i--) {
        const m = modules[i]!;
        if (!leftOut(m)) continue;
        const mid = blockCentre(m);
        if ((x - mid.x) ** 2 + (y - mid.y) ** 2 <= reach * reach) return i;
    }
    return -1;
}

/**
 * Which drawn module is under a point in the blueprint's frame, or -1.
 *
 * Searched from the end, so the module drawn last — the one on top — is the
 * one picked. Modules are not meant to overlap, but a layout being worked on
 * routinely has some that do, and picking the one underneath in that moment
 * would make the overlap impossible to undo by dragging.
 *
 * A module left out of the ship is picked first, anywhere within `reach` of
 * its middle, as that marker is all there is of it to click.
 */
export function moduleAt(modules: readonly ModuleSpec[], x: number, y: number, reach = 0): number {
    const left = leftOutAt(modules, x, y, reach);
    if (left >= 0) return left;
    const corners: number[] = [];
    for (let i = modules.length - 1; i >= 0; i--) {
        const m = modules[i]!;
        // The outline the simulation has, so a click lands on the module that was
        // drawn rather than on the box a triangle fits inside.
        if (insideOutline(corners, moduleOutline(m, corners), x, y)) return i;
    }
    return -1;
}
