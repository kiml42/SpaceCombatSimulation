import { cos, degreesToRadians, radiansToDegrees, round, sin } from "./math.js";
import {
    blueprintFaults,
    isInstance,
    settleIds,
    type Assembly,
    type AssemblyInstance,
    type AssemblyStep,
    type Blueprint,
    type Placement,
} from "./blueprint.js";
import {
    BARREL_OUTER_CALIBRES,
    LEAST_CLAW_REACH,
    boxAngle,
    countsOutlets,
    hullMountGeometry,
    isHullMount,
    legacyHullTraverse,
    isWeaponMount,
    MODULE_KINDS,
    moduleThickness,
    readsBarrelCalibres,
    readsNozzle,
    readsSealing,
    readsTargetRate,
    readsDrainPriority,
    readsPriority,
    readsFill,
    readsComputing,
    readsTurning,
    CORE_SHARE_KEYS,
    readsBayLayout,
    readsRobotsPerBerth,
    readsCraft,
    readsDocked,
    readsCraftAngle,
    readsThick,
    readsMagnetic,
    readsReach,
    readsReady,
    readsFragments,
    readsAmmoReserve,
    readsFuse,
    readsWeapon,
    readsMain,
    type ModuleKind,
    type ModuleSpec,
    shapeModule,
} from "./modules.js";
import { canShape, TRIANGLE_CORNERS } from "./shape.js";
import {
    doctrineProblem,
    doctrineUnread,
    serialiseDoctrine,
    targetingProblem,
    TARGETING_FIELDS,
    toDoctrine,
    type Targeting,
} from "./doctrine.js";
import { unreadOf, unreadWarning, writeUnread, type UnreadKeys } from "./unread.js";
import { readLivery, liveryWarnings, writtenLivery } from "./livery.js";

/**
 * The blueprint file format: what a saved ship looks like, and how to get a
 * `Blueprint` back out of one that arrived from somewhere untrustworthy.
 *
 * Parsing lives here, in the simulation, because it is pure — a value in, a
 * value or a complaint out, no file system and no storage. *Loading* is the
 * host's job: reading a file, or `localStorage`, or a paste box. That split is
 * what lets the same parser serve a Node script, the browser editor and a test
 * without any of them knowing about the others.
 *
 * Two things differ deliberately between the file and the simulation:
 *
 * - **Angles are degrees in the file, radians in `sim/`.** A file people
 *   hand-edit should not contain `1.5707963267948966`. The conversion is
 *   `(degrees / 180) * PI` rather than either of the other two orderings,
 *   because it is the one that round-trips exactly most often: `d / 180` is
 *   exact whenever it is a dyadic fraction, which covers every right angle and
 *   every 45°, and multiplying `PI` by an exact power of two is exact too.
 * - **Nothing derived is stored.** Mass, arcs and ballistics are recomputed by
 *   `compileBlueprint` from the geometry, so a file cannot claim a figure its
 *   shape does not support, and an old file automatically benefits from a
 *   corrected scaling law rather than preserving the old one.
 */

/**
 * Format revision of the file itself, bumped when the *shape* changes.
 *
 * Not to be confused with a blueprint's own revision, which a campaign will
 * need so that ships already built keep flying the layout they were built to
 * (ROADMAP.md §12). Different quantities: this one says how to read the file,
 * that one says which design the file describes.
 */
export const BLUEPRINT_FORMAT_VERSION = 5;

/**
 * Format 1 measured an engine or hull weapon's `length` over its bell or barrel
 * too, and an engine's `nozzle` as the share of it that was bell. It is still
 * read, and converted to the same body — see `blockFromWhole`.
 */
const WHOLE_LENGTH_FORMAT = 1;

/**
 * Formats 1 and 2 put an engine at the middle of the face it is mounted by,
 * rather than the middle of its block. Still read, and moved to its middle —
 * see `middleFromFace`.
 */
const ENGINE_FACE_FORMAT = 2;

/**
 * Formats 1 to 3 gave a hull gun or hull beam the arc its barrel left it in its
 * opening, held to 30°, and `traverse` could only narrow that. Now its arc is
 * what `traverse` says, and none when it says nothing, so an older file's is
 * read as the arc it had — see `arcFromGeometry`.
 */
const GEOMETRY_ARC_FORMAT = 3;

/**
 * Formats 1 to 4 measured a claw's `length` over its jaws too, which were half
 * of it. Still read, as a block and arms of half that length each — see
 * `clawFromWhole`.
 */
const WHOLE_CLAW_FORMAT = 4;

/** What format 1 assumed of an engine that did not say. */
const WHOLE_LENGTH_NOZZLE_SHARE = 0.5;

/** Keys a module may carry. Anything else is kept but unread — see `UnreadKeys`. */
const MODULE_KEYS: readonly string[] = [
    "id",
    "kind",
    "x",
    "y",
    "angle",
    "length",
    "width",
    "vertices",
    "reinforcement",
    "barrels",
    "nozzle",
    "barrelCalibres",
    "reach",
    "bore",
    "traverse",
    "turning",
    "fuse",
    "fragments",
    "burstSpeed",
    "spread",
    "weapon",
    "main",
    "thick",
    "magnetic",
    "ready",
    "sealing",
    "drainPriority",
    "ammoReserve",
    "priority",
    "fill",
    "computing",
    "fuelShare",
    "landingGear",
    "companion",
    "holdShare",
    "generatorShare",
    "batteryShare",
    "targetRate",
    "robotsPerBerth",
    "craft",
    "fighter",
    "docked",
    "slots",
    "catapult",
    "keep",
    "craftAngle",
    "buildAnchored",
    "targeting",
    "notes",
];

/** Keys an assembly instance may carry: where it goes, and nothing else. */
const INSTANCE_KEYS: readonly string[] = ["id", "use", "x", "y", "angle", "mirror", "repeat", "step", "notes"];

const STEP_KEYS: readonly string[] = ["x", "y", "angle"];

const ASSEMBLY_KEYS: readonly string[] = ["modules", "notes", "mirrorMode"];

