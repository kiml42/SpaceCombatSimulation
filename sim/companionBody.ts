import type { Bodies } from "./bodies.js";
import type { ShipDesign } from "./blueprint.js";
import { abs, cos, length, max, min, normalizeAngle, PI, sin, sqrt } from "./math.js";
import { isCompanionCore } from "./modules.js";
import { RobotMode, type Robot } from "./robots.js";
import type { Ships } from "./ships.js";
import * as shipRobotViews from "./shipRobotViews.js";
import type { World } from "./world.js";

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
const SETTLES = 0.2;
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
/** The furthest a foot is planted from its hip, as a share of what the leg reaches down to the hull. */
const AT_FULL_STRETCH = 0.97;
/** How far in from an edge a foot is planted, m. */
const FOOTING = 0.05;
/** How high a foot with no hull in reach is held, m. */
const HELD_UP = 0.35;
/** How fast its body turns, rad/s, and catches up with where it should be, m/s. */
const TURNING = 7;
const CATCHING_UP = 5;
/** Further than this from where it should be, it was put there rather than walked, m. */
const PUT_THERE = 3;

/** What a foot is doing. */
const enum Foot {
    Planted = 0,
    Stepping = 1,
    /** Held up, with nothing in reach to stand on. */
    Up = 2,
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
    /** Each foot, x, y and how high off the hull. */
    readonly feet: Float64Array;
    readonly doing: Uint8Array;
    /** Each stepping foot's step: from x, y, to x, y, and how much of it is done, 0 to 1. */
    readonly steps: Float64Array;
    /** Which set of feet stepped last: the other goes first next. */
    stepped: number;
}

export function newBody(): CompanionBody {
    return {
        frame: -1,
        design: null,
        x: NaN,
        y: NaN,
        heading: 0,
        folded: 1,
        feet: new Float64Array(3 * COMPANION_LEGS),
        doing: new Uint8Array(COMPANION_LEGS),
        steps: new Float64Array(5 * COMPANION_LEGS),
        stepped: 1,
    };
}

/** How high its middle is over the hull, `folded` from 0 to 1. */
export function companionHeight(folded: number): number {
    return STANDING_HEIGHT + (NESTLED_HEIGHT - STANDING_HEIGHT) * folded;
}

/** Which side leg `k` is on, 1 for the left, and how far back, 0 for a hand. Legs 0 to 3 are the left's. */
export const legSide = (k: number): number => (k < 4 ? 1 : -1);
export const legPlace = (k: number): number => k % 4;

/** Where a foot rests, or a hip is, from a point: into `REST`. */
export const REST = { x: 0, y: 0 };

/** Where leg `k`'s foot rests with its body at (`x`, `y`) facing `heading`, `folded` from 0 to 1, into `REST`. */
export function footRest(k: number, x: number, y: number, heading: number, folded: number): void {
    const place = legPlace(k);
    const reach = REACH * (place === 0 ? HAND : 1) * (1 + (FOLDED - 1) * folded);
    const ahead = REACHES_FROM + reach * cos(BEARINGS[place]!);
    const aside = legSide(k) * reach * sin(BEARINGS[place]!);
    turned(x, y, heading, ahead, aside);
}

function hipOf(k: number, x: number, y: number, heading: number): void {
    turned(x, y, heading, HIP_AHEAD - HIP_APART * legPlace(k), legSide(k) * HIP_ASIDE);
}

function turned(x: number, y: number, heading: number, ahead: number, aside: number): void {
    const c = cos(heading);
    const s = sin(heading);
    REST.x = x + ahead * c - aside * s;
    REST.y = y + ahead * s + aside * c;
}

/** How far across the hull leg `k` reaches from its hip, its body `height` up. */
function reachAcross(k: number, height: number): number {
    const long = (LEG_UPPER + LEG_LOWER) * (legPlace(k) === 0 ? HAND : 1) * AT_FULL_STRETCH;
    const up = height - HIP_BELOW;
    return sqrt(max(0.05, long * long - up * up));
}

