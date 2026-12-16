import {
    compileBlueprint,
    expandFleet,
    Rng,
    type Ships,
    DAMAGE_ENERGY_PER_KG,
    math,
    NEUTRAL_TEAM,
    WAYPOINT_REACH,
    type Blueprint,
    type Fleet,
    type ShipDesign,
    type WellSpec,
    type MapSettings,
    schedule,
    middleRock,
    type Yard,
    stowedRecord,
    recordFights,
} from "../sim/index.js";
import { addCapability, EFFECTS, workingShare } from "./capability.js";
import { makeBattle } from "../scenarios/battle.js";
import { Activity, QUIET_TIME } from "../scenarios/decision.js";
import type { Battle } from "../scenarios/types.js";
import { withFleetFighters } from "../sim/fleetHangar.js";

/**
 * One match: a handful of designs put in an arena together, and what each of
 * them is worth when it is over.
 *
 * **One match scores all three things.** Surviving, doing damage, and holding
 * a point on the field are accrued in the same battle rather than in separate
 * kinds of match, because the trade between them is the interesting part — a
 * ship that breaks off to hold the middle is not shooting while it does, and
 * one that stands off to shoot is not holding anything. Scoring them in
 * separate matches would measure all three and never the choice.
 *
 * **Every entrant is its own side, unless it is given one.** A match is a
 * free-for-all by default, so what a design is being scored against is the
 * rest of its generation rather than a fixed opponent, and no entrant has a
 * friend to hide behind. Co-evolution gives each entrant its lineage as a
 * side: the entrants on one side are allies, start together, and are scored
 * only for what they do to the other side.
 *
 * **An entrant is a ship or a fleet.** A fleet stands where a ship would, in
 * its own frame, and is scored as one thing: each of its ships counts for its
 * share of what the fleet's hulls can absorb, so a lone ship is a fleet of one
 * scored exactly as it always was.
 */

/** What a match is fought between. */
export type Entrant = Blueprint | Fleet;

export function isFleet(entrant: Entrant): entrant is Fleet {
    return "designs" in entrant;
}

/**
 * The thing worth being near, and how far away stops being worth anything.
 *
 * **It is an object, not a coordinate.** A marker hull on `NEUTRAL_TEAM` that
 * nothing can hurt and nothing will shoot at, spawned where the goal is and
 * scored against wherever it has got to since. Three things follow from that
 * which a coordinate could not give: a ship can be *told* to go to it, since
 * every order in this game is relative to an object (DESIGN.md §2); it is
 * solid, so it can be hidden behind and run into; and it has mass, so shoving
 * it away from an opponent is a thing a ship can decide to do.
 *
 * Nothing can hurt it because an objective that can be destroyed stops being
 * an objective, and a doctrine that has learnt to ignore a wreck would learn
 * to ignore this too.
 *
 * **It can be a ghost instead** (`solid: false`): still there to be flown to
 * and scored against, but nothing collides with it, it shields nothing behind
 * it, and nothing moves it — so ships either side of it can still shoot at
 * each other across it.
 */
export interface GoalSpec {
    readonly x: number;
    readonly y: number;
    /**
     * The distance at which the goal is worth half of what it is worth at the
     * goal itself, metres. It is worth something at *every* distance.
     *
     * **There is no range beyond which the goal stops counting.** A ramp that
     * falls to nothing at some distance leaves everything past it flat, and a
     * flat region is a region selection cannot see across: a hull that has
     * evolved an engine too feeble to cross it scores exactly what a hull with
     * no engine at all scores, so the first step towards moving is worth
     * nothing and is never taken. Falling away for ever instead means any
     * closing at all is an improvement, however small, which is what lets a
     * half-metre engine be an advantage rather than a rounding error.
     *
     * The price is a gentler slope near the goal than a ramp would give — half
     * the weight is spent on the first `scale` metres and the rest is spread
     * over the whole field — and that is the right way round for a search that
     * has to start from nothing.
     */
    readonly scale: number;
    /** How big the marker is, metres square. Its mass follows from its size. */
    readonly size: number;
    /** False for a marker nothing can meet or move. Solid when left out. */
    readonly solid?: boolean;
    /**
     * How close counts as being at it, metres from the marker's skin to the
     * ship's; `GOAL_REACH` when left out.
     */
    readonly reach?: number;
    /**
     * Seconds a ship must stay within `reach` of a goal, without leaving, for it
     * to count as reached, which sends the ship on to the next; none when left out.
     */
    readonly linger?: number;
    /** `linger` for the last goal of the course: a station to be held. `linger` when left out. */
    readonly finalLinger?: number;
}

/**
 * How a match's course is drawn, afresh for every match from its seed, so a
 * run breeds for courses of a kind rather than one course. The first goal is
 * `goal`, where every entrant starts the same distance from; each next is a
 * leg on from the one before, turned from the leg before it. Every goal is
 * otherwise as `goal` is.
 */
export interface CourseSpec {
    /** How many goals in all, `goal` included. One is `goal` alone. */
    readonly goals: number;
    /** How long each leg is, metres, drawn evenly `legSpread` either side. */
    readonly leg: number;
    readonly legSpread: number;
    /**
     * How far each leg turns from the one before, degrees, left or right as
     * drawn: 0 straight on, 180 straight back. Drawn evenly `turnSpread`
     * either side, so 90 ± 90 is any turn at all.
     */
    readonly turn: number;
    readonly turnSpread: number;
}

export const DEFAULT_COURSE: CourseSpec = { goals: 1, leg: 800, legSpread: 200, turn: 90, turnSpread: 90 };

/** How close a ship must come to a goal to have reached it, metres skin to skin, where the goal does not say. */
export const GOAL_REACH = WAYPOINT_REACH;

/** Of a leg's worth, how much is for how early it was reached; the rest is for getting there at all. */
const SPEED_SHARE = 0.1;

/**
 * What each part of a score is worth, once each is expressed as a fraction of
 * the most that part could be.
 *
 * Every component is scaled to run from nothing to one before it is weighted —
 * a whole match survived, a match spent sitting on the goal, the whole of the
 * opposition destroyed — so a weight says what that outcome is worth against
 * the others rather than what a joule is worth, and the same weights mean the
 * same thing whatever size of ship is fighting or how long the match runs.
 */
