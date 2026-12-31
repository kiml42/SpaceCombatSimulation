import { compileBlueprint, DAMAGE_ENERGY_PER_KG, math, type Blueprint } from "../sim/index.js";
import { type Battle } from "./types.js";
import { makeBattle } from "./battle.js";
import { CORVETTE, SALVAGER, SCAVENGER } from "./blueprints.js";
import { give } from "./commands.js";
import { CLAWED, GUN_WRECK, RAIDER_SHIP } from "./prologue.js";

/**
 * Ships with claws, each sent to take hold of a dead ship that is spinning.
 * Eight at once, one to a wreck, each coming in from a different side and the
 * wrecks turning alternate ways, so a way of coming in that only fails from
 * some sides shows up in one battle.
 */

/** What is sent for what, and how fast that spins, rad/s. */
export interface SpinningWreck {
    readonly name: string;
    readonly catcher: Blueprint;
    readonly wreck: Blueprint;
    readonly spin: number;
}

/** How full the prologue's ship sets out: room to drink for long enough that it can be seen to have hold of a wreck, as it lets go once full. */
const SETS_OUT = 0.25;

/** The gun wreck with its core as full as its tank, for the same reason. */
const FULL_GUN_WRECK: Blueprint = {
    ...GUN_WRECK,
    modules: GUN_WRECK.modules.map((m) => ("kind" in m && m.kind === "core" ? { ...m, fill: 1 } : m)),
};

/** The prologue's ship with an ordinary core: its companion is far more to draw than any robot, and there are eight ships. */
const PLAYER_SHIP: Blueprint = {
    ...CLAWED,
    modules: CLAWED.modules.map((m) => {
        if (!("kind" in m) || m.kind !== "core") return m;
        const { companion: _, ...core } = m;
        return { ...core, fill: SETS_OUT };
    }),
};

/** The prologue's ship without the engines whose angle on the hull `lost` picks. */
function without(name: string, lost: (angle: number) => boolean): Blueprint {
    return {
        ...PLAYER_SHIP,
        name,
        modules: PLAYER_SHIP.modules.filter((m) => !("kind" in m && m.kind === "engine" && lost(m.angle ?? 0))),
    };
}

/** The prologue's ship with its claw at a corner of its bow, and the bow engine that was there moved in beside it. */
const OFF_CENTRE: Blueprint = {
    ...PLAYER_SHIP,
    name: "Off-Centre Claw",
    modules: PLAYER_SHIP.modules.map((m) => {
        if (!("kind" in m) || m.x < 2) return m;
        if (m.kind === "claw") return { ...m, y: 1.5 };
        return m.kind === "engine" && m.y > 0 ? { ...m, y: 0.5 } : m;
    }),
};

/** All that is left of a raider once its other parts are shot off: too small to reach across a ship's bow. */
const BARE_CORE_WRECK: Blueprint = {
    ...RAIDER_SHIP,
    name: "Raider's Core",
    modules: RAIDER_SHIP.modules.filter((m) => "kind" in m && m.kind === "core"),
};

const PLAYER = "Prologue ship";
const CATCHERS: Record<string, Blueprint> = {
    [PLAYER]: PLAYER_SHIP,
    "No sideways engines": without("No Sideways Engines", (angle) => math.abs(math.sin(angle)) > 0.5),
    // Its bow pair fires ahead of it, which is what slows it.
    "No reverse engines": without("No Reverse Engines", (angle) => math.cos(angle) > 0.5),
    // Nothing pushes it the way its claw points.
    "No forward engines": without("No Forward Engines", (angle) => math.cos(angle) < -0.5),
    "Off-centre claw": OFF_CENTRE,
    Scavenger: SCAVENGER,
    Salvager: SALVAGER,
};
const WRECKS: Record<string, Blueprint> = {
    raider: RAIDER_SHIP,
    "raider's core": BARE_CORE_WRECK,
    "gun wreck": FULL_GUN_WRECK,
    Corvette: CORVETTE,
};

/** Each ship, what it goes for, and the spins it is tried at. */
const TRIALS: readonly (readonly [catcher: string, wreck: string, spins: readonly number[]])[] = [
    [PLAYER, "raider", [0, 0.3, 0.5, 1, 2.5, 5]],
    [PLAYER, "gun wreck", [0, 0.2, 0.3, 0.5, 1, 2.5]],
    [PLAYER, "Corvette", [0, 0.1, 0.25, 0.5, 2.5]],
    ["No sideways engines", "gun wreck", [0, 0.5]],
    ["No reverse engines", "gun wreck", [0, 0.5]],
    ["No forward engines", "gun wreck", [0, 0.5]],
    [PLAYER, "raider's core", [0, 2.5]],
    ["Off-centre claw", "raider's core", [0, 2.5]],
    ["Off-centre claw", "raider", [0, 2.5]],
    ["Off-centre claw", "gun wreck", [0, 0.5]],
    ["Scavenger", "raider", [2.5]],
    ["Scavenger", "Corvette", [0, 0.3, 0.5, 2.5]],
    ["Salvager", "raider", [2.5]],
    ["Salvager", "Corvette", [0, 0.2, 0.5, 2.5]],
];

export const SPINNING_WRECKS: readonly SpinningWreck[] = TRIALS.flatMap(([catcher, wreck, spins]) =>
    spins.map((spin) => ({
        name: `${catcher}, ${wreck} ${spin === 0 ? "still" : `at ${spin} rad/s`}`,
        catcher: CATCHERS[catcher]!,
        wreck: WRECKS[wreck]!,
        spin,
    })),
);

/** How many ships come in at once, one from each eighth of the way round. */
export const APPROACHES = 8;
/** How far off its wreck each ship starts, metres. */
const START = 250;
/** How far apart the wrecks are, metres: far enough that none gets in another's way. */
const SPACING = 2500;

export type SpinningWrecks = Battle & { readonly catchers: readonly number[]; readonly wrecks: readonly number[] };

/** `APPROACHES` of `trial`'s wreck in two rows, each with its ship sent to scavenge it from its own side. */
export function spinningWreck(seed = 20260905, trial: SpinningWreck = SPINNING_WRECKS[0]!): SpinningWrecks {
    const catcher = compileBlueprint(trial.catcher);
    const wreck = compileBlueprint(trial.wreck);
    const battle = makeBattle({ seed }, (ships, world) => {
        const catchers: number[] = [];
        const wrecks: number[] = [];
        for (let k = 0; k < APPROACHES; k++) {
            const x = (k % (APPROACHES / 2)) * SPACING;
            const y = k < APPROACHES / 2 ? 0 : SPACING;
            const w = ships.spawn(world, { design: wreck, x, y, angle: 0.3, team: 1 });
            const body = world.bodies.indexOf(ships.body(w));
            for (const core of wreck.cores) {
                ships.damage.absorb(body, core, wreck.modules[core]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
            }
            world.bodies.angularVel[body] = k % 2 === 0 ? trial.spin : -trial.spin;
            wrecks.push(w);
            const from = (k * 2 * math.PI) / APPROACHES;
            catchers.push(
                ships.spawn(world, {
                    design: catcher,
                    x: x + math.cos(from) * START,
                    y: y + math.sin(from) * START,
                    angle: from + 1,
                    team: 0,
                }),
            );
        }
        return { catchers, wrecks };
    });
    battle.catchers.forEach((ship, k) =>
        give(battle, { kind: "order", ships: [ship], order: { kind: "scavenge", target: battle.wrecks[k]! }, append: false }),
    );
    return battle;
}
