import {
    APPROACH_FIELDS,
    DEFAULT_DOCTRINE,
    defaultTargeting,
    holdBand,
    NON_NEGATIVE_FIELDS,
    ORDERED_FIELDS,
    PART_TRAIT_FIELDS,
    TARGETING_FIELDS,
    UNIT_FIELDS,
    type Approach,
    type Doctrine,
    type ModuleKind,
    type Targeting,
} from "../sim/index.js";

/**
 * Doctrine as the editor offers it: which numbers to show, what to call them,
 * and what a set of them amounts to in a sentence.
 *
 * **A box left empty is the whole design.** Every field here is optional, and
 * an empty one means "whatever this archetype does" rather than zero — so a
 * ship drawn without the panel ever being opened carries no doctrine at all
 * and fights on its archetypes' defaults, which is what makes the feature
 * ignorable rather than merely tidy. Typing a number states it; clearing the
 * box takes the statement back out of the blueprint, rather than freezing
 * today's default into the file.
 *
 * No DOM in here, which is what lets the sentences and the edits be tested
 * without a page: `page.ts` turns these rows into inputs and nothing else.
 */

/** One number, as the panel shows it. */
export interface DoctrineRow {
    readonly field: string;
    readonly label: string;
    /** What the number is measured in, on a line under the label; absent where it is a weight with no unit. */
    readonly unit?: string;
    /** What it does, for the box's tooltip. */
    readonly hint: string;
    /** How much an arrow key moves it, which differs by two orders of magnitude. */
    readonly step: number;
}

/** The least a field's box takes, where it has one. */
export const fieldMin = (field: string): number | undefined => (NON_NEGATIVE_FIELDS.includes(field) ? 0 : undefined);

/** What a field's box takes: its own floor, and never past its partner in `ORDERED_FIELDS`, given every value the partner holds. */
export function fieldRange(
    field: string,
    partner: (field: string) => readonly number[],
): { min: number | undefined; max: number | undefined } {
    let min = fieldMin(field);
    let max = UNIT_FIELDS.includes(field) ? 1 : undefined;
    for (const [lower, upper] of ORDERED_FIELDS) {
        const held = partner(field === lower ? upper : lower);
        if (held.length === 0) continue;
        if (field === lower) max = Math.min(...held);
        else if (field === upper) min = Math.max(min ?? -Infinity, ...held);
    }
    return { min, max };
}

/** `value` brought within `range`. */
export function withinRange(value: number, range: { min: number | undefined; max: number | undefined }): number {
    if (range.max !== undefined && value > range.max) return range.max;
    if (range.min !== undefined && value < range.min) return range.min;
    return value;
}

const TARGETING_ROWS: readonly DoctrineRow[] = [
    { field: "proximityWeight", label: "near", hint: "Prefer what is close, measured against its own reach", step: 10 },
    {
        field: "preferredMass",
        label: "size wanted",
        unit: "× its own mass",
        hint: "What size to go after, as a multiple of its own mass: 1 is something my own size",
        step: 0.1,
    },
    {
        field: "ramMass",
        label: "size to ram",
        unit: "× its own mass",
        hint: "What size to go after once it would ram, its guns gone, as size wanted is: 0 for the same",
        step: 0.5,
    },
    { field: "massWeight", label: "size", hint: "How much going after the right size of thing is worth", step: 10 },
    {
        field: "closingWeight",
        label: "closing",
        unit: "per 100 m/s closing",
        hint: "Prefer what is coming at it, per hundred metres per second",
        step: 5,
    },
    { field: "loyaltyWeight", label: "sticks with it", hint: "Prefer what it is already fighting, so it stops swapping targets", step: 5 },
    { field: "armedWeight", label: "still armed", hint: "Prefer what can still shoot back", step: 10 },
    { field: "mobileWeight", label: "still mobile", hint: "Prefer what can still get away", step: 10 },
    {
        field: "focusWeight",
        label: "ship's fight",
        hint: "Prefer what the ship as a whole is fighting: large, and the ship concentrates",
        step: 10,
    },
    {
        field: "sightWeight",
        label: "clear shot",
        hint: "Prefer what nothing else is in the way of, by how much of it can be seen, and what is hidden by how far it would have to move to be seen: a ship behind a friend is easier to get at than one deep behind a rock",
        step: 10,
    },
    {
        field: "facingWeight",
        label: "ahead",
        hint: "Prefer what it is already pointed at: full weight dead ahead, nothing abeam, against astern",
        step: 10,
    },
    {
        field: "escortWeight",
        label: "escort",
        hint: "How firmly it holds by a consort. It stays and fights from there while an enemy is in its reach of that station, and leaves to fight further off while none is; 0 escorts nobody",
        step: 20,
    },
    {
        field: "coreWeight",
        label: "aim: core",
        hint: "How much it would rather hit the core it is flown from. Below zero is never",
        step: 10,
    },
    { field: "engineWeight", label: "aim: engines", hint: "How much it would rather hit an engine. Below zero is never", step: 10 },
    { field: "gunWeight", label: "aim: guns", hint: "How much it would rather hit a gun. Below zero is never", step: 10 },
    {
        field: "clusterWeight",
        label: "aim: among others",
        unit: "per 100",
        hint: "How much a part's neighbours count towards aiming at it, per hundred: a miss lands near the part aimed at, so among others worth hitting is the better aim, and beside something it would rather not hit the worse. 0 picks by the part alone",
        step: 10,
    },
    {
        field: "largePartWeight",
        label: "aim: bigger parts",
        unit: "per 100 of its kind's",
        hint: "Among parts of a kind, how much more the biggest is worth, per hundred of its kind's weight: at 100 twice as much. Below zero prefers the smallest",
        step: 10,
    },
    {
        field: "longRangeWeight",
        label: "aim: longer-ranged guns",
        unit: "per 100 of its kind's",
        hint: "Among guns, how much more the longest-ranged is worth, per hundred of its kind's weight: at 100 twice as much. Below zero prefers the shortest",
        step: 10,
    },
    {
        field: "pointedWeight",
        label: "aim: guns on it",
        unit: "per 100 of its kind's",
        hint: "Among guns, how much more one pointed straight at it is worth, per hundred of its kind's weight: at 100 twice as much, and nothing extra for one pointed abeam or away",
        step: 10,
    },
    {
        field: "weakPartWeight",
        label: "aim: weaker parts",
        unit: "per 100 of its kind's",
        hint: "Among parts of a kind, how much more the one with least left to take before it breaks is worth, per hundred of its kind's weight: at 100 twice as much. Thin walls and damage both count. Below zero prefers the toughest",
        step: 10,
    },
    {
        field: "fireRange",
        label: "fires within",
        unit: "× its worthwhile range",
        hint: "How far out it fires, as a multiple of how far its shot is worth taking: above 1 spends shells on long odds, below 1 saves them for a sure thing",
        step: 0.1,
    },
    {
        field: "structureWeight",
        label: "aim: structure",
        hint: "How much it would rather hit plating. All four at zero shoots at the ship rather than a part of it; zero is leave it alone — never aimed at, and a ship with nothing else left stops being a target — and below zero adds care at the trigger, holding fire until the part it aims at is under the muzzle rather than firing at anything on the hull",
        step: 10,
    },
];

