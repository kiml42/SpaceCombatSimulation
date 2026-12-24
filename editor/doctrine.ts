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
    /** What it is called where it is a thing, as a run's charts and changes say "… raised"; the label where absent. */
    readonly name?: string;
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
    // The sim reads an escort's inside edge past its outside as at it, so the box stops there.
    let max = UNIT_FIELDS.includes(field) || field === "escortInner" ? 1 : undefined;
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
        hint: "What size of ship it picks to ram, as a multiple of its own mass: a fighter with its guns gone is better thrown at a capital that cannot dodge than at another fighter. 0 picks the size wanted",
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
        label: "escorts friends",
        name: "escorting",
        hint: "Whether it covers a friend, and how firmly it holds by one against going after an enemy. It stays and fights from there while an enemy is in its reach of that station, and leaves to fight further off while none is; 0 escorts nobody",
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
        hint: "How far out it fires, as a multiple of how far its shots are worth taking, which is further for a gun firing many a second: above 1 spends shells on long odds, below 1 saves them for a sure thing",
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
        label: "keeps within",
        name: "escort range",
        unit: "× the consort's radius",
        hint: "How close to sit to what it is covering, in multiples of that ship’s radius",
        step: 1,
    },
    {
        field: "escortMinRadii",
        label: "covers friends at least",
        name: "smallest covered",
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
        label: "screens when an enemy is within",
        name: "screening range",
        unit: "× its own reach, of its charge",
        hint: "How near its charge an enemy must be, as a share of its reach from there, for it to screen its charge first rather than fight first. Screening, it stations on its band where it would fight from; fighting, it keeps its range and closes on its charge only sideways",
        step: 0.1,
    },
    {
        field: "escortInner",
        label: "no nearer than",
        name: "escort inside",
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
        unit: "× both radii together",
        hint: "How much room it leaves between its hull and another’s, skin to skin, as a multiple of the two hulls’ radii together: more beside a bigger ship",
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
        label: "corrects its course over",
        name: "response time",
        unit: "seconds; shorter is sharper",
        hint: "How quickly it corrects its velocity, seconds: shorter asks its engines for more, and turns to burn more readily",
        step: 0.25,
    },
    {
        field: "spinResist",
        label: "resists spin",
        hint: "How hard it refuses to spin faster, held back even when its push would spin it: at 1, a turn tops out at an eighth of a turn a second. Holding a wreck in its claw, it stops the two of them spinning. 0 lets it spin up",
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
        label: "give or take",
        name: "slack",
        unit: "± fraction of the range",
        hint: "How much closer or further than that is close enough, as a share of the range centre to centre: inside that band it stops pushing to get nearer or further",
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
        label: "closes at up to",
        name: "closing speed",
        unit: "m/s",
        hint: "The fastest it will close the difference, metres per second",
        step: 10,
    },
    {
        field: "accelerate",
        label: "speeds up on",
        name: "push speeding up",
        unit: "fraction of its thrust that way",
        hint: "How much of its thrust towards the band to speed up with: 1 is all of it",
        step: 0.05,
    },
    {
        field: "brake",
        label: "plans to stop on",
        name: "push planned for stopping",
        unit: "fraction of its thrust the other way",
        hint: "How much of its thrust the other way to plan on stopping with: under all of it keeps a margin in hand",
        step: 0.05,
    },
    {
        field: "ramRadii",
        label: "considers ramming within",
        name: "ramming range",
        unit: "× the target's radius",
        hint: "How near the skin of the ship it is fighting has to be before it will ram it. Further off, it fights as it otherwise would; inside this, when its guns allow, it flies straight at it",
        step: 0.5,
    },
    {
        field: "turnBias",
        label: "turns round for at least",
        name: "turn cost",
        unit: "fraction more of its main guns, a half turn",
        hint: "Which way round it fights: it turns a half turn only to bring this share of its main guns more to bear, and less of a turn for less. 0 turns for any gain",
        step: 0.1,
    },
    {
        field: "burnWeight",
        label: "turns its guns away to burn",
        name: "turning to burn",
        hint: "Whether it turns its main engines along the way it wants to go, taking its guns off its target, when that gets it there sooner. Never turns when its guns-on thrust is enough, or to dodge what it cannot turn in time for",
        step: 0.5,
    },
    {
        field: "rangeHold",
        label: "when turning gains",
        name: "guns held on",
        hint: "How much sooner turning has to make the change it wants, turn included, for it to take its guns off a target in range: more readily the further out of range it is",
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
        field: "stripPriority",
        label: "strips the best parts first by",
        name: "stripping best parts first",
        unit: "robots per step of priority",
        hint: "How far a part's priority counts when its robots choose what to strip from a wreck: at 2, they crowd onto a gun before starting on the plating. 0 spreads them out over whatever is nearest",
        step: 0.5,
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
        label: "withdraws",
        name: "withdrawing while armed",
        unit: "fraction of main guns working",
        hint: "When it withdraws, hiding or fleeing: never, once what it fights or works with is all gone, once it has lost some of it, or whenever an armed enemy is about. What it fights or works with is its main guns, its claws while out scavenging, its ports while delivering; with none at all it always withdraws",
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
        label: "evades",
        name: "evasion",
        unit: "flight times of the gun",
        hint: "Whether it dodges a gun aimed at it, pushing sideways one way and then the other within the room its passing speeds leave",
        step: 0.5,
    },
    {
        field: "ramArmed",
        label: "rams",
        name: "ramming while armed",
        unit: "fraction of main guns working",
        hint: "Whether it throws itself at what it is fighting: never, once its main guns are all gone, once it has lost some of them, or whenever it is close enough",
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
    /** How its box shows the stored number, given the ship where known; null or absent shows it as stored. */
    readonly scale?: (values: DoctrineValues, ship: DoctrineContext | null) => DoctrineScale | null;
    /** A dropdown of these in place of the box, the first that holds chosen; an option with `box` keeps the box beside it. */
    readonly options?: readonly DoctrineOption[];
    /** A checkbox in place of the box: ticked above zero, `on` when ticked and zero when not. */
    readonly toggle?: { readonly on: number };
    /** Too technical to be worth a player's time: left to evolution, and not shown. */
    readonly evolutionOnly?: boolean;
    /** One number worked out from several fields, shown in place of the row's own where the ship is known. */
    readonly derived?: (values: DoctrineValues, ship: DoctrineContext | null) => DoctrineDerived | null;
}