const FILE_KEYS: readonly string[] = [
    "formatVersion",
    "name",
    "category",
    "notes",
    "ignoredWarnings",
    "fighter",
    "doctrine",
    "hangar",
    "assemblies",
    "modules",
    "livery",
];

export { degreesToRadians, radiansToDegrees };

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numberProblem(value: unknown, what: string): string | null {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        return `${what} must be a finite number, got ${JSON.stringify(value)}`;
    }
    return null;
}

function optionalNumberProblem(value: unknown, what: string): string | null {
    return value === undefined ? null : numberProblem(value, what);
}

function optionalBooleanProblem(value: unknown, what: string): string | null {
    if (value !== undefined && typeof value !== "boolean") {
        return `${what} must be true or false, got ${JSON.stringify(value)}`;
    }
    return null;
}

function optionalStringProblem(value: unknown, what: string): string | null {
    if (value !== undefined && typeof value !== "string") {
        return `${what} must be a string, got ${JSON.stringify(value)}`;
    }
    return null;
}

/**
 * A kind as the format names it now. Files written before engines faced along
 * their bells call one a `thruster` and give the way it pushes, so the name is
 * also the marker for turning it half round (`currentAngle`).
 */
function currentKind(kind: unknown): unknown {
    return kind === "thruster" ? "engine" : kind;
}

/**
 * A module as the format writes it now. A rail gun was briefly a hull gun with
 * `rail` set; such a file reads as the rail gun it meant, and the flag goes.
 */
function currentRail(raw: Record<string, unknown>): Record<string, unknown> {
    if (!("rail" in raw)) return raw;
    const { rail, ...rest } = raw;
    return rail === true && raw["kind"] === "hullGun" ? { ...rest, kind: "railGun" } : rest;
}

/** A module's facing in degrees, turned half round for a `thruster` written the old way. */
function currentAngle(raw: Record<string, unknown>): number | undefined {
    const angle = raw["angle"] as number | undefined;
    if (raw["kind"] !== "thruster") return angle;
    const turned = (angle ?? 0) + 180;
    return turned > 180 ? turned - 360 : turned;
}

/**
 * Read a hull mount's barrel the way files wrote it before barrels were
 * measured in calibres: as `nozzle`, the share of the module it took. A gun's
 * becomes the same length in calibres; a lens housing's has nothing to become,
 * having one best depth. Whether there was one to read.
 */
function legacyBarrel(spec: ModuleSpec, raw: Record<string, unknown>): boolean {
    const share = raw["nozzle"];
    if (!isHullMount(spec.kind) || typeof share !== "number") return false;
    if (spec.kind === "hullGun" && spec.barrelCalibres === undefined) {
        const calibre = hullMountGeometry(spec).outletWidth / BARREL_OUTER_CALIBRES;
        if (calibre > 0) spec.barrelCalibres = round((share * spec.length * 1000) / calibre) / 1000;
    }
    return true;
}

/** Rounded to a tenth of a millimetre, so a converted file reads cleanly. */
function tidy(value: number): number {
    return round(value * 10000) / 10000;
}

/**
 * A format-1 engine or hull weapon resized to its block, with the bell or
 * barrel it had reaching out of it: the same body, measured the current way.
 */
function blockFromWhole(spec: ModuleSpec): void {
    if (spec.kind === "engine") {
        const bell = (spec.nozzle ?? WHOLE_LENGTH_NOZZLE_SHARE) * spec.length;
        const exit = moduleThickness(spec);
        spec.length = tidy(spec.length - bell);
        if (exit > 0) spec.nozzle = tidy(bell / exit);
        return;
    }
    if (!isHullMount(spec.kind)) return;
    // A barrel's length is its calibres and bore, which the module's length
    // does not enter into; the block is what is left behind it.
    const barrel = hullMountGeometry(spec).barrelLength;
    const angle = spec.angle ?? 0;
    spec.length = tidy(spec.length - barrel);
    spec.x = tidy(spec.x - cos(angle) * barrel * 0.5);
    spec.y = tidy(spec.y - sin(angle) * barrel * 0.5);
}

/** A claw of format 4 or before as its block, with arms where its jaws were: the same body, weighing the same. */
function clawFromWhole(spec: ModuleSpec, reach = tidy(spec.length * 0.5)): void {
    const angle = spec.angle ?? 0;
    spec.length = tidy(spec.length - reach);
    spec.x = tidy(spec.x - cos(angle) * reach * 0.5) + 0;
    spec.y = tidy(spec.y - sin(angle) * reach * 0.5) + 0;
    spec.reach = reach;
}

/**
 * Arms short enough to run into what is welded across a claw's bow without
 * overlapping it, metres: they hold nothing, but nor did jaws with a part in them.
 */
const STUB_REACH = 0.004;

/**
 * Every claw of format 4 or before in a layout as its block and arms. One with
 * something welded to its jaws, which arms do not hold, keeps as long a block
 * as holds it, with shorter arms.
 */
function clawsFromWhole(blueprint: Blueprint): void {
    const claws: ModuleSpec[] = [];
    for (const list of [blueprint.modules, ...Object.values(blueprint.assemblies ?? {}).map((a) => a.modules)]) {
        for (const placement of list) {
            if (!isInstance(placement) && placement.kind === "claw" && placement.reach === undefined) claws.push(placement);
        }
    }
    if (claws.length === 0) return;
    const whole = claws.map((claw) => ({ x: claw.x, y: claw.y, length: claw.length }));
    for (const claw of claws) clawFromWhole(claw);
    let faults = looseModules(blueprint);
    for (let k = 0; k < claws.length && faults > 0; k++) {
        const claw = claws[k]!;
        for (const reach of [LEAST_CLAW_REACH, STUB_REACH]) {
            const { x, y, length, reach: before } = claw;
            if (!(whole[k]!.length > 2 * reach)) continue;
            clawFromWhole(Object.assign(claw, whole[k]), reach);
            const left = looseModules(blueprint);
            if (left < faults) faults = left;
            else Object.assign(claw, { x, y, length, reach: before });
        }
    }
}

