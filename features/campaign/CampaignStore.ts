import type { SavedCampaign } from "~/campaign/save";
import type { ObservedStorage } from "~/features/storage/observedStorage";
import type { Keep } from "./keep";

/** Which tab has the campaign, in the storage every tab is told of changes to. */
const TAB_KEY = "scs2d.campaign.tab";
/** The tab that has last let go of it, having saved. */
const LEFT_KEY = "scs2d.campaign.left";
/** How long a tab is given to save and let go before it is taken to be gone, ms. */
const PATIENCE = 1500;

/** What a tab with the campaign open is told. */
export interface Holder {
    /** Save now, as another tab is taking over: what there is to save, or null for nothing new. */
    readonly lastSave: () => Promise<SavedCampaign> | null;
    readonly onSetAside: () => void;
    /** Whether saving is working, told each time it changes. */
    readonly onSaving: (works: boolean) => void;
}

/**
 * The one campaign in progress, and which tab has it. The newest tab to open
 * it takes over: the one that had it saves, lets go, and is told so. A tab
 * writes only while it has the campaign, so neither undoes the other.
 */
export class CampaignStore {
    private readonly id = Math.random().toString(36).slice(2);
    private holder: Holder | null = null;
    private saving = true;
    private askedToLast = false;
    /** Everything done to what is kept, one at a time and in order. */
    private queue: Promise<unknown> = Promise.resolve();

    constructor(
        private readonly keep: Keep,
        private readonly tabs: ObservedStorage,
    ) {
        tabs.subscribe(() => {
            const tab = tabs.getItem(TAB_KEY);
            if (this.holder !== null && tab !== null && tab !== this.id) void this.setAside(tab);
        });
    }

    /** What is kept, once anything being saved has been. Null for none, or where the browser refuses. */
    load(): Promise<SavedCampaign | null> {
        return this.inTurn(() => this.keep.load().catch(() => null));
    }

    /** Take the campaign for this tab, from any other that has it, and return what is kept. */
    async open(holder: Holder): Promise<SavedCampaign | null> {
        this.holder = holder;
        this.saving = true;
        await this.takeOver();
        return this.load();
    }

    /** Let go of it: the page has been left, or closed. At once, as a page being closed waits for nothing. */
    close(holder: Holder): void {
        if (this.holder !== holder) return;
        this.holder = null;
        if (this.tabs.getItem(TAB_KEY) === this.id) this.tabs.removeItem(TAB_KEY);
    }

    save(holder: Holder, campaign: Promise<SavedCampaign>): Promise<void> {
        // Asked for by a page since left, it is still kept, unless another tab has the campaign by now.
        const isOurs = (): boolean => [null, this.id].includes(this.tabs.getItem(TAB_KEY));
        return this.inTurn(async () => {
            let works = true;
            try {
                const written = await campaign;
                if (!isOurs()) return;
                await this.keep.save(written);
                this.askToLast();
            } catch (error) {
                console.error("The campaign could not be saved.", error);
                works = false;
            }
            if (works === this.saving) return;
            this.saving = works;
            holder.onSaving(works);
        });
    }

    /** Throw away what is kept, and what another tab has of it. */
    async clear(): Promise<void> {
        await this.takeOver();
        return this.inTurn(() => this.keep.clear().catch(() => undefined));
    }

    /** Keep `campaign` in place of what there is. Fails where the browser refuses it. */
    async replace(campaign: SavedCampaign): Promise<void> {
        await this.takeOver();
        return this.inTurn(() => this.keep.save(campaign));
    }

    private async takeOver(): Promise<void> {
        const other = this.tabs.getItem(TAB_KEY);
        this.mark(TAB_KEY, this.id);
        if (other !== null && other !== this.id) await this.leftBy(other);
    }

    private inTurn<T>(act: () => Promise<T>): Promise<T> {
        const done = this.queue.then(act);
        this.queue = done.catch(() => undefined);
        return done;
    }

    private async setAside(by: string): Promise<void> {
        const holder = this.holder!;
        this.holder = null;
        const last = holder.lastSave();
        holder.onSetAside();
        try {
            if (last !== null) {
                const written = await last;
                await this.inTurn(() => this.keep.save(written));
            }
        } catch (error) {
            console.error("The campaign could not be saved.", error);
        }
        // Said last, as the other tab loads once it is.
        this.mark(LEFT_KEY, `${this.id} ${by}`);
    }

    /** Once tab `other` has saved and let go, or has had long enough to. */
    private leftBy(other: string): Promise<void> {
        const left = `${other} ${this.id}`;
        return new Promise((resolve) => {
            const done = (): void => {
                clearTimeout(timer);
                stop();
                resolve();
            };
            const stop = this.tabs.subscribe(() => this.tabs.getItem(LEFT_KEY) === left && done());
            const timer = setTimeout(done, PATIENCE);
        });
    }

    private mark(key: string, value: string): void {
        try {
            this.tabs.setItem(key, value);
        } catch {
            // Storage full or refused: other tabs are not told, and saving most likely fails too.
        }
    }

    /** Ask the browser, the first time there is something to lose, not to clear it to make room. */
    private askToLast(): void {
        if (this.askedToLast) return;
        this.askedToLast = true;
        void navigator.storage?.persist?.().catch(() => undefined);
    }
}
