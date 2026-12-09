import { compileBlueprint, math, type Blueprint, type Ships, type World } from "../sim/index.js";
import { type Battle } from "./types.js";
import { CROSSING, makeBattle } from "./battle.js";
import { BEAM_GUNSHIP, DINKY, KKV } from "./blueprints.js";
import { Rng } from "../sim/rng.js";

/**
 * A salvo of torpedoes against a gunship, or against a swarm of fighters.
 *
 * A torpedo is a fighter with no weapons and a doctrine that rams from any
 * range, so nothing here is ordered: each picks a target and commits to
 * hitting it. The beam gunship's turrets reach the weapons layer the torpedoes
 * fly in, and across seeds shoot down about half the salvo before it arrives.
 */
/** How far off the target the salvo is launched, metres. */
const LAUNCH_RANGE = 1500;
/** How far from its centre the salvo is scattered, metres. */
const LAUNCH_SCATTER = 400;
/** How far from its centre the swarm is spread, metres. */
const SWARM_RADIUS = 400;

export function torpedoes(seed = 20260905, count = 12, target: Blueprint = BEAM_GUNSHIP, launched: Blueprint = KKV): Battle {
    return makeBattle({ seed }, (ships, world) => {
        ships.spawn(world, { design: compileBlueprint(target), ...CROSSING.east, team: 1 });
        launch(ships, world, new Rng(seed), launched, count);
    });
}

/** The salvo against Dinkies within `SWARM_RADIUS` of a point, where `torpedoes` puts its gunship. */
export function torpedoesAtSwarm(seed = 20260905, count = 12, launched: Blueprint = KKV, fighters = 20): Battle {
    return makeBattle({ seed }, (ships, world) => {
        const rng = new Rng(seed);
        launch(ships, world, rng, launched, count);
        const dinky = compileBlueprint(DINKY);
        for (let i = 0; i < fighters; i++) {
            const angle = rng.nextRange(0, 2 * math.PI);
            const radius = math.sqrt(rng.nextRange(0, 1)) * SWARM_RADIUS;
            ships.spawn(world, {
                design: dinky,
                x: CROSSING.east.x + radius * math.cos(angle),
                y: CROSSING.east.y + radius * math.sin(angle),
                angle: rng.nextRange(0, 2 * math.PI),
                vx: CROSSING.east.vx + rng.nextRange(-20, 20),
                vy: CROSSING.east.vy + rng.nextRange(-20, 20),
                team: 1,
            });
        }
    });
}

/** Launches the salvo together from a point `LAUNCH_RANGE` off the target's beam, moving with it. */
function launch(ships: Ships, world: World, rng: Rng, launched: Blueprint, count: number): void {
    const torpedo = compileBlueprint(launched);
    const launchX = CROSSING.east.x - LAUNCH_RANGE;
    for (let i = 0; i < count; i++) {
        const angle = rng.nextRange(0, 2 * math.PI);
        const radius = math.sqrt(rng.nextRange(0, 1)) * LAUNCH_SCATTER;
        ships.spawn(world, {
            design: torpedo,
            x: launchX + radius * math.cos(angle),
            y: CROSSING.east.y + radius * math.sin(angle),
            angle: 0,
            vx: CROSSING.east.vx + rng.nextRange(-10, 10),
            vy: CROSSING.east.vy + rng.nextRange(-10, 10),
            team: 0,
        });
    }
}
