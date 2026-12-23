import {
    compileBlueprint,
    DEFAULT_DOCTRINE,
    expandWithOrigins,
    MODULE_KINDS,
    type Blueprint,
    type ModuleSpec,
    type Placement,
} from "../sim/index.js";
import { NO_TARGET, OrderCancelCondition } from "../sim/ships.js";
import type { Battle } from "./types.js";
import { CROSSING, SIDE_WELL, makeBattle } from "./battle.js";
import { CORVETTE, GUNSHIP } from "./blueprints.js";

/**
 * What listing a ship's modules in a different order costs, flown two ways.
 *
 * Module order reaches the simulation twice: engines are allocated in it and
 * guns fire in it. The three layouts here are the Gunship's modules in the
 * same places, differing only in the list — flat in expansion order (the
 * control, which should track the assembled ship exactly), flat listed kind by
 * kind (the variable), and built from assemblies.
 *
 * `soloOrdering` flies one layout in a battle of its own against a mark that
 * is given no order, and so neither manoeuvres nor shoots back. Three runs
 * give three ships the identical problem with nothing between them, and what
 * is compared is the figures that matter about a battle rather than a distance:
 * final position and velocity, shots fired, hits scored.
 *
 * **There was a stacked scene, and the damage model took it.** All three flew
 * from one spot so the drift could be read straight off the range between two
 * ships that had started on top of each other — which was only honest while a
 * hit did nothing, because they also ate each other's rounds. Now that a hit
 * damages what it lands on, three ships in a line are three different problems
 * and a mark under three ships' fire is not the mark one of them faces. The
 * comparison moved to where it always had to go, which is this one.
 */
export interface OrderingBattle extends Battle {
    /** The ships under test, with the ordering each one represents. */
    readonly contenders: readonly { readonly name: string; readonly ship: number }[];
    /** The mark they are shooting at. */
    readonly target: number;
}

const solidShot = (placements: readonly Placement[]): Placement[] =>
    placements.map((p) => ("fragments" in p && p.fragments !== undefined ? { ...p, fragments: 1 } : p));

/**
 * The Gunship with every gun on solid shot. A burst's fragments meet or miss an
 * edge on a micrometre and scatter on the battle's random draws, so they part
 * two runs by chance rather than by how the ship is flown.
 */
const SOLID_GUNSHIP: Blueprint = {
    ...GUNSHIP,
    modules: solidShot(GUNSHIP.modules),
    assemblies: Object.fromEntries(
        Object.entries(GUNSHIP.assemblies ?? {}).map(([name, a]) => [name, { ...a, modules: solidShot(a.modules) }]),
    ),
};

/** That Gunship with its assemblies expanded away, its modules listed in `order`. */
function flatGunship(order: (modules: ModuleSpec[]) => ModuleSpec[]): Blueprint {
    const flat: Blueprint = { name: SOLID_GUNSHIP.name, modules: order(expandWithOrigins(SOLID_GUNSHIP).modules) };
    if (SOLID_GUNSHIP.doctrine !== undefined) flat.doctrine = SOLID_GUNSHIP.doctrine;
    return flat;
}

/** Every module of one kind together, kinds in `MODULE_KINDS` order; stable within a kind. */
const byKind = (modules: ModuleSpec[]): ModuleSpec[] =>
    modules.sort((a, b) => (MODULE_KINDS as readonly string[]).indexOf(a.kind) - (MODULE_KINDS as readonly string[]).indexOf(b.kind));

/**
 * The layouts under test, in the order the contenders are reported: the
 * control, the variable, and the assembled ship the control is a copy of.
 */
/** The Corvette, holding no sideways speed and so not evading: a mark that weaved would turn the round-off this measures into chaos, as one that fought back would. */
const STILL_MARK: Blueprint = {
    ...CORVETTE,
    doctrine: {
        targeting: { ...DEFAULT_DOCTRINE.targeting, ...CORVETTE.doctrine?.targeting },
        approach: { ...DEFAULT_DOCTRINE.approach, ...CORVETTE.doctrine?.approach, tangentialMin: 0, tangentialMax: 0 },
    },
};

export const ORDERINGS = [
    { name: "flat, expansion order", blueprint: flatGunship((modules) => modules) },
    { name: "flat, kinds together", blueprint: flatGunship(byKind) },
    { name: "assemblies", blueprint: SOLID_GUNSHIP },
] as const;

/**
 * One layout in a battle of its own, so three runs can be compared without the
 * ships ever sharing a world.
 */
export function soloOrdering(which: number, seed = 20260905): OrderingBattle {
    const entry = ORDERINGS[which];
    if (entry === undefined) throw new Error(`no ordering ${which}`);
    return battle([which], seed);
}

function battle(which: readonly number[], seed: number): OrderingBattle {
    return makeBattle({ seed, wells: [SIDE_WELL] }, (ships, world) => {
        // Facing across the engagement with a crossing velocity, as the duel does.
        // A ship flying straight down a bearing barely uses its manoeuvring
        // engines, and engine allocation is half of what is being measured.
        // Half the crossing's usual separation, and that is the rig rather than a
        // detail: a mount ignores what lies beyond its reach, and from the full
        // 3.6 km these ships spend the whole run closing and never fire a shot.
        // What is being measured is what module order does to engine allocation
        // and gunnery, so both have to actually happen. A quarter of its crossing
        // speed for the same reason: at full speed they are soon past each other
        // and too far apart for solid shot to be worth firing.
        const contenders = which.map((i) => ({
            name: ORDERINGS[i]!.name,
            ship: ships.spawn(world, {
                design: compileBlueprint(ORDERINGS[i]!.blueprint),
                ...CROSSING.west,
                x: CROSSING.west.x / 2,
                vy: CROSSING.west.vy / 4,
                team: 0,
            }),
        }));

        // A corvette rather than another gunship, so a contender is never mistaken
        // for the mark on screen.
        const target = ships.spawn(world, {
            design: compileBlueprint(STILL_MARK),
            ...CROSSING.east,
            x: CROSSING.east.x / 2,
            vy: CROSSING.east.vy / 4,
            team: 1,
        });

        // The mark is under orders to do nothing, and that is deliberate rather
        // than incidental: it is the controlled variable of the whole rig, and a
        // mark that fought back would turn the round-off this measures into chaos.
        // An order with no target holds heading and holds fire, and being *under*
        // an order is what keeps its doctrine out of it.
        ships.pushOrder(target, NO_TARGET, 0, 0, 0, OrderCancelCondition.None);

        // Nor can it be hurt: how soon it died would decide how much there was to compare.
        ships.damage.protect(world.bodies.indexOf(ships.body(target)));

        for (const contender of contenders) ships.pushOrder(contender.ship, target, 300, 500, 120);

        return { contenders, target };
    });
}
