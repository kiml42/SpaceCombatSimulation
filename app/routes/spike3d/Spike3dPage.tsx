import { styled } from "@linaria/react";
import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { BackToMenu } from "~/features/menu/BackToMenu";
import { Button, ToggleButton } from "~/ui/buttons/Button";
import { LiveNumber, LiveText } from "~/ui/fields/LiveText";
import { SliderField } from "~/ui/fields/SliderField";
import { KIND_NAMES } from "~/skirmish/techTree";
import type { ShipModuleKind } from "~/sim/index";
import { reportOn, type Report } from "./control";
import { Engine, type Look } from "./engine";
import { boundsOf, fieldOf, orderOf } from "./geometry";
import { EMPTY, figuresOf, instancesOf, isPlate, layout, nameOf, reflected, trains, type Instance, type Part, type Ship } from "./model";
import { colourOf } from "./models";
import { settingsOf } from "./settings";
import { gunship, PALETTE } from "./starters";
import { keptShip, Store, type Axis, type State, type View } from "./store";

/** SPIKE: a ship editor in full 3D, to find out by using it whether designing in 3D is any fun. Not part of the game. */

const Page = styled.main`
    display: flex;
    flex-direction: column;
    height: 100%;
`;

const Bar = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
    padding: 0.35rem 0.6rem;
    border-bottom: 1px solid var(--colour-border);

    > strong {
        color: var(--colour-warning);
    }

    > i {
        width: 0.6rem;
    }

    label {
        display: flex;
        gap: 0.3rem;
        align-items: center;
        color: var(--colour-muted);
    }

    input[type="range"] {
        width: 12rem;
    }

    input[type="number"] {
        width: 4rem;
    }
`;

const Body = styled.div`
    display: flex;
    flex: 1;
    min-height: 0;
`;

const Side = styled.div`
    flex: 0 0 15rem;
    overflow: auto;
    padding: 0.5rem 0.7rem;
    border-right: 1px solid var(--colour-border);

    &[data-right] {
        flex-basis: 20rem;
        border-right: none;
        border-left: 1px solid var(--colour-border);
    }

    h2 {
        margin: 0.7rem 0 0.25rem;
        color: var(--colour-heading);
        font-size: inherit;
    }

    h2:first-child {
        margin-top: 0;
    }

    p {
        margin: 0.2rem 0;
        color: var(--colour-muted);
    }
`;

const Tiles = styled.div`
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.25rem;

    button {
        padding: 0.25rem 0.4rem;
        touch-action: none;
        text-align: left;
        user-select: none;
    }
`;

const Swatch = styled.span`
    display: inline-block;
    width: 0.7em;
    height: 0.7em;
    margin-right: 0.4em;
    border-radius: 2px;
`;

const View3d = styled.div`
    position: relative;
    flex: 1;
    min-width: 0;
    overflow: hidden;
`;

const Said = styled.output`
    position: absolute;
    bottom: 0.6rem;
    left: 50%;
    padding: 0.2rem 0.6rem;
    border-radius: 4px;
    background: rgb(11 15 22 / 85%);
    color: var(--colour-heading);
    transform: translateX(-50%);
    pointer-events: none;

    &:empty {
        display: none;
    }
`;

const Stack = styled.div`
    position: absolute;
    z-index: 2;
    display: flex;
    flex-direction: column;
    max-height: 60%;
    overflow: auto;
    padding: 0.3rem;
    border: 1px solid var(--colour-control-border);
    border-radius: 4px;
    background: var(--colour-background);

    > span {
        padding: 0 0.3rem 0.2rem;
        color: var(--colour-muted);
    }
`;

const Row = styled.button`
    display: block;
    width: 100%;
    padding: 0.05rem 0.35rem;
    border: none;
    border-radius: 3px;
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;

    &:hover {
        background: var(--colour-surface-hover);
    }

    &[aria-pressed="true"] {
        background: var(--colour-primary);
        color: #fff;
    }

    small {
        color: var(--colour-muted);
    }
