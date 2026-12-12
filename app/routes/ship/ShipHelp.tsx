import { KIND_NAMES } from "~/skirmish/techTree";
import type { EditorDocument } from "~/editor/document";
import { HelpDialog } from "~/features/help/Help";
import type { TourStep } from "~/features/help/Tour";
import { isWeaponMount, type ShipModuleKind } from "~/sim/index";

/** Where it is kept that the player has seen what the ship editor is, so it opens by itself only once. */
export const SHIP_HELP_KEY = "scs2d.help.ship";
export const SHIP_HELP_LABEL = "Designing a ship";

export interface ShipHelpProps {
    readonly open: boolean;
    readonly onClose: () => void;
    readonly onTutorial: () => void;
    /** In a skirmish, which has no Simulator: a design goes back to the skirmish to fight. */
    readonly skirmish?: boolean;
}

/** What the editor is, in brief, and the way into the tutorial that builds a first ship. */
export function ShipHelp({ open, onClose, onTutorial, skirmish = false }: ShipHelpProps) {
    return (
        <HelpDialog
            id="shipHelp"
            title={SHIP_HELP_LABEL}
            open={open}
            onClose={onClose}
            tutorial={{ label: "Start the tutorial", onStart: onTutorial }}
        >
            <ol>
                <li>
                    <strong>A ship is built from modules.</strong> Click one on the left to put it on the ship, or drag it where you want
                    it. Select one on the drawing to change its settings.
                </li>
                <li>
                    <strong>The right shows the design as a whole:</strong> its overall stats, and any problems that stop it from working.
                </li>
                <li>
                    {skirmish ? (
                        <>
                            <strong>Save it</strong>, or go <strong>Back to Skirmish</strong> to fight the round with it.
                        </>
                    ) : (
                        <>
                            <strong>Save it, or Test in Simulator</strong> to see it in action.
                        </>
                    )}
                </li>
            </ol>
            <p>The tutorial builds a first ship with you, one step at a time. You can start it again from ? whenever you like.</p>
        </HelpDialog>
    );
}

/** Where the tutorial sits: below the modules to add, clear of the drawing and of what each step points at. */
const BOX = "#selectionPanel";

/** The tutorial's steps, each done when the design shows it: a first ship from a blank one. */
export function shipTutorial(doc: EditorDocument, inFleet = false, weapon: ShipModuleKind = "turret", skirmish = false): TourStep[] {
    const modules = doc.view.modules;
    const design = doc.view.design;
    const core = modules.find((spec) => spec.kind === "core");
    const engines = modules.filter((spec) => spec.kind === "engine");
    const clear = doc.view.problems.length === 0;
    const flies = design !== null && clear && design.engineLayout.hasFullAuthority();
    return [
        {
            id: "core",
            title: "Add a core",
            body: <p>The core is the ship&apos;s brain: everything it controls has to be within its reach.</p>,
            targets: ['[data-add="core"]'],
            inside: BOX,
            goal: { label: "It has a core", done: core !== undefined },
        },
        {
            id: "engine",
            title: "Add an engine behind the core",
            body: (
                <p>
                    Click Engine to put one on the back of the core, or drag it there. An engine pushes the ship the way its flame points
                    away from; the thrust diagram in the corner shows which ways the ship can push.
                </p>
            ),
            targets: ['[data-add="engine"]'],
            inside: BOX,
            // Behind it, and fitting: overlapping or adrift is a problem.
            goal: {
                label: "An engine is behind the core, and nothing is wrong",
                done: core !== undefined && engines.some((engine) => engine.x < core.x) && clear,
            },
        },
        {
            id: "fly",
            title: "Make it able to fly",
            body: (
                <p>
                    A ship has to push every way and turn both ways. Drag more engines onto its sides and bow, where they face out, until
                    Problems says nothing stops it.
                </p>
            ),
            targets: ["#problems"],
            inside: BOX,
            goal: { label: "Nothing stops it flying", done: flies },
        },
        {
            id: "weapon",
            title: "Add a weapon",
            body: (
                <p>
                    {weapon === "turret" ? "A turret" : `A ${KIND_NAMES[weapon].toLowerCase()}`} is a good start. Arcs, on the drawing,
                    shows where guns point and where guns fire.
                </p>
            ),
            targets: [`[data-add="${weapon}"]`],
            inside: BOX,
            // Placed where it fits, too: a weapon dropped on the hull is a problem.
            goal: { label: "It has a weapon, and nothing is wrong", done: modules.some((spec) => isWeaponMount(spec.kind)) && clear },
        },
        skirmish
            ? {
                  id: "back",
                  title: "Take it back to the skirmish",
                  body: (
                      <p>
                          <strong>Back to Skirmish</strong> fights the round with it.
                      </p>
                  ),
                  targets: ["#backToSkirmish"],
                  inside: BOX,
              }
            : inFleet
              ? {
                    id: "back",
                    title: "Take it back to the fleet",
                    body: (
                        <p>
                            <strong>Back to fleet</strong> puts it in your fleet, where you can place more ships of it.
                        </p>
                    ),
                    targets: ["#backToFleet"],
                    inside: BOX,
                }
              : {
                    id: "save",
                    title: "Save it, or try it",
                    body: (
                        <p>
                            <strong>Save</strong> keeps it in your library under My ships. <strong>Test in Simulator</strong> shows it
                            fighting what it fought last time or, the first time, a stock ship of about its mass.
                        </p>
                    ),
                    targets: ["#saveShip"],
                    inside: BOX,
                },
    ];
}

/** The module a tutorial step asks for, to be picked out in Add a module. */
export function tutorialSuggests(step: TourStep | undefined, weapon: ShipModuleKind = "turret"): ShipModuleKind | null {
    switch (step?.id) {
        case "core":
            return "core";
        case "engine":
        case "fly":
            return "engine";
        case "weapon":
            return weapon;
        default:
            return null;
    }
}
