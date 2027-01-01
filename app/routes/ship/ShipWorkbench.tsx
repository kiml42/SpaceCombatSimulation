import { styled } from "@linaria/react";
import { useState, type ReactNode } from "react";
import type { DesignInFleet } from "~/editor/handoff";
import type { Library } from "~/editor/library";
import { previewSnapshot } from "~/editor/preview";
import { ARC_LABELS, ARC_TITLES, arcKeyOf } from "~/render/canvas2d";
import type { AssemblyInstance, Blueprint, ShipModuleKind } from "~/sim/index";
import { Button, ToggleButton } from "~/ui/buttons/Button";
import { ColourKey } from "~/ui/keys/ColourKey";
import { AddModule } from "./AddModule";
import { AssemblyPanel, SeveralSelected } from "./AssemblyPanels";
import type { DoctrineOpen } from "./DoctrineDetails";
import { ModulePanel, type ModuleFolds } from "./ModulePanel";
import { ShipCanvas, type ShipCanvasProps } from "./ShipCanvas";
import { isModuleSpec } from "./shipFields";
import type { ShipEdits } from "./useShipEditing";

const Body = styled.div`
    display: flex;
    flex: 1;
    min-height: 0;

    @media (width <= 800px) {
        flex-direction: column;
    }
`;

// Along the canvas's foot, below the readouts drawn on it.
const Overlays = styled.div`
    display: flex;
    gap: 0.4rem;
    align-items: center;
    padding: 0.35rem;
    border: 1px solid var(--colour-border);
    border-radius: 6px;
    background: #0b0f16cc;
`;

const Panel = styled.aside`
    width: 17rem;
    max-width: 45vw;
    padding: 0.7rem 0.9rem 2rem;
    overflow-y: auto;
    border-left: 1px solid var(--colour-border);

    h2 {
        margin: 1.2rem 0 0.4rem;
        color: var(--colour-muted);
        font-size: var(--font-size-small);
        font-weight: 400;
        letter-spacing: 0.08em;
        text-transform: uppercase;
    }

    > section:first-child h2 {
        margin-top: 0;
    }

    textarea {
        width: 100%;
        min-height: 3.2rem;
        resize: vertical;
    }

    label[data-warn="true"] {
        color: var(--colour-warning);
    }

    @media (width <= 800px) {
        width: auto;
        max-width: none;
        border-top: 1px solid var(--colour-border);
        border-left: none;
    }
`;

/** The modules to add, alone on the other side of the view from the ship and what is selected on it. */
const Sidebar = styled.div`
    display: flex;
    flex-direction: column;
    width: 17rem;
    max-width: 45vw;
    min-height: 0;
    border-right: 1px solid var(--colour-border);

    @media (width <= 800px) {
        width: auto;
        max-width: none;
        border-right: none;
        border-bottom: 1px solid var(--colour-border);
    }
`;

const Palette = styled(Panel)`
    flex: 1;
    width: auto;
    max-width: none;
    min-height: 0;
    border-left: none;

    @media (width <= 800px) {
        border-top: none;
    }
`;

/** What is selected, beside the design as a whole, folding away to a strip to leave the view more room. */
const Inspector = styled(Panel)`
    &[data-folded="true"] {
        width: 2.4rem;
        padding-inline: 0.3rem;
        overflow: hidden;
    }

    @media (width <= 800px) {
        &[data-folded="true"] {
            width: auto;
        }
    }
`;

/** Beside the selection's own heading, rather than a heading of its own. */
const FoldBar = styled.div`
    float: right;
    margin-left: 0.4rem;
`;

export const Note = styled.p`
    margin: 0.4rem 0 0;
    color: var(--colour-muted);
`;

export interface ShipWorkbenchProps {
    readonly edits: ShipEdits;
    /** The ships a pad, hangar or slipway may be given to build. */
    readonly library: Library<Blueprint>;
    /** The fleet the design is of, where it was opened from one. */
    readonly inFleet?: DesignInFleet | null;
    /** The kinds that may be added; every kind where null. */
    readonly allowed?: readonly ShipModuleKind[] | null;
    /** The kinds that may not be, but are shown as locked, rather than left out. */
    readonly known?: Readonly<Partial<Record<ShipModuleKind, number>>>;
    /** The kind to add next, shown as the thing to do. */
    readonly suggest?: ShipModuleKind | null;
    /** Whether a tutorial is under way, which sits in the selection's panel and keeps it open. */
    readonly touring?: boolean;
    /** Edit what a pad, hangar or slipway builds; not offered without it. */
    readonly onEditCraft?: (craft: string) => void;
    /** How the drawing starts, where not as it does for a design on its own. */
    readonly drawing?: Pick<ShipCanvasProps, "id" | "refit">;
    /** The design as a whole, down the right-hand side. */
    readonly children: ReactNode;
}

