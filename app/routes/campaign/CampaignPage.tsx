import { styled } from "@linaria/react";
import { PICK_PX } from "~/render/camera";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { learningBy, learntBy } from "~/campaign/experience";
import type { Loaded } from "~/campaign/save";
import { circlingNews, crashNews, hintsDue, isNews, shipIn, spentOn, type ScenePlay, wasSkipped } from "~/campaign/scene";
import { FullScreenButton } from "~/features/fullScreen/FullScreenButton";
import { BattleCanvas } from "~/features/battle/BattleCanvas";
import { LookFields } from "~/features/battle/LookFields";
import { pauseView } from "~/features/battle/pauseView";
import { Playback } from "~/features/battle/Playback";
import { Scrub, type Marked } from "~/features/battle/Scrub";
import { SoundToggle } from "~/features/battle/SoundToggle";
import { SpeedSelect } from "~/features/battle/SpeedSelect";
import { useSampled } from "~/features/battle/useSampled";
import { PauseMenu } from "~/features/menu/PauseMenu";
import { OrderBar } from "~/features/orders/OrderBar";
import { useOrderState } from "~/features/orders/orderState";
import { ExportKept } from "~/features/campaign/ExportKept";
import type { BattleView } from "~/host/battleView";
import { ORDER_KEYS, PLAYED_KEYS } from "~/host/keyHelp";
import { CoreLights } from "~/host/coreLights";
import { Sight } from "~/host/sight";
import { PLAYER, PROLOGUE } from "~/scenarios/prologue";
import type { Battle } from "~/scenarios/types";
import type { ShipModuleKind, ShipView, Snapshot } from "~/sim/index";
import { KIND_NAMES } from "~/skirmish/techTree";
import { Button } from "~/ui/buttons/Button";
import { ConfirmDialog, type ConfirmDialogProps } from "~/ui/dialogs/ConfirmDialog";
import { Modal } from "~/ui/dialogs/Modal";
import { useRefit } from "../ship/useRefit";
import { Card } from "./Card";
import { Companion } from "./Companion";
import { GoBack } from "./GoBack";
import { Ending, type Ended } from "./Ending";
import { newPrologue } from "./saver";
import { useCampaign, type OpenCampaign } from "./useCampaign";
import { useTalk } from "./useTalk";

const PAGE = "campaign";
const OWN_SIDE = 0;

const Main = styled.main`
    display: flex;
    flex-direction: column;
`;

const Controls = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    padding: 0.6rem 0.9rem;
    border-bottom: 1px solid var(--colour-border);

    label {
        display: flex;
        gap: 0.4rem;
        align-items: center;
        color: var(--colour-muted);
    }
`;

/** Black beyond what the ship can see, set each frame by `Sight`. */
const Dark = styled.div`
    position: absolute;
    inset: 0;
    background: #000;
    pointer-events: none;

    &[data-blind="true"] {
        pointer-events: auto;
    }
`;

/** The lights of the player's core over the black, drawn each frame by `CoreLights`. */
const Lights = styled.canvas`
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
`;

/** Round a ship the step is about, placed each frame, as at this range it may be a few pixels across. */
const Ringed = styled.div`
    position: absolute;
    transform: translate(-50%, -50%);
    border: 2px dashed var(--colour-warning);
    border-radius: 50%;
    pointer-events: none;
