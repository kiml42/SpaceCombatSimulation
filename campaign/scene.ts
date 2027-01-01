import {
    capture,
    type Fetch,
    isCompanionCore,
    NEUTRAL_TEAM,
    NO_TARGET,
    Snapshot,
    type Blueprint,
    type ShipModuleKind,
    type ShipView,
} from "../sim/index.js";
import { circlingOf, handlingOf, isStuck, type Circling, type Handling } from "./handling.js";
import { canFight } from "./ship.js";
import { give, type Command } from "../scenarios/commands.js";
import type { Battle } from "../scenarios/types.js";

/**
 * A scene of the campaign: a battle, and the steps its story goes through.
 *
 * What ends a step is read from a snapshot, and what a step does goes in as
 * commands, so a scene touches a battle only as a player's screen could. The
 * same seed and the same commands play the same scene.
 */
export interface Scene {
    /** The player's ship, which arrivals are placed from. */
    readonly player: number;
    readonly start: (seed: number) => Battle;
    readonly steps: readonly SceneStep[];
    readonly calls?: readonly Call[];
    /** Said whatever step is being played, as a step's own are. */
    readonly hints?: readonly Hint[];
    /** Said as a hint is when the player's ship crashes into anything it was not ramming, until step `until`. */
    readonly crash?: { readonly says: string; readonly until: string };
    /** Said in turn while the player's ship goes round and round and the companion has nothing to do, from step `from` until step `until`. */
    readonly circling?: { readonly says: readonly string[]; readonly from: string; readonly until: string };
    /** What can go badly wrong short of losing, for the page to say then that the player can go back: nobody in the story knows of that. */
    readonly mishaps?: readonly { readonly name: string; readonly when: (player: ShipView, seen: Snapshot) => boolean }[];
    /** The step its introduction ends at, by name: a player who has seen it may go straight there. */
    readonly introducedBy?: string;
    /** The step from which the player may redesign their ship, by name. */
    readonly redesignsFrom?: string;
    /** The kinds whose learning its own words tell of, so it is no news. */
    readonly tellsOf?: readonly ShipModuleKind[];
}

/** One of the lights on the player's core: its generator, the bars of its stores, and whether it has control. */
export type CoreLight = "generator" | "battery" | "fuel" | "metal" | "control";

export interface SceneStep {
    readonly name: string;
    /** The step it took the place of, by name, which one saved there goes on from this. */
    readonly was?: string;
    /** Whether the story goes a way that leaves this step out, asked as it would begin. `went` is whether it has been through the step so named. */
    readonly skips?: (player: ShipView, seen: Snapshot, went: (name: string) => boolean) => boolean;
    /** What the companion says as it begins, a line at a time: a player reads each before the battle goes on. */
    readonly says?: readonly string[];
    /** Whether the battle goes on while that is read, for a step the player reads on from (`goal`) with nothing in it to miss. */
    readonly runsOn?: true;
    /** What it says of how the player is getting on, each time that changes, the battle going on; nothing where it has nothing to add. */
    readonly remarks?: (player: ShipView, seen: Snapshot, spent: number, handling?: Handling | null) => string | undefined;
    /** Whether a remark is made again when what it is about has passed and come back, rather than once. */
    readonly remarksAgain?: true;
    /** Whether how the player's ship handles is watched through it, for what is asked and said of that. */
    readonly watchesHandling?: true;
    /** Nudges for a player who is stuck, each said once at most. */
    readonly hints?: readonly Hint[];
    /** What the player is asked to do, kept in view until the step is over. */
    readonly asks?: string;
    /** What comes up over and over, `n` counting from 0, until the player does anything at all: that reads on, for a step it ends. */
    readonly repeats?: (n: number) => string;
    /** The kinds the player is to do without from here on, so that learning one after all is news, whatever `Scene.tellsOf` says. */
    readonly givesUpOn?: readonly ShipModuleKind[];
    /** How far from their ship the player sees, m: 0 for nothing at all, and everything where not given. The battle itself knows nothing of it. */
    readonly sight?: number;
    /** Which of their core's lights the player sees, even with nothing else in sight: all where not given. Of the view alone too. */
    readonly lights?: readonly CoreLight[];
    /** Ships it is about, by the simulation's index, to keep in view beside the player's and point out. */
    readonly shows?: (seen: Snapshot) => readonly number[];
    readonly arrives?: readonly Arrival[];
    /** Whether building or stripping is the companion's job in it, done ahead of anything else and under fire. */
    readonly job?: true;
    /** What the companion leaps across to a wreck for, its job in it. */
    readonly fetch?: Fetch;
    /** What else happens as it begins, once who arrives is there. */
    readonly begins?: Orders;
    /** What else happens while it is played, asked each time the battle is looked at: nothing, most of the time. */
    readonly keeps?: Orders;
    readonly goal: Goal;
}

