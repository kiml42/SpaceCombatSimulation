import type { Bodies } from "./bodies.js";
import type { DesignModule, ShipDesign } from "./blueprint.js";
import { abs, atan2, ceil, cos, floor, length, max, min, normalizeAngle, PI, sin, sqrt } from "./math.js";
import { blockIn, COMPANION_SCALE, ROBOT_ROOM_TO_STAND } from "./modules.js";

/**
 * The companion's body and feet: where it stands, which way it faces, and
 * where each of its eight feet is planted, a step at a time. A planted foot
 * stays where it is on the hull until it steps. The rest of the simulation
 * says where the companion is going (`robots.ts`, `shipLeap.ts`); this is how
 * it gets there, and what the views draw.
 */

export const COMPANION_LEGS = 8;
/** How long a leg's upper and lower links are, and how far out from it a foot rests, m. */
export const LEG_UPPER = 0.72;
export const LEG_LOWER = 0.86;
const REACH = 1.16;
/** The front two are its hands: this much of a long one. */
export const HAND = 0.74;
/** Which way each leg of a side reaches, from the front, radians round from straight ahead, and from how far ahead of its middle. */
const BEARINGS = [0.52, 1.12, 1.85, 2.55];
const REACHES_FROM = 0.12;
/** Where the legs join its body: how far ahead the front pair is, how much further back each next is, and how far aside. */
export const HIP_AHEAD = 0.37;
export const HIP_APART = 0.11;
export const HIP_ASIDE = 0.19;
/** And how far below its middle, m. */
export const HIP_BELOW = 0.03;

/** How high its middle is over the hull, standing, and folded up on its pad, m. */
export const STANDING_HEIGHT = 1;
export const NESTLED_HEIGHT = 0.4;
/** How far in its feet are when it is folded up, as a share of how far out they rest. */
const FOLDED = 0.66;
/** How far ahead of the middle of its pad it settles, m, as its abdomen is the longer end. */
export const SETTLES = 0.2;
/** How long it takes to rise off its pad, or settle onto it, s. */
export const RISING_TIME = 0.8;

/** How far a planted foot is left behind before it steps, and how far it must be for one that steps along with it, m. */
const STRIDE = 0.38;
const STEPS_ALONG = 0.13;
/**
 * How long a step takes, s, or less at a speed that would carry the body further
 * than `STEP_CARRIES` in it, m; how high it lifts the foot, m; and how far past
 * where it rests it is put, in steps.
 */
const STEP_TIME = 0.15;
const STEP_CARRIES = 0.2;
const STEP_LIFT = 0.22;
const STEP_AHEAD = [0.1, 0.7, 1.1, 1.5];
/** The fewest feet that hold it while another that cannot wait is lifted. */
const LEAST_HOLDING = 3;
/** The furthest a foot is planted from its hip, as a share of what the leg reaches down to the hull. */
const AT_FULL_STRETCH = 0.97;
/** How far inside its own wedge a foot is put down, and how near its edge it is lifted again, m; and how far out from the middle any but a hand keeps. */
export const KEEPS_IN = 0.09;
const STRAYS = 0.03;
const LEAST_ASIDE = 0.08;
/** A module narrower than this either way is too small for it to stand on, m, while there is another in reach. */
export const ROOM_TO_STAND = ROBOT_ROOM_TO_STAND * COMPANION_SCALE;
/** Where it feels for hull with none nearest where a foot would rest: this many places out along each of these ways round, radians. */
const FEELS_OUT = 7;
const FEELS_ROUND = [0, 0.16, -0.16, 0.32, -0.32];
/** How far in from an edge a foot is planted, m. */
const FOOTING = 0.05;
/** How high a foot with no hull in reach is held, m. */
const HELD_UP = 0.35;
/** How fast its body turns, rad/s, and catches up with where it should be, m/s. */
const TURNING = 4;
const CATCHING_UP = 4;
/** Further than this from where it should be, it was put there rather than walked, m. */
const PUT_THERE = 3;

/**
 * At work: how high its middle is and how far it tips nose down, radians; how
 * far ahead of its middle its tools meet the job, m; and how long it takes to
 * lean in, s.
 */
const WORKING_HEIGHT = 0.57;
export const WORKING_TILT = 0.52;
export const WORKS_AHEAD = 0.6;
const LEANING_TIME = 0.35;
/** Shuffling round to another side of the job: how often it does, s, and how far round, radians, in turn. */
const SHUFFLES_EVERY = 2.6;
const ROUND_THE_JOB = [0, 0.75, 1.3, 0.45, -0.35];
/** How long with nothing to do it takes to think it is done with a job, s. */
export const BETWEEN_STAGES = 0.1;
/** How fast it goes round, rad/s, and how near it must be to set to work again, radians. */
const SHUFFLING = 1.3;
const THERE = 0.05;
/** Further from a job than this it walks to it, facing its way, m. */
const WALKS_TO = 0.7;
/** How its middle legs stand back to clear its elbows while its hands work, radians. */
const STANDS_BACK = [0, 0.38, 0.14, 0];

/** What a companion's tools are at, for a view. */
export const enum CompanionTask {
    None = 0,
    /** Building or mending. */
    Weld = 1,
    /** Taking apart. */
    Cut = 2,
}

/** What a foot is doing. */
export const enum Foot {
    Planted = 0,
    Stepping = 1,
    /** Held up, with nothing in reach to stand on. */
    Up = 2,
    /** A hand, at work. */
    Busy = 3,
    /** Holding on to the hull it has pushed off from, until its leg is out straight. */
    Holding = 4,
    /** Skidding in to land: scraping along the hull, glancing off it, or with a hold of it. */
    Scraping = 5,
    Glancing = 6,
    Gripping = 7,
}

export interface CompanionBody {
    /** The body whose frame everything here is in, by index and as it was, or -1 for the world's. */
    frame: number;
    design: ShipDesign | null;
    /** Its middle, over the hull, and which way it faces. */
    x: number;
    y: number;
    heading: number;
    /** How far it is folded down onto its pad, 0 to 1. */
    folded: number;
    /** How high its middle is over the hull, and how far it tips nose down, radians. */
    height: number;
    tilt: number;
    /** How far it has leant in to work, 0 to 1, what its tools are at while they are lit, and how long it has been at this job, s. */
    leaning: number;
    task: CompanionTask;
    working: number;
    /** How long it has had nothing to do since, s. */
    between: number;
    /** Which job that is, by the modules it is on and building, and which way it faced it when it came to it. */
    job: number;
    faced: number;
    /** How long it has been winding up to leap, s, which way it means to go, and how fast, m/s: nought when it is not. */
    winding: number;
    /** Whether it is out from its spot on purpose, at the edge it leaps from: cleared each step, and set again while it still is. */
    edging: boolean;
    /** The module it was last about to step onto, and how much of that was left: it waits for one burning through. */
    eyed: number;
    eyedLeft: number;
    aim: number;
    springs: number;
    /** Each foot, x, y and how high off the hull. */
    readonly feet: Float64Array;
    readonly doing: Uint8Array;
    /** Each stepping foot's step: from x, y, to x, y, and how much of it is done, 0 to 1. For one holding on, the first two are where, in that hull's frame. */
    readonly steps: Float64Array;
    /** Which set of feet stepped last: the other goes first next. */
    stepped: number;
    /** Skidding in to land, what each foot is about (`companionSkid.ts`), `SKID_STRIDE` numbers apiece. */
    readonly skid: Float64Array;
    /** How long it has left hanging from its hold and getting its feet under it, having stopped, s. */
    recovering: number;
    /** Which way it was going as it stopped, in its frame. */
    wentX: number;
    wentY: number;
    /** The scrapes its feet have left, `MARK_STRIDE` numbers apiece, the oldest written over: from x, y, to x, y, when, and how hard a foot tore loose there. */
    readonly marks: Float64Array;
    /** How many it has ever left, on which body, and its clock for them, s. */
    marked: number;
    marksOn: number;
    clock: number;
}