/** How many modules a layout's faults are about, each fault one more. */
function looseModules(blueprint: Blueprint): number {
    return blueprintFaults(blueprint).reduce((sum, fault) => sum + 1 + fault.modules.length, 0);
}

/**
 * Bring a layout kept as the simulation holds it, rather than as a file, and
 * its hangar up to this format, in place. From format 4 on.
 */
export function upgradeHeld(blueprint: Blueprint, version: number): void {
    if (version > WHOLE_CLAW_FORMAT) return;
    clawsFromWhole(blueprint);
    for (const craft of Object.values(blueprint.hangar ?? {})) upgradeHeld(craft, version);
}

/**
 * A format-3 hull gun or hull beam set to the arc it had then: what its opening
 * left it, held to 30°, or what it said if that was narrower. Degrees to a
 * thousandth, as evolution writes them. A rail gun and a lance never trained.
 */
function arcFromGeometry(spec: ModuleSpec): void {
    if (spec.kind !== "hullGun" && spec.kind !== "hullBeam") return;
    const had = legacyHullTraverse(spec);
    const arc = spec.traverse !== undefined && spec.traverse < had ? spec.traverse : had;
    const degrees = round(radiansToDegrees(arc) * 1000) / 1000;
    if (degrees > 0) spec.traverse = degreesToRadians(degrees);
    else delete spec.traverse;
}

/**
 * An engine at the middle of its mounting face, as formats 1 and 2 had it,
 * moved to the middle of its block, by the arithmetic those formats found the
 * middle by. Rounded to a nanometre, which clears the last-bit noise of a
 * sine without moving anything a weld could tell; plus 0, so a middle on the
 * axis is 0 rather than -0.
 */
function middleFromFace(spec: ModuleSpec): void {
    if (spec.kind !== "engine") return;
    const angle = boxAngle(spec);
    const back = spec.length / 2;
    spec.x = round((spec.x - cos(angle) * back) * 1e9) / 1e9 + 0;
    spec.y = round((spec.y - sin(angle) * back) * 1e9) / 1e9 + 0;
}

function moduleShapeProblem(value: Record<string, unknown>, where: string): string | null {
    const kind = currentKind(value["kind"]);
    if (typeof kind !== "string" || !(MODULE_KINDS as readonly string[]).includes(kind)) {
        return `${where}: kind must be one of ${MODULE_KINDS.join(", ")}, got ${JSON.stringify(value["kind"])}`;
    }

    const shaped = value["vertices"] !== undefined && canShape(kind as ModuleKind);
    return (
        idProblem(value["id"], where) ??
        numberProblem(value["x"], `${where}: x`) ??
        verticesProblem(value["vertices"], kind as ModuleKind, `${where}: vertices`) ??
        numberProblem(value["y"], `${where}: y`) ??
        // A shaped module's size is its corners, so it need not repeat it. The
        // keys are still written back, since every other reader of a layout —
        // a mutation, a refit, the editor's number boxes — asks a module how big
        // it is before it asks what shape.
        (shaped ? null : (numberProblem(value["length"], `${where}: length`) ?? numberProblem(value["width"], `${where}: width`))) ??
        optionalNumberProblem(value["angle"], `${where}: angle`) ??
        optionalNumberProblem(value["reinforcement"], `${where}: reinforcement`) ??
        optionalNumberProblem(value["barrels"], `${where}: barrels`) ??
        optionalNumberProblem(value["nozzle"], `${where}: nozzle`) ??
        optionalNumberProblem(value["barrelCalibres"], `${where}: barrelCalibres`) ??
        optionalNumberProblem(value["reach"], `${where}: reach`) ??
        optionalNumberProblem(value["bore"], `${where}: bore`) ??
        optionalNumberProblem(value["traverse"], `${where}: traverse`) ??
        optionalNumberProblem(value["turning"], `${where}: turning`) ??
        optionalNumberProblem(value["fuse"], `${where}: fuse`) ??
        optionalNumberProblem(value["fragments"], `${where}: fragments`) ??
        optionalNumberProblem(value["burstSpeed"], `${where}: burstSpeed`) ??
        optionalNumberProblem(value["spread"], `${where}: spread`) ??
        optionalBooleanProblem(value["weapon"], `${where}: weapon`) ??
        optionalBooleanProblem(value["main"], `${where}: main`) ??
        optionalBooleanProblem(value["thick"], `${where}: thick`) ??
        optionalBooleanProblem(value["magnetic"], `${where}: magnetic`) ??
        optionalBooleanProblem(value["ready"], `${where}: ready`) ??
        optionalNumberProblem(value["sealing"], `${where}: sealing`) ??
        optionalNumberProblem(value["drainPriority"], `${where}: drainPriority`) ??
        optionalNumberProblem(value["ammoReserve"], `${where}: ammoReserve`) ??
        optionalNumberProblem(value["priority"], `${where}: priority`) ??
        optionalNumberProblem(value["fill"], `${where}: fill`) ??
        optionalNumberProblem(value["computing"], `${where}: computing`) ??
        optionalNumberProblem(value["fuelShare"], `${where}: fuelShare`) ??
        optionalBooleanProblem(value["landingGear"], `${where}: landingGear`) ??
        optionalBooleanProblem(value["companion"], `${where}: companion`) ??
        optionalNumberProblem(value["holdShare"], `${where}: holdShare`) ??
        optionalNumberProblem(value["generatorShare"], `${where}: generatorShare`) ??
        optionalNumberProblem(value["batteryShare"], `${where}: batteryShare`) ??
        optionalNumberProblem(value["targetRate"], `${where}: targetRate`) ??
        optionalNumberProblem(value["robotsPerBerth"], `${where}: robotsPerBerth`) ??
        optionalNumberProblem(value["slots"], `${where}: slots`) ??
        optionalNumberProblem(value["catapult"], `${where}: catapult`) ??
        optionalStringProblem(value["craft"], `${where}: craft`) ??
        // The older forms: `fighter` for `craft`, and a string the fighter's name, set out docked.
        optionalStringProblem(value["fighter"], `${where}: fighter`) ??
        // A count, for a fighter bay.
        (typeof value["docked"] === "string" || typeof value["docked"] === "number"
            ? null
            : optionalBooleanProblem(value["docked"], `${where}: docked`)) ??
        optionalNumberProblem(value["keep"], `${where}: keep`) ??
        optionalNumberProblem(value["craftAngle"], `${where}: craftAngle`) ??
        optionalBooleanProblem(value["buildAnchored"], `${where}: buildAnchored`) ??
        targetingProblem(value["targeting"], `${where}: targeting`) ??
        optionalStringProblem(value["notes"], `${where}: notes`)
    );
}

