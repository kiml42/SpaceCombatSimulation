import { capture, compileBlueprint, type Blueprint, type Snapshot } from "../sim/index.js";
import { makeBattle } from "../scenarios/battle.js";
import type { Battle } from "../scenarios/types.js";

/**
 * A refit shown done: the ship as it was opened, alone, refitted to the design
 * as it stands (`Ships.refit`) and run, so what is drawn is the battle's own
 * refit, robots, walls, fittings and order, not a likeness of it.
 */

/** The longest a refit is run for, s of battle: one that has not finished by then is shown as far as it got. */
const MOST_SECONDS = 30 * 60;

export interface RefitRun {
    readonly battle: Battle;
    readonly ship: number;
}

/** A ship built to `from` and refitted to `to`, at rest where a design is drawn, or why it cannot be. */
export function refitRun(from: Blueprint, to: Blueprint): RefitRun | string {
    let problem: string | null = null;
    let ship = -1;
    try {
        const battle = makeBattle({ seed: 1, pilots: false }, (ships, world) => {
            const design = compileBlueprint(from);
            // Its middle where the editor draws a design's, so the two line up.
            ship = ships.spawn(world, { design, x: design.centreOfMassX, y: design.centreOfMassY, angle: 0 });
            problem = ships.refit(world, ship, compileBlueprint(to));
        });
        return problem ?? { battle, ship };
    } catch (error) {
        return error instanceof Error ? error.message : String(error);
    }
}

/** Whether the run's ship is still being refitted. */
export function refitting(run: RefitRun): boolean {
    return run.battle.ships.isRefitting(run.ship);
}

/** How many steps the refit takes, run through once to see, or the most it is run for where it has not finished. */
export function refitSteps(from: Blueprint, to: Blueprint): number {
    const run = refitRun(from, to);
    if (typeof run === "string") return 0;
    const most = Math.ceil(MOST_SECONDS / run.battle.dt);
    let steps = 0;
    while (steps < most && refitting(run)) {
        run.battle.step();
        steps++;
    }
    return steps;
}

/** The run as it stands, into `into`, as the battle view draws it. */
export function refitSnapshot(run: RefitRun, into: Snapshot): Snapshot {
    const { battle } = run;
    return capture(into, battle.world, battle.ships, battle.projectiles, battle.beams, battle.wells, battle.impacts.log);
}
