import type { Blueprint } from "../sim/index.js";
import { CORVETTE, DINKY, GUNSHIP } from "../scenarios/blueprints.js";

/**
 * A stock ship with its bow hull gun opened out to the widest arc a hull gun
 * takes, 180° either way, so it can bear on a target wherever it is: for tests
 * of how a weapon picks and leads a target rather than of the ship's layout.
 */
function withWideBow(ship: Blueprint): Blueprint {
    return {
        ...ship,
        modules: ship.modules.map((p) => ("kind" in p && p.kind === "hullGun" ? { ...p, traverse: Math.PI } : p)),
    };
}

export const WIDE_CORVETTE: Blueprint = withWideBow(CORVETTE);
export const WIDE_GUNSHIP: Blueprint = withWideBow(GUNSHIP);
/**
 * The same ship with every weapon in the main battery, so all of them take an
 * order: for tests that want a whole salvo on one target.
 */
export function allMain(ship: Blueprint): Blueprint {
    const strip = (v: unknown): unknown => {
        if (Array.isArray(v)) return v.map(strip);
        if (v === null || typeof v !== "object") return v;
        const out: Record<string, unknown> = {};
        for (const [k, x] of Object.entries(v)) if (k !== "main") out[k] = strip(x);
        return out;
    };
    return strip(ship) as Blueprint;
}
export const WIDE_DINKY: Blueprint = withWideBow(DINKY);
