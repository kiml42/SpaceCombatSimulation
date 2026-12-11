import { KIND_NAMES } from "~/skirmish/techTree";
import type { EditorDocument } from "~/editor/document";
import { HelpDialog } from "~/features/help/Help";
import type { TourStep } from "~/features/help/Tour";
import { holdingAt, type Envelopes } from "~/editor/stats";
import { designWarnings } from "~/editor/warnings";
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
                    <strong>A ship is built from modules.</strong> Add them from the left, and drag them into place on the drawing. Select
                    one to change its settings.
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

/** The least share of a ship's mass its weapons should be for the tutorial to call it armed: small stock warships carry 12–35%. */
export const TUTORIAL_WEAPON_SHARE = 0.1;

/**
 * The tutorial's steps, each done when the design shows it: a first ship from a blank one, which ends able to
 * push every way while it holds its heading, turn both ways, and hit hard enough to matter.
 */
export function shipTutorial(
    doc: EditorDocument,
    envelope: Envelopes | null,
    inFleet = false,
    weapon: ShipModuleKind = "turret",
): TourStep[] {
    const modules = doc.view.modules;
    const design = doc.view.design;
    const core = modules.find((spec) => spec.kind === "core");
    const engines = modules.filter((spec) => spec.kind === "engine");
    const clear = doc.view.problems.length === 0;
    const aft = core === undefined ? [] : engines.filter((engine) => engine.x < core.x);
    // Holding its heading, as a ship has to while its guns are on the enemy.
    const everyWay = envelope !== null && envelope.holding.every((accel) => accel > 0);
    // Ignored or not: a tutorial ship has nothing wrong with it.
    const warned = designWarnings(design, envelope).length > 0;
    const manoeuvres = clear && !warned && everyWay;
    let weaponMass = 0;
    for (const module of design?.modules ?? []) if (isWeaponMount(module.spec.kind)) weaponMass += module.stats.mass;
    const share = design === null || !(design.mass > 0) ? 0 : weaponMass / design.mass;
    return [
        {
            id: "core",
            title: "Add a core",
            body: <p>The core is the ship&apos;s brain: everything it controls has to be within its reach.</p>,
            targets: ['[data-add="core"]'],
            beside: "#selectionPanel",
            goal: { label: "It has a core", done: core !== undefined },
        },
        {
            id: "engine",
            title: "Add an engine",
            body: <p>An engine pushes the ship the way its flame points away from.</p>,
            targets: ['[data-add="engine"]', "#addFolded > summary"],
            beside: "#selectionPanel",
            goal: { label: "It has an engine", done: engines.length > 0 },
        },
        {
            id: "aft",
            title: "Drag the engine behind the core",
            body: (
                <p>
                    Drag it on the drawing until it sits behind the core, touching it. The thrust diagram in the corner shows which way the
                    ship can push.
                </p>
            ),
            // Out of the way of the drawing it is about.
            beside: "#selectionPanel",
            // Behind it, and fitting: overlapping or adrift is a problem.
            goal: {
                label: "An engine is behind the core, and nothing is wrong",
                done: aft.length > 0 && clear,
            },
        },
        {
            id: "aftPair",
            title: "Add a second engine behind it",
            body: (
                <p>
                    An engine off to one side of the centre turns the ship as well as pushing it. Put a second one behind the core, so the
                    two sit either side of its middle, as near its corners as they will go: together they push it straight ahead.
                </p>
            ),
            targets: ['[data-add="engine"]', "#addFolded > summary"],
            beside: "#selectionPanel",
            goal: {
                label: "Two engines behind the core push it ahead without turning, and nothing is wrong",
                done: clear && aft.length >= 2 && envelope !== null && holdingAt(envelope, 0) > 0,
            },
        },
        {
            id: "everySide",
            title: "Pair engines on every side",
            body: (
                <>
                    <p>
                        There is no air to slow a ship down: to stop or to dodge, it has to push the other way, without turning its back on
                        the enemy. And to turn, it fires one engine of a pair.
                    </p>
                    <p>
                        The simplest layout that does both is two engines on each side, as near the corners as they will go, each flame
                        pointing outwards: turn one by its knob, or set its angle. Make them smaller if they do not fit, and keep every
                        flame clear of the hull. The thrust diagram fills in each way it can push without turning.
                    </p>
                </>
            ),
            targets: ["#problems"],
            goal: { label: "It pushes every way and turns both ways, and nothing is wrong or warned of", done: manoeuvres },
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
            targets: [`[data-add="${weapon}"]`, "#addFolded > summary"],
            beside: "#selectionPanel",
            // Placed where it fits, too: a weapon dropped on the hull is a problem.
            goal: { label: "It has a weapon, and nothing is wrong", done: modules.some((spec) => isWeaponMount(spec.kind)) && clear },
        },
        {
            id: "bigGun",
            title: "Make its weapons big enough",
            body: (
                <p>
                    A bigger gun hits harder and further, and a small one barely scratches a ship its own size. Make its weapons at least a
                    tenth of the ship&apos;s mass: drag their handles, or set their length and width.
                </p>
            ),
            beside: "#selectionPanel",
            goal: {
                label: `Its weapons are a tenth of its mass or more (now ${(share * 100).toFixed(0)}%), and nothing is wrong or warned of`,
                done: share >= TUTORIAL_WEAPON_SHARE && clear && !warned,
            },
        },
        inFleet
            ? {
                  id: "back",
                  title: "Take it back to the fleet",
                  body: (
                      <p>
                          <strong>Back to fleet</strong> puts it in your fleet, where you can place more ships of it.
                      </p>
                  ),
                  targets: ["#backToFleet"],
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
              },
    ];
}

/** The module a tutorial step asks for, to be picked out in Add a module. */
export function tutorialSuggests(step: TourStep | undefined, weapon: ShipModuleKind = "turret"): ShipModuleKind | null {
    switch (step?.id) {
        case "core":
            return "core";
        case "engine":
        case "aftPair":
        case "everySide":
            return "engine";
        case "weapon":
            return weapon;
        default:
            return null;
    }
}
