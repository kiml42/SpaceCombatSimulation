import {
    affords,
    blueprintProblem,
    expandBlueprint,
    expandFleet,
    fleetBill,
    fleetHulls,
    readyDeadline,
    unready,
    fleetProblem,
    fleetReach,
    math,
    parseFleet,
    Rng,
    serialiseFleet,
    type Bill,
    type Blueprint,
    type Budget,
    type Yard,
    type Fleet,
    drawnMap,
    hasAsteroids,
    mapProblem,
    type MapSettings,
    type ShipModuleKind,
} from "../sim/index.js";
import type { BattleSetup } from "./customBattle.js";
import { QUIET_TIME, TIME_CAP } from "./decision.js";
import { fleetBlueprint, hangarClashes } from "../sim/fleetHangar.js";
import { repairFleet } from "../sim/repair.js";
import { firstLivery, liveryRng, STOCK_BASES } from "../sim/liveryDrift.js";
import { cardById, drawHand, offerable, unlockedBy, withCards, type Limits } from "../skirmish/cards.js";
import { blueprintKinds, fleetKinds, isTech, joined, KIND_NAMES, lockedIn } from "../skirmish/techTree.js";
import { fleetId, type History } from "./history.js";
import { arriveAt, destinationById, offerDestinations } from "../skirmish/destinations.js";
import { enemyTitle, lineName } from "../skirmish/lineage.js";
import type { Lighting } from "./lights.js";

/**
 * A skirmish: the player's fleet against an enemy, a round at a time
 * (ROADMAP.md §8 step 5). The player's fleet must fit a budget set by the
 * enemy it first faced, moved by the upgrade cards they pick; a round is one
 * battle with a fixed seed, fought again until the player wins it.
 */

export const SKIRMISH_FORMAT_VERSION = 1;

export interface Skirmish {
    /** What the player calls it, which its exported files are named for. */
    name?: string;
    enemy: Fleet;
    player: Fleet;
    /** What either side's fleet may cost before its cards. */
    budget: Budget;
    /** Counting from 1. */
    round: number;
    /** How many times this round has been fought. */
    tries: number;
    /** This round's seed. */
    seed: number;
    /**
     * Set once the player has won the round, while the enemy evolves an answer:
     * the next round's seed, a new one, which the answer must win on. Cleared
     * by the next round, which is fought on it.
     */
    won?: number;
    /**
     * Where the next round may be fought, by id (`skirmish/destinations.ts`):
     * offered once the round is won, until one is picked. The enemy's answer
     * waits for the pick, since it is bred on the round as it will be fought.
     */
    ways?: readonly string[];
    /** The way picked of them, by id, while the enemy answers there. */
    headed?: string;
    /** What it is played under; the defaults where it says nothing. */
    settings?: SkirmishSettings;
    /** The upgrade cards the player has picked, by id, in the order picked. */
    cards?: readonly string[];
    /** The cards the enemy has drawn, by id, in the order drawn. */
    enemyCards?: readonly string[];
    /** The name of the enemy's line (`skirmish/lineage.ts`), drawn when it starts; absent from a skirmish begun before lines had names. */
    line?: string;
    /** Cards offered the player to pick one of, before they fight again. */
    hand?: readonly string[];
    /** Losses towards the next hand, each with a fleet that had not lost this round before. */
    streak?: number;
    /** The fleets that have lost this round, by id (`fleetId`). */
    losing?: readonly string[];
    /** The card picked since the last try, which the next try's row in the history shows. */
    picked?: string;
    /** Whether the player may evolve their fleet's doctrine this round: once they have lost enough for a hand (SCS-164). */
    canEvolve?: boolean;
    /**
     * The module kinds the player started with (`skirmish/techTree.ts`), which
     * their unlock cards add to. Every kind, with no tree, where not given.
     */
    tech?: readonly ShipModuleKind[];
    /** The module kinds the enemy started with: those its first fleet was built of. */
    enemyTech?: readonly ShipModuleKind[];
    /**
     * Two people playing, in turn, in place of the evolving enemy: `player` is
     * whoever's turn it is and `enemy` the other's fleet. Absent for one.
     */
    players?: Players;
}

/**
 * Who plays a two-player skirmish. A round won passes the turn: the sides
 * swap, and the other player must beat the winning fleet on the next round,
 * at this seat or from the file sent to them.
 */
export interface Players {
    /** Their names, the one who went first first. */
    readonly names: readonly [string, string];
    /** Whose turn it is: an index into `names`. */
    readonly turn: 0 | 1;
    /** Whether the turn has passed and its player has yet to take it up, so the page waits for them. */
    readonly waiting: boolean;
    /**
     * Whether the first player is building an opening fleet, with nothing yet
     * to fight: both players started with empty fleets, and the second builds
     * theirs to beat it.
     */
    readonly opening?: boolean;
    /**
     * Whether the opening fleet is hidden from the second player until the
     * first round is fought, so they build blind rather than copy it.
     */
    readonly blind?: boolean;
    /**
     * How many rounds are fought in each place before its winner picks the
     * next, 1 when unsaid. Odd, so the pick passes between the players: they
     * win rounds in turn, so an even number would give every pick to one.
     */
    readonly stay?: number;
    /** The round the place being fought in was first fought in, 1 when unsaid. */
    readonly placedAt?: number;
    /** Where the other player chose to fight, having won the round before: a destination's id, on the turn it was chosen for. */
    readonly chose?: string;
}

/**
 * What a skirmish is played under: how a round is set out and decided, and
 * how the enemy evolves its answer. Chosen when it starts, and kept with it.
 */
