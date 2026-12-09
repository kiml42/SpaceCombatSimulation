import { inReachDesign, masksWholeArc, math, type ShipDesign } from "../sim/index.js";
import { designStats, envelopes, swingTime, type Envelopes } from "./stats.js";

/**
 * What flies but flies badly or does nothing: listed in the ship editor beside its problems,
 * and asked about before a ship that has any is launched. Never a reason to refuse it.
 */

/** Above this share of its push given up to stop it spinning, a layout's balance is worth a warning. */
const HEADING_COST_WARNING = 0.25;

/**
 * Seconds per √metre of radius a ship may take to swing 180° from rest on the turn it has without
 * pushing itself, before it is slow. By √radius because a ship built alike but bigger turns slower
 * as √size.
 */
const SWING_PER_ROOT_METRE = 10;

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
export function designWarnings(design: ShipDesign | null, envelope: Envelopes | null): string[] {
    return [...reachWarnings(design), ...handlingWarnings(design, envelope)];
}

/** Every warning the designs a fleet puts on the field earn, each once and named by its design. */
export function fleetLaunchWarnings(ships: readonly { readonly design: string }[], designs: readonly (ShipDesign | null)[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    ships.forEach((ship, i) => {
        const design = designs[i] ?? null;
        if (design === null || seen.has(ship.design)) return;
        seen.add(ship.design);
        for (const warning of designWarnings(design, envelopes(inReachDesign(design)))) out.push(`${ship.design}: ${warning}`);
    });
    return out;
}

/** What flies but does nothing: a module out of every core's reach, and a gun that can only point at its own ship. */
export function reachWarnings(design: ShipDesign | null): string[] {
    const out: string[] = [];
    design?.coveredBy?.forEach((cores, m) => {
        if (cores === null || cores.length > 0) return;
        const module = design.modules[m]!;
        out.push(`module ${module.index} (${module.spec.kind}) is out of every core's reach, so it will not work`);
    });
    for (const turret of design?.turrets ?? []) {
        const mount = turret.mount;
        if (!masksWholeArc(mount.mask ?? [], mount.leftArc ?? math.PI, mount.rightArc ?? math.PI)) continue;
        const module = design!.modules[turret.module]!;
        out.push(`module ${module.index} (${module.spec.kind}) can only point where its own ship is in the way, so it will never fire`);
    }
    return out;
}

/** What flies but flies badly: ways it cannot push without turning, turns it cannot make without pushing, and a costly balance. */
export function handlingWarnings(design: ShipDesign | null, envelope: Envelopes | null): string[] {
    if (design === null || envelope === null) return [];
    const reachable = inReachDesign(design);
    const s = designStats(reachable, envelope);
    const out: string[] = [];

    const blocked = new Set<number>();
    for (let i = 0; i < envelope.samples; i++) {
        if (envelope.holding[i]! > 0) continue;
        // Halfway between two ways is named as both, so a gap reads the same either side of the bow.
        const at = (i * WAYS.length) / envelope.samples;
        blocked.add(Math.floor(at + 0.5) % WAYS.length);
        if (at % 1 === 0.5) blocked.add(Math.floor(at) % WAYS.length);
    }
    if (blocked.size === WAYS.length) {
        out.push("it cannot push itself any way without turning, so it cannot move while it holds a heading");
    } else if (blocked.size > 0) {
        const ways = [...blocked].sort((a, b) => a - b).map((k) => WAYS[k]!);
        const listed = ways.length === 1 ? ways[0]! : `${ways.slice(0, -1).join(", ")} or ${ways[ways.length - 1]!}`;
        out.push(`it cannot push itself ${listed} without turning, so it cannot move that way while it holds a heading`);
    }

    const limit = SWING_PER_ROOT_METRE * Math.sqrt(reachable.radius);
    const left = swingTime(math.PI, s.holdingTurnLeft);
    const right = swingTime(math.PI, s.holdingTurnRight);
    const slow = (time: number): boolean => !(time <= limit);
    const turn = (side: string, time: number): string =>
        Number.isFinite(time)
            ? `it turns ${side} slowly without pushing itself: 180° from rest takes ${time.toFixed(0)} s`
            : `it cannot turn ${side} without pushing itself`;
    if (slow(left) && slow(right) && turn("", left) === turn("", right))
        out.push(turn(Number.isFinite(left) ? "either way" : "at all", left));
    else {
        if (slow(left)) out.push(turn("to port", left));
        if (slow(right)) out.push(turn("to starboard", right));
    }

    // Where it can push at all: a way it cannot is warned of above, not as everything given up.
    let cost = 0;
    for (let i = 0; i < envelope.samples; i++) {
        const free = envelope.free[i]!;
        if (envelope.holding[i]! > 0 && free > 0) cost = Math.max(cost, 1 - envelope.holding[i]! / free);
    }
    if (cost > HEADING_COST_WARNING) {
        out.push(
            `its thrust is off its centre of mass: pushing some ways it gives up to ${(cost * 100).toFixed(0)}% of its push to hold its heading`,
        );
    }
    return out;
}
