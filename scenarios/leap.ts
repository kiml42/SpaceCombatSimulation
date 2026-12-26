import { compileBlueprint, DAMAGE_ENERGY_PER_KG } from "../sim/index.js";
import { give } from "./commands.js";
import { CLAW_WRECK, REDESIGN } from "./prologue.js";
import type { Battle } from "./types.js";
import { makeBattle } from "./battle.js";

/** The leaping ship, and the wreck its companion leaps to. */
export const LEAPING = 0;
export const LEAPT_TO = 1;

/**
 * The campaign's companion leaping across to a wreck for its claw and back
 * (`sim/shipLeap.ts`), its ship told to hold close by, `off` metres away to begin with.
 */
export function leap(seed = 20261225, off = 60): Battle {
    const battle = makeBattle({ seed, projectiles: 16, beams: 4 }, (ships, world) => {
        ships.spawn(world, { design: compileBlueprint(REDESIGN), x: 0, y: 0, angle: 0, team: 0 });
        const wreck = compileBlueprint(CLAW_WRECK);
        const b = world.bodies.indexOf(ships.body(ships.spawn(world, { design: wreck, x: off, y: 0, angle: 2, team: 1 })));
        ships.damage.absorb(b, 0, wreck.modules[0]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
    });
    give(battle, { kind: "job", ships: [LEAPING], on: true, fetch: { from: LEAPT_TO, kind: "claw" } });
    give(battle, { kind: "order", ships: [LEAPING], order: { kind: "waypoint", target: LEAPT_TO }, append: false });
    return battle;
}