export function newBody(): CompanionBody {
    return {
        frame: -1,
        design: null,
        x: NaN,
        y: NaN,
        heading: 0,
        folded: 1,
        height: NESTLED_HEIGHT,
        tilt: 0,
        leaning: 0,
        task: CompanionTask.None,
        working: 0,
        between: 0,
        job: -1,
        faced: 0,
        winding: 0,
        edging: false,
        eyed: -1,
        eyedLeft: 0,
        aim: 0,
        springs: 0,
        feet: new Float64Array(3 * COMPANION_LEGS),
        doing: new Uint8Array(COMPANION_LEGS),
        steps: new Float64Array(5 * COMPANION_LEGS),
        stepped: 1,
        skid: new Float64Array(SKID_STRIDE * COMPANION_LEGS),
        recovering: 0,
        wentX: 0,
        wentY: 0,
        marks: new Float64Array(MARK_STRIDE * MARKS),
        marked: 0,
        marksOn: -1,
        clock: 0,
    };
}

/** How many numbers each foot has to skid by, and each scrape; how many scrapes are kept, and how long one strikes sparks, s. What it does to the hull is a scar (`scars.ts`). */
export const SKID_STRIDE = 7;
export const MARK_STRIDE = 6;
const MARKS = 128;
export const MARK_SHOWS = 0.5;
/** How many numbers a snapshot gives each scrape (`viewMarks`). */
export const MARK_VIEW_STRIDE = 7;

/** How high its middle is over the hull, `folded` from 0 to 1. */
export function companionHeight(folded: number): number {
    return STANDING_HEIGHT + (NESTLED_HEIGHT - STANDING_HEIGHT) * folded;
}

/** Which side leg `k` is on, 1 for the left, and how far back, 0 for a hand. Legs 0 to 3 are the left's. */
export const legSide = (k: number): number => (k < 4 ? 1 : -1);
export const legPlace = (k: number): number => k % 4;

/** Where a foot rests, or a hip is, from a point: into `REST`. */
export const REST = { x: 0, y: 0 };

/** Where leg `k`'s foot rests with its body at (`x`, `y`) facing `heading`, `folded` and `leaning` in to work from 0 to 1, into `REST`. */
export function footRest(k: number, x: number, y: number, heading: number, folded: number, leaning = 0): void {
    const place = legPlace(k);
    const reach = REACH * (place === 0 ? HAND : 1) * (1 + (FOLDED - 1) * folded);
    const bearing = BEARINGS[place]! + STANDS_BACK[place]! * leaning;
    const ahead = REACHES_FROM + reach * cos(bearing);
    const aside = legSide(k) * reach * sin(bearing);
    turned(x, y, heading, ahead, aside);
}

export function hipOf(k: number, x: number, y: number, heading: number): void {
    turned(x, y, heading, HIP_AHEAD - HIP_APART * legPlace(k), legSide(k) * HIP_ASIDE);
}

export function turned(x: number, y: number, heading: number, ahead: number, aside: number): void {
    const c = cos(heading);
    const s = sin(heading);
    REST.x = x + ahead * c - aside * s;
    REST.y = y + ahead * s + aside * c;
}

/**
 * Each leg has a wedge of ground of its own, between lines out from its body
 * midway between its hip and its neighbours', and halfway round between the
 * ways they reach. The lines spread apart, so while every foot is within its
 * own, no leg crosses another: they cannot tangle.
 *
 * How far inside leg `k`'s a point `ahead` of its body's middle and `aside` on
 * its own side is, m, or how far out, below nought.
 */
function within(k: number, ahead: number, aside: number, leaning: number): number {
    const place = legPlace(k);
    let least = aside - (place === 0 ? 0 : LEAST_ASIDE);
    for (let line = max(0, place - 1); line <= min(2, place); line++) {
        const past = pastLine(line, ahead, aside, leaning);
        least = min(least, line < place ? past : -past);
    }
    return least;
}

/** How far behind the line between the legs `line` and the next back along a point is, m. Leaves which way that is in `BACK`. */
function pastLine(line: number, ahead: number, aside: number, leaning: number): number {
    const bearing = (BEARINGS[line]! + BEARINGS[line + 1]! + (STANDS_BACK[line]! + STANDS_BACK[line + 1]!) * leaning) / 2;
    BACK.x = -sin(bearing);
    BACK.y = cos(bearing);
    return (ahead - HIP_AHEAD + HIP_APART * (line + 0.5)) * BACK.x + (aside - HIP_ASIDE) * BACK.y;
}
const BACK = { x: 0, y: 0 };

/**
 * Move `REST`, a point on leg `k`'s ground or not, to `inside` within its own wedge with its body at (`x`, `y`) facing
 * `heading`, and then on out the way the leg reaches, which stays within it, until it is `out` aside.
 */
export function keepWithin(k: number, x: number, y: number, heading: number, leaning: number, inside: number, out = 0): void {
    toBody(k, x, y, heading);
    let { ahead, aside } = LOCAL;
    const place = legPlace(k);
    // Twice, as moving in from one line may take it over the other.
    for (let turn = 0; turn < 2; turn++) {
        for (let line = max(0, place - 1); line <= min(2, place); line++) {
            const past = pastLine(line, ahead, aside, leaning);
            const by = line < place ? max(0, inside - past) : min(0, -inside - past);
            ahead += by * BACK.x;
            aside += by * BACK.y;
        }
        aside = max(aside, inside + (place === 0 ? 0 : LEAST_ASIDE));
    }
    if (aside < out) {
        const bearing = BEARINGS[place]! + STANDS_BACK[place]! * leaning;
        ahead += ((out - aside) * cos(bearing)) / sin(bearing);
        aside = out;
    }
    turned(x, y, heading, ahead, legSide(k) * aside);
}

/** Where `REST` is from its body's middle, `aside` on leg `k`'s side, into `LOCAL`. */
function toBody(k: number, x: number, y: number, heading: number): void {
    const c = cos(heading);
    const s = sin(heading);
    const dx = REST.x - x;
    const dy = REST.y - y;
    LOCAL.ahead = dx * c + dy * s;
    LOCAL.aside = legSide(k) * (dy * c - dx * s);
}
const LOCAL = { ahead: 0, aside: 0 };