const APPROACH_ROWS: readonly DoctrineRow[] = [
    {
        field: "standoffRadii",
        label: "standoff",
        unit: "× the target's radius",
        hint: "How close to get, in multiples of the target's own radius. It holds at the nearer of this and the range cap",
        step: 5,
    },
    {
        field: "standoff",
        label: "range cap",
        unit: "× its own reach",
        hint: "The furthest it will hold, as a fraction of its own reach. It holds at the nearer of this and the standoff",
        step: 0.05,
    },
    {
        field: "escortRadii",
        label: "escort range",
        unit: "× the consort's radius",
        hint: "How close to sit to what it is covering, in multiples of that ship’s radius",
        step: 1,
    },
    {
        field: "escortMinRadii",
        label: "smallest covered",
        unit: "× its own radius",
        hint: "The smallest friend it will cover, in multiples of its own radius: 1 only what is at least its own size, 0 anything. A neutral objective is gone to whatever its size",
        step: 0.1,
    },
    {
        field: "escortCrowding",
        label: "spread out",
        hint: "How much each other ship already covering a friend counts against covering it too, so escorts spread over several friends. 0 ignores them",
        step: 1,
    },
    {
        field: "guardRange",
        label: "screens within",
        unit: "× its own reach",
        hint: "How near its charge an enemy must be, as a share of its reach from there, for it to screen its charge first rather than fight first. Screening, it stations on its band where it would fight from; fighting, it keeps its range and closes on its charge only sideways",
        step: 0.1,
    },
    {
        field: "escortInner",
        label: "escort inside",
        unit: "fraction of the band",
        hint: "The inside of the escort band, as a fraction of the way out from touching to its outside: 0 none, so keeping clear alone holds it off; 1 at the outside edge",
        step: 0.05,
    },
    {
        field: "escort",
        label: "escort cap",
        unit: "× its own reach",
        hint: "The furthest it will stray from what it is covering, as a fraction of its own reach",
        step: 0.05,
    },
    { field: "separation", label: "keeps clear", hint: "How much it wants to stay out of everybody’s way", step: 25 },
    {
        field: "separationRadii",
        label: "clearance",
        unit: "× both radii",
        hint: "How close is too close, in multiples of the gap between two hulls’ skins",
        step: 0.5,
    },
    {
        field: "avoidHorizon",
        label: "looks ahead",
        unit: "seconds",
        hint: "How far ahead it looks for something it is about to run into, seconds",
        step: 1,
    },
    {
        field: "rockMargin",
        label: "rock margin",
        unit: "seconds",
        hint: "How much sooner than it must it starts getting out of an asteroid’s way, seconds",
        step: 1,
    },
    {
        field: "orbitWeight",
        label: "orbits rocks",
        hint: "How much it wants to orbit an asteroid hiding what it is fighting, against doing what it was told",
        step: 0.25,
    },
    {
        field: "dodgeSpeed",
        label: "dodges at",
        unit: "m/s",
        hint: "The sideways speed it asks for to get out of the way, metres per second",
        step: 10,
    },
    {
        field: "responseTime",
        label: "responds in",
        unit: "seconds",
        hint: "How quickly it corrects its velocity, seconds: smaller asks its engines for more, and turns to burn more readily",
        step: 0.25,
    },
    {
        field: "spinResist",
        label: "resists spin",
        hint: "How hard it refuses to spin faster, held back even when its push would spin it: at 1, a turn tops out at an eighth of a turn a second. 0 lets it spin up",
        step: 0.05,
    },
    {
        field: "offAxisCost",
        label: "avoids stray thrust",
        hint: "How reluctant it is to fire an engine pointing away from the push it wants: high keeps the push clean and turns on the engines already pointing that way, low turns more readily for more wasted thrust. 0 treats every engine alike",
        step: 10,
    },
    {
        field: "acrossCost",
        label: "keeps its push on course",
        hint: "Where its engines cannot push the way it wants without turning, how much more it minds pushing off course than turning or pushing less: high pushes the way it wants and turns as it goes, low holds its heading and lets the push drift. 0 minds them alike",
        step: 1,
    },
    {
        field: "usefulArm",
        label: "turns on levers over",
        unit: "fraction of its longest lever",
        hint: "How far off its centre of mass an engine's thrust must pass before it is asked to turn the ship, as a share of the furthest engine's distance: high saves fuel but turns slower, 0 turns on every engine",
        step: 0.01,
    },
    {
        field: "tolerance",
        label: "slack",
        unit: "fraction of the range",
        hint: "How much closer or further than that is close enough, as a fraction",
        step: 0.05,
    },
    {
        field: "bandFade",
        label: "soft edges",
        unit: "fraction of each edge",
        hint: "How gently the pull back into a band grows across each edge, as a fraction of its distance either side: 0 is a hard edge",
        step: 0.05,
    },
    {
        field: "approachSpeed",
        label: "closing speed",
        unit: "m/s",
        hint: "The fastest it will close the difference, metres per second",
        step: 10,
    },
    {
        field: "accelerate",
        label: "speeds up on",
        unit: "fraction of its thrust",
        hint: "How much of its thrust towards the band to speed up with: 1 is all of it",
        step: 0.05,
    },
    {
        field: "brake",
        label: "brakes on",
        unit: "fraction of its thrust",
        hint: "How much of its thrust the other way to plan on stopping with: under 1 keeps a margin",
        step: 0.05,
    },
    {
        field: "ramRadii",
        label: "rams within",
        unit: "× the target's radius",
        hint: "How close its target's edge has to be before it will ram, in the target's radii. 0 never rams. A fighter that rams drops into the hull layer too",
        step: 0.5,
    },
    {
        field: "turnBias",
        label: "turn cost",
        unit: "fraction of its main guns",
        hint: "What a half turn costs in choosing which way round to fight, as a share of its main guns: at 0.5 a half turn has to bring half its main guns more to bear",
        step: 0.1,
    },
    {
        field: "burnWeight",
        label: "turns to burn",
        hint: "How much it would rather turn its main engines along the way it wants to go than keep its guns on target, for each share of the change it wants the turn would make sooner, turn included. Never turns when its guns-on thrust is enough, or to dodge what it cannot turn in time for. 0 never turns from its guns",
        step: 0.5,
    },
    {
        field: "rangeHold",
        label: "holds guns on",
        hint: "How much it would rather keep its guns on target: all of it inside the band it holds, falling away the further out it is",
        step: 0.5,
    },
    {
        field: "scavengeFuelBelow",
        label: "scavenges below",
        unit: "fraction of a full tank",
        hint: "The share of a full load of fuel at or below which a ship with a claw breaks off to scavenge from a wreck or a disarmed enemy, going from one to the next until it is full: set high, it goes whenever it has room enough to be worth the trip. Being filled by a friend is refuels below. 0 never does",
        step: 0.05,
    },
    {
        field: "scavengeMetalBelow",
        label: "strips wrecks below",
        unit: "fraction of full holds",
        hint: "The share of a full load of metal at or below which a ship with a claw and robots breaks off to grip a wreck and take it apart for its metal, going from one to the next until its holds are full. 0 never does",
        step: 0.05,
    },
    {
        field: "fuelPerMetal",
        label: "fuel per metal",
        unit: "kg of fuel per kg",
        hint: "How much fuel it will burn to fetch a kilogram of metal from a wreck: what the metal is worth against the trip there",
        step: 0.25,
    },
    {
        field: "rearmBelow",
        label: "rearms below",
        unit: "fraction of full holds",
        hint: "The share of a full load of metal at or below which a fighter breaks off to land on a friend’s pad and rearm, taking on fuel and charge as well. 0 waits until it cannot load another round; below 0 never does",
        step: 0.05,
    },
    {
        field: "repairBelow",
        label: "repairs below",
        unit: "fraction whole",
        hint: "How whole a fighter is at or below which it breaks off to land on a friend’s pad and be mended: the lower of its weakest core and the share of the mass it set out with still sound. The pad lets it go once it is whole. 0 never goes",
        step: 0.05,
    },
    {
        field: "repairArmed",
        label: "repairs disarmed",
        unit: "fraction of main guns working",
        hint: "The share of its main guns still working at or below which a fighter breaks off to land on a friend’s pad and be mended, however whole it is otherwise. 0 goes once none works; below 0 never",
        step: 0.1,
    },
    {
        field: "launchFuel",
        label: "leaves with fuel",
        unit: "fraction of a full tank",
        hint: "The share of a full load of fuel a fighter takes on before it leaves a pad, for danger or a target, or as much as the carrier can spare. An order sends it at once. A ship built on a slipway is let go by the same rule. 1 fills it",
        step: 0.05,
    },
    {
        field: "launchMetal",
        label: "leaves with metal",
        unit: "fraction of full holds",
        hint: "The same for metal, rounds and all",
        step: 0.05,
    },
    {
        field: "launchCharge",
        label: "leaves with charge",
        unit: "fraction of full batteries",
        hint: "The same for charge",
        step: 0.05,
    },
    {
        field: "scavengeDanger",
        label: "scavenges wary of",
        hint: "How much an armed enemy within reach of a wreck puts it off: each one divides what the wreck is worth by one more of this. 0 ignores them",
        step: 0.5,
    },
    {
        field: "clawSpeed",
        label: "closes on wrecks at",
        unit: "m/s",
        hint: "The fastest it closes on a wreck or asteroid to take hold of it with its claw, metres per second",
        step: 5,
    },
    {
        field: "tripWeight",
        label: "counts each second getting there as",
        unit: "seconds there per second taking",
        hint: "How many seconds of taking from a source a second spent getting to it is worth, choosing where to scavenge: above 1 it would sooner take a poorer source nearby than a richer one far off. 0 minds only the fuel the trip burns",
        step: 1,
    },
    {
        field: "rockWeight",
        label: "mines rock at",
        unit: "× wreckage's worth",
        hint: "What a kilogram of an asteroid’s rock is worth against a kilogram of wreckage, choosing where to scavenge: above 1 it would sooner mine, below 1 pick over a wreck. 0 never mines",
        step: 0.25,
    },
    {
        field: "claimSpacing",
        label: "keeps from friends on a source",
        unit: "× its own width",
        hint: "How many of each one’s widths apart it keeps from friends working the same rock or wreck, which sets how many fit round it: it passes over one friends already fill. 0 minds no friend",
        step: 1,
    },
    {
        field: "refuelBelow",
        label: "refuels below",
        unit: "fraction of a full tank",
        hint: "The share of a full load of fuel at or below which it goes to a friend to be refuelled: a fighter to a pad it fits on, anything else with a port to a port, a ship with a claw too, which docks only this low and otherwise scavenges. 0 never goes",
        step: 0.05,
    },
    {
        field: "rechargeBelow",
        label: "recharges below",
        unit: "fraction of full batteries",
        hint: "The share of its batteries at or below which a fighter goes to a friend’s pad to recharge. 0 never goes",
        step: 0.05,
    },
    {
        field: "fuelReserve",
        label: "keeps fuel",
        unit: "fraction of a full tank",
        hint: "The share of a full load of fuel it keeps for its own engines and weapons: its robots, slipways and pads take it no lower, and it gives none of it to a friend",
        step: 0.05,
    },
    {
        field: "metalReserve",
        label: "keeps metal",
        unit: "fraction of full holds",
        hint: "The share of a full load of metal it keeps for its own guns: its robots, slipways and pads take it no lower, and it gives none of it to a friend",
        step: 0.05,
    },
    {
        field: "chargeReserve",
        label: "keeps charge",
        unit: "fraction of full batteries",
        hint: "The share of its batteries it keeps for its own engines and weapons: its robots, slipways and pads take it no lower, and it gives none of it to a friend",
        step: 0.05,
    },
    {
        field: "deliverFuelAbove",
        label: "delivers above",
        unit: "fraction of a full tank",
        hint: "The share of a full load of fuel above which a ship with a port takes what it holds over this to a friend with room, unasked: once it is full, or once it can find nothing left to scavenge. 0 never delivers",
        step: 0.05,
    },
    {
        field: "dockDanger",
        label: "docks wary of",
        hint: "How much an armed enemy near a friend puts it off docking there: each one divides what the dock is worth by one more of this, and above 0 a dock lets go while one is in reach. 0 ignores them",
        step: 0.5,
    },
    {
        field: "sortieRange",
        label: "sorties within",
        unit: "× its own reach",
        hint: "How near the target a fighter has chosen must be, as a multiple of its reach, before it leaves a pad it has nothing more to take on from. With no target it stays aboard. An order sends it at once",
        step: 0.5,
    },
    {
        field: "fleeMargin",
        label: "clear at",
        unit: "× the enemy's reach",
        hint: "How far out of an armed enemy's reach a fleeing ship counts itself clear, as a multiple of that reach: inside it runs, beyond it eases off",
        step: 0.1,
    },
    {
        field: "aimedWeight",
        label: "runs more from aim",
        unit: "× an enemy not aiming",
        hint: "How much more an enemy with a gun aimed at it counts in fleeing or hiding than one without. 1 ignores aim",
        step: 0.5,
    },
    {
        field: "fleeArmed",
        label: "withdraws at",
        unit: "fraction of main guns working",
        hint: "The share of what it fights or works with still working at or below which it withdraws, hiding or fleeing: its main guns, its claws while out scavenging, its ports while delivering. Below 0 never; with nothing to fight or work with it always does",
        step: 0.05,
    },
    {
        field: "hideRange",
        label: "hides within",
        unit: "× its own radius",
        hint: "How far off the edge of cover it can be to hide behind it when it withdraws, in its own radii. 0 never hides, and flees instead",
        step: 1,
    },
    {
        field: "hideSize",
        label: "hides behind",
        unit: "× its own radius",
        hint: "How big cover must be for it to hide behind, as a multiple of its own radius",
        step: 0.25,
    },
    {
        field: "tangentialMin",
        label: "passes at least",
        unit: "m/s",
        hint: "The least sideways speed it keeps relative to what it is attacking, metres per second. Above 0 it comes in aiming to miss, at least that fast sideways when it reaches its band, and circles if its thrust can hold the turn or makes passes if it cannot. 0 for both comes to rest at its band",
        step: 5,
    },
    {
        field: "tangentialMax",
        label: "passes at most",
        unit: "m/s",
        hint: "The most sideways speed it keeps relative to what it is attacking, metres per second; 0 for both comes to rest at its band. Above the least, it also evades a gun aimed at it within that room, pushing sideways one way and then another",
        step: 5,
    },
    {
        field: "evasionHold",
        label: "pushes sideways for",
        unit: "flight times of the gun",
        hint: "How long it holds each sideways push while evading before choosing a way again, in flight times of the gun aimed at it; 0 never evades",
        step: 0.5,
    },
    {
        field: "ramArmed",
        label: "rams armed",
        unit: "fraction of main guns working",
        hint: "The share of its own main guns still working at or below which it will ram: 0 only once it cannot shoot, 1 whenever it is close enough",
        step: 0.1,
    },
    {
        field: "ramSelectiveFuel",
        label: "ram selective above fuel",
        unit: "fraction of a full tank",
        hint: "The share of a full tank above which a ram goes for a part its aim weights pick, and below which for the whole ship, whatever it meets: a miss at a part would have to come round again",
        step: 0.05,
    },
    {
        field: "ramCommit",
        label: "drops to the deck",
        unit: "seconds",
        hint: "A fighter's ram: seconds before it would strike that it takes the hull layer as well, flying past hulls in the weapons layer until then",
        step: 0.25,
    },
];

