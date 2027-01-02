import {
    ammoKept,
    contactWidth,
    DISASSEMBLY_WASTE,
    firingPeriod,
    fittingOf,
    isCompanionCore,
    joints,
    modulesOverlap,
    REPAIR_WASTE,
    ROBOT_MASS,
    sameWalls,
    workforce,
    type ModuleSpec,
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
    /** What it uses of that, all told: less than 0 where it gives back more than it takes. */
    readonly used: number;
    /** How much more it takes than there will be; 0 where there is enough. */
    readonly short: number;
    /** What is lost with holds that come down, with nowhere else to put it. */
    readonly lost: number;
    /** What is left in the holds once it is done. */
    readonly left: number;
    /** How many shots its main guns make of that between them, and how long that keeps them firing, s; null without one that fires rounds. */
    readonly fire: { readonly guns: number; readonly shots: number; readonly seconds: number } | null;
}

/**
 * What it takes, and leaves, to refit a ship with `metal` to `design` as `plan` has it, in the order its robots do it:
 * what there is room for is built first, the rest once what stands in its place is down, and metal is only
 * kept while there is a hold to keep it in, or a use for it at once. The outermost parts come down first, and cores, bays and generators last.
 */
export function refitMetal(plan: RefitPlan, design: ShipDesign, metal: ShipMetal): RefitMetal {
    const { modules } = design;
    const total = (kgs: Iterable<number>): number => [...kgs].reduce((sum, kg) => sum + kg, 0);
    const whole = (m: number): number => modules[m]!.stats.structureMass + fittingOf(modules[m]!.stats);
    const built = new Set(plan.built);
    const down = plan.takenDown.map((spec, d) => {
        const key = plan.takenDownKeys[d]!;
        return { spec, kg: metal.standing.get(key) ?? 0, holds: metal.holds.get(key) ?? 0, last: workforce(spec.kind) };
    });

    // By how many joints out it is from what is kept: the furthest comes down first, as nothing hangs off it.
    const out = new Map<(typeof down)[number], number>();
    let edge: readonly ModuleSpec[] = modules.filter(({ index }) => !built.has(index)).map(({ spec }) => spec);
    for (let far = 1; edge.length > 0; far++) {
        const next = down.filter((part) => !out.has(part) && edge.some((spec) => contactWidth(part.spec, spec) > 0));
        for (const part of next) out.set(part, far);
        edge = next.map(({ spec }) => spec);
    }
    down.sort((a, b) => (out.get(b) ?? Infinity) - (out.get(a) ?? Infinity) || 0);

    // What is kept is mended, and what of it is part built gone on with.
    let berths = 0;
    let owed = total(down.map(({ kg }) => kg)) - total(metal.standing.values());
    modules.forEach(({ spec, stats, index }, m) => {
        if (!built.has(index)) owed += whole(m);
        if (!isCompanionCore(spec)) berths += stats.robots;
    });
    const todo = new Map<number, number>();
    modules.forEach(({ index }, m) => {
        if (built.has(index)) todo.set(m, whole(m));
    });
    for (const [m, kg] of todo) {
        // More standing than what is kept comes to: it is of the parts being built.
        const has = Math.min(kg, Math.max(0, -owed));
        owed += has;
        todo.set(m, kg - has);
    }
    // A part with the walls of one it leaves out is fitted out in those (`swapFor`).
    const swapped = new Set<number>();
    for (const part of down) {
        const m = [...todo.keys()].find((each) => !swapped.has(each) && sameWalls(part.spec, modules[each]!.spec));
        if (m === undefined) continue;
        swapped.add(m);
        const walls = Math.min(part.kg, modules[m]!.stats.structureMass);
        part.kg -= walls;
        todo.set(m, Math.max(0, todo.get(m)! - walls));
    }

    let held = metal.aboard;
    let room = total(metal.holds.values()) + metal.carried;
    let short = 0;
    let lost = 0;
    const takeDown = (part: (typeof down)[number]): void => {
        down.splice(down.indexOf(part), 1);
        room -= part.holds;
        lost += Math.max(0, held - room);
        held = Math.min(room, held + part.kg * (1 - DISASSEMBLY_WASTE));
    };
    // Its robots leave the guns that are up something to fire: `ammoKept`.
    const ammoFor = (up: (m: number) => boolean): number =>
        total(design.turrets.filter(({ module }) => up(module)).map(({ gun, module }) => ammoKept(gun, design.modules[module]!.spec)));
    const spend = (kg: number, kept: number): void => {
        held -= kg * (1 + REPAIR_WASTE);
        // What comes down is used as it comes off, wanting no room.
        for (let part; held < kept && (part = down.find(({ last }) => !last)) !== undefined;) takeDown(part);
        if (held < kept) short += kept - held;
        held = Math.max(kept, held);
    };

    spend(Math.max(0, owed) + Math.max(0, berths - metal.robots) * ROBOT_MASS, 0);
    const near = modules.map((): number[] => []);
    for (const { a, b } of joints(design)) {
        near[a]!.push(b);
        near[b]!.push(a);
    }
    while (todo.size > 0 || down.length > 0) {
        const clear = (m: number): boolean => !down.some(({ spec }) => modulesOverlap(spec, modules[m]!.spec));
        // Built out from what is up already.
        const next = [...todo.keys()].find((m) => clear(m) && near[m]!.some((other) => !todo.has(other)));
        if (next !== undefined) {
            spend(
                todo.get(next)!,
                ammoFor((m) => !todo.has(m)),
            );
            todo.delete(next);
            room += modules[next]!.stats.metal;
        } else if (down.length > 0) {
            takeDown(down.find(({ last }) => !last) ?? down[0]!);
        } else {
            // Joined to nothing that is up: its layout is at fault, and that is said elsewhere.
            spend(total(todo.values()), 0);
            todo.clear();
        }
    }
    const left = short > 0 ? 0 : Math.min(held, room);
    return { aboard: metal.aboard, used: metal.aboard + short - left, short, lost, left, fire: fireFrom(design, left) };
}