export interface ScoreWeights {
    readonly survival: number;
    readonly functional: number;
    readonly damage: number;
    readonly disabling: number;
    readonly race: number;
}

/** The parts of a score, in the order they are listed. */
export const SCORE_PARTS = ["survival", "functional", "damage", "disabling", "race"] as const;

export interface MatchConfig {
    readonly seed: number;
    readonly dt: number;
    /** How long a match may last before it is called a draw, seconds. */
    readonly duration: number;
    /**
     * How far from the middle the entrants start, metres.
     *
     * Small enough that a match is a fight. Four of the shipped corvettes put a
     * kilometre apart never finish each other off however long they are given —
     * they settle at the standoff their doctrine asks for and plink — so the
     * arena decides whether a match discriminates at all, and one that always
     * ends in four survivors has measured nothing. At five hundred metres the
     * same four are decided every time, with survival running the whole way
     * from a sixth of the match to all of it.
     *
     * It is a distance rather than a multiple of what the entrants can shoot,
     * which is the wrong shape and is deliberately not fixed yet — see
     * ROADMAP.md §12. Widened, never narrowed, where fleets would start on top
     * of each other or the goal.
     */
    readonly radius: number;
    /**
     * The point worth holding, or null for a match that is only a fight.
     *
     * At the middle of the ring by default, which is the one position every
     * entrant starts the same distance from — an objective off to one side
     * would hand the match to whoever drew the nearest slot. What is scored is
     * progress from where a craft started, so one that never moves scores
     * nothing, as every other craft that never moves does — what selection sees
     * is which of them closed, and by how much.
     */
    readonly goal: GoalSpec | null;
    /**
     * The goals to reach after `goal`, in order: a course, drawn for each
     * match. Each ship is told to make for the next once it reaches the one
     * before, and the match ends once every ship still flown has reached the
     * last. `goal` alone where left out, and ignored without a `goal`.
     */
    readonly course?: CourseSpec;
    readonly weights: ScoreWeights;
    readonly wells: readonly WellSpec[];
    /**
     * How far a craft's starting heading may be turned from facing the middle,
     * radians. Zero points every entrant inwards; `PI` is any heading at all.
     *
     * **A heading nobody chose is what asks a design to be able to turn.** Start
     * every craft already pointing where it wants to go and nothing is ever
     * asked of a hull but to go forwards: a design with no way to turn is never
     * found out, and one that can turn is never rewarded for it. Scattered, the
     * first thing every craft must do is come round — so the pilot asks for
     * torque, and an engine that can supply some is worth firing where one
     * bolted to a hull that is already aimed would never be.
     *
     * Measured on three hundred generations bred from a bare core against the
     * goal and nothing else: pointed inwards, a population reaches 0.68 and
     * stops; scattered, it is slower to start and then passes it, reaching 0.85
     * and still climbing. What it breeds is different in kind, too. Pointed
     * inwards it accumulates guns it never fires, because nothing charges it for
     * the mass; scattered, every kilogram is one it has to swing round before it
     * can go anywhere, and what comes out is lean — three engines, three cores
     * and a little structure, against a nine-gun lump that scored worse.
     */
    readonly scatter: number;
    /**
     * Each entrant's speed towards the middle at the start, m/s, and to its
     * left across that line — the same two a custom battle is set up with.
     * Along the bearing from the ring rather than the craft's own heading, so
     * `scatter` turns where a craft points and not where it is going.
     *
     * Zero starts everything at rest. Closing is a free start on `race`,
     * though every entrant gets the same one; what it asks of a design is
     * what a custom battle's does: to fight, or stop, while already on the move.
     */
    readonly closingSpeed: number;
    readonly crossingSpeed: number;
    /**
     * What builds each side's ships before the match (`schedule`), by side: an
     * entrant's team, or the entrant where there are none; the first for any
     * side not given. Ready for anything where there are none.
     */
    readonly yards?: readonly Yard[];
    /**
     * How far each match's `radius`, `closingSpeed` and `crossingSpeed` may be
     * drawn either side of the figure set, evenly; zero holds it exactly.
     *
     * DESIGN.md §7's distribution rather than a point: a run fought at one range
     * and one closing speed breeds for that range and that speed. Drawn once a
     * match, from its seed, so every entrant in it meets the same arena, and from
     * a generator of its own, so a run with none is the run it always was.
     */
    readonly radiusSpread: number;
    readonly closingSpread: number;
    readonly crossingSpread: number;
    /**
     * Seconds a side may go without firing, landing a hit, building or closing
     * on an enemy before it counts as quiet; once every side is, the match is
     * over. Zero means `QUIET_TIME`.
     */
    readonly quietLimit: number;
    /**
     * Asteroids to fight among, drawn from each match's own seed, so a run
     * breeds for fields of them rather than one layout. Left out, there are none.
     */
    readonly map?: MapSettings;
}

export const DEFAULT_MATCH: MatchConfig = {
    seed: 1,
    dt: 1 / 60,
    duration: 120,
    radius: 500,
    goal: { x: 0, y: 0, scale: 500, size: 12 },
    weights: { survival: 1, functional: 1, damage: 1, disabling: 1, race: 1 },
    wells: [],
    scatter: math.PI,
    closingSpeed: 0,
    crossingSpeed: 0,
    radiusSpread: 0,
    closingSpread: 0,
    crossingSpread: 0,
    quietLimit: 0,
};

/** The smallest arena a spread may draw, metres, as the page allows. */
const SMALLEST_ARENA = 10;

/** One match's arena and starting speeds, drawn from the spreads about the figures set. */
export function drawnMatch(settings: MatchConfig): MatchConfig {
    const { radiusSpread, closingSpread, crossingSpread } = settings;
    if (!(radiusSpread > 0) && !(closingSpread > 0) && !(crossingSpread > 0)) return settings;
    const draw = new Rng(settings.seed ^ 0x5b4ead);
    // Always all three, in this order, so that widening one spread does not move
    // the draws for the others.
    const radius = settings.radius + max0(radiusSpread) * draw.nextRange(-1, 1);
    const closing = settings.closingSpeed + max0(closingSpread) * draw.nextRange(-1, 1);
    const crossing = settings.crossingSpeed + max0(crossingSpread) * draw.nextRange(-1, 1);
    return {
        ...settings,
        radius: math.max(SMALLEST_ARENA, radius),
        closingSpeed: closing,
        crossingSpeed: crossing,
    };
}

