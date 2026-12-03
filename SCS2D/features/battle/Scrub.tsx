import { styled } from "@linaria/react";
import { useEffect, useRef, useState } from "react";
import { useSampled } from "~/features/battle/useSampled";
import type { BattleView } from "~/host/battleView";
import { teamColour } from "~/render/teams";
import type { BattleEvent } from "~/scenarios/battleEvents";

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

/** Where the events fall along the bar, just under it, inset by about a thumb's half width at either end, as the thumb is. */
const Marks = styled.span`
    position: absolute;
    top: calc(100% - 4px);
    right: 8px;
    left: 8px;
    height: 8px;

    > button {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 6px;
        margin-left: -3px;
        padding: 0;
        border: none;
        background: none;
        cursor: pointer;
    }

    > button i {
        display: block;
        width: 2px;
        height: 100%;
        margin: 0 auto;
        border-radius: 1px;
    }
`;

/** The events at one mark, shown under the bar, over the battle, while the mark is pointed at. */
const Said = styled.ol`
    position: absolute;
    top: 100%;
    z-index: 5;
    width: max-content;
    max-width: 18rem;
    margin: 0;
    padding: 0.3rem 0.5rem;
    border: 1px solid var(--colour-border);
    border-radius: 4px;
    background: #0b0f16f0;
    font-size: 0.8rem;
    list-style: none;

    button {
        display: flex;
        gap: 0.4rem;
        width: 100%;
        padding: 0.05rem 0.2rem;
        border: none;
        background: none;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
    }

    button:hover {
        background: #ffffff14;
    }

    time {
        color: var(--colour-muted);
        font-variant-numeric: tabular-nums;
    }
`;

/** Events this close along the bar, as a share of it, are one mark: they happened as good as together. */
const TOGETHER = 0.01;
/** How far before an event a click winds the battle, s: enough to see it coming. */
const LEAD = 2;

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** `events`, in step order, gathered into marks of those as good as together on a bar of `reached` steps. */
function gathered(events: readonly BattleEvent[], reached: number): BattleEvent[][] {
    const marks: BattleEvent[][] = [];
    for (const event of events) {
        const last = marks.at(-1);
        if (last !== undefined && (event.step - last[0]!.step) / reached <= TOGETHER) last.push(event);
        else marks.push([event]);
    }
    return marks;
}

/**
 * Winds the battle back or on, with what decided it marked under it: pointed
 * at, a mark says what happened there, and a click on that winds back to just
 * before it. Held, it pauses the battle, and the thumb stays where it is dragged.
 */
export function Scrub({ view }: { readonly view: BattleView | null }) {
    const reached = useSampled(() => view?.reached ?? 0);
    const at = useSampled(() => view?.at ?? 0);
    // Re-drawn as events come, and as a wind back and an order forget some.
    useSampled(() => view?.events.length ?? 0);
    const [dragged, setDragged] = useState<number | null>(null);
    const [shown, setShown] = useState<number | null>(null);
    const resume = useRef(false);
    const dragging = dragged !== null;

    // Let go wherever the pointer is, even off the bar.
    useEffect(() => {
        if (!dragging) return;
        const release = (): void => {
            setDragged(null);
            if (resume.current) view?.setRunning(true);
        };
        window.addEventListener("pointerup", release);
        return () => window.removeEventListener("pointerup", release);
    }, [dragging, view]);

    const marks =
        view === null || reached === 0
            ? []
            : gathered(
                  view.events.filter((event) => event.step <= reached),
                  reached,
              );
    const open = shown !== null ? marks[shown] : undefined;
    const where = (event: BattleEvent): string => `${(100 * event.step) / reached}%`;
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
            <Marks id="scrubEvents" onPointerLeave={() => setShown(null)}>
                {marks.map((mark, i) => (
                    <button
                        key={`${mark[0]!.step}:${i}`}
                        type="button"
                        data-kind={mark[0]!.kind}
                        aria-label={mark.map((event) => `${clock(event.time)} ${event.text}`).join("; ")}
                        aria-expanded={shown === i}
                        style={{ left: where(mark[0]!) }}
                        onPointerEnter={() => setShown(i)}
                        onFocus={() => setShown(i)}
                        onClick={() => setShown(shown === i ? null : i)}
                    >
                        <i style={{ background: teamColour(mark[0]!.team, view!.sides) }} />
                    </button>
                ))}
                {open !== undefined && view !== null && (
                    <Said
                        aria-label="What happened here"
                        // From its mark towards the middle of the bar, so it stays on screen at either end.
                        style={
                            open[0]!.step / reached < 0.5
                                ? { left: where(open[0]!) }
                                : { left: where(open[0]!), transform: "translateX(-100%)" }
                        }
                    >
                        {open.map((event, i) => (
                            <li key={`${event.step}:${i}`}>
                                <button
                                    type="button"
                                    title="Wind back to just before this"
                                    onClick={() => {
                                        view.seek(Math.max(0, event.step - Math.round(LEAD / (view.battle?.dt ?? 1 / 60))));
                                        if (event.ship >= 0) view.pick([event.ship]);
                                        setShown(null);
                                    }}
                                >
                                    <time>{clock(event.time)}</time>
                                    <span style={{ color: event.team < 0 ? undefined : teamColour(event.team, view.sides) }}>
                                        {event.text}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </Said>
                )}
            </Marks>
        </Track>
    );
}