/** Whether leg `k`, straight from hip to foot, crosses any other whose foot is down. */
export function tangled(body: CompanionBody, k: number): boolean {
    const { feet, doing, x, y, heading } = body;
    hipOf(k, x, y, heading);
    const ax = REST.x;
    const ay = REST.y;
    const bx = feet[3 * k]!;
    const by = feet[3 * k + 1]!;
    for (let j = 0; j < COMPANION_LEGS; j++) {
        if (j === k || doing[j] === Foot.Up || doing[j] === Foot.Stepping) continue;
        hipOf(j, x, y, heading);
        const cx = REST.x;
        const cy = REST.y;
        const dx = feet[3 * j]!;
        const dy = feet[3 * j + 1]!;
        const sides = ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) * ((bx - ax) * (dy - ay) - (by - ay) * (dx - ax));
        if (sides < 0 && ((dx - cx) * (ay - cy) - (dy - cy) * (ax - cx)) * ((dx - cx) * (by - cy) - (dy - cy) * (bx - cx)) < 0) return true;
    }
    return false;
}

/** Whether leg `k`'s planted foot is out of its own wedge, or as good as, so about to tangle. */
function strayed(body: CompanionBody, k: number): boolean {
    const { x, y } = REST;
    REST.x = body.feet[3 * k]!;
    REST.y = body.feet[3 * k + 1]!;
    toBody(k, body.x, body.y, body.heading);
    REST.x = x;
    REST.y = y;
    return within(k, LOCAL.ahead, LOCAL.aside, body.leaning) < STRAYS;
}

/** How far across the hull leg `k` reaches from its hip, its body `height` up. */
function reachAcross(k: number, height: number): number {
    const long = (LEG_UPPER + LEG_LOWER) * (legPlace(k) === 0 ? HAND : 1) * AT_FULL_STRETCH;
    const up = height - HIP_BELOW;
    return sqrt(max(0.05, long * long - up * up));
}

/** Put it at (`x`, `y`) facing `heading`, every foot where it rests, or as near on `design` as there is hull. */
export function putDown(body: CompanionBody, design: ShipDesign | null, x: number, y: number, heading: number): void {
    body.x = x;
    body.y = y;
    body.heading = heading;
    for (let k = 0; k < COMPANION_LEGS; k++) {
        footRest(k, x, y, heading, body.folded, body.leaning);
        const found = design === null || footing(body, design, k, x, y);
        body.feet[3 * k] = REST.x;
        body.feet[3 * k + 1] = REST.y;
        body.feet[3 * k + 2] = found ? 0 : HELD_UP;
        body.doing[k] = found ? Foot.Planted : Foot.Up;
    }
}

/**
 * Move `REST`, where leg `k`'s foot would go, to the nearest place on
 * `design` to it that the leg reaches, within its own wedge, with its body at
 * (`x`, `y`): on a module it has room to stand on, or failing that any. Says
 * whether there is one; if not, `REST` is left short, where it is held up.
 */
export function footing(body: CompanionBody, design: ShipDesign, k: number, x: number, y: number): boolean {
    const { heading, leaning } = body;
    keepWithin(k, x, y, heading, leaning, KEEPS_IN);
    const wantX = REST.x;
    const wantY = REST.y;
    hipOf(k, x, y, heading);
    const hipX = REST.x;
    const hipY = REST.y;
    const reach = reachAcross(k, body.height);
    // Not past what the leg reaches, whatever hull is there.
    const out = length(wantX - hipX, wantY - hipY);
    const short = out > reach ? reach / out : 1;
    const nearX = hipX + (wantX - hipX) * short;
    const nearY = hipY + (wantY - hipY) * short;
    for (let room = ROOM_TO_STAND; room >= 0; room -= ROOM_TO_STAND) {
        let least = Infinity;
        let bestX = 0;
        let bestY = 0;
        for (let m = 0; m < design.modules.length; m++) {
            const module = design.modules[m]!;
            if (!(min(module.spec.length, module.spec.width) >= room)) continue;
            const off = nearestOn(module, nearX, nearY);
            if (off >= least || length(REST.x - hipX, REST.y - hipY) > reach + 1e-6) continue;
            const px = REST.x;
            const py = REST.y;
            toBody(k, x, y, heading);
            if (within(k, LOCAL.ahead, LOCAL.aside, leaning) < KEEPS_IN - 1e-6) continue;
            least = off;
            bestX = px;
            bestY = py;
        }
        if (least === Infinity) {
            // The nearest is on another leg's ground: feel for some on its own.
            const bearing = atan2(nearY - hipY, nearX - hipX);
            for (const round of FEELS_ROUND) {
                for (let n = FEELS_OUT; n > 0; n--) {
                    const far = (reach * n) / FEELS_OUT;
                    const px = hipX + far * cos(bearing + round);
                    const py = hipY + far * sin(bearing + round);
                    const off = length(px - nearX, py - nearY);
                    if (off >= least || !hullAt(design, px, py, FOOTING, room)) continue;
                    REST.x = px;
                    REST.y = py;
                    toBody(k, x, y, heading);
                    if (within(k, LOCAL.ahead, LOCAL.aside, leaning) < KEEPS_IN - 1e-6) continue;
                    least = off;
                    bestX = px;
                    bestY = py;
                }
            }
        }
        if (least < Infinity) {
            REST.x = bestX;
            REST.y = bestY;
            return true;
        }
    }
    REST.x = hipX + (wantX - hipX) * 0.6;
    REST.y = hipY + (wantY - hipY) * 0.6;
    return false;
}

/** How far out to its own side a foot reaching for hull keeps, m, so that its leg never folds under its body. */
const REACHES_ASIDE = 0.45;
/** How high a foot is held as it reaches, m: ready to take hold as soon as there is hull under it. */
export const REACHES_AT = 0.1;

/**
 * Where leg `k` reaches as it lands with no hull to stand on (`footing`), its body at
 * (`x`, `y`), into `REST`: as near to the nearest there is as it can get, so
 * that it takes hold if it is brought any nearer.
 */
export function reachFor(body: CompanionBody, design: ShipDesign, k: number, x: number, y: number): void {
    const { heading } = body;
    footRest(k, x, y, heading, 0);
    nearestHull(design, REST.x, REST.y, FOOTING);
    keepWithin(k, x, y, heading, 0, KEEPS_IN, REACHES_ASIDE);
    const toX = REST.x;
    const toY = REST.y;
    hipOf(k, x, y, heading);
    const far = length(toX - REST.x, toY - REST.y);
    const reach = reachAcross(k, body.height);
    const share = far > reach ? reach / far : 1;
    REST.x += (toX - REST.x) * share;
    REST.y += (toY - REST.y) * share;
}

/** Move `REST` to the nearest place on `module`'s block to (`x`, `y`) a foot can be planted, and say how far off that is. */
export function nearestOn(module: Pick<DesignModule, "x" | "y" | "angle" | "spec">, x: number, y: number): number {
    const c = cos(module.angle);
    const s = sin(module.angle);
    const block = blockIn(module.spec);
    const inL = max(0, block.length / 2 - FOOTING);
    const inW = max(0, module.spec.width / 2 - FOOTING);
    const dx = x - module.x;
    const dy = y - module.y;
    const u = block.along + max(-inL, min(inL, dx * c + dy * s - block.along));
    const v = max(-inW, min(inW, dy * c - dx * s));
    REST.x = module.x + u * c - v * s;
    REST.y = module.y + u * s + v * c;
    return length(x - REST.x, y - REST.y);
}

