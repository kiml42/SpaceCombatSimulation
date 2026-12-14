/**
 * What a view draws, as a row of buttons floating over the middle of its top
 * edge, as the ship editor has them in its corner: each names a setting as it
 * stands and changes it when pressed, beside the key that does the same.
 */

import { BACKGROUND } from "../render/backdrop.js";
import type { KeyEntry } from "../render/canvas2d.js";

export interface ViewOption {
    /** What the button reads, as the setting stands. */
    label(): string;
    /** Its tooltip, as the setting stands. */
    title(): string;
    press(): void;
    /** The colours the setting draws in and what each marks, shown beside the button while there are any. */
    key?(): readonly KeyEntry[];
    /** What a screen reader calls that key. */
    keyName?: string;
}

export interface ViewOptions {
    /** Read every setting again, after a key has changed one. */
    refresh(): void;
    remove(): void;
}

/** Where the row sits: across the top, or in the bottom-left corner, out of the way of the view. */
export type ViewOptionsPlace = "top" | "bottom-left";

/** A key's swatch, as its colour is drawn on the view; as ui/keys/ColourKey draws it. */
function swatch({ colour, edge, line }: KeyEntry): HTMLSpanElement {
    const span = document.createElement("span");
    span.setAttribute("aria-hidden", "true");
    Object.assign(span.style, {
        display: "inline-block",
        boxSizing: "border-box",
        width: "0.9em",
        height: "0.9em",
        marginRight: "0.3em",
        verticalAlign: "middle",
        ...(line === true
            ? { height: "0", borderTop: `2px dashed ${edge}` }
            : { background: `linear-gradient(${colour}, ${colour}), ${BACKGROUND}`, border: `1px solid ${edge}` }),
    });
    return span;
}

export function viewOptions(over: HTMLElement, options: readonly ViewOption[], place: ViewOptionsPlace = "top"): ViewOptions {
    const bar = document.createElement("div");
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "What the view shows");
    Object.assign(bar.style, {
        position: "absolute",
        display: "flex",
        gap: "0.4rem",
        alignItems: "center",
        padding: "0.35rem",
        background: "#0b0f16cc",
        border: "1px solid #1c2533",
        borderRadius: "6px",
        ...(place === "top"
            ? { top: "0.6rem", left: "50%", transform: "translateX(-50%)" }
            : // Above the canvas's own note in that corner.
              { bottom: "2rem", left: "0.6rem" }),
    });
    const buttons = options.map((option) => {
        const button = document.createElement("button");
        // Never focused, so Space goes on pausing the battle rather than pressing it again.
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", () => {
            option.press();
            refresh();
        });
        bar.append(button);
        const key = document.createElement("ul");
        if (option.keyName !== undefined) key.setAttribute("aria-label", option.keyName);
        Object.assign(key.style, {
            flexWrap: "wrap",
            alignItems: "center",
            gap: "0.2rem 0.6rem",
            margin: "0",
            padding: "0",
            fontSize: "0.75rem",
            listStyle: "none",
        });
        bar.append(key);
        return { button, key };
    });
    const refresh = (): void => {
        options.forEach((option, k) => {
            const { button, key } = buttons[k]!;
            button.textContent = option.label();
            button.title = option.title();
            const entries = option.key?.() ?? [];
            key.style.display = entries.length === 0 ? "none" : "flex";
            key.replaceChildren(
                ...entries.map((entry) => {
                    const item = document.createElement("li");
                    item.append(swatch(entry), entry.label);
                    return item;
                }),
            );
        });
    };
    refresh();
    over.append(bar);
    return { refresh, remove: () => bar.remove() };
}
