import { createContext, use, useEffect, useState, type ReactNode } from "react";
import type { SavedChampion, SizeMetric } from "./runView";
import { RunDriver } from "./runDriver";
import { Pictures } from "./viewing";

/** What the Evolution page was showing of its run, to come back to. */
export interface EvolutionScreen {
    readonly screen: "setup" | "run";
    readonly stopped: boolean;
    readonly mode: "fleet" | "battle";
    readonly shown: number;
    readonly picked: number;
    readonly metric: SizeMetric | "score";
    readonly notice: { readonly text: string; readonly warn: boolean };
    readonly savedAs: { readonly ids: readonly number[]; readonly saved: readonly SavedChampion[] } | null;
    readonly benchmark: string;
    readonly measureNote: string;
}

/** The run and what the page was showing of it, outliving the page. Mutable, as the driver is. */
export class EvolutionSession {
    readonly driver = new RunDriver();
    readonly pictures = new Pictures();
    private kept: EvolutionScreen | null = null;

    /** What the page was showing, or null if it has not been shown. */
    get screen(): EvolutionScreen | null {
        return this.kept;
    }

    keep(screen: EvolutionScreen): void {
        this.kept = screen;
    }
}

const EvolutionContext = createContext<EvolutionSession | null>(null);

/** The run, from above the routes where there is a provider, else the page's own, ended as the page goes. */
export function useEvolutionSession(): EvolutionSession {
    const kept = use(EvolutionContext);
    const [own] = useState<EvolutionSession | null>(() => (kept === null ? new EvolutionSession() : null));
    useEffect(() => (own === null ? undefined : () => own.driver.end()), [own]);
    return kept ?? own!;
}

/**
 * The Evolution page's run, above every route: it is fought in a worker, so
 * it goes on while the player looks elsewhere, and the page finds it as it was
 * when it comes back (SCS-277).
 */
export function EvolutionProvider({ children }: { readonly children: ReactNode }) {
    const [session] = useState(() => new EvolutionSession());
    useEffect(() => () => session.driver.end(), [session]);
    return <EvolutionContext value={session}>{children}</EvolutionContext>;
}
