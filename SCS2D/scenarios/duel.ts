import { compileBlueprint, math, type Blueprint } from "../sim/index.js";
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

/** One weapon's version of the duel: two of `corvette` against one `gunship`. */
export interface DuelVariant {
    readonly name: string;
    readonly corvette: Blueprint;
    readonly gunship: Blueprint;
    /** Crossing at range (see `CROSSING`), or head on and at rest 1.2 km apart. */
    readonly opening: "crossing" | "headOn";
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

/** The duel's variants, in the order a viewer lists them. */
export const DUEL_VARIANTS: readonly DuelVariant[] = [GUN_DUEL, BEAM_DUEL, RAIL_DUEL, LANCE_DUEL];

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
    return makeBattle({ seed, wells: [SIDE_WELL] }, (ships, world) => {
        const corvette = compileBlueprint(variant.corvette);
        const gunship = compileBlueprint(variant.gunship);

        if (variant.opening === "headOn") {
            ships.spawn(world, { design: corvette, x: -600, y: -80, angle: 0, team: 0 });
            ships.spawn(world, { design: corvette, x: -600, y: 80, angle: 0, team: 0 });
            ships.spawn(world, { design: gunship, x: 600, y: 0, angle: math.PI, team: 1 });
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
