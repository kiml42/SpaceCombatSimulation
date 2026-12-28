import { asteroidBlueprint, compileBlueprint, DAMAGE_ENERGY_PER_KG, NEUTRAL_TEAM, Rng } from "../sim/index.js";
import { give, type Order } from "./commands.js";
import { CLAW_WRECK, LEAPT_FROM } from "./prologue.js";
import type { Battle } from "./types.js";
import { makeBattle } from "./battle.js";

/** The leaping ship, the wreck its companion leaps to, and the rock its ship is drawn off to, where there is one. */
export const LEAPING = 0;
export const LEAPT_TO = 1;
const ROCK = 2;

/** How it goes: as it should, or with its ship pushing off sideways as it is on its way back, so that it misses. */
export const LEAPS = ["There and back", "Missed"] as const;

/** How long into the leap back its ship pushes off, and how long it then leaves its companion adrift, s. */
const PUSHES_OFF = 0.5;
const LEFT_ADRIFT = 20;

/**
 * The campaign's companion leaping across to a wreck for its claw and back
 * (`sim/shipLeap.ts`), its ship told to hold close by, `off` metres away to begin with.
 * If it is to be `missed`, its ship is told to go to a rock off to its side as it leaps back, and to fetch it after.
 */
export function leap(seed = 20261225, off = 60, missed = false): Battle {
    const battle = makeBattle({ seed, projectiles: 16, beams: 4 }, (ships, world) => {
        ships.spawn(world, { design: compileBlueprint(LEAPT_FROM), x: 0, y: 0, angle: 0, team: 0 });
        const wreck = compileBlueprint(CLAW_WRECK);
        const b = world.bodies.indexOf(ships.body(ships.spawn(world, { design: wreck, x: off, y: 0, angle: 2, team: 1 })));
        ships.damage.absorb(b, 0, wreck.modules[0]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        if (!missed) return;
        const rock = compileBlueprint(asteroidBlueprint("Rock", { radius: 8, kernel: false, ore: 0.2, ice: 0.2 }, new Rng(seed)));
        ships.spawn(world, { design: rock, x: off, y: -100, angle: 0, team: NEUTRAL_TEAM, name: "Rock" });
    });
    const tell = (to: Battle, order: Order): void => give(to, { kind: "order", ships: [LEAPING], order, append: false });
    give(battle, { kind: "job", ships: [LEAPING], on: true, fetch: { from: LEAPT_TO, kind: "claw" } });
    tell(battle, { kind: "waypoint", target: LEAPT_TO });
    if (!missed) return battle;
    const advance = battle.step;
    return Object.assign(battle, {
        step(this: Battle): void {
            advance.call(this);
            const leaper = this.ships.leapers[0];
            if (leaper === undefined || leaper.on >= 0) return;
            const now = (since: number, at: number): boolean => since >= at && since < at + this.dt;
            if (leaper.goal === LEAPING && !leaper.adrift && now(leaper.aloft, PUSHES_OFF)) tell(this, { kind: "waypoint", target: ROCK });
            if (leaper.adrift && now(leaper.lost, LEFT_ADRIFT)) tell(this, { kind: "recover", target: LEAPING });
        },
    });
}
