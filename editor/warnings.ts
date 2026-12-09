import { inReachDesign, masksWholeArc, math, type Blueprint, type ShipDesign } from "../sim/index.js";
import { designStats, envelopes, swingTime, type Envelopes } from "./stats.js";

/**
 * What flies but flies badly or does nothing: listed in the ship editor beside its problems,
 * and asked about before a ship that has any is launched. Never a reason to refuse it.
 *
 * Each can be ignored: the design keeps how bad it was then (`Blueprint.ignoredWarnings`),
 * and it is given again only once it is worse.
 */

/** A warning, and how bad it is by each kind it reports, larger worse: what ignoring it keeps. */
export interface DesignWarning {
    readonly text: string;
    readonly measures: Readonly<Record<string, number>>;
}

/** Above this share of its push given up to stop it spinning, a layout's balance is worth a warning. */
const HEADING_COST_WARNING = 0.25;

/**
 * Seconds per √metre of radius a ship may take to swing 180° from rest on the turn it has without
 * pushing itself, before it is slow. By √radius because a ship built alike but bigger turns slower
 * as √size.
 */
const SWING_PER_ROOT_METRE = 10;

/** How much worse than it was ignored at a measure may be and stay ignored: round-off, not a change. */
const IGNORE_TOLERANCE = 1e-6;

/** The eight ways round from the bow, anticlockwise, as a player reads them. */
const WAYS = [
    "ahead",
    "ahead and to port",
    "to port",
    "astern and to port",
    "astern",
    "astern and to starboard",
    "to starboard",
    "ahead and to starboard",
] as const;

/** Every warning a design earns, its handling's only where its envelopes are known. */
export function designWarnings(design: ShipDesign | null, envelope: Envelopes | null): DesignWarning[] {
    return [...reachWarnings(design), ...handlingWarnings(design, envelope)];
}

/** Whether a warning is no worse than it was when it was ignored. */
export function isIgnored(warning: DesignWarning, ignored: Readonly<Record<string, number>> | undefined): boolean {
    if (ignored === undefined) return false;
    return Object.entries(warning.measures).every(([kind, measure]) => {
        const at = ignored[kind];
        return at !== undefined && measure <= at + IGNORE_TOLERANCE * Math.max(1, Math.abs(at));
    });
}

/** The design with these warnings ignored at how bad they are now, or no longer ignored. */
export function ignoring(blueprint: Blueprint, warnings: readonly DesignWarning[], ignore: boolean): Blueprint {
    const next: Record<string, number> = { ...blueprint.ignoredWarnings };
    for (const warning of warnings) {
        for (const [kind, measure] of Object.entries(warning.measures)) {
            if (ignore) next[kind] = measure;
            else delete next[kind];
        }
    }
    const { ignoredWarnings: _, ...rest } = blueprint;
    return Object.keys(next).length === 0 ? rest : { ...rest, ignoredWarnings: next };
}

/** One warning a fleet's design earns, and whether that design ignores it. */
export interface FleetWarning {
    readonly design: string;
    readonly warning: DesignWarning;
    readonly ignored: boolean;
}

/** Every warning the designs a fleet puts on the field earn, each design once. */
export function fleetLaunchWarnings(
    ships: readonly { readonly design: string }[],
    designs: readonly (ShipDesign | null)[],
    blueprints: Readonly<Record<string, Blueprint>>,
): FleetWarning[] {
    const seen = new Set<string>();
    const out: FleetWarning[] = [];
    ships.forEach((ship, i) => {
        const design = designs[i] ?? null;
        if (design === null || seen.has(ship.design)) return;
        seen.add(ship.design);
        const ignored = blueprints[ship.design]?.ignoredWarnings;
        for (const warning of designWarnings(design, envelopes(inReachDesign(design)))) {
            out.push({ design: ship.design, warning, ignored: isIgnored(warning, ignored) });
        }
    });
    return out;
}