const ROW_OF = new Map<string, DoctrineRow>([...TARGETING_ROWS, ...APPROACH_ROWS].map((row) => [row.field, row]));

/**
 * The doctrine a panel is showing, with every field resolved: what is stated,
 * or what happens anyway. A mount's `approach` is its ship's, and unread.
 */
export interface DoctrineValues {
    readonly targeting: Targeting;
    readonly approach: Approach;
}

/** What the panel knows about the ship, so a relative number can be said in metres. */
export interface DoctrineContext {
    /** Kilograms. */
    readonly mass: number;
    /** Bounding radius, metres. */
    readonly radius: number;
    /** How far its guns reach against its own size of enemy, metres; 0 unarmed. */
    readonly reach: number;
    /** Acceleration holding a heading, ahead and astern, m/s². */
    readonly accelFore: number;
    readonly accelAft: number;
    /** Braking holding its guns on, and turned onto its mains, m/s² (`DesignStats`). */
    readonly brakeHolding: number;
    readonly brakeTurned: number;
    /** How many main weapon mounts it has. */
    readonly guns: number;
    /** A mount's: how far it fires at the enemy it wants, metres. */
    readonly fireRange?: number | null;
    /** Whether it can land on a pad: false for a fighter none of whose cores has landing gear. */
    readonly lands?: boolean;
    /** Whether it is a fighter, and so lands on pads rather than docking by port. */
    readonly fighter?: boolean;
    /** How many ports, claws and robot bays it has. */
    readonly ports?: number;
    readonly claws?: number;
    readonly robots?: number;
    /** Whether anything of its takes from its own stores or gives them away: robots, a slipway, a pad or a port. */
    readonly gives?: boolean;
}

