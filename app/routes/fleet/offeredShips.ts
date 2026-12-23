import type { LibraryEntry } from "~/editor/library";
import { designLock, isBlind, opponentName, settingsOf, skirmishCategory, type Skirmish } from "~/scenarios/skirmish";
import type { Blueprint } from "~/sim/index";

/** A library ship offered to a fleet, and why the skirmish cannot field it yet, if it cannot. */
export interface Offer {
    readonly entry: LibraryEntry;
    readonly locked: string | null;
}

/**
 * The library's ships offered to a fleet: every one, outside a skirmish. In
 * one, the player's own, and the stock ships only where its settings say;
 * each it cannot field yet locked, with why. One that cannot be read is
 * offered, for adding it to say why. Building blind, not the other player's
 * designs for this skirmish, nor those of the fleet hidden filed by them under
 * any name, so a renamed skirmish hides them too.
 */
export function offeredShips(
    library: readonly LibraryEntry[],
    skirmish: Skirmish | null,
    load: (key: string) => Blueprint | null,
): Offer[] {
    if (skirmish === null) return library.map((entry) => ({ entry, locked: null }));
    const stock = settingsOf(skirmish).stockShips;
    const opponent = opponentName(skirmish);
    const blind = isBlind(skirmish);
    const hidden = blind ? skirmishCategory(skirmish, opponent) : null;
    const theirs = (entry: LibraryEntry): boolean =>
        blind &&
        (entry.category === hidden ||
            (entry.category?.endsWith(` · ${opponent}`) === true && Object.hasOwn(skirmish.enemy.designs, entry.name)));
    return library
        .filter((entry) => (stock || !entry.stock) && !theirs(entry))
        .map((entry) => {
            let blueprint: Blueprint | null = null;
            try {
                blueprint = load(entry.key);
            } catch {
                // Said when added.
            }
            return { entry, locked: blueprint === null ? null : designLock(skirmish, blueprint) };
        });
}
