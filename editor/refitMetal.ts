import {
    DISASSEMBLY_WASTE,
    firingPeriod,
    fittingOf,
    isCompanionCore,
    REPAIR_WASTE,
    ROBOT_MASS,
    sameWalls,
    workforce,
    type RefitPlan,
    type ShipDesign,
} from "../sim/index.js";
import { kg as weight } from "./budget.js";
import type { ShipMetal } from "./battleShip.js";
import type { DesignWarning } from "./warnings.js";

/** Less than this of its main guns firing as fast as they can is worth warning of, s: so fewer shots of a bigger, slower gun. */
const BRIEF_FIRE = 30;

/** What a refit does to the metal a ship in a battle has (`refitMetal`), kg. */
export interface RefitMetal {
    readonly aboard: number;
    /** What building it takes, waste and all, and mending what is kept. */
    readonly needed: number;
    /** What taking down the parts it leaves out gives back. */
    readonly salvaged: number;
    /** How much more it takes than there will be; 0 where there is enough. */
    readonly short: number;
    /** What is left in the holds once it is done. */
    readonly left: number;
    /** How many shots its main guns make of that between them, and how long that keeps them firing, s; null without one that fires rounds. */
    readonly fire: { readonly guns: number; readonly shots: number; readonly seconds: number } | null;
}

/** What it takes, and leaves, to refit a ship with `metal` to `design` as `plan` has it. */
export function refitMetal(plan: RefitPlan, design: ShipDesign, metal: ShipMetal): RefitMetal {
    const whole = (m: number): number => design.modules[m]!.stats.structureMass + fittingOf(design.modules[m]!.stats);
    const down = plan.takenDownKeys.map((key) => metal.standing.get(key) ?? 0);
    let kept = [...metal.standing.values()].reduce((sum, kg) => sum + kg, 0) - down.reduce((sum, kg) => sum + kg, 0);
    // A part with the walls of one it leaves out is fitted out in those (`swapFor`).
    const built = new Set(plan.built);
    plan.takenDown.forEach((spec, d) => {
        const m = design.modules.findIndex(({ spec: to, index }) => built.has(index) && sameWalls(spec, to));
        if (m < 0) return;
        built.delete(design.modules[m]!.index);
        const walls = Math.min(down[d]!, design.modules[m]!.stats.structureMass);
        down[d]! -= walls;
        kept += walls;
    });

    let hull = 0;
    let berths = 0;
    let holds = 0;
    design.modules.forEach(({ spec, stats }, m) => {
        hull += whole(m);
        holds += stats.metal;
        if (!isCompanionCore(spec)) berths += stats.robots;
    });
    const needed = (Math.max(0, hull - kept) + Math.max(0, berths - metal.robots) * ROBOT_MASS) * (1 + REPAIR_WASTE);
    let salvaged = 0;
    /** What only comes down once all is built, too late to build it from. */
    let late = 0;
    plan.takenDown.forEach(({ kind }, d) => {
        const kg = down[d]! * (1 - DISASSEMBLY_WASTE);
        salvaged += kg;
        if (workforce(kind)) late += kg;
    });
    const over = metal.aboard + salvaged - needed;
    const short = Math.max(0, late - over);
    const left = Math.max(0, Math.min(holds, over));
    return { aboard: metal.aboard, needed, salvaged, short, left, fire: fireFrom(design, left) };
}

function fireFrom(design: ShipDesign, metal: number): RefitMetal["fire"] {
    const guns = design.turrets.filter(({ main, gun }) => main && gun.casing > 0).map(({ gun }) => gun);
    if (guns.length === 0) return null;
    const seconds = metal / guns.reduce((sum, gun) => sum + gun.casing / firingPeriod(gun), 0);
    const shots = Math.floor(guns.reduce((sum, gun) => sum + seconds / firingPeriod(gun), 0) + 1e-9);
    return { guns: guns.length, shots, seconds };
}

/** What a refit that does this to a ship's metal is worth warning of. */
export function metalWarnings({ short, fire }: RefitMetal): DesignWarning[] {
    if (short > 0)
        return [
            {
                text: `Not enough metal to finish this: ${weight(Math.max(1, short))} short. It would stop part built until you salvage more.`,
                measures: { metalShort: short },
            },
        ];
    if (fire === null || fire.seconds >= BRIEF_FIRE) return [];
    const { guns, shots, seconds } = fire;
    const main = guns === 1 ? "its main gun" : "its main guns";
    const times = shots === 1 ? "once" : `${shots} times`;
    const lasting = seconds < 10 ? seconds.toFixed(1) : seconds.toFixed(0);
    return [
        {
            text: shots === 0 ? `No metal left to fire ${main}` : `Only enough metal to fire ${main} ${times} (${lasting} seconds)`,
            measures: { briefFire: BRIEF_FIRE - seconds },
        },
    ];
}