/** Put everything of `body` in the frame of body `to` of `design`, or the world's for -1, if it is in another. */
export function reframe(bodies: Bodies, body: CompanionBody, to: number, design: ShipDesign | null): void {
    if (body.frame === to) {
        // The same hull remade: its frame is its centre of mass's, which has moved.
        if (body.design !== design && body.design !== null && design !== null) {
            const dx = body.design.centreOfMassX - design.centreOfMassX;
            const dy = body.design.centreOfMassY - design.centreOfMassY;
            shift(body, 1, 0, dx, dy);
            for (let k = 0; k < MARKS; k++) {
                turnAt(body.marks, MARK_STRIDE * k, 1, 0, dx, dy);
                turnAt(body.marks, MARK_STRIDE * k + 2, 1, 0, dx, dy);
            }
        }
        body.design = design;
        return;
    }
    const from = body.frame;
    if (from >= 0 && bodies.alive[from] === 1) {
        shift(body, cos(bodies.angle[from]!), sin(bodies.angle[from]!), bodies.x[from]!, bodies.y[from]!);
        body.heading += bodies.angle[from]!;
    }
    if (to >= 0) {
        const c = cos(bodies.angle[to]!);
        const s = sin(bodies.angle[to]!);
        const x = bodies.x[to]!;
        const y = bodies.y[to]!;
        shift(body, c, -s, -(x * c + y * s), -(y * c - x * s));
        body.heading -= bodies.angle[to]!;
    }
    body.frame = to;
    body.design = design;
}

/** Turn every place of `body` by the angle of cosine `c` and sine `s`, and move it by (`dx`, `dy`). */
function shift(body: CompanionBody, c: number, s: number, dx: number, dy: number): void {
    const { x, y, feet, steps } = body;
    body.x = x * c - y * s + dx;
    body.y = x * s + y * c + dy;
    for (let k = 0; k < COMPANION_LEGS; k++) {
        turnAt(feet, 3 * k, c, s, dx, dy);
        turnAt(steps, 5 * k, c, s, dx, dy);
        turnAt(steps, 5 * k + 2, c, s, dx, dy);
    }
}

function turnAt(of: Float64Array, at: number, c: number, s: number, dx: number, dy: number): void {
    const x = of[at]!;
    const y = of[at + 1]!;
    of[at] = x * c - y * s + dx;
    of[at + 1] = x * s + y * c + dy;
}

/** How high its middle is, for how far it is folded down and leant in. */
export function heightOf(body: CompanionBody): number {
    const up = companionHeight(body.folded);
    return up + (min(up, WORKING_HEIGHT) - up) * body.leaning;
}

/** One step of walking on `design`, towards standing at (`x`, `y`) facing `heading`. */
export function walkTo(body: CompanionBody, design: ShipDesign, x: number, y: number, heading: number, dt: number): void {
    const far = length(x - body.x, y - body.y);
    body.height = heightOf(body);
    if (!(far < PUT_THERE)) {
        putDown(body, design, x, y, heading);
        return;
    }
    const wasX = body.x;
    const wasY = body.y;
    const go = far > 0 ? min(1, (CATCHING_UP * dt) / far) : 0;
    body.x += (x - body.x) * go;
    body.y += (y - body.y) * go;
    const turn = normalizeAngle(heading - body.heading);
    const by = max(-TURNING * dt, min(TURNING * dt, turn));
    body.heading += by;
    const vx = (body.x - wasX) / dt;
    const vy = (body.y - wasY) / dt;
    stepFeet(body, design, vx, vy, by / dt, dt);
}

function stepFeet(body: CompanionBody, design: ShipDesign, vx: number, vy: number, spin: number, dt: number): void {
    const { doing } = body;
    // Turning sweeps its feet along as surely as walking does.
    const speed = length(vx, vy) + abs(spin) * REACH;
    const moving = speed > 0.05;
    const time = stepTime(speed);
    moveFeet(body, design, vx, vy, time, dt);
    let stepping0 = false;
    let stepping1 = false;
    for (let k = 0; k < COMPANION_LEGS; k++) {
        if (doing[k] !== Foot.Stepping) continue;
        if (setOf(k) === 0) stepping0 = true;
        else stepping1 = true;
    }
    // Half its feet at a time, one from each pair across its body, so the rest always hold it.
    for (let turn = 0; turn < 2; turn++) {
        const set = turn === 0 ? 1 - body.stepped : body.stepped;
        if (stepping0 || stepping1) break;
        let due = false;
        for (let k = 0; k < COMPANION_LEGS && !due; k++)
            if (setOf(k) === set) due = doing[k] !== Foot.Busy && behind(body, design, k) > (moving ? STRIDE : STEPS_ALONG);
        if (!due) continue;
        for (let k = 0; k < COMPANION_LEGS; k++) {
            if (setOf(k) !== set || doing[k] === Foot.Busy || !(behind(body, design, k) > STEPS_ALONG)) continue;
            if (!stepOff(body, design, k, vx, vy, spin, time)) continue;
            body.stepped = set;
            if (set === 0) stepping0 = true;
            else stepping1 = true;
        }
    }
    // Out as far as its leg goes, or about to be on a neighbour's ground, a foot cannot wait for its set's turn, while enough others hold.
    let down = 0;
    for (let k = 0; k < COMPANION_LEGS; k++) if (doing[k] === Foot.Planted) down++;
    for (let k = COMPANION_LEGS - 1; k >= 0 && down > LEAST_HOLDING; k--) {
        if (doing[k] !== Foot.Planted || !(strayed(body, k) || stretched(body, k))) continue;
        stepOff(body, design, k, vx, vy, spin, time);
        down--;
    }
}

/** Lift leg `k`'s foot to put it down where it will rest by then, and on past that by as much of the next stretch. Says whether there is anywhere to. */
function stepOff(body: CompanionBody, design: ShipDesign, k: number, vx: number, vy: number, spin: number, time: number): boolean {
    const { feet, doing, steps, heading } = body;
    const nextX = body.x + vx * time;
    const nextY = body.y + vy * time;
    const lead = time * STEP_AHEAD[legPlace(k)]!;
    body.heading = heading + spin * time;
    footRest(k, nextX, nextY, body.heading + (spin * time) / 2, body.folded, body.leaning);
    REST.x += vx * lead;
    REST.y += vy * lead;
    const found = footing(body, design, k, nextX, nextY);
    body.heading = heading;
    if (!found) {
        doing[k] = Foot.Up;
        return false;
    }
    doing[k] = Foot.Stepping;
    steps[5 * k] = feet[3 * k]!;
    steps[5 * k + 1] = feet[3 * k + 1]!;
    steps[5 * k + 2] = REST.x;
    steps[5 * k + 3] = REST.y;
    steps[5 * k + 4] = 0;
    return true;
}

/** How long a step takes at `speed`, s. */
const stepTime = (speed: number): number => min(STEP_TIME, STEP_CARRIES / max(speed, 1e-6));