/**
 * One box as the panel lays it out: whose field it is, whether a setting above
 * it has made it mean nothing, and what it comes to in metres or tonnes.
 */
export interface DoctrineEntry extends DoctrineRow {
    readonly half: "targeting" | "approach" | "mount";
    /** Whether it means anything, given the rest and the ship where known; shown always when absent. */
    readonly shown?: (values: DoctrineValues, ship?: DoctrineContext | null) => boolean;
    /** What it comes to for this ship, or null where there is nothing to say. */
    readonly absolute?: (values: DoctrineValues, ship: DoctrineContext) => string | null;
}

/** Boxes that go together, under a heading of their own. */
export interface DoctrineGroup {
    readonly title: string;
    readonly entries: readonly DoctrineEntry[];
}

/** One thing a ship or a gun decides, and the boxes that decide it. */
export interface DoctrineSection {
    readonly title: string;
    readonly groups: readonly DoctrineGroup[];
}

/**
 * Whether the ship has what a setting needs. A ship not known, or a part it
 * does not say, has it, so the panel hides only what is certainly moot.
 */
const has = (ship: DoctrineContext | null | undefined, test: (ship: DoctrineContext) => boolean): boolean =>
    ship === null || ship === undefined || test(ship);
const armed = (ship: DoctrineContext): boolean => ship.guns > 0;
const clawed = (ship: DoctrineContext): boolean => ship.claws !== 0;
const mines = (ship: DoctrineContext): boolean => ship.claws !== 0 && ship.robots !== 0;
/** Lands on a pad, as a fighter with landing gear does. */
const lands = (ship: DoctrineContext): boolean => ship.fighter !== false && ship.lands !== false;
/** Can be filled by a friend: on a pad as a fighter, or through a port. */
const docks = (ship: DoctrineContext): boolean => (ship.fighter === true ? ship.lands !== false : ship.ports !== 0);

