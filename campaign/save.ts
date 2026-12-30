import { min } from "../sim/math.js";
import { BattleFileError, formOf, readBattle, writeBattle, type BattleForm } from "../scenarios/battleFile.js";
import { readLog, writeLog, type Logged } from "../scenarios/commands.js";
import type { Resumed } from "../scenarios/rewind.js";
import type { Battle } from "../scenarios/types.js";
import { cloneBattle } from "../scenarios/clone.js";
import type { SceneStep, ScenePlay } from "./scene.js";

/**
 * The campaign as it is saved (campaign/campaign.allium): the start of each
 * step begun in the scene being played, where the player is now, and the
 * orders they have given, so that it can still be wound back once loaded.
 */
export interface SavedCampaign {
    /** Which game wrote it. Another may play the same orders out differently. */
    readonly game: string;
    readonly scene: string;
    /** The scene's steps by name, as that game had them. */
    readonly steps: readonly string[];
    /** The scene's start, then that of each step begun, oldest first. */
    readonly begun: readonly SavedBattle[];
    readonly now: SavedBattle;
    /** The orders given, as `writeLog` has them. */
    readonly orders: unknown;
}

export interface SavedBattle {
    /** Steps the battle had taken. */
    readonly at: number;
    readonly battle: Uint8Array;
}

/** What is there to be saved: a scene as its view has it. */
export interface Playing {
    readonly start: Battle;
    /** The battle at the start of each step begun. */
    readonly begun: readonly { readonly step: number; readonly battle: Battle }[];
    readonly at: number;
    readonly battle: Battle;
    readonly orders: readonly Logged[];
}

/** A scene to save and load, by its name. */
export interface Saveable {
    readonly name: string;
    readonly steps: readonly Pick<SceneStep, "name" | "was">[];
    /** A new play of it. */
    readonly start: () => ScenePlay;
}

/** What a saved scene is played on from. */
export interface Loaded {
    readonly play: ScenePlay;
    readonly from: Resumed;
    readonly orders: readonly Logged[];
}

/** Writes one scene out and reads it back. */
export class SceneSaver {
    private readonly form: BattleForm;
    /** Starts already written, which never change. */
    private readonly written = new WeakMap<Battle, Promise<Uint8Array>>();

    constructor(
        private readonly scene: Saveable,
        private readonly game: string,
    ) {
        this.form = formOf(scene.start());
    }

    /** Everything is read before this returns, so the scene may play on at once. */
    async write({ start, begun, at, battle, orders }: Playing): Promise<SavedCampaign> {
        const now = writeBattle(battle, this.form);
        const log = writeLog(orders);
        const starts = [{ step: 0, battle: start }, ...begun].map((each) => ({ at: each.step, battle: this.once(each.battle) }));
        return {
            game: this.game,
            scene: this.scene.name,
            steps: this.scene.steps.map(({ name }) => name),
            begun: await Promise.all(starts.map(async (each) => ({ at: each.at, battle: await each.battle }))),
            now: { at, battle: await now },
            orders: log,
        };
    }

    private once(battle: Battle): Promise<Uint8Array> {
        let file = this.written.get(battle);
        if (file === undefined) this.written.set(battle, (file = writeBattle(battle, this.form)));
        return file;
    }

    /**
     * Throws a `BattleFileError` where this game can no longer play it. The
     * start of a step there no longer is cannot be gone back to.
     */
    async read(saved: SavedCampaign): Promise<Loaded> {
        if (saved.scene !== this.scene.name) throw new BattleFileError(`there is no scene called ${saved.scene}`);
        const same = saved.game === this.game;
        const now = await this.battle(saved, saved.now);
        if (now === "past") throw new BattleFileError("this game has none of the steps it was at, or any after");
        if (!now.isSameStep) now.play.begin();
        const kept: { step: number; battle: Battle }[] = [];
        for (const each of saved.begun) {
            // What came after is no longer what would, without the orders. What came before is kept even once
            // wound back past, as the way to where the player was.
            if (!same && each.at > saved.now.at) continue;
            const begun = await this.battle(saved, each);
            if (begun === "past" || (each.at > 0 && !begun.isSameStep)) continue;
            if (!begun.isSameStep) begun.play.begin();
            kept.push({ step: each.at, battle: begun.play });
        }
        if (kept[0]?.step !== 0) throw new BattleFileError("the scene's start is missing");
        const last = kept.filter(({ step }) => step <= saved.now.at).at(-1)!;
        const { play, at } = now.isReplaced
            ? { play: cloneBattle(last.battle) as ScenePlay, at: last.step }
            : { play: now.play, at: saved.now.at };
        const { orders, designs } = saved.orders as { orders: unknown; designs?: unknown };
        // Another game may play a battle out differently, and orders given to one may not fit the other.
        return { play, from: { at, kept }, orders: same ? readLog(orders, designs) : [] };
    }

    /** `battle`, at the step it was or if that has gone the next there is, and whether that took its place; "past" where there is none. */
    private async battle(
        { steps }: SavedCampaign,
        { battle }: SavedBattle,
    ): Promise<{ readonly play: ScenePlay; readonly isSameStep: boolean; readonly isReplaced: boolean } | "past"> {
        const play = (await readBattle(battle, this.form)) as ScenePlay;
        const names = this.scene.steps.map(({ name }) => name);
        const stepOf = (name: string): number => this.scene.steps.findIndex((step) => step.name === name || step.was === name);
        // Played to its end, and that is still its end; where it now goes further, it is played on from its last.
        const isOver = play.playing >= steps.length && [-1, names.length - 1].includes(stepOf(steps.at(-1)!));
        const left = steps.slice(min(play.playing, steps.length - 1)).map(stepOf);
        const playing = isOver ? names.length : left.find((step) => step >= 0);
        if (playing === undefined) return "past";
        let before = 0;
        const finished = names.slice(0, playing).map((name) => (before = play.finished[steps.indexOf(name)] ?? before));
        const isSameStep = isOver || names[playing] === steps[play.playing];
        const isReplaced = !isOver && this.scene.steps[playing]!.was === steps[min(play.playing, steps.length - 1)];
        return { play: Object.assign(play, { playing, finished }), isSameStep, isReplaced };
    }
}
