import {
    inReachDesign,
    masksWholeArc,
    math,
    shotCharge,
    shotFuel,
    shotMetal,
    volleyCharge,
    type Blueprint,
    type DesignTurret,
    type ShipDesign,
} from "../sim/index.js";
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

/**
 * Seconds per √metre of radius a ship may take to swing 180° from rest on the turn it has one way,
 * before it is slow. By √radius because a ship built alike but bigger turns slower as √size.
 */
const SWING_PER_ROOT_METRE = 10;

/** How much worse than it was ignored at a measure may be and stay ignored: round-off, not a change. */
const IGNORE_TOLERANCE = 1e-6;

/**
 * Every warning a design earns, its handling's only where its envelopes are known. Each is the
 * most general that holds, and stands for those it makes inevitable: a ship with no engines is
 * told that, not that it cannot turn.
 *
 * A module a problem names (`faulty`, drawn-module indices) is left out of every warning, as though
 * it did nothing: it has to be fixed anyway, and what it gets wrong now may not hold once it is.
 * `envelope` is measured with them working; the handling is measured again without them.
 */
export function designWarnings(design: ShipDesign | null, envelope: Envelopes | null, faulty: readonly number[] = []): DesignWarning[] {
    if (design === null) return [];
    const idle = faultyPlaces(design, faulty);
    const reach = [...reachWarnings(design, idle), ...supplyWarnings(design, idle)];
    const pushes = (d: ShipDesign): boolean => d.modules.some((module) => module.stats.thrust > 0);
    const flying = inReachDesign(design, idle);
    if (pushes(flying)) {
        const measured = idle.size === 0 || envelope === null ? envelope : envelopes(flying);
        return [...reach, ...exhaustWarnings(design, idle), ...handlingWarnings(design, measured, idle)];
    }
    // None in reach is among the reach warnings already, and a faulty one among the problems.
    return pushes(design) ? reach : [...reach, { text: "it has no engines, so it cannot move or turn", measures: { noEngines: 1 } }];
}

/** Where in `design.modules` the drawn modules `faulty` are; a module a draft left out is nowhere. */
function faultyPlaces(design: ShipDesign, faulty: readonly number[]): ReadonlySet<number> {
    if (faulty.length === 0) return NONE;
    const drawn = new Set(faulty);
    const places = new Set<number>();
    design.modules.forEach((module, m) => {
        if (drawn.has(module.index)) places.add(m);
    });
    return places;
}