export interface SkirmishSettings {
    /** A side that has not fired, hit or rammed for this long is out, s. */
    readonly quietTime: number;
    /** A battle not decided by then is a draw, which is a loss for the player, s. */
    readonly timeCap: number;
    /** Clear water between the two fleets' furthest hulls at the start, metres. */
    readonly gap: number;
    /** Each fleet's starting speed towards the other, m/s. */
    readonly closingSpeed: number;
    /** Each fleet's starting speed across the line between them, to its left, m/s. */
    readonly crossingSpeed: number;
    /** How far either side of those three each round's are drawn, evenly; zero holds them. */
    readonly gapSpread: number;
    readonly closingSpread: number;
    readonly crossingSpread: number;
    /** Mutants a generation of the enemy's search, beside the best so far. */
    readonly mutants: number;
    /** Matches each enemy fights a generation, the next round's seed among them. */
    readonly seeds: number;
    /** How long a match of the search may last before the side ahead is taken to win, s. */
    readonly duration: number;
    /** Drills each enemy fights a generation against a bare core, which only add to its score. */
    readonly bareCoreDrills: number;
    /** Drills each enemy fights a generation, invincible, against the player's fleet, which only add to its score. */
    readonly shieldedDrills: number;
    /** Losses in a row, each with a new fleet, that earn the player a card; none for no cards. */
    readonly cardAfter: number;
    /** Generations without an answer before the enemy draws a card. */
    readonly stretchAfter: number;
    /**
     * How far ahead an answer must finish the round, its share of its own
     * starting mass still sound less the player's: room for what orders win back.
     */
    readonly answerMargin: number;
    /**
     * The most ships either side may field, unless the enemy already has more:
     * a limit on the work a battle is, more than on the fleets.
     */
    readonly maxShips: number;
    /**
     * The most cores any ship of either side may have, unless the enemy's
     * already have more; 0, which only a skirmish saved before the limit has,
     * for none. A ship with one core breaks into
     * pieces that drift, so a limit stops a fleet winning by pieces of its
     * ships that each fly on and fight without having paid for a ship each.
     */
    readonly maxCores: number;
    /** How far from its origin any of either side's hulls may reach, unless the enemy already reaches further, metres. */
    readonly radius: number;
    /** How bright each round's drawn light is, sun and shadows alike, as a multiple of what its seed draws: only seen, never fought. */
    readonly light: number;
    /**
     * The light the round is seen in, where it has wandered from the one its
     * seed draws: each way picked after a win moves it a step (`skirmish/destinations.ts`).
     */
    readonly lighting?: Lighting;
    /**
     * How the enemy is bred: the mutation odds by the names the settings pages
     * give them (`evolution/mutationFields.ts`), each missing one its default.
     */
    readonly breeding: Readonly<Record<string, number>>;
    /**
     * The asteroids a round is fought among, and how far either side each
     * setting is drawn for a round, evenly: every round its own place, the same
     * for every try of it and for every match the enemy is bred in for it.
     */
    readonly map: MapSettings;
    readonly mapSpread: MapSettings;
    /**
     * Whether the fleet editor offers the game's stock ships beside the
     * player's own, those the player cannot field yet locked (SCS-241).
     */
    readonly stockShips: boolean;
}

export const DEFAULT_SKIRMISH_SETTINGS: SkirmishSettings = {
    quietTime: QUIET_TIME,
    timeCap: TIME_CAP,
    gap: 1500,
    closingSpeed: 0,
    crossingSpeed: 0,
    gapSpread: 0,
    closingSpread: 0,
    crossingSpread: 0,
    mutants: 5,
    seeds: 3,
    duration: 180,
    bareCoreDrills: 1,
    shieldedDrills: 1,
    cardAfter: 3,
    stretchAfter: 4,
    answerMargin: 0.2,
    maxShips: 3,
    maxCores: 1,
    radius: 500,
    light: 1,
    breeding: {},
    map: {},
    mapSpread: {},
    stockShips: false,
};

/** A ship made or changed for a skirmish, filed under the skirmish's name, and in a two-player one, its player's. */
export function inSkirmish(blueprint: Blueprint, skirmish: Skirmish): Blueprint {
    const category = skirmishCategory(skirmish, skirmish.players === undefined ? null : playerName(skirmish));
    return blueprint.category === category ? blueprint : { ...blueprint, category };
}

/** What a skirmish's ships are filed under: by `player`'s name too, in a two-player one. */
export function skirmishCategory(skirmish: Skirmish, player: string | null): string {
    const skirmishName = skirmish.name ?? "Skirmish";
    return player === null ? skirmishName : `${skirmishName} · ${player}`;
}

/** What a skirmish is played under. */
export function settingsOf(skirmish: Skirmish): SkirmishSettings {
    return skirmish.settings ?? DEFAULT_SKIRMISH_SETTINGS;
}

/** The closest the fleets' origins start, metres: the custom battle's default range. */
const MIN_RANGE = 2000;

export function billOfFleet(fleet: Fleet): Bill {
    return fleetBill(fleetHulls(fleet));
}

/**
 * The budget a skirmish against `enemy` starts at: what it costs, with build
 * time enough for one robot to build it and for it to load and charge
 * everything it can before the battle.
 */
export function startingBudget(enemy: Fleet): Budget {
    const hulls = fleetHulls(enemy);
    return {
        ...fleetBill(hulls),
        build: readyDeadline(
            hulls.map((hull) => hull.design),
            1,
        ),
    };
}

