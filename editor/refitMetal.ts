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
import type { ShipMetal } from "./battleShip.js";

/** Fewer shells than this for its biggest gun are few. */
const FEW_SHELLS = 10;
/** So is less than this of all its guns firing as fast as they can, s: a quick little gun gets through ten in no time. */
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
    /** How many shells that makes for its biggest gun, and whether that is few; null without a gun that fires any. */
    readonly shells: { readonly count: number; readonly few: boolean } | null;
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
    return { aboard: metal.aboard, needed, salvaged, short, left, shells: shellsFrom(design, left) };
}

function shellsFrom(design: ShipDesign, metal: number): RefitMetal["shells"] {
    const guns = design.turrets.map(({ gun }) => gun).filter(({ casing }) => casing > 0);
    if (guns.length === 0) return null;
    const count = Math.floor(metal / Math.max(...guns.map(({ casing }) => casing)) + 1e-9);
    const perSecond = guns.reduce((sum, gun) => sum + gun.casing / firingPeriod(gun), 0);
    return { count, few: count < FEW_SHELLS || metal < perSecond * BRIEF_FIRE };
}
