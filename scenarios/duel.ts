import { compileBlueprint, DEFAULT_DOCTRINE, math, type Blueprint, type Placement } from "../sim/index.js";
import type { Battle } from "./types.js";
import { CROSSING, SIDE_WELL, makeBattle } from "./battle.js";
import {
    BEAM_CORVETTE,
    BEAM_GUNSHIP,
    CORVETTE,
    GUNSHIP,
    LANCE_CORVETTE,
    LANCE_GUNSHIP,
    RAIL_CORVETTE,
    RAIL_GUNSHIP,
} from "./blueprints.js";

/** One version of the duel: two of `corvette` against one `gunship`. */
export interface DuelVariant {
    readonly name: string;
    readonly corvette: Blueprint;
    readonly gunship: Blueprint;
    /**
     * Crossing at range (see `CROSSING`); or head on and at rest, 1.2 km
     * apart, or 4 km and in empty space.
     */
    readonly opening: "crossing" | "headOn" | "far";
}

export const GUN_DUEL: DuelVariant = { name: "Guns", corvette: CORVETTE, gunship: GUNSHIP, opening: "crossing" };

/**
 * Every weapon a beam, so a beam regression cannot hide behind gunnery that
 * still works.
 */
export const BEAM_DUEL: DuelVariant = { name: "Beams", corvette: BEAM_CORVETTE, gunship: BEAM_GUNSHIP, opening: "crossing" };

/** Each bow gun a rail gun. */
export const RAIL_DUEL: DuelVariant = { name: "Rail guns", corvette: RAIL_CORVETTE, gunship: RAIL_GUNSHIP, opening: "crossing" };

/**
 * The corvettes charge their lances only once on target, the gunship keeps its
 * charged. Head on, as a lance is aimed by its hull and fights only up close.
 */
export const LANCE_DUEL: DuelVariant = { name: "Lances", corvette: LANCE_CORVETTE, gunship: LANCE_GUNSHIP, opening: "headOn" };

/** How far every gun in the long range duel fires, in multiples of its reach. */
const FAR_FIRE = 3;

/** How fast, m/s, its ships slide sideways to dodge, where they do: the stock Corvette's. */
const FAR_DODGE = 60;

/**
 * The gun duel fought from 4 km, both sides holding there and firing far
 * beyond their usual reach, with nothing to bend a round. Nobody dodges, so
 * what misses is the gun's.
 */
export const FAR_DUEL: DuelVariant = {
    name: "Guns, long range",
    corvette: firingFar(CORVETTE, 0),
    gunship: firingFar(GUNSHIP, 0),
    opening: "far",
};

/** That duel with both sides dodging: how much a gun's scatter helps or hurts against a target that will not be where it is led. */
export const FAR_EVADING_DUEL: DuelVariant = {
    name: "Guns, long range, evading",
    corvette: firingFar(CORVETTE, FAR_DODGE),
    gunship: firingFar(GUNSHIP, FAR_DODGE),
    opening: "far",
};

/**
 * `blueprint` with every gun firing out to `FAR_FIRE`, and the ship holding its distance, sliding sideways at up to
 * `dodge` m/s. It escorts nobody: drawn together, the corvettes would keep clear of each other rather than dodge.
 */
function firingFar(blueprint: Blueprint, dodge: number): Blueprint {
    const far = (entry: Placement): Placement =>
        "kind" in entry && (entry.kind === "turret" || entry.kind === "hullGun")
            ? { ...entry, targeting: { ...entry.targeting, fireRange: FAR_FIRE } }
            : entry;
    const doctrine = blueprint.doctrine ?? DEFAULT_DOCTRINE;
    return {
        ...blueprint,
        modules: blueprint.modules.map(far),
        assemblies: Object.fromEntries(
            Object.entries(blueprint.assemblies ?? {}).map(([name, a]) => [name, { ...a, modules: a.modules.map(far) }]),
        ),
        doctrine: {
            targeting: { ...doctrine.targeting, escortWeight: 0 },
            approach: { ...doctrine.approach, standoffRadii: 1000, standoff: 0.8, tangentialMax: dodge },
        },
    };
}

/** The duel's variants, in the order a viewer lists them. */
export const DUEL_VARIANTS: readonly DuelVariant[] = [GUN_DUEL, BEAM_DUEL, RAIL_DUEL, LANCE_DUEL, FAR_DUEL, FAR_EVADING_DUEL];

/**
 * Two corvettes and a gunship closing on each other and opening fire, armed
 * as `variant` says.
 *
 * **One definition, used by both the golden test and the viewer**, which is
 * the point of it being here rather than in either.
 *
 * Two different designs on purpose. A duel between identical ships is
 * symmetric, and a symmetric scenario hides any error that is also symmetric.
 *
 * The opening conditions are chosen to *exercise* things rather than to be
 * tidy: a crossing start (see `CROSSING`) and a gravity well off to one side,
 * bending both the ships and their rounds. A head-on duel between two ships at
 * rest in empty space exercises almost none of that, and flatters the gunnery
 * besides — every shot hits when nothing is crossing.
 *
 * Plain TypeScript, no DOM and no Node: it has to run in a browser, in a test
 * and in a worker alike.
 */
export function duel(seed = 20260905, variant: DuelVariant = GUN_DUEL): Battle {
    return makeBattle({ seed, wells: variant.opening === "far" ? [] : [SIDE_WELL] }, (ships, world) => {
        const corvette = compileBlueprint(variant.corvette);
        const gunship = compileBlueprint(variant.gunship);

        if (variant.opening !== "crossing") {
            const x = variant.opening === "far" ? 2000 : 600;
            const y = variant.opening === "far" ? 250 : 80;
            ships.spawn(world, { design: corvette, x: -x, y: -y, angle: 0, team: 0 });
            ships.spawn(world, { design: corvette, x: -x, y, angle: 0, team: 0 });
            ships.spawn(world, { design: gunship, x, y: 0, angle: math.PI, team: 1 });
            return;
        }

        ships.spawn(world, { design: corvette, ...CROSSING.west, team: 0 });
        ships.spawn(world, {
            design: corvette,
            x: 2000,
            y: -740,
            angle: math.HALF_PI / 2,
            vx: 0,
            vy: 90,
            team: 0,
        });
        ships.spawn(world, { design: gunship, ...CROSSING.east, team: 1 });

        // no orders given, rely on the doctrine.
    });
}