const metres = (value: number): string => `${Math.round(value).toLocaleString("en-GB")} m`;

/** The radius of the enemy a doctrine prefers, sized as its own hull scaled by mass. */
function enemyRadius(values: DoctrineValues, ship: DoctrineContext): number {
    const preferred = values.targeting.preferredMass;
    return ship.radius * Math.sqrt(preferred > 0 ? preferred : 1);
}

function entry(half: DoctrineEntry["half"], field: string, extra: Pick<DoctrineEntry, "shown" | "absolute"> = {}): DoctrineEntry {
    const row = ROW_OF.get(field);
    if (row === undefined) throw new Error(`no editor row for doctrine field ${field}`);
    return { ...row, half, ...extra };
}

const sizeWanted = (half: DoctrineEntry["half"]): DoctrineEntry =>
    entry(half, "preferredMass", {
        // How much size is worth comes first: at zero, which size is moot.
        shown: (v) => v.targeting.massWeight !== 0,
        absolute: (v, ship) =>
            `≈ ${((ship.mass * v.targeting.preferredMass) / 1000).toLocaleString("en-GB", { maximumFractionDigits: 1 })} t`,
    });

/** Whether the range cap, rather than the standoff, sets how far off it holds from the size it wants. */
function capBinds(values: DoctrineValues, ship: DoctrineContext): boolean {
    return ship.reach > 0 && values.approach.standoff * ship.reach < values.approach.standoffRadii * enemyRadius(values, ship);
}

const preferences = (half: DoctrineEntry["half"], fields: readonly string[]): DoctrineEntry[] => fields.map((field) => entry(half, field));

/**
 * A ship's doctrine as the panel lays it out: by what each decision is about,
 * rather than by which half of the file it is written in.
 */