/** A number a box shows that is worked out from several fields, and what typing one sets. */
export interface DoctrineDerived {
    readonly label: string;
    readonly unit: string;
    readonly suffix: string;
    readonly digits: number;
    readonly step: number;
    /** What it comes to, in what the box shows. */
    readonly value: number;
    /** The approach fields it is worked out from, which clearing the box sets back to their defaults. */
    readonly fields: readonly string[];
    /** The approach fields typing `shown` sets. */
    readonly sets: (shown: number) => Readonly<Record<string, number>>;
}

/** A stored number as a box shows it: times `factor`, to `digits` places, in `unit`. */
export interface DoctrineScale {
    readonly factor: number;
    /** What the shown number is measured in, for the line under the label. */
    readonly unit: string;
    /** What follows the number where it is written in a sentence: "%" or " m". */
    readonly suffix: string;
    readonly digits: number;
    /** How much an arrow key moves the shown number. */
    readonly step: number;
}

/** One choice of a dropdown, and the approach fields choosing it sets. */
export interface DoctrineOption {
    readonly label: string;
    readonly holds: (values: DoctrineValues) => boolean;
    readonly sets: (values: DoctrineValues) => Readonly<Record<string, number>>;
    /** Whether the row's own box is shown beside it while it is chosen. */
    readonly box?: boolean;
    /** What that box is labelled; "at or below" where absent. */
    readonly boxLabel?: string;
}

