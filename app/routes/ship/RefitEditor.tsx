import { styled } from "@linaria/react";
import { useLayoutEffect, useRef, useState } from "react";
import { EditorDocument } from "~/editor/document";
import { useLibrary } from "~/features/storage/useLibrary";
import type { Blueprint, ShipModuleKind } from "~/sim/index";
import { Button } from "~/ui/buttons/Button";
import { ShipProblems, ShipRefit, ShipStats } from "./ShipReport";
import { Note, ShipWorkbench } from "./ShipWorkbench";
import { useShipEditing } from "./useShipEditing";

const Dialog = styled.dialog`
    width: 100%;
    max-width: none;
    height: 100%;
    max-height: none;
    padding: 0;
    border: none;
    background: var(--colour-background);
    color: var(--colour-text);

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
    /** The kinds it may be given, the rest shown as locked; every kind where null. */
    readonly unlocked?: readonly ShipModuleKind[] | null;
    readonly onDone: (blueprint: Blueprint) => void;
    readonly onCancel: () => void;
}

/** The ship editor over a battle, on a ship in it: what it is redesigned to is for its robots to build. */
export function RefitEditor({ blueprint, integrity, unlocked = null, onDone, onCancel }: RefitEditorProps) {
    const dialog = useRef<HTMLDialogElement>(null);
    const { ships: library } = useLibrary();
    const [doc] = useState(() => new EditorDocument(blueprint));
    const [refit] = useState(() => ({ integrity }));
    // As opened, with the ids the document gave it.
    const [opened] = useState(() => doc.blueprint);
    const edits = useShipEditing(doc);
    // Before the drawing's own effects, which fit the ship to the room they find: none, in a dialog not yet open.
    useLayoutEffect(() => {
        dialog.current?.showModal();
        // Not its first button, which is Cancel, and which a Space meant for the battle would press.
        dialog.current?.focus();
    }, []);

    const problem = doc.view.problems[0] ?? doc.refit?.refused ?? null;
    const damaged = [...integrity.values()].some((left) => left < 1);

    return (
        <Dialog
            ref={dialog}
            id="refitEditor"
            tabIndex={-1}
            aria-labelledby="refitTitle"
            // Escape lets go of what is selected, as in the ship editor, rather than throwing the work away.
            // Taken at the key: a dialog closes on a second Escape however its cancel is answered.
            onKeyDown={(event) => {
                if (event.key === "Escape") event.preventDefault();
            }}
            onClose={onCancel}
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
                <Button id="refitCancel" title="Back to the battle, leaving the ship as it is" onClick={onCancel}>
                    Cancel
                </Button>
                <Button
                    id="refitDone"
                    variant="primary"
                    title={problem === null ? "Back to the battle, for its robots to build this" : `Fix the design first: ${problem}`}
                    disabled={problem !== null}
                    onClick={() => (doc.blueprint === opened ? onCancel() : onDone(doc.blueprint))}
                >
                    Done
                </Button>
            </Bar>
            <ShipWorkbench edits={edits} library={library} allowed={unlocked} showLocked drawing={{ id: "refitView", refit }}>
                <section>
                    <h2>Problems</h2>
                    <ShipProblems
                        doc={doc}
                        envelope={edits.engine?.envelope() ?? null}
                        onIgnore={(texts, ignore) => edits.ignoreWarnings(texts, ignore)}
                        onSelect={(modules) => {
                            doc.selectModules(modules);
                            edits.refresh();
                        }}
                    />
                </section>
                <ShipRefit doc={doc} />
                {damaged && (
                    <Note id="refitDamage">
                        Drawn as it is in the battle, damage and unbuilt parts included. Its robots mend it as they build.
                    </Note>
                )}
                <section>
                    <h2>What it works out to</h2>
                    <ShipStats doc={doc} envelope={edits.engine?.envelope() ?? null} against={null} />
                </section>
            </ShipWorkbench>
        </Dialog>
    );
}
