import { styled } from "@linaria/react";
import { useEffect, useEffectEvent, useMemo, useReducer, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { useStorage } from "~/features/storage/StorageContext";
import { useLibrary } from "~/features/storage/useLibrary";
import { useSkirmish } from "~/features/skirmish/SkirmishProvider";
import { EditorDocument } from "~/editor/document";
import { arrivingModule, removeCopy, removeInstance, renameShip } from "~/editor/edit";
import { HULL_SNAP_PIXELS } from "~/editor/hullSnap";
import { arrival, arriveAt, arriveOnHull, settled, type Arrival } from "~/editor/placing";
import { SNAP_WITHIN_PIXELS } from "~/editor/snapping";
import { replacedName } from "~/editor/fleetEdit";
import { backToFleet, wearingFleets, withLivery } from "~/editor/livery";
import { LiveryPanel } from "~/features/livery/LiveryPanel";
import {
    battleRoute,
    designRoute,
    fleetRoute,
    handedDesign,
    mothershipKey,
    openShipRoute,
    shipFleet,
    type DesignInFleet,
} from "~/editor/handoff";
import { draftOf, keepDraft, sameShip } from "~/editor/draft";
import { emptyBlueprint, MY_SHIPS, nextName, toFileText, unusedName } from "~/editor/library";
import { ANGLE_SNAP_DEGREES, type ShipCanvas as Engine } from "~/editor/shipCanvas";
import type { KeyRow } from "~/host/keyHelp";
import { ARC_LABELS, ARC_TITLES, arcKeyOf } from "~/render/canvas2d";
import { previewSnapshot } from "~/editor/preview";
import { ColourKey } from "~/ui/keys/ColourKey";
import { inSkirmish, isBlind, playerTech, roundRange, settingsOf } from "~/scenarios/skirmish";
import {
    blueprintFaults,
    cornerCut,
    fighterProblem,
    fleetBlueprint,
    joinHangars,
    parseBlueprint,
    placementAt,
    shapeModule,
    withFleetFighters,
    type AssemblyInstance,
    type Blueprint,
    type ModulePath,
    type ModuleSpec,
    type ShipModuleKind,
} from "~/sim/index";
import { Button, ToggleButton } from "~/ui/buttons/Button";
import { LaunchDialog } from "~/ui/dialogs/LaunchDialog";
import { designWarnings, ignoring, isIgnored } from "~/editor/warnings";
import { PauseMenu, type MenuAction, type PauseMenuHandle } from "~/features/menu/PauseMenu";
import { useHelp } from "~/features/help/Help";
import { Tour } from "~/features/help/Tour";
import {
    outOfReach,
    REACH_TIP,
    SHIP_HELP_KEY,
    SHIP_HELP_LABEL,
    SHIP_REACH_KEY,
    ShipHelp,
    shipTutorial,
    tutorialSuggests,
} from "./ShipHelp";
import { LiveText } from "~/ui/fields/LiveText";
import { fromLibrary } from "../fleet/fleetOptions";
import { LibraryOptions } from "../fleet/LibraryOptions";
import { backBlock, SidebarTitle, SkirmishBudget } from "../fleet/SkirmishCard";
import { budgetUsed } from "~/features/skirmish/BudgetTable";
import { AddModule } from "./AddModule";
import { AssemblyPanel, SeveralSelected } from "./AssemblyPanels";
import type { DoctrineOpen } from "./DoctrineDetails";
import { ModulePanel, type ModuleFolds } from "./ModulePanel";
import { ShipCanvas } from "./ShipCanvas";
import type { ShipEditing } from "./shipEditing";
import { DEFAULTS, isModuleSpec, sentence } from "./shipFields";
import { Field } from "./shipLayout";
import { ShipProblems, ShipRefit, ShipStats } from "./ShipReport";

// Fixed text: the footer's height is part of the canvas's, so a line that grew and shrank would resize the view under the ship.
const KEYS: readonly KeyRow[] = [
    { keys: "Click a module", does: "Select it" },
    { keys: "Drag a module", does: "Move it" },
    {
        keys: "Drag a corner or edge",
        does: "Size it, pushing its neighbours; with Ctrl, alone; with Shift, about its middle. Its face lines up with edges parallel to it and the centre line. One on the centre line stays on it, unless Ctrl holds its other side still",
    },
    { keys: "Drag the turn arrow", does: "Turn it" },
    { keys: "Two touching selected", does: "Drag the face between them" },
    { keys: "Shift-click", does: "Pick several, for Create assembly, or Add to the last assembly picked" },
    { keys: "Assembly selected", does: "A new module goes into it" },
    { keys: "Alt", does: `Hold to escape the snaps: positions to a tenth of the grid on screen, facings to ${ANGLE_SNAP_DEGREES}°` },
    { keys: "Drag empty space", does: "Pan" },
    { keys: "Scroll", does: "Zoom" },
    { keys: "F", does: "Fit the ship in view" },
    { keys: "A", does: "Cycle the arcs drawn" },
    { keys: "Click a diagram in the corner", does: "Open it and hold the bearing clicked; click off it to close" },
    { keys: "M", does: "Turn sound on or off: what is selected or pointed at, as heard on the hull from its core" },
    { keys: "Delete or Backspace", does: "Remove what is selected" },
    { keys: "Escape", does: "Close an open diagram, or select nothing" },
    { keys: "Ctrl+Z, Ctrl+Shift+Z", does: "Undo, redo" },
];

const Main = styled.main`
    display: flex;
    flex-direction: column;
`;

const Bar = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    padding: 0.6rem 0.9rem;
    border-bottom: 1px solid var(--colour-border);

    /* Fixed, so the bar does not jump about as the ship's name is typed and the list resizes to it. */
    #ship {
        width: 11rem;
    }

    a[aria-disabled="true"] {
        opacity: 0.5;
        cursor: not-allowed;
    }