/** A skirmish against `enemy`, the player's budget what it cost unless given. */
export function newSkirmish(
    enemy: Fleet,
    player: Fleet,
    seed: number,
    settings?: SkirmishSettings,
    budget?: Budget,
    name?: string,
    /** The module kinds the player starts with; none locked where not given. */
    tech?: readonly ShipModuleKind[],
    /** Two people's names, the first to play first, against the other flying `enemy`; one player against the evolving enemy where not given. */
    names?: readonly [string, string],
    /** In a two-player skirmish, whether both build their fleets, the first player's first, rather than the second flying `enemy`. */
    bothBuild = false,
    /** In a two-player skirmish, how many rounds are fought in each place (`Players.stay`). */
    stay = 1,
): Skirmish {
    // An enemy unpainted is given a livery from the skirmish's seed, far from the player's colours.
    const away = [player.livery?.base ?? STOCK_BASES[0]];
    const painted = enemy.livery === undefined ? { ...enemy, livery: firstLivery(liveryRng(new Rng(seed), 0), away) } : enemy;
    return {
        ...(name === undefined || name.trim() === "" ? {} : { name: name.trim() }),
        enemy: painted,
        player,
        budget: budget === undefined ? startingBudget(enemy) : { ...budget },
        round: 1,
        tries: 0,
        seed: seed >>> 0,
        line: lineName(seed >>> 0),
        ...(settings === undefined ? {} : { settings }),
        // The second player starts with the first's kinds as well as what their opening fleet is built of.
        ...(tech === undefined
            ? {}
            : { tech: [...tech], enemyTech: names === undefined ? fleetKinds(enemy) : joined(tech, fleetKinds(enemy)) }),
        ...(names === undefined
            ? {}
            : {
                  players: {
                      names: [names[0], names[1]],
                      turn: 0,
                      waiting: false,
                      ...(bothBuild ? { opening: true } : {}),
                      ...(stay > 1 ? { stay } : {}),
                  },
              }),
    };
}

/** Whether two players' names tell them apart: their ships are filed, and their turns named, by them. */
export function distinctNames(first: string, second: string): boolean {
    return first.trim().toLowerCase() !== second.trim().toLowerCase();
}

/** The name of whoever's turn it is, in a two-player skirmish; "You" in one against the evolving enemy. */
export function playerName(skirmish: Skirmish): string {
    return skirmish.players === undefined ? "You" : skirmish.players.names[skirmish.players.turn];
}

/** The name of the other player, in a two-player skirmish; null in one against the evolving enemy. */
export function opponentName(skirmish: Skirmish): string | null {
    return skirmish.players === undefined ? null : skirmish.players.names[1 - skirmish.players.turn]!;
}

/**
 * The turn passed to the other player, once the round is won and where it is
 * fought next is picked: the sides swap, each keeping its own cards and
 * module kinds, and the next round is fought on the seed won, the winning
 * fleet now the one to beat. Unchanged unless it is two-player and ready to pass.
 */
export function handOver(skirmish: Skirmish): Skirmish {
    const { players, won } = skirmish;
    if (players === undefined || won === undefined || skirmish.ways !== undefined) return skirmish;
    const next = swapped(skirmish, players);
    // A place left behind: the next round is the first in the one picked.
    const moved = placeEnds(skirmish) && roundsInPlace(skirmish) > 1 ? { placedAt: skirmish.round + 1 } : {};
    const chose = skirmish.headed === undefined ? {} : { chose: skirmish.headed };
    return { ...next, players: { ...next.players!, ...moved, ...chose }, round: skirmish.round + 1, seed: won };
}

/** How many rounds a two-player skirmish fights in each place; 1 against the evolving enemy, which picks after every win. */
export function roundsInPlace(skirmish: Skirmish): number {
    return skirmish.players?.stay ?? 1;
}

/** Which round in its place this one is, from 1. */
export function roundHere(skirmish: Skirmish): number {
    return skirmish.round - (skirmish.players?.placedAt ?? 1) + 1;
}

/** Where this round stands in its place, as "round 2 of 3 here"; null where every round has a place of its own. */
export function placeNote(skirmish: Skirmish): string | null {
    const stay = roundsInPlace(skirmish);
    return stay === 1 ? null : `round ${roundHere(skirmish)} of ${stay} here`;
}

/** Whether this round is the last in its place, so that winning it picks where the next is fought. */
export function placeEnds(skirmish: Skirmish): boolean {
    return roundHere(skirmish) >= roundsInPlace(skirmish);
}

/**
 * The first player's opening fleet handed to the second, once it could fight:
 * the sides swap, and the second must build a fleet that beats it, on the
 * first round, without seeing it until that is fought. Unchanged unless the
 * opening fleet is being built and is ready.
 */
export function openingBuilt(skirmish: Skirmish): Skirmish {
    const { players } = skirmish;
    if (players?.opening !== true || !fleetReady(skirmish)) return skirmish;
    const next = swapped(skirmish, players);
    return { ...next, players: { ...next.players!, blind: true } };
}

/** Whether the player is building against a fleet they may not see yet: the opening, before round 1 is fought. */
export function isBlind(skirmish: Skirmish): boolean {
    return skirmish.players?.blind === true;
}

/** The skirmish once a round is fought: whatever was hidden has been seen. */
function seen(skirmish: Skirmish): Skirmish {
    if (skirmish.players?.blind !== true) return skirmish;
    const { blind: _blind, ...players } = skirmish.players;
    return { ...skirmish, players };
}

/** The sides swapped and the turn passed, waiting on the other player: each keeps its own cards and module kinds. */
function swapped(skirmish: Skirmish, players: Players): Skirmish {
    const {
        ways: _ways,
        headed: _headed,
        losing: _losing,
        streak: _streak,
        canEvolve: _canEvolve,
        hand: _hand,
        picked: _picked,
        cards,
        enemyCards,
        tech,
        enemyTech,
        ...rest
    } = skirmish;
    const { won: _won, ...kept } = rest;
    return {
        ...kept,
        player: skirmish.enemy,
        enemy: skirmish.player,
        ...(enemyCards === undefined ? {} : { cards: enemyCards }),
        ...(cards === undefined ? {} : { enemyCards: cards }),
        ...(enemyTech === undefined ? {} : { tech: enemyTech }),
        ...(tech === undefined ? {} : { enemyTech: tech }),
        tries: 0,
        players: {
            names: players.names,
            turn: players.turn === 0 ? 1 : 0,
            waiting: true,
            ...(players.stay === undefined ? {} : { stay: players.stay }),
            ...(players.placedAt === undefined ? {} : { placedAt: players.placedAt }),
        },
    };
}

