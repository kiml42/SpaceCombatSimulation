import {
    compileBlueprint,
    DAMAGE_ENERGY_PER_KG,
    math,
    NEUTRAL_TEAM,
    settleIds,
    topId,
    type Blueprint,
    type ModuleSpec,
} from "../sim/index.js";
import type { Battle } from "./types.js";
import { makeBattle } from "./battle.js";
import { LEECH } from "./salvage.js";

/**
 * The campaign's opening (campaign/campaign.allium): a lone core whose one
 * robot builds the rest of the ship out of what the core itself holds.
 */

/** A bare core with a robot bay of one berth beside it, and `modules` built on them. */
function lone(name: string, modules: readonly ModuleSpec[] = [], core: Partial<ModuleSpec> = CORE_STORES): Blueprint {
    const bare = settleIds({
        name,
        modules: [
            { kind: "core", x: 0, y: 0, length: 3, width: 3, ...core },
            { kind: "robotBay", x: 0, y: 2.5, length: 2, width: 2 },
        ],
    });
    const next = topId(bare) + 1;
    // Ids go by place in the list, so each design here keeps what the last one built.
    return { ...bare, modules: [...bare.modules, ...modules.map((m, k) => ({ ...m, id: next + k }))] };
}

/** Four times the share of its room a core gives metal by default: 18 t, for the whole opening and a mistake or two. */
export const CORE_STORES = { fuelShare: 0.6, holdShare: 0.2, generatorShare: 0.1, batteryShare: 0.1 } as const;

const engine = (x: number, y: number, angle: number): ModuleSpec => ({ kind: "engine", x, y, angle, length: 0.5, width: 0.5, nozzle: 0.5 });
const FIRST = engine(-1.75, -0.5, math.PI);
/** A pair astern and a pair ahead, so it can turn either way without gathering speed. */
const PAIRS = [engine(1.75, 1.25, 0), engine(1.75, -1.25, 0), engine(-1.75, 1.25, math.PI), engine(-1.75, -1.25, math.PI)];
const CLAW: ModuleSpec = { kind: "claw", x: 2, y: 0, angle: 0, length: 1, width: 1 };
const GUN: ModuleSpec = { kind: "hullGun", x: 0, y: -2, angle: 0, length: 2, width: 1 };

/** Each design the opening goes through, from the bare core, with the core's settings as given. */
export function openingDesigns(core?: Partial<ModuleSpec>): readonly Blueprint[] {
    return [
        lone("Bare Core", [], core),
        lone("First Engine", [FIRST], core),
        lone("Two Pairs", PAIRS, core),
        lone("Clawed", [...PAIRS, CLAW], core),
        lone("Armed", [...PAIRS, CLAW, GUN], core),
    ];
}

/** The builds a viewer can pick between, each the refit from one of `openingDesigns` to the next. */
export const OPENING_BUILDS = ["First engine", "Redesign", "Claw", "Hull gun"] as const;

/** The core setting about build `build` of `OPENING_BUILDS`, told to go to a derelict; the first time it flies, it can only spin. */
export function campaignOpening(seed = 20261223, build = 0, core?: Partial<ModuleSpec>): Battle {
    return makeBattle({ seed, projectiles: 16, beams: 16 }, (ships, world) => {
        const designs = openingDesigns(core);
        const a = ships.spawn(world, { design: compileBlueprint(designs[build]!), x: 0, y: 0, angle: 0, team: 0 });
        const wreck = compileBlueprint(LEECH);
        const derelict = ships.spawn(world, { design: wreck, x: 300, y: 80, angle: 2, team: NEUTRAL_TEAM });
        const body = world.bodies.indexOf(ships.body(derelict));
        for (let m = 0; m < wreck.modules.length; m++) {
            const module = wreck.modules[m]!;
            if (module.spec.kind === "core") ships.damage.absorb(body, m, module.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        }
        const problem = ships.refit(world, a, compileBlueprint(designs[build + 1]!));
        if (problem !== null) throw new Error(problem);
        ships.pushWaypoint(a, derelict);
    });
}