`;
/** The least a ring's radius, CSS pixels: as far out as a click on something drawn smaller still lands. */
const RING_PX = PICK_PX;

/** Where the scene has got to, as plain data to be read ten times a second. */
interface At {
    readonly step: number;
    /** The steps before it that the story left out. */
    readonly skipped: readonly number[];
    readonly remark: string;
    /** The hints now due, whether said yet or not. */
    readonly hints: readonly string[];
    /** What it calls out for, whatever step it is (`Scene.calls`). */
    readonly call: readonly string[] | null;
    /** The kinds the player can build with, null until their ship is seen, and how far they have got towards others (`experience.ts`). */
    readonly learnt: readonly ShipModuleKind[] | null;
    readonly learning: Readonly<Partial<Record<ShipModuleKind, number>>>;
    /** The ships it is about (`SceneStep.shows`). */
    readonly shows: readonly number[];
    /** Whether the companion is adrift or on a piece that came away, to be pointed out too. */
    readonly adrift: boolean;
    /** What has gone badly wrong, by name (`Scene.mishaps`). */
    readonly mishaps: readonly string[];
    readonly ended: Ended | null;
}

/** The steps `play` left out so far. */
const skippedIn = (play: Pick<ScenePlay, "finished">): number[] => play.finished.map((_, i) => i).filter((i) => wasSkipped(play, i));

/** Where the scene is: at step `first`, with `skipped` left out, until it is on screen. */
function whereAt(play: ScenePlay | null, seen: Snapshot | null, first: number, skipped: readonly number[]): At {
    if (play === null || seen === null)
        return {
            step: first,
            skipped,
            remark: "",
            hints: [],
            call: null,
            learnt: null,
            learning: {},
            shows: [],
            adrift: false,
            mishaps: [],
            ended: null,
        };
    const player = shipIn(seen, PLAYER);
    const step = PROLOGUE.steps[play.playing];
    const ended = play.lost ?? (step === undefined ? "over" : null);
    const remark =
        player === undefined ? undefined : (circlingNews(PROLOGUE, play) ?? step?.remarks?.(player, seen, spentOn(play), play.handling));
    const hints =
        player === undefined ? [] : [...crashNews(PROLOGUE, play), ...hintsDue(PROLOGUE, step, player, seen, spentOn(play), play.handling)];
    const call = player === undefined ? undefined : PROLOGUE.calls?.find(({ when }) => when(player, seen))?.says;
    const learnt = player === undefined ? null : learntBy(player);
    const learning = player === undefined ? {} : learningBy(player);
    const adrift = isAstray(player);
    const mishaps =
        player === undefined || ended !== null
            ? []
            : (PROLOGUE.mishaps ?? []).filter(({ when }) => when(player, seen)).map(({ name }) => name);
    return {
        step: play.playing,
        skipped: skippedIn(play),
        remark: remark ?? "",
        hints,
        call: call ?? null,
        learnt,
        learning,
        shows: step?.shows?.(seen) ?? [],
        adrift,
        mishaps,
        ended,
    };
}

/** The step the player may redesign their ship from. */
const REDESIGNS_FROM = PROLOGUE.steps.findIndex(({ name }) => name === PROLOGUE.redesignsFrom);

/** The step the introduction is over at. */
const INTRODUCED_BY = PROLOGUE.steps.findIndex(({ name }) => name === PROLOGUE.introducedBy);

/** Whether the companion is off its ship and has to be gone for. */
const isAstray = (player: ShipView | undefined): boolean => player?.leap?.at === "adrift" || player?.leap?.at === "stranded";

/** What the companion says as it learns to build each kind: of those the story makes nothing of itself. */
const newsOf = (learnt: readonly ShipModuleKind[], step: number, skipped: readonly number[]): string[] =>
    learnt
        .filter((kind) => isNews(PROLOGUE, kind, step, skipped))
        .map((kind) => `One more for the list of things I can build: ${KIND_NAMES[kind].toLowerCase()}.`);

/** Whether what the companion says as the step begins had been read when it was saved: the battle is held until it is. */
const wasRead = (loaded: Loaded | null): boolean => {
    if (loaded === null) return false;
    const { playing, readOn, ran, finished } = loaded.play;
    // Where the battle goes on behind the words, only reading on says they were read.
    return PROLOGUE.steps[playing]?.runsOn === true ? readOn : ran > (finished.at(-1) ?? 0);
};

/** Whether `battle`, the scene played, is just beginning a step with something for the player to do, and not already lost. */
const begins = (battle: Battle): boolean => {
    const play = battle as ScenePlay;
    // The battle plays on behind the ending.
    return play.lost === null && play.finished.at(-1) === play.ran && PROLOGUE.steps[play.playing]?.asks !== undefined;
};

/** Each step begun so far, by what it asks. */
const stepsBegun = (view: BattleView): Marked[] =>
    view.pinned.flatMap(({ step, battle }) => {
        const text = PROLOGUE.steps[(battle as ScenePlay).playing]?.asks;
        // From a save, a step may ask nothing now that once did.
        return text === undefined ? [] : [{ kind: "step" as const, step, time: step * battle.dt, team: -1, ship: -1, text }];
    });

/** What the timeline marks: each step begun, and an FTL probe coming or leaving. */
const marksOf = (view: BattleView): Marked[] =>
    [...stepsBegun(view), ...view.events.filter((event) => event.kind === "probe")].sort((a, b) => a.step - b.step);

const NotSaving = styled.span`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    color: var(--colour-warning);
`;

/** Asked before the campaign there is is thrown away, wherever that is offered, with a button to export it. */
function AskAfresh({ children, ...props }: Pick<ConfirmDialogProps, "open" | "onConfirm" | "onCancel" | "children">) {
    return (
        <ConfirmDialog title="Start a new campaign?" confirmLabel="New campaign" confirmId="confirmAgain" {...props}>
            <p>This one will be lost, with everything you have done in it, unless you export it first.</p>
            {children}
        </ConfirmDialog>
    );
}

/** The campaign, from where it was left off, or from its first words. */
export function CampaignPage() {
    const campaign = useCampaign();
    const navigate = useNavigate();
    const { opened, opening } = campaign;
    const [asking, setAsking] = useState(false);
    if (opened.state === "playing") return <Prologue key={opening} campaign={campaign} loaded={opened.loaded} />;
    const leave = <Button onClick={() => void navigate("/")}>Main menu</Button>;
    return (
        <Main>
            {opened.state === "aside" && (
                <Card
                    id="aside"
                    title="Your campaign is open in another tab"
                    actions={
                        <>
                            {leave}
                            <Button onClick={campaign.openAgain}>Play here</Button>
                        </>
                    }
                >
                    <p>It was saved as the other tab opened it, and goes on there.</p>
                </Card>
            )}
            {opened.state === "failed" && (
                <Card
                    id="failed"
                    title="Your campaign couldn't be read"
                    actions={
                        <>
                            {leave}
                            <Button onClick={() => setAsking(true)}>New campaign</Button>
                            <Button onClick={campaign.openAgain}>Try again</Button>
                        </>
                    }
                >
                    <p>This browser didn't hand over what it has saved. It is kept until you start a new one.</p>
                </Card>
            )}
            {opened.state === "unreadable" && (
                <Card
                    id="unreadable"
                    title="Your campaign can't be loaded"
                    actions={
                        <>
                            {leave}
                            <ExportKept />
                            <Button onClick={() => setAsking(true)}>New campaign</Button>
                        </>
                    }
                >
                    <p>The game has changed too much since it was saved. It is kept until you start a new one.</p>
                </Card>
            )}
            <AskAfresh
                open={asking}
                onConfirm={() => {
                    setAsking(false);
                    campaign.startAfresh();
                }}
                onCancel={() => setAsking(false)}
            >
                <ExportKept />
            </AskAfresh>
        </Main>
    );
}

function Prologue({ campaign, loaded }: { readonly campaign: OpenCampaign; readonly loaded: Loaded | null }) {
    const first = loaded?.play.playing ?? 0;
    const [skipped] = useState(() => (loaded === null ? [] : skippedIn(loaded.play)));
    const { follow, saveNow } = campaign;
    const [exportFailed, setExportFailed] = useState(false);
    const exportFile = (): void => {
        campaign.exportFile().catch((error: unknown) => {
            console.error("The campaign could not be exported.", error);
            setExportFailed(true);
        });
    };
    /** How to carry on, while asked whether to start again. */
    const [asking, setAsking] = useState<(() => void) | null>(null);
    const [view, setView] = useState<BattleView | null>(null);
    const [running, setRunning] = useState(true);
    const [speed, setSpeed] = useState({ speed: 1, auto: false });
    const shown = useRef<Snapshot | null>(null);
    const dark = useRef<HTMLDivElement>(null);
    const rings = useRef<HTMLDivElement>(null);
    const [sight] = useState(() => new Sight());
    const lights = useRef<HTMLCanvasElement>(null);
    const [coreLights] = useState(() => new CoreLights());
    const navigate = useNavigate();

    const at = JSON.parse(
        useSampled(() => JSON.stringify(whereAt((view?.battle ?? null) as ScenePlay | null, shown.current, first, skipped))),
    ) as At;
    const step = PROLOGUE.steps[at.step];
    const talk = useTalk(
        view,
        running,
        {
            step: at.step,
            skipped: at.skipped,
            remark: at.remark,
            hints: at.hints,
            call: at.call,
            news: at.learnt === null ? null : newsOf(at.learnt, at.step, at.skipped),
            isOver: at.ended !== null,
        },
        first,
        wasRead(loaded),
    );

    const orders = useOrderState(view, () => shown.current);
    const { refit, redesign } = useRefit(view, () => shown.current, at.learnt ?? [], at.learning);

    /** What the player has told their ship to do so far, which reads the line that asked for it. */
    const told = useSampled(() => view?.orders.filter(({ command: { kind } }) => kind === "order" || kind === "remodel").length ?? 0);
    const askedAt = talk.isLast && (step?.asks !== undefined || at.call !== null) ? talk.said.length : null;
    const [toldBefore, setToldBefore] = useState({ line: askedAt, told });
    if (toldBefore.line !== askedAt || toldBefore.told > told) setToldBefore({ line: askedAt, told });
    const hasDone = askedAt !== null && toldBefore.line === askedAt && told > toldBefore.told;
    const readAsked = useEffectEvent(() => talk.answer());
    useEffect(() => {
        if (hasDone) readAsked();
    }, [hasDone]);

    // Picked whenever nothing else is, so the view never frames everything, which would show what the player has yet to find.
    useEffect(() => view?.playAs(PLAYER), [view]);
    const isDark = step?.sight === 0;
    /** Whether there is anything to look at yet. */
    const awake = !isDark || (step?.lights?.length ?? 0) > 0;
    // Nothing to order while all there is to see is the ship itself. Once it is over, the player may stay and play on.
    const isSensing = step?.sight === undefined;
    const ordering = view !== null && isSensing && (at.ended === null || at.ended === "over");
    useEffect(() => view?.allowOrders(isSensing ? OWN_SIDE : false), [view, isSensing]);
    // The long-range sensors find them.
    useEffect(() => view?.listWrecksFor(isSensing ? 0 : null), [view, isSensing]);
    // As each step begins, and as it is paused, as someone about to leave might.
    useEffect(() => saveNow(), [saveNow, at.step, running]);

    // Clear of the companion's words, beside or below them, whichever leaves more, and of the orders.
    useEffect(() => {
        if (view === null) return;
        const measure = (): void => {
            const canvas = document.getElementById("view")?.getBoundingClientRect();
            const words = document.getElementById("companion")?.getBoundingClientRect();
            // Told once more as the page goes.
            if (canvas === undefined || words === undefined) return;
            const bar = document.getElementById("orderBar")?.getBoundingClientRect();
            const bottom = bar === undefined ? 0 : canvas.bottom - bar.top;
            const left = words.right - canvas.left;
            const top = words.bottom - canvas.top;
            const beside = (canvas.width - left) * (canvas.height - bottom) > canvas.width * (canvas.height - bottom - top);
            view.setCovered({ left: beside ? left : 0, top: beside ? 0 : top, right: 0, bottom });
        };
        const watched = new ResizeObserver(measure);
        for (const id of ["view", "companion", "orderBar"]) {
            const box = document.getElementById(id);
            if (box !== null) watched.observe(box);
        }
        return () => watched.disconnect();
    }, [view, ordering]);

    const onView = (next: BattleView | null): void => {
        setView(next);
        // For the browser tests and anyone inspecting the page, as the Simulator has it.
        Reflect.set(window, "viewer", next ?? undefined);
        if (next === null) return;
        next.keepView(PAGE);
        // Left off, it is found held, to be looked over first.
        next.show(loaded?.play ?? newPrologue(), loaded === null, true, loaded?.orders, undefined, begins, loaded?.from);
        follow(next);
    };
    const onAgain = (): void => {
        const carryOn = pauseView(() => view)();
        setAsking(() => carryOn);
    };
    const skipIntroduction = (): void => {
        // What is still to be read of it would hold the battle.
        if (talk.waits === "reading") talk.play();
        view?.issue({ kind: "skipIntroduction" });
        view?.setRunning(true);
    };
    const onDrawn = (seen: Snapshot): void => {
        shown.current = seen;
        const play = view?.battle as ScenePlay | null | undefined;
        if (dark.current === null || view === null || play == null) return;
        const player = shipIn(seen, PLAYER);
        const at = PROLOGUE.steps[play.playing];
        for (const ring of rings.current?.children ?? []) {
            const of = (ring as HTMLElement).dataset["ship"];
            if (of === undefined) {
                const leap = player?.leap;
                (ring as HTMLElement).hidden = !isAstray(player);
                if (leap === undefined) continue;
                const { left, top } = view.placeOf(leap.x, leap.y);
                (ring as HTMLElement).style.cssText = `left: ${left}px; top: ${top}px; width: ${2 * RING_PX}px; height: ${2 * RING_PX}px`;
                continue;
            }
            const ship = shipIn(seen, Number(of));
            // One held in the claw is no longer something to go and find.
            const hidden = ship === undefined || ship.body === player?.body;
            (ring as HTMLElement).hidden = hidden;
            if (hidden) continue;
            const { left, top, scale } = view.placeOf(ship.x, ship.y);
            // On its hull circle, which a click anywhere inside lands on, the dashes drawn inside it.
            const across = 2 * Math.max(RING_PX, ship.currentStructure.radius * scale);
            (ring as HTMLElement).style.cssText = `left: ${left}px; top: ${top}px; width: ${across}px; height: ${across}px`;
        }
        sight.draw(dark.current, at?.sight, player === undefined ? null : view.placeOf(player.x, player.y));
        // With the frame they come into sight in, so that the view opens out to them as sight of them does.
        view.include(at?.shows?.(seen) ?? []);
        view.openTo(sight.opening);
        if (lights.current !== null) coreLights.draw(lights.current, at?.lights, at?.sight !== 0, player, view.placeOf);
    };

    return (
        <Main>
            <Controls>
                <PauseMenu
                    title="Paused"
                    pause={pauseView(() => view)}
                    actions={[
                        ...(at.step < INTRODUCED_BY
                            ? [
                                  {
                                      id: "menuSkip",
                                      label: "Skip the introduction",
                                      title: "Go straight to where you can move and redesign your ship",
                                      onSelect: skipIntroduction,
                                  },
                              ]
                            : []),
                        {
                            id: "menuExport",
                            label: "Export to a file",
                            title: "Import, on the main menu, carries on with it",
                            onSelect: exportFile,
                        },
                        { id: "menuRestart", label: "New campaign", onSelect: onAgain },
                    ]}
                    settings={view === null ? undefined : <LookFields view={view} />}
                    keys={[...PLAYED_KEYS, ...ORDER_KEYS]}
                />
                <FullScreenButton />
                <Button id="play" onClick={() => (talk.isHeld ? talk.play() : view?.setRunning(!running))}>
                    {running ? "Pause" : "Play"}
                </Button>
                <Button id="myShip" title="Pick your ship and show it" disabled={!awake} onClick={() => view?.pick([PLAYER])}>
                    My ship
                </Button>
                <Button id="fit" title="Show what is picked again" disabled={!awake} onClick={() => view?.fit()}>
                    Fit
                </Button>
                <Playback>
                    <Scrub view={view} marksOf={marksOf} />
                    <SpeedSelect view={view} speed={speed.speed} auto={speed.auto} onChange={setSpeed} />
                    <SoundToggle view={view} />
                </Playback>
                <GoBack mishaps={at.mishaps} />
                {!campaign.saving && (
                    <NotSaving id="notSaving" role="status">
                        Your progress isn't being saved: this browser's storage is full or turned off.
                        <Button onClick={exportFile}>Export to a file</Button>
                    </NotSaving>
                )}
            </Controls>
            <BattleCanvas id="view" onView={onView} onStepped={talk.stepped} onDrawn={onDrawn} onRunningChanged={setRunning}>
                <div ref={rings}>
                    {at.shows.map((ship) => (
                        <Ringed key={ship} data-ship={ship} hidden />
                    ))}
                    {at.adrift && <Ringed id="adrift" hidden />}
                </div>
                <Dark ref={dark} id="dark" data-blind={!awake} />
                <Lights ref={lights} id="coreLights" hidden />
                <Companion
                    key={talk.wound}
                    said={talk.said}
                    before={talk.before}
                    ask={
                        at.ended !== null || talk.waits === "reading"
                            ? undefined
                            : talk.isStuck
                              ? "Click, tap or press any key"
                              : step?.asks
                    }
                    isAlone={step?.repeats !== undefined}
                    waits={talk.waits}
                    onAnswer={talk.answer}
                    onPlay={talk.isHeld ? talk.play : undefined}
                />
                {ordering && (
                    <OrderBar
                        view={view}
                        state={orders}
                        shown={() => shown.current}
                        remodels={false}
                        {...(at.step < REDESIGNS_FROM ? {} : { onRedesign: redesign })}
                    />
                )}
                {at.ended !== null && <Ending ended={at.ended} onAgain={onAgain} onLeave={() => void navigate("/")} />}
            </BattleCanvas>
            {refit}
            <Modal
                open={exportFailed}
                title="The campaign was not exported"
                onCancel={() => setExportFailed(false)}
                actions={
                    <Button autoFocus onClick={() => setExportFailed(false)}>
                        OK
                    </Button>
                }
            >
                <p>Something in the battle couldn't be written to a file. That is a fault in the game, not in your browser.</p>
            </Modal>
            <AskAfresh
                open={asking !== null}
                onConfirm={() => {
                    setAsking(null);
                    campaign.startAfresh();
                }}
                onCancel={() => {
                    setAsking(null);
                    asking?.();
                }}
            >
                <Button onClick={exportFile}>Export to a file</Button>
            </AskAfresh>
        </Main>
    );
}
