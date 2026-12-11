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
}

/** The way into the tutorial, which shows the editor as it goes: it starts by itself on a first ship from nothing. */
export function ShipHelp({ open, onClose, onTutorial }: ShipHelpProps) {
    return (
        <HelpDialog
            id="shipHelp"
            title={SHIP_HELP_LABEL}
            open={open}
            onClose={onClose}
            tutorial={{ label: "Start the tutorial", onStart: onTutorial }}
        >
            <p>This is where you design ships. The tutorial builds a first one with you, one step at a time.</p>
        </HelpDialog>
    );
}

/** Where it is kept that the player has been told what a core's reach is, so it is told only once. */
export const SHIP_REACH_KEY = "scs2d.help.shipReach";

/** Whether a design that is otherwise sound has a module out of every core's reach: the time to explain reach. */
export function outOfReach(doc: EditorDocument): boolean {
    const design = doc.view.design;
    return design !== null && doc.view.problems.length === 0 && (design.coveredBy?.some((cores) => cores?.length === 0) ?? false);
}

/** What a core's reach is, the first time something is out of it. */
export const REACH_TIP: TourStep = {
    id: "reach",
    title: "Out of the core's reach",
    body: (
        <p>
            A core controls only what is inside its dashed circle. Anything outside, tinted purple, will not work in a battle. Move it
            closer, give the core more computing, or add another core.
        </p>
    ),
    beside: "#selectionPanel",
};

/** The least the weaker turn may be of the stronger for the tutorial to call a pair balanced: a centred engine and one off to the side make about a seventh. */
const TURN_BALANCE = 0.25;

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
    // An engine either side of the middle: not one on the centre line, which turns it the other way by a sliver.
    const port = design?.engineLayout.maxTorque(1) ?? 0;
    const starboard = design?.engineLayout.maxTorque(-1) ?? 0;
    const turnsBothWays = port > 0 && Math.min(port, starboard) >= TURN_BALANCE * Math.max(port, starboard);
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
            body: <p>Every ship needs a core: it holds the computer that controls the ship.</p>,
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
                    ship can push, and Problems, on the right, says what is wrong with it.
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
            id: "secondAft",
            title: "Add a second engine behind the core",
            body: <p>Add another engine, and drag it behind the core beside the first. Make them narrower if they do not both fit.</p>,
            targets: ['[data-add="engine"]', "#addFolded > summary"],
            beside: "#selectionPanel",
            goal: { label: "Two engines are behind the core, and nothing is wrong", done: aft.length >= 2 && clear },
        },
        {
            id: "balanceAft",
            title: "Balance them",
            body: (
                <p>
                    An engine off to one side of the centre turns the ship as well as pushing it. Slide the two apart, so they sit either
                    side of the core&apos;s middle, as near its corners as they will go: each turns it a different way, and together they
                    push it straight ahead. The thrust diagram shows when they do.
                </p>
            ),
            beside: "#selectionPanel",
            goal: {
                label: "They can turn it either way, push it straight ahead without turning, and nothing is wrong",
                done: clear && aft.length >= 2 && turnsBothWays && envelope !== null && holdingAt(envelope, 0) > 0,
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
                        pointing outwards: select one to turn it by its knob, or set its angle. Make them smaller if they do not fit, and
                        keep every flame clear of the hull. The thrust diagram fills in each way it can push without turning.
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
        case "secondAft":
        case "everySide":
            return "engine";
        case "weapon":
            return weapon;
        default:
            return null;
    }
}
