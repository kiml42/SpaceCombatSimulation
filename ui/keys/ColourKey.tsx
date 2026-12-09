import { styled } from "@linaria/react";

const List = styled.ul`
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 0.6rem;
    align-items: center;
    margin: 0;
    padding: 0;
    font-size: 0.75rem;
    color: var(--colour-text);
    list-style: none;
`;

const Swatch = styled.span`
    display: inline-block;
    width: 0.7em;
    height: 0.7em;
    margin-right: 0.3em;
    border-radius: 2px;
`;

/** One colour drawn on a view, and what it marks. */
export interface ColourKeyEntry {
    readonly label: string;
    readonly colour: string;
}

export interface ColourKeyProps {
    readonly entries: readonly ColourKeyEntry[];
    readonly "aria-label"?: string;
}

/** A line of swatches saying what each colour on a view marks; nothing when there are none. */
export function ColourKey({ entries, "aria-label": name }: ColourKeyProps) {
    if (entries.length === 0) return null;
    return (
        <List aria-label={name}>
            {entries.map(({ label, colour }) => (
                <li key={label}>
                    <Swatch aria-hidden style={{ background: colour }} />
                    {label}
                </li>
            ))}
        </List>
    );
}