/** Put it at (`x`, `y`) facing `heading`, every foot where it rests, or as near on `design` as there is hull. */
function putDown(body: CompanionBody, design: ShipDesign | null, x: number, y: number, heading: number): void {
    body.x = x;
    body.y = y;
    body.heading = heading;
    for (let k = 0; k < COMPANION_LEGS; k++) {
        footRest(k, x, y, heading, body.folded);
        const found = design === null || footing(body, design, k, x, y);
        body.feet[3 * k] = REST.x;
        body.feet[3 * k + 1] = REST.y;
        body.feet[3 * k + 2] = found ? 0 : HELD_UP;
        body.doing[k] = found ? Foot.Planted : Foot.Up;
    }
}

/**
 * Move `REST`, where leg `k`'s foot would go, to the nearest place on
 * `design` to it that the leg reaches with its body at (`x`, `y`). Says
 * whether there is one; if not, `REST` is left short, where it is held up.
 */
function footing(body: CompanionBody, design: ShipDesign, k: number, x: number, y: number): boolean {
    const wantX = REST.x;
    const wantY = REST.y;
    hipOf(k, x, y, body.heading);
    const hipX = REST.x;
    const hipY = REST.y;
    const reach = reachAcross(k, companionHeight(body.folded));
    // Not past what the leg reaches, whatever hull is there.
    const out = length(wantX - hipX, wantY - hipY);
    const short = out > reach ? reach / out : 1;
    const nearX = hipX + (wantX - hipX) * short;
    const nearY = hipY + (wantY - hipY) * short;
    let least = Infinity;
    for (let m = 0; m < design.modules.length; m++) {
        const module = design.modules[m]!;
        const halfL = module.spec.length / 2;
        const halfW = module.spec.width / 2;
        const dx = nearX - module.x;
        const dy = nearY - module.y;
        if (abs(dx) + abs(dy) > 2 * (halfL + halfW + reach)) continue;
        const c = cos(module.angle);
        const s = sin(module.angle);
        const inL = max(0, halfL - FOOTING);
        const inW = max(0, halfW - FOOTING);
        const u = dx * c + dy * s;
        const v = dy * c - dx * s;
        const onU = min(inL, max(-inL, u));
        const onV = min(inW, max(-inW, v));
        const off = length(u - onU, v - onV);
        if (off >= least) continue;
        const px = module.x + onU * c - onV * s;
        const py = module.y + onU * s + onV * c;
        if (length(px - hipX, py - hipY) > reach + 1e-6) continue;
        least = off;
        REST.x = px;
        REST.y = py;
    }
    if (least < Infinity) return true;
    REST.x = hipX + (wantX - hipX) * 0.6;
    REST.y = hipY + (wantY - hipY) * 0.6;
    return false;
}