const NONE: ReadonlySet<number> = new Set();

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
export function reachWarnings(design: ShipDesign | null, idle: ReadonlySet<number> = NONE): DesignWarning[] {
    if (design === null) return [];
    const out = (m: number): boolean => design.coveredBy?.[m]?.length === 0;
    const engines = design.modules.flatMap((module, m) => (module.stats.thrust > 0 && !idle.has(m) ? [m] : []));
    const stranded = engines.length > 0 && engines.every(out);
    const unreached: [number, string][] = [];
    design.modules.forEach((module, m) => {
        if (idle.has(m) || !out(m) || (stranded && module.stats.thrust > 0)) return;
        unreached.push([module.index, `module ${module.index} (${module.spec.kind}) is out of every core's reach, so it will not work`]);
    });
    const blind: [number, string][] = [];
    for (const turret of design.turrets) {
        if (idle.has(turret.module) || out(turret.module) || !isBlind(turret)) continue;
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

/** Whether a mount can only point where its own ship is in the way. */
function isBlind(turret: DesignTurret): boolean {
    const mount = turret.mount;
    return masksWholeArc(mount.mask ?? [], mount.leftArc ?? math.PI, mount.rightArc ?? math.PI);
}

/**
 * A weapon that can never be loaded again once its first shot is spent, as the battle loads it
 * (`Ships.canFire`): its piece of hull has no room for a round's metal, or for its fuel, or neither
 * generates nor can store a shot's charge. Room, not what it sets out with, since what it lacks may be
 * brought aboard. Each by its module and what it lacks. One out of reach or blind is warned of already.
 */
export function supplyWarnings(design: ShipDesign, idle: ReadonlySet<number> = NONE): DesignWarning[] {
    const pieceOf = (m: number): number => design.pieces?.[m] ?? 0;
    const short = (room: number, need: number): boolean => need > 0 && room < need * (1 - 1e-9);
    const out: DesignWarning[] = [];
    for (const turret of design.turrets) {
        const m = turret.module;
        if (idle.has(m) || design.coveredBy?.[m]?.length === 0 || isBlind(turret)) continue;
        let metal = 0;
        let fuel = 0;
        let charge = 0;
        let generation = 0;
        design.modules.forEach((module, k) => {
            if (idle.has(k) || pieceOf(k) !== pieceOf(m)) return;
            metal += module.stats.metal;
            fuel += module.stats.fuel;
            charge += module.stats.charge;
            generation += module.stats.generation;
        });
        const gun = turret.gun;
        const lacks: [string, string, string][] = [];
        if (short(metal, shotMetal(gun))) lacks.push(["noRounds", "no room for the metal to make its rounds", "a hold or a bigger core"]);
        if (short(fuel, shotFuel(gun))) lacks.push(["noFuel", "no room for the fuel to fire its rounds", "a tank"]);
        const shot = gun.bankEnergy > 0 ? volleyCharge(gun) : shotCharge(gun);
        if (!(generation > 0) && short(charge, shot))
            lacks.push(["noCharge", "no generator, nor batteries enough for a shot", "a generator"]);
        if (lacks.length === 0) continue;
        const module = design.modules[m]!;
        const has = lacks.map(([, what]) => what).join(" and ");
        const add = [...new Set(lacks.map(([, , fix]) => fix))].join(" and ");
        out.push({
            text: `module ${module.index} (${module.spec.kind}) has ${has}, so it fires the shot it sets out with and no more: add ${add}`,
            measures: Object.fromEntries(lacks.map(([kind]) => [`${kind}:${module.index}`, 1])),
        });
    }
    return out;
}

/**
 * Exhaust that hits its own hull, by any amount: the hull should be clear of every plume. As a share of
 * all its working engines' exhaust with them all firing, so it is one figure however many are at fault.
 * An `idle` engine is left out: one overlapping another module has its plume blocked only by the overlap.
 */
export function exhaustWarnings(design: ShipDesign, idle: ReadonlySet<number> = NONE): DesignWarning[] {
    let thrust = 0;
    let blocked = 0;
    for (const engine of design.engines) {
        if (design.coveredBy?.[engine.module ?? -1]?.length === 0 || idle.has(engine.module ?? -1)) continue;
        thrust += engine.maxThrust;
        blocked += engine.maxThrust * (1 - (engine.escaping ?? 1));
    }
    const share = thrust > 0 ? blocked / thrust : 0;
    // Round-off is not a plume touching the hull.
    if (!(share > 1e-9)) return [];
    const shown = share < 0.005 ? "under 1" : (share * 100).toFixed(0);
    return [{ text: `${shown}% of its exhaust hits its own hull`, measures: { exhaustBlocked: share } }];
}

/**
 * What flies too badly to launch unasked: a turn one way too slow, or none. A turn counts whatever it
 * pushes the ship, as steering by uneven thrust does; how it flies otherwise is for the player to see.
 */
export function handlingWarnings(design: ShipDesign | null, envelope: Envelopes | null, idle: ReadonlySet<number> = NONE): DesignWarning[] {
    if (design === null || envelope === null) return [];
    const reachable = inReachDesign(design, idle);
    const s = designStats(reachable, envelope);
    const limit = SWING_PER_ROOT_METRE * Math.sqrt(reachable.radius);
    // The least turn that swings 180° within the limit, rad/s², and how far short of it each way is, 0 to 1.
    const needed = (2 * math.PI) / (limit * limit);
    const left = swingTime(math.PI, s.turnLeft);
    const right = swingTime(math.PI, s.turnRight);
    const short = { turnLeft: 1 - s.turnLeft / needed, turnRight: 1 - s.turnRight / needed };
    const slow = (time: number): boolean => !(time <= limit);
    // So far past the limit it is round-off, as from an engine whose exhaust the hull blocks: none.
    const turn = (side: string, time: number): string =>
        time < 1000 * limit ? `it turns ${side} slowly: 180° from rest takes ${time.toFixed(0)} s` : `it cannot turn ${side}`;
    if (slow(left) && slow(right) && turn("", left) === turn("", right)) {
        return [{ text: turn(left < 1000 * limit ? "either way" : "at all", left), measures: short }];
    }
    // Turning one way only, nothing stops a turn once begun: it spins.
    const spins = (time: number, other: number, otherSide: string): string =>
        time >= 1000 * limit && other < 1000 * limit ? `, so once it turns to ${otherSide} it cannot stop: it spins` : "";
    const out: DesignWarning[] = [];
    if (slow(left)) out.push({ text: turn("to port", left) + spins(left, right, "starboard"), measures: { turnLeft: short.turnLeft } });
    if (slow(right)) out.push({ text: turn("to starboard", right) + spins(right, left, "port"), measures: { turnRight: short.turnRight } });
    return out;
}
