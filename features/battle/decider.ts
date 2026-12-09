import type { Watcher } from "~/host/battleView";
import { Activity, canFight, type Decision } from "~/scenarios/decision";
import type { Battle } from "~/scenarios/types";
import { NEUTRAL_TEAM } from "~/sim/index";

/**
 * How many sides a battle has, one past the highest team of a ship in it, and
 * how many of them have a ship that can fight.
 */
export function sidesIn(battle: Battle): { readonly sides: number; readonly able: number } {
    const { ships } = battle;
    let sides = 0;
    const able = new Set<number>();
    for (let i = 0; i < ships.highWater; i++) {
        const team = ships.teamOf(i);
        if (!ships.isAlive(i) || team === NEUTRAL_TEAM) continue;
        sides = Math.max(sides, team + 1);
        if (canFight(ships, i)) able.add(team);
    }
    return { sides, able: able.size };
}

/** A battle that is not a fight, as a scene showing off mining or a shipyard is: never decided. */
const NO_FIGHT = "no fight";

/**
 * Decides the battles a view shows by the skirmish's rule, going back with one
 * when it is wound back. With no time cap: a battle in the Simulator is decided
 * by fighting alone, and only one that starts with two sides able to fight.
 */
export class Decider implements Watcher {
    /** Null until it has seen the battle's first step. */
    private state: Activity | typeof NO_FIGHT | null = null;

    /** The decision, once there is one. */
    get decided(): Decision | null {
        return this.state instanceof Activity ? this.state.decided : null;
    }

    /** Start again, for a battle shown afresh. */
    reset(): void {
        this.state = null;
    }

    observe(battle: Battle): void {
        if (this.state === null) {
            const { sides, able } = sidesIn(battle);
            this.state = able < 2 ? NO_FIGHT : new Activity(sides, Infinity);
        }
        if (this.state instanceof Activity) this.state.observe(battle);
    }

    save(): unknown {
        return this.state instanceof Activity ? this.state.copy() : this.state;
    }

    restore(saved: unknown): void {
        this.state = saved instanceof Activity ? saved.copy() : saved === NO_FIGHT ? NO_FIGHT : null;
    }
}