/** What flies but does nothing: a module out of every core's reach, and a gun that can only point at its own ship. */
export function reachWarnings(design: ShipDesign | null): DesignWarning[] {
    if (design === null) return [];
    const unreached: [number, string][] = [];
    design.coveredBy?.forEach((cores, m) => {
        if (cores === null || cores.length > 0) return;
        const module = design.modules[m]!;
        unreached.push([module.index, `module ${module.index} (${module.spec.kind}) is out of every core's reach, so it will not work`]);
    });
    const blind: [number, string][] = [];
    for (const turret of design.turrets) {
        const mount = turret.mount;
        if (!masksWholeArc(mount.mask ?? [], mount.leftArc ?? math.PI, mount.rightArc ?? math.PI)) continue;
        const module = design.modules[turret.module]!;
        blind.push([
            module.index,
            `module ${module.index} (${module.spec.kind}) can only point where its own ship is in the way, so it will never fire`,
        ]);
    }
    // Each by its module, so ignoring one does not hide another.
    return [
        ...unreached.map(([index, text]) => ({ text, measures: { [`outOfReach:${index}`]: 1 } })),
        ...blind.map(([index, text]) => ({ text, measures: { [`neverFires:${index}`]: 1 } })),
    ];
}

/** What flies but flies badly: ways it cannot push without turning, turns it cannot make without pushing, and a costly balance. */
export function handlingWarnings(design: ShipDesign | null, envelope: Envelopes | null): DesignWarning[] {
    if (design === null || envelope === null) return [];
    const reachable = inReachDesign(design);
    const s = designStats(reachable, envelope);
    const out: DesignWarning[] = [];

    // How many of each way's samples it cannot push along; halfway between two ways counts for both,
    // so a gap reads the same either side of the bow.
    const blocked = new Array<number>(WAYS.length).fill(0);
    const sampled = new Array<number>(WAYS.length).fill(0);
    for (let i = 0; i < envelope.samples; i++) {
        const at = (i * WAYS.length) / envelope.samples;
        const ways = at % 1 === 0.5 ? [Math.floor(at), Math.ceil(at)] : [Math.floor(at + 0.5)];
        for (const way of ways) {
            sampled[way % WAYS.length]!++;
            if (!(envelope.holding[i]! > 0)) blocked[way % WAYS.length]!++;
        }
    }
    // Each way by itself, so ignoring one does not hide another, as the share of it that is blocked.
    const push: Record<string, number> = {};
    const named: string[] = [];
    WAYS.forEach((way, k) => {
        if (blocked[k]! === 0) return;
        push[`push:${way}`] = blocked[k]! / sampled[k]!;
        named.push(way);
    });
    if (named.length === WAYS.length) {
        out.push({ text: "it cannot push itself any way without turning, so it cannot move while it holds a heading", measures: push });
    } else if (named.length > 0) {
        const listed = named.length === 1 ? named[0]! : `${named.slice(0, -1).join(", ")} or ${named[named.length - 1]!}`;
        out.push({
            text: `it cannot push itself ${listed} without turning, so it cannot move that way while it holds a heading`,
            measures: push,
        });
    }

    const limit = SWING_PER_ROOT_METRE * Math.sqrt(reachable.radius);
    // The least turn that swings 180° within the limit, rad/s², and how far short of it each way is, 0 to 1.
    const needed = (2 * math.PI) / (limit * limit);
    const left = swingTime(math.PI, s.holdingTurnLeft);
    const right = swingTime(math.PI, s.holdingTurnRight);
    const short = { turnLeft: 1 - s.holdingTurnLeft / needed, turnRight: 1 - s.holdingTurnRight / needed };
    const slow = (time: number): boolean => !(time <= limit);
    const turn = (side: string, time: number): string =>
        Number.isFinite(time)
            ? `it turns ${side} slowly without pushing itself: 180° from rest takes ${time.toFixed(0)} s`
            : `it cannot turn ${side} without pushing itself`;
    if (slow(left) && slow(right) && turn("", left) === turn("", right)) {
        out.push({ text: turn(Number.isFinite(left) ? "either way" : "at all", left), measures: short });
    } else {
        if (slow(left)) out.push({ text: turn("to port", left), measures: { turnLeft: short.turnLeft } });
        if (slow(right)) out.push({ text: turn("to starboard", right), measures: { turnRight: short.turnRight } });
    }

    // Where it can push at all: a way it cannot is warned of above, not as everything given up.
    let cost = 0;
    for (let i = 0; i < envelope.samples; i++) {
        const free = envelope.free[i]!;
        if (envelope.holding[i]! > 0 && free > 0) cost = Math.max(cost, 1 - envelope.holding[i]! / free);
    }
    if (cost > HEADING_COST_WARNING) {
        out.push({
            text: `its thrust is off its centre of mass: pushing some ways it gives up to ${(cost * 100).toFixed(0)}% of its push to hold its heading`,
            measures: { headingCost: cost },
        });
    }
    return out;
}
