import { styled } from "@linaria/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { shipIn, type ScenePlay } from "~/campaign/scene";
import { FullScreenButton } from "~/features/fullScreen/FullScreenButton";
import { BattleCanvas } from "~/features/battle/BattleCanvas";
import { LookFields } from "~/features/battle/LookFields";
import { pauseView } from "~/features/battle/pauseView";
import { SpeedSelect } from "~/features/battle/SpeedSelect";
import { useSampled } from "~/features/battle/useSampled";
import { PauseMenu } from "~/features/menu/PauseMenu";
import { OrderBar } from "~/features/orders/OrderBar";
import { useOrderState } from "~/features/orders/orderState";
import type { BattleView } from "~/host/battleView";
import { BATTLE_KEYS, ORDER_KEYS } from "~/host/keyHelp";
import { Sight } from "~/host/sight";
import { cloneBattle } from "~/scenarios/clone";
import { LIGHTS, lit } from "~/scenarios/lights";
import { PLAYER, PROLOGUE, startPrologue } from "~/scenarios/prologue";
import type { Snapshot } from "~/sim/index";
import { Button } from "~/ui/buttons/Button";
import { useRefit } from "../ship/useRefit";
import { Companion } from "./Companion";
import { Ending, type Ended } from "./Ending";
import { GoBack, type Reached } from "./GoBack";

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

/** Round a ship the step is about, placed each frame, as at this range it may be a few pixels across. */
const Ringed = styled.div`
    position: absolute;
    transform: translate(-50%, -50%);
    border: 2px dashed var(--colour-warning);
    border-radius: 50%;
    pointer-events: none;
`;
/** The least a ring's radius, CSS pixels. */
const RING_PX = 16;

/** Where the scene has got to, as plain data to be read ten times a second. */
interface At {
    readonly step: number;
    readonly remark: string;
    /** The ships it is about (`SceneStep.shows`). */
    readonly shows: readonly number[];
    /** Whether the companion is adrift, to be pointed out too. */
    readonly adrift: boolean;
    readonly ended: Ended | null;
}

/** Where the scene is, or `first`, the step it begins at, until it is on screen. */
function whereAt(play: ScenePlay | null, seen: Snapshot | null, first: number): At {
    if (play === null || seen === null) return { step: first, remark: "", shows: [], adrift: false, ended: null };
    const player = shipIn(seen, PLAYER);
    const step = PROLOGUE.steps[play.playing];
    const ended = play.lost ?? (step === undefined ? "over" : null);
    const remark = player === undefined ? undefined : step?.remarks?.(player, seen);
    const adrift = player?.leap?.at === "adrift";
    return { step: play.playing, remark: remark ?? "", shows: step?.shows?.(seen) ?? [], adrift, ended };
}

/** What the companion says before step `step`. */
const saidBy = (step: number): string[] => PROLOGUE.steps.slice(0, step).flatMap((each) => each.says ?? []);

/** The battle as it stood when a step of it began: a copy, never played itself. */
interface Checkpoint {
    readonly step: number;
    readonly play: ScenePlay;
}

/** The campaign: begun again, from its first words or the start of a step, each time it is gone back in. */
export function CampaignPage() {
    const [from, setFrom] = useState<{ tries: number; kept: readonly Checkpoint[] }>({ tries: 0, kept: [] });
    return <Prologue key={from.tries} kept={from.kept} onBegin={(kept) => setFrom({ tries: from.tries + 1, kept })} />;
}