/**
 * The keys a module of this kind reads.
 *
 * A field its kind would never read — a `nozzle` on a turret — is not refused:
 * it is kept as unread, said as a warning, and written back as it was. In
 * memory a running mutation may leave such a field on a module, waiting for a
 * refit back; `serialiseBlueprint` writes only what the kind reads, so those
 * never reach a file.
 */
function moduleReads(kind: ModuleKind): readonly string[] {
    return MODULE_KEYS.filter((key) => {
        if (key === "nozzle") return readsNozzle(kind);
        if (key === "barrelCalibres" || key === "bore") return readsBarrelCalibres(kind);
        if (key === "barrels") return countsOutlets(kind);
        if (key === "reach") return readsReach(kind);
        if (key === "traverse") return isWeaponMount(kind);
        if (key === "turning") return readsTurning(kind);
        if (key === "fragments") return readsFragments(kind);
        if (key === "fuse" || key === "burstSpeed") return readsFuse(kind);
        if (key === "ammoReserve") return readsAmmoReserve(kind);
        if (key === "spread") return kind === "warhead";
        if (key === "weapon") return readsWeapon(kind);
        if (key === "main") return readsMain(kind);
        if (key === "thick") return readsThick(kind);
        if (key === "magnetic") return readsMagnetic(kind);
        if (key === "ready") return readsReady(kind);
        if (key === "sealing") return readsSealing(kind);
        if (key === "drainPriority") return readsDrainPriority(kind);
        if (key === "priority") return readsPriority(kind);
        if (key === "fill") return readsFill(kind);
        if (key === "computing" || key === "landingGear" || key === "companion" || (CORE_SHARE_KEYS as readonly string[]).includes(key))
            return readsComputing(kind);
        if (key === "targetRate") return readsTargetRate(kind);
        if (key === "robotsPerBerth") return readsRobotsPerBerth(kind);
        if (key === "craft" || key === "fighter" || key === "keep" || key === "buildAnchored") return readsCraft(kind);
        if (key === "docked") return readsDocked(kind);
        if (key === "slots" || key === "catapult") return readsBayLayout(kind);
        if (key === "craftAngle") return readsCraftAngle(kind);
        if (key === "vertices") return canShape(kind);
        return true;
    });
}

/**
 * What makes a module's corners unreadable, or null.
 *
 * Only that they are three pairs of numbers on a kind that may be shaped:
 * whether they enclose anything, and whether they are wound and centred as the
 * simulation holds them, is `moduleProblem`'s to say — and a file's corners are
 * re-centred as they are read, so an author may place them anywhere.
 */
function verticesProblem(value: unknown, kind: ModuleKind, where: string): string | null {
    if (value === undefined) return null;
    if (!canShape(kind)) return `${where}: only structure, tanks and holds may be given corners`;
    if (!Array.isArray(value) || value.length !== TRIANGLE_CORNERS * 2) {
        return `${where}: must be ${TRIANGLE_CORNERS} corners as ${TRIANGLE_CORNERS * 2} x,y numbers`;
    }
    for (const corner of value) {
        const problem = numberProblem(corner, where);
        if (problem !== null) return problem;
    }
    return null;
}

/** What is wrong with a placement's `id`, or null: absent, or a whole number from one. */
function idProblem(value: unknown, where: string): string | null {
    if (value === undefined || (typeof value === "number" && Number.isInteger(value) && value >= 1)) return null;
    return `${where}: id must be a whole number from 1, got ${JSON.stringify(value)}`;
}

function instanceShapeProblem(value: Record<string, unknown>, where: string): string | null {
    const id = idProblem(value["id"], where);
    if (id !== null) return id;
    if (typeof value["use"] !== "string" || value["use"] === "") {
        return `${where}: use must be the name of an assembly, got ${JSON.stringify(value["use"])}`;
    }
    const mirror = value["mirror"];
    if (mirror !== undefined && typeof mirror !== "boolean") {
        return `${where}: mirror must be true or false, got ${JSON.stringify(mirror)}`;
    }
    const step = value["step"];
    if (step !== undefined) {
        if (!isObject(step)) return `${where}: step must be an object, got ${JSON.stringify(step)}`;
        const problem =
            numberProblem(step["x"], `${where}: step x`) ??
            numberProblem(step["y"], `${where}: step y`) ??
            optionalNumberProblem(step["angle"], `${where}: step angle`);
        if (problem !== null) return problem;
    }

    return (
        numberProblem(value["x"], `${where}: x`) ??
        numberProblem(value["y"], `${where}: y`) ??
        optionalNumberProblem(value["angle"], `${where}: angle`) ??
        optionalNumberProblem(value["repeat"], `${where}: repeat`) ??
        optionalStringProblem(value["notes"], `${where}: notes`)
    );
}

/**
 * A placement is a module or a copy of an assembly, told apart by `use`.
 *
 * Discriminated on the key rather than on a `type` field, because the file
 * then stays the plain list of modules it was for every layout that does not
 * use assemblies, and reads as one thing per line either way.
 */
function placementShapeProblem(value: unknown, where: string): string | null {
    if (!isObject(value)) return `${where} must be an object, got ${JSON.stringify(value)}`;
    return "use" in value ? instanceShapeProblem(value, where) : moduleShapeProblem(value, where);
}

function placementsShapeProblem(value: unknown, where: string): string | null {
    if (!Array.isArray(value)) return `${where} must be an array, got ${JSON.stringify(value)}`;
    for (let i = 0; i < value.length; i++) {
        const problem = placementShapeProblem(value[i], `${where}[${i}]`);
        if (problem !== null) return problem;
    }
    return null;
}