/** Move each foot in the air on, a step taking `time`, and start no more. */
function moveFeet(body: CompanionBody, design: ShipDesign, vx: number, vy: number, time: number, dt: number): void {
    const { feet, doing, steps } = body;
    for (let k = 0; k < COMPANION_LEGS; k++) {
        if (doing[k] === Foot.Stepping) {
            const done = min(1, steps[5 * k + 4]! + dt / time);
            steps[5 * k + 4] = done;
            const eased = done * done * (3 - 2 * done);
            feet[3 * k] = steps[5 * k]! + (steps[5 * k + 2]! - steps[5 * k]!) * eased;
            feet[3 * k + 1] = steps[5 * k + 1]! + (steps[5 * k + 3]! - steps[5 * k + 1]!) * eased;
            feet[3 * k + 2] = done < 1 ? STEP_LIFT * sin(PI * done) : 0;
            if (done >= 1) {
                doing[k] = Foot.Planted;
                continue;
            }
            // Round its neighbours rather than through them, as its body turns under it.
            REST.x = feet[3 * k]!;
            REST.y = feet[3 * k + 1]!;
            keepWithin(k, body.x, body.y, body.heading, body.leaning, STRAYS);
            feet[3 * k] = REST.x;
            feet[3 * k + 1] = REST.y;
        } else if (doing[k] === Foot.Up) {
            // Carried along, until it is put down with its set.
            footRest(k, body.x, body.y, body.heading, body.folded, body.leaning);
            const found = footing(body, design, k, body.x, body.y);
            // Just landed, still out towards the nearest hull.
            const reaches = !found && body.recovering > 0;
            if (reaches) reachFor(body, design, k, body.x, body.y);
            const near = min(1, 12 * dt);
            feet[3 * k] = feet[3 * k]! + (REST.x - feet[3 * k]!) * near + vx * dt * (1 - near);
            feet[3 * k + 1] = feet[3 * k + 1]! + (REST.y - feet[3 * k + 1]!) * near + vy * dt * (1 - near);
            feet[3 * k + 2] = feet[3 * k + 2]! + ((reaches ? REACHES_AT : HELD_UP) - feet[3 * k + 2]!) * near;
        }
    }
}

/** Which of the two sets that step in turn leg `k` is in. */
const setOf = (k: number): number => (legPlace(k) + (legSide(k) > 0 ? 1 : 0)) % 2;

/** Whether leg `k` is out as far as it goes, its foot about to be left behind. Leaves `REST` as it was. */
function stretched(body: CompanionBody, k: number): boolean {
    const { x, y } = REST;
    hipOf(k, body.x, body.y, body.heading);
    const out = length(body.feet[3 * k]! - REST.x, body.feet[3 * k + 1]! - REST.y);
    REST.x = x;
    REST.y = y;
    return out > reachAcross(k, body.height) + 1e-6;
}

/** How far leg `k`'s foot is from the best place for it now, m: nought for one held up with nowhere to go, or that has hold. */
function behind(body: CompanionBody, design: ShipDesign, k: number): number {
    const { feet } = body;
    if (body.doing[k] === Foot.Gripping) return 0;
    footRest(k, body.x, body.y, body.heading, body.folded, body.leaning);
    const up = body.doing[k] === Foot.Up;
    if (!up && (stretched(body, k) || strayed(body, k))) return STRIDE + STEPS_ALONG;
    // The hull it stood on gone from under it.
    if (!up && !hullAt(design, feet[3 * k]!, feet[3 * k + 1]!)) return Infinity;
    // Near enough to where it would be with hull all round: no need to look for any.
    if (!up && length(REST.x - feet[3 * k]!, REST.y - feet[3 * k + 1]!) <= STEPS_ALONG) return 0;
    if (!footing(body, design, k, body.x, body.y)) return up ? 0 : Infinity;
    return up ? Infinity : length(REST.x - feet[3 * k]!, REST.y - feet[3 * k + 1]!);
}

/** Lean back up from the job, tools out, and take its hands for feet again. */
export function straighten(body: CompanionBody, dt: number): void {
    body.working = 0;
    body.task = CompanionTask.None;
    lean(body, 0, dt);
    dropHands(body);
}

function dropHands(body: CompanionBody): void {
    for (let k = 0; k < COMPANION_LEGS; k++) if (body.doing[k] === Foot.Busy) body.doing[k] = Foot.Up;
}

export function lean(body: CompanionBody, to: number, dt: number): void {
    const by = dt / LEANING_TIME;
    body.leaning += max(-by, min(by, to - body.leaning));
    body.tilt = WORKING_TILT * body.leaning;
}

/**
 * One step at a job at (`x`, `y`) on `design`: standing back from it, nose
 * down and hands to it, and, if it `shuffles`, round to another side of it every so often. It
 * stands only where the hull is at least `room` across, and faces the job
 * nearest to `from`, or to the way it comes to it where that is NaN.
 */
export function workAt(
    body: CompanionBody,
    design: ShipDesign,
    x: number,
    y: number,
    from: number,
    room: number,
    shuffles: boolean,
    task: CompanionTask,
    dt: number,
): void {
    if (body.working === 0) body.faced = facing(body, design, x, y, from, room);
    const turn = shuffles ? floor(body.working / SHUFFLES_EVERY) % ROUND_THE_JOB.length : 0;
    body.working += dt;
    // Only as far round as there is hull to stand on.
    const round = body.faced + ROUND_THE_JOB[turn]!;
    const want = hullAt(design, x - WORKS_AHEAD * cos(round), y - WORKS_AHEAD * sin(round), 0, room) ? round : body.faced;
    const awayX = x - WORKS_AHEAD * cos(want) - body.x;
    const awayY = y - WORKS_AHEAD * sin(want) - body.y;
    if (length(awayX, awayY) > WALKS_TO) {
        body.task = CompanionTask.None;
        dropHands(body);
        lean(body, 0, dt);
        walkTo(body, design, body.x + awayX, body.y + awayY, atan2(awayY, awayX), dt);
        return;
    }
    const off = normalizeAngle(want - body.heading);
    const there = abs(off) < THERE && length(awayX, awayY) < THERE;
    // Squaring up to it as it comes, then slowly round from one side to the next.
    const rate = (turn === 0 ? TURNING : SHUFFLING) * dt;
    const heading = body.heading + max(-rate, min(rate, off));
    lean(body, there ? 1 : 0.15, dt);
    if (!there) dropHands(body);
    // Round the job at arm's length, always facing it.
    walkTo(body, design, x - WORKS_AHEAD * cos(heading), y - WORKS_AHEAD * sin(heading), heading, dt);
    const t = body.working;
    // In bursts, as anyone welds.
    body.task = there && body.leaning > 0.9 && sin(3.1 * t) + sin(7.7 * t) > -0.5 ? task : CompanionTask.None;
    if (!there || !(body.leaning > 0.3)) return;
    for (let k = 0; k < COMPANION_LEGS; k++) {
        if (legPlace(k) !== 0) continue;
        // Its hands turn and hold what it is working on, either side of its tools.
        const beat = t * (k < 4 ? 2.6 : 3.3) + k;
        turned(body.x, body.y, body.heading, WORKS_AHEAD + 0.1 + 0.07 * sin(0.7 * beat), legSide(k) * (0.14 + 0.05 * cos(0.9 * beat)));
        const near = min(1, 13 * dt);
        const lift = 0.02 + 0.1 * max(0, sin(beat));
        body.doing[k] = Foot.Busy;
        body.feet[3 * k] = body.feet[3 * k]! + (REST.x - body.feet[3 * k]!) * near;
        body.feet[3 * k + 1] = body.feet[3 * k + 1]! + (REST.y - body.feet[3 * k + 1]!) * near;
        body.feet[3 * k + 2] = body.feet[3 * k + 2]! + (lift - body.feet[3 * k + 2]!) * near;
    }
}

