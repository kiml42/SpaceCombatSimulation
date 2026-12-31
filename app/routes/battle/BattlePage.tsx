import { styled } from "@linaria/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { setShotHeights, shotHeights, fightByShotHeights } from "~/host/shotHeights";
import { useNavigate, useSearchParams } from "react-router";
import { BattleCanvas } from "~/features/battle/BattleCanvas";
import { ArcsNote } from "~/features/battle/ArcsNote";
import { SoundToggle } from "~/features/battle/SoundToggle";
import { SpeedSelect } from "~/features/battle/SpeedSelect";
import { LookFields } from "~/features/battle/LookFields";
import { pauseView } from "~/features/battle/pauseView";
import { Playback } from "~/features/battle/Playback";
import { FullScreenButton } from "~/features/fullScreen/FullScreenButton";
import { PauseMenu } from "~/features/menu/PauseMenu";
import { useSampled } from "~/features/battle/useSampled";
import { useStorage } from "~/features/storage/StorageContext";
import { useLibrary } from "~/features/storage/useLibrary";
import { useViewSettings } from "~/features/storage/useViewSettings";
import { fleetRoute, openFleetRoute, openShipRoute } from "~/editor/handoff";
import type { BattleView } from "~/host/battleView";
import { BATTLE_KEYS, ORDER_KEYS } from "~/host/keyHelp";
import type { ViewSettings } from "~/host/viewSettings";
import { gridStep } from "~/render/camera";
import { linkedBattle } from "~/scenarios/battleLink";
import type { Logged } from "~/scenarios/commands";
import { customBattle, type BattleSetup, type CustomBattle } from "~/scenarios/customBattle";
import { SCENES } from "~/scenarios/scenes";
import type { Battle } from "~/scenarios/types";
import { math, parseFleet, type Snapshot } from "~/sim/index";
import { CustomPanel } from "./custom/CustomPanel";
import { keepSetup, keptSetup, withReturned } from "./custom/keptSetup";
import { rememberShipSetups, testSetup } from "./custom/shipSetups";
import { CUSTOM, sceneIndex, sceneParam, variantIndex, variantParam } from "./sceneParam";
import { DEFAULT_FIELDS, fieldsOf, setupOf, slotsOf, type SetupFields, type Slot } from "./custom/customSetup";
import { AddShip } from "./orders/AddShip";
import { AsteroidCard } from "~/features/battle/AsteroidCard";
import { modalOpen } from "~/host/modal";
import { useRefit } from "../ship/useRefit";
import { canRecordClips, saveClip } from "~/host/clip";
import { MotionKey, useMotionRows } from "~/features/battle/MotionKey";
import { DOCTRINE_KEY, DoctrinePanel } from "~/features/orders/DoctrinePanel";
import { OrderBar } from "~/features/orders/OrderBar";
import { useOrderState } from "~/features/orders/orderState";
import { Scrub } from "~/features/battle/Scrub";
import { Decider } from "~/features/battle/decider";
import { sideName, Verdict, verdictLines, type VerdictLines } from "~/features/battle/Verdict";
import { teamColour } from "~/render/teams";
import { Button } from "~/ui/buttons/Button";
import { MoreMenu } from "~/ui/buttons/MoreMenu";
import { useSmallScreen } from "~/features/layout/useSmallScreen";
import { useHelp } from "~/features/help/Help";
import { SIMULATOR_HELP_KEY, SIMULATOR_HELP_LABEL, SimulatorHelp } from "./SimulatorHelp";
import { BackToLibrary, useFromLibrary } from "~/features/library/BackToLibrary";

/** The old viewer's own, so a speed kept there is kept here. */
const PAGE = "viewer";
const DEFAULTS: ViewSettings = { arcs: "threat", teamShots: false, strips: true, speed: 1, auto: false };

const Main = styled.main`
    display: flex;
    flex-direction: column;
`;

const Controls = styled.div`
    /* Holds the speed's hidden label, which would otherwise widen the page rather than scroll with the bar. */
    position: relative;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    padding: 0.6rem 0.9rem;
    border-bottom: 1px solid var(--colour-border);

    /* The timeline across as much of its row as it can have, so a long battle's moments can be told apart. */
    > ${Playback} {
        flex: 1 1 24rem;
    }

    label {
        display: flex;
        gap: 0.4rem;
        align-items: center;
        color: var(--colour-muted);
    }

    /* One row a finger scrolls along, rather than rows that bury the battle. */
    @media (width <= 800px), (height <= 500px) {
        flex-wrap: nowrap;
        overflow-x: auto;
        padding: 0.4rem 0.6rem;

        > * {
            flex-shrink: 0;
        }

        > ${Playback} {
            flex-shrink: 1;
            min-width: 0;
        }
    }
`;