function assembliesShapeProblem(value: unknown): string | null {
    if (value === undefined) return null;
    if (!isObject(value)) return `assemblies must be an object, got ${JSON.stringify(value)}`;

    for (const [name, assembly] of Object.entries(value)) {
        if (!isObject(assembly)) return `assembly ${name} must be an object`;
        const notes = optionalStringProblem(assembly["notes"], `assembly ${name}: notes`);
        if (notes !== null) return notes;
        const mirrorMode = optionalBooleanProblem(assembly["mirrorMode"], `assembly ${name}: mirrorMode`);
        if (mirrorMode !== null) return mirrorMode;
        const modules = placementsShapeProblem(assembly["modules"], `assembly ${name}: modules`);
        if (modules !== null) return modules;
    }
    return null;
}

/**
 * What makes a file unreadable, or null.
 *
 * Its *shape* only: the format version and the types. A key it does not know
 * is not one of these: it is kept and warned about (`blueprintWarnings`), so a
 * hand-edited file with a typo in it still opens. Whether the
 * layout it describes is a ship that could fly is `blueprintProblem`'s
 * question, and deliberately a separate one — a file naming an engine
 * welded to nothing is perfectly readable, and refusing to read it is what
 * makes such a ship impossible to open and put right.
 */
/** What makes a hangar unreadable, or null: an object of blueprint files, by name. */
function hangarProblem(value: unknown): string | null {
    if (value === undefined) return null;
    if (!isObject(value)) return `hangar must be an object, got ${JSON.stringify(value)}`;
    for (const [name, file] of Object.entries(value)) {
        const problem = blueprintFileProblem(file);
        if (problem !== null) return `hangar, ${name}: ${problem}`;
    }
    return null;
}

export function blueprintFileProblem(value: unknown): string | null {
    if (!isObject(value)) return `a blueprint file must be an object, got ${JSON.stringify(value)}`;

    const version = value["formatVersion"];
    if (!(
        typeof version === "number" &&
        Number.isInteger(version) &&
        version >= WHOLE_LENGTH_FORMAT &&
        version <= BLUEPRINT_FORMAT_VERSION
    )) {
        return `formatVersion must be ${WHOLE_LENGTH_FORMAT} to ${BLUEPRINT_FORMAT_VERSION}, got ${JSON.stringify(version)}`;
    }

    const name = value["name"];
    if (typeof name !== "string" || name.trim() === "") {
        return `name must be a non-empty string, got ${JSON.stringify(name)}`;
    }

    const notesProblem = optionalStringProblem(value["notes"], "notes") ?? optionalStringProblem(value["category"], "category");
    if (notesProblem !== null) return notesProblem;

    const fighter = optionalBooleanProblem(value["fighter"], "fighter");
    if (fighter !== null) return fighter;

    const ignored = value["ignoredWarnings"];
    if (ignored !== undefined) {
        if (!isObject(ignored)) return `ignoredWarnings must be an object, got ${JSON.stringify(ignored)}`;
        for (const [kind, at] of Object.entries(ignored)) {
            const problem = numberProblem(at, `ignoredWarnings: ${kind}`);
            if (problem !== null) return problem;
        }
    }

    const doctrine = doctrineProblem(value["doctrine"]);
    if (doctrine !== null) return doctrine;

    const hangar = hangarProblem(value["hangar"]);
    if (hangar !== null) return hangar;

    const assemblies = assembliesShapeProblem(value["assemblies"]);
    if (assemblies !== null) return assemblies;

    return placementsShapeProblem(value["modules"], "modules");
}

/** Assemble a blueprint from a file whose shape has already been checked. */
function toBlueprint(file: Record<string, unknown>): Blueprint {
    // Each file says its own format, a hangar's fighters included.
    const version = file["formatVersion"] as number;
    const blueprint: Blueprint = {
        name: file["name"] as string,
        modules: toPlacements(file["modules"] as unknown[], version),
    };
    if (typeof file["category"] === "string" && file["category"].trim() !== "") blueprint.category = file["category"].trim();
    if (file["notes"] !== undefined) blueprint.notes = file["notes"] as string;
    if (isObject(file["ignoredWarnings"]) && Object.keys(file["ignoredWarnings"]).length > 0)
        blueprint.ignoredWarnings = { ...(file["ignoredWarnings"] as Record<string, number>) };
    if (file["fighter"] !== undefined) blueprint.fighter = file["fighter"] as boolean;
    if (file["livery"] !== undefined) Object.assign(blueprint, readLivery(file["livery"]));
    if (file["doctrine"] !== undefined) {
        blueprint.doctrine = toDoctrine(file["doctrine"]);
        const unreadDoctrine = doctrineUnread(file["doctrine"]);
        if (unreadDoctrine !== undefined) blueprint.unreadDoctrine = unreadDoctrine;
    }
    const unread = unreadOf(file, FILE_KEYS);
    if (unread !== undefined) blueprint.unread = unread;

    const rawHangar = file["hangar"] as Record<string, Record<string, unknown>> | undefined;
    if (rawHangar !== undefined) {
        const hangar: Record<string, Blueprint> = {};
        for (const [name, raw] of Object.entries(rawHangar)) hangar[name] = toBlueprint(raw);
        blueprint.hangar = hangar;
    }

    const rawAssemblies = file["assemblies"] as Record<string, Record<string, unknown>> | undefined;
    if (rawAssemblies !== undefined) {
        const assemblies: Record<string, Assembly> = {};
        for (const [name, raw] of Object.entries(rawAssemblies)) {
            const assembly: Assembly = { modules: toPlacements(raw["modules"] as unknown[], version) };
            if (raw["notes"] !== undefined) assembly.notes = raw["notes"] as string;
            if (raw["mirrorMode"] === true) assembly.mirrorMode = true;
            const unreadAssembly = unreadOf(raw, ASSEMBLY_KEYS);
            if (unreadAssembly !== undefined) assembly.unread = unreadAssembly;
            assemblies[name] = assembly;
        }
        blueprint.assemblies = assemblies;
    }

    // A file from before placements had ids, or one edited by hand, is given them here.
    const settled = settleIds(blueprint);
    if (version <= WHOLE_CLAW_FORMAT) clawsFromWhole(settled);
    return settled;
}

