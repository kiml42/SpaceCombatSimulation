import { KIND_NAMES } from "~/skirmish/techTree";
import type { EditorDocument } from "~/editor/document";
import { HelpDialog } from "~/features/help/Help";
import type { TourStep } from "~/features/help/Tour";
import { holdingAt, type Envelopes } from "~/editor/stats";
import { designWarnings } from "~/editor/warnings";
import { isWeaponMount, math, type ShipModuleKind } from "~/sim/index";

/** Where it is kept that the player has seen what the ship editor is, so it opens by itself only once. */
export const SHIP_HELP_KEY = "scs2d.help.ship";
export const SHIP_HELP_LABEL = "Designing a ship";

export interface ShipHelpProps {
    readonly open: boolean;
    readonly onClose: () => void;
    readonly onTutorial: () => void;
    /** Offered with a ship already begun: the tutorial on it as it stands, its goals met so far ticked. */
    readonly onTutorialHere?: () => void;
}

/** The way into the tutorial, which shows the editor as it goes: it starts by itself on a first ship from nothing. */
export function ShipHelp({ open, onClose, onTutorial, onTutorialHere }: ShipHelpProps) {
    return (
        <HelpDialog
            id="shipHelp"
            title={SHIP_HELP_LABEL}
            open={open}
            onClose={onClose}
            tutorial={
                onTutorialHere === undefined
                    ? { label: "Start the tutorial", onStart: onTutorial }
                    : {
                          label: "Start on a new ship",
                          onStart: onTutorial,
                          alternative: { label: "Carry on with this ship", onStart: onTutorialHere },
                      }
            }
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
    inside: "#selectionPanel",
};

/** Where the tutorial sits: beside the design, clear of the drawing and of what each step points at. */
const BOX = "#selectionPanel";

/** The least the weaker turn may be of the stronger for the tutorial to call a pair balanced: a centred engine and one off to the side make about a seventh. */
const TURN_BALANCE = 0.25;

/**
 * The least share of a ship's area its weapons should take for the tutorial to call it armed: small stock warships
 * give them 8–24%, most about a fifth. By area, not mass, since one weapon is far heavier than another of the same
 * size. A weapon arrives a little under it on a tutorial ship, a core and four engines, so the step that asks for
 * this has the player make it bigger.
 */
export const TUTORIAL_WEAPON_SHARE = 0.2;

/** What share of its area a ship's weapons take. */
function weaponShare(doc: EditorDocument): number {
    let weapons = 0;
    let area = 0;
    for (const spec of doc.view.modules) {
        const size = spec.length * spec.width;
        area += size;
        if (isWeaponMount(spec.kind)) weapons += size;
    }
    return area > 0 ? weapons / area : 0;
}

/** The least share of each part of a skirmish's budget the tutorial asks a fleet to use: fuel least, as carrying more is a choice. */
export const TUTORIAL_BUDGET = { metal: 0.7, fuel: 0.5, build: 0.6 } as const;

/** What share of each part of the budget the fleet uses, in a skirmish. */
export interface BudgetUsed {
    readonly metal: number;
    readonly fuel: number;
    readonly build: number;
}

export interface ShipTutorialOptions {
    /** Editing a fleet's design, which ends by going back to the fleet rather than saving. */
    readonly inFleet?: boolean;
    /** The weapon to suggest: the first unlocked, in a skirmish. */
    readonly weapon?: ShipModuleKind;
    /** In a skirmish, what the fleet uses of its budget, which adds steps on spending it. */
    readonly budget?: BudgetUsed | null;
}

/** How near straight aft an engine's flame must point to count as pushing ahead: within about 25°. */
const AFT_COS = -0.9;

const percent = (share: number): string => `${Math.round(share * 100)}%`;

/**
 * The tutorial's steps, each done when the design shows it: a first ship from a blank one, which ends able to
 * push every way while it holds its heading, turn both ways, and hit hard enough to matter.
 */
export function shipTutorial(
    doc: EditorDocument,
    envelope: Envelopes | null,
    { inFleet = false, weapon = "turret", budget = null }: ShipTutorialOptions = {},
): TourStep[] {
    const modules = doc.view.modules;
    const design = doc.view.design;
    const core = modules.find((spec) => spec.kind === "core");
    const engines = modules.filter((spec) => spec.kind === "engine");
    const clear = doc.view.problems.length === 0;
    // Behind the core with its flame aft, so it pushes the ship ahead: not one on a side, pushing it sideways.
    const aft = core === undefined ? [] : engines.filter((engine) => engine.x < core.x && math.cos(engine.angle ?? 0) < AFT_COS);
    // An engine either side of the middle: not one on the centre line, which turns it the other way by a sliver.
    const port = design?.engineLayout.maxTorque(1) ?? 0;
    const starboard = design?.engineLayout.maxTorque(-1) ?? 0;
    const turnsBothWays = port > 0 && Math.min(port, starboard) >= TURN_BALANCE * Math.max(port, starboard);
    // Holding its heading, as a ship has to while its guns are on the enemy.
    const foreAndAft = envelope !== null && holdingAt(envelope, 0) > 0 && holdingAt(envelope, math.PI) > 0;
    // Ignored or not: a tutorial ship has nothing wrong with it.
    const warned = designWarnings(design, envelope, doc.view.faulty).length > 0;
    const manoeuvres = clear && !warned && foreAndAft;
    const share = weaponShare(doc);
    const target = percent(TUTORIAL_WEAPON_SHARE);
    return [
        {
            id: "core",
            title: "Add a core",
            body: <p>Every ship needs a core: it holds the computer that controls the ship.</p>,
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
                    away from. Problems, on the right, says if anything is wrong.
                </p>
            ),
            targets: ['[data-add="engine"]'],
            inside: BOX,
            // Behind it, and fitting: overlapping or adrift is a problem.
            goal: { label: "An engine is behind the core", done: aft.length > 0 && clear },
        },
        {
            id: "secondAft",
            title: "Add a second engine behind the core",
            body: <p>Click Engine again: it goes beside the first, hanging past the corner of the core if there is no room on its back.</p>,
            targets: ['[data-add="engine"]'],
            inside: BOX,
            goal: { label: "Two engines are behind the core", done: aft.length >= 2 && clear },
        },
        {
            id: "balanceAft",
            title: "Balance them",
            body: <p>Put the engines near the corners, so one turns it each way.</p>,
            inside: BOX,
            goal: {
                label: "One turns it each way, and together they push it straight ahead",
                done: clear && aft.length >= 2 && turnsBothWays && envelope !== null && holdingAt(envelope, 0) > 0,
            },
        },
        {
            id: "fore",
            title: "Add engines facing forward",
            body: (
                <p>
                    Add a pair at the front too, flames pointing forward: turn each by its turn arrow. Then it can slow down without turning
                    its back on the enemy. The blue shape in the thrust diagram shows which ways it can push without turning.
                </p>
            ),
            targets: ["#thrustDiagram"],
            inside: BOX,
            goal: { label: "It pushes ahead and astern without turning, and turns both ways", done: manoeuvres },
        },
        {
            id: "weapon",
            title: "Add a weapon",
            body: <p>{weapon === "turret" ? "A turret" : `A ${KIND_NAMES[weapon].toLowerCase()}`} is a good start.</p>,
            targets: [`[data-add="${weapon}"]`],
            inside: BOX,
            // Placed where it fits, too: a weapon dropped on the hull is a problem.
            goal: { label: "It has a weapon", done: modules.some((spec) => isWeaponMount(spec.kind)) && clear },
        },
        {
            id: "bigGun",
            title: "Make its weapons big enough",
            body: <p>Make its weapons bigger, at least {target} of its area: small ones barely scratch an enemy.</p>,
            inside: BOX,
            goal: {
                label: `Its weapons are ${target} of its area (now ${(share * 100).toFixed(0)}%)`,
                done: share >= TUTORIAL_WEAPON_SHARE && clear && !warned,
            },
        },
        ...(budget === null ? [] : budgetSteps(budget)),
        inFleet
            ? {
                  id: "back",
                  title: "Take it back to the fleet",
                  body: (
                      <p>
                          <strong>Back to fleet</strong> puts it in your fleet.
                      </p>
                  ),
                  targets: ["#backToFleet"],
              }
            : {
                  id: "save",
                  title: "Save it, or try it",
                  body: (
                      <p>
                          <strong>Save</strong> keeps it under My ships, and <strong>Test in Simulator</strong> shows it fighting.
                      </p>
                  ),
                  targets: ["#saveShip"],
              },
    ];
}

