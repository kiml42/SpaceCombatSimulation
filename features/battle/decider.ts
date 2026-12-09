import type { Watcher } from "~/host/battleView";
import { Activity, canFight, type Decision } from "~/scenarios/decision";
import type { Battle } from "~/scenarios/types";
import { NEUTRAL_TEAM } from "~/sim/index";

/** The fight a decider is judging: how many sides, and which of them have been able to fight. */
interface Fight {
    /** Null while fewer than two sides have been able to fight: nothing to decide. */
    readonly activity: Activity | null;
    /** One past the highest team of a ship in it. */
    readonly sides: number;
    /** By team, whether it has had a ship able to fight. */
    readonly able: readonly boolean[];
}

/**
 * Whether `battle` has a side `fight` does not know of, or one able to fight
 * that it did not count as able: a ship added part way, say.
 */
function outgrown(battle: Battle, fight: Fight): boolean {
    const { ships } = battle;
    for (let i = 0; i < ships.highWater; i++) {
        const team = ships.teamOf(i);
        if (!ships.isAlive(i) || team === NEUTRAL_TEAM) continue;
        if (team >= fight.sides || (fight.able[team] !== true && canFight(ships, i))) return true;
    }
    return false;
}

/**
 * The fight in `battle` as it stands, every side able before still counted as
 * able. A side that has never been able to fight is excused firing, so it
 * cannot keep the quiet rule from applying to the rest.
 */
function fightIn(battle: Battle, before: readonly boolean[] = []): Fight {
    const { ships } = battle;
    let sides = 0;
    const able = [...before];
    for (let i = 0; i < ships.highWater; i++) {
        const team = ships.teamOf(i);
        if (!ships.isAlive(i) || team === NEUTRAL_TEAM) continue;
        sides = Math.max(sides, team + 1);
        if (canFight(ships, i)) able[team] = true;
    }
    for (let team = 0; team < sides; team++) able[team] ??= false;
    if (able.filter(Boolean).length < 2) return { activity: null, sides, able };
    const activity = new Activity(sides, Infinity);
    able.forEach((was, team) => was || activity.excuse(team));
    return { activity, sides, able };
}

/**
 * Decides the battles a view shows by the skirmish's rule, going back with one
 * when it is wound back. With no time cap: a battle in the Simulator is decided
 * by fighting alone, and only once two sides have been able to fight. A side
 * joining the fight, as a ship added part way can, starts the judging again.
 */
export class Decider implements Watcher {
    /** Null until it has seen the battle's first step. */
    private fight: Fight | null = null;

    /** The decision, once there is one. */
    get decided(): Decision | null {
        return this.fight?.activity?.decided ?? null;
    }

    /** Start again, for a battle shown afresh. */
    reset(): void {
        this.fight = null;
    }

    observe(battle: Battle): void {
        if (this.fight === null) this.fight = fightIn(battle);
        else if (outgrown(battle, this.fight)) this.fight = fightIn(battle, this.fight.able);
        this.fight.activity?.observe(battle);
    }

    save(): unknown {
        return this.fight === null ? null : { ...this.fight, activity: this.fight.activity?.copy() ?? null };
    }

    restore(saved: unknown): void {
        const fight = saved as Fight | null | undefined;
        this.fight = fight === null || fight === undefined ? null : { ...fight, activity: fight.activity?.copy() ?? null };
    }
}
