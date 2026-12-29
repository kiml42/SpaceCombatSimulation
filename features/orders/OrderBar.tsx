import { styled } from "@linaria/react";
import { useCallback, useMemo, useState, type MouseEvent } from "react";
import { useLibrary } from "~/features/storage/useLibrary";
import { ANYWHERE, type BattleView, type Verb } from "~/host/battleView";
import { choices, remodels, type Remodel } from "~/host/designChoices";
import { byCategory } from "~/editor/library";
import { viewOf } from "~/render/picking";
import type { Snapshot } from "~/sim/index";
import { NO_TARGET, OrderCancelCondition } from "~/sim/ships";
import type { OrderState } from "./orderState";
import { Button, ToggleButton } from "~/ui/buttons/Button";
import { MoreMenu } from "~/ui/buttons/MoreMenu";
import { useSmallScreen } from "~/features/layout/useSmallScreen";
import { clampOnBlur } from "~/ui/fields/clamp";

// Over the battle rather than beside it, so picking a ship out never resizes the view under the pointer.
const Bar = styled.div`
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    padding: 0.4rem 0.9rem;
    border-top: 1px solid var(--colour-border);
    background: #0b0f16d9;

    select {
        max-width: 12rem;
    }

    input {
        width: 5rem;
    }

    label {
        display: flex;
        gap: 0.3rem;
        align-items: center;
        color: var(--colour-muted);
    }

    @media (width <= 800px), (height <= 500px) {
        flex-wrap: nowrap;
        overflow-x: auto;
        padding: 0.4rem 0.6rem;
        white-space: nowrap;

        > * {
            flex-shrink: 0;
        }

        /* First, so it is on screen however far along the verbs go. */
        > [id="orderMore"] {
            order: -1;
        }
    }
`;

const Warn = styled.span`
    color: var(--colour-warning);
`;

const Queue = styled.ol`
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem 0.9rem;
    margin: 0;
    padding: 0;
    list-style-position: inside;

    @media (width <= 800px), (height <= 500px) {
        flex-wrap: nowrap;
    }
`;

const VERBS: readonly { readonly verb: Verb; readonly label: string; readonly title: string }[] = [
    { verb: "attack", label: "Attack", title: "Attack the next ship clicked (K); Ctrl to add to its orders" },
    { verb: "defend", label: "Defend", title: "Defend the next friend clicked (D)" },
    { verb: "ram", label: "Ram", title: "Ram the next ship clicked (R)" },
    { verb: "dock", label: "Dock", title: "Dock with the next friend clicked, and take on all it can give (H)" },
    {
        verb: "scavenge",
        label: "Scavenge",
        title: "Fill its claw from the next ship or asteroid clicked, friend or foe (G); right-click an asteroid or wreck for the same. Told then to attack, defend or go somewhere, it takes the wreck along, until Stop",
    },
    { verb: "deliver", label: "Deliver", title: "Give the next friend clicked all it can spare, through its port (U)" },
    {
        verb: "flee",
        label: "Flee",
        title: "Run from the next enemy clicked, or hide behind the next friend or wreck; Enter runs from every enemy. Until told otherwise (W)",
    },
];

const FINISHES: readonly [OrderCancelCondition, string][] = [
    [OrderCancelCondition.CompleteDisable, "until disabled"],
    [OrderCancelCondition.CompletelyDead, "until destroyed"],
    [OrderCancelCondition.Disarm, "until disarmed"],
    [OrderCancelCondition.NoEngines, "until its engines are out"],
    [OrderCancelCondition.DisarmOrNoEngines, "until disarmed or engines out"],
];

/** What a box says, if it says something that may be told: empty or out of range is doctrine's. */
function told(text: string, positive: boolean): number | undefined {
    const value = text.trim() === "" ? NaN : Number(text);
    return Number.isFinite(value) && (positive ? value > 0 : value >= 0) ? value : undefined;
}

export interface OrderBarProps {
    readonly view: BattleView;
    readonly state: OrderState;
    readonly shown: () => Snapshot | null;
    readonly doctrineOpen?: boolean;
    /** Open or close their doctrine; not offered without it. */
    readonly onDoctrine?: () => void;
    /** Whether they may be remodelled to a design in the library. */
    readonly remodels?: boolean;
    /** Open the ship editor on the picked ships; not offered without it. */
    readonly onRedesign?: (ships: readonly number[]) => void;
}

/**
 * The orders for the picked ships: a button a verb, each arming the next click on a ship, what an attack
 * finishes on, how far off and how fast to hold, Stop, the doctrine, a remodel, and for one ship what it
 * has been told, each order with a ✕ to take it back.
 */
