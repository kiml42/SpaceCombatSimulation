import { styled } from "@linaria/react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { ComingDown, HeldBattle, ShipMetal } from "~/editor/battleShip";
import { EditorDocument } from "~/editor/document";
import { metalWarnings, refitMetal } from "~/editor/refitMetal";
import { isIgnored } from "~/editor/warnings";
import { useLibrary } from "~/features/storage/useLibrary";
import type { Seat } from "~/render/swing";
import type { Blueprint, ShipModuleKind, Unbuilt } from "~/sim/index";
import { Button } from "~/ui/buttons/Button";
import { ShipProblems, ShipRefit, ShipStats } from "./ShipReport";
import { Note, ShipWorkbench } from "./ShipWorkbench";
import { useShipEditing } from "./useShipEditing";

/** How long the editor takes to come up over the battle once it is swung to, and to go, seconds. */
const FADE_S = 0.25;

const Dialog = styled.dialog`
    width: 100%;
    max-width: none;
    height: 100%;
    max-height: none;
    padding: 0;
    border: none;
    background: var(--colour-background);
    color: var(--colour-text);
    transition: opacity ${FADE_S}s;

    /* The battle behind it, while its view swings to where this has the ship and back. */
    &[data-away="true"] {
        opacity: 0;
    }

    &::backdrop {
        background: none;
    }

    &:focus {
        outline: none;
    }

    &[open] {
        display: flex;
        flex-direction: column;
    }
`;

const Bar = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    padding: 0.6rem 0.9rem;
    border-bottom: 1px solid var(--colour-border);

    h2 {
        margin: 0;
        color: var(--colour-heading);
        font-size: 1rem;
    }
`;

const Grow = styled.span`
    flex: 1;
