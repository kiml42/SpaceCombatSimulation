import { compileBlueprint, expandFleet, type Blueprint, type Fleet, type ShipDesign } from "../sim/index.js";
import { canFight } from "../scenarios/decision.js";
import type { CustomBattle } from "../scenarios/customBattle.js";
import type { MatchRow, TryOutcome } from "../scenarios/history.js";

/**
 * How a skirmish try went, measured as it is decided, and said against the
 * try before it on the same round, so a player who changed their fleet can
 * see what the change did (DESIGN.md §2, "Scale rationale").
 */

/** The first of a side's ships to go out of the fight, followed step by step, and forgotten past a wind back. */
export class FirstOut {
    private fighting = new Map<number, boolean>();
    private tick = -1;
    private first: { name: string; tick: number } | null = null;

    constructor(private readonly team: number) {}

    /** The design of the first ship to go out, or null while none has. */
    get name(): string | null {
        return this.first?.name ?? null;
    }

    observe(battle: CustomBattle): void {
        const { ships, world } = battle;
        if (world.tick <= this.tick) {
            // Wound back: what happened after is undone, and who was fighting is learnt again.
            if (this.first !== null && this.first.tick >= world.tick) this.first = null;
            this.fighting.clear();
        }
        this.tick = world.tick;
        for (let i = 0; i < ships.highWater; i++) {
            if (ships.teamOf(i) !== this.team) continue;
            const design = ships.designs[i] ?? null;
            const now = ships.isAlive(i) && ships.hasControl(i) && canFight(ships, i);
            const was = this.fighting.get(i);
            this.fighting.set(i, now);
            if (was === true && !now && this.first === null && design !== null) this.first = { name: design.name, tick: world.tick };
        }
    }
}

const compiled = new WeakMap<Blueprint, ShipDesign | null>();

function massOf(blueprint: Blueprint | undefined): number {
    if (blueprint === undefined) return 0;
    let design = compiled.get(blueprint);
    if (design === undefined) {
        try {
            design = compileBlueprint(blueprint);
        } catch {
            design = null;
        }
        compiled.set(blueprint, design);
    }
    return design?.mass ?? 0;
}

/** How much of a side is left, kg: each of its ships still in the fight, by how whole each module of it is. */
function massLeft(battle: CustomBattle, team: number): number {
    const { ships, world } = battle;
    let left = 0;
    for (let i = 0; i < ships.highWater; i++) {
        if (ships.teamOf(i) !== team || !ships.isAlive(i) || !ships.hasControl(i)) continue;
        const design = ships.designs[i] ?? null;
        if (design === null) continue;
        const b = world.bodies.indexOf(ships.body(i));
        if (b < 0) continue;
        for (let m = 0; m < design.modules.length; m++) left += design.modules[m]!.stats.mass * ships.damage.integrity(b, m);
    }
    return left;
}

/** A try as it was decided: how long it lasted, how much of `enemy` it knocked out, and which ship it lost first. */
export function measureTry(battle: CustomBattle, time: number, enemy: Fleet, firstLost: string | null): TryOutcome {
    let full = 0;
    for (const ship of expandFleet(enemy)) full += massOf(enemy.designs[ship.design]);
    const damage = full > 0 ? Math.max(0, Math.min(1, 1 - massLeft(battle, 1) / full)) : 0;
    return { lasted: time, damage, ...(firstLost === null ? {} : { firstLost }) };
}

/** The try before `index` on the same round with an outcome, or null. */
export function tryBefore(rows: readonly MatchRow[], index: number): MatchRow | null {
    const row = rows[index];
    if (row === undefined) return null;
    for (let i = index - 1; i >= 0; i--) {
        const before = rows[i]!;
        if (before.kind === "try" && before.round === row.round && before.outcome !== undefined) return before;
    }
    return null;
}

/** The try on the same round, before `index`, that knocked out the most of the enemy, or null. */
export function bestBefore(rows: readonly MatchRow[], index: number): MatchRow | null {
    const row = rows[index];
    if (row === undefined) return null;
    let best: MatchRow | null = null;
    for (let i = 0; i < index; i++) {
        const before = rows[i]!;
        if (before.kind !== "try" || before.round !== row.round || before.outcome === undefined) continue;
        if (best === null || before.outcome.damage > best.outcome!.damage) best = before;
    }
    return best;
}

const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** How `now` went against `before`, as one sentence. */
export function compareTries(now: MatchRow, before: MatchRow): string | null {
    const a = now.outcome;
    const b = before.outcome;
    if (a === undefined || b === undefined) return null;
    const parts: string[] = [];
    const longer = a.lasted - b.lasted;
    if (now.winner === 0) parts.push(`won at ${a.lasted.toFixed(0)} s`);
    else if (Math.abs(longer) >= 1) parts.push(`lasted ${Math.abs(longer).toFixed(0)} s ${longer > 0 ? "longer" : "less"}`);
    else parts.push("lasted as long");
    const more = a.damage - b.damage;
    if (Math.abs(more) >= 0.01) parts.push(`knocked out ${percent(a.damage)} of the enemy rather than ${percent(b.damage)}`);
    else parts.push(`knocked out as much of the enemy, ${percent(a.damage)}`);
    if (a.firstLost !== undefined && b.firstLost !== undefined) {
        parts.push(a.firstLost === b.firstLost ? "lost the same ship first" : `lost its ${a.firstLost} first, not its ${b.firstLost}`);
    }
    const listed = parts.length < 2 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
    return `Against the last try, this fleet ${listed}.`;
}

/** The best try so far, where it is not the last one: what to beat. */
export function compareBest(now: MatchRow, last: MatchRow | null, best: MatchRow | null): string | null {
    if (best === null || best === last || best.outcome === undefined || now.outcome === undefined) return null;
    if (best.outcome.damage <= now.outcome.damage) return null;
    return `The best try this round knocked out ${percent(best.outcome.damage)} of the enemy.`;
}