`;

const Grow = styled.span`
    flex: 1;
`;

const Back = styled.a`
    padding: 0.25rem 0.9rem;
    border: 1px solid var(--colour-primary-border);
    border-radius: 4px;
    background: var(--colour-primary);
    color: #fff;
    font-weight: 600;
    text-decoration: none;
`;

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

/** How far a press in Add a module moves, pixels, before it carries the module rather than clicking it. */
const CARRY_SLOP_PX = 4;

/** Weapons a tutorial may suggest, the likeliest first. */
const WEAPON_KINDS: readonly ShipModuleKind[] = ["turret", "hullGun", "beamTurret", "hullBeam", "railGun", "plasmaLance"];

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

const Warning = styled.p`
    margin: 0.4rem 0 0;
    color: var(--colour-warning);
`;

const Naming = styled.section`
    > input,
    > p {
        width: 100%;
        margin-bottom: 0.4rem;
    }
`;

const Note = styled.p`
    margin: 0.4rem 0 0;
    color: var(--colour-muted);
`;

function problemOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** The design handed over in the address, or null after saying why it could not be read. */
function handed(search: URLSearchParams): DesignInFleet | null {
    try {
        return handedDesign(search);
    } catch (error) {
        window.alert(`Could not read the fleet's design handed over.\n\n${problemOf(error)}`);
        return null;
    }
}

/** The ship editor, opened afresh for each mothership's craft, so going down to one or back up starts from what the address hands it. */
export function ShipRoute() {
    const [search] = useSearchParams();
    return <ShipPage key={mothershipKey(search)} />;
}

/** The pad or slipway to select on opening, handed over by a craft's editor going back up. */
function selectOnOpen(state: unknown): ModulePath | null {
    const at = (state as { select?: unknown } | null)?.select;
    return Array.isArray(at) ? (at as ModulePath) : null;
}

/**
 * A ship drawn module by module, with every figure the battle would give it,
 * saved to browser storage and exported as a blueprint file. Opened from a
 * fleet, it is one of the fleet's designs, to be taken back to it.
 *
 * The editor is independent of the running simulation and tightly coupled to
 * its laws: every mass, thrust, gun figure and arc here comes out of
 * `compileDraft`, and the ship is drawn by the battle's own renderer, so the
 * picture and the numbers are what the battle would make of it.
 */
/** Where the ship editor launches a design. */
type LaunchTo = "simulator" | "skirmish" | "fleet";