export function OrderBar({ view, state, shown, doctrineOpen = false, onDoctrine, remodels: remodelled = true, onRedesign }: OrderBarProps) {
    const [finish, setFinish] = useState(OrderCancelCondition.CompleteDisable);
    const [distance, setDistance] = useState("");
    const [speed, setSpeed] = useState("");
    const small = useSmallScreen();
    const measured = useCallback(
        (bar: HTMLDivElement) => {
            const watched = new ResizeObserver(() => view.setOrdersHeight(bar.offsetHeight));
            watched.observe(bar);
            return () => {
                watched.disconnect();
                view.setOrdersHeight(0);
            };
        },
        [view],
    );
    if (state.side === null) return null;

    const toProbe = (kind: "approachProbe" | "fleeProbe", event: MouseEvent): void => {
        if (state.picked.length === 0) return;
        const append = event.ctrlKey || event.metaKey || event.shiftKey;
        view.issue({ kind: "order", ships: [...state.picked], order: { kind, target: NO_TARGET }, append });
    };

    const finishes = (
        <select
            id="cancelOn"
            aria-label="What finishes an attack"
            title="What finishes an attack given with the button"
            value={finish}
            onChange={(event) => setFinish(Number(event.target.value) as OrderCancelCondition)}
        >
            {FINISHES.map(([value, text]) => (
                <option key={value} value={value}>
                    {text}
                </option>
            ))}
        </select>
    );
    const stop = (
        <Button
            id="stop"
            title="Clear their orders, back to doctrine, and let go of any wreck in the claw (S)"
            onClick={() => state.picked.length > 0 && view.issue({ kind: "stop", ships: [...state.picked] })}
        >
            Stop
        </Button>
    );

    const hold = (nextDistance: string, nextSpeed: string): void => {
        const d = told(nextDistance, false);
        const s = told(nextSpeed, true);
        view.hold({ ...(d === undefined ? {} : { distance: d }), ...(s === undefined ? {} : { speed: s }) });
    };
    // Only an attack or defence holds a distance, and a ram a speed too.
    const armed = state.armed;
    const optional = armed !== null && ANYWHERE.has(armed);

    return (
        <Bar ref={measured} id="orderBar" role="toolbar" aria-label="Orders">
            {VERBS.map(({ verb, label, title }) => (
                <span key={verb}>
                    <ToggleButton
                        title={title}
                        pressed={armed === verb}
                        onPressedChange={(pressed) => view.arm(pressed ? verb : null, finish)}
                    >
                        {label}
                    </ToggleButton>
                    {verb === "attack" && !small && <> {finishes}</>}
                </span>
            ))}
            {state.probe !== null && (
                <Button
                    id="approachProbe"
                    title="Stay in the FTL probe's circle, clear of it and of the edge, waiting outside until it comes; Ctrl to add to its orders"
                    onClick={(event) => toProbe("approachProbe", event)}
                >
                    Approach probe
                </Button>
            )}
            {state.probe === "here" && (
                <Button
                    id="fleeProbe"
                    title="Get out of the FTL probe's circle, and stay out; Ctrl to add to its orders"
                    onClick={(event) => toProbe("fleeProbe", event)}
                >
                    Flee probe
                </Button>
            )}
            <MoreMenu id="orderMore" folded={small} label="More orders" side="top">
                {small && finishes}
                <label title="How far off every attack or defence given holds its target, metres from its skin; empty for doctrine's, as it changes">
                    hold
                    <input
                        id="holdDistance"
                        type="number"
                        min={0}
                        step={10}
                        placeholder="doctrine"
                        value={distance}
                        disabled={armed !== null && armed !== "attack" && armed !== "defend"}
                        onChange={(event) => {
                            setDistance(event.target.value);
                            hold(event.target.value, speed);
                        }}
                        onBlur={clampOnBlur((value) => {
                            setDistance(value);
                            hold(value, speed);
                        })}
                    />
                    m
                </label>
                <label title="How fast every attack, defence or ram given closes, metres a second; empty for doctrine's, as it changes">
                    at
                    <input
                        id="holdSpeed"
                        type="number"
                        min={0}
                        step={5}
                        placeholder={state.speed}
                        value={speed}
                        disabled={armed !== null && armed !== "attack" && armed !== "defend" && armed !== "ram"}
                        onChange={(event) => {
                            setSpeed(event.target.value);
                            hold(distance, event.target.value);
                        }}
                        onBlur={clampOnBlur((value) => {
                            setSpeed(value);
                            hold(distance, value);
                        })}
                    />
                    m/s
                </label>
                {!small && stop}
                {onDoctrine !== undefined && (
                    <ToggleButton
                        id="doctrine"
                        title="How they fight, over what their designs say (P)"
                        pressed={doctrineOpen}
                        onPressedChange={onDoctrine}
                    >
                        Doctrine
                    </ToggleButton>
                )}
                {/* Put back to what they are whenever the picking changes. */}
                {remodelled && (
                    <RemodelPicker
                        key={JSON.stringify([state.picked, state.designs, state.hasRobots])}
                        view={view}
                        state={state}
                        shown={shown}
                    />
                )}
                {onRedesign !== undefined && state.hasRobots && (
                    <Button
                        id="redesign"
                        title="Change their design in the ship editor, with the battle paused, for their robots to build"
                        disabled={!state.oneDesign}
                        onClick={() => onRedesign(state.picked)}
                    >
                        Redesign
                    </Button>
                )}
            </MoreMenu>
            {small && stop}
            {armed !== null && <Warn>{`click a ship to ${armed} · Ctrl to queue · Esc${optional ? " · or" : ""}`}</Warn>}
            {optional && (
                <Button
                    id="nearest"
                    title="Without a target: wherever its doctrine would choose (Enter); Ctrl to queue"
                    onClick={(event) => view.nearest(event.ctrlKey || event.metaKey || event.shiftKey)}
                >
                    Nearest (Enter)
                </Button>
            )}
            {state.queue !== null && state.queue.orders.length > 0 && state.queue.held && (
                <Warn id="held">
                    {state.queue.mendable
                        ? "⚠ Its core is out: these orders wait until its robots mend it."
                        : "⚠ Its core is out, and it has no robots to mend it: these orders will not be carried out."}
                </Warn>
            )}
            {state.queue !== null && state.queue.orders.length > 0 && (
                <Queue id="queue" aria-label="Its orders">
                    {state.queue.orders.map((text, index) => (
                        <li key={`${index}:${text}`}>
                            {text}{" "}
                            <Button
                                variant="icon"
                                title="Take this order back"
                                aria-label={`Take back ${text}`}
                                onClick={() => view.issue({ kind: "drop", ship: state.queue!.ship, index })}
                            >
                                ✕
                            </Button>
                        </li>
                    ))}
                </Queue>
            )}
        </Bar>
    );
}

