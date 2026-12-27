import type { SavedCampaign } from "~/campaign/save";
import type { Keep } from "./keep";
import type { Tabs } from "./tabs";

/** How long the tab that has the campaign is given to save it and let go, ms: in the background on a slow machine it can take seconds. */
const SAVES_IN = 20_000;

/** A page with the campaign open, and what it is told. */
export interface Holder {
    /** Save now, as another tab is taking over: what there is to save, or null for nothing new. */
    readonly lastSave: () => Promise<SavedCampaign> | null;
    readonly onSetAside: () => void;
    /** Whether saving is working, told each time it changes. */
    readonly onSaving: (works: boolean) => void;
}

/** A holder's turn with the campaign. */
interface Turn {
    readonly holder: Holder;
    /** Set once it has the campaign. */
    letGo: (() => void) | null;
    /** Whether another tab has asked for it, or taken it. */
    isOver: boolean;
    isLost: boolean;
    isSaving: boolean;
}

/**
 * The one campaign in progress, and which tab has it. The newest tab to open
 * it takes over: the one that had it saves, lets go, and is told so. A tab
 * reads and writes only while it has the campaign, so neither undoes the other.
 */
export class CampaignStore {
    private turn: Turn | null = null;
    private askedToLast = false;
    /** Everything done to what is kept, one at a time and in order. */
    private queue: Promise<unknown> = Promise.resolve();

    constructor(
        private readonly keep: Keep,
        private readonly tabs: Tabs,
    ) {
        tabs.onAsked(() => {
            if (this.turn !== null) this.setAside(this.turn);
        });
    }

    /** What is kept, once anything being saved has been. Null for none, or where the browser refuses. */
    load(): Promise<SavedCampaign | null> {
        return this.inTurn(() => this.keep.load().catch(() => null));
    }

    /**
     * Take the campaign for `holder`, from any other tab that has it, and
     * return what is kept; or "aside" if by then it has gone elsewhere.
     */
    async open(holder: Holder): Promise<SavedCampaign | null | "aside"> {
        const turn: Turn = { holder, letGo: null, isOver: false, isLost: false, isSaving: true };
        this.turn = turn;
        const letGo = await this.take(() => {
            turn.isLost = true;
            this.setAside(turn);
        });
        if (turn.isOver) {
            letGo();
            return "aside";
        }
        turn.letGo = letGo;
        return this.load();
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

    /** Do `act` with the campaign in this tab's hands. */
    private async change(act: () => Promise<void>): Promise<void> {
        if (this.turn !== null && this.turn.letGo !== null) return this.inTurn(act);
        const letGo = await this.take(() => undefined);
        try {
            await this.inTurn(act);
        } finally {
            letGo();
        }
    }

    private async take(onLost: () => void): Promise<() => void> {
        const force = new AbortController();
        const timer = setTimeout(() => force.abort(), SAVES_IN);
        const taking = this.tabs.take(onLost, force.signal);
        this.tabs.ask();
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
                if (turn.isLost) return;
                await this.keep.save(written);
                this.askToLast();
            } catch (error) {
                console.error("The campaign could not be saved.", error);
                works = false;
            }
            if (works === turn.isSaving) return;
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