export const SHIP_SECTIONS: readonly DoctrineSection[] = [
    {
        title: "Picking a fight and closing on it",
        groups: [
            {
                title: "What it goes after",
                entries: preferences("targeting", [
                    "proximityWeight",
                    "closingWeight",
                    "loyaltyWeight",
                    "armedWeight",
                    "mobileWeight",
                    "facingWeight",
                    "sightWeight",
                ]),
            },
            { title: "What size", entries: [entry("targeting", "massWeight"), sizeWanted("targeting")] },
            {
                title: "How close it holds",
                entries: [
                    entry("approach", "standoffRadii", {
                        absolute: (v, ship) => {
                            const off = `${metres(v.approach.standoffRadii * enemyRadius(v, ship))} off the skin of the size it wants`;
                            return capBinds(v, ship)
                                ? `${off}: past its range cap, which sets the range instead`
                                : `${off}: sets its range`;
                        },
                    }),
                    entry("approach", "standoff", {
                        absolute: (v, ship) => {
                            if (!(ship.reach > 0)) return null;
                            const cap = `no further than ${metres(v.approach.standoff * ship.reach)}`;
                            return capBinds(v, ship)
                                ? `${cap}: sets its range against the size it wants`
                                : `${cap}: the standoff is nearer`;
                        },
                    }),
                    entry("approach", "tolerance", {
                        absolute: (v, ship) => {
                            const band = holdBand(v.approach, ship.reach, enemyRadius(v, ship));
                            return `holds ${metres(band.min)}–${metres(band.max)}, centre to centre`;
                        },
                    }),
                    entry("approach", "bandFade"),
                ],
            },
            {
                title: "On the move",
                entries: [
                    entry("approach", "tangentialMin", {
                        absolute: (v, ship) => {
                            if (!(v.approach.tangentialMax > 0)) return "comes to rest at its band";
                            const band = holdBand(v.approach, ship.reach, enemyRadius(v, ship));
                            const middle = (band.min + band.max) / 2;
                            const rate = (speed: number): string => (((speed / middle) * 180) / Math.PI).toFixed(1);
                            return `${rate(v.approach.tangentialMin)}–${rate(v.approach.tangentialMax)}°/s round the size it wants, mid-band`;
                        },
                    }),
                    entry("approach", "tangentialMax"),
                    entry("approach", "evasionHold", { shown: (v) => v.approach.tangentialMax > v.approach.tangentialMin }),
                ],
            },
            {
                title: "Which way round",
                entries: [
                    entry("approach", "turnBias", { shown: (_v, ship) => has(ship, armed) }),
                    entry("approach", "burnWeight"),
                    entry("approach", "rangeHold", { shown: (v, ship) => v.approach.burnWeight > 0 && has(ship, armed) }),
                ],
            },
            {
                title: "How it gets there",
                entries: [
                    entry("approach", "responseTime"),
                    entry("approach", "spinResist"),
                    entry("approach", "offAxisCost"),
                    entry("approach", "acrossCost"),
                    entry("approach", "usefulArm"),
                    entry("approach", "approachSpeed"),
                    entry("approach", "accelerate", {
                        absolute: (v, ship) => `≈ ${(v.approach.accelerate * ship.accelFore).toFixed(2)} m/s² ahead`,
                    }),
                    entry("approach", "brake", {
                        absolute: (v, ship) => {
                            const holding = `≈ ${(v.approach.brake * ship.brakeHolding).toFixed(2)} m/s² with its guns on`;
                            // A ship that turns to burn brakes on its mains too.
                            return v.approach.burnWeight > 0
                                ? `${holding}, ≈ ${(v.approach.brake * ship.brakeTurned).toFixed(2)} turned onto its mains`
                                : holding;
                        },
                    }),
                ],
            },
        ],
    },
    {
        title: "Escorting",
        groups: [
            {
                title: "Escorting",
                entries: [
                    entry("targeting", "escortWeight"),
                    ...(["escortMinRadii", "escortCrowding", "escortRadii", "escort", "escortInner", "guardRange"] as const).map((field) =>
                        entry("approach", field, {
                            // Nothing about escorting matters to a ship that never escorts.
                            shown: (v) => v.targeting.escortWeight > 0,
                            absolute: (v, ship) =>
                                field === "escortCrowding"
                                    ? v.approach.escortCrowding > 0
                                        ? `each other escort counts ${v.approach.escortCrowding} against a friend`
                                        : "goes with the crowd"
                                    : field === "escortMinRadii"
                                      ? v.approach.escortMinRadii > 0
                                          ? `covers friends of ${metres(v.approach.escortMinRadii * ship.radius)} radius or more`
                                          : "covers friends of any size"
                                      : field === "escortRadii"
                                        ? `${metres(v.approach.escortRadii * ship.radius)} off the skin of a consort its own size`
                                        : field === "guardRange"
                                          ? ship.reach > 0
                                              ? `screens while an enemy is within ${metres(v.approach.guardRange * ship.reach)} of its charge`
                                              : "always screens: it has no guns"
                                          : field === "escortInner"
                                            ? v.approach.escortInner > 0
                                                ? `${Math.round(Math.min(1, v.approach.escortInner) * 100)}% of the way out across its band`
                                                : "no inside edge: as close as keeping clear lets it"
                                            : ship.reach > 0
                                              ? `no further than ${metres(v.approach.escort * ship.reach)}`
                                              : "no cap: it has no guns",
                        }),
                    ),
                ],
            },
        ],
    },
    {
        title: "Ramming",
        groups: [
            {
                title: "Ramming",
                entries: [
                    entry("approach", "ramRadii", {
                        absolute: (v, ship) =>
                            v.approach.ramRadii > 0
                                ? `within ${metres(v.approach.ramRadii * enemyRadius(v, ship))} of the skin of the size it wants`
                                : "never rams",
                    }),
                    entry("approach", "ramArmed", {
                        shown: (v, ship) => v.approach.ramRadii > 0 && has(ship, armed),
                        absolute: (v, ship) => {
                            if (ship.guns === 0) return "it has no guns";
                            const working = Math.floor(v.approach.ramArmed * ship.guns + 1e-9);
                            const guns = ship.guns === 1 ? "1 gun" : `${ship.guns} guns`;
                            return working === 0 ? `only once none of its ${guns} works` : `with ${working} of ${guns} working, or fewer`;
                        },
                    }),
                    entry("approach", "ramCommit", { shown: (v) => v.approach.ramRadii > 0 }),
                    entry("approach", "ramSelectiveFuel", {
                        shown: (v) => v.approach.ramRadii > 0,
                        absolute: (v) =>
                            v.approach.ramSelectiveFuel > 0
                                ? `goes for a part above ${Math.round(v.approach.ramSelectiveFuel * 100)}% full, the whole ship below`
                                : "always goes for a part",
                    }),
                    entry("targeting", "ramMass", {
                        shown: (v) => v.approach.ramRadii > 0,
                        absolute: (v, ship) =>
                            v.targeting.ramMass > 0
                                ? `≈ ${((ship.mass * v.targeting.ramMass) / 1000).toLocaleString("en-GB", { maximumFractionDigits: 1 })} t`
                                : "the size it always wants",
                    }),
                ],
            },
        ],
    },
    {
        title: "Running away",
        groups: [
            {
                title: "Running away",
                entries: [
                    entry("approach", "fleeMargin", { absolute: (v) => `clear at ${v.approach.fleeMargin} times an enemy's reach` }),
                    entry("approach", "aimedWeight"),
                    entry("approach", "fleeArmed", {
                        absolute: (v, ship) => {
                            if (v.approach.fleeArmed < 0)
                                return ship.guns === 0 ? "only with nothing to fight or work with" : "never, while it has guns";
                            if (ship.guns === 0) return "it has no guns";
                            const working = Math.floor(v.approach.fleeArmed * ship.guns + 1e-9);
                            const guns = ship.guns === 1 ? "1 gun" : `${ship.guns} guns`;
                            return working === 0 ? `once none of its ${guns} works` : `with ${working} of ${guns} working, or fewer`;
                        },
                    }),
                    entry("approach", "hideRange", {
                        absolute: (v, ship) =>
                            v.approach.hideRange > 0
                                ? `cover with its edge within ${metres(v.approach.hideRange * ship.radius)}`
                                : "never hides",
                    }),
                    entry("approach", "hideSize", {
                        shown: (v) => v.approach.hideRange > 0,
                        absolute: (v, ship) => `a radius of at least ${metres(v.approach.hideSize * ship.radius)}`,
                    }),
                ],
            },
        ],
    },
    {
        title: "Refuelling, rearming and repair",
        groups: [
            {
                title: "Refuelling, rearming and repair",
                entries: [
                    entry("approach", "scavengeFuelBelow", {
                        shown: (_v, ship) => has(ship, clawed),
                        absolute: (v) =>
                            v.approach.scavengeFuelBelow > 0
                                ? `below ${Math.round(v.approach.scavengeFuelBelow * 100)}% full, with a claw`
                                : "never",
                    }),
                    entry("approach", "scavengeMetalBelow", {
                        shown: (_v, ship) => has(ship, mines),
                        absolute: (v) =>
                            v.approach.scavengeMetalBelow > 0
                                ? `below ${Math.round(v.approach.scavengeMetalBelow * 100)}% full, with a claw and robots`
                                : "never",
                    }),
                    entry("approach", "fuelPerMetal", {
                        shown: (v, ship) => v.approach.scavengeMetalBelow > 0 && has(ship, mines),
                        absolute: (v) => `${v.approach.fuelPerMetal} kg of fuel for a kilogram of metal`,
                    }),
                    entry("approach", "rearmBelow", {
                        shown: (_v, ship) => has(ship, lands),
                        absolute: (v) =>
                            v.approach.rearmBelow < 0
                                ? "never"
                                : v.approach.rearmBelow > 0
                                  ? `below ${Math.round(v.approach.rearmBelow * 100)}% full, on a pad`
                                  : "once it cannot load a round, on a pad",
                    }),
                    entry("approach", "repairBelow", {
                        shown: (_v, ship) => has(ship, lands),
                        absolute: (v) =>
                            v.approach.repairBelow > 0 ? `below ${Math.round(v.approach.repairBelow * 100)}% whole, on a pad` : "never",
                    }),
                    entry("approach", "repairArmed", {
                        shown: (_v, ship) => has(ship, (s) => lands(s) && armed(s)),
                        absolute: (v) =>
                            v.approach.repairArmed < 0
                                ? "never"
                                : v.approach.repairArmed > 0
                                  ? `with ${Math.round(v.approach.repairArmed * 100)}% of its main guns working or fewer, on a pad`
                                  : "once none of its main guns works, on a pad",
                    }),
                    ...(["launchFuel", "launchMetal", "launchCharge"] as const).map((field) =>
                        entry("approach", field, {
                            absolute: (v) => (v.approach[field] >= 1 ? "full" : `${Math.round(v.approach[field] * 100)}% full`),
                        }),
                    ),
                    entry("approach", "scavengeDanger", {
                        shown: (v, ship) => (v.approach.scavengeFuelBelow > 0 || v.approach.scavengeMetalBelow > 0) && has(ship, clawed),
                    }),
                    entry("approach", "rockWeight", {
                        shown: (v, ship) => (v.approach.scavengeFuelBelow > 0 || v.approach.scavengeMetalBelow > 0) && has(ship, clawed),
                    }),
                    entry("approach", "claimSpacing", {
                        shown: (v, ship) => (v.approach.scavengeFuelBelow > 0 || v.approach.scavengeMetalBelow > 0) && has(ship, clawed),
                    }),
                    entry("approach", "clawSpeed", {
                        shown: (v, ship) => (v.approach.scavengeFuelBelow > 0 || v.approach.scavengeMetalBelow > 0) && has(ship, clawed),
                    }),
                    entry("approach", "tripWeight", {
                        shown: (v, ship) => (v.approach.scavengeFuelBelow > 0 || v.approach.scavengeMetalBelow > 0) && has(ship, clawed),
                    }),
                    entry("approach", "refuelBelow", {
                        shown: (_v, ship) => has(ship, docks),
                        absolute: (v) =>
                            v.approach.refuelBelow > 0
                                ? `below ${Math.round(v.approach.refuelBelow * 100)}% full, at a friend’s pad or port`
                                : "never",
                    }),
                    entry("approach", "rechargeBelow", {
                        shown: (_v, ship) => has(ship, lands),
                        absolute: (v) =>
                            v.approach.rechargeBelow > 0
                                ? `below ${Math.round(v.approach.rechargeBelow * 100)}% charged, on a pad`
                                : "never",
                    }),
                    entry("approach", "fuelReserve", { shown: (_v, ship) => has(ship, (s) => s.gives !== false) }),
                    entry("approach", "metalReserve", { shown: (_v, ship) => has(ship, (s) => s.gives !== false) }),
                    entry("approach", "chargeReserve", { shown: (_v, ship) => has(ship, (s) => s.gives !== false) }),
                    entry("approach", "deliverFuelAbove", {
                        shown: (_v, ship) => has(ship, (s) => s.ports !== 0),
                        absolute: (v) =>
                            v.approach.deliverFuelAbove > 0
                                ? `what it holds over ${Math.round(v.approach.deliverFuelAbove * 100)}%, to a friend’s port`
                                : "never",
                    }),
                    entry("approach", "dockDanger", {
                        shown: (v, ship) =>
                            has(ship, docks) &&
                            (v.approach.refuelBelow > 0 ||
                                v.approach.rechargeBelow > 0 ||
                                v.approach.rearmBelow >= 0 ||
                                v.approach.repairBelow > 0 ||
                                v.approach.repairArmed >= 0),
                    }),
                    entry("approach", "sortieRange", {
                        shown: (_v, ship) => has(ship, (s) => s.fighter !== false),
                        absolute: (v, ship) =>
                            ship.reach > 0 ? `leaves a pad for a target within ${metres(v.approach.sortieRange * ship.reach)}` : null,
                    }),
                ],
            },
        ],
    },
    {
        title: "Keeping clear",
        groups: [
            {
                title: "Keeping clear",
                entries: [
                    entry("approach", "separation"),
                    entry("approach", "separationRadii", {
                        shown: (v) => v.approach.separation > 0,
                        absolute: (v, ship) =>
                            `${metres(2 * ship.radius * v.approach.separationRadii)} between centres, beside its own size`,
                    }),
                    entry("approach", "avoidHorizon", { shown: (v) => v.approach.separation > 0 }),
                    entry("approach", "rockMargin", { shown: (v) => v.approach.separation > 0 }),
                    entry("approach", "orbitWeight"),
                    entry("approach", "dodgeSpeed", { shown: (v) => v.approach.separation > 0 }),
                ],
            },
        ],
    },
];