function toPlacements(raws: unknown[], version: number): Placement[] {
    return raws.map((value) => {
        const raw = currentRail(value as Record<string, unknown>);
        // Assigned conditionally rather than written as `angle: raw.angle`,
        // because `exactOptionalPropertyTypes` distinguishes an absent optional
        // field from one present and undefined, and the two must round-trip the
        // same way.
        if ("use" in raw) {
            const instance: AssemblyInstance = {
                use: raw["use"] as string,
                x: raw["x"] as number,
                y: raw["y"] as number,
            };
            if (raw["id"] !== undefined) instance.id = raw["id"] as number;
            if (raw["angle"] !== undefined) instance.angle = degreesToRadians(raw["angle"] as number);
            if (raw["mirror"] !== undefined) instance.mirror = raw["mirror"] as boolean;
            if (raw["repeat"] !== undefined) instance.repeat = raw["repeat"] as number;
            if (raw["step"] !== undefined) {
                const rawStep = raw["step"] as Record<string, unknown>;
                const step: AssemblyStep = { x: rawStep["x"] as number, y: rawStep["y"] as number };
                if (rawStep["angle"] !== undefined) step.angle = degreesToRadians(rawStep["angle"] as number);
                const unreadStep = unreadOf(rawStep, STEP_KEYS);
                if (unreadStep !== undefined) step.unread = unreadStep;
                instance.step = step;
            }
            if (raw["notes"] !== undefined) instance.notes = raw["notes"] as string;
            const unreadInstance = unreadOf(raw, INSTANCE_KEYS);
            if (unreadInstance !== undefined) instance.unread = unreadInstance;
            return instance;
        }

        const kind = currentKind(raw["kind"]) as ModuleKind;
        const reads = moduleReads(kind);
        const spec: ModuleSpec = {
            kind,
            x: raw["x"] as number,
            y: raw["y"] as number,
            length: (raw["length"] as number | undefined) ?? 0,
            width: (raw["width"] as number | undefined) ?? 0,
        };
        if (raw["id"] !== undefined) spec.id = raw["id"] as number;
        const angle = currentAngle(raw);
        if (angle !== undefined) spec.angle = degreesToRadians(angle);
        if (raw["reinforcement"] !== undefined) spec.reinforcement = raw["reinforcement"] as number;
        // Only what this kind reads; anything else is kept below as unread.
        const read = (key: string): boolean => raw[key] !== undefined && reads.includes(key);
        if (read("barrels")) spec.barrels = raw["barrels"] as number;
        if (read("nozzle")) spec.nozzle = raw["nozzle"] as number;
        if (read("barrelCalibres")) spec.barrelCalibres = raw["barrelCalibres"] as number;
        if (read("reach")) spec.reach = raw["reach"] as number;
        if (read("bore")) spec.bore = raw["bore"] as number;
        // Degrees in the file and radians in the simulation, as every other angle.
        if (read("traverse")) spec.traverse = degreesToRadians(raw["traverse"] as number);
        if (read("turning")) spec.turning = raw["turning"] as number;
        if (read("fuse")) spec.fuse = raw["fuse"] as number;
        if (read("fragments")) spec.fragments = raw["fragments"] as number;
        if (read("burstSpeed")) spec.burstSpeed = raw["burstSpeed"] as number;
        if (read("spread")) spec.spread = degreesToRadians(raw["spread"] as number);
        if (read("weapon")) spec.weapon = raw["weapon"] as boolean;
        if (read("main")) spec.main = raw["main"] as boolean;
        if (read("thick")) spec.thick = raw["thick"] as boolean;
        if (read("magnetic")) spec.magnetic = raw["magnetic"] as boolean;
        if (read("ready")) spec.ready = raw["ready"] as boolean;
        if (read("sealing")) spec.sealing = raw["sealing"] as number;
        if (read("drainPriority")) spec.drainPriority = raw["drainPriority"] as number;
        if (read("ammoReserve")) spec.ammoReserve = raw["ammoReserve"] as number;
        if (read("priority")) spec.priority = raw["priority"] as number;
        if (read("fill")) spec.fill = raw["fill"] as number;
        if (read("computing")) spec.computing = raw["computing"] as number;
        for (const key of CORE_SHARE_KEYS) if (read(key)) spec[key] = raw[key] as number;
        if (read("landingGear")) spec.landingGear = raw["landingGear"] as boolean;
        if (read("targetRate")) spec.targetRate = raw["targetRate"] as number;
        if (read("companion")) spec.companion = raw["companion"] as boolean;
        if (read("robotsPerBerth")) spec.robotsPerBerth = raw["robotsPerBerth"] as number;
        if (read("fighter")) spec.craft = raw["fighter"] as string;
        if (read("craft")) spec.craft = raw["craft"] as string;
        if (read("docked")) {
            const docked = raw["docked"] as string | boolean | number;
            if (typeof docked === "string") spec.craft = docked;
            // A count on a fighter bay; whether one sets out on a pad.
            spec.docked = typeof docked !== "number" ? docked !== false : raw["kind"] === "pad" ? docked > 0 : docked;
        }
        if (read("slots")) spec.slots = raw["slots"] as number;
        if (read("catapult")) spec.catapult = raw["catapult"] as number;
        if (read("keep")) spec.keep = raw["keep"] as number;
        if (read("buildAnchored")) spec.buildAnchored = raw["buildAnchored"] as boolean;
        if (read("craftAngle")) spec.craftAngle = degreesToRadians(raw["craftAngle"] as number);
        // Copied whole, so a key the block does not know goes back out with it.
        if (raw["targeting"] !== undefined) spec.targeting = { ...(raw["targeting"] as Partial<Targeting>) };
        if (raw["notes"] !== undefined) spec.notes = raw["notes"] as string;
        const legacy = legacyBarrel(spec, raw);
        if (version === WHOLE_LENGTH_FORMAT) blockFromWhole(spec);
        if (version <= ENGINE_FACE_FORMAT) middleFromFace(spec);
        if (version <= GEOMETRY_ARC_FORMAT) arcFromGeometry(spec);
        const unread = unreadOf(raw, legacy ? [...reads, "nozzle"] : reads);
        if (unread !== undefined) spec.unread = unread;
        if (read("vertices")) {
            // Re-centred on the corners' own middle and wound the way the simulation
            // holds them, which moves the module's position rather than the corners:
            // an author places three points on the ship and need not work out where
            // their centroid landed, nor which way round they went.
            const shaped = shapeModule(spec, raw["vertices"] as number[]);
            if (shaped !== null) return shaped;
        }
        return spec;
    });
}