function max0(value: number): number {
    return value > 0 ? value : 0;
}

/** What one entrant did, each part scaled so that one is as good as it gets. */
export interface Score {
    /**
     * What the entrant's hulls could still absorb, as a share of what they
     * started with, averaged over the match. A ship whose cores are out counts
     * for nothing, and a piece shot off is lost; being hurt later costs less than
     * being hurt sooner. More ships do not score more: it is one fraction per fleet.
     */
    readonly survival: number;
    /**
     * What the entrant can still do — thrust, firepower, control — as a share
     * of what it started with, each effect alike, averaged over the match.
     * Armour counts here only for what it keeps working.
     */
    readonly functional: number;
    /** Fraction of the opposition destroyed, by what its hulls could absorb. */
    readonly damage: number;
    /** Fraction of the opposition's `functional` share this entrant took away. */
    readonly disabling: number;
    /**
     * How far round the course the entrant's furthest ship got, from nothing to
     * one: each goal reached is worth more than any progress towards one not
     * reached, and reaching it sooner a little more. Zero for a design that
     * stayed where it was put.
     */
    readonly race: number;
    /** The parts, weighted and added. */
    readonly total: number;
    /** Seconds it lasted, for reading a result rather than for scoring one. */
    readonly lifetime: number;
    /** What it took, as a fraction of what its own hull could absorb. */
    readonly taken: number;
}

/** Why a match stopped: won, nobody left, every side quiet with nobody having won, every ship round the course, or the clock. */
export type Ending = "decided" | "annihilated" | "quiet" | "finished" | "timeout";

export interface MatchResult {
    readonly seed: number;
    /** Seconds simulated. */
    readonly elapsed: number;
    readonly steps: number;
    readonly ending: Ending;
    /** Which entrants, by index, were still fighting when it was decided; empty unless it was. */
    readonly winners: readonly number[];
    /** One per entrant, in the order they were given. */
    readonly scores: readonly Score[];
}

/**
 * What a hull can absorb before every module on it is spent, joules.
 *
 * Damage is scored as a fraction of this rather than in joules, so that
 * wrecking a fighter and scratching a capital are not the same number, and so
 * that a weight means something a person can reason about.
 */
export function hullCapacity(design: ShipDesign): number {
    let total = 0;
    for (const module of design.modules) total += module.stats.hitPoints * DAMAGE_ENERGY_PER_KG;
    return total;
}

/** How wide round the ring each side's entrants are spread, radians. */
const SIDE_SPREAD = math.QUARTER_PI;

/**
 * Each entrant's bearing from the middle. Evenly round the ring in a
 * free-for-all; with sides, each side is spread `SIDE_SPREAD` across its own
 * part of the ring, the first side on the left and the second on the right.
 */
function bearings(teams: readonly number[] | null, count: number): number[] {
    if (teams === null) return Array.from({ length: count }, (_, i) => (math.TAU * i) / count);
    const sides = math.max(...teams) + 1;
    const size = new Array<number>(sides).fill(0);
    for (const team of teams) size[team]!++;
    const seen = new Array<number>(sides).fill(0);
    return teams.map((team) => {
        const centre = math.PI + (math.TAU * team) / sides;
        const n = size[team]!;
        const j = seen[team]!++;
        return n === 1 ? centre : centre + SIDE_SPREAD * (j / (n - 1) - 0.5);
    });
}

/**
 * The ring's radius: the one asked for, or as far out as keeps fleets clear of
 * each other and of the goal at the start. Lone ships never need it widened.
 * `halfGap` is half the angle between the two closest entrants.
 */
function ringRadius(
    placed: readonly (readonly { x: number; y: number; design: ShipDesign }[])[],
    halfGap: number,
    settings: MatchConfig,
): number {
    let first = 0;
    let second = 0;
    for (const ships of placed) {
        let reach = 0;
        for (const ship of ships) reach = math.max(reach, math.length(ship.x, ship.y) + ship.design.radius);
        if (reach > first) {
            second = first;
            first = reach;
        } else if (reach > second) second = reach;
    }
    let radius = settings.radius;
    if (placed.length > 1) radius = math.max(radius, (first + second) / (2 * math.sin(halfGap)));
    if (settings.goal !== null) radius = math.max(radius, first + settings.goal.size);
    // Clear of a rock in the middle, where the map puts one.
    const rock = middleRock(settings.map, settings.seed);
    if (rock !== null) radius = math.max(radius, first + rock.radius + math.length(rock.x, rock.y));
    return radius;
}

/**
 * What a match is made from, as plain data: what a worker that bred a run's
 * opening hands back, for the page to build the match itself.
 */
export interface MatchPlan {
    readonly entrants: readonly Entrant[];
    readonly config: Partial<MatchConfig>;
    readonly teams?: readonly number[];
}

/** The match a plan describes. */
export function planned(plan: MatchPlan): Match {
    return new Match(plan.entrants, plan.config, plan.teams);
}

/**
 * A match in progress: the battle it is, and the tally being kept of it.
 *
 * **Built rather than run, so that the same match can be watched.** A headless
 * runner fights it flat out and reads the score; a viewer steps it a frame at a
 * time and draws it. Both drive this one object, so what is watched is the
 * match that was scored rather than a second one assembled to look like it —
 * which, everything here being decided by the seed, is the whole of what makes
 * a replay worth anything.
 */