/** Said whatever step is being played, each time `when` comes true: the battle is held for it as for a step's own words. */
export interface Call {
    readonly when: (player: ShipView, seen: Snapshot) => boolean;
    readonly says: readonly string[];
}

/** Said `after` seconds of the step while `when` holds, the battle going on: it should nudge or warn, and never give the answer. */
export interface Hint {
    readonly after: number;
    readonly when: (player: ShipView, seen: Snapshot, spent: number, handling?: Handling | null) => boolean;
    readonly says: string;
}

/**
 * What ends a step: something true of the battle while the player's ship is
 * in it, `spent` seconds after the step began, or the player reading on (the `readOn` command).
 */
export type Goal = ((player: ShipView, seen: Snapshot, spent: number, handling?: Handling | null) => boolean) | "readOn";

export type Orders = (player: ShipView, seen: Snapshot) => readonly Command[];

/** A ship that comes in `x`, `y` metres from the player's, moving as it does, as a fight leaves the player anywhere. */
export interface Arrival {
    readonly blueprint: Blueprint;
    readonly team: number;
    readonly x: number;
    readonly y: number;
    readonly angle: number;
}

/** A player's part, for a scene playing itself: the orders given as each step begins, by its name. */
export type Script = Readonly<Record<string, Orders>>;

/** A scene being played. Plain data, so that a copy of the battle plays on by itself. */
export interface ScenePlay extends Battle {
    /** The step being played, by its place in the scene's, or their number once it is over. */
    playing: number;
    /** When each step reached so far was finished, in steps of the battle. */
    readonly finished: number[];
    /** Steps the battle has run. */
    ran: number;
    /** Whether the player has read on since the step began. */
    readOn: boolean;
    skipping: boolean;
    /** What the player lost first, for good: a core at nothing may yet be patched, but not to fly again. */
    lost: Loss | null;
    /** Steps in a row the player's ship has been out of control with an enemy able to fight still about. */
    down: number;
    /** Whether a scene playing itself has sent the player's ship for a companion off it. */
    recovering: boolean;
    /** How the player's ship has handled in a step that watches it, once looked at. */
    handling: Handling | null;
    /** How long it has been going round and round, if it has. */
    circling: Circling | null;
    /** How many times the companion has spoken of that. */
    tellings: number;
    /** When the player's ship last crashed into something it was not ramming, in steps of the battle. */
    crashedAt: number | null;
    /** Do what the step being played does as it begins: called as it is reached, and for one a save did not have. */
    begin(): void;
}

/** How long the step being played has gone on, s: of the battle, so not while it is held. */
export const spentOn = ({ ran, finished, dt }: ScenePlay): number => (ran - (finished.at(-1) ?? 0)) * dt;

/** Whether step `i` was left out (`SceneStep.skips`): it was over as soon as the one before it. */
export const wasSkipped = ({ finished }: Pick<ScenePlay, "finished">, i: number): boolean =>
    i > 0 && finished[i] !== undefined && finished[i] === finished[i - 1];

/** The hints now due, `spent` seconds into `step`: the step's own before the scene's. */
export const hintsDue = (
    scene: Scene,
    step: SceneStep | undefined,
    player: ShipView,
    seen: Snapshot,
    spent: number,
    handling: Handling | null = null,
): readonly string[] =>
    [...(step?.hints ?? []), ...(scene.hints ?? [])]
        .filter(({ after, when }) => spent > after && when(player, seen, spent, handling))
        .map(({ says }) => says);

/** How long after a crash it is still worth a word, s. */
const CRASH_NEWS = 5;

/** What is to be said of a crash just had, if anything. */
export const crashNews = ({ crash, steps }: Scene, { crashedAt, ran, dt, playing }: ScenePlay): readonly string[] =>
    crash !== undefined &&
    crashedAt !== null &&
    (ran - crashedAt) * dt < CRASH_NEWS &&
    playing < steps.findIndex(({ name }) => name === crash.until)
        ? [crash.says]
        : [];

/** How long the companion leaves it between one word on the ship going round and round and the next, s. */
const TELL_EVERY = 60;

/** What is to be said of the player's ship going round and round, if it is. */
export const circlingNews = ({ circling }: Scene, play: ScenePlay): string | undefined => {
    const telling = play.circling?.telling ?? null;
    return telling === null ? undefined : circling?.says[telling % circling.says.length];
};

