import { envelopes } from "../editor/stats.js";
import type { ShipStanding } from "../scenarios/decision.js";
import {
    fleetBill,
    fleetHulls,
    inReachDesign,
    masksWholeArc,
    math,
    readsCraft,
    type Budget,
    type Fleet,
    type ShipDesign,
    Unarmed,
} from "../sim/index.js";

/**
 * Why a skirmish round was lost, as the one design fault most likely to have
 * lost it, said in the player's words with one thing to try. Read from what the
 * game already knows of both fleets and the round: the designs as compiled, the
 * player's budget, the shots the player's side fired and what its ships ran
 * out of. Where nothing stands
 * out it says nothing, and the debrief's finding speaks instead.
 */

export interface LossFacts {
    readonly player: Fleet;
    readonly enemy: Fleet;
    /** The player's budget for the round, their cards counted. */
    readonly budget: Budget;
    /** Shots the player's side fired in the round. */
    readonly shots: number;
    /** The player's ships as they stood when the round was decided; those gone are not among them. */
    readonly stood: readonly ShipStanding[];
}

export interface LossDiagnosis {
    /** Which fault, for tests and styling. */
    readonly kind: "noGuns" | "noEngines" | "cannotHold" | "gunsBlocked" | "underBudget";
    readonly text: string;
}

/** Acceleration below which a ship holding its heading is going nowhere, m/s²: 50 m in 100 s. */
const STUCK = 0.01;
/** A share of the budget's metal spent below which the rest was worth spending. */
const UNDERSPENT = 0.5;
/** How many times heavier the enemy must be before saying so. */
const HEAVIER = 1.5;
/** A push, holding the heading, under this is weak that way, m/s². */
const WEAK_PUSH = 1;

/** The main design fault behind a lost round, or null where none stands out. */
export function diagnoseLoss(facts: LossFacts): LossDiagnosis | null {
    let hulls;
    try {
        hulls = fleetHulls(facts.player);
    } catch {
        return null;
    }
    // Out of the fight from the start, as the battle decides it: nothing to shoot, ram or build what does.
    const unarmed = ({ design }: { readonly design: ShipDesign }): boolean =>
        design.turrets.length === 0 &&
        design.weaponEngines.length === 0 &&
        !(design.doctrine.approach.ramRadii > 0 && inReachDesign(design).modules.some((module) => module.stats.thrust > 0)) &&
        !design.modules.some((module) => readsCraft(module.spec.kind));
    if (hulls.every(unarmed)) {
        const one = hulls.length === 1;
        return {
            kind: "noGuns",
            text: `Your ${one ? hulls[0]!.design.name : "fleet"} had nothing to shoot with, so it was out of the fight at once. Try adding a gun in the ship editor.`,
        };
    }
    // Each design once, in fleet order; a fighter is its carrier's to fix, unless the fleet is only fighters.
    const flown = hulls.some((hull) => !hull.design.fighter) ? hulls.filter((hull) => !hull.design.fighter) : hulls;
    const designs = new Map<string, ShipDesign>();
    for (const { design } of flown) if (!designs.has(design.name)) designs.set(design.name, design);
    for (const design of designs.values()) {
        const fault = movementFault(design);
        if (fault !== null) return fault;
    }
    for (const design of designs.values()) {
        const fault = gunFault(design, facts.shots);
        if (fault !== null) return fault;
    }
    return budgetFault(facts, fleetBill(hulls), [...designs.values()]);
}

function movementFault(design: ShipDesign): LossDiagnosis | null {
    const reachable = inReachDesign(design);
    if (!reachable.modules.some((module) => module.stats.thrust > 0)) {
        return {
            kind: "noEngines",
            text:
                design.engines.length > 0
                    ? `Your ${design.name} could not move: none of its engines is in a core's reach. Try moving a core, or the engines, so they are.`
                    : `Your ${design.name} could not move: it has no engines. Try adding one in the ship editor.`,
        };
    }
    const { holding } = envelopes(reachable);
    let best = 0;
    for (let i = 0; i < holding.length; i++) best = math.max(best, holding[i]!);
    if (best >= STUCK) return null;
    return {
        kind: "cannotHold",
        text: `Your ${design.name} could not move: its engines can't push it while it holds its heading. Try engines in pairs either side of its middle, so their push does not turn it.`,
    };
}

