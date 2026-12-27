import type { SavedCampaign } from "~/campaign/save";
import { NowhereToKeep, type Keep } from "./keep";
import type { Tabs } from "./tabs";

/** How long the tab that has the campaign is given to save it and let go, ms: in the background on a slow machine it can take seconds. */
const SAVES_IN = 20_000;

/** A page with the campaign open, and what it is told. */
export interface Holder {
    /** Save now, as another tab is taking over: what there is to save, or null for nothing new. */
    readonly lastSave: () => Promise<SavedCampaign> | null;
    readonly onSetAside: () => void;
    /** Whether saving is working: told of every failure, and when it works again. */
    readonly onSaving: (works: boolean) => void;
}

/** A holder's turn with the campaign. */
interface Turn {
    readonly holder: Holder;
    /** When it asked for it, which sorts after any that asked before. */
    readonly when: string;
    /** Set once it has the campaign. */
    letGo: (() => void) | null;
    /** Whether another tab has asked for it, or taken it. */
    isOver: boolean;
    isLost: boolean;
    isSaving: boolean;
    /** Whether there is nowhere to read one from, so that saving, were it to work later, might write over one unseen. */
    isUnkept: boolean;
}

/**
 * The one campaign in progress, and which tab has it. The newest tab to open
 * it takes over: the one that had it saves, lets go, and is told so. A tab
 * reads and writes only while it has the campaign, so neither undoes the other.
 */
export class CampaignStore {
    private turn: Turn | null = null;
    private askedToLast = false;
    /** The latest any tab is known to have asked, by `now`. */
    private latest = "";
    /** Everything done to what is kept, one at a time and in order. */
    private queue: Promise<unknown> = Promise.resolve();

    constructor(
        private readonly keep: Keep,
        private readonly tabs: Tabs,
    ) {
        tabs.onAsked((when) => {
            if (when > this.latest) this.latest = when;
            if (this.turn === null) return;
            if (when > this.turn.when) this.setAside(this.turn);
            // Asked before this tab was, it gives way in its turn, rather than wait.
            else tabs.ask(this.turn.when);
        });
    }

    /** What is kept, once anything being saved has been: null for none, and an error where it could not be read, as there may be one. */
    load(): Promise<SavedCampaign | null> {
        return this.inTurn(() => this.keep.load());
    }

    /**
     * Take the campaign for `holder`, from any other tab that has it, and
     * return what is kept; or "aside" if by then it has gone elsewhere. Where
     * the browser keeps nothing it is null, and the campaign plays on unsaved.
     */
    async open(holder: Holder): Promise<SavedCampaign | null | "aside"> {
        const turn: Turn = { holder, when: this.now(), letGo: null, isOver: false, isLost: false, isSaving: true, isUnkept: false };
        this.turn = turn;
        const letGo = await this.take(turn.when, {
            onLost: () => {
                turn.isLost = true;
                this.setAside(turn);
            },
            isOver: () => turn.isOver,
        });
        if (turn.isOver) {
            letGo();
            return "aside";
        }
        turn.letGo = letGo;
        try {
            const kept = await this.load();
            // It may have been asked for while that was read.
            return turn.isOver ? "aside" : kept;
        } catch (error) {
            if (turn.isOver) return "aside";
            if (!(error instanceof NowhereToKeep)) throw error;
            turn.isUnkept = true;
            turn.isSaving = false;
            holder.onSaving(false);
            return null;
        }
    }

    /** Let go of it, its page having been left, once what it was saving has been. */
    close(holder: Holder): void {
        const turn = this.turn;
        if (turn?.holder !== holder) return;
        this.turn = null;
        this.end(turn);
    }

    save(holder: Holder, campaign: Promise<SavedCampaign>): Promise<void> {
        const turn = this.turn;
        return turn?.holder === holder ? this.saveFor(turn, campaign) : Promise.resolve();
    }

    /** Throw away what is kept, and what another tab has of it. */
    clear(): Promise<void> {
        return this.change(() => this.keep.clear().catch(() => undefined));
    }

    /** Keep `campaign` in place of what there is. Fails where the browser refuses it. */
    replace(campaign: SavedCampaign): Promise<void> {
        return this.change(() => this.keep.save(campaign));
    }

    /**
     * Now, as text that sorts by when it is: after any other tab is known to
     * have asked, though the clock has been put back since, and of the same
     * moment by chance between two tabs.
     */
    private now(): string {
        const [time = 0, count = 0] = this.latest.split(" ").map(Number);
        const moment = Math.max(Date.now(), time);
        this.latest = [moment, moment === time ? count + 1 : 0].map((n) => String(n).padStart(16, "0")).join(" ") + ` ${Math.random()}`;
        return this.latest;
    }

    /** Do `act` with the campaign in this tab's hands. */
    private async change(act: () => Promise<void>): Promise<void> {
        if (this.turn !== null && this.turn.letGo !== null) return this.inTurn(act);
        const letGo = await this.take(this.now(), { onLost: () => undefined, isOver: () => false });
        try {
            await this.inTurn(act);
        } finally {
            letGo();
        }
    }

    private async take(when: string, turn: { readonly onLost: () => void; readonly isOver: () => boolean }): Promise<() => void> {
        const force = new AbortController();
        // Given up meanwhile to a newer tab, it is not taken from that one.
        const timer = setTimeout(() => turn.isOver() || force.abort(), SAVES_IN);
        const taking = this.tabs.take(turn.onLost, force.signal);
        this.tabs.ask(when);
        try {
            return await taking;
        } finally {
            clearTimeout(timer);
        }
    }

    private saveFor(turn: Turn, campaign: Promise<SavedCampaign>): Promise<void> {
        return this.inTurn(async () => {
            let works = true;
            try {
                const written = await campaign;
                // Taken from it meanwhile, it would write over what the other tab has gone on to do.
                if (turn.isLost || turn.isUnkept) return;
                await this.keep.save(written);
                this.askToLast();
            } catch (error) {
                console.error("The campaign could not be saved.", error);
                works = false;
            }
            if (works && turn.isSaving) return;
            turn.isSaving = works;
            turn.holder.onSaving(works);
        });
    }

    private setAside(turn: Turn): void {
        if (turn.isOver) return;
        if (this.turn === turn) this.turn = null;
        const last = turn.isLost || turn.letGo === null ? null : turn.holder.lastSave();
        turn.holder.onSetAside();
        if (last !== null) void this.saveFor(turn, last);
        this.end(turn);
    }

    private end(turn: Turn): void {
        turn.isOver = true;
        const { letGo } = turn;
        if (letGo !== null) void this.inTurn(() => Promise.resolve(letGo()));
    }

    private inTurn<T>(act: () => Promise<T>): Promise<T> {
        const done = this.queue.then(act);
        this.queue = done.catch(() => undefined);
        return done;
    }

    /** Ask the browser, the first time there is something to lose, not to clear it to make room. */
    private askToLast(): void {
        if (this.askedToLast) return;
        this.askedToLast = true;
        void navigator.storage?.persist?.().catch(() => undefined);
    }
}