`;

const Kind = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 0.3rem;
    color: var(--colour-muted);
    font-size: var(--font-size-small);
`;

const Numbers = styled.div`
    display: grid;
    grid-template-columns: 4.5rem 1fr 1fr 1fr;
    gap: 0.25rem;
    align-items: center;

    span {
        color: var(--colour-muted);
    }

    input {
        width: 100%;
        min-width: 0;
    }
`;

const Turns = styled.div`
    display: flex;
    gap: 0.25rem;
    align-items: center;
    margin-top: 0.4rem;

    span {
        width: 3rem;
        color: var(--colour-muted);
    }
`;

const Figures = styled.table`
    width: 100%;
    border-spacing: 0;

    th {
        color: var(--colour-muted);
        font-weight: 400;
        text-align: left;
    }

    td {
        color: var(--colour-heading);
        text-align: right;
    }

    [data-bad="true"] {
        color: var(--colour-danger);
    }
`;

const Bad = styled.p`
    color: var(--colour-danger) !important;
`;

const Good = styled.p`
    color: var(--colour-ok) !important;
`;

const VIEW_CHOICES: readonly { view: View; label: string; title: string }[] = [
    { view: "solid", label: "Solid", title: "1. As it is. Click again in the same place to pick what is behind" },
    { view: "through", label: "See-through", title: "2. Structure and armour are glass: a click goes through to what they cover" },
    { view: "slice", label: "Slice", title: "3. Cut across. Parts can be picked and dragged on the cut" },
    { view: "peel", label: "Peel", title: "4. Take the outside off, a layer at a time" },
    { view: "explode", label: "Blow apart", title: "5. Spread every part out from the middle" },
    { view: "lookIn", label: "Look in", title: "6. Whatever is between you and the part you picked turns to glass" },
];
const AXIS_CHOICES: readonly (readonly [Axis, string])[] = [
    ["x", "across"],
    ["y", "along"],
    ["z", "level"],
    ["camera", "facing you"],
];
const LOOKS: readonly (readonly [Look, string])[] = [
    ["corner", "Corner"],
    ["top", "Top"],
    ["side", "Side"],
    ["front", "Bow"],
];
const KEYS: readonly (readonly [string, string])[] = [
    ["Right-drag", "orbit (left too, off the ship)"],
    ["Middle-drag, wheel", "pan, zoom"],
    ["Click, click again", "pick, then what is behind"],
    ["Right-click", "list everything there"],
    ["Shift+wheel", "work the slice, peel or spread"],
    ["Drag a ring", "turn it, 15° at a time (Alt freely)"],
    ["Q E, A D, W S", "turn it 90° (Shift 15°)"],
    ["Arrows, PgUp/Dn", "nudge as you see it (Shift 0.1 m)"],
    ["1–6", "ways of looking"],
    ["F", "go to what is picked"],
    ["H, Shift+H, Alt+H", "hide, hide the rest, show all"],
    ["M, N", "mirror port, mirror below"],
    ["F, dragging a new part", "take the size of the face it is on"],
    ["Alt (dragging)", "leave the hull; size both ways"],
    ["Del, Ctrl+D, Ctrl+Z/Y", "delete, copy, undo/redo"],
];

/** What a gun fires and where: its arc is drawn round it, and this says what is in its way. */
function Aiming({ instance, store }: { readonly instance: Instance; readonly store: Store }) {
    const ship = useDeferredValue(store.state.ship);
    const field = useMemo(() => fieldOf(instance, layout(ship)), [instance, ship]);
    const { gun } = figuresOf(instance.part);
    if (field === null) return null;
    return (
        <p>
            {gun !== null && `${say(gun.calibre * 1000, 0)} mm, a shot every ${say(gun.period)} s. `}
            {field.patches.length === 0
                ? "Fixed: the ship aims it."
                : `It ${orderOf(instance.part)}. Covers ${say(field.sky * 100, field.sky < 0.02 ? 1 : 0)}% of the sky`}
            {field.blockers.length > 0 &&
                `; ${say((1 - field.share) * 100, 0)}% of its swing is blocked, by ${[...new Set(field.blockers.map(nameOf))].slice(0, 3).join(", ")}`}
        </p>
    );
}

