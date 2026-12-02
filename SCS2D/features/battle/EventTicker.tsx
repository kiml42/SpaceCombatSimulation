import { styled } from "@linaria/react";
import { useSampled } from "~/features/battle/useSampled";
import type { BattleView } from "~/host/battleView";
import { teamColour } from "~/render/teams";

const List = styled.ol`
    position: absolute;
    top: 0;
    right: var(--strips-left, 0);
    max-width: 18rem;
    margin: 0;
    padding: 0.3rem 0.5rem;
    border: 1px solid var(--colour-border);
    border-width: 0 0 1px 1px;
    background: #0b0f16d9;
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

/** The newest events shown. */
const SHOWN = 5;
/** How far before an event a click winds the battle, s: enough to see it coming. */
const LEAD = 2;

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** What has decided the battle so far, newest first: a click winds back to just before one and picks out its ship. */
export function EventTicker({ view }: { readonly view: BattleView | null }) {
    const reached = useSampled(() => view?.reached ?? 0);
    useSampled(() => view?.events.length ?? 0);
    if (view === null) return null;
    const events = view.events.filter((event) => event.step <= reached);
    if (events.length === 0) return null;
    const dt = view.battle?.dt ?? 1 / 60;
    return (
        <List id="battleEvents" aria-label="What has happened">
            {events
                .slice(-SHOWN)
                .reverse()
                .map((event, i) => (
                    <li key={`${event.step}:${i}`}>
                        <button
                            type="button"
                            title="Wind back to just before this"
                            onClick={() => {
                                view.seek(Math.max(0, event.step - Math.round(LEAD / dt)));
                                if (event.ship >= 0) view.pick([event.ship]);
                            }}
                        >
                            <time>{clock(event.time)}</time>
                            <span style={{ color: event.team < 0 ? undefined : teamColour(event.team, view.sides) }}>{event.text}</span>
                        </button>
                    </li>
                ))}
        </List>
    );
}