export class Match {
    /** Every ship the entrants put on the field, and which entrant each belongs to. */
    readonly battle: Battle & { slots: number[]; owners: number[]; marker: number; markers: number[] };
    private readonly settings: MatchConfig;
    /** Per entrant: what its hulls could absorb between them. */
    private readonly capacities: number[];
    private readonly count: number;
    /** Each entrant's side, or null when each is its own. */
    private readonly teams: readonly number[] | null;
    /** How many sides there are. */
    private readonly sideCount: number;
    private readonly fightingSide: Uint8Array;
    private readonly survival: Float64Array;
    /** The course: `goal`, then `course`. */
    private readonly goals: readonly GoalSpec[];
    /**
     * Per ship: the goal it is making for, its nearness to it when it set out,
     * its best progress towards it, its early reaching so far, and how long it
     * has been at it.
     */
    private readonly leg: Int32Array;
    private readonly from: Float64Array;
    private readonly toward: Float64Array;
    private readonly early: Float64Array;
    private readonly stay: Float64Array;
    /** Per entrant: its furthest ship's `wayRound`. */
    private readonly race: Float64Array;
    private readonly lifetime: Float64Array;
    private readonly dealt: Float64Array[];
    /** Per entrant, by effect: what it could do at the start, and this step. */
    private readonly startCapability: Float64Array;
    private readonly capability: Float64Array;
    /** Per entrant: its `functional` share last step, and summed over the match. */
    private readonly working: Float64Array;
    private readonly functional: Float64Array;
    /** Per ship: what its hull could absorb last step. */
    private readonly hull: Float64Array;
    private readonly hullAtStart: Float64Array;
    /** Per entrant this step: joules its hulls lost, and joules each attacker put in, by attacker * count + victim. */
    private readonly lost: Float64Array;
    /** Per ship: its design as last seen, which a hull coming apart replaces. */
    private readonly shapes: ShipDesign[];
    /** Per ship this step: hull it lost coming apart, and joules other entrants' hits put into it. */
    private readonly parted: Float64Array;
    private readonly received: Float64Array;
    private readonly delivered: Float64Array;
    /** Per attacker, by victim: share of the victim's function taken away. */
    private readonly disabled: Float64Array[];
    /** Which entrants still have a ship under command this step. */
    private readonly fightingNow: Uint8Array;
    /** Which sides still have a ship under control this step, whether or not it can fight. */
    private readonly commandedSide: Uint8Array;
    private readonly entrantOf = new Map<number, number>();
    /** Each fielded ship's slot, for those alive this step. */
    private readonly slotOf = new Map<number, number>();
    /** Craft built during the match, by the entrant whose carrier built it, fixed once seen. */
    private readonly builtFor = new Map<number, number>();
    private readonly total: number;
    private measured = false;
    private step = 0;
    private ending: Ending = "timeout";
    private winners: number[] = [];
    /** Whether it is over, which nothing after undoes, though it may play on for the goal. */
    private settled = false;
    /** Who is still at it, with more than one side. */
    private readonly activity: Activity | null;
    /** The side last active on its own, or -1. */
    private alone = -1;