const Body = styled.div`
    display: flex;
    flex: 1;
    min-height: 0;
`;

/** How long a clip runs, s of video, and how far back from now it starts, s of battle. */
const CLIP_SECONDS = 12;
const CLIP_BACK = 3;

const NOTES = [
    "Blue, red, green and magenta are the sides; grey is a side beyond the fourth, or a hulk.",
    "The ring marks where the gravity well pulls at 1 m/s².",
];

const Readout = styled.output`
    margin-left: auto;
    color: var(--colour-muted);

    @media (width <= 800px), (height <= 500px) {
        display: none;
    }
`;

const FrameRate = styled.output`
    margin-left: 1.5em;
    color: var(--colour-muted);

    @media (width <= 800px), (height <= 500px) {
        display: none;
    }
`;

/** A battle chosen from the scenes, run on the wall clock, with the controls to pause, step, wind and speed it. */
export function BattlePage() {
    const [view, setView] = useState<BattleView | null>(null);
    const small = useSmallScreen();
    const [recording, setRecording] = useState(false);
    const [search, setSearch] = useSearchParams();
    const openedFromLibrary = useFromLibrary();
    // The address names the scene, so a reload comes back to it.
    const [scene, setScene] = useState(() => sceneIndex(search.get("scene")));
    const [variant, setVariant] = useState(() => variantIndex(scene, search.get("variant")));
    const pick = (index: number, nextVariant = 0): void => {
        setScene(index);
        setVariant(nextVariant);
        const named = variantParam(index, nextVariant);
        setSearch(named === null ? { scene: sceneParam(index) } : { scene: sceneParam(index), variant: named }, { replace: true });
    };
    const [running, setRunning] = useState(true);
    const [settings, keep] = useViewSettings(PAGE, DEFAULTS);
    const shown = useRef<Snapshot | null>(null);
    const battle = useRef<Battle | null>(null);
    // Who won, by the skirmish's rule, followed through rewinds.
    const [decider] = useState(() => new Decider());
    const storage = useStorage();
    const { ships, fleets } = useLibrary();
    const navigate = useNavigate();
    // The custom setup as it was left, so a side can go to an editor and come back to the rest of it.
    const [kept] = useState(() => keptSetup(storage));
    const [slots, setSlots] = useState<readonly Slot[]>(kept?.slots ?? []);
    const [fields, setFields] = useState<SetupFields>(kept?.fields ?? DEFAULT_FIELDS);
    // A setup changed once the battle is under way, waiting for the next Fight or Reset rather than throwing it away.
    const [pending, setPending] = useState(false);
    // Before the canvas under it builds its first battle.
    useLayoutEffect(fightByShotHeights, []);

    useEffect(() => {
        keepSetup(storage, slots, fields);
        rememberShipSetups(storage, slots, fields);
    }, [storage, slots, fields]);
    const orders = useOrderState(view, () => shown.current);
    const motionRows = useMotionRows(view, () => shown.current);
    const [doctrineOpen, setDoctrineOpen] = useState(false);
    const [heights, setHeights] = useState(shotHeights);
    const help = useHelp(SIMULATOR_HELP_KEY, { auto: false });

    const { refit, redesign } = useRefit(view, () => shown.current);

    // P opens or closes the picked ships' doctrine, as the button does.
    useEffect(() => {
        const toggle = (event: KeyboardEvent): void => {
            const focus = document.activeElement;
            if (focus instanceof HTMLInputElement || focus instanceof HTMLTextAreaElement || event.ctrlKey || event.metaKey || event.altKey)
                return;
            if (modalOpen()) return;
            if (event.key.toLowerCase() === DOCTRINE_KEY && view !== null && view.picked.length > 0) setDoctrineOpen((open) => !open);
        };
        window.addEventListener("keydown", toggle);
        return () => window.removeEventListener("keydown", toggle);
    }, [view]);

    /** The scene built afresh, running or held as the battle before it was; a custom battle's logged orders replayed in it. */
    const show = (
        next: BattleView | null,
        index = scene,
        run = running,
        setup?: BattleSetup,
        logged: readonly Logged[] = [],
        which = index === scene ? variant : 0,
    ): void => {
        if (next === null) return;
        if (index === CUSTOM) setPending(false);
        battle.current = index === CUSTOM ? customBattle(setup ?? setupOf(slots, fields)) : SCENES[index]!.create(which);
        decider.reset();
        next.show(battle.current, run, true, logged);
        const chosen = index === CUSTOM ? undefined : SCENES[index]!;
        next.frameOn(chosen?.follows?.(which) ?? []);
        next.listWrecksFor(chosen?.strips?.salvager ?? null);
        next.setStripTiles(chosen?.strips?.most);
    };
    /** A custom battle handed over whole, by an editor or a link, held at its start. */
    const openWith = (next: BattleView, nextSlots: readonly Slot[], nextFields: SetupFields, logged: readonly Logged[] = []): void => {
        pick(CUSTOM);
        setSlots(nextSlots);
        setFields(nextFields);
        show(next, CUSTOM, false, setupOf(nextSlots, nextFields), logged);
    };
    /**
     * What the address hands over: an editor's fleet (`?fleet=`) or a whole battle (`?battle=`). The
     * address is tidied after, so a reload is the custom battle as it was left and not the hand-over again.
     */
    const takeHandOver = (next: BattleView): boolean => {
        const fleetText = search.get("fleet");
        const battleText = search.get("battle");
        const tested = search.has("tested");
        if (fleetText === null && battleText === null) return false;
        setSearch({}, { replace: true });
        if (fleetText !== null) {
            try {
                const fleet = parseFleet(JSON.parse(fleetText));
                // Back from editing a side: in that side's place, the rest of the setup as it was.
                if (kept !== null && kept.editing !== null) {
                    // The player's of that name before a stock one.
                    const saved = (kind: "fleet" | "ship", name: string): string | null => {
                        const named = (kind === "fleet" ? fleets : ships).list().filter((entry) => entry.name === name);
                        return (named.find((entry) => !entry.stock) ?? named[0])?.key ?? null;
                    };
                    openWith(next, withReturned({ ...kept, editing: kept.editing }, fleet, saved), kept.fields);
                } else if (tested) {
                    // Tested from an editor or the library: a ship's last battle, or one against stock of its mass.
                    const stockKey = (name: string): string =>
                        ships.list().find((entry) => entry.stock && entry.name === name)?.key ?? name;
                    // From the library, named as its entry; from an editor, as what it was there.
                    const shipKey = search.get("libraryShip");
                    const fleetKey = search.get("libraryFleet");
                    const slot: Slot = {
                        fleet,
                        source:
                            shipKey !== null
                                ? { kind: "ship", name: shipKey }
                                : fleetKey !== null
                                  ? { kind: "fleet", name: fleetKey }
                                  : { kind: "other", label: `${fleet.name} (from the editor)` },
                    };
                    const setup = testSetup(storage, slot, fields, stockKey);
                    openWith(next, setup.slots, setup.fields);
                } else openWith(next, [{ fleet, source: { kind: "other", label: `${fleet.name} (from the editor)` } }], fields);
                return true;
            } catch (error) {
                window.alert(`Could not read the fleet handed over.\n\n${error instanceof Error ? error.message : String(error)}`);
                return false;
            }
        }
        linkedBattle(`#battle=${battleText}`)
            .then((linked) => linked !== null && openWith(next, slotsOf(linked.setup, "link"), fieldsOf(linked.setup), linked.orders))
            .catch((error: unknown) =>
                window.alert(`Could not read the battle in the link.\n\n${error instanceof Error ? error.message : String(error)}`),
            );
        return false;
    };
    // Set up paused at its first step, so the opening positions can be seen as they are chosen, and started with Fight.
    const openCustom = (): void => {
        pick(CUSTOM);
        show(view, CUSTOM, false);
    };
    const changeSetup = (nextSlots: readonly Slot[], nextFields: SetupFields, whole = false): void => {
        setSlots(nextSlots);
        setFields(nextFields);
        // By the step on screen: winding back swaps in a copy of the battle.
        if (!whole && (shown.current?.tick ?? 0) > 0) {
            setPending(true);
            return;
        }
        show(view, CUSTOM, false, setupOf(nextSlots, nextFields));
    };
    /** Take a side to its editor, keeping the setup to come back to: the editor's Battle link brings it back in its place. */
    const editSide = (index: number): void => {
        const slot = slots[index];
        if (slot === undefined) return;
        keepSetup(storage, slots, fields, index);
        const source = slot.source;
        void navigate(
            source.kind === "ship"
                ? openShipRoute(source.name)
                : source.kind === "fleet"
                  ? openFleetRoute(source.name)
                  : fleetRoute(slot.fleet),
        );
    };
    const onView = (next: BattleView | null): void => {
        setView(next);
        // For the browser tests and anyone inspecting the page, as the old viewer has it.
        Reflect.set(window, "viewer", next ?? undefined);
        if (next === null) return;
        next.keepView(PAGE);
        next.allowOrders();
        next.watch(decider);
        next.setSpeed(settings.auto === true ? "auto" : settings.speed);
        // A custom battle reopened by a reload is held at its start, as it is when picked.
        if (!takeHandOver(next)) show(next, scene, scene !== CUSTOM);
    };

    const fps = useSampled(() => (view === null || view.fps === 0 ? "" : `${Math.round(view.fps)} fps`));
    const readout = useSampled(() => {
        const at = shown.current;
        if (at === null || view === null) return "";
        return `t ${at.time.toFixed(1)} s · step ${at.tick} · grid ${gridStep(view.camera.scale)} m`;
    });
    const verdict = useSampled(() => {
        const decided = decider.decided;
        const now = battle.current;
        if (decided === null || now === null || view === null) return "";
        const fleet = (team: number): string | undefined => (scene === CUSTOM ? (now as CustomBattle).setup.fleets[team]?.name : undefined);
        const lines = verdictLines(decided, (team) => sideName(team, view.sides, fleet(team)));
        return JSON.stringify({ lines, colour: decided.winner < 0 ? undefined : teamColour(decided.winner, view.sides) });
    });
    const shownVerdict = verdict === "" ? null : (JSON.parse(verdict) as { lines: VerdictLines; colour?: string });
    // Not shown: kept for the browser tests and anyone inspecting the page, as the old viewer had it.
    const metrics = useSampled(() => {
        const at = shown.current;
        const now = battle.current;
        if (at === null || now === null) return "";
        // Between the first two ships, whatever the scene holds, but only if there are two.
        const [first, second] = at.ships;
        const range = first !== undefined && second !== undefined ? math.distance(first.x, first.y, second.x, second.y) : 0;
        return (
            `range ${range.toFixed(range < 10 ? 3 : 0)} m · in flight ${at.projectileCount} · ` +
            `p.fired ${now.totalProjectilesFired} · p.hits ${now.totalProjectileHits} · ` +
            `b.fired ${now.totalBeamsFired} · b.hits ${now.totalBeamHits} · ` +
            `severed ${now.totalSevered} · scrap ${(now.ships.discarded / 1000).toFixed(1)} t`
        );
    });

    const fit = (
        <Button id="fit" onClick={() => view?.fit()}>
            Fit
        </Button>
    );

    return (
        <Main>
            <Controls>
                <PauseMenu
                    title="Paused"
                    pause={pauseView(() => view)}
                    actions={[
                        { id: "menuRestart", label: "Restart", onSelect: () => show(view, scene, scene !== CUSTOM) },
                        {
                            id: "shotHeights",
                            label: heights ? "Fight in layers again" : "Try shots in 3D",
                            title: heights
                                ? "Restart with shots in the two layers, as everywhere else"
                                : "An experiment: restart with shots that are aimed up and down, and hit what they pass through",
                            onSelect: () => {
                                setShotHeights(!heights);
                                setHeights(!heights);
                                show(view, scene, scene !== CUSTOM);
                            },
                        },
                    ]}
                    settings={view === null ? undefined : <LookFields view={view} />}
                    keys={[...BATTLE_KEYS, ...ORDER_KEYS]}
                    notes={NOTES}
                    help={{ label: SIMULATOR_HELP_LABEL, show: help.show }}
                />
                {openedFromLibrary && <BackToLibrary />}
                <FullScreenButton />
                <Button id="play" onClick={() => view?.setRunning(!running)}>
                    {running ? "Pause" : "Play"}
                </Button>
                {small && fit}
                <MoreMenu id="more" folded={small} label="More controls">
                    <Button id="step" onClick={() => view?.step()}>
                        Step
                    </Button>
                    <Button id="reset" onClick={() => show(view, scene, scene !== CUSTOM && running)}>
                        Reset
                    </Button>
                    <select
                        id="scene"
                        aria-label="Scenario"
                        value={scene}
                        onChange={(event) => {
                            const index = Number(event.target.value);
                            if (index === CUSTOM) return openCustom();
                            pick(index);
                            show(view, index);
                        }}
                    >
                        {SCENES.map((entry, index) => (
                            <option key={entry.name} value={index}>
                                {entry.name}
                            </option>
                        ))}
                        <option value={CUSTOM}>Custom battle</option>
                    </select>
                    {SCENES[scene]?.variants !== undefined && (
                        <select
                            id="variant"
                            aria-label="Variant"
                            value={variant}
                            onChange={(event) => {
                                const index = Number(event.target.value);
                                pick(scene, index);
                                show(view, scene, running, undefined, [], index);
                            }}
                        >
                            {SCENES[scene]!.variants!.map((name, index) => (
                                <option key={name} value={index}>
                                    {name}
                                </option>
                            ))}
                        </select>
                    )}
                    <Button id="customBattle" title="Set up a battle between fleets" onClick={openCustom}>
                        Custom
                    </Button>
                    {!small && fit}
                    {canRecordClips() && (
                        <Button
                            id="clip"
                            title={`Record ${CLIP_SECONDS} s of the battle alone, from ${CLIP_BACK} s back, as a video to save`}
                            disabled={view === null || recording}
                            onClick={() => {
                                const done = view?.recordClip(CLIP_SECONDS, CLIP_BACK) ?? null;
                                if (done === null) return;
                                setRecording(true);
                                void done.then((blob) => {
                                    setRecording(false);
                                    saveClip(blob, "battle-clip.webm");
                                });
                            }}
                        >
                            {recording ? "Recording…" : "Clip"}
                        </Button>
                    )}
                    <AddShip view={view} />
                </MoreMenu>
                <Playback>
                    <Scrub view={view} />
                    <SpeedSelect view={view} speed={settings.speed} auto={settings.auto ?? false} onChange={keep} />
                    <SoundToggle view={view} />
                </Playback>
                <Readout id="readout" aria-label="Battle time">
                    {readout}
                </Readout>
                <FrameRate aria-label="Frame rate">{fps}</FrameRate>
                <output id="metrics" hidden>
                    {metrics}
                </output>
            </Controls>
            <Body>
                <BattleCanvas
                    id="view"
                    onView={onView}
                    onDrawn={(at) => (shown.current = at)}
                    onRunningChanged={setRunning}
                    onRewound={(rewound) => (battle.current = rewound)}
                >
                    <AsteroidCard contents={orders.asteroid} mining={orders.mining} />
                    <ArcsNote view={view} />
                    <MotionKey rows={motionRows} />
                    <Verdict lines={shownVerdict?.lines ?? null} colour={shownVerdict?.colour} />
                    {view !== null && doctrineOpen && orders.side !== null && (
                        <DoctrinePanel view={view} state={orders} shown={() => shown.current} />
                    )}
                    {/* Once decided, nothing is left to fight for: no more orders offered. */}
                    {view !== null && shownVerdict === null && (
                        <OrderBar
                            view={view}
                            state={orders}
                            shown={() => shown.current}
                            doctrineOpen={doctrineOpen}
                            onDoctrine={() => setDoctrineOpen((open) => !open)}
                            onRedesign={redesign}
                        />
                    )}
                </BattleCanvas>
                {scene === CUSTOM && (
                    <CustomPanel
                        slots={slots}
                        fields={fields}
                        onChange={changeSetup}
                        onEdit={editSide}
                        onFight={() => show(view, CUSTOM, true)}
                        pending={pending}
                        current={() => (scene === CUSTOM ? (battle.current as CustomBattle | null) : null)}
                        decided={() => decider.decided}
                        orders={() => view?.orders ?? []}
                    />
                )}
            </Body>
            {refit}
            <SimulatorHelp open={help.open} onClose={help.close} small={small} />
        </Main>
    );
}
