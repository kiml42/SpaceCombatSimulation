import { styled } from "@linaria/react";
import { useMemo } from "react";
import type { BattleView } from "~/host/battleView";
import { viewOf } from "~/render/picking";
import { standingOf, type Standable } from "~/scenarios/decision";
import type { Snapshot } from "~/sim/index";
import { pickedCard, type PickedCard } from "./pickedCard";
import { useSampled } from "./useSampled";

const Card = styled.div`
    padding: 0.4rem 0.7rem;
    border: 1px solid var(--colour-border);
    border-width: 0 1px 1px 0;
    background: #0b0f16d9;
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
    border-left-width: 3px;

    h2 {
        margin: 0;
        font-size: 0.85rem;
        color: var(--colour-heading);
    }

    p {
        margin: 0.1rem 0 0;
        color: var(--colour-muted);
    }

    p[data-warn] {
        color: var(--colour-warning);
    }
`;

/** Which ship is picked and how it stands, or how many of each design for several. */
export function ShipCard({ card }: { readonly card: PickedCard | null }) {
    if (card === null) return null;
    return (
        <Card id="shipCard" role="group" aria-label="Picked ship" style={{ borderLeftColor: card.colour }}>
            <h2>{card.title}</h2>
            {card.lines.map((line, i) => (
                <p key={i} data-warn={card.warn?.includes(i) === true ? "" : undefined}>
                    {line}
                </p>
            ))}
        </Card>
    );
}

/** The card for the ships picked in `view`, as last shown, read a few times a second. */
export function usePickedCard(view: BattleView | null, shown: () => Snapshot | null, battle: () => Standable | null): PickedCard | null {
    const text = useSampled(() => {
        const at = shown();
        const now = battle();
        if (view === null || at === null || view.picked.length === 0) return "";
        const ships = view.picked.map((i) => viewOf(at, i)).filter((ship) => ship !== null);
        const one = ships.length === 1 ? ships[0]! : null;
        const standing = one === null || one.ship === undefined || one.isDerelict || now === null ? null : standingOf(now, one.ship);
        const target = one?.ship === undefined || now === null ? undefined : now.ships.fightingOf(one.ship);
        const card = pickedCard(ships, at, standing, view.sides, target);
        return card === null ? "" : JSON.stringify(card);
    });
    return useMemo(() => (text === "" ? null : (JSON.parse(text) as PickedCard)), [text]);
}