/**
 * Which way to face a job at (`x`, `y`): as near as it can to the way it
 * comes to it with hull under it as it stands back, or that way if there is none.
 */
function facing(body: CompanionBody, design: ShipDesign, x: number, y: number, from: number, room: number): number {
    const far = length(x - body.x, y - body.y);
    const coming = !Number.isNaN(from) ? from : far > WALKS_TO ? atan2(y - body.y, x - body.x) : body.heading;
    for (let k = 0; k < 8; k++) {
        // Straight on, then further and further to either side.
        const heading = coming + (k % 2 === 0 ? 1 : -1) * ceil(k / 2) * (PI / 4);
        if (hullAt(design, x - WORKS_AHEAD * cos(heading), y - WORKS_AHEAD * sin(heading), 0, room)) return heading;
    }
    return coming;
}

/**
 * Whether there is hull to hold on to at (`x`, `y`) on `design`: a module's block, not a bell, a barrel or a claw's
 * arms, `inside` in from its edge and of one at least `room` across.
 */
export function hullAt(design: ShipDesign, x: number, y: number, inside = 0, room = 0): boolean {
    return blockAt(design, x, y, inside, room) >= 0;
}

/** The nearest place on `design` to (`x`, `y`) to hold on to (`hullAt`), at least `inside` in from the edges of its block, into `REST`. */
export function nearestHull(design: ShipDesign, hx: number, hy: number, inside = 0): void {
    let least = Infinity;
    let bestX = 0;
    let bestY = 0;
    for (let m = 0; m < design.modules.length; m++) {
        const module = design.modules[m]!;
        const mc = cos(module.angle);
        const ms = sin(module.angle);
        const dx = hx - module.x;
        const dy = hy - module.y;
        const { along, length } = blockIn(module.spec);
        const u = dx * mc + dy * ms;
        const v = dy * mc - dx * ms;
        const inL = max(0, length / 2 - inside);
        const inW = max(0, module.spec.width / 2 - inside);
        const onU = max(along - inL, min(along + inL, u));
        const onV = max(-inW, min(inW, v));
        const off = abs(u - onU) + abs(v - onV);
        if (off >= least) continue;
        least = off;
        bestX = module.x + onU * mc - onV * ms;
        bestY = module.y + onU * ms + onV * mc;
    }
    REST.x = bestX;
    REST.y = bestY;
}

/** The module whose block is so at (`x`, `y`) on `design`, the uppermost, or -1. */
export function blockAt(design: ShipDesign, x: number, y: number, inside = 0, room = 0): number {
    let at = -1;
    for (let m = 0; m < design.modules.length; m++) {
        const module = design.modules[m]!;
        if (!(min(module.spec.length, module.spec.width) >= room)) continue;
        const c = cos(module.angle);
        const s = sin(module.angle);
        const dx = x - module.x;
        const dy = y - module.y;
        const { along, length } = blockIn(module.spec);
        if (abs(dx * c + dy * s - along) > length / 2 - inside || abs(dy * c - dx * s) > module.spec.width / 2 - inside) continue;
        if (module.weaponsLayer) return m;
        if (at < 0) at = m;
    }
    return at;
}

/**
 * Winding up to a leap, in s: setting its feet, drawing back between them,
 * then rocking forward as if to go, and thinking better of it, before it does.
 */
const SETTING = 0.4;
const DRAWING_BACK = 0.45;
/** How near to the way it goes it must face to have set its feet, radians. */
const SQUARE = 0.05;
const ROCKS_AT = 0.55;
const ROCKING = 0.55;
const WINDING = SETTING + 1.25;
/** How far it draws back, m, and how much of that it rocks forward again. */
const DRAWS_BACK = 0.42;
const ROCKS = 0.62;
/** How high its middle is as it sets its feet, and drawn back to spring, m. */
const SET_HEIGHT = 0.74;
const DRAWN_HEIGHT = 0.4;

/**
 * Wind up a step more to leap off at `speed` along `aim`, in its hull's frame.
 * Says whether it has sprung: it has then come up to speed as it passes where
 * it stood, its feet still on the hull.
 */
export function winds(body: CompanionBody, aim: number, speed: number, dt: number): boolean {
    body.aim = aim;
    body.springs = speed;
    // Its feet are set only once it faces the way it goes, with every leg clear of the next.
    const set = body.winding + dt < SETTING || body.winding >= SETTING || squared(body);
    if (set) body.winding += dt;
    return windsIn(body, speed) <= 0;
}

function squared(body: CompanionBody): boolean {
    if (abs(normalizeAngle(body.aim - body.heading)) > SQUARE) return false;
    for (let k = 0; k < COMPANION_LEGS; k++) if (body.doing[k] === Foot.Planted && strayed(body, k)) return false;
    return true;
}

/** How long until it springs, wound up as far as it is, s. */
export const windsIn = (body: CompanionBody, speed: number): number => WINDING + springTime(speed) - body.winding;

/** How long it takes to come up to `speed` evenly from drawn back to where it stood, s. */
const springTime = (speed: number): number => (2 * DRAWS_BACK) / speed;

export function windUp(body: CompanionBody, design: ShipDesign, x: number, y: number, dt: number): void {
    const t = body.winding;
    if (t < SETTING) {
        const down = min(1, t / SETTING);
        walkTo(body, design, x, y, body.aim, dt);
        body.height = STANDING_HEIGHT + (SET_HEIGHT - STANDING_HEIGHT) * down;
        return;
    }
    const drawn = min(1, (t - SETTING) / DRAWING_BACK);
    let back = drawn * drawn * (3 - 2 * drawn);
    const rock = sin(PI * max(0, min(1, (t - SETTING - ROCKS_AT) / ROCKING)));
    back *= 1 - ROCKS * rock * rock;
    let height = SET_HEIGHT + (DRAWN_HEIGHT - SET_HEIGHT) * back;
    const sprung = max(0, t - WINDING) / springTime(body.springs);
    if (sprung > 0) {
        back = 1 - sprung * sprung;
        height = DRAWN_HEIGHT + (SET_HEIGHT - DRAWN_HEIGHT) * min(1, sprung);
    }
    body.heading += max(-TURNING * dt, min(TURNING * dt, normalizeAngle(body.aim - body.heading)));
    body.x = x - DRAWS_BACK * back * cos(body.aim);
    body.y = y - DRAWS_BACK * back * sin(body.aim);
    body.height = height;
    moveFeet(body, design, 0, 0, STEP_TIME, dt);
}