/** A design whose every gun can only point where its own ship is in the way. */
function gunFault(design: ShipDesign, shots: number): LossDiagnosis | null {
    if (design.turrets.length === 0) return null;
    const blind = design.turrets.every((turret) => {
        const { mask, leftArc, rightArc } = turret.mount;
        return design.coveredBy?.[turret.module]?.length === 0 || masksWholeArc(mask ?? [], leftArc ?? math.PI, rightArc ?? math.PI);
    });
    if (!blind) return null;
    const guns = design.turrets.length === 1 ? "gun" : "guns";
    const what = shots === 0 ? "never fired" : "could never fire";
    const one = design.turrets.length === 1;
    return {
        kind: "gunsBlocked",
        text:
            `Your ${design.name}'s ${guns} ${what}: your own ship is in the way of ${one ? "its" : "their"} whole firing arc${one ? "" : "s"}. ` +
            `Try moving ${one ? "it" : "them"} clear: in the ship editor, Arcs on where guns point shows what is in the way in red-orange.`,
    };
}

function budgetFault(facts: LossFacts, spent: Budget, designs: readonly ShipDesign[]): LossDiagnosis | null {
    const limit = facts.budget.metal;
    if (!Number.isFinite(limit) || limit <= 0 || spent.metal >= limit * UNDERSPENT) return null;
    let enemy;
    try {
        enemy = fleetBill(fleetHulls(facts.enemy));
    } catch {
        enemy = null;
    }
    const ours = spent.metal + spent.fuel;
    const ratio = enemy === null || ours <= 0 ? 0 : (enemy.metal + enemy.fuel) / ours;
    const heavier = ratio >= HEAVIER ? ` The enemy was about ${times(ratio)} heavier.` : "";
    return {
        kind: "underBudget",
        text: `You spent ${tonnes(spent.metal)} of your ${tonnes(limit)} of metal.${heavier} ${spendOn(facts.stood, designs)}`,
    };
}

/** What the rest of the budget is best spent on: what a ship ran out of, else where it pushes weakly, else what it hits with. */
function spendOn(stood: readonly ShipStanding[], designs: readonly ShipDesign[]): string {
    const ran = (why: Unarmed): ShipStanding | undefined => stood.find((ship) => ship.unarmed === why || ship.immobile === why);
    const fuel = ran(Unarmed.NoFuel);
    if (fuel !== undefined) return `Your ${fuel.design} ran out of fuel: try bigger or more tanks, or a bigger core.`;
    const charge = ran(Unarmed.NoCharge);
    if (charge !== undefined) return `Your ${charge.design} ran out of charge: try more or bigger batteries or generators.`;
    const ammunition = ran(Unarmed.NoAmmunition);
    if (ammunition !== undefined) return `Your ${ammunition.design} ran out of ammunition: try more or bigger holds, or a bigger core.`;
    for (const design of designs) {
        const weak = weakWay(design);
        if (weak !== null) return `Your ${design.name} pushes weakly ${weak}: try bigger or more engines.`;
    }
    return designs.length > 0 && designs.every(rams)
        ? "Try a heavier ship with more engines, so it hits harder."
        : "Try bigger weapons, or more of them.";
}

/**
 * The ways a design pushes weakly while holding its heading, or null where it pushes well every way.
 * A ship built to ram never needs to slow down, so astern is not asked of it.
 */
function weakWay(design: ShipDesign): string | null {
    const reachable = inReachDesign(design);
    // Bow, port, stern and starboard, as the envelope samples them from the bow anticlockwise.
    const ways = envelopes(reachable, 4).holding;
    const words = ["ahead", "to port", "astern", "to starboard"];
    const weak = words.filter((_, i) => ways[i]! < WEAK_PUSH && !(i === 2 && rams(design)));
    if (weak.length === 0) return null;
    if (weak.length === words.length) return "every way";
    return weak.length === 1 ? weak[0]! : `${weak.slice(0, -1).join(", ")} and ${weak[weak.length - 1]!}`;
}

/** Whether a design is built to ram: it carries a warhead, or its doctrine rams whenever it is close enough, guns or not. */
function rams(design: ShipDesign): boolean {
    const { ramRadii, ramArmed } = design.doctrine.approach;
    return design.modules.some((module) => module.spec.kind === "warhead") || (ramRadii > 0 && ramArmed >= 1);
}

/** Mass as the budget shows it: tonnes from one up, else kilograms. */
function tonnes(kg: number): string {
    return kg >= 1000 ? `${math.round(kg / 1000)} t` : `${math.round(kg)} kg`;
}

function times(ratio: number): string {
    return ratio < 3 ? `${(math.round(ratio * 10) / 10).toString()}×` : `${math.round(ratio)}×`;
}