    /**
     * `teams` gives each entrant its side, numbered from zero; left out, every
     * entrant is its own. `invulnerable` lists entrants whose ships nothing can
     * hurt, for a drill.
     */
    constructor(
        entrants: readonly Entrant[],
        config?: Partial<MatchConfig>,
        teams?: readonly number[] | null,
        invulnerable: readonly number[] = [],
    ) {
        const settings: MatchConfig = drawnMatch({ ...DEFAULT_MATCH, ...config });
        this.settings = settings;
        const sided = teams === undefined || teams === null ? null : teams;
        if (sided !== null && sided.length !== entrants.length) throw new Error("a match needs a side for every entrant");
        this.teams = sided;
        // Each entrant's ships in its own frame, with their designs compiled once.
        const placed = entrants.map((entrant) => {
            if (!isFleet(entrant)) return [{ x: 0, y: 0, angle: 0, design: compileBlueprint(entrant) }];
            const compiled = new Map<string, ShipDesign>();
            for (const [name, blueprint] of Object.entries(entrant.designs))
                compiled.set(name, compileBlueprint(withFleetFighters(blueprint, entrant.designs)));
            return expandFleet(entrant).map((ship) => ({ x: ship.x, y: ship.y, angle: ship.angle, design: compiled.get(ship.design)! }));
        });
        this.capacities = placed.map((ships) => ships.reduce((sum, ship) => sum + hullCapacity(ship.design), 0));
        const yards = settings.yards;
        const readies = placed.map((ships, i) => {
            const yard = yards === undefined || yards.length === 0 ? undefined : (yards[sided === null ? i : sided[i]!] ?? yards[0]!);
            return yard === undefined
                ? null
                : schedule(
                      ships.map((ship) => ship.design),
                      yard,
                  );
        });
        const count = entrants.length;
        this.count = count;
        this.sideCount = sided === null ? count : new Set(sided).size;
        this.fightingSide = new Uint8Array(sided === null ? 0 : math.max(0, ...sided) + 1);
        const bearing = bearings(sided, count);
        let halfGap = math.PI / math.max(1, count);
        if (sided !== null) {
            for (let i = 0; i < count; i++) {
                for (let j = i + 1; j < count; j++) halfGap = math.min(halfGap, math.abs(math.angleDelta(bearing[i]!, bearing[j]!)) / 2);
            }
        }
        const ring = ringRadius(placed, halfGap, settings);
        this.total = math.round(settings.duration / settings.dt);
        // Its time cap is the match's own clock, and with one side it can never decide.
        const sides = sided === null ? count : this.fightingSide.length;
        this.commandedSide = new Uint8Array(sides);
        const quiet = settings.quietLimit > 0 ? settings.quietLimit : QUIET_TIME;
        this.activity = this.sideCount > 1 ? new Activity(sides, Infinity, quiet, true) : null;

        this.goals = courseOf(settings);
        this.battle = makeBattle(
            {
                seed: settings.seed,
                dt: settings.dt,
                wells: settings.wells,
                ...(settings.map === undefined ? {} : { map: settings.map }),
                projectiles: 1024,
                beams: 256,
            },
            (ships, world) => {
                // Its own generator rather than the world's, so that scattering the
                // headings does not shift every other draw a match makes and make two
                // runs incomparable for a reason that has nothing to do with the ships.
                //
                // **One draw for the whole match, not one each.** A heading nobody chose
                // is meant to ask every design the same question; drawn separately it
                // asks each of them a different one, and hands whoever drew the kindest
                // start a lead that has nothing to do with how it was built. The ring is
                // laid out so that every entrant is the same distance from every other
                // and from the goal — turning them all by one angle keeps that, and
                // turning them each by their own throws it away.
                const scatter = new Rng(settings.seed ^ 0x5ca77e4);
                const turned = scatter.nextRange(-settings.scatter, settings.scatter);
                const slots: number[] = [];
                const owners: number[] = [];
                const markers = this.goals.map((goal) =>
                    ships.spawn(world, {
                        design: compileBlueprint(markerHull(goal.size)),
                        x: goal.x,
                        y: goal.y,
                        team: NEUTRAL_TEAM,
                        invulnerable: true,
                        ghost: goal.solid === false,
                    }),
                );
                const marker = markers[0] ?? -1;
                // Taking turns between entrants, so no side is always first to act.
                const longest = placed.reduce((most, list) => math.max(most, list.length), 0);
                for (let k = 0; k < longest; k++) {
                    for (let i = 0; i < count; i++) {
                        const ship = placed[i]![k];
                        if (ship === undefined) continue;
                        // Round a ring, every entrant the same distance from the goal, so a
                        // slot is worth what any other is.
                        const out = bearing[i]!;
                        const ox = math.cos(out) * ring;
                        const oy = math.sin(out) * ring;
                        const heading = out + math.PI + turned;
                        // A lone ship stands exactly where the entrant does.
                        const alone = ship.x === 0 && ship.y === 0;
                        const c = math.cos(heading);
                        const s = math.sin(heading);
                        // Inwards is the opposite of the bearing out to the slot.
                        const inX = -math.cos(out);
                        const inY = -math.sin(out);
                        const vx = settings.closingSpeed * inX - settings.crossingSpeed * inY;
                        const vy = settings.closingSpeed * inY + settings.crossingSpeed * inX;
                        slots.push(
                            ships.spawn(world, {
                                design: ship.design,
                                x: alone ? ox : ox + ship.x * c - ship.y * s,
                                y: alone ? oy : oy + ship.x * s + ship.y * c,
                                angle: ship.angle === 0 ? heading : heading + ship.angle,
                                team: sided === null ? i : sided[i]!,
                                ...(invulnerable.includes(i) ? { invulnerable: true } : {}),
                                ...(readies[i] === null ? {} : { ready: readies[i]![k]! }),
                                ...(vx !== 0 || vy !== 0 ? { vx, vy } : {}),
                            }),
                        );
                        owners.push(i);
                    }
                }
                return { slots, owners, marker, markers };
            },
        );
        // A race is told where it is to, rather than left for escorting to find.
        if (this.battle.marker >= 0 && this.told) {
            // The whole course, one waypoint a goal, each passed on from once reached as it is scored.
            const { ships, markers } = this.battle;
            for (const ship of this.battle.slots) {
                for (let g = 0; g < markers.length; g++) {
                    const goal = this.goals[g]!;
                    ships.pushWaypoint(ship, markers[g]!, undefined, undefined, goal.reach ?? GOAL_REACH, this.lingerOf(g));
                }
            }
        }
        // Each side drawn in the livery of its first entrant. Only drawn.
        Object.assign(this.battle, {
            liveries: Array.from({ length: sides }, (_, side) => entrants[sided === null ? side : sided.indexOf(side)]?.livery),
        });

        // Counted in steps rather than accrued in seconds: a sum of `dt` over two
        // minutes at sixty hertz comes to a shade over the duration it is divided
        // by, and a survival score of 1.0000000000000073 makes a liar of every
        // sentence saying these run from nothing to one.
        const fielded = this.battle.slots.length;
        this.survival = new Float64Array(count);
        this.leg = new Int32Array(fielded);
        this.from = new Float64Array(fielded);
        this.toward = new Float64Array(fielded);
        this.early = new Float64Array(fielded);
        this.stay = new Float64Array(fielded);
        this.race = new Float64Array(count);
        this.lifetime = new Float64Array(count);
        this.fightingNow = new Uint8Array(count);
        this.dealt = [];
        this.disabled = [];
        for (let i = 0; i < count; i++) {
            this.dealt.push(new Float64Array(count));
            this.disabled.push(new Float64Array(count));
        }
        this.startCapability = new Float64Array(count * EFFECTS);
        this.capability = new Float64Array(count * EFFECTS);
        this.hull = new Float64Array(fielded);
        this.hullAtStart = new Float64Array(fielded);
        for (let k = 0; k < fielded; k++) {
            const design = this.battle.ships.currentStructure(this.battle.slots[k]!);
            addCapability(this.startCapability, this.battle.owners[k]! * EFFECTS, design, null, -1);
            this.hull[k] = hullCapacity(design);
            this.hullAtStart[k] = this.hull[k]!;
        }
        this.shapes = this.battle.slots.map((ship) => this.battle.ships.currentStructure(ship));
        this.parted = new Float64Array(fielded);
        this.received = new Float64Array(fielded);
        this.working = new Float64Array(count);
        for (let i = 0; i < count; i++) this.working[i] = workingShare(this.startCapability, this.startCapability, i * EFFECTS);
        this.functional = new Float64Array(count);
        this.lost = new Float64Array(count);
        this.delivered = new Float64Array(count * count);

        // Where everyone began, taken before a single step so that nothing has had
        // a chance to shove anybody: a craft knocked off its mark by a neighbour in
        // the first instant would otherwise be scored from somewhere it never was.
        if (this.goals.length > 0 && this.goals.every((goal) => goal.scale > 0)) {
            for (let k = 0; k < fielded; k++) this.from[k] = this.nearness(k, 0);
            this.measured = true;
        }
    }

    /** How near ship `k` is to goal `g`: one on it, a half at its `scale`, and never quite nothing however far off. */
    private nearness(k: number, g: number): number {
        const goal = this.goals[g]!;
        return goal.scale / (goal.scale + this.gap(k, g));
    }

    /** How far ship `k` is from goal `g`, middle to middle, metres. */
    private gap(k: number, g: number): number {
        const { ships, world } = this.battle;
        const b = world.bodies.indexOf(ships.body(this.battle.slots[k]!));
        const at = world.bodies.indexOf(ships.body(this.battle.markers[g]!));
        return math.length(world.bodies.x[b]! - world.bodies.x[at]!, world.bodies.y[b]! - world.bodies.y[at]!);
    }