/** Hanging from its hold once it has stopped: how high its middle is, m, and how long it does, s. */
const HANGING_HEIGHT = 0.6;
const HANGS_FOR = 0.6;
/** Then getting every foot under it, s, or up to `FINDS_SLOWLY` times as long while any is still not down. */
const FINDS_FEET_FOR = 0.5;
const FINDS_SLOWLY = 5;
/** Then staying where it is, still low and a little rattled, s: when in that it shakes itself, for how long, how far round, radians, and how often a second. */
const RATTLED_FOR = 1.2;
const RATTLED_HEIGHT = 0.72;
const SHAKES_AT = 0.3;
const SHAKES_FOR = 0.5;
const SHAKES = 0.09;
const SHAKING = 7;
/** And how long the last of that is, getting back up to its full height, s. */
const GETS_UP_IN = 0.4;
export const RECOVERS_IN = HANGS_FOR + FINDS_FEET_FOR + RATTLED_FOR;

/** How fast it eases itself over the feet that have hold, m/s, at the most and for each metre there is still to go, and how fast it turns to, rad/s; and slower than this it is done, m/s. */
const EASES = 0.9;
const EASING = 5;
const EASES_ROUND = 0.8;
const EASED = 0.1;

/** How much more it minds a foot having no hull where it would rest than one that has hold being off where it would; and how far in from an edge it would have it, m. */
const MINDS_NO_HULL = 8;
const IN_FROM_EDGE = 0.1;
/** How many times over it is worked out how far to pull back, each from the last. */
const PULLS = 4;

/**
 * Where its body stands best, and how far round from how it faces: as
 * naturally as it can over the feet that have hold, but pulled back over the
 * hull, for there to be some where the rest would go. Where it is with no hold.
 */
const OVER = { x: 0, y: 0, turn: 0 };
function overHolds(body: CompanionBody, design: ShipDesign): void {
    const { feet, doing } = body;
    OVER.x = body.x;
    OVER.y = body.y;
    OVER.turn = 0;
    let n = 0;
    let fx = 0;
    let fy = 0;
    let rx = 0;
    let ry = 0;
    for (let k = 0; k < COMPANION_LEGS; k++) {
        if (doing[k] !== Foot.Gripping) continue;
        footRest(k, 0, 0, body.heading, 0);
        n++;
        fx += feet[3 * k]!;
        fy += feet[3 * k + 1]!;
        rx += REST.x;
        ry += REST.y;
    }
    if (n === 0) return;
    fx /= n;
    fy /= n;
    rx /= n;
    ry /= n;
    // The turn that best lays where those feet rest on where they are.
    let across = 0;
    let along = 0;
    for (let k = 0; k < COMPANION_LEGS; k++) {
        if (doing[k] !== Foot.Gripping) continue;
        footRest(k, 0, 0, body.heading, 0);
        const dx = feet[3 * k]! - fx;
        const dy = feet[3 * k + 1]! - fy;
        along += (REST.x - rx) * dx + (REST.y - ry) * dy;
        across += (REST.x - rx) * dy - (REST.y - ry) * dx;
    }
    if (n > 1) OVER.turn = atan2(across, along);
    const c = cos(OVER.turn);
    const s = sin(OVER.turn);
    OVER.x = fx - (rx * c - ry * s);
    OVER.y = fy - (rx * s + ry * c);
    const heading = body.heading + OVER.turn;
    const holdX = OVER.x;
    const holdY = OVER.y;
    for (let pull = 0; pull < PULLS; pull++) {
        let dx = n * (holdX - OVER.x);
        let dy = n * (holdY - OVER.y);
        let minds = n;
        for (let k = 0; k < COMPANION_LEGS; k++) {
            if (doing[k] === Foot.Gripping) continue;
            footRest(k, OVER.x, OVER.y, heading, 0);
            const restX = REST.x;
            const restY = REST.y;
            if (hullAt(design, restX, restY)) continue;
            nearestHull(design, restX, restY, IN_FROM_EDGE);
            dx += MINDS_NO_HULL * (REST.x - restX);
            dy += MINDS_NO_HULL * (REST.y - restY);
            minds += MINDS_NO_HULL;
        }
        OVER.x += dx / minds;
        OVER.y += dy / minds;
    }
}

/** One step of easing its body over the feet that have hold, stepping the rest under it. Says whether it is as good as there, or held back by a leg. */
function easeOver(body: CompanionBody, design: ShipDesign, dt: number): boolean {
    const { x, y, heading } = body;
    overHolds(body, design);
    const far = length(OVER.x - x, OVER.y - y);
    const go = far > 0 ? min(1, (min(EASES, EASING * far) * dt) / far) : 0;
    const turn = max(-EASES_ROUND * dt, min(EASES_ROUND * dt, OVER.turn));
    // Both at once, or failing that whichever of them the legs that have hold will let it.
    for (let attempt = 0; attempt < 4; attempt++) {
        const moves = attempt === 0 || attempt === 1;
        const turns = attempt === 0 || attempt === 2;
        body.x = x + (moves ? (OVER.x - x) * go : 0);
        body.y = y + (moves ? (OVER.y - y) * go : 0);
        body.heading = heading + (turns ? turn : 0);
        if (!holdsBack(body, x, y, heading)) break;
    }
    const vx = (body.x - x) / dt;
    const vy = (body.y - y) / dt;
    stepFeet(body, design, vx, vy, (body.heading - heading) / dt, dt);
    return length(vx, vy) < EASED;
}

/** Whether a leg that has hold is out as far as it goes, and further than with its body at (`x`, `y`) facing `heading`. */
function holdsBack(body: CompanionBody, x: number, y: number, heading: number): boolean {
    for (let k = 0; k < COMPANION_LEGS; k++)
        if (body.doing[k] === Foot.Gripping && stretched(body, k) && furtherOff(body, k, x, y, heading)) return true;
    return false;
}

/** Whether leg `k`'s hip is further from its foot than with its body at (`x`, `y`) facing `heading`. */
function furtherOff(body: CompanionBody, k: number, x: number, y: number, heading: number): boolean {
    const footX = body.feet[3 * k]!;
    const footY = body.feet[3 * k + 1]!;
    hipOf(k, x, y, heading);
    const was = length(footX - REST.x, footY - REST.y);
    hipOf(k, body.x, body.y, body.heading);
    return length(footX - REST.x, footY - REST.y) > was;
}

/** Whether every foot is down, or held up with no hull in reach. */
function settled(body: CompanionBody, design: ShipDesign): boolean {
    const { doing } = body;
    for (let k = 0; k < COMPANION_LEGS; k++)
        if (doing[k] !== Foot.Planted && doing[k] !== Foot.Gripping && (doing[k] !== Foot.Up || behind(body, design, k) > 0)) return false;
    return true;
}

/** How far round it has shaken itself, `t` s into being rattled, radians. */
function shaken(t: number): number {
    const share = (t - SHAKES_AT) / SHAKES_FOR;
    if (!(share > 0 && share < 1)) return 0;
    const swell = sin(PI * share);
    return SHAKES * swell * swell * sin(2 * PI * SHAKING * (t - SHAKES_AT));
}

/**
 * One step of getting over a skid, having stopped at (`x`, `y`): hanging from
 * what has hold, its other legs thrown on ahead, then easing its body over the
 * feet that have hold as it gets the rest down, then shaking itself. Those
 * never let go until it is over it.
 */
