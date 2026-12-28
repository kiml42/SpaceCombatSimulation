import {
    asteroidBlueprint,
    type Blueprint,
    compileBlueprint,
    DAMAGE_ENERGY_PER_KG,
    math,
    NEUTRAL_TEAM,
    type Placement,
    Rng,
} from "../sim/index.js";
import { NO_TARGET } from "../sim/ships.js";
import type { Battle } from "./types.js";
import { makeBattle } from "./battle.js";
import { give } from "./commands.js";
import { LIGHTS } from "./lights.js";
import { A_WING, BARE_CORE, BEAM_GUNSHIP, CATAMARAN, CORVETTE, DINKY, GUNSHIP, X_WING } from "./blueprints.js";

/** Where the probe stops, how much of space it takes and when, in seconds. */
export const PROBE_STOP = { x: 0, y: 0, vx: 4, vy: 0, radius: 240, comesIn: 12, stays: 18 } as const;

/** The ships, by index, in the order they are put there. */
export const enum ProbeCast {
    Doomed,
    Clipped,
    Traveller,
    Straddler,
    Fleer,
}

/** How many loose rocks and dead fighters drift about it, and how far past the edge of its circle they reach, m. */
const ROCKS = 26;
const WRECKS = 9;
const LOOSE_BEYOND = 400;
/** How fast those well outside it fall towards it, m/s, so there are some about as it leaves. */
const FALLING = 6;
/** Where the Dinky starts, from the middle of the circle, as shares of its radius: the way out of it clear. */
const FLEER = { x: 0, y: -0.45 };
/** Where the second hulk starts and how fast it comes in: too fast for the hump at the edge to turn back, and across it as the probe goes. */
const STRADDLER = { out: 720, vx: -14 };

/**
 * An FTL probe's stop. A Bare Core sits where it appears and the hulk
 * of a Catamaran where its wave throws it across the edge of its circle; a Corvette waits outside for it to come, then
 * flies in to go with it. A Dinky starts inside and gets itself out in time. A second hulk drifts in, to be
 * across the edge as the probe leaves, and is cut in two. Loose rocks and dead
 * fighters lie all about, for its wave to throw. Nobody is fighting.
 * The battle stays where it is as the probe leaves or, `along`, goes with it and the Corvette.
 */