/** Bring `play.circling` up to date, and have the companion speak of it when it is time to. */
function watchCircling({ circling: spoken, steps }: Scene, play: ScenePlay, player: ShipView | undefined): void {
    const at = (name: string): number => steps.findIndex((step) => step.name === name);
    const isWatched = spoken !== undefined && play.playing >= at(spoken.from) && play.playing < at(spoken.until);
    const now = !isWatched || player === undefined ? null : circlingOf(play.circling, player, LOOK_EVERY * play.dt);
    play.circling = now;
    if (!isStuck(now) || (now.toldAt !== null && now.lasted - now.toldAt < TELL_EVERY)) return;
    // A step that judges how it handles has its own word on it first.
    const isJudged = now.toldAt === null && steps[play.playing]?.watchesHandling === true;
    play.circling = { ...now, toldAt: now.lasted, telling: isJudged ? null : play.tellings };
    if (!isJudged) play.tellings++;
}

/** Crashes so far that nothing in them meant. */
const crashesIn = ({ contactGrades }: Battle): number => contactGrades.crashes + contactGrades.crippledCrashes;

/** Whether body `b` touched anything in the last step. */
function touched({ collisions: { contacts } }: Battle, b: number): boolean {
    for (let k = 0; k < contacts.count; k++) if (contacts.a[k] === b || contacts.b[k] === b) return true;
    return false;
}

/** Steps of the battle between looks at it for a goal: a snapshot costs about as much as a step. */
const LOOK_EVERY = 6;
/**
 * Out of control for this long with an enemy still about, the player's ship is
 * beaten, seconds. The enemy stops firing at a ship that is out of control, so
 * neither its core nor the companion need ever go. The companion may get it
 * going again within a minute, and more slowly than that has only put off losing.
 */
export const BEATEN_AFTER = 60;

/** Ship `ship` as a snapshot shows it; undefined once it is gone. */
export const shipIn = (seen: Snapshot, ship: number): ShipView | undefined => {
    for (let i = 0; i < seen.shipCount; i++) if (seen.ships[i]!.ship === ship) return seen.ships[i];
    return undefined;
};

/** What was lost. */
export type Loss = "core" | "companion" | "ship";

/** Whether the player's ship is out of control with an enemy able to fight about. */
function isDown(player: ShipView | undefined, seen: Snapshot): boolean {
    if (player === undefined || player.hasControl) return false;
    for (let i = 0; i < seen.shipCount; i++) {
        const other = seen.ships[i]!;
        if (other.team !== player.team && other.team !== NEUTRAL_TEAM && canFight(other, player)) return true;
    }
    return false;
}

/** Which of the two that must never be lost the player has: their own core, destroyed or cut away, or the companion. */
export function lossOf(player: ShipView | undefined): Loss | null {
    // Holding a wreck, its cores are on the same hull.
    const core = player?.currentStructure.modules.findIndex((m) => isCompanionCore(m.spec)) ?? -1;
    if (player === undefined || !((player.integrity[core] ?? 0) > 0)) return "core";
    return player.bayRobots?.some((n) => n > 0) === true ? null : "companion";
}

