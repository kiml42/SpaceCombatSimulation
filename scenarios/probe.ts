import { asteroidBlueprint, type Blueprint, compileBlueprint, DAMAGE_ENERGY_PER_KG, math, NEUTRAL_TEAM, Rng } from "../sim/index.js";
import type { Battle } from "./types.js";
import { makeBattle } from "./battle.js";
import { give } from "./commands.js";
import { LIGHTS } from "./lights.js";
import { A_WING, BARE_CORE, CATAMARAN, CORVETTE, DINKY, X_WING } from "./blueprints.js";

/** Where the probe stops, how much of space it takes and when, in seconds. */
export const PROBE_STOP = { x: 0, y: 0, vx: 4, vy: 0, radius: 120, comesIn: 10, stays: 18 } as const;

/** The ships, by index, in the order they are put there. */
export const enum ProbeCast {
    Doomed,
    Clipped,
    Traveller,
    Straddler,
}

/** How many loose rocks and dead fighters drift about it, and how far past the edge of its circle they reach, m. */
const ROCKS = 26;
const WRECKS = 9;
const LOOSE_BEYOND = 170;

/**
 * An FTL probe's stop. A Bare Core sits where it appears and the hulk
 * of a Catamaran across the edge of its circle; a Corvette waits outside for it to come, then
 * flies in to go with it. The circle drifts onto a second hulk, which is
 * across the edge as the probe leaves, and is cut in two. Loose rocks and dead
 * fighters lie all about, for its wave to throw. Nobody is fighting.
 * The battle stays where it is as the probe leaves or, `along`, goes with it and the Corvette.
 */
export function probe(seed = 20260905, along = false): Battle {
    const { x, y, vx, radius } = PROBE_STOP;
    const battle = makeBattle({ seed, ridesProbe: along }, (ships, world) => {
        // Where the edge is as the probe comes, for one that stands still.
        const comes = x + vx * PROBE_STOP.comesIn;
        const hulk = (x: number, y: number, blueprint: Blueprint = CATAMARAN, vx = 0, angle: number = math.HALF_PI): void => {
            const design = compileBlueprint(blueprint);
            const body = world.bodies.indexOf(ships.body(ships.spawn(world, { design, x, y, vx, angle, team: 0 })));
            for (const core of design.cores) ships.damage.absorb(body, core, design.modules[core]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        };
        ships.spawn(world, { design: compileBlueprint(BARE_CORE), x: comes, y: y + 40, team: 0 });
        // The wave pushes it out by about this much first.
        hulk(comes, y + radius - 20);
        ships.spawn(world, { design: compileBlueprint(CORVETTE), x: comes - radius - 120, y, vx, angle: -math.HALF_PI, team: 0 });
        hulk(comes + vx * PROBE_STOP.stays + radius, y);

        // Going along with the circle, so they are still about it as it leaves; clear of the ships and each other.
        const rng = new Rng(seed);
        const taken = Array.from(ships.alive, (_, i) => {
            const b = world.bodies.indexOf(ships.body(i));
            return { x: world.bodies.x[b]!, y: world.bodies.y[b]!, clear: world.bodies.radius[b]! + 5 };
        });
        const place = (clear: number): { x: number; y: number } => {
            for (;;) {
                const out = radius * 0.3 + rng.nextFloat() * (radius * 0.7 + LOOSE_BEYOND);
                const way = rng.nextFloat() * math.TAU;
                const at = { x: x + out * math.cos(way), y: y + out * math.sin(way), clear };
                // Out of the traveller's way in.
                if (at.x < x && math.abs(at.y - y) < 140) continue;
                if (taken.some((other) => math.length(at.x - other.x, at.y - other.y) < clear + other.clear)) continue;
                taken.push(at);
                return { x: at.x, y: at.y };
            }
        };
        for (let k = 0; k < ROCKS; k++) {
            const size = 3 + 7 * rng.nextFloat();
            const design = compileBlueprint(asteroidBlueprint("Rock", { radius: size, kernel: false, ore: 0.2, ice: 0.2 }, rng));
            const angularVel = 0.4 * (rng.nextFloat() - 0.5);
            ships.spawn(world, { design, ...place(size + 3), vx, angularVel, team: NEUTRAL_TEAM, name: "Rock" });
        }
        for (let k = 0; k < WRECKS; k++) {
            const at = place(14);
            hulk(at.x, at.y, [A_WING, X_WING, DINKY][k % 3]!, vx, rng.nextFloat() * math.TAU);
        }
    });
    battle.probe.expect(battle.world, PROBE_STOP);
    const advance = battle.step;
    return Object.assign(battle, {
        step(this: Battle): void {
            advance.call(this);
            // Somewhere else, round another sun.
            if (along && this.world.tick === this.probe.leavesAt) Object.assign(this, { light: LIGHTS.gold });
            if (this.world.tick !== this.probe.comesAt) return;
            const order = { kind: "waypoint", target: this.probe.ship } as const;
            give(this, { kind: "order", ships: [ProbeCast.Traveller], order, append: false });
        },
    });
}
