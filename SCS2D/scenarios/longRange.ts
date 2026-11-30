import { compileBlueprint, math, type Blueprint } from "../sim/index.js";
import type { Battle } from "./types.js";
import { makeBattle } from "./battle.js";
import { RAIL_CORVETTE } from "./blueprints.js";

/** Which sides evade, by the scene's variants: the first is the one worth watching. */
export const LONG_RANGE_VARIANTS = [
    ["Blue evading", true, false],
    ["Both evading", true, true],
    ["Neither evading", false, false],
] as const;

/** Six times the rail gun's reach at a Rail Corvette, about 13 km: shots of about nine seconds. */
const FIRE_RANGE = 6;
/** Apart at the start: outside where either will fire, inside where either will evade. */
const START = 13_500;

/**
 * Two Rail Corvettes that close to about ten kilometres and shoot from there.
 *
 * Inside a gun's reach a corvette cannot push itself sideways far enough
 * during a round's flight to matter, so the stock ones would show little.
 * These fire from far beyond it, where a round flies long enough for
 * evasion to carry its target clear: an evading ship is seldom hit, and one
 * holding still is hit by the first round that reaches it.
 */
export function longRange(seed = 20260905, variant = 0): Battle {
    const [, blue, red] = LONG_RANGE_VARIANTS[variant]!;
    return makeBattle({ seed }, (ships, world) => {
        ships.spawn(world, { design: compileBlueprint(holding(blue)), x: -START / 2, y: 0, angle: 0, vx: 0, vy: 0, team: 0 });
        ships.spawn(world, { design: compileBlueprint(holding(red)), x: START / 2, y: 0, angle: math.PI, vx: 0, vy: 0, team: 1 });
    });
}

/** The Rail Corvette firing from far out and holding just inside it, evading or not: either way free to drift sideways at up to 60 m/s. */
function holding(evading: boolean): Blueprint {
    const doctrine = RAIL_CORVETTE.doctrine!;
    return {
        ...RAIL_CORVETTE,
        modules: RAIL_CORVETTE.modules.map((module) =>
            "kind" in module && module.kind === "railGun"
                ? { ...module, targeting: { ...module.targeting, fireRange: FIRE_RANGE } }
                : module,
        ),
        doctrine: {
            ...doctrine,
            // Its reach judged against a ship its own size, so it holds where it can hit the other.
            targeting: { ...doctrine.targeting, preferredMass: 1 },
            approach: {
                ...doctrine.approach,
                standoffRadii: 1000,
                standoff: 0.8,
                tolerance: 0.1,
                tangentialMax: 60,
                evasionHold: evading ? 1 : 0,
            },
        },
    };
}