`;

export interface RefitEditorProps {
    /** What the ship is built to. */
    readonly blueprint: Blueprint;
    /** How much is left of each of its parts, by key (`shipIntegrity`). */
    readonly integrity: ReadonlyMap<string, number>;
    /** What an earlier refit has still to take off it, which it can keep after all. */
    readonly leftOn?: readonly ComingDown[];
    /** Its parts still to be built (`stillToBuild`). */
    readonly unbuilt?: Unbuilt;
    /** The metal it has to be rebuilt with (`shipMetal`), to warn of too little; not known without. */
    readonly metal?: ShipMetal;
    /** The kinds it may be given; every kind where null. */
    readonly unlocked?: readonly ShipModuleKind[] | null;
    /** The kinds it may not that are shown as locked, rather than left out. */
    readonly known?: Readonly<Partial<Record<ShipModuleKind, number>>>;
    /** The battle it is in, drawn round it; on its own without. */
    readonly battle?: HeldBattle;
    /** Swing the battle's view to where this shows the ship, or back with null (`BattleView.swing`). */
    readonly onSwing?: (seat: Seat | null, now?: boolean) => Promise<void>;
    readonly onDone: (blueprint: Blueprint) => void;
    readonly onCancel: () => void;
}

/** The ship editor over a battle, on a ship in it: what it is redesigned to is for its robots to build. */
export function RefitEditor({
    blueprint,
    integrity,
    leftOn = [],
    unbuilt,
    metal,
    unlocked = null,
    known,
    battle,
    onSwing,
    onDone,
    onCancel,
}: RefitEditorProps) {
    const dialog = useRef<HTMLDialogElement>(null);
    const { ships: library } = useLibrary();
    const [doc] = useState(
        () =>
            new EditorDocument(
                blueprint,
                leftOn.map(({ part }) => part),
                unbuilt,
            ),
    );
    const [refit] = useState(() => ({
        integrity: new Map([...integrity, ...doc.leftOnKeys.map((key, i) => [key, leftOn[i]!.left] as const)]),
        battle,
    }));
    const [held] = useState(
        () =>
            metal && {
                ...metal,
                standing: new Map([...metal.standing, ...doc.leftOnKeys.map((key, i) => [key, leftOn[i]!.standing] as const)]),
                holds: new Map([...metal.holds, ...doc.leftOnKeys.map((key, i) => [key, leftOn[i]!.holds] as const)]),
            },
    );
    /** Whether the battle is what is seen: before its view has swung to the ship, and once this is done with. */
    const [away, setAway] = useState(onSwing !== undefined);
    const leaving = useRef(false);
    // As opened, with the ids the document gave it.
    const [opened] = useState(() => doc.blueprint);
    const edits = useShipEditing(doc);
    const [ignored, setIgnored] = useState<Readonly<Record<string, number>>>({});
    // Before the drawing's own effects, which fit the ship to the room they find: none, in a dialog not yet open.
    useLayoutEffect(() => {
        dialog.current?.showModal();
        // Not its first button, which is Cancel, and which a Space meant for the battle would press.
        dialog.current?.focus();
    }, []);

    const { engine } = edits;
    const swing = useEffectEvent((seat: Seat | null, now?: boolean) => onSwing?.(seat, now) ?? Promise.resolve());
    useEffect(() => {
        if (engine === null) return;
        let gone = false;
        void engine.drawn
            .then(() => (gone ? undefined : swing(engine.seat())))
            .then(() => {
                if (!gone && !leaving.current) setAway(false);
            });
        return () => {
            gone = true;
        };
    }, [engine]);

    /** Back to the battle, from wherever the view has got to, and then `done`. */
    const leave = (done: () => void): void => {
        if (leaving.current) return;
        leaving.current = true;
        if (onSwing === undefined) {
            done();
            return;
        }
        const seat = away ? null : (engine?.seat() ?? null);
        setAway(true);
        void (async () => {
            if (seat !== null) {
                // The battle put where this has it, before this goes.
                await onSwing(seat, true);
                await new Promise((faded) => setTimeout(faded, FADE_S * 1000));
            }
            await onSwing(null);
            done();
        })();
    };

    const problem = doc.view.problems[0] ?? doc.refit?.refused ?? null;
    const { design } = doc.view;
    const spends = held && design !== null && doc.refit?.refused === null ? refitMetal(doc.refit, design, held) : null;
    const showRefit = edits.engine?.showRefit ?? true;
    const metalShown = spends === null ? [] : metalWarnings(spends);
    /** Ignore the warnings with these texts, or stop: the metal's only while this is open, since they are of this battle and not the design. */
    const ignoreWarnings = (texts: readonly string[], ignore: boolean): void => {
        const ours = metalShown.filter(({ text }) => texts.includes(text));
        setIgnored((was) => {
            const next = { ...was };
            for (const [kind, measure] of ours.flatMap(({ measures }) => Object.entries(measures))) {
                if (ignore) next[kind] = measure;
                else delete next[kind];
            }
            return next;
        });
        if (texts.length > ours.length) edits.ignoreWarnings(texts, ignore);
    };
    const damaged = [...integrity].some(([key, left]) => left < 1 && unbuilt?.has(key) !== true);
    // Sent back as it was, it is still to be built where any of it is not.
    const building = (unbuilt?.size ?? 0) > 0;

    return (
        <Dialog
            ref={dialog}
            id="refitEditor"
            tabIndex={-1}
            data-away={away}
            aria-labelledby="refitTitle"
            // Escape lets go of what is selected, as in the ship editor, rather than throwing the work away.
            // Taken at the key: a dialog closes on a second Escape however its cancel is answered.
            onKeyDown={(event) => {
                if (event.key === "Escape") event.preventDefault();
            }}
            onClose={() => leave(onCancel)}
        >
            <Bar>
                <h2 id="refitTitle">{`Redesigning ${blueprint.name}`}</h2>
                <Grow />
                <Button id="refitUndo" disabled={!doc.canUndo} onClick={edits.undo}>
                    Undo
                </Button>
                <Button id="refitRedo" disabled={!doc.canRedo} onClick={edits.redo}>
                    Redo
                </Button>
                <Button id="refitCancel" title="Back to the battle, leaving the ship as it is" onClick={() => leave(onCancel)}>
                    Cancel
                </Button>
                <Button
                    id="refitDone"
                    variant="primary"
                    title={problem === null ? "Back to the battle, for its robots to build this" : `Fix the design first: ${problem}`}
                    disabled={problem !== null}
                    onClick={() => leave(() => (doc.blueprint === opened && !building ? onCancel() : onDone(doc.blueprint)))}
                >
                    Done
                </Button>
            </Bar>
            <ShipWorkbench
                edits={edits}
                library={library}
                allowed={unlocked}
                {...(known === undefined ? {} : { known })}
                drawing={{ id: "refitView", refit }}
            >
                <section>
                    <h2>Problems</h2>
                    <ShipProblems
                        doc={doc}
                        envelope={edits.engine?.envelope() ?? null}
                        also={metalShown.map((warning) => ({ warning, ignored: isIgnored(warning, ignored) }))}
                        onIgnore={ignoreWarnings}
                        onShow={(modules) => edits.engine?.show(modules)}
                    />
                </section>
                <ShipRefit doc={doc} inBattle shown={showRefit} metal={spends} />
                {showRefit && (doc.refit?.takenDown.length ?? 0) > 0 && (
                    <Note id="refitKeep">Click a dashed module to keep it after all.</Note>
                )}
                {damaged && <Note id="refitDamage">Drawn as damaged as it is in the battle. Its robots mend it as they build.</Note>}
                <section>
                    <h2>What it works out to</h2>
                    <ShipStats doc={doc} envelope={edits.engine?.envelope() ?? null} against={null} />
                </section>
            </ShipWorkbench>
        </Dialog>
    );
}