export function ShipPage() {
    const { ships: library } = useLibrary();
    const storage = useStorage();
    const [search, setSearch] = useSearchParams();
    const navigate = useNavigate();
    const location = useLocation();
    const skirmishes = useSkirmish();
    const [inFleet] = useState(() => handed(search));
    // In a skirmish, what is made or changed is filed under the skirmish.
    const filed = (blueprint: Blueprint): Blueprint =>
        inFleet?.skirmish === undefined ? blueprint : inSkirmish(blueprint, inFleet.skirmish);
    const [doc] = useState(() => {
        const named = search.get("open");
        // The work as it was left, before the saved copy of the same ship.
        const read = (): Blueprint | null =>
            draftOf(storage, named) ?? (named === null ? null : fromLibrary(library, named)) ?? fromLibrary(library, "Stock/Corvette");
        // As it flies in its fleet, carrying the fleet's fighters for its pads.
        const opened =
            inFleet === null
                ? null
                : wearingFleets(withFleetFighters(inFleet.fleet.designs[inFleet.design]!, inFleet.fleet.designs), inFleet.fleet);
        const made = new EditorDocument(filed(opened ?? read() ?? emptyBlueprint("New ship")));
        const select = selectOnOpen(location.state);
        if (select !== null && placementAt(made.blueprint, select) !== null) made.select(select);
        return made;
    });
    // The document is changed in place; this is what re-renders the panels when it is.
    const [, changed] = useReducer((n: number) => n + 1, 0);
    const [engine, setEngine] = useState<Engine | null>(null);
    const [doctrineOpen, setDoctrineOpen] = useState<DoctrineOpen>(() => new Set());
    const [folds, setFolds] = useState<ModuleFolds>({ settings: false, figures: false });
    const [liveryOpen, setLiveryOpen] = useState(false);
    const [foldedOn, setFoldedOn] = useState<string | null>(null);
    // Whether the next edit continues the last: a drag or a held arrow key is one undo step, not hundreds.
    const gesture = useRef(false);
    const menu = useRef<PauseMenuHandle>(null);
    // A first ship from nothing goes straight into the tutorial; anything else is offered it first.
    const [startsBlank] = useState(() => doc.view.modules.length === 0);
    const help = useHelp(SHIP_HELP_KEY, { auto: !startsBlank });
    const [toured] = useState(() => startsBlank && !help.seen);
    // The tutorial's step, while it runs.
    const [tour, setTour] = useState<number | null>(toured ? 0 : null);
    // Told what a core's reach is the first time something is out of it, and not while anything else is showing.
    const reachTip = useHelp(SHIP_REACH_KEY, { auto: false, key: false });
    useEffect(() => {
        if (!toured) return;
        try {
            storage.setItem(SHIP_HELP_KEY, "seen");
        } catch {
            // Not remembered: it starts again next time.
        }
    }, [toured, storage]);

    const refresh = (): void => {
        changed();
        engine?.changed();
    };
    const editing: ShipEditing = {
        doc,
        change: (next, continues = false) => {
            if (next === null) return;
            if (continues && gesture.current) doc.amend(filed(next));
            else doc.apply(filed(next));
            gesture.current = continues;
            refresh();
        },
        refresh,
        endGesture: () => {
            gesture.current = false;
        },
        snapMetres: () => engine?.snapMetres() ?? 0.5,
    };
    const deleteSelected = (): void => {
        const assembly = doc.selectedAssemblyPath();
        if (assembly !== null) return editing.change(removeInstance(doc.blueprint, assembly));
        const origin = doc.selectedOrigin();
        if (origin !== null) editing.change(removeCopy(doc.blueprint, origin));
    };
    const reopen = (blueprint: Blueprint): void => {
        doc.replace(filed(blueprint));
        engine?.easeToNext();
        gesture.current = false;
        refresh();
    };

    // Leaving for another route keeps the work in the library, in case it was not saved; a reload
    // finds it in the draft. Revert is how changes are thrown away. Only work done since the page
    // opened: a draft reopened and left untouched stays the draft rather than becoming the saved copy.
    const [openedWith] = useState(() => doc.blueprint);
    const keep = (): void => {
        if (doc.blueprint === openedWith) return;
        try {
            library.saveIfChanged(doc.blueprint);
        } catch {
            // Storage full or refused: nothing more to be done on the way out.
        }
    };
    const leaving = useEffectEvent(keep);
    useEffect(() => () => leaving(), []);

    // Opened from a fleet, the address is kept up to date as the design is edited, so a reload picks up where this left off.
    const blueprint = doc.blueprint;
    const [ownKey] = useState(() => mothershipKey(search));
    const remember = useEffectEvent(() => {
        // Not once it has left, for another route or another craft's editor: the next page may not be drawn yet, and this would take its address.
        const hash = window.location.hash;
        const query = new URLSearchParams(hash.includes("?") ? hash.slice(hash.indexOf("?")) : "");
        if (inFleet === null || !hash.startsWith("#/ship") || mothershipKey(query) !== ownKey) return;
        const fleet = backToFleet(inFleet.fleet, inFleet.design, doc.blueprint);
        const design = replacedName(inFleet.fleet, inFleet.design, doc.blueprint);
        const route = designRoute({ ...inFleet, fleet, design });
        setSearch(new URLSearchParams(route.slice(route.indexOf("?"))), { replace: true });
    });
    useEffect(() => {
        if (inFleet === null) return;
        const timer = setTimeout(remember, 300);
        return () => clearTimeout(timer);
    }, [inFleet, blueprint]);

    // Otherwise the draft keeps the work and the address names the ship, so a reload reopens it.
    const keepWork = useEffectEvent(() => keepDraft(storage, doc.blueprint));
    useEffect(() => {
        if (inFleet !== null) return;
        const timer = setTimeout(keepWork, 300);
        return () => clearTimeout(timer);
    }, [inFleet, blueprint]);
    const name = blueprint.name;
    const key = library.keyOf(blueprint);
    const named = useEffectEvent(() => {
        if (inFleet === null && search.get("open") !== key) setSearch({ open: key }, { replace: true });
    });
    useEffect(() => named(), [key]);

    /** A module of this kind as it arrives, sized for the ship (`sizedToShip`), as a triangle cut from that box where asked. */
    const arriving = (kind: ShipModuleKind, triangle = false): ModuleSpec => {
        const box = arrivingBox(kind);
        return triangle ? (shapeModule(box, cornerCut(box)) ?? box) : box;
    };
    const arrivingBox = (kind: ShipModuleKind): ModuleSpec => {
        const spec: ModuleSpec = { ...DEFAULTS[kind], x: 0, y: 0 };
        // The first module of a new ship is where it starts, at the size it starts at: the view is still the last ship's.
        if ((doc.blueprint.modules ?? []).length === 0) return spec;
        return arrivingModule(
            spec,
            engine?.visible() ?? { x: 0, y: 0, width: 100, height: 100 },
            editing.snapMetres(),
            doc.view.modules,
            doc.lastPicked(kind),
        );
    };

    /** Clicked in the list: on the hull wherever its kind goes, or where it arrives on a ship with no hull yet. */
    const add = (kind: ShipModuleKind, triangle: boolean): void => {
        if (carried.current) return;
        const arrived = arrival(doc, arriving(kind, triangle));
        if (arrived === null) return;
        const placed = settled(
            arrived,
            arriveOnHull(arrived, SNAP_WITHIN_PIXELS / (engine?.cssScale() ?? 1), editing.snapMetres()) ?? arrived.blueprint,
        );
        doc.apply(placed.blueprint);
        doc.selectAt(placed.drawn, placed.path);
        gesture.current = false;
        refresh();
    };

    // Set while a module carried in from the list is let go of, so the click that follows adds no second one.
    const carried = useRef(false);

    /**
     * Pressed in the list: a drag carries the module onto the drawing, snapping
     * onto the hull as it goes, and a press that goes nowhere is a click. Off
     * the drawing it is not on the ship, and let go of there it is not added.
     */
    const carry = (kind: ShipModuleKind, triangle: boolean, pressed: ReactPointerEvent<HTMLElement>): void => {
        if (pressed.button !== 0 || engine === null) return;
        const { clientX: x0, clientY: y0 } = pressed;
        const before = doc.selections.slice();
        const putBack = (): void => {
            doc.withdraw();
            doc.select(null);
            for (const path of before) doc.togglePath(path);
        };
        let arrived: Arrival | null = null;
        let started = false;
        let shown = false;
        const move = (event: PointerEvent): void => {
            if (!started) {
                if (Math.hypot(event.clientX - x0, event.clientY - y0) < CARRY_SLOP_PX) return;
                started = true;
                arrived = arrival(doc, arriving(kind, triangle));
            }
            if (arrived === null) return;
            const at = engine.pointAt(event.clientX, event.clientY);
            if (at === null) {
                if (!shown) return;
                putBack();
                shown = false;
            } else {
                const scale = engine.cssScale();
                const next = settled(
                    arrived,
                    arriveAt(
                        arrived,
                        at.x,
                        at.y,
                        HULL_SNAP_PIXELS / scale,
                        SNAP_WITHIN_PIXELS / scale,
                        editing.snapMetres(),
                        event.altKey || !engine.snapsToHull(arrived.spec),
                    ),
                );
                if (shown) doc.amend(next.blueprint);
                else doc.apply(next.blueprint);
                shown = true;
                doc.selectAt(next.drawn, next.path);
            }
            refresh();
        };
        const end = (cancelled: boolean): void => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", cancel);
            if (!started) return;
            if (cancelled && shown) putBack();
            gesture.current = false;
            carried.current = true;
            window.setTimeout(() => (carried.current = false));
            refresh();
        };
        const up = (): void => end(false);
        const cancel = (): void => end(true);
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", cancel);
    };

    const entries = library.list();
    // Names are a category's own: a new ship or a copy goes under the player's.
    // Read when called, so a name saved since this render, as by Save and leave, counts.
    const taken = (): string[] =>
        library
            .list()
            .filter((entry) => entry.category === MY_SHIPS)
            .map((entry) => entry.name);
    const listed = entries.some((entry) => entry.key === key);
    const reserved = library.reserved();
    // What Revert goes back to: the saved copy, where the work differs from it.
    let saved: Blueprint | null = null;
    try {
        saved = listed ? library.load(key) : null;
    } catch {
        // Unreadable: nothing to go back to.
    }
    const reverts = saved !== null && !sameShip(saved, blueprint);
    const broken = doc.view.problems[0];
    // A design that would not fly stays here until it would, so a fleet never carries one it cannot be fixed from.
    const refuseBroken = (event: { preventDefault(): void }): boolean => {
        if (broken === undefined) return false;
        event.preventDefault();
        window.alert(`Fix the design first: ${broken}`);
        return true;
    };
    const shipWarnings = () => designWarnings(doc.view.design, engine?.envelope() ?? null, doc.view.faulty);
    const ignoreWarnings = (texts: readonly string[], ignore: boolean): void =>
        editing.change(
            ignoring(
                doc.blueprint,
                shipWarnings().filter((warning) => texts.includes(warning.text)),
                ignore,
            ),
        );
    // Launched on with warnings it does not ignore only once asked: where it is going, and what it asked about.
    const [launching, setLaunching] = useState<{ readonly to: LaunchTo; readonly asked: readonly string[] } | null>(null);

    const placement = doc.selections.length < 2 ? doc.selectedPlacement : null;
    const into = doc.selectedAssemblyPath();
    const target = into === null ? null : doc.selectedPlacement;
    const asked = blueprint.fighter === true;
    const design = doc.view.design;
    const notFighter = asked && design !== null && !design.fighter ? fighterProblem(design.modules.map((m) => m.spec)) : null;
    // Offered only to a layout a fighter could be; one already asked for stays, to be taken off.
    const barred = asked ? null : fighterProblem(doc.view.modules);
    const fighterTitle =
        barred !== null
            ? `${sentence(barred)}.`
            : notFighter !== null
              ? `Flies as an ordinary ship: ${notFighter}.`
              : "A strike craft: no turrets, robot bay, claw, pad, port or slipway, and nothing thick. It flies in the weapons layer, and drops into the hull layer as well only when its doctrine commits it to ram.";
    const panelKey = JSON.stringify(doc.selection);

    const exportShip = (): void => {
        const url = URL.createObjectURL(new Blob([toFileText(doc.blueprint)], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = `${name.replace(/[^\w.-]+/g, "-").toLowerCase()}.ship.json`;
        link.click();
        URL.revokeObjectURL(url);
    };
    // Filed under the player's own category, which the editor then shows.
    const save = (): void => {
        const filed = library.save(doc.blueprint);
        if (filed === doc.blueprint) return;
        doc.apply(filed);
        gesture.current = false;
        refresh();
    };
    const newShip = (): void => menu.current?.leave(() => reopen(emptyBlueprint(unusedName("New ship", taken()))));
    // On the undo stack, so undo brings the ship back and Save puts it in the library again.
    const deleteShip = (): void => {
        if (!window.confirm(`Delete the saved copy of ${name}?`)) return;
        library.remove(key);
        doc.apply(
            emptyBlueprint(
                unusedName(
                    "New ship",
                    taken().filter((each) => each !== name),
                ),
            ),
        );
        engine?.easeToNext();
        gesture.current = false;
        refresh();
    };
    // On the undo stack too, so undo brings the changes back.
    const revert: MenuAction = {
        id: "revertShip",
        label: "Revert to saved",
        title: "Throw away the changes since this ship was last saved",
        disabled: !reverts,
        onSelect: () => saved !== null && editing.change(saved),
    };
    const exporting: MenuAction = { id: "exportShip", label: "Export ship", onSelect: exportShip };
    // A design opened from a fleet is the fleet's: opening another here would leave it behind.
    const actions: MenuAction[] =
        inFleet !== null
            ? [revert, exporting]
            : [
                  // Left unsaved, as a new ship is: how a stock hull becomes the start of the player's own without shadowing it.
                  {
                      id: "duplicateShip",
                      label: "Copy ship",
                      title: "Start a copy of this ship under a new name",
                      onSelect: () => {
                          doc.replace(library.filed(renameShip(doc.blueprint, unusedName(nextName(name), taken()))));
                          gesture.current = false;
                          refresh();
                      },
                  },
                  revert,
                  exporting,
                  { id: "importTrigger", label: "Import ship", onSelect: () => document.getElementById("importShip")?.click() },
              ];
    // On a blank ship of its own; a fleet's design is the fleet's, so on that as it stands, its goals met so far ticked.
    const startTutorial = (): void => {
        if (inFleet !== null) return setTour(0);
        menu.current?.leave(() => {
            reopen(emptyBlueprint(unusedName("New ship", taken())));
            setTour(0);
        });
    };
    // In a skirmish, the first weapon unlocked where a turret is not.
    const tech = inFleet?.skirmish === undefined ? null : playerTech(inFleet.skirmish);
    const weapon: ShipModuleKind =
        tech === null || tech.includes("turret") ? "turret" : (WEAPON_KINDS.find((kind) => tech.includes(kind)) ?? "turret");
    const fleetNow = inFleet === null ? null : backToFleet(inFleet.fleet, inFleet.design, blueprint);
    const skirmishNow = inFleet?.skirmish === undefined || fleetNow === null ? null : { ...inFleet.skirmish, player: fleetNow };
    const tourSteps =
        tour === null
            ? null
            : shipTutorial(doc, engine?.envelope() ?? null, {
                  inFleet: inFleet !== null,
                  weapon,
                  budget: skirmishNow === null ? null : budgetUsed(skirmishNow),
              });
    const tourSuggests = tourSteps === null ? null : tutorialSuggests(tourSteps[tour!], weapon);
    // Shown only with something selected, or in the tutorial, which sits in it, and open there.
    const inspecting = doc.selections.length > 0 || tourSteps !== null;
    // Folded on what was selected when folded, so picking something else folds it out again.
    const selected = JSON.stringify(doc.selections);
    const folded = foldedOn === selected && tourSteps === null;
    // Built each render, so a launch answered in the dialog takes what was ignored there with it.
    const launches: Record<LaunchTo, () => void> = {
        simulator: () => void navigate(battleRoute(shipFleet(doc.blueprint), true)),
        skirmish: () => {
            if (skirmishNow === null) return;
            skirmishes.setSkirmish(skirmishNow);
            void navigate("/skirmish");
        },
        fleet: () => {
            if (inFleet !== null) void navigate(fleetRoute(backToFleet(inFleet.fleet, inFleet.design, doc.blueprint), inFleet.skirmish));
        },
    };
    const launch = (to: LaunchTo): void => {
        const live = shipWarnings().filter((warning) => !isIgnored(warning, doc.blueprint.ignoredWarnings));
        if (live.length > 0) setLaunching({ to, asked: live.map((warning) => warning.text) });
        else launches[to]();
    };

    // Down to what a pad or slipway builds, as a design of the fleet; a ship on its own is made a fleet of it and what it builds.
    const editCraft = (craft: string): void => {
        const at = doc.selection;
        if (at === null) return;
        const here: DesignInFleet =
            inFleet === null
                ? { fleet: joinHangars(shipFleet(doc.blueprint)), design: doc.blueprint.name, alone: true }
                : {
                      ...inFleet,
                      fleet: backToFleet(inFleet.fleet, inFleet.design, doc.blueprint),
                      design: replacedName(inFleet.fleet, inFleet.design, doc.blueprint),
                  };
        if (here.fleet.designs[craft] === undefined) {
            window.alert(`${craft} is not carried by this ship, so there is nothing to edit.`);
            return;
        }
        const mothership = { design: here.design, at, ...(inFleet?.mothership === undefined ? {} : { mothership: inFleet.mothership }) };
        void navigate(designRoute({ ...here, design: craft, mothership }));
    };
    const mothership = inFleet?.mothership ?? null;
    // Back up to the ship that builds this one, its pad or slipway selected.
    const backToMothership = (event: { preventDefault(): void }): void => {
        event.preventDefault();
        if (inFleet === null || mothership === null || refuseBroken(event)) return;
        const fleet = backToFleet(inFleet.fleet, inFleet.design, doc.blueprint);
        const state = { select: mothership.at };
        if (inFleet.alone === true && mothership.mothership === undefined) {
            // The ship on its own again, carrying what it builds, reopened from the draft.
            const ship = withLivery(fleetBlueprint(fleet, mothership.design), fleet.livery);
            keepDraft(storage, ship);
            void navigate(openShipRoute(library.keyOf(ship)), { state });
            return;
        }
        const { mothership: _, ...rest } = inFleet;
        const up = { ...rest, fleet, design: mothership.design };
        void navigate(designRoute(mothership.mothership === undefined ? up : { ...up, mothership: mothership.mothership }), { state });
    };
    // What the mothership's pad or slipway makes of this design as it now is, in the battle's own words.
    const builtOn = useMemo(() => {
        if (inFleet === null || mothership === null) return [];
        const fleet = backToFleet(inFleet.fleet, inFleet.design, blueprint);
        const craft = replacedName(inFleet.fleet, inFleet.design, blueprint);
        const faults = blueprintFaults(fleetBlueprint(fleet, mothership.design))
            .map((fault) => /— (?:pad|slipway|hangar): (.*)$/.exec(fault.message)?.[1])
            .filter((message): message is string => message !== undefined && message.includes(craft));
        return [...new Set(faults)];
    }, [inFleet, mothership, blueprint]);
    const spot = mothership === null || inFleet === null ? null : placementAt(inFleet.fleet.designs[mothership.design]!, mothership.at);
    const spotKind =
        spot !== null && isModuleSpec(spot) && spot.kind === "slipway"
            ? "slipway"
            : spot !== null && isModuleSpec(spot) && spot.kind === "fighterBay"
              ? "hangar"
              : "pad";

    return (
        <Main>
            <Bar>
                <PauseMenu
                    ref={menu}
                    title="Ship editor"
                    actions={actions}
                    keys={KEYS}
                    // A ship opened from a fleet goes back through it, not the library.
                    unsaved={inFleet === null && (!listed || reverts) ? { what: name, save } : null}
                    help={{ label: SHIP_HELP_LABEL, show: help.show }}
                />
                {inFleet === null && (
                    <select
                        id="ship"
                        aria-label="Ship"
                        title="Open a ship"
                        value={key}
                        onChange={(event) => {
                            const opened = fromLibrary(library, event.target.value);
                            if (opened !== null) menu.current?.leave(() => reopen(opened));
                        }}
                    >
                        {!listed && <option value={key}>{`${name} (unsaved)`}</option>}
                        <LibraryOptions entries={entries} />
                    </select>
                )}
                {inFleet === null && (
                    <Button id="newShip" onClick={newShip}>
                        New ship
                    </Button>
                )}
                <Button id="saveShip" title="Save this ship to the library" onClick={save}>
                    Save
                </Button>
                {inFleet === null && (
                    <Button id="deleteShip" title="Delete this ship's saved copy" disabled={!library.isSaved(key)} onClick={deleteShip}>
                        Delete
                    </Button>
                )}
                <input
                    id="importShip"
                    type="file"
                    accept="application/json,.json"
                    hidden
                    onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (file === undefined) return;
                        void file.text().then((text) => {
                            let imported: Blueprint;
                            try {
                                imported = parseBlueprint(JSON.parse(text));
                            } catch (error) {
                                window.alert(`Could not read that file.\n\n${problemOf(error)}`);
                                return;
                            }
                            // A name is identity, and a clash is what a friend's updated ship looks like: so ask.
                            imported = library.filed(imported);
                            if (library.isSaved(library.keyOf(imported))) {
                                const answer = window.prompt(
                                    `You already have a saved ship called ${imported.name} in ${imported.category ?? MY_SHIPS}. Give this one a different name, or keep the name to replace yours.`,
                                    imported.name,
                                );
                                if (answer === null) return;
                                imported = { ...imported, name: answer.trim() || imported.name };
                            }
                            const read = imported;
                            menu.current?.leave(() => reopen(read));
                        });
                    }}
                />
                <Grow />
                <Button
                    id="undo"
                    disabled={!doc.canUndo}
                    onClick={() => {
                        doc.undo();
                        gesture.current = false;
                        refresh();
                    }}
                >
                    Undo
                </Button>
                <Button
                    id="redo"
                    disabled={!doc.canRedo}
                    onClick={() => {
                        doc.redo();
                        gesture.current = false;
                        refresh();
                    }}
                >
                    Redo
                </Button>
                {/* In a skirmish, the way into battle is back through it. */}
                {inFleet?.skirmish === undefined && (
                    <a
                        id="battleLink"
                        href="#/simulator"
                        title="Try this design in the Simulator"
                        aria-disabled={broken !== undefined}
                        onClick={(event) => {
                            event.preventDefault();
                            if (!refuseBroken(event)) launch("simulator");
                        }}
                    >
                        Test in Simulator
                    </a>
                )}
                {mothership !== null && (
                    <Back
                        id="backToMothership"
                        href="#/ship"
                        title={`Take this design back up to ${mothership.design}, whose ${spotKind} builds it`}
                        aria-disabled={broken !== undefined}
                        onClick={backToMothership}
                    >
                        {`Up to ${mothership.design}`}
                    </Back>
                )}
                {skirmishNow !== null && (
                    <Back
                        id="backToSkirmish"
                        href="#/skirmish"
                        title="Fight the skirmish round with this design"
                        aria-disabled={backBlock(skirmishNow, broken === undefined) !== null}
                        onClick={(event) => {
                            event.preventDefault();
                            if (refuseBroken(event)) return;
                            const block = backBlock(skirmishNow, true);
                            if (block !== null) return window.alert(block);
                            launch("skirmish");
                        }}
                    >
                        Back to Skirmish
                    </Back>
                )}
                {inFleet !== null && inFleet.alone !== true && (
                    <Back
                        id="backToFleet"
                        href="#/fleet"
                        title="Take this design back to its fleet"
                        aria-disabled={broken !== undefined}
                        onClick={(event) => {
                            event.preventDefault();
                            if (!refuseBroken(event)) launch("fleet");
                        }}
                    >
                        Back to fleet
                    </Back>
                )}
            </Bar>
            <Body>
                <Sidebar id="shipSidebar">
                    {/* Into a selected assembly, where one is. */}
                    <Palette id="partPalette" aria-label="Add a module">
                        <AddModule
                            into={target !== null && !isModuleSpec(target) ? (target as AssemblyInstance).use : null}
                            fighter={asked}
                            onAdd={add}
                            onPress={carry}
                            arriving={arriving}
                            allowed={tech}
                            mirror={doc.mirrorMode}
                            onMirror={(on) => {
                                doc.setMirrorMode(on);
                                refresh();
                            }}
                            suggest={tourSteps === null ? (doc.blueprint.modules.length === 0 ? "core" : null) : tourSuggests}
                        />
                    </Palette>
                </Sidebar>
                <ShipCanvas
                    doc={doc}
                    onEngine={setEngine}
                    changed={changed}
                    gestureEnded={() => {
                        gesture.current = false;
                    }}
                    deleteSelected={deleteSelected}
                    zoomed={changed}
                    viewChanged={changed}
                    // What is selected, apart from the design as a whole, so it is clear which a setting belongs to.
                    side={
                        inspecting && (
                            <Inspector id="selectionPanel" aria-label="Selected" data-folded={folded}>
                                {/* Not in the tutorial, which sits in this panel and keeps it open. */}
                                {tourSteps === null && (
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
                                            library={library}
                                            inFleet={inFleet}
                                            envelope={engine?.envelope() ?? null}
                                            doctrineOpen={doctrineOpen}
                                            onDoctrineOpen={setDoctrineOpen}
                                            folds={folds}
                                            onFolds={setFolds}
                                            onDelete={deleteSelected}
                                            onEditCraft={editCraft}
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
                <Panel>
                    {inFleet !== null && inFleet.alone !== true && (
                        <SidebarTitle id="inFleetTitle">
                            {inFleet.skirmish === undefined ? `In ${inFleet.fleet.name}` : `Skirmish — round ${inFleet.skirmish.round}`}
                        </SidebarTitle>
                    )}
                    {inFleet !== null && inFleet.skirmish === undefined && inFleet.alone !== true && (
                        <Note id="inFleetNote">Back to fleet takes this design back to every ship of it in the fleet.</Note>
                    )}
                    {mothership !== null && (
                        <section id="builtOn">
                            <h2>{`Built on ${mothership.design}`}</h2>
                            <Note>
                                {spot !== null && isModuleSpec(spot)
                                    ? `Its ${spotKind} is ${spot.length.toFixed(1)} × ${spot.width.toFixed(1)} m.`
                                    : `Its ${spotKind} is gone.`}
                            </Note>
                            {builtOn.map((warning) => (
                                <Warning
                                    key={warning}
                                >{`${sentence(warning)}: change this design, or go up to ${mothership.design} and change its ${spotKind}.`}</Warning>
                            ))}
                        </section>
                    )}
                    <Naming>
                        <h2>
                            <label htmlFor="shipName">Design name</label>
                        </h2>
                        <LiveText
                            id="shipName"
                            title="The design's name, which is its identity"
                            value={name}
                            onStart={editing.endGesture}
                            onType={(typed) => {
                                const next = typed.trim();
                                if (next !== "") editing.change(renameShip(doc.blueprint, next), true);
                            }}
                        />
                        <h2>
                            <label htmlFor="shipCategory">Category</label>
                        </h2>
                        <LiveText
                            id="shipCategory"
                            list="shipCategories"
                            disabled={inFleet?.skirmish !== undefined}
                            title={
                                inFleet?.skirmish === undefined
                                    ? "What it is grouped under wherever ships are chosen. With its name, what it is known by: two ships can share a name in different categories"
                                    : "Filed under the skirmish it is made for"
                            }
                            placeholder={MY_SHIPS}
                            value={blueprint.category ?? ""}
                            onStart={editing.endGesture}
                            onType={(typed) => {
                                const text = typed.trim();
                                const next = { ...doc.blueprint };
                                if (text === "") delete next.category;
                                else next.category = text;
                                editing.change(next, true);
                            }}
                        />
                        <datalist id="shipCategories">
                            {[...new Set([MY_SHIPS, ...entries.flatMap((entry) => entry.category ?? [])])]
                                .filter((category) => !reserved.has(category))
                                .sort()
                                .map((category) => (
                                    <option key={category} value={category} />
                                ))}
                        </datalist>
                        {inFleet === null && reserved.has(blueprint.category ?? "") && (!listed || reverts) && (
                            <Note id="reservedCategory">{`${blueprint.category} is for the game's own ships: saved, this goes under ${MY_SHIPS}.`}</Note>
                        )}
                        <Field>
                            <label htmlFor="shipFighter" id="shipFighterLabel" data-warn={notFighter !== null} title={fighterTitle}>
                                fighter
                            </label>
                            <input
                                id="shipFighter"
                                type="checkbox"
                                title={fighterTitle}
                                disabled={barred !== null}
                                checked={asked}
                                onChange={(event) => {
                                    const next = { ...doc.blueprint };
                                    if (event.target.checked) next.fighter = true;
                                    else delete next.fighter;
                                    editing.change(next);
                                }}
                            />
                        </Field>
                    </Naming>
                    <section>
                        <h2>Problems</h2>
                        <ShipProblems
                            doc={doc}
                            envelope={engine?.envelope() ?? null}
                            onIgnore={ignoreWarnings}
                            onSelect={(modules) => {
                                doc.selectModules(modules);
                                refresh();
                            }}
                        />
                    </section>
                    {skirmishNow !== null && <SkirmishBudget skirmish={skirmishNow} flies={broken === undefined} enemy={false} />}
                    <section>
                        <h2>What it works out to</h2>
                        <ShipStats
                            doc={doc}
                            envelope={engine?.envelope() ?? null}
                            against={
                                inFleet?.skirmish === undefined || isBlind(inFleet.skirmish)
                                    ? null
                                    : {
                                          enemy: inFleet.skirmish.enemy,
                                          range: roundRange(
                                              inFleet.skirmish.player,
                                              inFleet.skirmish.enemy,
                                              settingsOf(inFleet.skirmish).gap,
                                          ),
                                      }
                            }
                        />
                    </section>
                    <ShipRefit doc={doc} />
                    <LiveryPanel
                        livery={blueprint.livery}
                        whose={inFleet === null ? "this ship's" : "the fleet's"}
                        note={
                            inFleet === null
                                ? "Worn flying alone. In a fleet, the fleet's livery is worn instead."
                                : `Worn by every ship in ${inFleet.fleet.name}, and taken back to it with this design.`
                        }
                        open={liveryOpen}
                        onOpen={setLiveryOpen}
                        onChange={(livery, continues) => {
                            const next = withLivery(doc.blueprint, livery);
                            editing.change(next, continues);
                        }}
                        onEnd={editing.endGesture}
                    />
                    <section>
                        <h2>Ship notes</h2>
                        <LiveText
                            id="shipNotes"
                            aria-label="Ship notes"
                            multiline
                            placeholder="why the ship is shaped this way"
                            value={blueprint.notes ?? ""}
                            onStart={editing.endGesture}
                            onType={(typed) => {
                                const text = typed.trim();
                                const next = { ...doc.blueprint };
                                if (text === "") delete next.notes;
                                else next.notes = text;
                                editing.change(next, true);
                            }}
                        />
                    </section>
                </Panel>
            </Body>
            <ShipHelp
                open={help.open}
                onClose={help.close}
                onTutorial={startTutorial}
                {...(inFleet === null && doc.view.modules.length > 0 ? { onTutorialHere: () => setTour(0) } : {})}
            />
            <LaunchDialog
                open={launching !== null}
                what={doc.blueprint.name}
                warnings={
                    launching === null
                        ? []
                        : shipWarnings()
                              .filter((warning) => launching.asked.includes(warning.text))
                              .map((warning) => ({
                                  key: warning.text,
                                  text: warning.text,
                                  ignored: isIgnored(warning, doc.blueprint.ignoredWarnings),
                              }))
                }
                onIgnore={ignoreWarnings}
                onKeepEditing={() => setLaunching(null)}
                onLaunch={() => {
                    setLaunching(null);
                    if (launching !== null) launches[launching.to]();
                }}
            />
            {tourSteps !== null && <Tour id="shipTour" steps={tourSteps} at={tour!} onAt={setTour} onEnd={() => setTour(null)} />}
            {!reachTip.seen && tourSteps === null && !help.open && outOfReach(doc) && (
                <Tour id="shipReachTip" steps={[REACH_TIP]} at={0} onAt={reachTip.close} onEnd={reachTip.close} />
            )}
        </Main>
    );
}