/** The turn taken up by the player it was passed to. */
export function takeTurn(skirmish: Skirmish): Skirmish {
    return skirmish.players?.waiting === true ? { ...skirmish, players: { ...skirmish.players, waiting: false } } : skirmish;
}

/**
 * The name of the enemy's line: the skirmish's own, or for one begun before
 * lines had names, drawn from its first match's seed, or with no matches kept,
 * its round's. `withLine` keeps what is drawn, so it does not change.
 */
export function lineOf(skirmish: Skirmish, history: History): string {
    return skirmish.line ?? lineName(history.rows[0]?.seed ?? skirmish.seed);
}

/** The skirmish with its line named, drawn as `lineOf` draws it where it has none. */
export function withLine(skirmish: Skirmish, history: History): Skirmish {
    return skirmish.line === undefined ? { ...skirmish, line: lineOf(skirmish, history) } : skirmish;
}

/**
 * What every panel calls the enemy: its line's `version`th, as "Hesper III";
 * the latest where not given. Just the line's name where the history is not
 * this skirmish's from its start (lost, or a file without one), since its
 * count of versions starts again.
 */
export function enemyTitleOf(skirmish: Skirmish, history: History, version: number = history.enemyVersion): string {
    const opponent = opponentName(skirmish);
    if (opponent !== null) return opponent;
    const line = lineOf(skirmish, history);
    return history.rows.length === 0 && skirmish.round > 1 ? line : enemyTitle(line, version);
}

/** The module kinds the player may build with: what they started with and what their cards unlock; null for every kind. */
export function playerTech(skirmish: Skirmish): ShipModuleKind[] | null {
    if (skirmish.tech === undefined) return null;
    return joined(skirmish.tech, unlockedBy(skirmish.cards ?? []));
}

/**
 * The module kinds the enemy may build with: what its first fleet was built
 * of, its own cards' unlocks, and whatever the player has unlocked; null for
 * every kind.
 */
export function enemyTech(skirmish: Skirmish): ShipModuleKind[] | null {
    const player = playerTech(skirmish);
    if (player === null) return null;
    return joined(joined(skirmish.enemyTech ?? fleetKinds(skirmish.enemy), unlockedBy(skirmish.enemyCards ?? [])), player);
}

/**
 * What stops a fleet being priced or fought, short of its cost: an entry it
 * cannot place, or a design it flies that would not fly. Null if nothing.
 */
export function fleetFault(fleet: Fleet): string | null {
    const problem = fleetProblem(fleet) ?? hangarClashes(fleet)[0] ?? null;
    if (problem !== null) return problem;
    for (const name of new Set(expandFleet(fleet).map((ship) => ship.design))) {
        const design = blueprintProblem(fleetBlueprint(fleet, name));
        if (design !== null) return design;
    }
    return null;
}

/**
 * The player's limits before their cards: the skirmish's budget, ship count
 * and spread as set. Unlike the enemy's, none is raised to what the enemy
 * fields: the player builds their fleet after, to fit them.
 */
export function startLimits(skirmish: Skirmish): Limits {
    const settings = settingsOf(skirmish);
    return { budget: skirmish.budget, maxShips: settings.maxShips, ...coresOf(settings), radius: settings.radius };
}

/** The core limit settings set, as limits hold it: absent for none. */
function coresOf(settings: SkirmishSettings): { maxCores?: number } {
    return settings.maxCores > 0 ? { maxCores: settings.maxCores } : {};
}

/** The most cores any of `hulls` has. */
export function mostCores(hulls: readonly { readonly design: { readonly cores: readonly unknown[] } }[]): number {
    let most = 0;
    for (const hull of hulls) most = math.max(most, hull.design.cores.length);
    return most;
}

/** What the player's fleet is held to: the starting limits, moved by the cards they hold. */
export function playerLimits(skirmish: Skirmish): Limits {
    return withCards(startLimits(skirmish), skirmish.cards ?? []);
}

/** Limits raised where need be to what `fleet` already costs, fields and reaches. */
export function atLeast(limits: Limits, fleet: Fleet): Limits {
    const hulls = fleetHulls(fleet);
    const bill = fleetBill(hulls);
    return {
        budget: {
            metal: math.max(bill.metal, limits.budget.metal),
            fuel: math.max(bill.fuel, limits.budget.fuel),
            build: math.max(bill.build / robotsOf(limits), limits.budget.build),
        },
        maxShips: math.max(hulls.length, limits.maxShips),
        ...(limits.maxCores === undefined ? {} : { maxCores: math.max(mostCores(hulls), limits.maxCores) }),
        radius: math.max(fleetReach(hulls), limits.radius),
        robots: robotsOf(limits),
    };
}

/**
 * The designs of the player's fleet that its robots leave short of ready by
 * the battle, each named once; none for a fleet that cannot be laid out.
 */
export function unreadyDesigns(skirmish: Skirmish): string[] {
    let hulls;
    try {
        hulls = fleetHulls(skirmish.player);
    } catch {
        return [];
    }
    const [yard] = roundYards(skirmish);
    const short = unready(
        hulls.map((hull) => hull.design),
        yard,
    );
    return [...new Set(hulls.filter((_, i) => short[i]).map((hull) => hull.ship.design))];
}

/** How many robots build a side's fleet. */
export function robotsOf(limits: Limits): number {
    return limits.robots ?? 1;
}

/** What a side's fleet may cost, its build in robot-seconds: its robots build their number of times its build time. */
export function workLimit(limits: Limits): Budget {
    return { ...limits.budget, build: limits.budget.build * robotsOf(limits) };
}

/**
 * What the enemy is held to: the skirmish's budget, ship count and spread,
 * moved by its cards, and never less than what it already has.
 */