/**
 * A blueprint from a parsed file, or a throw naming what makes it unreadable.
 *
 * Throwing rather than returning a union follows `moduleStats`: a caller with
 * a file it believes in should not have to unwrap, and one that does not
 * believe in it should ask `blueprintFileProblem` first.
 *
 * What comes back is a layout, not a ship: the design rules are not checked
 * here. `compileBlueprint` is where a blueprint has to be flyable, so nothing
 * invalid reaches a battle, and an editor can open a broken layout and show
 * what is wrong with it.
 */
export function parseBlueprint(value: unknown): Blueprint {
    const problem = blueprintFileProblem(value);
    if (problem !== null) throw new Error(`Invalid ship design file — ${problem}`);
    return toBlueprint(value as Record<string, unknown>);
}

/** What `parseBlueprint` reads: the inverse, for saving and for export. */
export function serialiseBlueprint(blueprint: Blueprint): Record<string, unknown> {
    const file: Record<string, unknown> = {
        formatVersion: BLUEPRINT_FORMAT_VERSION,
        name: blueprint.name,
    };
    if (blueprint.category !== undefined) file["category"] = blueprint.category;
    if (blueprint.notes !== undefined) file["notes"] = blueprint.notes;
    if (blueprint.ignoredWarnings !== undefined && Object.keys(blueprint.ignoredWarnings).length > 0)
        file["ignoredWarnings"] = { ...blueprint.ignoredWarnings };
    if (blueprint.fighter !== undefined) file["fighter"] = blueprint.fighter;
    const livery = writtenLivery(blueprint);
    if (livery !== undefined) file["livery"] = livery;
    if (blueprint.doctrine !== undefined || blueprint.unreadDoctrine !== undefined) {
        // Only what it says differently from the default, so a file stays short
        // and a default that moves later moves for every ship that never had an
        // opinion about it.
        const doctrine = mergeUnread(
            blueprint.doctrine === undefined ? undefined : serialiseDoctrine(blueprint.doctrine),
            blueprint.unreadDoctrine,
        );
        if (doctrine !== undefined) file["doctrine"] = doctrine;
    }

    if (blueprint.hangar !== undefined) {
        const hangar: Record<string, unknown> = {};
        for (const [name, fighter] of Object.entries(blueprint.hangar)) hangar[name] = serialiseBlueprint(fighter);
        file["hangar"] = hangar;
    }

    if (blueprint.assemblies !== undefined) {
        const assemblies: Record<string, unknown> = {};
        for (const [name, assembly] of Object.entries(blueprint.assemblies)) {
            const raw: Record<string, unknown> = {};
            if (assembly.notes !== undefined) raw["notes"] = assembly.notes;
            if (assembly.mirrorMode === true) raw["mirrorMode"] = true;
            raw["modules"] = assembly.modules.map(serialisePlacement);
            writeUnread(raw, assembly.unread);
            assemblies[name] = raw;
        }
        file["assemblies"] = assemblies;
    }

    file["modules"] = blueprint.modules.map(serialisePlacement);
    writeUnread(file, blueprint.unread);

    return file;
}

/** A block as serialised, with its unread keys merged back in, one level into objects. */
function mergeUnread(block: Record<string, unknown> | undefined, unread: UnreadKeys | undefined): Record<string, unknown> | undefined {
    if (unread === undefined) return block;
    const out: Record<string, unknown> = { ...block };
    for (const [key, value] of Object.entries(unread)) {
        const held = out[key];
        if (isObject(held) && isObject(value)) out[key] = { ...held, ...value };
        else if (held === undefined) out[key] = value;
    }
    return out;
}

/**
 * Everything in a blueprint that its file carried and nothing reads, as one
 * warning per place: so an editor can say so on opening it and again on
 * saving it, since saving writes those keys back as they were.
 */
export function blueprintWarnings(blueprint: Blueprint): string[] {
    const out: string[] = [];
    unreadWarning("the file", blueprint.unread, out);
    unreadWarning("livery", blueprint.livery?.unread, out);
    liveryWarnings(blueprint, out);
    if (blueprint.unreadDoctrine !== undefined) {
        const { targeting, approach, ...top } = blueprint.unreadDoctrine as Record<string, unknown>;
        unreadWarning("doctrine", Object.keys(top).length > 0 ? top : undefined, out);
        unreadWarning("doctrine.targeting", isObject(targeting) ? targeting : undefined, out);
        unreadWarning("doctrine.approach", isObject(approach) ? approach : undefined, out);
    }
    for (const [name, assembly] of Object.entries(blueprint.assemblies ?? {})) {
        unreadWarning(`assembly ${name}`, assembly.unread, out);
        placementWarnings(assembly.modules, `assembly ${name}: modules`, out);
    }
    placementWarnings(blueprint.modules, "modules", out);
    return out;
}

function placementWarnings(placements: readonly Placement[], where: string, out: string[]): void {
    placements.forEach((placement, i) => {
        const at = `${where}[${i}]`;
        unreadWarning(at, placement.unread, out);
        if (isInstance(placement)) {
            unreadWarning(`${at}: step`, placement.step?.unread, out);
            return;
        }
        if (placement.targeting !== undefined) {
            unreadWarning(`${at}: targeting`, unreadOf(placement.targeting as Record<string, unknown>, TARGETING_FIELDS), out);
        }
    });
}