/** A stored number as its box shows it. */
export function shownNumber(value: number, scale: DoctrineScale | null): string {
    return scale === null ? String(value) : String(Number((value * scale.factor).toFixed(scale.digits)));
}

/** A number typed into a box, as it is stored. */
export function storedNumber(typed: number, scale: DoctrineScale | null): number {
    return scale === null ? typed : typed / scale.factor;
}

/** A box's range, in what the box shows. */
export function shownRange(
    range: { min: number | undefined; max: number | undefined },
    scale: DoctrineScale | null,
): { min: number | undefined; max: number | undefined } {
    const by = (value: number | undefined): number | undefined => (value === undefined || scale === null ? value : value * scale.factor);
    return { min: by(range.min), max: by(range.max) };
}

/** The option of a row's dropdown its values choose, or -1 where none does. */
export function chosenOption(row: DoctrineEntry, values: DoctrineValues): number {
    return row.options?.findIndex((option) => option.holds(values)) ?? -1;
}

/** A row's value as the summary of a shut section says it. */
export function describedValue(row: DoctrineEntry, values: DoctrineValues, ship: DoctrineContext | null, value: number): string {
    if (row.toggle !== undefined) return value > 0 ? "on" : "off";
    const derived = row.derived?.(values, ship) ?? null;
    if (derived !== null) return `${Number(derived.value.toFixed(derived.digits))}${derived.suffix}`;
    const option = row.options?.[chosenOption(row, values)];
    if (option !== undefined && option.box !== true) return option.label.toLowerCase();
    const scale = row.scale?.(values, ship) ?? null;
    const number = `${shownNumber(value, scale)}${scale?.suffix ?? ""}`;
    return option === undefined ? number : `${option.label.toLowerCase()}, ${option.boxLabel ?? "at or below"} ${number}`;
}

/** Boxes that go together, under a heading of their own. */
export interface DoctrineGroup {
    readonly title: string;
    readonly entries: readonly DoctrineEntry[];
}