/** A ship being drawn: the modules to add, the drawing, what is selected on it, and the design as a whole. */
export function ShipWorkbench({
    edits,
    library,
    inFleet = null,
    allowed = null,
    known,
    suggest = null,
    touring = false,
    onEditCraft,
    drawing,
    children,
}: ShipWorkbenchProps) {
    const { editing, engine, setEngine, changed, mirror, deleteSelected, arriving, add, carry } = edits;
    const { doc } = editing;
    const [doctrineOpen, setDoctrineOpen] = useState<DoctrineOpen>(() => new Set());
    const [folds, setFolds] = useState<ModuleFolds>({ settings: false, figures: false });
    const [foldedOn, setFoldedOn] = useState<string | null>(null);
    const placement = doc.selections.length < 2 ? doc.selectedPlacement : null;
    const target = doc.selectedAssemblyPath() === null ? null : doc.selectedPlacement;
    const { design } = doc.view;
    const panelKey = JSON.stringify(doc.selection);
    // Shown only with something selected, or in the tutorial, which sits in it, and open there.
    const inspecting = doc.selections.length > 0 || touring;
    // Folded on what was selected when folded, so picking something else folds it out again.
    const selected = JSON.stringify(doc.selections);
    const folded = foldedOn === selected && !touring;

    return (
        <Body>
            <Sidebar id="shipSidebar">
                {/* Into a selected assembly, where one is. */}
                <Palette id="partPalette" aria-label="Add a module">
                    <AddModule
                        into={target !== null && !isModuleSpec(target) ? (target as AssemblyInstance).use : null}
                        fighter={doc.blueprint.fighter === true}
                        onAdd={add}
                        onPress={carry}
                        arriving={arriving}
                        allowed={allowed}
                        {...(known === undefined ? {} : { known })}
                        mirror={doc.mirrorMode}
                        onMirror={mirror}
                        suggest={suggest}
                    />
                </Palette>
            </Sidebar>
            <ShipCanvas
                {...drawing}
                doc={doc}
                onEngine={setEngine}
                changed={changed}
                gestureEnded={editing.endGesture}
                deleteSelected={deleteSelected}
                zoomed={changed}
                viewChanged={changed}
                // What is selected, apart from the design as a whole, so it is clear which a setting belongs to.
                side={
                    inspecting && (
                        <Inspector id="selectionPanel" aria-label="Selected" data-folded={folded}>
                            {/* Not in the tutorial, which sits in this panel and keeps it open. */}
                            {!touring && (
                                <FoldBar>
                                    <Button
                                        id="foldSelected"
                                        variant="icon"
                                        title={folded ? "Show what is selected" : "Fold away what is selected, to see more of the ship"}
                                        aria-expanded={!folded}
                                        aria-controls="selectionBody"
                                        onClick={() => setFoldedOn(folded ? null : selected)}
                                    >
                                        {folded ? "‹" : "›"}
                                    </Button>
                                </FoldBar>
                            )}
                            <div id="selectionBody" hidden={folded}>
                                {/* With several picked, only what can be done to a set: a panel editing one of them would edit whichever came first. */}
                                {doc.selections.length >= 2 && <SeveralSelected editing={editing} />}
                                {placement !== null && !isModuleSpec(placement) && (
                                    <AssemblyPanel
                                        key={panelKey}
                                        editing={editing}
                                        instance={placement as AssemblyInstance}
                                        onDelete={deleteSelected}
                                    />
                                )}
                                {placement !== null && isModuleSpec(placement) && (
                                    <ModulePanel
                                        key={panelKey}
                                        editing={editing}
                                        spec={placement}
                                        standing={drawing?.refit !== undefined}
                                        library={library}
                                        inFleet={inFleet}
                                        allowed={allowed}
                                        envelope={engine?.envelope() ?? null}
                                        doctrineOpen={doctrineOpen}
                                        onDoctrineOpen={setDoctrineOpen}
                                        folds={folds}
                                        onFolds={setFolds}
                                        onDelete={deleteSelected}
                                        onEditCraft={onEditCraft}
                                    />
                                )}

                                {doc.selections.length === 0 && (
                                    <Note id="nothingSelected">Select a module on the drawing to change it.</Note>
                                )}
                            </div>
                        </Inspector>
                    )
                }
            >
                <Overlays role="toolbar" aria-label="What the view shows">
                    <ToggleButton
                        id="showRefit"
                        title="Show what refitting to the design this was opened from would build and take down"
                        disabled={doc.refit === null}
                        pressed={engine?.showRefit ?? false}
                        onPressedChange={() => {
                            engine?.toggleRefit();
                            changed();
                        }}
                    >
                        Refit
                    </ToggleButton>
                    <Button
                        id="cycleArcs"
                        title={ARC_TITLES[engine?.arcs ?? "trigger"]}
                        onClick={() => {
                            engine?.cycleArcs();
                            changed();
                        }}
                    >
                        {ARC_LABELS[engine?.arcs ?? "trigger"]}
                    </Button>
                    <ColourKey
                        aria-label="Arcs key"
                        entries={design === null ? [] : arcKeyOf(engine?.arcs ?? "trigger", previewSnapshot(design))}
                    />
                </Overlays>
            </ShipCanvas>
            <Panel>{children}</Panel>
        </Body>
    );
}
