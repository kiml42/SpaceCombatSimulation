import { styled } from "@linaria/react";
import { useEffect, useRef, useState } from "react";
import { useSampled } from "~/features/battle/useSampled";
import type { BattleView } from "~/host/battleView";
import { teamColour } from "~/render/teams";

const Track = styled.span`
    position: relative;
    display: inline-flex;
    flex: 1 1 8rem;
    min-width: 6rem;
    max-width: 24rem;

    input {
        flex: 1;
        min-width: 0;
    }
`;

/** Where the events fall along the bar, inset by about a thumb's half width at either end, as the thumb is. */
const Marks = styled.span`
    position: absolute;
    inset: 0 8px;
    pointer-events: none;

    i {
        position: absolute;
        top: 15%;
        bottom: 15%;
        width: 2px;
        margin-left: -1px;
        border-radius: 1px;
    }
`;

/** Winds the battle back or on, with what decided it marked along it. Held, it pauses the battle, and the thumb stays where it is dragged. */
export function Scrub({ view }: { readonly view: BattleView | null }) {
    const reached = useSampled(() => view?.reached ?? 0);
    const at = useSampled(() => view?.at ?? 0);
    // Re-drawn as events come, and as a wind back and an order forget some.
    useSampled(() => view?.events.length ?? 0);
    const [dragged, setDragged] = useState<number | null>(null);
    const resume = useRef(false);
    const dragging = dragged !== null;

    // Let go anywhere, not only over the bar.
    useEffect(() => {
        if (!dragging) return;
        const release = (): void => {
            setDragged(null);
            if (resume.current) view?.setRunning(true);
        };
        window.addEventListener("pointerup", release);
        return () => window.removeEventListener("pointerup", release);
    }, [dragging, view]);

    const events = view === null || reached === 0 ? [] : view.events.filter((event) => event.step <= reached);
    return (
        <Track>
            <input
                id="scrub"
                type="range"
                aria-label="Wind the battle back or on"
                min={0}
                max={reached}
                value={dragged ?? at}
                onPointerDown={() => {
                    resume.current = view?.running ?? false;
                    view?.setRunning(false);
                    setDragged(at);
                }}
                onChange={(event) => {
                    const step = Number(event.target.value);
                    if (dragging) setDragged(step);
                    view?.seek(step);
                }}
            />
            <Marks id="scrubEvents" aria-hidden="true">
                {events.map((event, i) => (
                    <i
                        key={`${event.step}:${i}`}
                        data-kind={event.kind}
                        style={{ left: `${(100 * event.step) / reached}%`, background: teamColour(event.team, view!.sides) }}
                    />
                ))}
            </Marks>
        </Track>
    );
}