/** One thing a ship or a gun decides, and the boxes that decide it. */
export interface DoctrineSection {
    readonly title: string;
    /** A line under the title saying how this ship goes about it, or that it cannot; null for nothing to say. */
    readonly note?: (ship: DoctrineContext | null) => string | null;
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

/** A fraction shown as a percentage, of `of`. */
const percent = (of: string) => (): DoctrineScale => ({ factor: 100, unit: `% of ${of}`, suffix: "%", digits: 1, step: 5 });

/** Metres, as `per` of the ship's own metres each stored unit is; null, and shown as stored, where the ship is not known. */
const inMetres =
    (unit: string, per: (values: DoctrineValues, ship: DoctrineContext) => number) =>
    (values: DoctrineValues, ship: DoctrineContext | null): DoctrineScale | null => {
        const factor = ship === null ? 0 : per(values, ship);
        return factor > 0 ? { factor, unit, suffix: " m", digits: 0, step: 10 } : null;
    };

function entry(
    half: DoctrineEntry["half"],
    field: string,
    extra: Partial<
        Pick<DoctrineEntry, "shown" | "absolute" | "scale" | "options" | "toggle" | "evolutionOnly" | "derived" | "label" | "hint">
    > = {},
): DoctrineEntry {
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

/** Whether it ever rams. */
function rams(values: DoctrineValues): boolean {
    return values.approach.ramRadii > 0 && values.approach.ramArmed >= 0;
}

/** What a target radius a stored rams-within is measured in: the size it rams. */
function ramRadius(values: DoctrineValues, ship: DoctrineContext): number {
    const mass = values.targeting.ramMass > 0 ? values.targeting.ramMass : values.targeting.preferredMass;
    return ship.radius * Math.sqrt(mass > 0 ? mass : 1);
}

/** Where a ram starts that has never been set: this many of its target's radii off its skin. */
const RAM_RADII_START = 5;

/** Ramming at `armed`, from a distance it already has or one to start with. */
function ramming(values: DoctrineValues, armed: number): Record<string, number> {
    return values.approach.ramRadii > 0 ? { ramArmed: armed } : { ramArmed: armed, ramRadii: RAM_RADII_START };
}

/** Whether it ever withdraws: it is told to, or has nothing to fight or work with. */
function flees(values: DoctrineValues, ship?: DoctrineContext | null): boolean {
    return values.approach.fleeArmed >= 0 || (ship != null && ship.guns === 0 && ship.claws === 0 && ship.ports === 0);
}

/** Whether it ever goes scavenging. */
const scavenges = (values: DoctrineValues, ship?: DoctrineContext | null): boolean =>
    (values.approach.scavengeFuelBelow > 0 || values.approach.scavengeMetalBelow > 0) && has(ship, clawed);

const gives = (ship: DoctrineContext): boolean => ship.gives !== false;

const tonnes = (kilograms: number): string => `${(kilograms / 1000).toLocaleString("en-GB", { maximumFractionDigits: 1 })} t`;

/** Where it holds from the skin of the size it wants: the nearer of its standoff and its range cap. */
function heldAt(values: DoctrineValues, ship: DoctrineContext): number {
    const band = holdBand({ ...values.approach, tolerance: 0 }, ship.reach, enemyRadius(values, ship));
    return band.min - enemyRadius(values, ship);
}

/** Whether it ever escorts. */
const escorts = (values: DoctrineValues): boolean => values.targeting.escortWeight > 0;

/** How keen on escorting a ship that never has been starts. */
const ESCORT_WEIGHT_START = 50;

/** How far off the skin of a charge its own size it keeps within: the nearer of its escort range and cap. */
function escortAt(values: DoctrineValues, ship: DoctrineContext): number {
    const wanted = values.approach.escortRadii * ship.radius;
    return ship.reach > 0 ? Math.min(wanted, values.approach.escort * ship.reach) : wanted;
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
                        derived: (v, ship) => {
                            if (ship === null || !(ship.reach > 0)) return null;
                            const radius = enemyRadius(v, ship);
                            return {
                                label: "holds at",
                                unit: "m from its target's skin",
                                suffix: " m",
                                digits: 0,
                                step: 10,
                                value: heldAt(v, ship),
                                fields: ["standoffRadii", "standoff"],
                                // The cap goes with it, as the same share of its reach: from a bigger target it holds that share of
                                // its reach against that one, and so never further than it can shoot.
                                sets: (shown) => ({ standoffRadii: shown / radius, standoff: shown / ship.reach }),
                            };
                        },
                        absolute: (v, ship) => {
                            if (!(ship.reach > 0)) return null;
                            const against = `against a target of ≈ ${tonnes(ship.mass * (v.targeting.preferredMass > 0 ? v.targeting.preferredMass : 1))}`;
                            const beyond = heldAt(v, ship) > ship.reach ? `; beyond its guns' reach of ${metres(ship.reach)}` : "";
                            const share = Math.round(v.approach.standoff * 100);
                            return `${against}: nearer a smaller one, and at most ${share}% of its reach against a bigger one${beyond}`;
                        },
                    }),
                    entry("approach", "standoff", {
                        // Where the ship is known, the distance it holds at says this for it.
                        shown: (_v, ship) => ship == null,
                    }),
                    entry("approach", "tolerance", {
                        scale: () => ({ factor: 100, unit: "± % of the range", suffix: "%", digits: 1, step: 5 }),
                        absolute: (v, ship) => {
                            const radius = enemyRadius(v, ship);
                            const band = holdBand(v.approach, ship.reach, radius);
                            return `holds ${metres(Math.max(0, band.min - radius))}–${metres(band.max - radius)} from its skin`;
                        },
                    }),
                    entry("approach", "bandFade", { evolutionOnly: true }),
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
                    entry("approach", "evasionHold", {
                        shown: (v) => v.approach.tangentialMax > v.approach.tangentialMin,
                        toggle: { on: shipDefault("approach", "evasionHold") },
                    }),
                ],
            },
            {
                title: "Which way round",
                entries: [
                    entry("approach", "turnBias", {
                        // Most ships point their mains one way, and the default does well: left to evolution.
                        evolutionOnly: true,
                        shown: (_v, ship) => has(ship, armed),
                        scale: () => ({ factor: 100, unit: "% more of its main guns, a half turn", suffix: "%", digits: 0, step: 10 }),
                    }),
                    entry("approach", "burnWeight", {
                        options: [
                            // Never keeps its weight below zero, which the sim reads as never, so turning it back on
                            // brings back the threshold it had.
                            {
                                label: "Never",
                                holds: (v) => !(v.approach.burnWeight > 0),
                                sets: (v) => ({ burnWeight: -Math.abs(v.approach.burnWeight) }),
                            },
                            {
                                label: "When it pays",
                                holds: () => true,
                                sets: (v) => ({ burnWeight: Math.abs(v.approach.burnWeight) || shipDefault("approach", "burnWeight") }),
                            },
                        ],
                    }),
                    entry("approach", "rangeHold", {
                        shown: (v, ship) => v.approach.burnWeight > 0 && has(ship, armed),
                        // Only the two together matter: it turns where burnWeight × gain beats rangeHold, so this is the gain.
                        // Measured against the weight When it pays would bring back, so a ship on Never has one too.
                        scale: (v) => ({
                            factor: 100 / (Math.abs(v.approach.burnWeight) || shipDefault("approach", "burnWeight")),
                            unit: "% of the change it wants, made sooner",
                            suffix: "%",
                            digits: 0,
                            step: 10,
                        }),
                        absolute: () => "while its target is in range; more readily the further out it is",
                    }),
                ],
            },
            {
                title: "How it gets there",
                entries: [
                    entry("approach", "responseTime"),
                    entry("approach", "spinResist"),
                    entry("approach", "offAxisCost", { evolutionOnly: true }),
                    entry("approach", "acrossCost", { evolutionOnly: true }),
                    entry("approach", "usefulArm", { evolutionOnly: true }),
                    entry("approach", "approachSpeed", {
                        absolute: (v, ship) => {
                            const push = v.approach.accelerate * ship.accelFore;
                            // Zero or less never closes at all.
                            if (!(v.approach.approachSpeed > 0) || !(push > 0)) return null;
                            const seconds = v.approach.approachSpeed / push;
                            return `up to speed in ${seconds < 1 ? "under a second" : `≈ ${Math.round(seconds)} s`}`;
                        },
                    }),
                    entry("approach", "accelerate", {
                        scale: percent("its thrust that way"),
                        absolute: (v, ship) => `≈ ${(v.approach.accelerate * ship.accelFore).toFixed(2)} m/s² ahead`,
                    }),
                    entry("approach", "brake", {
                        scale: percent("its thrust the other way"),
                        absolute: (v, ship) => {
                            const kept = Math.round((1 - v.approach.brake) * 100);
                            const margin = kept > 0 ? `keeps ${kept}% in hand: ` : "";
                            const holding = `${margin}≈ ${(v.approach.brake * ship.brakeHolding).toFixed(2)} m/s² with its guns on`;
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
                    entry("targeting", "escortWeight", {
                        options: [
                            { label: "Never", holds: (v) => !(v.targeting.escortWeight > 0), sets: () => ({ escortWeight: 0 }) },
                            {
                                label: "Yes",
                                holds: () => true,
                                // Kept where it already escorts, so a mixed selection in a battle keeps each ship's.
                                sets: (v) => ({
                                    escortWeight: v.targeting.escortWeight > 0 ? v.targeting.escortWeight : ESCORT_WEIGHT_START,
                                }),
                                box: true,
                                boxLabel: "how keen",
                            },
                        ],
                    }),
                    entry("approach", "escortMinRadii", {
                        shown: escorts,
                        scale: () => ({ factor: 100, unit: "% of its own size", suffix: "%", digits: 0, step: 10 }),
                        absolute: (v, ship) =>
                            v.approach.escortMinRadii > 0
                                ? `friends of ${metres(v.approach.escortMinRadii * ship.radius)} radius or more`
                                : "friends of any size",
                    }),
                    entry("approach", "escortCrowding", { shown: escorts, evolutionOnly: true }),
                    entry("approach", "escortRadii", {
                        shown: escorts,
                        derived: (v, ship) => {
                            if (ship === null || !(ship.radius > 0)) return null;
                            return {
                                label: "keeps within",
                                unit: "m of its charge's skin",
                                suffix: " m",
                                digits: 0,
                                step: 10,
                                value: escortAt(v, ship),
                                fields: ["escortRadii", "escort"],
                                // The cap goes with it, as the same share of its reach, as a standoff's does.
                                sets: (shown) => {
                                    // The inside edge is a share of this, so it is rescaled to keep its metres, up to this.
                                    const was = escortAt(v, ship);
                                    const inner =
                                        shown > 0 && v.approach.escortInner > 0
                                            ? { escortInner: Math.min(1, (v.approach.escortInner * was) / shown) }
                                            : {};
                                    const cap = ship.reach > 0 ? { escort: shown / ship.reach } : {};
                                    return { escortRadii: shown / ship.radius, ...cap, ...inner };
                                },
                            };
                        },
                        absolute: (v, ship) =>
                            ship.reach > 0
                                ? `of a charge its own size: nearer a smaller one, and at most ${Math.round(v.approach.escort * 100)}% of its reach off a bigger one`
                                : "of a charge its own size: nearer a smaller one, further off a bigger one",
                    }),
                    entry("approach", "escort", {
                        // Where the ship is known, the distance it keeps within says this for it.
                        shown: (v, ship) => escorts(v) && ship == null,
                    }),
                    entry("approach", "escortInner", {
                        shown: escorts,
                        // A share of the way out to where it keeps within, which is what the sim stores.
                        scale: inMetres("m from its charge's skin", escortAt),
                        absolute: (v) => (v.approach.escortInner > 0 ? null : "no inside edge: as close as keeping clear lets it"),
                    }),
                    entry("approach", "guardRange", {
                        shown: escorts,
                        // The sim screens within this beyond its station, from the charge's centre.
                        scale: inMetres("m beyond where it keeps station", (_v, ship) => ship.reach),
                        absolute: (v, ship) =>
                            ship.reach > 0
                                ? `an enemy within ≈ ${metres(v.approach.guardRange * ship.reach + escortAt(v, ship) + ship.radius)} of its charge's skin`
                                : "always screens: it has no guns",
                    }),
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
                    entry("approach", "ramArmed", {
                        scale: percent("main guns working"),
                        absolute: (v, ship) => {
                            if (!rams(v) || !(v.approach.ramArmed > 0 && v.approach.ramArmed < 1) || ship.guns === 0) return null;
                            const working = Math.floor(v.approach.ramArmed * ship.guns + 1e-9);
                            const guns = ship.guns === 1 ? "1 gun" : `${ship.guns} guns`;
                            return working === 0 ? `only once none of its ${guns} works` : `with ${working} of ${guns} working, or fewer`;
                        },
                        options: [
                            { label: "Never", holds: (v) => !rams(v), sets: () => ({ ramRadii: 0 }) },
                            { label: "When disarmed", holds: (v) => v.approach.ramArmed === 0, sets: (v) => ramming(v, 0) },
                            {
                                label: "Partly disarmed",
                                holds: (v) => v.approach.ramArmed < 1,
                                sets: (v) => ramming(v, 0.5),
                                box: true,
                            },
                            { label: "Always", holds: () => true, sets: (v) => ramming(v, 1) },
                        ],
                    }),
                    entry("approach", "ramRadii", {
                        shown: rams,
                        scale: inMetres("m from its target's skin", (v, ship) => ramRadius(v, ship)),
                        absolute: (v, ship) =>
                            `measured against a target of ≈ ${tonnes(ship.mass * (v.targeting.ramMass > 0 ? v.targeting.ramMass : v.targeting.preferredMass))}`,
                    }),
                    entry("targeting", "ramMass", {
                        shown: rams,
                        absolute: (v, ship) =>
                            v.targeting.ramMass > 0 ? `≈ ${tonnes(ship.mass * v.targeting.ramMass)}` : "the size it always wants",
                    }),
                    entry("approach", "ramCommit", { evolutionOnly: true }),
                    entry("approach", "ramSelectiveFuel", { evolutionOnly: true }),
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
                    entry("approach", "fleeArmed", {
                        scale: percent("main guns working"),
                        options: [
                            { label: "Never", holds: (v) => v.approach.fleeArmed < 0, sets: () => ({ fleeArmed: -1 }) },
                            { label: "When disarmed", holds: (v) => v.approach.fleeArmed === 0, sets: () => ({ fleeArmed: 0 }) },
                            {
                                label: "Partly disarmed",
                                holds: (v) => v.approach.fleeArmed < 1,
                                sets: () => ({ fleeArmed: 0.5 }),
                                box: true,
                            },
                            { label: "Always", holds: () => true, sets: () => ({ fleeArmed: 1 }) },
                        ],
                        absolute: (v, ship) => {
                            if (!flees(v, ship)) return null;
                            if (ship.guns === 0) return "it has no guns";
                            if (!(v.approach.fleeArmed > 0 && v.approach.fleeArmed < 1)) return null;
                            const working = Math.floor(v.approach.fleeArmed * ship.guns + 1e-9);
                            const guns = ship.guns === 1 ? "1 gun" : `${ship.guns} guns`;
                            return working === 0 ? `once none of its ${guns} works` : `with ${working} of ${guns} working, or fewer`;
                        },
                    }),
                    entry("approach", "fleeMargin", {
                        shown: flees,
                        absolute: (v) => `clear at ${v.approach.fleeMargin} times an enemy's reach`,
                    }),
                    entry("approach", "aimedWeight", { shown: flees }),
                    entry("approach", "hideRange", {
                        shown: flees,
                        absolute: (v, ship) =>
                            v.approach.hideRange > 0
                                ? `cover with its edge within ${metres(v.approach.hideRange * ship.radius)}`
                                : "never hides",
                    }),
                    entry("approach", "hideSize", {
                        shown: (v, ship) => flees(v, ship) && v.approach.hideRange > 0,
                        absolute: (v, ship) => `a radius of at least ${metres(v.approach.hideSize * ship.radius)}`,
                    }),
                ],
            },
        ],
    },
    {
        title: "Refuelling, rearming and repair",
        note: (ship) => {
            if (ship === null) return null;
            const friend =
                ship.fighter === true
                    ? lands(ship)
                        ? "It lands on a friend's pad to refuel, recharge, rearm and be mended."
                        : "It can't refuel, rearm or be mended: a fighter needs landing gear on its core to land on a friend's pad."
                    : ship.ports !== 0
                      ? "It docks at a friend's port to refuel."
                      : "It can't be refuelled by a friend: that takes a docking port.";
            return clawed(ship) ? `${friend} With its claw it scavenges from wrecks and rocks.` : friend;
        },
        groups: [
            {
                title: "When it goes",
                entries: [
                    entry("approach", "refuelBelow", {
                        shown: (_v, ship) => has(ship, docks),
                        scale: percent("a full tank"),
                        absolute: (v) => (v.approach.refuelBelow > 0 ? null : "never"),
                    }),
                    entry("approach", "rechargeBelow", {
                        shown: (_v, ship) => has(ship, lands),
                        scale: percent("full batteries"),
                        absolute: (v) => (v.approach.rechargeBelow > 0 ? null : "never"),
                    }),
                    entry("approach", "rearmBelow", {
                        shown: (_v, ship) => has(ship, lands),
                        scale: percent("full holds"),
                        absolute: (v) =>
                            v.approach.rearmBelow < 0 ? "never" : v.approach.rearmBelow > 0 ? null : "once it cannot load a round",
                    }),
                    entry("approach", "repairBelow", {
                        shown: (_v, ship) => has(ship, lands),
                        scale: percent("whole"),
                        absolute: (v) => (v.approach.repairBelow > 0 ? null : "never"),
                    }),
                    entry("approach", "repairArmed", {
                        shown: (_v, ship) => has(ship, (s) => lands(s) && armed(s)),
                        scale: percent("main guns working"),
                        absolute: (v) =>
                            v.approach.repairArmed < 0 ? "never" : v.approach.repairArmed > 0 ? null : "once none of its main guns works",
                    }),
                    entry("approach", "scavengeFuelBelow", {
                        shown: (_v, ship) => has(ship, clawed),
                        scale: percent("a full tank"),
                        absolute: (v) => (v.approach.scavengeFuelBelow > 0 ? null : "never"),
                    }),
                    entry("approach", "scavengeMetalBelow", {
                        shown: (_v, ship) => has(ship, mines),
                        scale: percent("full holds"),
                        absolute: (v) => (v.approach.scavengeMetalBelow > 0 ? null : "never"),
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
                ],
            },
            {
                title: "Leaving",
                entries: [
                    entry("approach", "launchFuel", { scale: percent("a full tank") }),
                    entry("approach", "launchMetal", { scale: percent("full holds") }),
                    entry("approach", "launchCharge", { scale: percent("full batteries") }),
                    entry("approach", "sortieRange", {
                        shown: (_v, ship) => has(ship, (s) => s.fighter !== false),
                        absolute: (v, ship) =>
                            ship.reach > 0 ? `leaves a pad for a target within ${metres(v.approach.sortieRange * ship.reach)}` : null,
                    }),
                ],
            },
            {
                title: "Scavenging",
                entries: [
                    entry("approach", "fuelPerMetal", {
                        shown: (v, ship) => v.approach.scavengeMetalBelow > 0 && has(ship, mines),
                        absolute: (v) => `${v.approach.fuelPerMetal} kg of fuel for a kilogram of metal`,
                    }),
                    ...(["scavengeDanger", "rockWeight", "claimSpacing", "clawSpeed", "tripWeight"] as const).map((field) =>
                        entry("approach", field, { shown: scavenges }),
                    ),
                    entry("approach", "stripPriority", { shown: (_v, ship) => has(ship, mines) }),
                ],
            },
            {
                title: "What it keeps and gives",
                entries: [
                    entry("approach", "fuelReserve", { shown: (_v, ship) => has(ship, gives), scale: percent("a full tank") }),
                    entry("approach", "metalReserve", { shown: (_v, ship) => has(ship, gives), scale: percent("full holds") }),
                    entry("approach", "chargeReserve", { shown: (_v, ship) => has(ship, gives), scale: percent("full batteries") }),
                    entry("approach", "deliverFuelAbove", {
                        shown: (_v, ship) => has(ship, (s) => s.ports !== 0),
                        scale: percent("a full tank"),
                        absolute: (v) => (v.approach.deliverFuelAbove > 0 ? "what it holds over that, to a friend's port" : "never"),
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
                        scale: inMetres("m between hulls, beside its own size", (_v, ship) => 2 * ship.radius),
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
                numbers.push({ key, label: entry.name ?? entry.label, hint: entry.hint });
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
    const row = ROW_OF.get(field);
    return row?.name ?? row?.label ?? key;
}