/**
 * What the picked ships are built to, and what else they could be: a choice shown, not given, until
 * Remodel is pressed. Only ships with robots can rebuild themselves.
 */
function RemodelPicker({
    view,
    state,
    shown,
}: {
    readonly view: BattleView;
    readonly state: OrderState;
    readonly shown: () => Snapshot | null;
}) {
    const { ships: library } = useLibrary();
    const [chosen, setChosen] = useState("");
    const offered = useMemo<Remodel[]>(() => {
        const at = shown();
        if (!state.hasRobots || at === null) return [];
        return remodels(
            state.picked.map((i) => viewOf(at, i)).filter((ship) => ship !== null),
            choices(library),
        );
    }, [state, shown, library]);
    const current = state.designs.every((name) => name === state.designs[0]) ? (state.designs[0] ?? "") : "mixed designs";
    const fit = chosen === "" ? undefined : offered[Number(chosen)];

    return (
        <>
            <select
                id="remodelTo"
                aria-label="Remodel to"
                title="What they are built to; choose another and Remodel to refit them, their robots building it as they fight on"
                value={chosen}
                disabled={offered.length === 0}
                onChange={(event) => setChosen(event.target.value)}
            >
                <option value="">{current}</option>
                {byCategory(
                    offered.map((remodel, n) => ({ ...remodel, n })),
                    ({ choice }) => choice.blueprint.category,
                ).map(([category, group]) => (
                    <optgroup key={category} label={category}>
                        {group.map(({ choice, kept, of, bay, n }) => (
                            <option key={choice.label} value={n}>
                                {`${choice.label} · keeps ${Math.round((100 * kept) / Math.max(1, of))}%${bay ? "" : " · ⚠ no robot bay"}`}
                            </option>
                        ))}
                    </optgroup>
                ))}
            </select>
            {state.hasRobots && (
                <Button
                    id="remodel"
                    title="Refit them to the design chosen"
                    disabled={fit === undefined}
                    onClick={() =>
                        fit !== undefined && view.issue({ kind: "remodel", ships: [...state.picked], blueprint: fit.choice.blueprint })
                    }
                >
                    Remodel
                </Button>
            )}
            {fit !== undefined && !fit.bay && (
                <Warn>⚠ It has no robot bay: the old bays stay until the end, so the remodel can never be finished.</Warn>
            )}
        </>
    );
}