/** A gun's doctrine as the panel lays it out. */
export const MOUNT_SECTIONS: readonly DoctrineSection[] = [
    {
        title: "What it shoots at",
        groups: [
            {
                title: "What it goes after",
                entries: preferences("mount", [
                    "proximityWeight",
                    "closingWeight",
                    "loyaltyWeight",
                    "armedWeight",
                    "mobileWeight",
                    "focusWeight",
                    "facingWeight",
                    "sightWeight",
                ]),
            },
            { title: "What size", entries: [entry("mount", "massWeight"), sizeWanted("mount")] },
        ],
    },
    {
        title: "Where it aims",
        groups: [
            {
                title: "Where it aims",
                entries: preferences("mount", [
                    "coreWeight",
                    "engineWeight",
                    "gunWeight",
                    "structureWeight",
                    "clusterWeight",
                    ...PART_TRAIT_FIELDS,
                ]),
            },
        ],
    },
    {
        title: "How far out it fires",
        groups: [
            {
                title: "How far out it fires",
                entries: [
                    entry("mount", "fireRange", {
                        absolute: (_v, ship) =>
                            ship.fireRange == null ? null : `fires within ${metres(ship.fireRange)} of the size it wants`,
                    }),
                ],
            },
        ],
    },
];

/**
 * A warhead's: what size it is for and how far out it goes off, which set its
 * reach as a gun's do. The rest of a mount's picks one target, and a fuze
 * goes off at any enemy inside its spread.
 */
export const WARHEAD_SECTIONS: readonly DoctrineSection[] = [
    {
        title: "What it goes off at",
        groups: [
            {
                title: "What size",
                entries: [
                    entry("mount", "preferredMass", {
                        absolute: (v, ship) =>
                            `≈ ${((ship.mass * v.targeting.preferredMass) / 1000).toLocaleString("en-GB", { maximumFractionDigits: 1 })} t`,
                    }),
                ],
            },
            {
                title: "How far out it goes off",
                entries: [
                    entry("mount", "fireRange", {
                        absolute: (_v, ship) =>
                            ship.fireRange == null ? null : `goes off within ${metres(ship.fireRange)} of the size it wants`,
                    }),
                ],
            },
        ],
    },
];

