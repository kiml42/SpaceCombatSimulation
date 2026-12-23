import { styled } from "@linaria/react";
import { Fragment, useEffect, useRef } from "react";
import type { RosterLine } from "~/editor/fleetDocument";
import { byCategory } from "~/editor/library";
import { CARRIED, optionLabel, optionValue } from "./fleetOptions";
import type { Offer } from "./offeredShips";
import { Button } from "~/ui/buttons/Button";

const Adding = styled.div`
    position: relative;
`;

const Pair = styled.div`
    display: flex;
    gap: 0.4rem;

    > button {
        flex: 1;
    }
`;

const Menu = styled.div`
    position: absolute;
    right: 0;
    left: 0;
    z-index: 1;
    max-height: 60vh;
    margin-top: 0.2rem;
    padding: 0.3rem 0;
    overflow-y: auto;
    border: 1px solid var(--colour-control-border);
    border-radius: 4px;
    background: var(--colour-background);

    h3 {
        margin: 0.3rem 0.6rem 0.1rem;
        color: var(--colour-muted);
        font-size: var(--font-size-small);
        font-weight: 400;
    }

    button {
        display: block;
        width: 100%;
        border: none;
        border-radius: 0;
        background: none;
        text-align: left;
    }

    button:disabled {
        color: var(--colour-muted);
        cursor: default;
    }

    button:enabled:hover,
    button:enabled:focus {
        background: var(--colour-surface-hover);
    }

    small {
        display: block;
        font-size: var(--font-size-small);
    }

    p {
        margin: 0.3rem 0.6rem;
        color: var(--colour-muted);
        font-size: var(--font-size-small);
    }
`;

export interface AddShipMenuProps {
    readonly open: boolean;
    readonly onOpen: (open: boolean) => void;
    /** The fleet's own designs, flown or not. */
    readonly roster: readonly RosterLine[];
    /** The library's ships offered, those the skirmish cannot field yet locked. */
    readonly library: readonly Offer[];
    /** What to say where the library offers none: in a skirmish without stock ships, there may be none of the player's yet. */
    readonly none?: string | undefined;
    /** An option: a carried design (`fleet:` and its name) or a library entry. */
    readonly onAdd: (value: string) => void;
    readonly onAddFile: (file: File) => void;
}

/** Add a ship: one the fleet carries first, then the library's by category; or one from a file. */
export function AddShipMenu({ open, onOpen, roster, library, none, onAdd, onAddFile }: AddShipMenuProps) {
    const menu = useRef<HTMLDivElement>(null);
    const file = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!open) return;
        menu.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
        const away = (event: PointerEvent): void => {
            if (!(event.target as HTMLElement).closest("#adding")) onOpen(false);
        };
        document.addEventListener("pointerdown", away);
        return () => document.removeEventListener("pointerdown", away);
    }, [open, onOpen]);

    const group = (title: string, items: readonly (readonly [string, string, (string | null)?])[]) =>
        items.length === 0 ? null : (
            <>
                <h3>{title}</h3>
                {items.map(([value, label, locked]) => (
                    <Button
                        key={value}
                        role="menuitem"
                        disabled={locked != null}
                        onClick={() => {
                            onOpen(false);
                            onAdd(value);
                        }}
                    >
                        {locked == null ? (
                            label
                        ) : (
                            <>
                                {label}
                                <small>{`Locked: ${locked}`}</small>
                            </>
                        )}
                    </Button>
                ))}
            </>
        );

    return (
        <Adding id="adding">
            <Pair>
                <Button
                    id="addShip"
                    aria-haspopup="menu"
                    aria-expanded={open}
                    title="One of this fleet's designs, or a ship from the library; the fleet carries its own copy"
                    onClick={() => onOpen(!open)}
                >
                    Add saved ship ▾
                </Button>
                <Button id="addFromFile" title="Add a ship from a ship design file" onClick={() => file.current?.click()}>
                    Add from file
                </Button>
            </Pair>
            {open && (
                <Menu ref={menu} id="addMenu" role="menu" aria-label="Add saved ship">
                    {group(
                        "In this fleet",
                        roster.map((line) => [CARRIED + line.name, line.name]),
                    )}
                    {byCategory(library, (offer) => offer.entry.category).map(([category, offers]) => (
                        <Fragment key={category}>
                            {group(
                                category,
                                offers.map(({ entry, locked }) => [optionValue(entry), optionLabel(entry, true), locked]),
                            )}
                        </Fragment>
                    ))}
                    {library.length === 0 && none !== undefined && <p id="noSavedShips">{none}</p>}
                </Menu>
            )}
            <input
                ref={file}
                id="addShipFile"
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(event) => {
                    const chosen = event.target.files?.[0];
                    event.target.value = "";
                    if (chosen !== undefined) onAddFile(chosen);
                }}
            />
        </Adding>
    );
}
