import { BattleFileError, formOf, readBattle, writeBattle, type BattleForm } from "../scenarios/battleFile.js";
import { readLog, writeLog, type Logged } from "../scenarios/commands.js";
import type { Resumed } from "../scenarios/rewind.js";
import type { Battle } from "../scenarios/types.js";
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
    readonly steps: readonly Pick<SceneStep, "name">[];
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

    /** Throws a `BattleFileError` where this game can no longer play it. */
    async read(saved: SavedCampaign): Promise<Loaded> {
        if (saved.scene !== this.scene.name) throw new BattleFileError(`there is no scene called ${saved.scene}`);
        const same = saved.game === this.game;
        const play = await this.battle(saved, saved.now);
        const kept: { step: number; battle: Battle }[] = [];
        for (const each of saved.begun) {
            // What came after is no longer what would, without the orders.
            if (!same && each.at > saved.now.at) continue;
            kept.push({ step: each.at, battle: await this.battle(saved, each) });
        }
        if (kept[0]?.step !== 0) throw new BattleFileError("the scene's start is missing");
        const { orders, designs } = saved.orders as { orders: unknown; designs?: unknown };
        // Another game may play a battle out differently, and orders given to one may not fit the other.
        return { play, from: { at: saved.now.at, kept }, orders: same ? readLog(orders, designs) : [] };
    }

    private async battle({ steps }: SavedCampaign, { battle }: SavedBattle): Promise<ScenePlay> {
        const play = (await readBattle(battle, this.form)) as ScenePlay;
        const names = this.scene.steps.map(({ name }) => name);
        // The step it was at, or the first after it that there still is.
        const left = steps.slice(play.playing).map((name) => names.indexOf(name));
        const playing = left.find((step) => step >= 0) ?? names.length;
        let before = 0;
        const finished = names.slice(0, playing).map((name) => (before = play.finished[steps.indexOf(name)] ?? before));
        return Object.assign(play, { playing, finished });
    }
}
