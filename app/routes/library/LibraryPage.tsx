import { styled } from "@linaria/react";
import { useNavigate } from "react-router";
import { battleRoute, openFleetRoute, openShipRoute } from "~/editor/handoff";
import { byCategory, matchesFilter, type Library, type LibraryEntry } from "~/editor/library";
import { Fragment, useState } from "react";
import { useLibrary } from "~/features/storage/useLibrary";
import { shipFleet, type Blueprint, type Fleet } from "~/sim/index";
import { Button } from "~/ui/buttons/Button";
import { EditButton } from "~/ui/buttons/EditButton";
import { fromLibrary, optionValue } from "../fleet/fleetOptions";
import { BackToMenu } from "~/features/menu/BackToMenu";
import { useHelp } from "~/features/help/Help";
import { LIBRARY_HELP_KEY, LIBRARY_HELP_LABEL, LibraryHelp } from "./LibraryHelp";

const Main = styled.main`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(22rem, 1fr));
    gap: 1.5rem;
    align-content: start;
    max-width: 60rem;
    padding: 1.5rem;
`;

/** Across both columns. */
const Wide = styled.div`
    grid-column: 1 / -1;
`;

const Header = styled.header`
    grid-column: 1 / -1;

    h1 {
        margin: 0;
        color: var(--colour-heading);
        font-size: 1.3rem;
        font-weight: 600;
    }

    p {
        margin: 0.4rem 0 0.8rem;
        color: var(--colour-muted);
    }

    label {
        display: flex;
        gap: 0.5rem;
        align-items: center;
    }

    input {
        flex: 1;
        max-width: 22rem;
    }
`;

/** Ways down to each list, where the two stand one above the other. */
const Jump = styled.nav`
    display: flex;
    gap: 0.5rem;
    align-items: center;
    margin-top: 0.6rem;
    color: var(--colour-muted);
    font-size: var(--font-size-small);

    /* Wide enough for the two lists side by side: 2 × 22rem, the gap and the padding. */
    @media (width >= 48.5rem) {
        display: none;
    }
`;

const Heading = styled.h2`
    margin: 0 0 0.6rem;
    color: var(--colour-heading);
    font-size: 1rem;
    font-weight: 600;
`;

const Category = styled.h3`
    margin: 0.8rem 0 0.2rem;
    color: var(--colour-muted);
    font-size: var(--font-size-small);
    font-weight: 400;
`;

const List = styled.ul`
    margin: 0;
    padding: 0;
    list-style: none;
`;

const Item = styled.li`
    display: flex;
    gap: 0.4rem;
    align-items: center;
    padding: 0.25rem 0;
    border-bottom: 1px solid var(--colour-border);

    > span:first-child {
        flex: 1;
    }
`;

const Nothing = styled.p`
    margin: 0.4rem 0;
    color: var(--colour-muted);
`;

const Kind = styled.span`
    margin-right: 0.4rem;
    color: var(--colour-muted);
`;

/** Where the player's own fleets are grouped, first, as their ships are under My ships. */
const MY_FLEETS = "My fleets";

/** What a fleet is grouped under: the player's under My fleets, the game's under the category all its designs share, else Stock. */
function fleetCategory(fleets: Library<Fleet>, entry: LibraryEntry): string {
    if (!entry.stock) return MY_FLEETS;
    const designs = Object.values(fromLibrary(fleets, entry.key)?.designs ?? {});
    const first = designs[0]?.category;
    return first !== undefined && designs.every((design) => design.category === first) ? first : "Stock";
}

interface EntriesProps {
    readonly id: string;
    /** Which library the entries are from. */
    readonly kind: "ship" | "fleet";
    readonly title: string;
    /** What the filter has in it, to say so when nothing matches. */
    readonly filter: string;
    readonly entries: readonly LibraryEntry[];
    /** Where Edit goes for an entry. */
    readonly edit: (entry: string) => string;
    /** The fleet Test fights with, or null where it cannot be read. */
    readonly fleet: (entry: string) => Fleet | null;
}

