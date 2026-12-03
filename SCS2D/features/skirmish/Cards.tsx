import { styled } from "@linaria/react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cardDeck, cardPile, HELD_SCALE, PICK_SCALE, piles } from "~/host/cardFace";
import { Button } from "~/ui/buttons/Button";
import { RESOURCE_COLOURS } from "~/render/resources";
import { cardById } from "~/skirmish/cards";

/** One upgrade card, or a pile of copies of it: the face `host/cardFace.ts` draws, mounted and left alone. */
export function UpgradeCard({ id, scale, count = 1 }: { readonly id: string; readonly scale: number; readonly count?: number }) {
    const box = useRef<HTMLSpanElement>(null);
    useLayoutEffect(() => {
        box.current?.replaceChildren(cardPile(id, scale, count));
    }, [id, scale, count]);
    return <span ref={box} style={{ display: "inline-flex" }} />;
}

const Row = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: flex-start;
    margin: 0.3rem 0;
`;

/** A dialog's cards, centred under its heading however few. */
const Held = styled(Row)`
    justify-content: center;
`;

const None = styled.p`
    margin: 0.2rem 0;
    color: var(--colour-muted);
`;

const Deck = styled.button`
    position: relative;
    padding: 0;
    margin: 0.3rem 0;
    border: none;
    border-radius: 10px;
    background: none;
    cursor: pointer;

    &:hover {
        background: none;
    }

    &:focus-visible {
        outline: 2px solid var(--colour-primary-border);
        outline-offset: 3px;
    }
`;

/** Read out, not shown. */
const Unseen = styled.span`
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
`;

// Not clipped: a card grown under the pointer is bigger than a small dialog, and shows over its edge.
const Dialog = styled.dialog`
    max-width: min(48rem, 92vw);
    overflow: visible;
    padding: 1rem 1.2rem;
    border: 1px solid var(--colour-control-border);
    border-radius: 6px;
    background: var(--colour-background);
    color: var(--colour-text);

    &::backdrop {
        background: rgb(0 0 0 / 55%);
    }

    h2 {
        margin: 0 0 0.6rem;
        color: var(--colour-heading);
        font-size: 1rem;
    }

    > div:last-child {
        display: flex;
        justify-content: flex-end;
    }
`;

/**
 * Cards a side holds, as one small deck with the count on it, under `caption`
 * if any. Clicked, it opens to show them all, copies of one card stacked, in
 * the order each was first taken.
 */
export function CardHand({
    ids,
    id,
    empty,
    caption,
}: {
    readonly ids: readonly string[];
    readonly id?: string;
    readonly empty: string;
    readonly caption?: string;
}) {
    const [open, setOpen] = useState(false);
    const deck = useRef<HTMLSpanElement>(null);
    const dialog = useRef<HTMLDialogElement>(null);
    const heading = useId();
    useLayoutEffect(() => {
        deck.current?.replaceChildren(cardDeck(ids, HELD_SCALE));
    }, [ids]);
    useEffect(() => {
        const element = dialog.current;
        if (element === null) return;
        if (open && !element.open) element.showModal();
        if (!open && element.open) element.close();
    }, [open]);
    // Gone with the cards, so it is not found open when they come back.
    if (ids.length === 0 && open) setOpen(false);
    if (ids.length === 0) return <None id={id}>{empty}</None>;
    const label = `${ids.length} upgrade ${ids.length === 1 ? "card" : "cards"}`;
    return (
        <div id={id}>
            {caption !== undefined && <None>{caption}</None>}
            <Deck type="button" className="card-deck" title={`${label}: show them`} onClick={() => setOpen(true)}>
                {/* The faces are a picture of the count: what is read out is the count itself. */}
                <span ref={deck} aria-hidden="true" style={{ display: "inline-flex" }} />
                <Unseen>{label}</Unseen>
            </Deck>
            <Dialog
                ref={dialog}
                aria-labelledby={heading}
                onCancel={(event) => {
                    event.preventDefault();
                    setOpen(false);
                }}
                // However it was closed, so the deck can open it again.
                onClose={() => setOpen(false)}
                onKeyDown={(event) => event.stopPropagation()}
                // A click on the backdrop lands on the dialog itself, outside its box.
                onClick={(event) => {
                    const box = event.currentTarget.getBoundingClientRect();
                    const outside =
                        event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
                    if (event.target === event.currentTarget && outside) setOpen(false);
                }}
            >
                <h2 id={heading}>{`${label} held`}</h2>
                {/* Only while open, so the faces are not in the page twice. */}
                {open && (
                    <Held role="group" aria-label="every card held">
                        {piles(ids).map((pile) => (
                            <UpgradeCard key={pile.id} id={pile.id} scale={HELD_SCALE} count={pile.count} />
                        ))}
                    </Held>
                )}
                <div>
                    <Button onClick={() => setOpen(false)}>Close</Button>
                </div>
            </Dialog>
        </div>
    );
}

const Choice = styled.button`
    padding: 0;
    border: none;
    border-radius: 10px;
    background: none;
    cursor: pointer;
    transition: transform 0.1s;

    &:hover {
        background: none;
        transform: translateY(-4px);
    }

    &:focus-visible {
        outline: 2px solid var(--colour-primary-border);
        outline-offset: 3px;
    }
`;

/** A hand to pick one card from, large. */
export function CardPick({ hand, onPick }: { readonly hand: readonly string[]; readonly onPick: (id: string) => void }) {
    return (
        <Row id="cardPick" role="group" aria-label="Pick an upgrade card">
            {hand.map((id) => (
                <Choice key={id} type="button" data-pick={id} title={`Take ${cardById(id)?.name ?? id}`} onClick={() => onPick(id)}>
                    <UpgradeCard id={id} scale={PICK_SCALE} />
                </Choice>
            ))}
        </Row>
    );
}

/** A cost's name in its colour, as the cards write it. */
export function ResourceWord({ resource, long = false }: { readonly resource: keyof typeof RESOURCE_COLOURS; readonly long?: boolean }) {
    return <span style={{ color: RESOURCE_COLOURS[resource] }}>{long && resource === "build" ? "build time" : resource}</span>;
}