/** Play `scene` from its first step. */
export function playScene(scene: Scene, seed: number, script: Script = {}): ScenePlay {
    // Filled before every reading, so copies of the battle can share it.
    const seen = new Snapshot();
    const look = ({ world, ships, projectiles, beams, wells, probe }: Battle): ShipView | undefined => {
        capture(seen, world, ships, projectiles, beams, wells, undefined, probe);
        return shipIn(seen, scene.player);
    };
    const met = (goal: Goal, play: ScenePlay): boolean => {
        if (goal === "readOn") return play.readOn && look(play) !== undefined;
        if (play.ran % LOOK_EVERY !== 0) return false;
        const player = look(play);
        return player !== undefined && goal(player, seen, spentOn(play), play.handling);
    };
    /** Go on to the next step the story takes in. */
    const goOn = (play: ScenePlay): void => {
        const went = (name: string): boolean => {
            const i = scene.steps.findIndex((step) => step.name === name);
            return i >= 0 && i < play.playing && !wasSkipped(play, i);
        };
        let skips: SceneStep["skips"];
        do {
            play.finished.push(play.ran);
            play.playing++;
            skips = scene.steps[play.playing]?.skips;
        } while (skips !== undefined && skips(look(play)!, seen, went));
    };
    const isScripted = Object.keys(script).length > 0;
    const begin = (play: ScenePlay): void => {
        const step = scene.steps[play.playing];
        play.readOn = false;
        play.handling = null;
        // Its orders may take the place of the one to fetch the companion, which is then given again.
        play.recovering = false;
        give(play, {
            kind: "job",
            ships: [scene.player],
            on: step?.job === true || step?.fetch !== undefined,
            ...(step?.fetch === undefined ? {} : { fetch: step.fetch }),
        });
        const orders = step === undefined ? undefined : script[step.name];
        if (step?.watchesHandling === true) {
            const player = look(play);
            // Before anything is done to it, to be judged against.
            if (player !== undefined) play.handling = handlingOf(null, player, 0);
        }
        if (step === undefined || (step.arrives ?? step.begins ?? orders) === undefined) return;
        const at = look(play);
        if (at === undefined) return;
        const { x, y, vx, vy } = at;
        for (const comes of step.arrives ?? []) give(play, { ...comes, kind: "spawn", x: x + comes.x, y: y + comes.y, vx, vy });
        for (const told of [step.begins, orders]) {
            const player = told === undefined ? undefined : look(play);
            if (player !== undefined) for (const command of told!(player, seen)) give(play, command);
        }
    };

    /** Playing itself, it goes for a companion thrown off its ship, then back to what it was told as the step began. */
    const fetchBack = (play: ScenePlay): void => {
        const player = isScripted ? look(play) : undefined;
        if (player === undefined) return;
        const at = player.leap?.at;
        if (at === "adrift" || at === "stranded") {
            if (play.recovering) return;
            play.recovering = true;
            const order = { kind: "recover", target: NO_TARGET } as const;
            give(play, { kind: "order", ships: [scene.player], order, append: false });
        } else if (play.recovering && player.leap === undefined) {
            play.recovering = false;
            for (const command of script[scene.steps[play.playing]!.name]?.(player, seen) ?? []) give(play, command);
        }
    };

    const battle = scene.start(seed);
    const advance = battle.step;
    const play: ScenePlay = Object.assign(battle, {
        playing: 0,
        finished: [],
        ran: 0,
        readOn: false,
        skipping: false,
        lost: null,
        down: 0,
        recovering: false,
        handling: null,
        circling: null,
        tellings: 0,
        crashedAt: null,
        begin(this: ScenePlay): void {
            begin(this);
        },
        // Through `this`, so a copy of the battle plays its own (`clone.ts`).
        step(this: ScenePlay): void {
            const crashes = crashesIn(this);
            // Before the step, as the crash may hook it into one with what it hit.
            const body = this.ships.isAlive(scene.player) ? this.world.bodies.indexOf(this.ships.body(scene.player)) : -1;
            advance.call(this);
            this.ran++;
            if (crashesIn(this) > crashes && touched(this, body)) this.crashedAt = this.ran;
            if (this.skipping) {
                this.skipping = false;
                const to = scene.steps.findIndex(({ name }) => name === scene.introducedBy);
                if (this.playing < to) {
                    while (this.playing < to) {
                        this.finished.push(this.ran);
                        this.playing++;
                    }
                    this.begin();
                    return;
                }
            }
            const step = scene.steps[this.playing];
            if (step !== undefined && this.lost === null && this.ran % LOOK_EVERY === 0) {
                const player = look(this);
                this.down = isDown(player, seen) ? this.down + LOOK_EVERY : 0;
                watchCircling(scene, this, player);
                if (step.watchesHandling === true && player !== undefined)
                    this.handling = handlingOf(this.handling, player, spentOn(this), this.circling);
                this.lost = lossOf(player) ?? (this.down * this.dt >= BEATEN_AFTER ? "ship" : null);
            }
            if (step !== undefined && this.lost === null && this.ran % LOOK_EVERY === 0) fetchBack(this);
            if (step?.keeps !== undefined && this.ran % LOOK_EVERY === 0) {
                const player = look(this);
                if (player !== undefined) for (const command of step.keeps(player, seen)) give(this, command);
            }
            if (step === undefined || !met(step.goal, this)) return;
            goOn(this);
            this.begin();
        },
    });
    play.begin();
    return play;
}

/** Whether learning to build `kind` is news at step `playing`, with `skipped` left out, rather than told of by the story. */
export const isNews = (scene: Scene, kind: ShipModuleKind, playing: number, skipped: readonly number[]): boolean =>
    scene.tellsOf?.includes(kind) !== true ||
    scene.steps.some(({ givesUpOn }, i) => i <= playing && givesUpOn?.includes(kind) === true && !skipped.includes(i));
