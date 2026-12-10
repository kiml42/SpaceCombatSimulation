import { useSyncExternalStore } from "react";
import { SMALL_SCREEN } from "~/ui/tokens/screen";

const query = (): MediaQueryList | null => (typeof matchMedia === "function" ? matchMedia(SMALL_SCREEN) : null);

function subscribe(changed: () => void): () => void {
    const list = query();
    list?.addEventListener("change", changed);
    return () => list?.removeEventListener("change", changed);
}

/** Whether the screen is a phone's (`SMALL_SCREEN`), following it as it turns. */
export function useSmallScreen(): boolean {
    return useSyncExternalStore(subscribe, () => query()?.matches ?? false);
}