function Entries({ id, kind, title, filter, entries, edit, fleet }: EntriesProps) {
    const navigate = useNavigate();
    const categorised = entries.some((entry) => entry.category !== undefined);
    const groups = categorised ? byCategory(entries, (entry) => entry.category) : [["", [...entries]] as const];
    return (
        <section id={id} aria-label={title}>
            <Heading>{title}</Heading>
            {entries.length === 0 && filter.trim() !== "" && (
                <Nothing>
                    No {title.toLowerCase()} match &ldquo;{filter.trim()}&rdquo;.
                </Nothing>
            )}
            {groups.map(([category, group]) => (
                <Fragment key={category}>
                    {categorised && <Category>{category}</Category>}
                    <List>
                        {group.map((entry) => {
                            const value = optionValue(entry);
                            // A stock ship shadowed by a saved one of its name is told apart, as the editors do.
                            const named = entry.name + (entry.stock && entry.saved ? " (stock)" : "");
                            return (
                                <Item key={`${entry.name}/${entry.stock ? "stock" : "saved"}`}>
                                    <span>{named}</span>
                                    {/* Grouped, the group says whose it is. */}
                                    {!categorised && <Kind>{entry.stock ? "stock" : "saved"}</Kind>}
                                    <EditButton
                                        label={`Edit ${named}`}
                                        title="Open it in its editor"
                                        onClick={() => void navigate(edit(value))}
                                    />
                                    <Button
                                        aria-label={`Test in Simulator: ${named}`}
                                        title="Fight it in the Simulator, against an opponent of its mass"
                                        onClick={() => {
                                            const opened = fleet(value);
                                            if (opened !== null) void navigate(battleRoute(opened, true, { kind, key: value }));
                                        }}
                                    >
                                        Test in Simulator
                                    </Button>
                                </Item>
                            );
                        })}
                    </List>
                </Fragment>
            ))}
        </section>
    );
}

/** The ships and fleets every page can open, each to edit or to try in a battle. */
export function LibraryPage() {
    const { ships, fleets } = useLibrary();
    const help = useHelp(LIBRARY_HELP_KEY, { auto: false });
    const [filter, setFilter] = useState("");
    const shown = (entries: readonly LibraryEntry[]) => entries.filter((entry) => matchesFilter(entry, filter));
    const shipAsFleet = (library: Library<Blueprint>) => (entry: string) => {
        const ship = fromLibrary(library, entry);
        return ship === null ? null : shipFleet(ship);
    };
    const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ block: "start" });
    return (
        <Main>
            <Wide>
                <BackToMenu help={{ label: LIBRARY_HELP_LABEL, show: help.show }} />
            </Wide>
            <Header>
                <h1>Library</h1>
                <p>Every ship design and fleet, the game&apos;s and yours. Edit one, or test it in the Simulator.</p>
                <label>
                    Filter
                    <input
                        id="libraryFilter"
                        type="search"
                        value={filter}
                        placeholder="Name or category"
                        title="Show only those with these words in their name or category"
                        onChange={(event) => setFilter(event.target.value)}
                    />
                </label>
                <Jump aria-label="Go to">
                    Go to
                    <Button onClick={() => jump("libraryShips")}>Ships</Button>
                    <Button onClick={() => jump("libraryFleets")}>Fleets</Button>
                </Jump>
            </Header>
            <Entries
                id="libraryShips"
                kind="ship"
                title="Ships"
                filter={filter}
                entries={shown(ships.list())}
                edit={(entry) => openShipRoute(entry, true)}
                fleet={shipAsFleet(ships)}
            />
            <Entries
                id="libraryFleets"
                kind="fleet"
                title="Fleets"
                filter={filter}
                entries={shown(fleets.list().map((entry) => ({ ...entry, category: fleetCategory(fleets, entry) })))}
                edit={(entry) => openFleetRoute(entry, true)}
                fleet={(entry) => fromLibrary(fleets, entry)}
            />
            <LibraryHelp open={help.open} onClose={help.close} />
        </Main>
    );
}