export function recover(body: CompanionBody, design: ShipDesign, x: number, y: number, dt: number): void {
    const { feet, doing } = body;
    const since = RECOVERS_IN - body.recovering;
    for (let k = 0; k < COMPANION_LEGS; k++) {
        // One still dragging as it stopped has hold now that it is not.
        if (doing[k] === Foot.Scraping) doing[k] = Foot.Gripping;
        else if (doing[k] === Foot.Glancing) doing[k] = Foot.Up;
    }
    if (since >= HANGS_FOR) {
        const rattled = since - HANGS_FOR - FINDS_FEET_FOR;
        // Its feet stay put as it shakes, and are seen to again as it gets up.
        let done = true;
        if (rattled < 0) done = easeOver(body, design, dt) && settled(body, design);
        else if (rattled < RATTLED_FOR - GETS_UP_IN) {
            body.heading += shaken(rattled + dt) - shaken(rattled);
            // Any foot it ran out of time for is still got down.
            if (!settled(body, design)) stepFeet(body, design, 0, 0, 0, dt);
        } else stepFeet(body, design, 0, 0, 0, dt);
        body.recovering = max(0, body.recovering - (done ? dt : dt / FINDS_SLOWLY));
        const low = min(1, (since - HANGS_FOR) / FINDS_FEET_FOR);
        const up = max(0, min(1, 1 - (RATTLED_FOR - rattled) / GETS_UP_IN));
        body.height =
            HANGING_HEIGHT + (RATTLED_HEIGHT - HANGING_HEIGHT) * low + (STANDING_HEIGHT - RATTLED_HEIGHT) * up * up * (3 - 2 * up);
        // Over it, those that have had hold all along are free to step.
        if (body.recovering === 0) for (let k = 0; k < COMPANION_LEGS; k++) if (doing[k] === Foot.Gripping) doing[k] = Foot.Planted;
        return;
    }
    body.recovering = max(0, body.recovering - dt);
    body.x = x;
    body.y = y;
    body.height += (HANGING_HEIGHT + 0.1 * sin(15 * since) * (1 - since / HANGS_FOR) - body.height) * min(1, 16 * dt);
    const near = min(1, 14 * dt);
    let holding = 0;
    for (let k = 0; k < COMPANION_LEGS; k++) if (doing[k] === Foot.Gripping) holding++;
    for (let k = 0; k < COMPANION_LEGS; k++) {
        if (doing[k] === Foot.Gripping) {
            // One hold is enough to hang by, and two that cross are one too many.
            if (holding === 1 || !tangled(body, k)) continue;
            doing[k] = Foot.Up;
            holding--;
        }
        footRest(k, x, y, body.heading, 0);
        // Thrown on the way it was going, and settling back; or, with no hull there, out towards the nearest.
        const on = 0.7 * (1 - since / HANGS_FOR);
        REST.x += on * body.wentX;
        REST.y += on * body.wentY;
        keepWithin(k, x, y, body.heading, 0, KEEPS_IN);
        const over = hullAt(design, REST.x, REST.y);
        if (!over) reachFor(body, design, k, x, y);
        feet[3 * k] = feet[3 * k]! + (REST.x - feet[3 * k]!) * near;
        feet[3 * k + 1] = feet[3 * k + 1]! + (REST.y - feet[3 * k + 1]!) * near;
        feet[3 * k + 2] = feet[3 * k + 2]! + ((over ? 0.35 + 0.2 * on : REACHES_AT) - feet[3 * k + 2]!) * near;
    }
}

/** Put each scrape that may still have sparks in the air into `out` as a snapshot has it, in the frame of body `b`: from x, y, to x, y, its age, how hard a foot tore loose there, and which it is of all it has left. */
export function viewMarks(bodies: Bodies, body: CompanionBody, b: number, out: number[]): void {
    if (body.marked === 0 || body.marksOn !== body.frame || body.frame < 0) return;
    const from = body.frame;
    const turn = bodies.angle[from]! - bodies.angle[b]!;
    const c = from === b ? 1 : cos(turn);
    const s = from === b ? 0 : sin(turn);
    const wx = bodies.x[from]! - bodies.x[b]!;
    const wy = bodies.y[from]! - bodies.y[b]!;
    const hc = cos(bodies.angle[b]!);
    const hs = sin(bodies.angle[b]!);
    const dx = from === b ? 0 : wx * hc + wy * hs;
    const dy = from === b ? 0 : wy * hc - wx * hs;
    const { marks } = body;
    for (let n = max(0, body.marked - MARKS); n < body.marked; n++) {
        const at = MARK_STRIDE * (n % MARKS);
        const age = body.clock - marks[at + 4]!;
        if (age > MARK_SHOWS) continue;
        for (let e = 0; e < 4; e += 2) {
            const x = marks[at + e]!;
            const y = marks[at + e + 1]!;
            out.push(x * c - y * s + dx, x * s + y * c + dy);
        }
        out.push(age, marks[at + 5]!, n);
    }
}

/** Leave a scrape from (`x0`, `y0`) to (`x1`, `y1`), in its frame, `torn` where a foot tore loose. */
export function scrape(body: CompanionBody, x0: number, y0: number, x1: number, y1: number, torn: number): void {
    const { marks } = body;
    if (body.marksOn !== body.frame) {
        body.marksOn = body.frame;
        body.marked = 0;
    }
    const at = MARK_STRIDE * (body.marked++ % MARKS);
    marks[at] = x0;
    marks[at + 1] = y0;
    marks[at + 2] = x1;
    marks[at + 3] = y1;
    marks[at + 4] = body.clock;
    marks[at + 5] = torn;
}

/** How many numbers a snapshot gives each companion: the shares of its charge and metal, x, y, heading, height, tilt, how far it has leant in to work and what its tools are at (`CompanionTask`), and each foot's x, y and height. */
export const COMPANION_VIEW_STRIDE = 9 + 3 * COMPANION_LEGS;

/** Put `body` into `out` as a snapshot has it, in the frame of body `b`. */
export function viewBody(bodies: Bodies, body: CompanionBody, b: number, charge: number, metal: number, out: number[]): void {
    let c = 1;
    let s = 0;
    let dx = 0;
    let dy = 0;
    let turn = 0;
    if (body.frame !== b) {
        const from = body.frame;
        const angle = from >= 0 ? bodies.angle[from]! : 0;
        turn = angle - bodies.angle[b]!;
        c = cos(turn);
        s = sin(turn);
        const wx = (from >= 0 ? bodies.x[from]! : 0) - bodies.x[b]!;
        const wy = (from >= 0 ? bodies.y[from]! : 0) - bodies.y[b]!;
        const hc = cos(bodies.angle[b]!);
        const hs = sin(bodies.angle[b]!);
        dx = wx * hc + wy * hs;
        dy = wy * hc - wx * hs;
    }
    out.push(charge, metal, body.x * c - body.y * s + dx, body.x * s + body.y * c + dy);
    out.push(body.heading + turn, body.height, body.tilt, body.leaning, body.task);
    for (let k = 0; k < COMPANION_LEGS; k++) {
        const x = body.feet[3 * k]!;
        const y = body.feet[3 * k + 1]!;
        out.push(x * c - y * s + dx, x * s + y * c + dy, body.feet[3 * k + 2]!);
    }
}
