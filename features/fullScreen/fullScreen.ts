import { useEffect, useSyncExternalStore } from "react";

/** Chromium's hold on keys the browser would otherwise take, which TypeScript's DOM types leave out. */
interface KeyboardLock {
    lock?(keys: readonly string[]): Promise<void>;
}

function subscribe(changed: () => void): () => void {
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
}

const isFullScreen = (): boolean => (document.fullscreenElement ?? null) !== null;

/** Whether the game fills the screen, following it however that changes. */
export const useFullScreen = (): boolean => useSyncExternalStore(subscribe, isFullScreen);

/** False where the browser has no full screen for a page, as on an iPhone. */
export const canFullScreen = (): boolean => document.fullscreenEnabled === true;

/** The whole page rather than one part of it, so it lasts from screen to screen and dialogs show over it. */
export async function enterFullScreen(): Promise<void> {
    try {
        await document.documentElement.requestFullscreen();
        // Escape stays the game's, where the browser allows it: held down, it still leaves full screen.
        await (navigator as Navigator & { readonly keyboard?: KeyboardLock }).keyboard?.lock?.(["Escape"]);
    } catch {
        // Refused: the page stays as it is, or Escape leaves full screen.
    }
}

export function leaveFullScreen(): void {
    if (isFullScreen()) void document.exitFullscreen().catch(() => {});
}

/** Keep a screen out of full screen: leave it on arriving, and if a request made on the way here lands late. */
export function useNeverFullScreen(): void {
    useEffect(() => {
        leaveFullScreen();
        return subscribe(leaveFullScreen);
    }, []);
}