function serialisePlacement(placement: Placement): Record<string, unknown> {
    if (isInstance(placement)) {
        const raw: Record<string, unknown> = {
            ...(placement.id === undefined ? {} : { id: placement.id }),
            use: placement.use,
            x: placement.x,
            y: placement.y,
        };
        if (placement.angle !== undefined) raw["angle"] = radiansToDegrees(placement.angle);
        if (placement.mirror !== undefined) raw["mirror"] = placement.mirror;
        if (placement.repeat !== undefined) raw["repeat"] = placement.repeat;
        if (placement.step !== undefined) {
            const step: Record<string, unknown> = { x: placement.step.x, y: placement.step.y };
            if (placement.step.angle !== undefined) step["angle"] = radiansToDegrees(placement.step.angle);
            writeUnread(step, placement.step.unread);
            raw["step"] = step;
        }
        if (placement.notes !== undefined) raw["notes"] = placement.notes;
        writeUnread(raw, placement.unread);
        return raw;
    }

    const raw: Record<string, unknown> = {
        ...(placement.id === undefined ? {} : { id: placement.id }),
        kind: placement.kind,
        x: placement.x,
        y: placement.y,
    };
    if (placement.angle !== undefined) raw["angle"] = radiansToDegrees(placement.angle);
    raw["length"] = placement.length;
    raw["width"] = placement.width;
    if (placement.vertices !== undefined && canShape(placement.kind)) {
        raw["vertices"] = [...placement.vertices];
    }
    if (placement.reinforcement !== undefined) raw["reinforcement"] = placement.reinforcement;
    // Only what this kind reads: a dormant field is a running mutation's memory
    // of what the module used to be, and a file is not the place for it.
    if (placement.barrels !== undefined && countsOutlets(placement.kind)) {
        raw["barrels"] = placement.barrels;
    }
    if (placement.nozzle !== undefined && readsNozzle(placement.kind)) {
        raw["nozzle"] = placement.nozzle;
    }
    if (placement.barrelCalibres !== undefined && readsBarrelCalibres(placement.kind)) {
        raw["barrelCalibres"] = placement.barrelCalibres;
    }
    if (placement.reach !== undefined && readsReach(placement.kind)) raw["reach"] = placement.reach;
    if (placement.bore !== undefined && readsBarrelCalibres(placement.kind)) {
        raw["bore"] = placement.bore;
    }
    if (placement.traverse !== undefined && isWeaponMount(placement.kind)) {
        raw["traverse"] = radiansToDegrees(placement.traverse);
    }
    if (placement.turning !== undefined && readsTurning(placement.kind)) raw["turning"] = placement.turning;
    if (readsFuse(placement.kind)) {
        if (placement.fuse !== undefined) raw["fuse"] = placement.fuse;
        if (placement.fragments !== undefined) raw["fragments"] = placement.fragments;
        if (placement.burstSpeed !== undefined) raw["burstSpeed"] = placement.burstSpeed;
    }
    if (placement.kind === "warhead") {
        if (placement.fragments !== undefined) raw["fragments"] = placement.fragments;
        if (placement.spread !== undefined) raw["spread"] = radiansToDegrees(placement.spread);
    }
    if (placement.weapon !== undefined && readsWeapon(placement.kind)) {
        raw["weapon"] = placement.weapon;
    }
    if (placement.main !== undefined && readsMain(placement.kind)) {
        raw["main"] = placement.main;
    }
    if (placement.thick !== undefined && readsThick(placement.kind)) {
        raw["thick"] = placement.thick;
    }
    if (placement.magnetic !== undefined && readsMagnetic(placement.kind)) {
        raw["magnetic"] = placement.magnetic;
    }
    if (placement.ready !== undefined && readsReady(placement.kind)) {
        raw["ready"] = placement.ready;
    }
    if (placement.sealing !== undefined && readsSealing(placement.kind)) {
        raw["sealing"] = placement.sealing;
    }
    if (placement.drainPriority !== undefined && readsDrainPriority(placement.kind)) {
        raw["drainPriority"] = placement.drainPriority;
    }
    if (placement.ammoReserve !== undefined && readsAmmoReserve(placement.kind)) raw["ammoReserve"] = placement.ammoReserve;
    if (placement.priority !== undefined && readsPriority(placement.kind)) raw["priority"] = placement.priority;
    if (placement.fill !== undefined && readsFill(placement.kind)) raw["fill"] = placement.fill;
    if (placement.computing !== undefined && readsComputing(placement.kind)) raw["computing"] = placement.computing;
    for (const key of CORE_SHARE_KEYS) if (placement[key] !== undefined && readsComputing(placement.kind)) raw[key] = placement[key];
    if (placement.landingGear !== undefined && readsComputing(placement.kind)) raw["landingGear"] = placement.landingGear;
    if (placement.targetRate !== undefined && readsTargetRate(placement.kind)) raw["targetRate"] = placement.targetRate;
    if (placement.companion !== undefined && readsComputing(placement.kind)) raw["companion"] = placement.companion;
    if (placement.robotsPerBerth !== undefined && readsRobotsPerBerth(placement.kind)) raw["robotsPerBerth"] = placement.robotsPerBerth;
    if (readsCraft(placement.kind)) {
        if (placement.craft !== undefined) raw["craft"] = placement.craft;
        if (placement.docked !== undefined && readsDocked(placement.kind)) raw["docked"] = placement.docked;
        if (placement.keep !== undefined) raw["keep"] = placement.keep;
        if (placement.buildAnchored !== undefined) raw["buildAnchored"] = placement.buildAnchored;
    }
    if (placement.slots !== undefined && readsBayLayout(placement.kind)) raw["slots"] = placement.slots;
    if (placement.catapult !== undefined && readsBayLayout(placement.kind)) raw["catapult"] = placement.catapult;
    if (placement.craftAngle !== undefined && readsCraftAngle(placement.kind)) raw["craftAngle"] = radiansToDegrees(placement.craftAngle);
    // Written as authored: a mount's block is already only its differences from
    // the ship it is on, so there is nothing to subtract.
    if (placement.targeting !== undefined) raw["targeting"] = { ...placement.targeting };
    if (placement.notes !== undefined) raw["notes"] = placement.notes;
    writeUnread(raw, placement.unread);
    return raw;
}