export function enemyLimits(skirmish: Skirmish): Limits {
    const settings = settingsOf(skirmish);
    const start = { budget: skirmish.budget, maxShips: settings.maxShips, ...coresOf(settings), radius: settings.radius };
    return atLeast(withCards(start, skirmish.enemyCards ?? []), skirmish.enemy);
}

/**
 * How the player's fleet breaks the skirmish's limit on ships, cores or
 * spread, or null if it does not.
 */
export function overLimit(skirmish: Skirmish): string | null {
    const tech = playerTech(skirmish);
    const locked = tech === null ? [] : lockedIn(skirmish.player, tech);
    if (locked.length > 0)
        return `${locked.length === 1 ? "a module" : "modules"} not unlocked: ${locked.map((k) => KIND_NAMES[k]).join(", ")}`;
    const { maxShips, maxCores, radius } = playerLimits(skirmish);
    const hulls = fleetHulls(skirmish.player);
    if (hulls.length > maxShips) return `${hulls.length} ships, more than the ${maxShips} allowed`;
    const cores = mostCores(hulls);
    if (maxCores !== undefined && cores > maxCores)
        return `a ship with ${cores} cores, more than the ${maxCores} allowed${maxCores === 1 ? "" : " a ship"}`;
    const reach = fleetReach(hulls);
    if (reach > radius) return `a spread of ${math.round(reach)} m, beyond the ${math.round(radius)} m allowed`;
    return null;
}

/**
 * Why the player cannot field `blueprint` yet, or null if they can: a module
 * not unlocked, or more cores than a ship may have. Its cost is left to the
 * fleet editor's budget, as a fleet may be cut down to fit.
 */
export function designLock(skirmish: Skirmish, blueprint: Blueprint): string | null {
    const tech = playerTech(skirmish);
    const locked = tech === null ? [] : blueprintKinds(blueprint).filter((kind) => !tech.includes(kind));
    if (locked.length > 0) return `needs ${locked.map((k) => KIND_NAMES[k]).join(", ")} unlocked`;
    const { maxCores } = playerLimits(skirmish);
    const cores = mostCoresOf(blueprint);
    if (maxCores !== undefined && cores > maxCores) return `${cores} cores, more than the ${maxCores} allowed a ship`;
    return null;
}

/** The most cores of any hull `blueprint` launches: its own, or a fighter's in its hangar. */
function mostCoresOf(blueprint: Blueprint): number {
    let most = expandBlueprint(blueprint).filter((m) => m.kind === "core").length;
    for (const craft of Object.values(blueprint.hangar ?? {})) most = math.max(most, mostCoresOf(craft));
    return most;
}

/**
 * Whether the player's fleet has a ship to fight with, every design flies, and
 * it is within budget and limits, with no card waiting to be picked.
 */
export function canFight(skirmish: Skirmish): boolean {
    return skirmish.players?.opening !== true && fleetReady(skirmish);
}

/** Whether the player's fleet could fight, were there anything to fight: every check `canFight` makes but the opening's. */
export function fleetReady(skirmish: Skirmish): boolean {
    const player = skirmish.player;
    return (
        skirmish.hand === undefined &&
        player.ships.length > 0 &&
        fleetFault(player) === null &&
        overLimit(skirmish) === null &&
        affords(workLimit(playerLimits(skirmish)), billOfFleet(player))
    );
}

/** The battle a round is: the player's fleet first, so it is blue. */
export function roundSetup(skirmish: Skirmish): BattleSetup {
    return roundBattle(skirmish.player, skirmish.enemy, skirmish.seed, settingsOf(skirmish), skirmish.seed, roundYards(skirmish));
}

/**
 * What builds each side before a round, the player's first: each side's
 * robots, in its build-time limit as the time before the battle. An enemy other
 * than the skirmish's own, as an answer found for it, is held to its cards.
 */
export function roundYards(skirmish: Skirmish, enemy: Fleet = skirmish.enemy, cards = skirmish.enemyCards ?? []): [Yard, Yard] {
    const start = startLimits(skirmish);
    const theirs = atLeast(withCards(start, cards), enemy);
    const mine = playerLimits(skirmish);
    return [
        { deadline: mine.budget.build, robots: robotsOf(mine) },
        { deadline: theirs.budget.build, robots: robotsOf(theirs) },
    ];
}

type Opening = Pick<
    SkirmishSettings,
    "gap" | "closingSpeed" | "crossingSpeed" | "gapSpread" | "closingSpread" | "crossingSpread" | "map" | "mapSpread"
>;

/** The map of the round on `seed`: its settings drawn from their spreads, from a generator of its own. */
export function roundMap(seed: number, settings: Pick<SkirmishSettings, "map" | "mapSpread">): MapSettings {
    return drawnMap(settings.map, settings.mapSpread, new Rng(seed ^ 0x6d6170));
}

/**
 * Two fleets as a round sets them out, on this seed, which also draws the gap
 * and speeds from their spreads. The map is the round's on `mapSeed`, which is
 * this seed's unless a search is fighting the round on another.
 */
export function roundBattle(
    player: Fleet,
    enemy: Fleet,
    seed: number,
    settings: Opening = DEFAULT_SKIRMISH_SETTINGS,
    mapSeed = seed,
    yards?: readonly [Yard, Yard],
): BattleSetup {
    // Always all three, in this order, so that widening one spread does not move the others.
    const draw = new Rng(seed ^ 0x5b4ead);
    const gap = settings.gap + settings.gapSpread * draw.nextRange(-1, 1);
    const closingSpeed = settings.closingSpeed + settings.closingSpread * draw.nextRange(-1, 1);
    const crossingSpeed = settings.crossingSpeed + settings.crossingSpread * draw.nextRange(-1, 1);
    const map = roundMap(mapSeed, settings);
    return {
        fleets: [player, enemy],
        range: roundRange(player, enemy, gap),
        closingSpeed,
        crossingSpeed,
        rotation: 0,
        seed,
        ...(hasAsteroids(map) ? { map, mapSeed } : {}),
        ...(yards === undefined ? {} : { yards }),
    };
}