/** The scene from the start of the last step `kept`, or from the beginning; `onBegin` begins it again from there. */
function Prologue({ kept, onBegin }: { readonly kept: readonly Checkpoint[]; readonly onBegin: (kept: readonly Checkpoint[]) => void }) {
    const from = kept.at(-1);
    const first = from?.step ?? 0;
    const [checkpoints, setCheckpoints] = useState(kept);
    /** The step playing when last drawn. */
    const playing = useRef(first);
    const [view, setView] = useState<BattleView | null>(null);
    const [running, setRunning] = useState(true);
    const [speed, setSpeed] = useState({ speed: 1, auto: false });
    const shown = useRef<Snapshot | null>(null);
    const dark = useRef<HTMLDivElement>(null);
    const rings = useRef<HTMLDivElement>(null);
    const [sight] = useState(() => new Sight());
    const navigate = useNavigate();

    const at = JSON.parse(
        useSampled(() => JSON.stringify(whereAt((view?.battle ?? null) as ScenePlay | null, shown.current, first))),
    ) as At;
    const step = PROLOGUE.steps[at.step];
    // What it has said so far: each step's words as it is reached, and its remarks between.
    const [talk, setTalk] = useState({
        step: first,
        remark: "",
        said: saidBy(first + 1),
    });
    // Its last remark stands while it has nothing to say, so it is not made again after a pause.
    if (at.step !== talk.step || (at.remark !== "" && at.remark !== talk.remark)) {
        const reached = PROLOGUE.steps.slice(talk.step + 1, at.step + 1).flatMap((each) => each.says ?? []);
        const remark = at.remark === "" || at.remark === talk.remark ? [] : [at.remark];
        setTalk({ step: at.step, remark: at.remark, said: [...talk.said, ...reached, ...remark] });
    }

    const orders = useOrderState(view, () => shown.current);
    const { refit, redesign } = useRefit(view, () => shown.current, step?.unlocked ?? null);

    const awake = step?.sight !== 0;
    // Nothing to order while all there is to see is the ship itself.
    const ordering = view !== null && step !== undefined && step.sight === undefined && at.ended === null;
    useEffect(() => {
        if (!awake) return;
        // Whatever is picked: framing everything would show what the player has yet to find.
        view?.frameOn([PLAYER]);
        view?.pick([PLAYER]);
    }, [view, awake]);
    const shows = JSON.stringify(at.shows);
    useEffect(() => view?.include(JSON.parse(shows) as number[]), [view, shows]);

    // Clear of the companion's words, beside or below them, whichever leaves more, and of the orders.
    useEffect(() => {
        if (view === null || !awake) return;
        const measure = (): void => {
            const canvas = document.getElementById("view")!.getBoundingClientRect();
            const words = document.getElementById("companion")!.getBoundingClientRect();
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
    }, [view, awake, ordering]);

    const onView = (next: BattleView | null): void => {
        setView(next);
        // For the browser tests and anyone inspecting the page, as the Simulator has it.
        Reflect.set(window, "viewer", next ?? undefined);
        if (next === null) return;
        next.keepView(PAGE);
        next.allowOrders(OWN_SIDE);
        next.show(from === undefined ? lit(startPrologue(), LIGHTS.nebula) : cloneBattle(from.play), true, true);
    };
    const onDrawn = (seen: Snapshot): void => {
        shown.current = seen;
        const play = view?.battle as ScenePlay | null | undefined;
        if (dark.current === null || view === null || play == null) return;
        if (play.playing !== playing.current) {
            // One reached again, after the battle was wound back, takes the place of what was kept of it and after.
            const began = play.playing > playing.current && PROLOGUE.steps[play.playing]?.asks !== undefined;
            const copy = began ? [{ step: play.playing, play: cloneBattle(play) }] : [];
            playing.current = play.playing;
            setCheckpoints((all) => [...all.filter((each) => each.step < play.playing || (!began && each.step === play.playing)), ...copy]);
        }
        const player = shipIn(seen, PLAYER);
        const wanted = PROLOGUE.steps[play.playing]?.sight;
        for (const ring of rings.current?.children ?? []) {
            const of = (ring as HTMLElement).dataset["ship"];
            if (of === undefined) {
                const leap = player?.leap;
                (ring as HTMLElement).hidden = leap?.at !== "adrift";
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
            const across = 2 * Math.max(RING_PX, ship.currentStructure.radius * scale + 6);
            (ring as HTMLElement).style.cssText = `left: ${left}px; top: ${top}px; width: ${across}px; height: ${across}px`;
        }
        sight.draw(dark.current, wanted, player === undefined ? null : view.placeOf(player.x, player.y));
    };

    const reached = useMemo<Reached[]>(
        () => checkpoints.map((each) => ({ step: each.step, asks: PROLOGUE.steps[each.step]!.asks! })),
        [checkpoints],
    );
    const goBack = (to: number): void => onBegin(checkpoints.filter((each) => each.step <= to));
    const onAgain = (): void => onBegin([]);

    return (
        <Main>
            <Controls>
                <PauseMenu
                    title="Paused"
                    pause={pauseView(() => view)}
                    actions={[{ id: "menuRestart", label: "Start the prologue again", onSelect: onAgain }]}
                    settings={view === null ? undefined : <LookFields view={view} />}
                    keys={[...BATTLE_KEYS, ...ORDER_KEYS]}
                >
                    <GoBack reached={reached} onGoBack={goBack} />
                </PauseMenu>
                <FullScreenButton />
                <Button id="play" onClick={() => view?.setRunning(!running)}>
                    {running ? "Pause" : "Play"}
                </Button>
                <Button id="myShip" title="Pick your ship and show it" disabled={!awake} onClick={() => view?.pick([PLAYER])}>
                    My ship
                </Button>
                <Button id="fit" title="Show what is picked again, or your ship" disabled={!awake} onClick={() => view?.fit()}>
                    Fit
                </Button>
                <SpeedSelect view={view} speed={speed.speed} auto={speed.auto} onChange={setSpeed} />
            </Controls>
            <BattleCanvas id="view" onView={onView} onDrawn={onDrawn} onRunningChanged={setRunning}>
                <div ref={rings}>
                    {at.shows.map((ship) => (
                        <Ringed key={ship} data-ship={ship} hidden />
                    ))}
                    {at.adrift && <Ringed id="adrift" hidden />}
                </div>
                <Dark ref={dark} id="dark" data-blind={!awake} />
                <Companion
                    said={talk.said}
                    before={saidBy(first).length}
                    ask={at.ended === null ? step?.asks : undefined}
                    answer={step?.answer}
                    onAnswer={() => {
                        view?.issue({ kind: "readOn" });
                        view?.setRunning(true);
                    }}
                />
                {ordering && (
                    <OrderBar
                        view={view}
                        state={orders}
                        shown={() => shown.current}
                        remodels={false}
                        {...(step.unlocked === undefined ? {} : { onRedesign: redesign })}
                    />
                )}
                {at.ended !== null && (
                    <Ending ended={at.ended} onAgain={onAgain} onLeave={() => void navigate("/")}>
                        <GoBack reached={reached} onGoBack={goBack} />
                    </Ending>
                )}
            </BattleCanvas>
            {refit}
        </Main>
    );
}
