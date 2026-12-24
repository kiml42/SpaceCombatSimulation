import { byCategory, type LibraryEntry } from "~/editor/library";
import { MINE_TITLE, optionLabel, optionValue } from "./fleetOptions";

/** A library's entries as a select's options, grouped by category; flat where none has one, as fleets do not. */
export function LibraryOptions({
    entries,
    lockedOf,
}: {
    readonly entries: readonly LibraryEntry[];
    /** Why an entry cannot be picked, which greys it out, or null if it can. */
    readonly lockedOf?: (entry: LibraryEntry) => string | null;
}) {
    const grouped = !entries.every((entry) => entry.category === undefined);
    const option = (entry: LibraryEntry) => {
        const locked = lockedOf?.(entry) ?? null;
        return (
            <option
                key={optionValue(entry)}
                value={optionValue(entry)}
                disabled={locked !== null}
                title={!grouped && !entry.stock ? MINE_TITLE : undefined}
            >
                {optionLabel(entry, grouped) + (locked === null ? "" : ` — locked: ${locked}`)}
            </option>
        );
    };
    if (!grouped) return <>{entries.map(option)}</>;
    return (
        <>
            {byCategory(entries, (entry) => entry.category).map(([category, group]) => (
                <optgroup key={category} label={category}>
                    {group.map(option)}
                </optgroup>
            ))}
        </>
    );
}