export function probe(seed = 20260905, along = false): Battle {
    const { x, y, vx, radius } = PROBE_STOP;
    const battle = makeBattle({ seed, ridesProbe: along }, (ships, world) => {
        // Where the edge is as the probe comes, for one that stands still.
        const comes = x + vx * PROBE_STOP.comesIn;
        const hulk = (x: number, y: number, blueprint: Blueprint = CATAMARAN, vx = 0, angle: number = math.HALF_PI, vy = 0): void => {
            const design = compileBlueprint(blueprint);
            const body = world.bodies.indexOf(ships.body(ships.spawn(world, { design, x, y, vx, vy, angle, team: 0 })));
            for (const core of design.cores) ships.damage.absorb(body, core, design.modules[core]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        };
        ships.spawn(world, { design: compileBlueprint(BARE_CORE), x: comes, y: y - 30, team: 0 });
        // From here the wave throws it as far as the edge.
        hulk(comes, y + 150);
        ships.spawn(world, { design: compileBlueprint(CORVETTE), x: comes - radius - 120, y, vx, angle: -math.HALF_PI, team: 0 });
        hulk(x + STRADDLER.out, y, CATAMARAN, STRADDLER.vx);
        // Well inside, to get itself out before the probe comes.
        ships.spawn(world, {
            design: compileBlueprint(DINKY),
            x: x + FLEER.x * radius,
            y: y + FLEER.y * radius,
            vx,
            angle: math.HALF_PI,
            team: 0,
        });

        // Going along with the circle, so they are still about it as it leaves; clear of the ships and each other.
        const rng = new Rng(seed);
        const taken = Array.from(ships.alive, (_, i) => {
            const b = world.bodies.indexOf(ships.body(i));
            return { x: world.bodies.x[b]!, y: world.bodies.y[b]!, clear: world.bodies.radius[b]! + 5 };
        });
        const place = (clear: number): { x: number; y: number; vx: number; vy: number } => {
            for (;;) {
                const out = radius * 0.3 + rng.nextFloat() * (radius * 0.7 + LOOSE_BEYOND);
                const way = rng.nextFloat() * math.TAU;
                const at = { x: x + out * math.cos(way), y: y + out * math.sin(way), clear };
                // Out of the traveller's way in, and off the second hulk.
                if (math.abs(at.y - y) < (at.x < x ? 140 : 60)) continue;
                if (taken.some((other) => math.length(at.x - other.x, at.y - other.y) < clear + other.clear)) continue;
                taken.push(at);
                const falls = out > 1.5 * radius ? FALLING : 0;
                return { x: at.x, y: at.y, vx: vx - falls * math.cos(way), vy: -falls * math.sin(way) };
            }
        };
        for (let k = 0; k < ROCKS; k++) {
            const size = 3 + 7 * rng.nextFloat();
            const design = compileBlueprint(asteroidBlueprint("Rock", { radius: size, kernel: false, ore: 0.2, ice: 0.2 }, rng));
            const angularVel = 0.4 * (rng.nextFloat() - 0.5);
            ships.spawn(world, { design, ...place(size + 3), angularVel, team: NEUTRAL_TEAM, name: "Rock" });
        }
        for (let k = 0; k < WRECKS; k++) {
            const at = place(14);
            hulk(at.x, at.y, [A_WING, X_WING, DINKY][k % 3]!, at.vx, rng.nextFloat() * math.TAU, at.vy);
        }
    });
    battle.probe.expect(battle.world, PROBE_STOP);
    const order = { kind: "approachProbe", target: NO_TARGET } as const;
    give(battle, { kind: "order", ships: [ProbeCast.Traveller], order, append: false });
    const advance = battle.step;
    return Object.assign(battle, {
        step(this: Battle): void {
            advance.call(this);
            // Somewhere else, round another sun.
            if (along && this.world.tick === this.probe.leavesAt) Object.assign(this, { light: LIGHTS.gold });
        },
    });
}

/** The stop of the probe two enemies go with: large enough to fight in. */
export const DUEL_STOP = { x: 0, y: 0, vx: 0, vy: 0, radius: 1000, comesIn: 12, stays: 30 } as const;
/** `blueprint` with solid shot in its turrets, which flies on until something stops it, where a shell bursts by what it was aimed at. */
function solidShot(blueprint: Blueprint): Blueprint {
    const solid = (entry: Placement): Placement => ("kind" in entry && entry.kind === "turret" ? { ...entry, fragments: 1 } : entry);
    return {
        ...blueprint,
        modules: blueprint.modules.map(solid),
        assemblies: Object.fromEntries(
            Object.entries(blueprint.assemblies ?? {}).map(([name, a]) => [name, { ...a, modules: a.modules.map(solid) }]),
        ),
    };
}

/** How far outside its circle they start, m. */
const DUEL_OUT = 200;

/**
 * A Beam Gunship and a Gunship, enemies, that wait on either side of where an
 * FTL probe is to come, fly in, and go with it. They hold their fire until it
 * has left, then fight in its bubble, where beams go straight out and the
 * Gunship's solid shot is turned back at the edge.
 */
export function probeDuel(seed = 20260905): Battle {
    const out = DUEL_STOP.radius + DUEL_OUT;
    const battle = makeBattle({ seed, ridesProbe: true }, (ships, world) => {
        ships.spawn(world, { design: compileBlueprint(BEAM_GUNSHIP), x: -out, y: 0, angle: 0, team: 0 });
        ships.spawn(world, { design: compileBlueprint(solidShot(GUNSHIP)), x: out, y: 0, angle: math.PI, team: 1 });
    });
    const both = [0, 1];
    battle.probe.expect(battle.world, DUEL_STOP);
    give(battle, { kind: "holdFire", ships: both, on: true });
    give(battle, { kind: "order", ships: both, order: { kind: "approachProbe", target: NO_TARGET }, append: false });
    const advance = battle.step;
    return Object.assign(battle, {
        step(this: Battle): void {
            advance.call(this);
            if (this.world.tick !== this.probe.leavesAt) return;
            Object.assign(this, { light: LIGHTS.gold });
            give(this, { kind: "holdFire", ships: both, on: false });
            // Nothing to stay by the probe for now, so each fights at the range it likes.
            give(this, { kind: "stop", ships: both });
        },
    });
}