/** How far apart a round sets out `player` and `enemy`, fleet to fleet, with `gap` of clear water between them, m. */
export function roundRange(player: Fleet, enemy: Fleet, gap: number): number {
    const reach = fleetReach(fleetHulls(player)) + fleetReach(fleetHulls(enemy));
    return math.max(MIN_RANGE, reach + math.max(0, gap));
}

/** The round won: the enemy is to answer it on a new seed, the next round's. */
export function won(skirmish: Skirmish): Skirmish {
    const { picked: _picked, streak: _streak, canEvolve: _canEvolve, ...rest } = seen(skirmish);
    const seed = new Rng(skirmish.seed).nextUint32();
    // Only the last round in a place picks the next.
    const ways = placeEnds(skirmish) ? offerDestinations(settingsOf(skirmish), seed) : [];
    return { ...rest, won: seed, ...(ways.length === 0 ? {} : { ways }) };
}

/** The next round to be fought where `id` says, one of those offered; the enemy's answer can then start. */
export function goTo(skirmish: Skirmish, id: string): Skirmish {
    const { ways, ...rest } = skirmish;
    const settings = skirmish.won === undefined ? null : arriveAt(settingsOf(skirmish), skirmish.won, id, skirmish.seed);
    if (ways === undefined || !ways.includes(id) || settings === null) return skirmish;
    return { ...rest, settings, headed: id };
}

/**
 * The same round, to be fought again. A loss with a fleet that has not lost
 * this round counts towards a hand of cards, drawn once enough have.
 */
export function lost(skirmish: Skirmish): Skirmish {
    const { picked: _picked, ...rest } = seen(skirmish);
    const id = fleetId(serialiseFleet(skirmish.player));
    const losing = skirmish.losing ?? [];
    const counts = !losing.includes(id);
    const streak = (skirmish.streak ?? 0) + (counts ? 1 : 0);
    const next: Skirmish = { ...rest, tries: skirmish.tries + 1, losing: counts ? [...losing, id] : losing, streak };
    const after = settingsOf(skirmish).cardAfter;
    if (after < 1 || streak < after || skirmish.hand !== undefined) return next;
    const tech = playerTech(skirmish);
    const hand = drawHand(handRng(skirmish), startLimits(skirmish), skirmish.cards ?? [], (card) =>
        tech === null ? card.unlocks === undefined : offerable(card, tech),
    );
    // Earned with the hand, even where the deck has none left to deal.
    return hand.length === 0 ? { ...next, canEvolve: true } : { ...next, streak: 0, hand, canEvolve: true };
}

/** How many different fleets have lost this round towards a hand of cards, and how many it takes; null with none to earn. */
export function cardProgress(skirmish: Skirmish): { readonly lost: number; readonly of: number } | null {
    const of = settingsOf(skirmish).cardAfter;
    return of < 1 || skirmish.hand !== undefined ? null : { lost: skirmish.streak ?? 0, of };
}

/** The draw for the player's next hand: from the round's seed and the cards held, so a reload draws the same. */
function handRng(skirmish: Skirmish): Rng {
    return new Rng((skirmish.seed ^ 0x63617264 ^ math.imul(skirmish.cards?.length ?? 0, 0x9e3779b9)) >>> 0);
}

/** The card of the hand the player picks, kept; the rest go back. */
export function pick(skirmish: Skirmish, id: string): Skirmish {
    if (!(skirmish.hand ?? []).includes(id) || cardById(id) === null) return skirmish;
    const { hand: _hand, ...rest } = skirmish;
    return { ...rest, cards: [...(skirmish.cards ?? []), id], picked: id };
}

/**
 * The next round, against the enemy's answer, on the seed it won on: a new
 * one each round, and one the player's fleet as it stands loses, so it must
 * change to win. The budget is the player's and does not follow the enemy.
 */
export function nextRound(skirmish: Skirmish, enemy: Fleet): Skirmish {
    const { won, ways: _ways, headed: _headed, losing: _losing, streak: _streak, canEvolve: _canEvolve, ...rest } = skirmish;
    return { ...rest, enemy, round: skirmish.round + 1, tries: 0, seed: won ?? skirmish.seed };
}

export function serialiseSkirmish(skirmish: Skirmish): Record<string, unknown> {
    return {
        formatVersion: SKIRMISH_FORMAT_VERSION,
        ...(skirmish.name === undefined ? {} : { name: skirmish.name }),
        round: skirmish.round,
        tries: skirmish.tries,
        seed: skirmish.seed,
        ...(skirmish.won === undefined ? {} : { won: skirmish.won }),
        ...(skirmish.ways === undefined ? {} : { ways: [...skirmish.ways] }),
        ...(skirmish.headed === undefined ? {} : { headed: skirmish.headed }),
        ...(skirmish.cards === undefined ? {} : { cards: [...skirmish.cards] }),
        ...(skirmish.enemyCards === undefined ? {} : { enemyCards: [...skirmish.enemyCards] }),
        ...(skirmish.line === undefined ? {} : { line: skirmish.line }),
        ...(skirmish.hand === undefined ? {} : { hand: [...skirmish.hand] }),
        ...(skirmish.streak === undefined ? {} : { streak: skirmish.streak }),
        ...(skirmish.losing === undefined ? {} : { losing: [...skirmish.losing] }),
        ...(skirmish.picked === undefined ? {} : { picked: skirmish.picked }),
        ...(skirmish.canEvolve === true ? { canEvolve: true } : {}),
        ...(skirmish.tech === undefined ? {} : { tech: [...skirmish.tech] }),
        ...(skirmish.enemyTech === undefined ? {} : { enemyTech: [...skirmish.enemyTech] }),
        ...(skirmish.players === undefined ? {} : { players: { ...skirmish.players, names: [...skirmish.players.names] } }),
        budget: { ...skirmish.budget },
        enemy: serialiseFleet(skirmish.enemy),
        player: serialiseFleet(skirmish.player),
        ...(skirmish.settings === undefined ? {} : { settings: { ...skirmish.settings, breeding: { ...skirmish.settings.breeding } } }),
    };
}