/** Every box a set of sections lays out, in order. */
export function sectionEntries(sections: readonly DoctrineSection[]): DoctrineEntry[] {
    return sections.flatMap((section) => section.groups.flatMap((group) => group.entries));
}

function isAimField(field: string): boolean {
    return (
        field === "coreWeight" ||
        field === "engineWeight" ||
        field === "gunWeight" ||
        field === "structureWeight" ||
        field === "clusterWeight" ||
        PART_TRAIT_FIELDS.includes(field as keyof Targeting)
    );
}

/** What to call an archetype where a person is reading it rather than a file. */
export function kindName(kind: ModuleKind): string {
    if (kind === "beamTurret") return "beam turret";
    if (kind === "hullGun") return "hull gun";
    if (kind === "railGun") return "rail gun";
    if (kind === "hullBeam") return "hull beam";
    if (kind === "plasmaLance") return "plasma lance";
    if (kind === "fighterBay") return "hangar";
    return kind;
}

/** How many of a mount's fields say something its archetype does not. */
export function mountChanges(kind: ModuleKind, held: Partial<Targeting> | undefined): number {
    if (held === undefined) return 0;
    const base = defaultTargeting(kind) as unknown as Record<string, number>;
    return TARGETING_FIELDS.filter((field) => {
        const value = (held as Record<string, number | undefined>)[field];
        return value !== undefined && value !== base[field];
    }).length;
}

/** How many of a ship's fields say something the default does not. */
export function shipChanges(doctrine: Doctrine | undefined): number {
    if (doctrine === undefined) return 0;
    let count = 0;
    for (const field of TARGETING_FIELDS) {
        if (isAimField(field)) continue;
        if (doctrine.targeting[field] !== DEFAULT_DOCTRINE.targeting[field]) count++;
    }
    for (const field of APPROACH_FIELDS) {
        if (doctrine.approach[field] !== DEFAULT_DOCTRINE.approach[field]) count++;
    }
    return count;
}

/** How many changes there are, in the words the summary line uses. */
function counted(changes: number): string {
    return changes === 1 ? "1 change" : `${changes} changes`;
}

/**
 * The line the section shows while it is shut.
 *
 * It says which of the two things is true — this is the archetype, or it is
 * not — because that is what someone who has never opened the panel needs to
 * know, and it is the whole of what "safe to ignore" looks like from outside.
 */
export function mountSummary(kind: ModuleKind, held: Partial<Targeting> | undefined): string {
    const changes = mountChanges(kind, held);
    return changes === 0 ? `${kindName(kind)} default` : `${kindName(kind)}, ${counted(changes)}`;
}

export function shipSummary(doctrine: Doctrine | undefined): string {
    const changes = shipChanges(doctrine);
    return changes === 0 ? "default" : counted(changes);
}

/**
 * A mount's block with one field stated, or taken back out.
 *
 * Taking the last one out gives `undefined` rather than an empty object, so a
 * mount that has been set back to its archetype writes no `targeting` at all
 * and reads like one that never had any.
 */
export function withMountField(held: Partial<Targeting> | undefined, field: string, value: number | null): Partial<Targeting> | undefined {
    const next = { ...held } as Record<string, number>;
    if (value === null) delete next[field];
    else next[field] = value;
    return Object.keys(next).length === 0 ? undefined : (next as Partial<Targeting>);
}

/**
 * A ship's doctrine with one field stated, or taken back to the default.
 *
 * A doctrine is held whole in memory and written as only its differences, so
 * clearing a box is setting the field back to the default value rather than
 * deleting a key — and a doctrine that has become the default exactly is
 * dropped, which is the same "says nothing" a mount gets.
 */
export function withShipField(
    doctrine: Doctrine | undefined,
    half: "targeting" | "approach",
    field: string,
    value: number | null,
): Doctrine | undefined {
    const base = doctrine ?? DEFAULT_DOCTRINE;
    const fallback = DEFAULT_DOCTRINE[half] as unknown as Record<string, number>;
    const next: Doctrine = {
        targeting: { ...base.targeting },
        approach: { ...base.approach },
    };
    (next[half] as unknown as Record<string, number>)[field] = value ?? fallback[field]!;
    return shipChanges(next) === 0 ? undefined : next;
}

/** What a mount's box shows when it is empty: what the archetype would do. */
export function mountDefault(kind: ModuleKind, field: string): number {
    return (defaultTargeting(kind) as unknown as Record<string, number>)[field]!;
}

/** The same for a ship, where the fallback is the one default doctrine. */
export function shipDefault(half: "targeting" | "approach", field: string): number {
    return (DEFAULT_DOCTRINE[half] as unknown as Record<string, number>)[field]!;
}

/** One of a ship's doctrine numbers, `half.field`, as the panel names it. */
export interface DoctrineNumber {
    readonly key: string;
    readonly label: string;
    readonly hint: string;
}

/** Doctrine numbers under one of the panel's section titles. */
export interface DoctrineNumberSection {
    readonly title: string;
    readonly numbers: readonly DoctrineNumber[];
}

/**
 * Each `half.field` key under the panel's section it is set in, with the
 * panel's label: a ship's sections first, then a gun's for the targeting a
 * ship holds only for its guns to inherit. A key no section shows goes last,
 * under its own name.
 */
export function doctrineNumberSections(keys: readonly string[]): DoctrineNumberSection[] {
    const wanted = new Set(keys);
    const placed = new Set<string>();
    const out: DoctrineNumberSection[] = [];
    for (const section of [...SHIP_SECTIONS, ...MOUNT_SECTIONS]) {
        const numbers: DoctrineNumber[] = [];
        for (const group of section.groups) {
            for (const entry of group.entries) {
                const key = `${entry.half === "mount" ? "targeting" : entry.half}.${entry.field}`;
                if (!wanted.has(key) || placed.has(key)) continue;
                placed.add(key);
                numbers.push({ key, label: entry.label, hint: entry.hint });
            }
        }
        if (numbers.length > 0) out.push({ title: section.title, numbers });
    }
    const rest = keys.filter((key) => !placed.has(key));
    if (rest.length > 0) out.push({ title: "Other", numbers: rest.map((key) => ({ key, label: key, hint: "" })) });
    return out;
}

/** A doctrine number's label, `half.field` in, as the panel has it; the key itself where it has none. */
export function doctrineNumberLabel(key: string): string {
    const field = key.slice(key.indexOf(".") + 1);
    return ROW_OF.get(field)?.label ?? key;
}