/** Put everything of `body` in the frame of body `to` of `design`, or the world's for -1, if it is in another. */
function reframe(bodies: Bodies, body: CompanionBody, to: number, design: ShipDesign | null): void {
    if (body.frame === to) {
        // The same hull remade: its frame is its centre of mass's, which has moved.
        if (body.design !== design && body.design !== null && design !== null)
            shift(body, 1, 0, body.design.centreOfMassX - design.centreOfMassX, body.design.centreOfMassY - design.centreOfMassY);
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

/** One step of walking on `design`, towards standing at (`x`, `y`) facing `heading`. */
export function walkTo(body: CompanionBody, design: ShipDesign, x: number, y: number, heading: number, dt: number): void {
    const far = length(x - body.x, y - body.y);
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
    body.heading += max(-TURNING * dt, min(TURNING * dt, turn));
    const vx = (body.x - wasX) / dt;
    const vy = (body.y - wasY) / dt;
    stepFeet(body, design, vx, vy, dt);
}

function stepFeet(body: CompanionBody, design: ShipDesign, vx: number, vy: number, dt: number): void {
    const { feet, doing, steps } = body;
    const speed = length(vx, vy);
    const moving = speed > 0.05;
    const time = min(STEP_TIME, STEP_CARRIES / max(speed, 1e-6));
    for (let k = 0; k < COMPANION_LEGS; k++) {
        if (doing[k] === Foot.Stepping) {
            const done = min(1, steps[5 * k + 4]! + dt / time);
            steps[5 * k + 4] = done;
            const eased = done * done * (3 - 2 * done);
            feet[3 * k] = steps[5 * k]! + (steps[5 * k + 2]! - steps[5 * k]!) * eased;
            feet[3 * k + 1] = steps[5 * k + 1]! + (steps[5 * k + 3]! - steps[5 * k + 1]!) * eased;
            feet[3 * k + 2] = done < 1 ? STEP_LIFT * sin(PI * done) : 0;
            if (done >= 1) doing[k] = Foot.Planted;
        } else if (doing[k] === Foot.Up) {
            // Carried along, until it is put down with its set.
            footRest(k, body.x, body.y, body.heading, body.folded);
            footing(body, design, k, body.x, body.y);
            const near = min(1, 12 * dt);
            feet[3 * k] = feet[3 * k]! + (REST.x - feet[3 * k]!) * near + vx * dt * (1 - near);
            feet[3 * k + 1] = feet[3 * k + 1]! + (REST.y - feet[3 * k + 1]!) * near + vy * dt * (1 - near);
            feet[3 * k + 2] = feet[3 * k + 2]! + (HELD_UP - feet[3 * k + 2]!) * near;
        }
    }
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
            if (setOf(k) === set) due = behind(body, design, k) > (moving ? STRIDE : STEPS_ALONG);
        if (!due) continue;
        for (let k = 0; k < COMPANION_LEGS; k++) {
            if (setOf(k) !== set || !(behind(body, design, k) > STEPS_ALONG)) continue;
            // To where it will rest once it is down, and on past that by as much of the next stretch.
            const nextX = body.x + vx * time;
            const nextY = body.y + vy * time;
            footRest(k, nextX, nextY, body.heading, body.folded);
            REST.x += vx * time * STEP_AHEAD[legPlace(k)]!;
            REST.y += vy * time * STEP_AHEAD[legPlace(k)]!;
            if (!footing(body, design, k, nextX, nextY)) {
                doing[k] = Foot.Up;
                continue;
            }
            doing[k] = Foot.Stepping;
            body.stepped = set;
            steps[5 * k] = feet[3 * k]!;
            steps[5 * k + 1] = feet[3 * k + 1]!;
            steps[5 * k + 2] = REST.x;
            steps[5 * k + 3] = REST.y;
            steps[5 * k + 4] = 0;
            if (set === 0) stepping0 = true;
            else stepping1 = true;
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
    return out > reachAcross(k, companionHeight(body.folded)) + 1e-6;
}

/** How far leg `k`'s foot is from the best place for it now, m: nought for one held up with nowhere to go. */
function behind(body: CompanionBody, design: ShipDesign, k: number): number {
    const { feet } = body;
    footRest(k, body.x, body.y, body.heading, body.folded);
    const up = body.doing[k] === Foot.Up;
    if (!up && stretched(body, k)) return STRIDE + STEPS_ALONG;
    // Near enough to where it would be with hull all round: no need to look for any.
    if (!up && length(REST.x - feet[3 * k]!, REST.y - feet[3 * k + 1]!) <= STEPS_ALONG) return 0;
    if (!footing(body, design, k, body.x, body.y)) return up ? 0 : Infinity;
    return up ? Infinity : length(REST.x - feet[3 * k]!, REST.y - feet[3 * k + 1]!);
}

/** Scratch: the one robot being placed, where a list of them is wanted. */
const LONE: Robot[] = [];

/** Every companion's body, a step on, once where each is going is settled. */
export function tendBodies(ships: Ships, world: World): void {
    if (ships.robots.companions === 0) return;
    const bodies = world.bodies;
    for (let b = 0; b < bodies.highWater; b++) {
        const robots = ships.robots.on(b);
        const design = ships.hullDesign[b];
        if (robots === null || design === null || design === undefined || bodies.alive[b] === 0) continue;
        for (let r = 0; r < robots.length; r++) {
            const robot = robots[r]!;
            if (robot.body === null) continue;
            const pilot = ships.pilotAt(b, robot.bay);
            ships.placeOwner = pilot >= 0 ? pilot : ships.shipByBody[b]!;
            ships.placeHull = b;
            if (robot.away >= 0) walkAway(ships, bodies, robots, r, world.dt);
            else tendBody(ships, bodies, b, design, robots, r, world.dt);
        }
    }
    for (const { robot } of ships.stranded) {
        if (robot.body === null) continue;
        LONE[0] = robot;
        ships.placeOwner = robot.away;
        ships.placeHull = ships.alive[robot.away] === 1 ? bodies.indexOf(ships.bodyIds[robot.away]!) : -1;
        walkAway(ships, bodies, LONE, 0, world.dt);
    }
    for (const leaper of ships.leapers) {
        const { robot } = leaper;
        const body = robot.body;
        if (body === null) continue;
        body.folded = 0;
        LONE[0] = robot;
        ships.placeOwner = leaper.home;
        ships.placeHull = bodies.indexOf(ships.bodyIds[leaper.home]!);
        if (leaper.on >= 0) walkAway(ships, bodies, LONE, 0, world.dt);
        else {
            reframe(bodies, body, -1, null);
            putDown(body, null, leaper.x, leaper.y, leaper.angle);
        }
    }
}

/** Robot `r` of `robots`, out on another hull than its own ship's: a rock, or a wreck. */
function walkAway(ships: Ships, bodies: Bodies, robots: readonly Robot[], r: number, dt: number): void {
    const robot = robots[r]!;
    const cb = ships.alive[robot.away] === 1 ? bodies.indexOf(ships.bodyIds[robot.away]!) : -1;
    if (cb < 0 || robot.awayDesign === null || robot.awayDesign.modules[robot.at] === undefined) return;
    robot.body!.folded = 0;
    tendBody(ships, bodies, cb, robot.awayDesign, robots, r, dt);
}

function tendBody(ships: Ships, bodies: Bodies, b: number, design: ShipDesign, robots: readonly Robot[], r: number, dt: number): void {
    const robot = robots[r]!;
    const body = robot.body!;
    reframe(bodies, body, b, design);
    const home = robot.mode === RobotMode.Berthed;
    if (robot.away < 0) body.folded = home ? min(1, body.folded + dt / RISING_TIME) : max(0, body.folded - dt / RISING_TIME);
    const module = design.modules[robot.at]!;
    let heading = shipRobotViews.robotPlace(ships, design, robots, r);
    // Home, it turns to face ahead, and shuffles forward as it settles so its abdomen is on the pad too.
    if (robot.away < 0 && robot.at === robot.bay && isCompanionCore(module.spec) && home) heading = module.angle;
    const ahead = SETTLES * body.folded;
    walkTo(
        body,
        design,
        module.x + ships.robotDx + ahead * cos(module.angle),
        module.y + ships.robotDy + ahead * sin(module.angle),
        heading,
        dt,
    );
}

/** How many numbers a snapshot gives each companion: the shares of its charge and metal, x, y, heading, height, tilt, and each foot's x, y and height. */
export const COMPANION_VIEW_STRIDE = 7 + 3 * COMPANION_LEGS;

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
    out.push(
        charge,
        metal,
        body.x * c - body.y * s + dx,
        body.x * s + body.y * c + dy,
        body.heading + turn,
        companionHeight(body.folded),
        0,
    );
    for (let k = 0; k < COMPANION_LEGS; k++) {
        const x = body.feet[3 * k]!;
        const y = body.feet[3 * k + 1]!;
        out.push(x * c - y * s + dx, x * s + y * c + dy, body.feet[3 * k + 2]!);
    }
}
