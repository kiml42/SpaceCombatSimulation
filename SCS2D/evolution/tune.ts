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
import { EnemySearch, share, type Standing } from "./answer.js";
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

/** One number tuning changed: where it is, as a player reads it, and what it was and is. */
export interface Change {
    /** The same number in any version of the fleet, so credit can be matched to it. */
    readonly key: string;
    readonly text: string;
    /** Which way it went: 1 up, -1 down. */
    readonly direction: number;
}

/**
 * What tuning changed, a line a number, as a player reads it: the design, the
 * part if it is one ("turret 2"), the field, and what it was and is. Each side
 * is read with its defaults filled in, so a number only written out is not a
 * change.
 */
export function changesBetween(before: Fleet, after: Fleet): Change[] {
    const was = tunables(before);
    const out: Change[] = [];
    for (const [key, now] of tunables(after)) {
        const old = was.get(key);
        if (old === undefined || old.value === now.value) continue;
        out.push({
            key,
            text: `${now.where}: ${now.field} ${shown(old.value)} → ${shown(now.value)}`,
            direction: now.value > old.value ? 1 : -1,
        });
    }
    return out;
}

/** What tuning changed, a line a number. */
export function tunedChanges(before: Fleet, after: Fleet): string[] {
    return changesBetween(before, after).map((change) => change.text);
}

/** Every number tuning may change in a fleet, by key, and where it is. */
function tunables(fleet: Fleet): Map<string, { readonly where: string; readonly field: string; readonly value: number }> {
    const out = new Map<string, { where: string; field: string; value: number }>();
    const add = (key: string, where: string, values: Readonly<Record<string, number>>): void => {
        for (const [field, value] of Object.entries(values)) out.set(`${key}|${field}`, { where, field, value });
    };
    for (const [name, design] of Object.entries(fleet.designs)) {
        add(name, name, shipDoctrine(design));
        const counted = new Map<string, number>();
        expandBlueprint(design).forEach((spec, i) => {
            const n = (counted.get(spec.kind) ?? 0) + 1;
            counted.set(spec.kind, n);
            add(`${name}|${i}:${spec.kind}`, `${name}, ${spec.kind} ${n}`, moduleTuning(spec));
        });
    }
    return out;
}

/**
 * For each number, of the versions that moved it, how many did better than
 * the version they were bred from by moving it up or worse by moving it down,
 * less those that did the opposite: `net`, of `tries`.
 */
export type Credit = Readonly<Record<string, { readonly net: number; readonly tries: number }>>;

/**
 * Which way each number went in the versions that beat the one they were bred
 * from, and in those that lost to it, generation by generation: free evidence
 * of which changes matter, from matches the search fights anyway. Weak, since
 * a version moves a hundred numbers at once and only one of them may matter,
 * but it adds up.
 */
export class ChangeCredit {
    private readonly table = new Map<string, { net: number; tries: number }>();

    /** A generation fought: the version bred from first, then the versions bred from it. */
    record(standings: readonly Standing[]): void {
        const [parent, ...bred] = standings;
        if (parent === undefined) return;
        const was = tunables(parent.enemy);
        for (const version of bred) {
            const better = version.margin > parent.margin ? 1 : version.margin < parent.margin ? -1 : 0;
            if (better === 0) continue;
            for (const [key, now] of tunables(version.enemy)) {
                const old = was.get(key);
                if (old === undefined || old.value === now.value) continue;
                const entry = this.table.get(key) ?? { net: 0, tries: 0 };
                entry.net += (now.value > old.value ? 1 : -1) * better;
                entry.tries++;
                this.table.set(key, entry);
            }
        }
    }

    get credit(): Credit {
        return Object.fromEntries([...this.table].map(([key, { net, tries }]) => [key, { net, tries }]));
    }
}

/** How far past chance a trend must be before it is called one: about one neutral number in a hundred passes. */
const CLEAR_TREND = 2.5;

/** A change as the summary lists it, and the trend behind it where there is a clear one. */
export interface RankedChange {
    readonly text: string;
    readonly note?: string;
}

/**
 * The changes, those with the strongest evidence that the way they went is
 * the way that did better first, by how far the versions that moved them
 * agreed past what chance would give.
 */
export function rankChanges(changes: readonly Change[], credit: Credit = {}): RankedChange[] {
    const scored = changes.map((change, order) => {
        const entry = credit[change.key];
        const agree = entry === undefined ? 0 : entry.net * change.direction;
        const strength = entry === undefined || entry.tries === 0 ? 0 : agree / math.sqrt(entry.tries);
        const note =
            entry !== undefined && strength >= CLEAR_TREND
                ? `${change.direction > 0 ? "Higher" : "Lower"} did better in ${(entry.tries + agree) / 2} of ${entry.tries} tries.`
                : undefined;
        return { change, order, strength, note };
    });
    scored.sort((a, b) => b.strength - a.strength || a.order - b.order);
    return scored.map(({ change, note }) => (note === undefined ? { text: change.text } : { text: change.text, note }));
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
