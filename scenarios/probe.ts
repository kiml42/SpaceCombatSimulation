import { compileBlueprint, DAMAGE_ENERGY_PER_KG, math } from "../sim/index.js";
import type { Battle } from "./types.js";
import { makeBattle } from "./battle.js";
import { give } from "./commands.js";
import { BARE_CORE, CATAMARAN, CORVETTE } from "./blueprints.js";

/** Where the probe stops, how much of space it takes and when, in seconds. */
export const PROBE_STOP = { x: 0, y: 0, vx: 4, vy: 0, radius: 120, comesIn: 10, stays: 50 } as const;

/** The ships, by index, in the order they are put there. */
export const enum ProbeCast {
    Doomed,
    Clipped,
    Traveller,
    Straddler,
}

/**
 * An FTL probe's stop. A Bare Core sits where it appears and the hulk
 * of a Catamaran across the edge of its circle; a Corvette waits outside for it to come, then
 * flies in to go with it. The circle drifts onto a second hulk, which is
 * across the edge as the probe leaves, and is cut in two. Nobody is fighting.
 */
export function probe(seed = 20261226): Battle {
    const { x, y, vx, radius } = PROBE_STOP;
    const battle = makeBattle({ seed }, (ships, world) => {
        // Where the edge is as the probe comes, for one that stands still.
        const comes = x + vx * PROBE_STOP.comesIn;
        const hulk = (x: number, y: number): void => {
            const design = compileBlueprint(CATAMARAN);
            const body = world.bodies.indexOf(ships.body(ships.spawn(world, { design, x, y, angle: math.HALF_PI, team: 0 })));
            for (const core of design.cores) ships.damage.absorb(body, core, design.modules[core]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        };
        ships.spawn(world, { design: compileBlueprint(BARE_CORE), x: comes, y: y + 40, team: 0 });
        hulk(comes, y + radius);
        ships.spawn(world, { design: compileBlueprint(CORVETTE), x: comes - radius - 120, y, vx, angle: -math.HALF_PI, team: 0 });
        hulk(comes + vx * PROBE_STOP.stays + radius, y);
    });
    battle.probe.expect(battle.world, PROBE_STOP);
    const advance = battle.step;
    return Object.assign(battle, {
        step(this: Battle): void {
            advance.call(this);
            if (this.world.tick !== this.probe.comesAt) return;
            const order = { kind: "waypoint", target: this.probe.ship } as const;
            give(this, { kind: "order", ships: [ProbeCast.Traveller], order, append: false });
        },
    });
}
