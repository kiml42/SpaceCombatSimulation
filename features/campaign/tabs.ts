/** How the tabs of one browser settle which of them has the campaign. */
export interface Tabs {
    /**
     * Resolves once this tab alone has it, with how to let go. `force` takes
     * it from a tab that will not, which is told by its `onLost`.
     */
    take(onLost: () => void, force?: AbortSignal): Promise<() => void>;
    /** Ask whichever tab has it, or is waiting for it, to give way; `when` settles which of two that ask at once is the newer. */
    ask(when: string): void;
    /** Call `asked` whenever another tab asks, with its `when`. */
    onAsked(asked: (when: string) => void): void;
}

const NAME = "scs2d.campaign";

/**
 * By a lock, which the browser frees itself when a tab closes, crashes or is
 * reloaded, and a channel. Not by `localStorage`, which two tabs of a page
 * opened from disk do not always share.
 */
export function browserTabs(): Tabs {
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(NAME);
    return {
        take(onLost, force) {
            // Refused where the page is not secure, as over plain http from another machine: this tab is taken to be alone.
            if (navigator.locks === undefined) return Promise.resolve(() => undefined);
            return new Promise((resolve) => {
                let isHeld = false;
                const held = (): Promise<void> =>
                    new Promise((letGo) => {
                        isHeld = true;
                        resolve(letGo);
                    });
                const wait = new AbortController();
                const failed = (): void => {
                    if (isHeld) onLost();
                    // Refused, as where storage is turned off: taken to be alone.
                    else if (!wait.signal.aborted) resolve(() => undefined);
                };
                navigator.locks.request(NAME, { signal: wait.signal }, held).catch(failed);
                force?.addEventListener("abort", () => {
                    if (isHeld) return;
                    wait.abort();
                    navigator.locks.request(NAME, { steal: true }, held).catch(failed);
                });
            });
        },
        ask: (when) => channel?.postMessage(when),
        onAsked: (asked) => channel?.addEventListener("message", (event) => asked(String(event.data))),
    };
}

/** Tabs that share only each other, one for each call of what it returns: for tests and stories. */
export function memoryTabs(): () => Tabs {
    let holding: { readonly lost: () => void } | null = null;
    const waiting: { readonly lost: () => void; readonly given: (letGo: () => void) => void }[] = [];
    const askers: { readonly tab: object; readonly asked: (when: string) => void }[] = [];
    const give = (): void => {
        const next = waiting.shift();
        if (next === undefined) return void (holding = null);
        const mine = { lost: next.lost };
        holding = mine;
        next.given(() => holding === mine && give());
    };
    return () => {
        const tab = {};
        return {
            take: (lost, force) =>
                new Promise((given) => {
                    const mine = { lost, given };
                    waiting.push(mine);
                    if (holding === null) return give();
                    force?.addEventListener("abort", () => {
                        const at = waiting.indexOf(mine);
                        if (at < 0) return;
                        waiting.unshift(...waiting.splice(at, 1));
                        const was = holding;
                        give();
                        was?.lost();
                    });
                }),
            ask: (when) => {
                for (const each of askers) if (each.tab !== tab) queueMicrotask(() => each.asked(when));
            },
            onAsked: (asked) => void askers.push({ tab, asked }),
        };
    };
}
