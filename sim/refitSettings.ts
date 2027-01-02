import { CORE_COMPUTING_SHARE, DEFAULT_NOZZLE_WIDTHS, type ModuleSpec, TRAVERSE_GEAR_FRACTION } from "./modules.js";

/**
 * Which of a module's fields are settings: what it is told to do or is loaded with, which a refit changes on the
 * module as it stands, rather than how it is made, which takes building again. A field in neither list is how it is made.
 */

const SETTINGS: readonly (keyof ModuleSpec)[] = [
    "id",
    "notes",
    "unread",
    "targeting",
    "main",
    "weapon",
    "ready",
    "priority",
    "drainPriority",
    "ammoReserve",
    "fill",
    "docked",
    "keep",
    "buildAnchored",
    "craftAngle",
    "robotsPerBerth",
];

/** What a gun is loaded with; a warhead's are how it is made. */
const SHELL_SETTINGS: readonly (keyof ModuleSpec)[] = ["fuse", "fragments", "burstSpeed"];

const NO_SETTINGS: readonly (keyof ModuleSpec)[] = [];

/** What a field that is how a module is made reads as when unsaid, where that is one value: saying it changes nothing. */
const UNSAID: Partial<Record<keyof ModuleSpec, unknown>> = {
    angle: 0,
    reinforcement: 1,
    barrels: 1,
    nozzle: DEFAULT_NOZZLE_WIDTHS,
    bore: 1,
    turning: TRAVERSE_GEAR_FRACTION,
    thick: false,
    magnetic: false,
    sealing: 0,
    computing: CORE_COMPUTING_SHARE,
    landingGear: true,
    targetRate: 1,
    catapult: 1,
};

/** The fields of a module like `spec` that are settings. The player's own core has none: a refit keeps it just as it is. */
function settingsOf({ kind, companion }: ModuleSpec): readonly (keyof ModuleSpec)[] {
    if (companion === true) return NO_SETTINGS;
    if (kind === "warhead") return SETTINGS;
    // A turret's ring goes all the way round whatever it is told; a hull mount's bed is built for its arc.
    if (kind === "turret" || kind === "beamTurret") return [...SETTINGS, ...SHELL_SETTINGS, "traverse"];
    // A hangar's slots are built to the size of its craft.
    if (kind === "pad" || kind === "slipway") return [...SETTINGS, "craft"];
    return [...SETTINGS, ...SHELL_SETTINGS];
}

/** How a module is made and where: `spec` without its settings, or what it says that it need not. */
export function madeAs(spec: ModuleSpec): Partial<ModuleSpec> {
    const made: Partial<ModuleSpec> = { ...spec };
    for (const key of settingsOf(spec)) delete made[key];
    for (const key of Object.keys(UNSAID) as (keyof ModuleSpec)[]) if (made[key] === UNSAID[key]) delete made[key];
    return made;
}

/** The fields in which two modules are made differently. */
export function madeDifferently(a: ModuleSpec, b: ModuleSpec): (keyof ModuleSpec)[] {
    const [was, now] = [madeAs(a), madeAs(b)];
    const keys = new Set([...Object.keys(was), ...Object.keys(now)] as (keyof ModuleSpec)[]);
    return [...keys].filter((key) => JSON.stringify(was[key]) !== JSON.stringify(now[key]));
}

/** `spec` with the settings of `to`, made the same: itself where it has them already. */
export function withSettings(spec: ModuleSpec, to: ModuleSpec): ModuleSpec {
    const keys = settingsOf(to);
    if (keys.every((key) => JSON.stringify(spec[key]) === JSON.stringify(to[key]))) return spec;
    const next: Partial<Record<keyof ModuleSpec, unknown>> = { ...spec };
    for (const key of keys) {
        if (to[key] === undefined) delete next[key];
        else next[key] = to[key];
    }
    return next as ModuleSpec;
}