function fireFrom(design: ShipDesign, metal: number): RefitMetal["fire"] {
    const guns = design.turrets.filter(({ main, gun }) => main && gun.casing > 0).map(({ gun }) => gun);
    if (guns.length === 0) return null;
    const seconds = metal / guns.reduce((sum, gun) => sum + gun.casing / firingPeriod(gun), 0);
    const shots = Math.floor(guns.reduce((sum, gun) => sum + seconds / firingPeriod(gun), 0) + 1e-9);
    return { guns: guns.length, shots, seconds };
}

/** What a refit that does this to a ship's metal is worth warning of. */
export function metalWarnings({ short, lost, fire }: RefitMetal): DesignWarning[] {
    const spilt =
        lost < 1
            ? []
            : [
                  {
                      text: `Its holds come down before others go up, losing ${weight(lost)} of the metal in them`,
                      measures: { metalLost: lost },
                  },
              ];
    if (short > 0)
        return [
            ...spilt,
            {
                text: `Not enough metal to finish this: ${weight(Math.max(1, short))} short. It would stop part built until you salvage more.`,
                measures: { metalShort: short },
            },
        ];
    if (fire === null || fire.seconds >= BRIEF_FIRE) return spilt;
    const { guns, shots, seconds } = fire;
    const main = guns === 1 ? "its main gun" : "its main guns";
    const times = shots === 1 ? "once" : `${shots} times`;
    const lasting = seconds < 10 ? seconds.toFixed(1) : seconds.toFixed(0);
    return [
        ...spilt,
        {
            text: shots === 0 ? `No metal left to fire ${main}` : `Only enough metal to fire ${main} ${times} (${lasting} seconds)`,
            measures: { briefFire: BRIEF_FIRE - seconds },
        },
    ];
}