/** Quarter turns as seen on the screen, with the keys that do the same. */
const TURNS = [
    ["eye", 1, "↺ Q", "Turn it anticlockwise (Q)"],
    ["eye", -1, "↻ E", "Turn it clockwise (E)"],
    ["up", 1, "→ A", "Swing its near side right (A)"],
    ["up", -1, "← D", "Swing its near side left (D)"],
    ["right", -1, "↑ W", "Tip its near side up (W)"],
    ["right", 1, "↓ S", "Tip its near side down (S)"],
] as const;

/** A list's heading: a turret is a gun like any other. */
const kindTitle = (kind: ShipModuleKind): string => (kind === "hullGun" ? "Gun" : kind === "hullBeam" ? "Beam" : KIND_NAMES[kind]);

const say = (value: number, places = 1): string => value.toLocaleString("en-GB", { maximumFractionDigits: places });

export function Spike3dPage() {
    const [store] = useState(() => new Store(keptShip() ?? gunship()));
    const state = useSyncExternalStore(store.subscribe, store.get);
    const host = useRef<HTMLDivElement>(null);
    const [engine, setEngine] = useState<Engine | null>(null);
    const settled = useDeferredValue(state.ship);
    const report = useMemo(() => reportOn(settled), [settled]);

    useEffect(() => {
        const made = new Engine(host.current!, store);
        setEngine(made);
        // For driving it from a script, as the pull request's try-out did.
        Object.assign(window, { spike3d: { engine: made, store } });
        return () => made.dispose();
    }, [store]);

    useEffect(() => {
        if (engine === null) return;
        const onKey = (event: KeyboardEvent): void => {
            const target = event.target as HTMLElement;
            if (target.closest("input:not([type=range]), textarea, select") !== null) return;
            if (keyed(event, store, engine)) event.preventDefault();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [engine, store]);

    const primary = store.primary();
    return (
        <Page>
            <Bar>
                <BackToMenu />
                <strong title="A throwaway trial of designing ships in 3D. What is made here cannot be flown.">
                    SPIKE: 3D ship editor
                </strong>
                <Button onClick={() => start(gunship(), store, engine)}>Gunship</Button>
                <Button onClick={() => start(EMPTY, store, engine)}>Empty</Button>
                <i />
                <Button disabled={state.undo === 0} onClick={() => store.undo()}>
                    Undo
                </Button>
                <Button disabled={state.redo === 0} onClick={() => store.redo()}>
                    Redo
                </Button>
                <i />
                <ToggleButton
                    pressed={state.mirrorY}
                    onPressedChange={(mirrorY) => store.set({ mirrorY })}
                    title="M. New parts get a copy on the other side. One on the centre line stays single"
                >
                    Mirror port
                </ToggleButton>
                <ToggleButton
                    pressed={state.mirrorZ}
                    onPressedChange={(mirrorZ) => store.set({ mirrorZ })}
                    title="N. New parts get a copy underneath. One on the middle deck stays single"
                >
                    Mirror below
                </ToggleButton>
                <ToggleButton
                    pressed={state.fit}
                    onPressedChange={(fit) => store.set({ fit })}
                    title="A new slab of armour takes the size of the face it is put on"
                >
                    Armour fits
                </ToggleButton>
                <label>
                    Grid
                    <select value={state.step} onChange={(event) => store.set({ step: Number(event.target.value) })}>
                        {[0, 0.1, 0.25, 0.5, 1].map((step) => (
                            <option key={step} value={step}>
                                {step === 0 ? "off" : `${step} m`}
                            </option>
                        ))}
                    </select>
                </label>
                <i />
                {LOOKS.map(([look, label]) => (
                    <Button key={look} onClick={() => engine?.look(look)}>
                        {label}
                    </Button>
                ))}
                <Button disabled={primary === null} onClick={() => engine?.focus()} title="F">
                    Go to it
                </Button>
            </Bar>
            <Bar>
                {VIEW_CHOICES.map(({ view, label, title }) => (
                    <ToggleButton key={view} pressed={state.looking.view === view} onPressedChange={() => store.view(view)} title={title}>
                        {label}
                    </ToggleButton>
                ))}
                <Working state={state} store={store} report={report} />
            </Bar>
            <Body>
                <Side>
                    <Palette engine={engine} />
                    <h2>Keys</h2>
                    <Figures>
                        <tbody>
                            {KEYS.map(([keys, does]) => (
                                <tr key={keys}>
                                    <th>
                                        {keys}
                                        <br />
                                        <small>&nbsp;{does}</small>
                                    </th>
                                </tr>
                            ))}
                        </tbody>
                    </Figures>
                </Side>
                <View3d>
                    <div ref={host} style={{ position: "absolute", inset: 0 }} />
                    <Said>{state.said}</Said>
                    {state.stack !== null && (
                        <Stack
                            style={{ left: state.stack.x + 8, top: Math.max(4, state.stack.y - 10) }}
                            role="menu"
                            aria-label="Everything here"
                        >
                            <span>nearest first</span>
                            {state.stack.hits.map(({ instance }) => (
                                <Row
                                    key={instance.key}
                                    role="menuitem"
                                    onPointerEnter={() => store.set({ hover: instance.key })}
                                    onPointerLeave={() => store.set({ hover: null })}
                                    onClick={() => {
                                        store.set({ hover: null });
                                        store.select([instance.key], true);
                                    }}
                                >
                                    <Swatch style={{ background: colourOf(instance.part) }} />
                                    {nameOf(instance.part)} <small>{whereabouts(instance.part, state.ship)}</small>
                                </Row>
                            ))}
                        </Stack>
                    )}
                </View3d>
                <Side data-right>
                    {primary !== null && (
                        <Picked key={primary.part.id} instance={primary} store={store} engine={engine} count={state.selection.length} />
                    )}
                    <PartList engine={engine} state={state} store={store} depth={report.depth} />
                    <Findings report={report} store={store} push={state.push} />
                </Side>
            </Body>
        </Page>
    );
}

function start(ship: Ship, store: Store, engine: Engine | null): void {
    engine?.cancel();
    store.load(ship);
    engine?.look("corner");
}

function keyed(event: KeyboardEvent, store: Store, engine: Engine): boolean {
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
        if (key === "z") {
            if (event.shiftKey) store.redo();
            else store.undo();
        } else if (key === "y") store.redo();
        else if (key === "d") store.duplicate();
        else return false;
        return true;
    }
    const view = VIEW_CHOICES[Number(key) - 1];
    if (view !== undefined) store.view(view.view);
    else if (key === "delete" || key === "backspace") store.remove();
    else if (key === "escape") {
        if (store.state.carrying !== null || store.state.stack !== null) engine.cancel();
        else store.select([]);
    } else if (key === "f" && store.state.carrying === null) engine.focus();
    else if (key === "h" && event.altKey) store.showAll();
    else if (key === "h") store.hide(event.shiftKey);
    else if (key === "m") store.set({ mirrorY: !store.state.mirrorY });
    else if (key === "n") store.set({ mirrorZ: !store.state.mirrorZ });
    else return engine.key(event);
    return true;
}

/** What the way of looking can be worked by. */
function Working({ state, store, report }: { readonly state: State; readonly store: Store; readonly report: Report }) {
    const { looking, ship } = state;
    if (looking.view === "slice") {
        const { min, max } = ship.parts.length > 0 ? boundsOf(layout(ship)) : { min: { x: -5, y: -5, z: -5 }, max: { x: 5, y: 5, z: 5 } };
        const [least, most] = looking.axis === "camera" ? [-20, 20] : [min[looking.axis], max[looking.axis]];
        return (
            <>
                <i />
                {AXIS_CHOICES.map(([axis, label]) => (
                    <ToggleButton
                        key={axis}
                        pressed={looking.axis === axis}
                        onPressedChange={() => {
                            store.look({ axis, slice: 0 });
                            store.reveal();
                        }}
                    >
                        {label}
                    </ToggleButton>
                ))}
                <label title="Shift and the wheel move it too">
                    at
                    <input
                        type="range"
                        aria-label="Where the slice is"
                        min={least}
                        max={most}
                        step={0.25}
                        value={looking.slice}
                        onChange={(event) => store.look({ slice: Number(event.target.value) })}
                    />
                    {looking.slice.toFixed(2)} m
                </label>
            </>
        );
    }
    if (looking.view === "peel") {
        const layers = Math.max(0, ...report.depth.values()) + 1;
        return (
            <label title="Shift and the wheel work it too">
                layers off
                <input
                    type="range"
                    aria-label="Layers off"
                    min={0}
                    max={Math.max(0, layers - 1)}
                    step={1}
                    value={looking.peel}
                    onChange={(event) => store.look({ peel: Number(event.target.value) })}
                />
                {looking.peel} of {layers}
            </label>
        );
    }
    if (looking.view === "explode")
        return (
            <label title="Shift and the wheel work it too">
                how far
                <input
                    type="range"
                    aria-label="How far apart"
                    min={0}
                    max={3}
                    step={0.05}
                    value={looking.explode}
                    onChange={(event) => store.look({ explode: Number(event.target.value) })}
                />
            </label>
        );
    if (looking.view === "lookIn" && state.selection.length === 0)
        return <label>pick something from the list, or right-click the ship</label>;
    return null;
}

function Palette({ engine }: { readonly engine: Engine | null }) {
    return (
        <>
            {PALETTE.map((group) => (
                <div key={group.title}>
                    <h2>{group.title}</h2>
                    <Tiles>
                        {group.offers.map((offer) => (
                            <Button
                                key={offer.key}
                                data-offer={offer.key}
                                title={`${offer.title}. Drag it on, or click it and then the ship`}
                                onPointerDown={(event) => {
                                    if (event.button !== 0) return;
                                    event.currentTarget.releasePointerCapture(event.pointerId);
                                    engine?.take(offer);
                                }}
                            >
                                <Swatch style={{ background: colourOf({ kind: offer.kind, size: offer.size } as Part) }} />
                                {offer.label}
                            </Button>
                        ))}
                    </Tiles>
                </div>
            ))}
        </>
    );
}

function Picked({
    instance,
    store,
    count,
    engine,
}: {
    readonly engine: Engine | null;
    readonly instance: Instance;
    readonly store: Store;
    readonly count: number;
}) {
    const { part, key } = instance;
    const here = reflected(part, instance.side);
    const figures = figuresOf(part);
    const edit = (change: (now: Part) => Part): void => store.edit([key], change, `field ${key}`);
    const box = (which: "pos" | "size", axis: number, label: string) => (
        <LiveNumber
            key={label}
            aria-label={label}
            value={Math.round(here[which][axis]! * 1000) / 1000}
            step={store.state.step || 0.1}
            {...(which === "size" ? { min: 0.05 } : {})}
            onStart={() => store.endGesture()}
            onDone={() => store.endGesture()}
            onEdit={(value) => {
                if (which === "size") store.resize(key, axis, value, `field ${key}`);
                else
                    edit((now) => {
                        const next: [number, number, number] = [...now.pos];
                        next[axis] = value;
                        return { ...now, pos: next };
                    });
            }}
        />
    );
    if (count > 1)
        return (
            <>
                <h2>{count} parts picked</h2>
                <Tools store={store} engine={engine} />
            </>
        );
    return (
        <section aria-label="Picked part">
            <h2>
                <Swatch style={{ background: colourOf(part) }} />
                {nameOf(part)}
            </h2>
            <Numbers>
                <span>name</span>
                <div style={{ gridColumn: "2 / -1" }}>
                    <LiveText
                        aria-label="name"
                        value={nameOf(part)}
                        onStart={() => store.endGesture()}
                        onDone={() => store.endGesture()}
                        onType={(name) => edit((now) => ({ ...now, name }))}
                    />
                </div>
                <span title="The way it faces, across, and up, on its own axes">size</span>
                {box("size", 0, "length")}
                {box("size", 1, "width")}
                {box("size", 2, "height")}
                <span title="Forward, to port, and up, on the ship's">position</span>
                {box("pos", 0, "position x")}
                {box("pos", 1, "position y")}
                {box("pos", 2, "position z")}
            </Numbers>
            {settingsOf(part).map((setting) => (
                <SliderField
                    key={setting.key}
                    id={`set-${setting.key}`}
                    label={setting.label}
                    title={setting.label}
                    min={setting.min}
                    max={setting.max}
                    step={setting.step}
                    value={setting.value}
                    unit={setting.unit ?? ""}
                    onChange={(value) => edit((now) => ({ ...now, settings: { ...now.settings, [setting.key]: value * setting.scale } }))}
                    onEnd={() => store.endGesture()}
                />
            ))}
            <p>
                <label>
                    <input
                        type="checkbox"
                        checked={part.mirrorY}
                        onChange={(event) => edit((now) => ({ ...now, mirrorY: event.target.checked }))}
                    />{" "}
                    mirrored to port
                </label>{" "}
                <label>
                    <input
                        type="checkbox"
                        checked={part.mirrorZ}
                        onChange={(event) => edit((now) => ({ ...now, mirrorZ: event.target.checked }))}
                    />{" "}
                    below
                </label>
            </p>
            {figures.problem !== null ? (
                <Bad>{figures.problem}</Bad>
            ) : (
                <p>
                    {say(figures.mass / 1000)} t{figures.thrust > 0 && `, pushes ${say(figures.thrust / 1000, 0)} kN`}
                    {figures.fuel > 0 && `, ${say(figures.fuel / 1000)} t of fuel`}
                    {figures.metal > 0 && `, ${say(figures.metal / 1000)} t of metal`}
                </p>
            )}
            {trains(part.kind) && <Aiming instance={instance} store={store} />}
            <Tools store={store} engine={engine} />
        </section>
    );
}

function Tools({ store, engine }: { readonly store: Store; readonly engine: Engine | null }) {
    const [thickness, setThickness] = useState(1);
    return (
        <>
            <Turns role="group" aria-label="Turn it 90°">
                <span title="Or drag one of the rings round it">turn</span>
                {TURNS.map(([way, by, label, title]) => (
                    <Button key={title} variant="icon" title={title} aria-label={title} onClick={() => engine?.quarter(way, by)}>
                        {label}
                    </Button>
                ))}
            </Turns>
            <p>
                <Button onClick={() => store.duplicate()}>Copy</Button> <Button onClick={() => store.remove()}>Delete</Button>{" "}
                <Button onClick={() => store.hide()}>Hide</Button> <Button onClick={() => store.hide(true)}>Hide the rest</Button>
                <br />
                <Button
                    style={{ marginTop: "0.3rem" }}
                    title="Six slabs closing a box round what is picked, but for any side with something in the way"
                    onClick={() => store.armour(thickness, 5)}
                >
                    Armour all round
                </Button>{" "}
                <input
                    type="number"
                    aria-label="Armour thickness"
                    style={{ width: "4rem" }}
                    value={thickness}
                    min={0.25}
                    step={0.25}
                    onChange={(event) => setThickness(Math.max(0.25, Number(event.target.value) || 1))}
                />{" "}
                m thick
            </p>
        </>
    );
}

function PartList({
    state,
    store,
    depth,
    engine,
}: {
    readonly engine: Engine | null;
    readonly state: State;
    readonly store: Store;
    readonly depth: ReadonlyMap<number, number>;
}) {
    const [find, setFind] = useState("");
    const { ship, selection, hiddenParts, hiddenKinds } = state;
    const kinds = new Map<ShipModuleKind, Part[]>();
    for (const part of ship.parts)
        if (nameOf(part).toLowerCase().includes(find.toLowerCase()) || kindTitle(part.kind).toLowerCase().includes(find.toLowerCase()))
            kinds.set(part.kind, [...(kinds.get(part.kind) ?? []), part]);
    const order = [...kinds].sort(([a], [b]) => Number(a === "structure") - Number(b === "structure"));
    const chosen = new Set(selection.map((key) => Number(key.split(":")[0])));
    return (
        <section aria-label="Parts">
            <h2>
                Parts{" "}
                {hiddenParts.size + hiddenKinds.size > 0 && (
                    <Button variant="icon" onClick={() => store.showAll()}>
                        show all
                    </Button>
                )}
            </h2>
            <input type="text" aria-label="Find a part" placeholder="find" value={find} onChange={(event) => setFind(event.target.value)} />
            {order.map(([kind, parts]) => (
                <div key={kind}>
                    <Kind>
                        {kindTitle(kind)}
                        <Button
                            variant="icon"
                            aria-label={`${hiddenKinds.has(kind) ? "Show" : "Hide"} every ${kindTitle(kind)}`}
                            onClick={() => {
                                const next = new Set(hiddenKinds);
                                if (!next.delete(kind)) next.add(kind);
                                store.set({ hiddenKinds: next });
                            }}
                        >
                            {hiddenKinds.has(kind) ? "show" : "hide"}
                        </Button>
                    </Kind>
                    {parts.map((part) => (
                        <Row
                            key={part.id}
                            aria-pressed={chosen.has(part.id)}
                            style={{ opacity: hiddenParts.has(part.id) || hiddenKinds.has(kind) ? 0.5 : 1 }}
                            onPointerEnter={() => store.set({ hover: engine?.nearest(part) ?? `${part.id}:0` })}
                            onPointerLeave={() => store.set({ hover: null })}
                            onClick={(event) => {
                                const key = engine?.nearest(part) ?? `${part.id}:0`;
                                store.select(
                                    event.shiftKey ? [...selection.filter((k) => !k.startsWith(`${part.id}:`)), key] : [key],
                                    true,
                                );
                            }}
                        >
                            <Swatch style={{ background: colourOf(part) }} />
                            {nameOf(part)}{" "}
                            <small>
                                {copies(part)} {whereabouts(part, ship)}
                                {(depth.get(part.id) ?? 0) > 0 && " buried"}
                                {isPlate(part) && ` ${say(Math.min(...part.size), 2)} m`}
                            </small>
                        </Row>
                    ))}
                </div>
            ))}
        </section>
    );
}

/** Which of several alike it is: what an engine pushes, which side a slab is, or whereabouts anything else stands. */
function whereabouts(part: Part, ship: Ship): string {
    const { min, max } = boundsOf(layout(ship));
    const middle = (min.x + max.x) / 2;
    const words = (x: number, y: number, z: number): string => {
        const [ax, ay, az] = [Math.abs(x), Math.abs(y), Math.abs(z)];
        if (ax < 0.3 && ay < 0.3 && az < 0.3) return "middle";
        if (ax >= ay && ax >= az) return x > 0 ? "bow" : "stern";
        if (ay >= az) return part.mirrorY ? "sides" : y > 0 ? "port" : "starboard";
        return part.mirrorZ ? "top and bottom" : z > 0 ? "top" : "bottom";
    };
    const { axes } = instancesOf(part)[0]!;
    if (part.kind === "engine") {
        const [facing] = axes;
        const end = part.pos[0] > middle ? "bow" : "stern";
        if (Math.abs(facing.x) > 0.7) return facing.x < 0 ? "drives ahead" : "brakes";
        return `${end}, ${Math.abs(facing.y) > 0.7 ? "sideways" : part.mirrorZ ? "up and down" : facing.z < 0 ? "up" : "down"}`;
    }
    const x = (part.pos[0] - middle) / ((max.x - min.x) / 2);
    if (isPlate(part)) {
        // The way it faces out, which is the side it armours.
        const thin = axes[part.size.indexOf(Math.min(...part.size))]!;
        const side = (along: number, at: number): number => Math.abs(along) * Math.sign(at);
        return words(side(thin.x, x), side(thin.y, part.pos[1]), side(thin.z, part.pos[2]));
    }
    return words(x, part.pos[1] / max.y, part.pos[2] / max.z);
}

const copies = (part: Part): string => {
    const n = (part.mirrorY && Math.abs(part.pos[1]) > 1e-3 ? 2 : 1) * (part.mirrorZ && Math.abs(part.pos[2]) > 1e-3 ? 2 : 1);
    return n > 1 ? `×${n}` : "";
};

function Findings({ report, store, push }: { readonly report: Report; readonly store: Store; readonly push: boolean }) {
    const pick = (keys: readonly string[]): void => store.select(keys, true);
    // One line for a pair of parts, however many reflections of them meet.
    const pairs = new Map<string, { a: Instance; b: Instance; times: number }>();
    for (const [a, b] of report.overlaps) {
        const key = [a.part.id, b.part.id].sort().join();
        pairs.set(key, { a, b, times: (pairs.get(key)?.times ?? 0) + 1 });
    }
    const choked = [...new Map(report.choked.map((instance) => [instance.part.id, instance])).values()];
    const cannot = report.motions.filter((motion) => motion.rate === 0);
    if (store.state.ship.parts.length === 0) return <p>Drag a core on to begin.</p>;
    return (
        <section aria-label="Design">
            <h2>Design</h2>
            {report.cores === 0 && <Bad>No core: nothing to fly it.</Bad>}
            {[...pairs.values()].map(({ a, b, times }) => (
                <Bad key={`${a.key} ${b.key}`}>
                    <Row onClick={() => pick([b.key, a.key])}>
                        {nameOf(a.part)} and {nameOf(b.part)} overlap{times > 1 && ` ×${times}`}
                    </Row>
                </Bad>
            ))}
            {report.pieces.length > 1 ? (
                <Bad>
                    <Row onClick={() => pick(report.pieces.slice(1).flat())}>
                        In {report.pieces.length} pieces: pick what has come loose
                    </Row>
                </Bad>
            ) : (
                <Good>One piece</Good>
            )}
            {choked.map((instance) => (
                <Bad key={instance.key}>
                    <Row onClick={() => pick([instance.key])}>{nameOf(instance.part)} fires into the ship</Row>
                </Bad>
            ))}
            {report.invalid.map(({ instance, problem }) => (
                <Bad key={instance.key}>
                    <Row onClick={() => pick([instance.key])}>
                        {nameOf(instance.part)}: {problem}
                    </Row>
                </Bad>
            ))}
            {report.controlled ? (
                <Good>Full control, with {report.engines} engines</Good>
            ) : (
                <Bad>
                    No full control: cannot{" "}
                    {cannot.length === report.motions.length ? "move at all" : cannot.map((motion) => motion.name.toLowerCase()).join(", ")}
                    {report.engines < 7 && `. It has ${report.engines} engines; fixed ones need at least 7`}
                </Bad>
            )}
            <ToggleButton
                pressed={push}
                onPressedChange={(on) => store.set({ push: on })}
                title="How hard it can push in every direction while it holds its heading, drawn round its centre of mass"
            >
                Draw its push
            </ToggleButton>
            <Figures>
                <tbody>
                    <tr>
                        <th>Mass</th>
                        <td>{say(report.mass / 1000, 0)} t</td>
                    </tr>
                    <tr>
                        <th>Fuel, metal</th>
                        <td>
                            {say(report.fuel / 1000, 0)} t, {say(report.metal / 1000, 0)} t
                        </td>
                    </tr>
                    <tr>
                        <th>Centre of mass</th>
                        <td>
                            {report.centre
                                .toArray()
                                .map((v) => (Math.abs(v) < 0.005 ? "0" : v.toFixed(2)))
                                .join(", ")}
                        </td>
                    </tr>
                    {report.motions.map((motion) => (
                        <tr key={motion.name}>
                            <th>{motion.name}</th>
                            <td data-bad={motion.rate === 0}>
                                {motion.rate === 0 ? "cannot" : `${say(motion.rate, 2)} ${motion.turn ? "°/s²" : "m/s²"}`}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </Figures>
        </section>
    );
}