/** Settings as a file holds them, every number checked; what it leaves out is the default. */
export function parseSkirmishSettings(value: unknown): SkirmishSettings {
    const fail = (problem: string): never => {
        throw new Error(`Invalid skirmish settings — ${problem}`);
    };
    if (typeof value !== "object" || value === null || Array.isArray(value)) fail("they must be an object");
    const file = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(DEFAULT_SKIRMISH_SETTINGS) as (keyof SkirmishSettings)[]) {
        if (key === "breeding" || key === "map" || key === "mapSpread" || key === "stockShips") continue;
        const n = file[key];
        if (n === undefined) continue;
        // Speeds may be negative; nothing else may.
        const signed = key === "closingSpeed" || key === "crossingSpeed";
        if (typeof n !== "number" || !Number.isFinite(n) || (!signed && n < 0))
            fail(`${key} must be a number${signed ? "" : " of at least zero"}`);
        out[key] = n;
    }
    const breeding: Record<string, number> = {};
    const raw = file["breeding"];
    if (raw !== undefined) {
        if (typeof raw !== "object" || raw === null || Array.isArray(raw)) fail("breeding must be an object");
        for (const [name, n] of Object.entries(raw as Record<string, unknown>)) {
            if (typeof n !== "number" || !Number.isFinite(n) || n < 0) fail(`breeding.${name} must be a number of at least zero`);
            breeding[name] = n as number;
        }
    }
    const lighting = file["lighting"];
    if (lighting !== undefined) {
        const keys: (keyof Lighting)[] = ["from", "slant", "hue", "tint", "brightness", "ambient", "ambientHue", "ambientTint"];
        if (typeof lighting !== "object" || lighting === null || Array.isArray(lighting)) fail("lighting must be an object");
        const raw = lighting as Record<string, unknown>;
        for (const key of keys) {
            const n = raw[key];
            if (typeof n !== "number" || !Number.isFinite(n)) fail(`lighting.${key} must be a number`);
        }
        out["lighting"] = Object.fromEntries(keys.map((key) => [key, raw[key]]));
    }
    const map: Record<string, MapSettings> = {};
    for (const key of ["map", "mapSpread"] as const) {
        if (file[key] === undefined) continue;
        // Drawn from for each round, so a count may be partial: 7.5 ± 2.5 minors is 5 to 10.
        const problem = mapProblem(file[key], key, false);
        if (problem !== null) fail(problem);
        map[key] = { ...(file[key] as MapSettings) };
    }
    const stock = file["stockShips"];
    if (stock !== undefined) {
        if (typeof stock !== "boolean") fail("stockShips must be true or false");
        out["stockShips"] = stock;
    }
    return { ...DEFAULT_SKIRMISH_SETTINGS, ...out, breeding, ...map };
}