/** The module a tutorial step asks for, to be picked out in Add a module. */
/** In a skirmish: what each part of the budget is, then one step to use enough of all three. */
function budgetSteps(budget: BudgetUsed): TourStep[] {
    // The budget table's rows, in order: metal, fuel, build time.
    const row = (n: number): string => `#skirmishBudget tbody tr:nth-child(${n})`;
    const enough = (key: keyof BudgetUsed): boolean => budget[key] >= TUTORIAL_BUDGET[key] - 1e-9 && budget[key] <= 1 + 1e-9;
    return [
        {
            id: "metal",
            title: "Your metal budget",
            body: (
                <p>
                    You are using {percent(budget.metal)} of your metal budget: the metal of every part of your ships, and the metal they
                    carry for ammunition.
                </p>
            ),
            targets: [row(1)],
        },
        {
            id: "fuel",
            title: "Your fuel budget",
            body: <p>You are using {percent(budget.fuel)} of your fuel budget. Carry more to fly for longer.</p>,
            targets: [row(2)],
        },
        {
            id: "buildTime",
            title: "Your build time",
            body: (
                <p>
                    You are using {percent(budget.build)} of your build time: how long your fleet takes to build. More mass and more
                    complicated ships take longer.
                </p>
            ),
            targets: [row(3)],
        },
        {
            id: "spend",
            title: "Use your budget",
            body: (
                <p>
                    A ship that uses a little of its budget loses to one that uses all of it. Make yours bigger, better armed or armoured
                    until it uses enough of all three.
                </p>
            ),
            targets: ["#skirmishBudget"],
            // One each, so each part of the budget shows on its own whether it is there yet; going over unticks it.
            goals: (["metal", "fuel", "build"] as const).map((key) => ({
                label: `At least ${percent(TUTORIAL_BUDGET[key])} of its ${key === "build" ? "build time" : key} (now ${percent(budget[key])})`,
                done: enough(key),
            })),
        },
    ];
}

export function tutorialSuggests(step: TourStep | undefined, weapon: ShipModuleKind = "turret"): ShipModuleKind | null {
    switch (step?.id) {
        case "core":
            return "core";
        case "engine":
        case "secondAft":
        case "fore":
            return "engine";
        case "weapon":
            return weapon;
        default:
            return null;
    }
}
