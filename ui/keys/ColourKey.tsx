import { styled } from "@linaria/react";
import type { CSSProperties } from "react";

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
    box-sizing: border-box;
    width: 0.9em;
    height: 0.9em;
    margin-right: 0.3em;
    vertical-align: middle;
`;

/**
 * One colour drawn on a view, and what it marks, as it is drawn: a translucent
 * `colour` over the canvas with `edge` round it, or a dashed line in `edge`.
 * The same shape as render's `KeyEntry`, which ui/ does not import.
 */
export interface ColourKeyEntry {
    readonly label: string;
    readonly colour: string;
    readonly edge: string;
    readonly line?: boolean;
}

export interface ColourKeyProps {
    readonly entries: readonly ColourKeyEntry[];
    readonly "aria-label"?: string;
}

/** How a key's swatch is drawn, so it matches the view. */
function swatchStyle({ colour, edge, line }: ColourKeyEntry): CSSProperties {
    return line === true
        ? { height: 0, borderTop: `2px dashed ${edge}` }
        : { background: `linear-gradient(${colour}, ${colour}), var(--colour-background)`, border: `1px solid ${edge}` };
}

/** A line of swatches saying what each colour on a view marks; nothing when there are none. */
export function ColourKey({ entries, "aria-label": name }: ColourKeyProps) {
    if (entries.length === 0) return null;
    return (
        <List aria-label={name}>
            {entries.map((entry) => (
                <li key={entry.label}>
                    <Swatch aria-hidden style={swatchStyle(entry)} />
                    {entry.label}
                </li>
            ))}
        </List>
    );
}