export function parseSkirmish(value: unknown): Skirmish {
    const fail = (problem: string): never => {
        throw new Error(`Invalid skirmish — ${problem}`);
    };
    if (typeof value !== "object" || value === null || Array.isArray(value)) fail("it must be an object");
    const file = value as Record<string, unknown>;
    if (file["formatVersion"] !== SKIRMISH_FORMAT_VERSION) {
        fail(`formatVersion must be ${SKIRMISH_FORMAT_VERSION}, got ${JSON.stringify(file["formatVersion"])}`);
    }
    const whole = (key: string, least: number): number => {
        const n = file[key];
        if (typeof n !== "number" || !Number.isInteger(n) || n < least) fail(`${key} must be a whole number of at least ${least}`);
        return n as number;
    };
    const budget = file["budget"];
    if (typeof budget !== "object" || budget === null) fail("budget must be an object");
    const amount = (key: keyof Budget): number => {
        const n = (budget as Record<string, unknown>)[key];
        if (typeof n !== "number" || !(n >= 0)) fail(`budget.${key} must be a number of at least zero`);
        return n as number;
    };
    // An empty fleet is how a player starts building one, which a fleet file does not allow.
    const fleet = (key: string): Fleet => {
        const raw = file[key] as Record<string, unknown> | undefined;
        if (raw !== undefined && Array.isArray(raw["ships"]) && raw["ships"].length === 0) {
            return { name: typeof raw["name"] === "string" ? raw["name"] : "My fleet", designs: {}, ships: [] };
        }
        let parsed: Fleet;
        try {
            parsed = parseFleet(raw);
        } catch (error) {
            return fail(`${key}: ${(error as Error).message}`);
        }
        // Rules tighten after a fleet is saved; most of a ship beats a skirmish that cannot be opened.
        return repairFleet(parsed).fleet;
    };
    const wonSeed = file["won"] === undefined ? undefined : whole("won", 0);
    // Cards the deck has, by id; a skirmish from before cards, which kept a budget multiplier instead, holds none.
    const ids = (key: string, known: boolean): string[] | undefined => {
        const raw = file[key];
        if (raw === undefined) return undefined;
        if (!Array.isArray(raw) || raw.some((id) => typeof id !== "string" || (known && cardById(id) === null)))
            fail(`${key} must be a list of ${known ? "cards the deck has" : "ids"}`);
        return [...(raw as string[])];
    };
    const cards = ids("cards", true);
    const enemyCards = ids("enemyCards", true);
    const hand = ids("hand", true);
    const losing = ids("losing", false);
    // Ways since retired ("dark", "bright") are dropped rather than refused, so a skirmish saved with one still opens.
    const offered = ids("ways", false)?.filter((id) => destinationById(id) !== null);
    const ways = offered === undefined || offered.length === 0 ? undefined : offered;
    const raw = file["headed"];
    if (raw !== undefined && typeof raw !== "string") fail("headed must be a destination");
    const headed = typeof raw === "string" && destinationById(raw) !== null ? raw : undefined;
    const streak = file["streak"] === undefined ? undefined : whole("streak", 0);
    const picked = file["picked"];
    if (picked !== undefined && (typeof picked !== "string" || cardById(picked) === null)) fail("picked must be a card the deck has");
    const name = file["name"];
    if (name !== undefined && typeof name !== "string") fail("name must be text");
    const line = file["line"];
    if (line !== undefined && typeof line !== "string") fail("line must be text");
    const canEvolve = file["canEvolve"];
    if (canEvolve !== undefined && typeof canEvolve !== "boolean") fail("canEvolve must be true or false");
    const kinds = (key: string): ShipModuleKind[] | undefined => {
        const raw = file[key];
        if (raw === undefined) return undefined;
        if (!Array.isArray(raw) || raw.some((kind) => typeof kind !== "string" || !isTech(kind)))
            fail(`${key} must be a list of module kinds`);
        return [...(raw as ShipModuleKind[])];
    };
    const tech = kinds("tech");
    const enemyTech = kinds("enemyTech");
    const players = file["players"] === undefined ? undefined : playersIn(file["players"]);
    return {
        ...(typeof name === "string" && name.trim() !== "" ? { name: name.trim() } : {}),
        ...(wonSeed === undefined ? {} : { won: wonSeed }),
        ...(wonSeed === undefined || ways === undefined ? {} : { ways }),
        ...(wonSeed === undefined || typeof headed !== "string" ? {} : { headed }),
        ...(cards === undefined ? {} : { cards }),
        ...(enemyCards === undefined ? {} : { enemyCards }),
        ...(typeof line === "string" && line.trim() !== "" ? { line: line.trim() } : {}),
        ...(hand === undefined ? {} : { hand }),
        ...(streak === undefined ? {} : { streak }),
        ...(losing === undefined ? {} : { losing }),
        ...(typeof picked === "string" ? { picked } : {}),
        ...(canEvolve === true ? { canEvolve } : {}),
        ...(tech === undefined ? {} : { tech }),
        ...(enemyTech === undefined ? {} : { enemyTech }),
        ...(players === undefined ? {} : { players }),
        round: whole("round", 1),
        tries: whole("tries", 0),
        seed: whole("seed", 0),
        budget: { metal: amount("metal"), fuel: amount("fuel"), build: amount("build") },
        enemy: fleet("enemy"),
        player: fleet("player"),
        ...(file["settings"] === undefined ? {} : { settings: settingsIn(file["settings"]) }),
    };
    function playersIn(raw: unknown): Players {
        if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return fail("players must be an object");
        const { names, turn, waiting, opening, blind, stay, placedAt, chose } = raw as Record<string, unknown>;
        if (!Array.isArray(names) || names.length !== 2 || names.some((n) => typeof n !== "string" || n.trim() === ""))
            fail("players.names must be two names");
        if (!distinctNames((names as string[])[0]!, (names as string[])[1]!)) fail("players.names must be two different names");
        if (turn !== 0 && turn !== 1) fail("players.turn must be 0 or 1");
        if (typeof waiting !== "boolean") fail("players.waiting must be true or false");
        if (opening !== undefined && typeof opening !== "boolean") fail("players.opening must be true or false");
        if (blind !== undefined && typeof blind !== "boolean") fail("players.blind must be true or false");
        if (stay !== undefined && (!Number.isInteger(stay) || (stay as number) < 1 || (stay as number) % 2 === 0))
            fail("players.stay must be an odd whole number");
        if (placedAt !== undefined && (!Number.isInteger(placedAt) || (placedAt as number) < 1))
            fail("players.placedAt must be a round number");
        if (chose !== undefined && (typeof chose !== "string" || destinationById(chose) === null))
            fail("players.chose must be a destination");
        const [first, second] = names as string[];
        return {
            names: [first!.trim(), second!.trim()],
            turn: turn as 0 | 1,
            waiting: waiting as boolean,
            ...(opening === true ? { opening } : {}),
            ...(blind === true ? { blind } : {}),
            ...(stay === undefined || stay === 1 ? {} : { stay: stay as number }),
            ...(placedAt === undefined ? {} : { placedAt: placedAt as number }),
            ...(chose === undefined ? {} : { chose: chose as string }),
        };
    }
    function settingsIn(raw: unknown): SkirmishSettings {
        try {
            // Settings saved before answers had a margin, or ships a core limit, go on without one; before stock ships were a setting, with them.
            const settings = parseSkirmishSettings(raw);
            const saved = raw as Record<string, unknown>;
            return {
                ...settings,
                ...(saved["answerMargin"] === undefined ? { answerMargin: 0 } : {}),
                ...(saved["maxCores"] === undefined ? { maxCores: 0 } : {}),
                ...(saved["stockShips"] === undefined ? { stockShips: true } : {}),
            };
        } catch (error) {
            return fail(`settings: ${(error as Error).message}`);
        }
    }
}

/** What a skirmish's exported file is called: its name, or "skirmish", the round it is on, and in a two-player one whose turn it is. */
export function skirmishFileName(skirmish: Skirmish | null): string {
    const safe = (text: string): string => text.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "");
    const name = safe(skirmish?.name ?? "skirmish") || "skirmish";
    const whose = skirmish?.players === undefined ? "" : safe(playerName(skirmish));
    return `${skirmish === null ? name : `${name}-round-${skirmish.round}${whose === "" ? "" : `-${whose}`}`}.skirmish.json`;
}

/** Where a page keeps the skirmish in progress, so it can be picked up again. */
export const SKIRMISH_STORAGE_KEY = "scs2d.skirmish";