    /** How far apart, middle to middle, ship `k` and goal `g` are once it has reached it. */
    private reachOf(k: number, g: number): number {
        const { ships } = this.battle;
        const goal = this.goals[g]!;
        return (goal.reach ?? GOAL_REACH) + ships.designs[this.battle.slots[k]!]!.radius + ships.designs[this.battle.markers[g]!]!.radius;
    }

    /** How long a ship must stay at goal `g` for it to count, seconds. */
    private lingerOf(g: number): number {
        const goal = this.goals[g]!;
        return (g === this.goals.length - 1 ? goal.finalLinger : undefined) ?? goal.linger ?? 0;
    }

    /**
     * Move ship `k` on round the course: past every goal it has reached, telling
     * it to make for the next, and its best progress towards the one it has not.
     */
    private run(k: number): void {
        const legs = this.goals.length;
        // Only this step's time at the goal it was already making for.
        let stepped = this.settings.dt;
        while (this.leg[k]! < legs) {
            const g = this.leg[k]!;
            const reach = this.reachOf(k, g);
            const linger = this.lingerOf(g);
            // Getting there, then staying, half each where it must stay; never quite one.
            let made: number;
            if (this.gap(k, g) > reach) {
                this.stay[k] = 0;
                const goal = this.goals[g]!;
                const edge = goal.scale / (goal.scale + reach);
                const room = edge - this.from[k]!;
                made = room > 0 ? (this.nearness(k, g) - this.from[k]!) / room : 0;
            } else {
                this.stay[k]! += stepped;
                made = 1;
            }
            stepped = 0;
            const stayed = linger > 0 ? math.min(1, this.stay[k]! / linger) : 1;
            if (made < 1 || stayed < 1 - 1e-9) {
                const share = linger > 0 ? (made + stayed) / 2 : made;
                this.toward[k] = math.max(this.toward[k]!, math.min(share, 1 - 1e-9));
                return;
            }
            this.early[k]! += 1 - this.step / this.total;
            this.leg[k] = g + 1;
            this.toward[k] = 0;
            this.stay[k] = 0;
            if (g + 1 < legs) this.from[k] = this.nearness(k, g + 1);
        }
    }

    /**
     * Ship `k`'s way round the course, from nothing to one: goals reached, then
     * the best of its progress towards the next, each less than reaching it,
     * then how early it reached them.
     */
    private wayRound(k: number): number {
        const legs = this.goals.length;
        return (this.leg[k]! + (1 - SPEED_SHARE) * this.toward[k]! + (SPEED_SHARE * this.early[k]!) / legs) / (legs + SPEED_SHARE);
    }

    /** Whether ships are told to make for the goals: where the race counts at all. */
    private get told(): boolean {
        return this.settings.weights.race !== 0;
    }

    /** Whether every ship still flown has reached the last goal. */
    private get finished(): boolean {
        if (!this.measured) return false;
        const ships = this.battle.ships;
        let flown = 0;
        for (let k = 0; k < this.battle.slots.length; k++) {
            const ship = this.battle.slots[k]!;
            if (!ships.isAlive(ship) || !ships.hasControl(ship)) continue;
            flown++;
            if (this.leg[k]! < this.goals.length) return false;
        }
        return flown > 0;
    }

    /**
     * Whether the match is over: by the clock, by nobody being left, or by every
     * side going quiet — unless getting to the goal still counts, since a
     * survivor still has the goal to fly, and scoring it as though it stopped
     * where the fighting left it pays for where it happened to be at that moment.
     */
    get done(): boolean {
        if (this.step >= this.total || this.ending === "annihilated") return true;
        if (this.told && this.finished) return true;
        return this.settled && !(this.measured && this.told);
    }

    /** How far through it is, from nothing to one. */
    get progress(): number {
        return this.total > 0 ? this.step / this.total : 1;
    }

    /** Advance one step of the simulation and score what happened in it. */
    /**
     * The entrant a ship's hits count for: its own, or for a craft a pad or
     * slipway built, the entrant whose carrier built it. Ships are never
     * renumbered, so the answer is kept once found.
     */
    private creditedTo(ship: number): number | undefined {
        const own = this.entrantOf.get(ship) ?? this.builtFor.get(ship);
        if (own !== undefined || ship < 0) return own;
        // Up a chain of carriers, a few deep at most; the carrier counted though it has since died.
        let at = ship;
        for (let depth = 0; depth < 8; depth++) {
            at = this.battle.ships.home[at] ?? -1;
            if (at < 0) return undefined;
            const slot = this.battle.slots.indexOf(at);
            const builder = slot >= 0 ? this.battle.owners[slot] : this.builtFor.get(at);
            if (builder !== undefined) {
                this.builtFor.set(ship, builder);
                return builder;
            }
        }
        return undefined;
    }

    /**
     * Slot `k`'s ship as it is now: a fighter let out of a bay is a new ship,
     * which takes over the slot of the one that went in.
     */
    private follow(k: number): number {
        const ships = this.battle.ships;
        let ship = this.battle.slots[k]!;
        for (let depth = 0; depth < 64 && !ships.isAlive(ship) && (ships.successor[ship] ?? -1) >= 0; depth++)
            ship = ships.successor[ship]!;
        this.battle.slots[k] = ship;
        return ship;
    }

