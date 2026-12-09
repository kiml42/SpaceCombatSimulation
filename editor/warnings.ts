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

/**
 * Every warning a design earns, its handling's only where its envelopes are known. Each is the
 * most general that holds, and stands for those it makes inevitable: a ship with no engines is
 * told that, not every way it cannot push or turn.
 */
export function designWarnings(design: ShipDesign | null, envelope: Envelopes | null): DesignWarning[] {
    if (design === null) return [];
    const reach = reachWarnings(design);
    const pushes = (d: ShipDesign): boolean => d.modules.some((module) => module.stats.thrust > 0);
    if (pushes(inReachDesign(design))) return [...reach, ...handlingWarnings(design, envelope)];
    // None in reach is among the reach warnings already.
    return pushes(design) ? reach : [...reach, { text: "it has no engines, so it cannot move or turn", measures: { noEngines: 1 } }];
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

/**
 * What flies but does nothing: a module out of every core's reach, and a gun that can only point at
 * its own ship. Every engine out of reach is one warning, that it cannot move, and a gun out of reach
 * is not also said never to fire.
 */
export function reachWarnings(design: ShipDesign | null): DesignWarning[] {
    if (design === null) return [];
    const out = (m: number): boolean => design.coveredBy?.[m]?.length === 0;
    const engines = design.modules.flatMap((module, m) => (module.stats.thrust > 0 ? [m] : []));
    const stranded = engines.length > 0 && engines.every(out);
    const unreached: [number, string][] = [];
    design.modules.forEach((module, m) => {
        if (!out(m) || (stranded && module.stats.thrust > 0)) return;
        unreached.push([module.index, `module ${module.index} (${module.spec.kind}) is out of every core's reach, so it will not work`]);
    });
    const blind: [number, string][] = [];
    for (const turret of design.turrets) {
        const mount = turret.mount;
        if (out(turret.module) || !masksWholeArc(mount.mask ?? [], mount.leftArc ?? math.PI, mount.rightArc ?? math.PI)) continue;
        const module = design.modules[turret.module]!;
        blind.push([
            module.index,
            `module ${module.index} (${module.spec.kind}) can only point where its own ship is in the way, so it will never fire`,
        ]);
    }
    // Each by its module, so ignoring one does not hide another.
    return [
        ...(stranded
            ? [{ text: "none of its engines is in a core's reach, so it cannot move or turn", measures: { enginesOutOfReach: 1 } }]
            : []),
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
    WAYS.forEach((way, k) => {
        if (blocked[k]! > 0) push[`push:${way}`] = blocked[k]! / sampled[k]!;
    });
    const pushes = (i: number): boolean => envelope.holding[i % envelope.samples]! > 0;
    const anyWay = envelope.holding.some((_, i) => pushes(i));
    // A way is named if it cannot push straight that way or along most of it, so a ship that pushes only
    // dead ahead is not told it cannot push ahead; a narrow gap between two ways names those it falls in.
    let named = WAYS.filter((_, k) => !pushes((k * envelope.samples) / WAYS.length) || blocked[k]! * 2 >= sampled[k]!);
    if (named.length === 0) named = WAYS.filter((_, k) => blocked[k]! > 0);
    // Pushing only between ways, it is told the ways it pushes some of.
    if (named.length === WAYS.length) named = WAYS.filter((_, k) => blocked[k] === sampled[k]);
    const list = (ways: readonly string[], and: string): string =>
        ways.length === 1 ? ways[0]! : `${ways.slice(0, -1).join(", ")} ${and} ${ways[ways.length - 1]!}`;
    const limit = SWING_PER_ROOT_METRE * Math.sqrt(reachable.radius);
    // The least turn that swings 180° within the limit, rad/s², and how far short of it each way is, 0 to 1.
    const needed = (2 * math.PI) / (limit * limit);
    const left = swingTime(math.PI, s.holdingTurnLeft);
    const right = swingTime(math.PI, s.holdingTurnRight);
    const short = { turnLeft: 1 - s.holdingTurnLeft / needed, turnRight: 1 - s.holdingTurnRight / needed };

    if (!anyWay && !Number.isFinite(left) && !Number.isFinite(right)) {
        // Every push turns it and every turn pushes it: one warning, not one for each.
        out.push({ text: "it cannot push itself without turning, or turn without pushing itself", measures: { ...push, ...short } });
        return out;
    }
    if (!anyWay) {
        out.push({ text: "it cannot push itself any way without turning, so it cannot move while it holds a heading", measures: push });
    } else if (named.length * 2 > WAYS.length) {
        // Most ways blocked: what it can do is the shorter and more useful list.
        const free = WAYS.filter((way) => !named.includes(way));
        out.push({
            text: `it can push itself only ${list(free, "and")} without turning, so it must turn to move any other way`,
            measures: push,
        });
    } else if (named.length > 0) {
        out.push({
            text: `it cannot push itself ${list(named, "or")} without turning, so it cannot move that way while it holds a heading`,
            measures: push,
        });
    }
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
