import { useCallback, useEffect, useRef, useState } from "react";
import type { Loaded, SavedCampaign } from "~/campaign/save";
import type { Holder } from "~/features/campaign/CampaignStore";
import { downloadCampaign } from "~/features/campaign/downloadCampaign";
import { useCampaignStore } from "~/features/campaign/CampaignStoreContext";
import type { BattleView } from "~/host/battleView";
import { saver } from "./saver";

/** What `view` shows, written out; null before it has anything to show. */
function writtenFrom(view: BattleView | null): Promise<SavedCampaign> | null {
    if (view === null || view.battle === null || view.start === null) return null;
    const { at, battle, start, orders, pinned } = view;
    return saver().write({ start, begun: pinned.filter(({ step }) => step > 0), at, battle, orders });
}

/** How often where the player is now is saved, ms, besides as each step begins (campaign.allium's `save_every`). */
const SAVE_EVERY = 10_000;

export type Opened =
    | { readonly state: "opening" }
    /** Played on from what was saved, or from the start with nothing saved. */
    | { readonly state: "playing"; readonly loaded: Loaded | null }
    /** What was saved is kept, but this game cannot play it. */
    | { readonly state: "unreadable" }
    /** There may be one saved, but the browser would not say. */
    | { readonly state: "failed" }
    /** Another tab has it. */
    | { readonly state: "aside" };

export interface OpenCampaign {
    readonly opened: Opened;
    /** Goes up each time it is opened, so that nothing is left of the last time. */
    readonly opening: number;
    /** Whether what is played is being saved. */
    readonly saving: boolean;
    /** Save `view` from now on. */
    readonly follow: (view: BattleView | null) => void;
    readonly saveNow: () => void;
    /** Throw away what is saved, and start from the first words. */
    readonly startAfresh: () => void;
    /** Open it again: from another tab, or after failing to. */
    readonly openAgain: () => void;
    /** Hand the player a file of what is on show. Fails where it cannot be written out. */
    readonly exportFile: () => Promise<void>;
}

/** The campaign in progress: opened in this tab, and saved as it is played (campaign/campaign.allium). */
export function useCampaign(): OpenCampaign {
    const store = useCampaignStore();
    const [opening, setOpening] = useState(0);
    const [opened, setOpened] = useState<Opened>({ state: "opening" });
    const [saving, setSaving] = useState(true);
    const view = useRef<BattleView | null>(null);
    const saveNow = useRef<() => void>(() => undefined);
    const discard = useRef(false);
    // Nothing is shown until what is saved has been read again: what was last loaded would be saved over it.
    const again = useCallback((): void => {
        setOpened({ state: "opening" });
        setSaving(true);
        setOpening((n) => n + 1);
    }, []);

    useEffect(() => {
        // Left, or set aside, it shows nothing it was still loading.
        let gone = false;
        let aside = false;
        // What was last saved, to save nothing twice.
        let last = "";
        discard.current = false;
        const written = (): Promise<SavedCampaign> | null => {
            const { current } = view;
            if (current === null || discard.current) return null;
            const now = `${current.at} ${current.reached} ${current.orders.length}`;
            if (now === last) return null;
            last = now;
            return writtenFrom(current);
        };
        const holder: Holder = {
            lastSave: written,
            onSetAside: () => {
                view.current = null;
                aside = true;
                if (!gone) setOpened({ state: "aside" });
            },
            onSaving: (works) => {
                if (!works) last = "";
                if (!gone) setSaving(works);
            },
        };
        const save = (): void => {
            const campaign = written();
            if (campaign !== null) void store.save(holder, campaign);
        };
        saveNow.current = save;

        void (async () => {
            let kept: SavedCampaign | null | "aside";
            try {
                kept = await store.open(holder);
            } catch (error) {
                console.error("The saved campaign could not be read.", error);
                if (!gone) setOpened({ state: "failed" });
                return;
            }
            if (gone || kept === "aside") return;
            try {
                const loaded = kept === null ? null : await saver().read(kept);
                if (!gone && !aside) setOpened({ state: "playing", loaded });
            } catch (error) {
                console.error("The campaign could not be loaded.", error);
                if (!gone && !aside) setOpened({ state: "unreadable" });
            }
        })();

        const timer = setInterval(save, SAVE_EVERY);
        const onHidden = (): void => {
            if (document.visibilityState === "hidden") save();
        };
        const onLeave = (): void => {
            save();
            store.close(holder);
        };
        // Brought back whole by the browser, having let go: opened again, as any other tab would.
        const onBack = (event: PageTransitionEvent): void => {
            if (event.persisted) again();
        };
        document.addEventListener("visibilitychange", onHidden);
        window.addEventListener("pagehide", onLeave);
        window.addEventListener("pageshow", onBack);
        return () => {
            gone = true;
            clearInterval(timer);
            document.removeEventListener("visibilitychange", onHidden);
            window.removeEventListener("pagehide", onLeave);
            window.removeEventListener("pageshow", onBack);
            onLeave();
            view.current = null;
        };
    }, [store, opening, again]);

    return {
        opened,
        opening,
        saving,
        follow: useCallback((next) => {
            // Left before it is disposed of, what it shows is saved as the page goes.
            if (next !== null) view.current = next;
        }, []),
        saveNow: useCallback(() => saveNow.current(), []),
        startAfresh: () => {
            discard.current = true;
            void store.clear().then(again);
        },
        openAgain: again,
        exportFile: async () => {
            const saved = await writtenFrom(view.current);
            if (saved !== null) downloadCampaign(saved);
        },
    };
}
