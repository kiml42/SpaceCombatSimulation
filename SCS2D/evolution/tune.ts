import { expandBlueprint, type Blueprint } from "../sim/blueprint.js";
import { DEFAULT_DOCTRINE, defaultTargeting } from "../sim/doctrine.js";
import { math, type Budget, type Fleet, type Yard } from "../sim/index.js";
import {
    DEFAULT_BURST_SPEED,
    DEFAULT_FRAGMENTS,
    DEFAULT_FUSE,
    DEFAULT_WARHEAD_FRAGMENTS,
    isWeaponMount,
    readsFuse,
    warheadSpread,
    type ModuleSpec,
} from "../sim/modules.js";
import { customBattle, tally, type CustomBattle } from "../scenarios/customBattle.js";
import { Activity, type Decision } from "../scenarios/decision.js";
import { roundBattle, type SkirmishSettings } from "../scenarios/skirmish.js";
import { EnemySearch, share } from "./answer.js";
import { MUTATION_FIELDS } from "./mutationFields.js";

/**
 * Tuning a fleet's doctrine and load-out against an enemy that stays as it
 * is: what a skirmish's player can ask for when doctrine is hard to get right
 * by hand (SCS-164). The enemy's answer search with the sides swapped,
 * breeding the player's fleet against the enemy's until a version of it wins
 * the round, and changing nothing a ship would need rebuilt for.
 */

/** What tuning leaves to the round's breeding odds: how far numbers drift, how often a design is touched, doctrine and load-out. */
const TUNED: readonly string[] = ["magnitude", "fleetDesign", "buildLoadout"];

/** The mutation odds that change only doctrine and load-out: every other chance at zero. */
export const DOCTRINE_AND_LOADOUT: Readonly<Record<string, number>> = Object.fromEntries(
    MUTATION_FIELDS.filter((field) => field.group !== "doctrine" && !TUNED.includes(field.name)).map((field) => [field.name, 0]),
);

/**
 * A search for a version of `player`, only its doctrine and load-out changed, that beats
 * `enemy` on the round's `seed` by the skirmish's margin. Advance it as the
 * enemy's answer is advanced; `progress.found` is the tuned fleet. It never
 * draws a card: the player's limits are theirs to choose.
 */
export function tuneDoctrine(
    player: Fleet,
    enemy: Fleet,
    seed: number,
    settings: SkirmishSettings,
    budget: Budget,
    /** What builds the enemy before the battle, its cards and all. */
    enemyYard?: Yard,
    /** The player's cards, which move their limits and what builds their fleet. */
    cards: readonly string[] = [],
): EnemySearch {
    return new EnemySearch(
        enemy,
        player,
        seed,
        (seed ^ 0x74756e65) >>> 0,
        { ...settings, breeding: { ...settings.breeding, ...DOCTRINE_AND_LOADOUT }, stretchAfter: Number.MAX_SAFE_INTEGER },
        budget,
        cards,
        enemyYard,
        null,
        // The player's fleet fights first, as it does in the round.
        true,
    );
}

/**
 * What tuning changed, a line a number, as a player reads it: the design, the
 * part if it is one ("turret 2"), the field, and what it was and is. Each side
 * is read with its defaults filled in, so a number only written out is not a
 * change.
 */
export function tunedChanges(before: Fleet, after: Fleet): string[] {
    const out: string[] = [];
    const compare = (where: string, was: Readonly<Record<string, number>>, now: Readonly<Record<string, number>>): void => {
        for (const field of Object.keys(now)) {
            if (was[field] !== now[field]) out.push(`${where}: ${field} ${shown(was[field])} → ${shown(now[field])}`);
        }
    };
    for (const [name, design] of Object.entries(after.designs)) {
        const old = before.designs[name];
        if (old === undefined) continue;
        compare(name, shipDoctrine(old), shipDoctrine(design));
        const was = expandBlueprint(old);
        const counted = new Map<string, number>();
        expandBlueprint(design).forEach((spec, i) => {
            const n = (counted.get(spec.kind) ?? 0) + 1;
            counted.set(spec.kind, n);
            const prior = was[i];
            if (prior !== undefined && prior.kind === spec.kind)
                compare(`${name}, ${spec.kind} ${n}`, moduleTuning(prior), moduleTuning(spec));
        });
    }
    return out;
}

/** A design's own doctrine, every field filled in. */
function shipDoctrine(design: Blueprint): Record<string, number> {
    return {
        ...(DEFAULT_DOCTRINE.targeting as unknown as Record<string, number>),
        ...(design.doctrine?.targeting as Record<string, number> | undefined),
        ...(DEFAULT_DOCTRINE.approach as unknown as Record<string, number>),
        ...(design.doctrine?.approach as Record<string, number> | undefined),
    };
}

/** What tuning may change on a part, every field it has filled in: its own targeting and its load-out. */
function moduleTuning(spec: ModuleSpec): Record<string, number> {
    const out: Record<string, number> =
        isWeaponMount(spec.kind) || spec.kind === "warhead"
            ? {
                  ...(defaultTargeting(spec.kind) as unknown as Record<string, number>),
                  ...(spec.targeting as Record<string, number> | undefined),
              }
            : {};
    if (readsFuse(spec.kind)) {
        out["fragments"] = spec.fragments ?? DEFAULT_FRAGMENTS;
        out["fuse"] = spec.fuse ?? DEFAULT_FUSE;
        out["burstSpeed"] = spec.burstSpeed ?? DEFAULT_BURST_SPEED;
    }
    if (spec.kind === "warhead") {
        out["fragments"] = spec.fragments ?? DEFAULT_WARHEAD_FRAGMENTS;
        out["spread"] = warheadSpread(spec);
    }
    return out;
}

function shown(value: number | undefined): string {
    return value === undefined ? "none" : String(math.round(value * 1000) / 1000);
}

/** How a round went for the player, side 0. */
export interface RoundReport {
    /** 0 the player, 1 the enemy, -1 a draw. */
    readonly winner: number;
    readonly reason: Decision["reason"];
    /** When it was decided, s. */
    readonly seconds: number;
    /** The share of each side's starting mass left at the end, the player's first. */
    readonly left: readonly [number, number];
}

/**
 * The round fought as the skirmish fights it, the player's fleet first, a
 * slice at a time, to say what a tuned doctrine did to it.
 */
export class RoundMeasure {
    report: RoundReport | null = null;
    private readonly battle: CustomBattle;
    private readonly activity: Activity;
    private readonly limit: number;

    constructor(player: Fleet, enemy: Fleet, seed: number, settings: SkirmishSettings, yards?: readonly [Yard, Yard]) {
        this.battle = customBattle(roundBattle(player, enemy, seed, settings, seed, yards));
        this.activity = new Activity(2, settings.timeCap, settings.quietTime);
        this.limit = math.round(settings.timeCap / this.battle.dt);
    }

    /** Fight up to `steps` more; how many it took. `report` is set once it is decided. */
    advance(steps: number): number {
        const battle = this.battle;
        let taken = 0;
        while (this.report === null && taken < steps) {
            battle.step();
            taken++;
            const decided = this.activity.observe(battle);
            if (decided === null && battle.world.tick < this.limit) continue;
            const now = tally(battle, 2);
            this.report = {
                winner: decided?.winner ?? -1,
                reason: decided?.reason ?? "time",
                seconds: battle.world.tick * battle.dt,
                left: [share(now[0]!.mass, battle.start[0]!.mass), share(now[1]!.mass, battle.start[1]!.mass)],
            };
        }
        return taken;
    }
}