    advance(): void {
        if (this.done) return;
        const { ships, world } = this.battle;
        const severed = this.battle.totalSevered;
        this.battle.step();
        // Pieces came off something: not a refit, weld or regrowth remaking a hull.
        const broke = this.battle.totalSevered > severed;

        this.entrantOf.clear();
        this.slotOf.clear();
        const fightingNow = this.fightingNow;
        fightingNow.fill(0);
        this.commandedSide.fill(0);
        this.capability.fill(0);
        this.lost.fill(0);
        this.parted.fill(0);
        this.received.fill(0);
        for (let k = 0; k < this.battle.slots.length; k++) {
            const ship = this.follow(k);
            const i = this.battle.owners[k]!;
            if (!ships.isAlive(ship)) {
                // Stowed in a bay, it is still in the fight: as it went in, and able to do all its design can.
                // While its carrier could let it out, and it could fight.
                const record = stowedRecord(ships, ship);
                if (record === null || !ships.hasControl(ships.stowedAboard[ship]!) || !recordFights(record)) continue;
                this.commandedSide[this.teams === null ? i : this.teams[i]!] = 1;
                fightingNow[i] = 1;
                this.survival[i]! += this.hull[k]! / this.capacities[i]!;
                addCapability(this.capability, i * EFFECTS, record.design, null, -1);
                this.lifetime[i]! = this.step + 1;
                continue;
            }
            const body = world.bodies.indexOf(ships.body(ship));
            this.entrantOf.set(ship, i);
            this.slotOf.set(ship, k);
            const design = ships.currentStructure(ship);
            // Never more than it started with: a wreck hooked on is carried, not owned.
            const hull = math.min(hullLeft(ships, ship, design, body), this.hullAtStart[k]!);
            // A piece cut off takes its hull with it: settled below, against what hit this ship.
            if (broke && design.modules.length < this.shapes[k]!.modules.length) this.parted[k] = math.max(0, this.hull[k]! - hull);
            else this.lost[i]! += math.max(0, this.hull[k]! - hull);
            this.shapes[k] = design;
            this.hull[k] = hull;
            if (!ships.hasControl(ship)) continue;
            this.commandedSide[this.teams === null ? i : this.teams[i]!] = 1;

            // Nobody is flying a hull whose cores have gone (DESIGN.md §4), and it
            // scores nothing more for being wreckage that has not been finished off.
            // A hulk still scores for surviving, but has stopped fighting: guns
            // mission-kill (§3), and most of a fleet cannot reach a core at all.
            if (!ships.isDisabled(ship)) fightingNow[i] = 1;
            this.survival[i]! += hull / this.capacities[i]!;
            addCapability(this.capability, i * EFFECTS, design, ships, body, ship);
            this.lifetime[i]! = this.step + 1;

            // By its furthest ship: more ships help only by covering the one that gets there.
            if (this.measured) {
                this.run(k);
                this.race[i] = math.max(this.race[i]!, this.wayRound(k));
            }
        }
        let fighting = 0;
        this.fightingSide.fill(0);
        for (let i = 0; i < this.count; i++) {
            fighting += fightingNow[i]!;
            if (this.teams !== null && fightingNow[i] === 1) this.fightingSide[this.teams[i]!] = 1;
        }

        // Who hit whom, this step. A hit whose shooter or whose victim is not a
        // competitor — wreckage, or a piece that has come off something — is
        // nobody's credit: it is neither a ship damaged nor an entrant doing it.
        const credit = this.battle.credit;
        const count = this.count;
        this.delivered.fill(0);
        for (let h = 0; h < credit.count; h++) {
            // By ship rather than body, since two ships hooked together share one.
            const attacker = this.creditedTo(ships.attackerOf(credit, h));
            const hit = ships.pilotAt(credit.victim[h]!, credit.module[h]!);
            const victim = this.entrantOf.get(hit);
            if (attacker === undefined || victim === undefined) continue;
            if (attacker !== victim) this.received[this.slotOf.get(hit)!]! += credit.energy[h]!;
            this.delivered[attacker * count + victim]! += credit.energy[h]!;
            if (attacker !== victim) this.dealt[attacker]![victim]! += credit.energy[h]!;
        }

        // A hull other entrants' hits cut apart lost no more than they put in, so the
        // piece cut off does not dilute their credit; one that came apart otherwise lost
        // it all to nobody.
        for (let k = 0; k < this.parted.length; k++) {
            const parted = this.parted[k]!;
            if (parted > 0) this.lost[this.battle.owners[k]!]! += this.received[k]! > 0 ? math.min(parted, this.received[k]!) : parted;
        }

        // Function lost this step goes to each attacker by its share of everything
        // the victim took — its own fire and its own exhaust included, which are
        // nobody's credit — so hurting yourself never pays anyone, least of all you.
        for (let v = 0; v < count; v++) {
            const now = workingShare(this.capability, this.startCapability, v * EFFECTS);
            const drop = this.working[v]! - now;
            this.working[v] = now;
            this.functional[v]! += now;
            if (!(drop > 0)) continue;
            let credited = 0;
            for (let a = 0; a < count; a++) credited += this.delivered[a * count + v]!;
            const taken = math.max(this.lost[v]!, credited);
            if (!(taken > 0)) continue;
            for (let a = 0; a < count; a++) {
                if (a !== v) this.disabled[a]![v]! += (drop * this.delivered[a * count + v]!) / taken;
            }
        }

        this.step++;
        if (this.settled) return;
        if (this.told && this.finished) {
            if (this.activity === null) this.settled = true;
            else this.settle("finished");
            if (this.activity === null) this.ending = "finished";
            return;
        }
        if (fighting === 0) {
            this.ending = "annihilated";
            this.winners = [];
            return;
        }
        const activity = this.activity;
        if (activity === null) return;
        // Played on past a side being beaten, so a winner goes on scoring for what
        // it does to the beaten: a match stopped there pays nothing for a gun.
        activity.track(this.battle);
        let active = -1;
        let actives = 0;
        let commanded = 0;
        for (let side = 0; side < this.commandedSide.length; side++) {
            commanded += this.commandedSide[side]!;
            if (this.sideFights(side) && !activity.quiet(side)) {
                active = side;
                actives++;
            }
        }
        if (actives === 1) this.alone = active;
        else if (actives > 1) this.alone = -1;
        // Over once nobody is at it, or nobody is left to be fought.
        if (actives === 0 || commanded <= 1) this.settle("quiet");
        else if (this.step >= this.total) this.settle("timeout");
    }

    /** Whether any of `side`'s entrants still has a ship under command that can fight. */
    private sideFights(side: number): boolean {
        return (this.teams === null ? this.fightingNow[side] : this.fightingSide[side]) === 1;
    }

    /**
     * End it: the side last at it on its own wins, if it has landed a hit on
     * somebody — going on firing at nothing, or chasing what it never touches,
     * wins nothing.
     */
    private settle(otherwise: Ending): void {
        this.settled = true;
        const side = this.alone;
        this.winners = [];
        if (side >= 0 && this.activity!.hasStruck(side)) {
            for (let i = 0; i < this.count; i++) {
                if (this.fightingNow[i] === 1 && (this.teams === null ? i : this.teams[i]!) === side) this.winners.push(i);
            }
        }
        this.ending = this.winners.length > 0 ? "decided" : otherwise;
    }

