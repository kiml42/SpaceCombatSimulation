import { styled } from "@linaria/react";

const List = styled.div`
    ul {
        margin: 0;
        padding: 0;
        list-style: none;
    }

    li {
        margin-bottom: 0.25rem;
        overflow-wrap: anywhere;
    }

    label {
        display: flex;
        gap: 0.4rem;
        align-items: flex-start;
        cursor: pointer;
    }

    input {
        flex: none;
        margin: 0.2rem 0 0;
    }

    .live {
        color: var(--colour-warning);
    }

    .ignored {
        color: var(--colour-muted);
    }

    .all {
        margin-bottom: 0.35rem;
        color: var(--colour-muted);
    }
`;

/** One warning, and whether it is ignored. */
export interface WarningItem {
    readonly key: string;
    readonly text: string;
    readonly ignored: boolean;
}

export interface WarningListProps {
    readonly items: readonly WarningItem[];
    /** Ignore these warnings, or stop ignoring them. */
    readonly onIgnore: (keys: readonly string[], ignore: boolean) => void;
}

/**
 * Warnings, each with a box to ignore it until it gets worse, and one box for them all
 * where there are several.
 */
export function WarningList({ items, onIgnore }: WarningListProps) {
    const all = items.length > 0 && items.every((item) => item.ignored);
    return (
        <List>
            {items.length > 1 && (
                <label className="all">
                    <input
                        type="checkbox"
                        checked={all}
                        onChange={(event) =>
                            onIgnore(
                                items.map((item) => item.key),
                                event.target.checked,
                            )
                        }
                    />
                    Ignore them all
                </label>
            )}
            <ul>
                {items.map((item) => (
                    <li key={item.key}>
                        <label title="Ignored until it gets worse" className={item.ignored ? "ignored" : "live"}>
                            <input
                                type="checkbox"
                                aria-label={`Ignore: ${item.text}`}
                                checked={item.ignored}
                                onChange={(event) => onIgnore([item.key], event.target.checked)}
                            />
                            <span>{item.text}</span>
                        </label>
                    </li>
                ))}
            </ul>
        </List>
    );
}
