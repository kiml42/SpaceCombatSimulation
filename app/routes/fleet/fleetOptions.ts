import type { Library, LibraryEntry } from "~/editor/library";
import type { Blueprint, Fleet } from "~/sim/index";

/** A design the fleet already carries, told apart from a library entry of the same name. */
export const CARRIED = "fleet:";

export function optionValue(entry: LibraryEntry): string {
    return entry.key;
}

/**
 * Its name, marked "(stock)" where a saved one shadows it, and, in a list not
 * grouped by category, "•" where it is the player's (`MINE_TITLE`). Grouped,
 * its category already says whose it is.
 */
export function optionLabel(entry: LibraryEntry, grouped = false): string {
    return entry.name + (entry.stock ? (entry.saved ? " (stock)" : "") : grouped ? "" : " •");
}

/** What a "•" after a name means, for its option's title. */
export const MINE_TITLE = "• yours, saved in this browser";

function reading<T>(name: string, read: () => T | null): T | null {
    try {
        return read();
    } catch (error) {
        window.alert(`Could not read the saved ${name}.\n\n${error instanceof Error ? error.message : String(error)}`);
        return null;
    }
}

/** The library entry an option names, or null after saying why it could not be read. */
export function fromLibrary<T extends { name: string; category?: string }>(library: Library<T>, value: string): T | null {
    return reading(value, () => library.load(value));
}

/** The design an option names: one the fleet carries, or one from the library. */
export function designOf(fleet: Fleet, ships: Library<Blueprint>, value: string): Blueprint | null {
    return value.startsWith(CARRIED) ? (fleet.designs[value.slice(CARRIED.length)] ?? null) : fromLibrary(ships, value);
}