    /**
     * What every entrant was worth. Final once the match is `done`; before
     * that, what it would be worth if the match went on as it stands.
     */
    result(): MatchResult {
        const settings = this.settings;
        const { ships, world } = this.battle;
        const count = this.count;
        const teams = this.teams;
        const taken = new Float64Array(count);

        // What is left of the match, credited to whoever is still fighting at its
        // last state.
        //
        // Without this, winning outright is worth *less* than a stalemate: a ship
        // that kills everything in ten seconds of a two-minute match is credited
        // with ten seconds of survival, and one that spends two minutes failing to
        // land a shot is credited with all of it. The rest of a decided match is a
        // formality, so it is scored as though it had been played out and gone on
        // the way it was going.
        const survival = Float64Array.from(this.survival);
        const functional = Float64Array.from(this.functional);
        const left = this.total - this.step;
        if (left > 0) {
            for (let i = 0; i < count; i++) functional[i]! += this.working[i]! * left;
            for (let k = 0; k < this.battle.slots.length; k++) {
                const ship = this.battle.slots[k]!;
                const i = this.battle.owners[k]!;
                const record = ships.isAlive(ship) ? null : stowedRecord(ships, ship);
                if (record !== null && ships.hasControl(ships.stowedAboard[ship]!))
                    survival[i]! += (this.hull[k]! / this.capacities[i]!) * left;
                if (!ships.isAlive(ship) || !ships.hasControl(ship)) continue;
                const body = world.bodies.indexOf(ships.body(ship));
                survival[i]! +=
                    (math.min(hullLeft(ships, ship, ships.currentStructure(ship), body), this.hullAtStart[k]!) / this.capacities[i]!) *
                    left;
            }
        }

        const scores: Score[] = [];
        for (let i = 0; i < count; i++) {
            let hurt = 0;
            let disabling = 0;
            // With count, a hit on one's own side pays nothing, and the opposition
            // is the other count.
            let opposition = 0;
            for (let v = 0; v < count; v++) {
                if (v === i) continue;
                taken[i]! += this.dealt[v]![i]!;
                if (teams !== null && teams[v] === teams[i]) continue;
                opposition++;
                // Capped per victim: a ship can only be destroyed once, and without the
                // cap the best thing a gun could do is go on firing into a hull that has
                // already stopped — which is exactly the habit a fitness function must
                // not pay for.
                hurt += math.min(1, this.dealt[i]![v]! / this.capacities[v]!);
                disabling += math.min(1, this.disabled[i]![v]!);
            }
            opposition = math.max(1, opposition);
            const parts = {
                survival: survival[i]! / this.total,
                functional: functional[i]! / this.total,
                damage: hurt / opposition,
                disabling: disabling / opposition,
                race: this.measured ? this.race[i]! : 0,
            };
            scores.push({
                ...parts,
                total:
                    parts.survival * settings.weights.survival +
                    parts.functional * settings.weights.functional +
                    parts.damage * settings.weights.damage +
                    parts.disabling * settings.weights.disabling +
                    parts.race * settings.weights.race,
                lifetime: this.lifetime[i]! * settings.dt,
                taken: math.min(1, taken[i]! / this.capacities[i]!),
            });
        }
        return {
            seed: settings.seed,
            elapsed: this.step * settings.dt,
            steps: this.step,
            ending: this.ending,
            winners: [...this.winners],
            scores,
        };
    }
}

/**
 * Fight one match and score it.
 *
 * Deterministic in the config's seed and the blueprints: the same call gives
 * the same result, which is what makes a match replayable from a run's record
 * rather than needing one recorded frame by frame.
 */
export function runMatch(entrants: readonly Entrant[], config?: Partial<MatchConfig>, teams?: readonly number[] | null): MatchResult {
    const match = new Match(entrants, config, teams);
    while (!match.done) match.advance();
    return match.result();
}

/** What a hull could still absorb, joules, in the units of `hullCapacity`. */
function hullLeft(ships: Ships, ship: number, design: ShipDesign, body: number): number {
    let left = 0;
    for (let m = 0; m < design.modules.length; m++) {
        if (!ships.owns(ship, m)) continue;
        left += design.modules[m]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG * ships.damage.integrity(body, m);
    }
    return left;
}

/**
 * The goals of a match's course, in order, drawn from its seed: none without a
 * `goal`. Its own generator, so drawing a course moves no other draw a match makes.
 */
export function courseOf(settings: MatchConfig): readonly GoalSpec[] {
    const goal = settings.goal;
    if (goal === null) return [];
    const course = settings.course ?? DEFAULT_COURSE;
    const draw = new Rng(settings.seed ^ 0xc0ec5e);
    const goals: GoalSpec[] = [goal];
    let heading = draw.nextRange(-math.PI, math.PI);
    let x = goal.x;
    let y = goal.y;
    for (let k = 1; k < math.round(course.goals); k++) {
        // The same draws for every leg, the first's turn unused, so a setting changed moves no other.
        const turn = math.min(180, math.abs(course.turn + course.turnSpread * draw.nextRange(-1, 1)));
        const side = draw.nextFloat() < 0.5 ? -1 : 1;
        const leg = math.max(0, course.leg + course.legSpread * draw.nextRange(-1, 1));
        if (k > 1) heading += (side * turn * math.PI) / 180;
        x += leg * math.cos(heading);
        y += leg * math.sin(heading);
        goals.push({ ...goal, x, y });
    }
    return goals;
}

/**
 * The marker hull: one core module and nothing else.
 *
 * A core because a ship is what can be flown, stationed on and shot at, and
 * the core is the one module that makes a hull any of those — a marker built
 * from structure alone would be wreckage the moment it was looked at, and
 * doctrine is right to ignore wreckage.
 */
function markerHull(size: number): Blueprint {
    return {
        name: "Goal",
        modules: [{ kind: "core", x: 0, y: 0, length: size, width: size }],
    };
}
