import type { Beams } from "./beams.js";
import type { Bodies } from "./bodies.js";
import { originOf, type DesignModule, type ShipDesign } from "./blueprint.js";
import { RECOVERS_IN, REST, winds, windsIn } from "./companionBody.js";
import { FREE_AFTER, nearestTo } from "./companionJump.js";
import { meetHull, skidOn, SLIDE, WEIGHT_BEHIND } from "./companionSkid.js";
import { DISASSEMBLY_WASTE, REPAIR_ENERGY_PER_JOULE } from "./damage.js";
import { abs, atan2, cos, length, max, min, sin, sqrt } from "./math.js";
import { blockIn, ROBOT_SPEED, robotMassIn } from "./modules.js";
import { NONE } from "./none.js";
import type { Projectiles } from "./projectiles.js";
import { buildWork } from "./rebuild.js";
import { crawl, footholdOf, loadOf, pathTo, robotOn, RobotMode, roomToStand, spot, spotOn, workRate, type Robot } from "./robots.js";
import * as shipBreakup from "./shipBreakup.js";
import * as shipRebuild from "./shipRebuild.js";
import { berthSpot, robotPlace } from "./shipRobotViews.js";
import * as shipRobots from "./shipRobots.js";
import type { Rng } from "./rng.js";
import type { Ships } from "./ships.js";
import type { World } from "./world.js";

/**
 * The campaign's companion crossing open space to a wreck and back, to take
 * a part its ship's job names (`Ships.fetching`).
 *
 * It pushes off as hard as its legs can and has nothing to steer with after,
 * so a leap is a straight line, thrown a little off, and may miss. It weighs
 * that up first (`weigh`), and goes only when a miss is very unlikely; until
 * then it says what its ship should do about it. Off its ship it is in no
 * hull's robots but in `Ships.leapers`: flying, on the wreck, or adrift until
 * its ship comes for it. What it pushes off from or lands on feels it.
 */

/** Off its ship: on its way across, on another hull, or adrift. */
export interface Leaper {
    robot: Robot;
    /** The ship it belongs to, and comes home to. */
    readonly home: number;
    /** What it weighs, less what it carries, kg. */
    readonly kg: number;
    /** The ship whose hull it stands on, or -1 in open space. */
    on: number;
    /** The ship it leapt for. */
    goal: number;
    /** The ship whose hull it pushed off from and is not yet clear of, or -1. */
    leaving: number;
    /** Whether it has gone past what it leapt for. */
    adrift: boolean;
    /** Where it is, world frame, whether flying or stood on a hull, and which way it faces. */
    x: number;
    y: number;
    vx: number;
    vy: number;
    angle: number;
    /** How fast it turns, rad/s, having pushed off unevenly. */
    spin: number;
    /** How long it has been in open space, and adrift, s. */
    aloft: number;
    lost: number;
    /** The ship whose hull it is skidding over, coming in to land, or -1, and for how long, s. */
    over: number;
    skidded: number;
    /** Set where it is off its ship by no leap of its own, the part under it destroyed or broken off, until it leaps again. */
    cast?: boolean;
}

/** A companion on a body about to come apart: where it stands and how fast that goes, world frame. */
export interface Stood {
    readonly robot: Robot;
    readonly home: number;
    /** Off its ship already, on a wreck. */
    readonly leaper: Leaper | null;
    readonly kg: number;
    readonly x: number;
    readonly y: number;
    readonly vx: number;
    readonly vy: number;
    readonly angle: number;
}

/** What a companion's job sends it to take, and off which wreck. */
export interface Fetch {
    readonly from: number;
    readonly kind: string;
}

/** What the companion needs of its ship before it can leap. */
export const enum LeapAsks {
    Nothing = 0,
    Closer = 1,
    Slower = 2,
}

/** How fast it pushes off carrying nothing, m/s; with a load, the same push is slower. */
const LEAP_SPEED = 2.5;
/** The most a leap goes wide by, as a share of how far it is, and of how far its mark moves while it is on its way. */
const LEAP_WIDE = 0.05;
const LEAP_MISJUDGED = 0.3;
/** The likeliest miss it will chance. */
const LEAP_MISS = 0.002;
/** The fastest it will land, over the speed it leapt at, m/s. */
const LEAP_CLOSING = 1;
/** How fast it sets itself spinning as it pushes off, rad/s, either way round, and how much of that it varies by either side. */
const LEAP_SPIN = 0.96;
const LEAP_SPIN_SPREAD = 0.35;
/** The longest it skids before it is taken to have stopped, s. */
const LONGEST_SKID = 8;
/** How near a hull it must pass to catch hold, m, and how near its own ship must bring it once it is adrift. */
const LEAP_GRAB = 0.5;
const LEAP_RESCUE = 2;
/** How much nearer the line between the two middles somewhere else must be to walk there to leap from, m. */
const LEAP_STRAIGHTER = 0.4;
/** How fast one is thrown off a hull as the part under it is destroyed, m/s. */
const THROWN_AT = 1;
/** How long one adrift may still not take hold of the hull it came off, s. */
const CLEAR_AFTER = 4;
/** Carried round faster than this by a spinning piece, it lets go rather than leap once its ship is as near as this, skin to skin, and as steady, m/s and m. */
const SPUN_OFF_AT = 1.2;
const BESIDE = 15;
const STEADY_BESIDE = 1.5;
/** How long a part may have left, burning as fast as it is, for the companion to wait rather than step onto it, s. */
const BURNS_THROUGH_IN = 3;
/** How far off what hits it passes its middle, m. */
const LEAPER_RADIUS = 0.7;

/** How far body-frame point (`x`, `y`) is from the walls of module `m`'s block, which is what can be held on to, m: nought inside them. */
function gapTo(m: DesignModule, x: number, y: number): number {
    const c = cos(m.angle);
    const s = sin(m.angle);
    const dx = x - m.x;
    const dy = y - m.y;
    const block = blockIn(m.spec);
    return length(max(0, abs(dx * c + dy * s - block.along) - block.length / 2), max(0, abs(dy * c - dx * s) - m.spec.width / 2));
}

/** Whether the line from (`x0`, `y0`) to (`x1`, `y1`), body frame, crosses module `m`. */
function crosses(m: DesignModule, x0: number, y0: number, x1: number, y1: number): boolean {
    const c = cos(m.angle);
    const s = sin(m.angle);
    const ax = (x0 - m.x) * c + (y0 - m.y) * s;
    const ay = (y0 - m.y) * c - (x0 - m.x) * s;
    const dx = (x1 - x0) * c + (y1 - y0) * s;
    const dy = (y1 - y0) * c - (x1 - x0) * s;
    let from = 0;
    let to = 1;
    for (let axis = 0; axis < 2; axis++) {
        const a = axis === 0 ? ax : ay;
        const d = axis === 0 ? dx : dy;
        const half = (axis === 0 ? m.spec.length : m.spec.width) / 2;
        if (d === 0) {
            if (abs(a) >= half) return false;
            continue;
        }
        const t0 = (-half - a) / d;
        const t1 = (half - a) / d;
        from = max(from, min(t0, t1));
        to = min(to, max(t0, t1));
    }
    return from < to;
}

/** How wide a mark a hull's blocks are, seen along body-frame bearing (`ux`, `uy`): from its middle to the nearer of its sides, m. */
function halfWidth(design: ShipDesign, ux: number, uy: number): number {
    let left = 0;
    let right = 0;
    for (const m of design.modules) {
        const c = cos(m.angle);
        const s = sin(m.angle);
        const block = blockIn(m.spec);
        const mid = (m.y + s * block.along) * ux - (m.x + c * block.along) * uy;
        const half = (abs(s * ux - c * uy) * block.length + abs(c * ux + s * uy) * m.spec.width) / 2;
        left = max(left, half - mid);
        right = max(right, half + mid);
    }
    return min(left, right);
}

/** Where a robot stands on module `m`, body frame, into `STAND`. */
const STAND = { x: 0, y: 0 };
function standOn(design: ShipDesign, m: number, tag: number): void {
    spotOn(design, m, tag);
    STAND.x = design.modules[m]!.x + spot.x;
    STAND.y = design.modules[m]!.y + spot.y;
}

/** Where `robot` stands on module `m` of body `b`, a hull it is aboard or not, body frame, into `STAND`: on the module it berths in, its berth. */
function standIn(ships: Ships, b: number, m: number, robot: Robot): void {
    const design = ships.hullDesign[b]!;
    const aboard: readonly Robot[] = robot.away < 0 && m === robot.bay ? (ships.robots.on(b) ?? NONE) : NONE;
    const r = aboard.indexOf(robot);
    if (r < 0) {
        standOn(design, m, robot.tag);
        return;
    }
    berthSpot(ships, design, m, aboard, r);
    STAND.x = design.modules[m]!.x + ships.spotX;
    STAND.y = design.modules[m]!.y + ships.spotY;
}

/**
 * How far ahead a leap is weighed up for, s: it takes a while to wind up to
 * one, in which a hull that is turning, or drifting, will have moved on.
 */
let ahead = 0;
const xOf = (bodies: Bodies, b: number): number => bodies.x[b]! + bodies.vx[b]! * ahead;
const yOf = (bodies: Bodies, b: number): number => bodies.y[b]! + bodies.vy[b]! * ahead;
const angleOf = (bodies: Bodies, b: number): number => bodies.angle[b]! + bodies.angularVel[b]! * ahead;

/** A leap weighed up: from where, moving how, the way to push off, and how far off it may go, for `leap`. */
const PLAN = { x: 0, y: 0, vx: 0, vy: 0, ux: 0, uy: 0, speed: 0, far: 0, wide: 0 };

/** How fast `robot`, `kg` of it, leaps with what it carries, m/s. */
const speedOf = (robot: Robot, kg: number): number => LEAP_SPEED * sqrt(kg / (kg + robot.cargo + robot.cargoFuel));

/**
 * Weigh up a leap by `robot`, `kg` of it, off module `m` of body `b` to the
 * middle of body `tb`, into `PLAN`, and say what would have to change first.
 */
function weigh(ships: Ships, bodies: Bodies, b: number, m: number, robot: Robot, kg: number, tb: number): LeapAsks {
    standIn(ships, b, m, robot);
    const c = cos(angleOf(bodies, b));
    const s = sin(angleOf(bodies, b));
    const hx = STAND.x + robot.offX;
    const hy = STAND.y + robot.offY;
    const rx = hx * c - hy * s;
    const ry = hx * s + hy * c;
    PLAN.x = xOf(bodies, b) + rx;
    PLAN.y = yOf(bodies, b) + ry;
    PLAN.vx = bodies.vx[b]! - bodies.angularVel[b]! * ry;
    PLAN.vy = bodies.vy[b]! + bodies.angularVel[b]! * rx;
    PLAN.speed = speedOf(robot, kg);
    const dx = xOf(bodies, tb) - PLAN.x;
    const dy = yOf(bodies, tb) - PLAN.y;
    const wx = bodies.vx[tb]! - PLAN.vx;
    const wy = bodies.vy[tb]! - PLAN.vy;
    // Too far to be sure of however still the two are, which is the first thing to put right.
    const gap = length(dx, dy);
    if (!sure(markOf(ships, bodies, tb, dx / gap, dy / gap, gap / PLAN.speed), LEAP_WIDE * gap)) return LeapAsks.Closer;
    // When its mark and it are in one place: |d + w t| = speed t.
    const drift = length(wx, wy);
    const a = PLAN.speed * PLAN.speed - drift * drift;
    if (!(a > 0)) return LeapAsks.Slower;
    const half = dx * wx + dy * wy;
    const time = (half + sqrt(half * half + a * gap * gap)) / a;
    PLAN.ux = (dx + wx * time) / (PLAN.speed * time);
    PLAN.uy = (dy + wy * time) / (PLAN.speed * time);
    PLAN.far = PLAN.speed * time;
    PLAN.wide = LEAP_WIDE * PLAN.far + LEAP_MISJUDGED * drift * time;
    // The way it comes in, over its mark.
    const ix = PLAN.ux * PLAN.speed - wx;
    const iy = PLAN.uy * PLAN.speed - wy;
    const inward = length(ix, iy);
    if (inward > PLAN.speed + LEAP_CLOSING || !sure(markOf(ships, bodies, tb, ix / inward, iy / inward, time), PLAN.wide))
        return LeapAsks.Slower;
    return LeapAsks.Nothing;
}

/** How far to the side of the middle of body `tb` it can come in and still catch hold, going the way (`ux`, `uy`), m: as it will have turned to be in `time` s. */
function markOf(ships: Ships, bodies: Bodies, tb: number, ux: number, uy: number, time: number): number {
    const angle = angleOf(bodies, tb) + bodies.angularVel[tb]! * time;
    const c = cos(angle);
    const s = sin(angle);
    return halfWidth(ships.hullDesign[tb]!, ux * c + uy * s, uy * c - ux * s) + LEAP_GRAB;
}

/** Whether a leap up to `wide` off its mark is likely enough to land within `mark` of it: the sum of two even throws, so far out is unlikely. */
function sure(mark: number, wide: number): boolean {
    const past = 1 - mark / wide;
    return !(past > 0) || past * past <= LEAP_MISS;
}

/**
 * Whether nothing of body `b`'s hull is between where a robot stands on
 * module `m` and the middle of body `tb`.
 */
function inTheClear(ships: Ships, bodies: Bodies, b: number, m: number, robot: Robot, tb: number): boolean {
    const design = ships.hullDesign[b]!;
    const c = cos(angleOf(bodies, b));
    const s = sin(angleOf(bodies, b));
    const dx = xOf(bodies, tb) - xOf(bodies, b);
    const dy = yOf(bodies, tb) - yOf(bodies, b);
    standIn(ships, b, m, robot);
    for (let k = 0; k < design.modules.length; k++)
        if (k !== m && crosses(design.modules[k]!, STAND.x, STAND.y, dx * c + dy * s, dy * c - dx * s)) return false;
    return true;
}

/**
 * The module of body `b` to leap for body `tb` from, of those `dist` can be
 * walked to, or -1: with nothing in the way, and nearest the line between
 * the two middles, so that pushing off turns the hull least. Already on one
 * about as good, `at`, it stays there. With something in the way from all of
 * them, it goes from the furthest out that way, over the corner of whatever is.
 */
function padFor(ships: Ships, bodies: Bodies, b: number, robot: Robot, tb: number, dist: Float64Array): number {
    const design = ships.hullDesign[b]!;
    const c = cos(angleOf(bodies, b));
    const s = sin(angleOf(bodies, b));
    const wx = xOf(bodies, tb) - xOf(bodies, b);
    const wy = yOf(bodies, tb) - yOf(bodies, b);
    const far = length(wx, wy);
    const ux = (wx * c + wy * s) / far;
    const uy = (wy * c - wx * s) / far;
    // Winding up, it has chosen: another about as good is no reason to start again.
    if ((robot.body?.winding ?? 0) > 0 && Number.isFinite(dist[robot.at]!) && inTheClear(ships, bodies, b, robot.at, robot, tb))
        return robot.at;
    let best = -1;
    let least = Infinity;
    let outermost = -1;
    let furthest = -Infinity;
    for (let m = 0; m < design.modules.length; m++) {
        if (!Number.isFinite(dist[m]!)) continue;
        standIn(ships, b, m, robot);
        const out = STAND.x * ux + STAND.y * uy + (m === robot.at ? LEAP_STRAIGHTER : 0);
        if (out > furthest) {
            outermost = m;
            furthest = out;
        }
        if (!inTheClear(ships, bodies, b, m, robot, tb)) continue;
        const off = abs(STAND.x * uy - STAND.y * ux) - (m === robot.at ? LEAP_STRAIGHTER : 0);
        if (off < least) {
            best = m;
            least = off;
        }
    }
    return best < 0 ? outermost : best;
}

/** The body of ship `i`, or -1 for one that is gone. */
function bodyOf(ships: Ships, bodies: Bodies, i: number): number {
    return i >= 0 && ships.alive[i] === 1 ? bodies.indexOf(ships.bodyIds[i]!) : -1;
}

/** The module ship `owner`'s companion is to take off body `tb`, or -1: one that comes off without cutting the rest loose. */
function prize(ships: Ships, tb: number, owner: number, kind: string): number {
    const design = ships.hullDesign[tb]!;
    for (let m = 0; m < design.modules.length; m++) {
        const origin = originOf(design, m);
        if (origin.design.modules[origin.module]!.spec.kind !== kind) continue;
        if (shipRobots.onRock(ships, tb, m, owner) && shipRebuild.comesOff(ships, owner, tb, design, m)) return m;
    }
    return -1;
}

/**
 * The body of the wreck ship `owner`'s companion, bay on body `b`, has still
 * to take something off, or -1: none to go to, or hooked to its own hull,
 * where it walks.
 */
function wreckFor(ships: Ships, bodies: Bodies, b: number, owner: number): number {
    const fetch = ships.fetching[owner];
    if (fetch === undefined || fetch === null) return -1;
    const tb = bodyOf(ships, bodies, fetch.from);
    return tb < 0 || tb === b || ships.hullDesign[tb] == null || prize(ships, tb, owner, fetch.kind) < 0 ? -1 : tb;
}

/** Weigh up what follows for when `robot`, `kg` of it, will spring. */
function foresee(robot: Robot, kg: number): void {
    ahead = robot.body === null ? 0 : max(0, windsIn(robot.body, speedOf(robot, kg)));
}

/**
 * Wind `robot`, on its module of body `b`, up a step more to leap for body
 * `tb`, while the leap will be good once it springs (`foresee`). Says whether
 * it is off, with `PLAN` as it is now.
 */
function ready(ships: Ships, bodies: Bodies, b: number, robot: Robot, owner: number, kg: number, tb: number, dt: number): boolean {
    ships.leapAsks[owner] = weigh(ships, bodies, b, robot.at, robot, kg, tb);
    if (ships.leapAsks[owner] !== LeapAsks.Nothing || !wound(ships, bodies, b, robot, dt)) return false;
    ahead = 0;
    ships.leapAsks[owner] = weigh(ships, bodies, b, robot.at, robot, kg, tb);
    return ships.leapAsks[owner] === LeapAsks.Nothing;
}

/** Send the companion of ship `owner`, home on body `b`, out to where it leaps from, once the leap looks good. */
export function sendLeaping(ships: Ships, b: number, design: ShipDesign, robot: Robot, owner: number): void {
    const bodies = ships.bodyStore!;
    const tb = wreckFor(ships, bodies, b, owner);
    if (tb < 0) return;
    const { dist, prev } = shipRobots.walkScratch(ships, design.modules.length);
    shipRobots.walkFrom(ships, b, design, robot, owner, dist, prev);
    const kg = robotMassIn(design.modules[robot.bay]!.spec);
    foresee(robot, kg);
    const pad = padFor(ships, bodies, b, robot, tb, dist);
    if (pad < 0) return;
    ships.leapAsks[owner] = weigh(ships, bodies, b, pad, robot, kg, tb);
    if (ships.leapAsks[owner] !== LeapAsks.Nothing) return;
    robot.bound = ships.fetching[owner]!.from;
    robot.target = pad;
    robot.strip = false;
    setOut(robot, pathTo(prev, dist, pad), RobotMode.Out);
}

function setOut(robot: Robot, path: Int32Array | null, mode: RobotMode): void {
    robot.leg = 0;
    robot.along = 0;
    robot.path = path !== null && path.length > 1 ? path : null;
    robot.mode = robot.path === null && mode === RobotMode.Out ? RobotMode.Working : mode;
}

/** The companion of ship `owner`, bay on body `b`, where it was to leap from: off, if the leap still looks good, and no longer one of `robots`. */
export function atThePad(
    ships: Ships,
    b: number,
    design: ShipDesign,
    robots: Robot[],
    robot: Robot,
    owner: number,
    rng: Rng,
    dt: number,
): void {
    const bodies = ships.bodyStore!;
    const tb = wreckFor(ships, bodies, b, owner);
    if (tb < 0) {
        robot.bound = -1;
        robot.target = -1;
        shipRobots.sendHome(ships, b, design, robot, owner, robot.at);
        return;
    }
    const { dist, prev } = shipRobots.walkScratch(ships, design.modules.length);
    shipRobots.walkFrom(ships, b, design, robot, owner, dist, prev);
    const kg = robotMassIn(design.modules[robot.bay]!.spec);
    foresee(robot, kg);
    const pad = padFor(ships, bodies, b, robot, tb, dist);
    if (pad < 0) return;
    if (pad !== robot.at) {
        robot.target = pad;
        setOut(robot, pathTo(prev, dist, pad), RobotMode.Out);
        return;
    }
    if (!ready(ships, bodies, b, robot, owner, kg, tb, dt)) return;
    const goal = robot.bound;
    const inertia = bodies.inertia[b]!;
    ships.robots.lose(b, robots.indexOf(robot));
    const leaper: Leaper = {
        robot,
        home: owner,
        kg,
        on: -1,
        goal,
        leaving: owner,
        adrift: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        angle: 0,
        spin: 0,
        aloft: 0,
        lost: 0,
        over: -1,
        skidded: 0,
    };
    ships.leapers.push(leaper);
    pushOff(ships, bodies, b, leaper, inertia, rng);
}

/** A companion off ship `home` that has not leapt, standing on ship `on`'s hull, or -1 in open space. */
function offShip(ships: Ships, was: Stood, on: number): Leaper {
    const leaper: Leaper = {
        robot: was.robot,
        home: was.home,
        kg: was.kg,
        on,
        goal: was.home,
        leaving: -1,
        adrift: false,
        x: was.x,
        y: was.y,
        vx: was.vx,
        vy: was.vy,
        angle: was.angle,
        spin: 0,
        aloft: 0,
        lost: 0,
        over: -1,
        skidded: 0,
        cast: true,
    };
    ships.leapers.push(leaper);
    return leaper;
}

/** Have `robot` drop what it was doing. */
function dropAll(robot: Robot): void {
    robot.offX = robot.offY = 0;
    robot.bound = -1;
    robot.target = -1;
    robot.build = -1;
    robot.strip = false;
    robot.path = null;
    robot.leg = 0;
    robot.along = 0;
    robot.mode = RobotMode.Home;
    robot.stoodOn = -1;
}

/** Where companion `r` of body `b`'s `robots` is and how it moves, in the world. */
function placeOf(ships: Ships, bodies: Bodies, b: number, robots: readonly Robot[], r: number): Stood {
    const robot = robots[r]!;
    const design = ships.hullDesign[b]!;
    ships.placeOwner = ships.shipByBody[b]!;
    ships.placeHull = b;
    robotPlace(ships, design, robots, r);
    const px = design.modules[robot.at]!.x + ships.robotDx;
    const py = design.modules[robot.at]!.y + ships.robotDy;
    const c = cos(bodies.angle[b]!);
    const s = sin(bodies.angle[b]!);
    const rx = px * c - py * s;
    const ry = px * s + py * c;
    return {
        robot,
        home: ships.pilotAt(b, robot.bay),
        leaper: null,
        kg: robotMassIn(design.modules[robot.bay]!.spec),
        x: bodies.x[b]! + rx,
        y: bodies.y[b]! + ry,
        vx: bodies.vx[b]! - bodies.angularVel[b]! * ry,
        vy: bodies.vy[b]! + bodies.angularVel[b]! * rx,
        angle: bodies.angle[b]! + (robot.body?.heading ?? 0),
    };
}

/** Throw `leaper`, no longer weighing on body `b`, out from the middle of it at `speed`, and the hull back. */
function throwOff(ships: Ships, bodies: Bodies, b: number, leaper: Leaper, speed = THROWN_AT): void {
    const dx = leaper.x - bodies.x[b]!;
    const dy = leaper.y - bodies.y[b]!;
    const far = length(dx, dy);
    const ux = far > 0 ? dx / far : cos(leaper.angle);
    const uy = far > 0 ? dy / far : sin(leaper.angle);
    leaper.vx += ux * speed;
    leaper.vy += uy * speed;
    leaper.spin = LEAP_SPIN;
    leaper.leaving = ships.shipByBody[b]!;
    leaper.on = -1;
    leaper.adrift = true;
    // Its feet let go at once.
    leaper.aloft = FREE_AFTER;
    leaper.lost = 0;
    leaper.cast = true;
    leaper.robot.away = -1;
    leaper.robot.awayDesign = null;
    const kg = weight(leaper);
    knock(bodies, b, leaper.x, leaper.y, -kg * ux * speed, -kg * uy * speed);
    book(ships, leaper, 1);
}

/** Throw companion `r` of body `b`'s `robots` clear, the part it stood on destroyed. */
export function lostFooting(ships: Ships, bodies: Bodies, b: number, robots: readonly Robot[], r: number): void {
    const was = placeOf(ships, bodies, b, robots, r);
    const inertia = bodies.inertia[b]!;
    ships.robots.lose(b, r);
    dropAll(was.robot);
    shipBreakup.settleMass(ships, bodies, b);
    ships.discardedL += (inertia - bodies.inertia[b]!) * bodies.angularVel[b]!;
    throwOff(ships, bodies, b, offShip(ships, was, -1));
}

/** Every companion standing on body `b`, which is about to come apart. */
export function standingOn(ships: Ships, bodies: Bodies, b: number): readonly Stood[] {
    if (ships.robots.companions === 0) return NONE;
    const out: Stood[] = [];
    const robots = ships.robots.on(b) ?? NONE;
    for (let r = 0; r < robots.length; r++)
        if (robots[r]!.companion && robots[r]!.away < 0 && ships.pilotAt(b, robots[r]!.bay) >= 0)
            out.push(placeOf(ships, bodies, b, robots, r));
    for (const leaper of ships.leapers) {
        if (leaper.on < 0 || bodyOf(ships, bodies, leaper.on) !== b) continue;
        const { robot, home, kg, x, y, vx, vy, angle } = leaper;
        out.push({ robot, home, leaper, kg, x, y, vx, vy, angle });
    }
    return out;
}

/**
 * Body `b` having come apart, each companion that `stood` on it and went with no
 * piece its core is on is on whichever piece is under it, or in open space.
 */
export function comeApart(ships: Ships, bodies: Bodies, b: number, stood: readonly Stood[]): void {
    for (const was of stood) {
        const { robot, leaper } = was;
        const homeBody = bodyOf(ships, bodies, was.home);
        if (leaper === null && isAboard(ships, bodies, robot)) continue;
        let under = -1;
        let on = -1;
        let x = 0;
        let y = 0;
        let least = LEAP_GRAB;
        for (let k = 0; k < bodies.highWater; k++) {
            const design = ships.hullDesign[k];
            if (bodies.alive[k] === 0 || design === null || design === undefined) continue;
            const dx = was.x - bodies.x[k]!;
            const dy = was.y - bodies.y[k]!;
            if (length(dx, dy) > bodies.radius[k]! + LEAP_GRAB) continue;
            const c = cos(bodies.angle[k]!);
            const s = sin(bodies.angle[k]!);
            for (let m = 0; m < design.modules.length; m++) {
                const gap = gapTo(design.modules[m]!, dx * c + dy * s, dy * c - dx * s);
                if (gap >= least) continue;
                under = k;
                least = gap;
                on = m;
                x = dx * c + dy * s;
                y = dy * c - dx * s;
            }
        }
        // Next to its own hull still, but with nothing under it.
        if (leaper === null && under === homeBody) under = -1;
        if (leaper !== null) {
            if (under >= 0) leaper.on = ships.shipByBody[under]!;
        } else {
            dropAll(robot);
            const off = offShip(ships, was, under < 0 ? -1 : ships.shipByBody[under]!);
            if (under < 0) throwOff(ships, bodies, b, off);
            else {
                const design = ships.hullDesign[under]!;
                footing(robot, design, on, x, y);
                robot.away = off.on;
                robot.awayDesign = design;
            }
        }
        if (under >= 0) shipBreakup.settleMass(ships, bodies, under);
        shipBreakup.settleMass(ships, bodies, b);
    }
}

function isAboard(ships: Ships, bodies: Bodies, robot: Robot): boolean {
    for (let k = 0; k < bodies.highWater; k++) if (bodies.alive[k] === 1 && ships.robots.on(k)?.includes(robot) === true) return true;
    return false;
}

/** Whether `robot` had better not step onto module `m` of body `b` yet: it is burning through, whoever's flame or beam it is. */
export function burnsAhead(ships: Ships, b: number, design: ShipDesign, robot: Robot, dt: number): boolean {
    const { path, leg } = robot;
    if (!robot.companion || robot.body === null || path === null || leg >= path.length - 1) return false;
    const next = path[leg + 1]!;
    const left = ships.damage.integrity(b, next);
    const { eyed, eyedLeft } = robot.body;
    robot.body.eyed = next;
    robot.body.eyedLeft = left;
    if (eyed !== next || !(left > 0) || robotOn(design, robot) === next) return false;
    return left * dt < (eyedLeft - left) * BURNS_THROUGH_IN;
}

/** How far short of the edge it leaps from it stops, m: its hands reach that. */
const LEAP_EDGE = 0.8;

/**
 * Take `robot`, on its module of body `b`, out to the edge on the
 * side `PLAN` goes, and wind it up a step more to go. Says whether it has sprung.
 */
function wound(ships: Ships, bodies: Bodies, b: number, robot: Robot, dt: number): boolean {
    const body = robot.body;
    if (body === null) return true;
    const aim = atan2(PLAN.uy, PLAN.ux) - angleOf(bodies, b);
    body.edging = true;
    if (body.winding > 0) return winds(body, aim, PLAN.speed, dt);
    const m = ships.hullDesign[b]!.modules[robot.at]!;
    standIn(ships, b, robot.at, robot);
    const atX = STAND.x - m.x;
    const atY = STAND.y - m.y;
    // How far that way the module's walls are from its spot there.
    const c = cos(m.angle);
    const s = sin(m.angle);
    const ux = cos(aim);
    const uy = sin(aim);
    const out = max(
        0,
        min(reachOf(atX * c + atY * s, ux * c + uy * s, m.spec.length), reachOf(atY * c - atX * s, uy * c - ux * s, m.spec.width)) -
            LEAP_EDGE,
    );
    const dx = out * ux - robot.offX;
    const dy = out * uy - robot.offY;
    const far = length(dx, dy);
    const go = far > 0 ? min(1, (ROBOT_SPEED * dt) / far) : 1;
    robot.offX += dx * go;
    robot.offY += dy * go;
    return go >= 1 && winds(body, aim, PLAN.speed, dt);
}

/** How far from `at` along an axis `size` long its end is, going at `way` along it for each metre. */
function reachOf(at: number, way: number, size: number): number {
    return abs(way) > 1e-9 ? (size / 2 - at * (way > 0 ? 1 : -1)) / abs(way) : Infinity;
}

/**
 * Push `leaper`, no longer weighing on body `b`, whose moment of inertia was
 * `inertia`, off it as `PLAN` has it, a little wide, and the hull back.
 */
function pushOff(ships: Ships, bodies: Bodies, b: number, leaper: Leaper, inertia: number, rng: Rng): void {
    const { robot } = leaper;
    const off = ((rng.nextFloat() + rng.nextFloat() - 1) * PLAN.wide) / PLAN.far;
    const stretch = length(1, off);
    const ux = (PLAN.ux - PLAN.uy * off) / stretch;
    const uy = (PLAN.uy + PLAN.ux * off) / stretch;
    leaper.x = PLAN.x;
    leaper.y = PLAN.y;
    leaper.vx = PLAN.vx + ux * PLAN.speed;
    leaper.vy = PLAN.vy + uy * PLAN.speed;
    leaper.angle = atan2(uy, ux);
    leaper.spin = LEAP_SPIN * (rng.nextFloat() < 0.5 ? -1 : 1) * (1 + LEAP_SPIN_SPREAD * (2 * rng.nextFloat() - 1));
    leaper.aloft = 0;
    leaper.lost = 0;
    leaper.adrift = false;
    robot.offX = 0;
    robot.offY = 0;
    robot.bound = -1;
    robot.target = -1;
    robot.strip = false;
    robot.path = null;
    robot.mode = RobotMode.Home;
    robot.stoodOn = -1;
    robot.away = -1;
    robot.awayDesign = null;
    shipBreakup.settleMass(ships, bodies, b);
    const kg = weight(leaper);
    knock(bodies, b, PLAN.x, PLAN.y, -kg * (leaper.vx - bodies.vx[b]!), -kg * (leaper.vy - bodies.vy[b]!));
    book(ships, leaper, 1);
    ships.discardedL += (inertia - bodies.inertia[b]!) * bodies.angularVel[b]!;
}

function weight(leaper: Leaper): number {
    return leaper.kg + leaper.robot.cargo + leaper.robot.cargoFuel;
}

/** Give body `b` a blow of (`px`, `py`) kg·m/s at world point (`x`, `y`); nothing to one that is fixed. */
function knock(bodies: Bodies, b: number, x: number, y: number, px: number, py: number): void {
    if (!(bodies.mass[b]! > 0)) return;
    bodies.vx[b]! += px / bodies.mass[b]!;
    bodies.vy[b]! += py / bodies.mass[b]!;
    bodies.angularVel[b]! += ((x - bodies.x[b]!) * py - (y - bodies.y[b]!) * px) / bodies.inertia[b]!;
}

/** Speed `leaper` up in flight by what gravity gives it, keeping count of the momentum that is. */
export function pushLeaper(ships: Ships, leaper: Leaper, dvx: number, dvy: number): void {
    leaper.vx += dvx;
    leaper.vy += dvy;
    const kg = weight(leaper);
    ships.discardedPx += kg * dvx;
    ships.discardedPy += kg * dvy;
    ships.discardedL += kg * (leaper.x * dvy - leaper.y * dvx);
}

/** Count `leaper` as discarded while it flies, `way` 1, and back in as it lands, -1. */
function book(ships: Ships, leaper: Leaper, way: number): void {
    const kg = way * weight(leaper);
    ships.discarded += kg;
    ships.discardedPx += kg * leaper.vx;
    ships.discardedPy += kg * leaper.vy;
    ships.discardedL += kg * (leaper.x * leaper.vy - leaper.y * leaper.vx);
}

/** What the companions standing on body `b`, not among its own robots, weigh, kg. */
export function massOn(ships: Ships, bodies: Bodies, b: number): number {
    let kg = 0;
    for (let k = 0; k < ships.leapers.length; k++) {
        const leaper = ships.leapers[k]!;
        if (leaper.on >= 0 && bodyOf(ships, bodies, leaper.on) === b) kg += weight(leaper);
    }
    return kg;
}

/** Each companion off its ship, a step on: flying, at work on the wreck, or on its way back. */
export function tendLeapers(ships: Ships, world: World): void {
    for (let k = ships.leapers.length - 1; k >= 0; k--) {
        const leaper = ships.leapers[k]!;
        // With its ship gone there is nobody to bring it in.
        if (ships.alive[leaper.home] !== 1) {
            ships.leapers.splice(k, 1);
            continue;
        }
        ships.leapAsks[leaper.home] = LeapAsks.Nothing;
        if (leaper.on < 0) fly(ships, world, leaper);
        else stand(ships, world, leaper);
    }
}

/** One step of open space, and onto whatever hull it comes to. */
function fly(ships: Ships, world: World, leaper: Leaper): void {
    const bodies = world.bodies;
    const dt = world.dt;
    if (leaper.over >= 0 && skid(ships, world, leaper)) return;
    for (const well of ships.wells) {
        const dx = well.x - leaper.x;
        const dy = well.y - leaper.y;
        const r2 = dx * dx + dy * dy + (well.softening ?? 0) * (well.softening ?? 0);
        if (!(r2 > 0)) continue;
        const pull = (well.gm * dt) / (r2 * sqrt(r2));
        pushLeaper(ships, leaper, dx * pull, dy * pull);
    }
    leaper.x += leaper.vx * dt;
    leaper.y += leaper.vy * dt;
    leaper.aloft += dt;
    if (leaper.adrift) leaper.lost += dt;
    // Not until its last feet have let go.
    if (leaper.aloft > FREE_AFTER) leaper.angle += leaper.spin * dt;
    const homeBody = bodyOf(ships, bodies, leaper.home);
    const goalBody = bodyOf(ships, bodies, leaper.goal);
    const leavingBody = bodyOf(ships, bodies, leaper.leaving);
    // Its ship may have come after it at once, and never be left behind.
    if (leavingBody < 0 || leaper.lost > CLEAR_AFTER) leaper.leaving = -1;
    for (let b = 0; b < bodies.highWater; b++) {
        const design = ships.hullDesign[b];
        if (bodies.alive[b] === 0 || design === null || design === undefined) continue;
        const dx = leaper.x - bodies.x[b]!;
        const dy = leaper.y - bodies.y[b]!;
        // Well clear of what it left before it can take hold of it again.
        const reach = b === leavingBody || (b === homeBody && leaper.adrift) ? LEAP_RESCUE : LEAP_GRAB;
        const near = bodies.radius[b]! + LEAP_RESCUE;
        const c = cos(bodies.angle[b]!);
        const s = sin(bodies.angle[b]!);
        const x = dx * c + dy * s;
        const y = dy * c - dx * s;
        const m = dx * dx + dy * dy > near * near ? -1 : nearestWithin(design, x, y, reach);
        if (b === leavingBody) {
            if (m < 0) leaper.leaving = -1;
            continue;
        }
        // It takes hold of its own ship, and of what nobody is flying.
        if (m < 0) continue;
        if (b === homeBody) {
            // Adrift, its ship is near enough to be picked up by: but while it comes nearer yet, it waits for it.
            if (leaper.adrift && nearestWithin(design, x, y, LEAP_GRAB) < 0) {
                if (nearing(bodies, leaper, b, design)) continue;
                if (board(ships, bodies, leaper, b, m, x, y)) return;
            } else if (shipRobots.freeBerth(ships, bodies, leaper.home, true) >= 0) {
                meet(ships, world, leaper, b, design);
                return;
            }
        } else if (shipRobots.onRock(ships, b, m, leaper.home)) {
            meet(ships, world, leaper, b, design);
            return;
        }
    }
    if (leaper.leaving >= 0 || leaper.adrift) return;
    // Past what it leapt for, out of reach of it, and getting no nearer.
    if (goalBody < 0) {
        leaper.adrift = true;
        return;
    }
    const dx = bodies.x[goalBody]! - leaper.x;
    const dy = bodies.y[goalBody]! - leaper.y;
    leaper.adrift =
        length(dx, dy) > bodies.radius[goalBody]! + LEAP_RESCUE &&
        dx * (bodies.vx[goalBody]! - leaper.vx) + dy * (bodies.vy[goalBody]! - leaper.vy) > 0;
}

/** The module of `design` nearest body-frame point (`x`, `y`), if its walls are within `reach` of it, or -1. */
function nearestWithin(design: ShipDesign, x: number, y: number, reach: number): number {
    let best = -1;
    let least = reach;
    for (let m = 0; m < design.modules.length; m++) {
        const gap = gapTo(design.modules[m]!, x, y);
        if (gap <= least && (gap < least || best < 0)) {
            best = m;
            least = gap;
        }
    }
    return best;
}

/** Whether `leaper` is getting nearer to body `b` of `design`. */
function nearing(bodies: Bodies, leaper: Leaper, b: number, design: ShipDesign): boolean {
    nearestTo(bodies, b, design, leaper.x, leaper.y);
    const dx = REST.x - leaper.x;
    const dy = REST.y - leaper.y;
    overHull(bodies, leaper, b);
    return SPEED.x * dx + SPEED.y * dy > 0;
}

/** How fast `leaper` is going over body `b`, as it turns under it, world frame, into `SPEED`. */
const SPEED = { x: 0, y: 0 };
function overHull(bodies: Bodies, leaper: Leaper, b: number): void {
    SPEED.x = leaper.vx - bodies.vx[b]! + bodies.angularVel[b]! * (leaper.y - bodies.y[b]!);
    SPEED.y = leaper.vy - bodies.vy[b]! - bodies.angularVel[b]! * (leaper.x - bodies.x[b]!);
}

/** Come in over body `b`, of `design`, near enough to grab for it. */
function meet(ships: Ships, world: World, leaper: Leaper, b: number, design: ShipDesign): void {
    leaper.over = ships.shipByBody[b]!;
    leaper.skidded = 0;
    // Wherever it has drifted to, it did not leap for it.
    if (leaper.adrift) leaper.cast = true;
    leaper.adrift = false;
    if (leaper.robot.body !== null) meetHull(world.bodies, leaper.robot.body, b, design, world.rng);
}

/** Move `leaper`'s weight by (`dx`, `dy`), and turn it by `turn` about that. */
function swing(leaper: Leaper, dx: number, dy: number, turn: number): void {
    const { angle } = leaper;
    leaper.angle += turn;
    leaper.x += dx + WEIGHT_BEHIND * (cos(leaper.angle) - cos(angle));
    leaper.y += dy + WEIGHT_BEHIND * (sin(leaper.angle) - sin(angle));
}

/**
 * One step of skidding over the hull it has come to, each pull of its feet as
 * hard on that as on it, and down once it has stopped. Says whether there was
 * still a hull there.
 */
function skid(ships: Ships, world: World, leaper: Leaper): boolean {
    const bodies = world.bodies;
    const dt = world.dt;
    const b = bodyOf(ships, bodies, leaper.over);
    const design = b < 0 ? null : ships.hullDesign[b];
    const body = leaper.robot.body;
    if (design === null || design === undefined || body === null) {
        leaper.over = -1;
        return false;
    }
    swing(leaper, leaper.vx * dt, leaper.vy * dt, leaper.spin * dt);
    leaper.aloft += dt;
    leaper.skidded += dt;
    const c = cos(bodies.angle[b]!);
    const s = sin(bodies.angle[b]!);
    // How fast its weight, which is behind its middle, goes over the hull.
    const vx = leaper.vx - bodies.vx[b]! + bodies.angularVel[b]! * (leaper.y - WEIGHT_BEHIND * sin(leaper.angle) - bodies.y[b]!);
    const vy = leaper.vy - bodies.vy[b]! - bodies.angularVel[b]! * (leaper.x - WEIGHT_BEHIND * cos(leaper.angle) - bodies.x[b]!);
    const spin = leaper.spin - bodies.angularVel[b]!;
    const kg = weight(leaper);
    const stopped = skidOn(bodies, leaper, body, b, design, vx * c + vy * s, vy * c - vx * s, spin, kg, ships.damage, world.rng, dt);
    const dvx = SLIDE.dvx * c - SLIDE.dvy * s;
    const dvy = SLIDE.dvx * s + SLIDE.dvy * c;
    book(ships, leaper, -1);
    swing(leaper, SLIDE.dx * c - SLIDE.dy * s, SLIDE.dx * s + SLIDE.dy * c, SLIDE.turn);
    knock(bodies, b, leaper.x, leaper.y, -kg * dvx, -kg * dvy);
    leaper.vx += dvx;
    leaper.vy += dvy;
    book(ships, leaper, 1);
    leaper.spin += SLIDE.spin;
    if (!stopped && leaper.skidded < LONGEST_SKID) return true;
    const dx = leaper.x - bodies.x[b]!;
    const dy = leaper.y - bodies.y[b]!;
    const x = dx * c + dy * s;
    const y = dy * c - dx * s;
    const m = nearestWithin(design, x, y, Infinity);
    leaper.over = -1;
    body.recovering = RECOVERS_IN;
    if (b !== bodyOf(ships, bodies, leaper.home)) land(ships, bodies, leaper, b, m, x, y);
    else if (!board(ships, bodies, leaper, b, m, x, y)) body.recovering = 0;
    return true;
}

/** What catching `leaper` does to body `b`, which already weighs it: the two go on as one. */
function caught(ships: Ships, bodies: Bodies, b: number, leaper: Leaper): void {
    const kg = weight(leaper);
    knock(bodies, b, leaper.x, leaper.y, kg * (leaper.vx - bodies.vx[b]!), kg * (leaper.vy - bodies.vy[b]!));
    book(ships, leaper, -1);
}

/** Land on module `m` of wreck `b`, at body-frame point (`x`, `y`). */
function land(ships: Ships, bodies: Bodies, leaper: Leaper, b: number, m: number, x: number, y: number): void {
    leaper.on = ships.shipByBody[b]!;
    leaper.adrift = false;
    footing(leaper.robot, ships.hullDesign[b]!, m, x, y);
    leaper.robot.mode = RobotMode.Out;
    leaper.robot.away = leaper.on;
    leaper.robot.awayDesign = ships.hullDesign[b]!;
    shipBreakup.settleMass(ships, bodies, b);
    caught(ships, bodies, b, leaper);
}

/** Home again, onto module `m` of its own ship's hull, body `b`, with a berth still there for it. Says whether there was. */
function board(ships: Ships, bodies: Bodies, leaper: Leaper, b: number, m: number, x: number, y: number): boolean {
    const bay = shipRobots.freeBerth(ships, bodies, leaper.home, true);
    if (bay < 0) return false;
    const { robot } = leaper;
    footing(robot, ships.hullDesign[b]!, m, x, y);
    robot.bay = bay;
    robot.away = -1;
    robot.awayDesign = null;
    robot.mode = RobotMode.Home;
    ships.leapers.splice(ships.leapers.indexOf(leaper), 1);
    ships.robots.adopt(b, robot);
    if (m === bay) {
        // Its place there is its berth, not where any robot would stand.
        const design = ships.hullDesign[b]!;
        const aboard = ships.robots.on(b)!;
        berthSpot(ships, design, m, aboard, aboard.indexOf(robot));
        robot.offX = x - design.modules[m]!.x - ships.spotX;
        robot.offY = y - design.modules[m]!.y - ships.spotY;
    }
    const inertia = bodies.inertia[b]!;
    shipBreakup.settleMass(ships, bodies, b);
    if (leaper.on < 0) {
        ships.discardedL += (inertia - bodies.inertia[b]!) * bodies.angularVel[b]!;
        caught(ships, bodies, b, leaper);
    }
    return true;
}

/** Put `robot` on module `m` of `design`, having come down at body-frame point (`x`, `y`), to step over to its spot there. */
function footing(robot: Robot, design: ShipDesign, m: number, x: number, y: number): void {
    robot.at = m;
    robot.target = -1;
    robot.strip = false;
    robot.path = null;
    robot.leg = 0;
    robot.along = 0;
    robot.stoodOn = -1;
    standOn(design, m, robot.tag);
    robot.offX = x - STAND.x;
    robot.offY = y - STAND.y;
}

/** Whether `robot` has yet to get over a skid: until it has, it goes nowhere and does nothing. */
export const gettingUp = (robot: Robot): boolean => robot.body !== null && robot.body.recovering > 0;

/** Whether `robot`, just landed, is still stepping over to its spot, a step nearer it. */
export function findsFeet(robot: Robot, dt: number): boolean {
    if (robot.body !== null && robot.body.edging) {
        robot.body.edging = false;
        return false;
    }
    const off = length(robot.offX, robot.offY);
    if (!(off > 0)) return false;
    const left = max(0, off - ROBOT_SPEED * dt) / off;
    robot.offX *= left;
    robot.offY *= left;
    return true;
}

/** One step of a companion on another hull. */
function stand(ships: Ships, world: World, leaper: Leaper): void {
    const bodies = world.bodies;
    const { robot, home } = leaper;
    const b = bodyOf(ships, bodies, leaper.on);
    const rd = b < 0 ? null : ships.hullDesign[b];
    if (rd === null || rd === undefined) {
        // Its ship has taken hold of what it was on, which is part of it now.
        const hb = bodyOf(ships, bodies, home);
        if (hb >= 0) {
            const dx = leaper.x - bodies.x[hb]!;
            const dy = leaper.y - bodies.y[hb]!;
            const x = dx * cos(bodies.angle[hb]!) + dy * sin(bodies.angle[hb]!);
            const y = dy * cos(bodies.angle[hb]!) - dx * sin(bodies.angle[hb]!);
            const m = nearestWithin(ships.hullDesign[hb]!, x, y, LEAP_GRAB);
            if (m >= 0) {
                board(ships, bodies, leaper, hb, m, x, y);
                return;
            }
        }
        // Nothing left under it: it floats free where it was.
        leaper.on = -1;
        leaper.leaving = -1;
        leaper.adrift = true;
        leaper.cast = true;
        robot.away = -1;
        robot.awayDesign = null;
        return;
    }
    const c = cos(bodies.angle[b]!);
    const s = sin(bodies.angle[b]!);
    const changed = rd !== robot.awayDesign;
    if (changed || b === bodyOf(ships, bodies, home)) {
        const dx = leaper.x - bodies.x[b]!;
        const dy = leaper.y - bodies.y[b]!;
        const x = dx * c + dy * s;
        const y = dy * c - dx * s;
        const m = nearestWithin(rd, x, y, Infinity);
        // Its ship has taken hold of the hull it is on, so it can walk home.
        if (b === bodyOf(ships, bodies, home)) {
            board(ships, bodies, leaper, b, m, x, y);
            return;
        }
        const { mode } = robot;
        // Still at the part it was working on, on it or beside it, and straight on with it, wherever its spot there has moved to.
        shipRobots.remapOnRock(robot, rd);
        const { at } = robot;
        const stays = mode === RobotMode.Working && (at === m || footholdOf(rd, at, roomToStand(robot)) === m);
        footing(robot, rd, stays ? at : m, x, y);
        if (stays) robot.offX = robot.offY = 0;
        robot.mode = mode === RobotMode.Working ? RobotMode.Out : mode;
    }
    // As on its own hull, a module destroyed under it throws it off.
    const on = robotOn(rd, robot);
    const left = ships.damage.integrity(b, on);
    if (robot.stoodOn === on && robot.stood > 0 && !(left > 0)) {
        letGo(ships, bodies, b, leaper, THROWN_AT);
        return;
    }
    robot.stoodOn = on;
    robot.stood = left;

    standOn(rd, robot.at, robot.tag);
    const px = STAND.x + robot.offX;
    const py = STAND.y + robot.offY;
    leaper.x = bodies.x[b]! + px * c - py * s;
    leaper.y = bodies.y[b]! + px * s + py * c;
    leaper.vx = bodies.vx[b]! - bodies.angularVel[b]! * (leaper.y - bodies.y[b]!);
    leaper.vy = bodies.vy[b]! + bodies.angularVel[b]! * (leaper.x - bodies.x[b]!);
    if (gettingUp(robot) || findsFeet(robot, world.dt)) return;

    if (robot.path !== null) {
        if (burnsAhead(ships, b, rd, robot, world.dt)) return;
        crawl(rd, robot, world.dt);
        if (robot.leg < robot.path.length - 1) return;
        setOut(robot, null, robot.mode);
    }
    if (robot.mode === RobotMode.Working) {
        strip(ships, bodies, b, rd, robot, home, world.dt);
        return;
    }
    if (robot.mode === RobotMode.Out) {
        const fetch = ships.fetching[home];
        const m = fetch === undefined || fetch === null || fetch.from !== leaper.on ? -1 : prize(ships, b, home, fetch.kind);
        if (m >= 0 && reached(ships, b, rd, robot, home, m)) return;
        robot.mode = RobotMode.Home;
    }
    leapHome(ships, world, b, rd, leaper);
}

/** Set a companion on wreck `b` off to its module `m`, if it can be walked to. */
function reached(ships: Ships, b: number, rd: ShipDesign, robot: Robot, home: number, m: number): boolean {
    const { dist, prev } = shipRobots.walkScratch(ships, rd.modules.length);
    shipRobots.walkRock(ships, rd, b, home, robot.at, dist, prev);
    if (!Number.isFinite(dist[m]!)) return false;
    robot.target = m;
    robot.strip = true;
    setOut(robot, pathTo(prev, dist, m), RobotMode.Out);
    return true;
}

/** One step of taking module `robot.target` of wreck `b` apart, until it is gone, or the companion is full or short of charge. */
function strip(ships: Ships, bodies: Bodies, b: number, rd: ShipDesign, robot: Robot, home: number, dt: number): void {
    const m = robot.target;
    const room = loadOf(robot) - robot.cargo - robot.cargoFuel;
    if (m < 0 || !shipRebuild.comesOff(ships, home, b, rd, m) || !(room > shipRobots.ROBOT_SPENT)) {
        robot.target = -1;
        robot.mode = RobotMode.Home;
        return;
    }
    const step = shipRebuild.stripStep(ships, b, rd, m);
    const work = buildWork(step.stats);
    const done = ships.damage.unbuiltAt(b, m);
    const pace = (workRate(robot) / work) * dt;
    const charged = robot.charge / (work * REPAIR_ENERGY_PER_JOULE);
    const kg = min(pace, charged, room / (1 - DISASSEMBLY_WASTE), step.kg - done);
    if (kg > 0) {
        const kept = kg * (1 - DISASSEMBLY_WASTE);
        const mass = bodies.mass[b]!;
        const inertia = bodies.inertia[b]!;
        ships.damage.unfit(b, m, kg);
        robot.charge -= kg * work * REPAIR_ENERGY_PER_JOULE;
        robot.cargo += kept;
        ships.gatheredMetal[home]! += kept;
        shipRebuild.countTaken(ships, home, step, kg);
        shipBreakup.settleMass(ships, bodies, b);
        shipBreakup.discardFrom(ships, bodies, b, mass, inertia);
    }
    if (done + max(0, kg) >= step.kg - shipRobots.ROBOT_SPENT && !shipRobots.rockStepped(ships, b)) ships.rockSteps.push(b, m);
    if (charged < pace) robot.mode = RobotMode.Home;
}

/** Back to its ship from wreck `b`: to the best place to leap from, and off, once it is as sure of it as it was coming. */
function leapHome(ships: Ships, world: World, b: number, rd: ShipDesign, leaper: Leaper): void {
    const bodies = world.bodies;
    const { robot, home } = leaper;
    const tb = bodyOf(ships, bodies, home);
    if (tb < 0) return;
    const { dist, prev } = shipRobots.walkScratch(ships, rd.modules.length);
    shipRobots.walkRock(ships, rd, b, home, robot.at, dist, prev);
    foresee(robot, leaper.kg);
    const pad = padFor(ships, bodies, b, robot, tb, dist);
    if (pad < 0) return;
    if (pad !== robot.at) {
        setOut(robot, pathTo(prev, dist, pad), RobotMode.Home);
        return;
    }
    if (!ready(ships, bodies, b, robot, home, leaper.kg, tb, world.dt)) {
        if (leaper.cast === true && spinsTooFast(bodies, b, leaper) && isBeside(bodies, b, tb)) letGo(ships, bodies, b, leaper);
        return;
    }
    leaper.leaving = leaper.on;
    leaper.goal = home;
    leaper.on = -1;
    leaper.cast = false;
    pushOff(ships, bodies, b, leaper, bodies.inertia[b]!, world.rng);
}

/** Whether body `b` whirls `leaper` round faster than it could push off, so that no leap from there can be judged. */
function spinsTooFast(bodies: Bodies, b: number, leaper: Leaper): boolean {
    return abs(bodies.angularVel[b]!) * length(leaper.x - bodies.x[b]!, leaper.y - bodies.y[b]!) > SPUN_OFF_AT;
}

/** Whether body `tb` is near enough to body `b`, and still enough by it, to pick up what comes off it. */
function isBeside(bodies: Bodies, b: number, tb: number): boolean {
    const gap = length(bodies.x[tb]! - bodies.x[b]!, bodies.y[tb]! - bodies.y[b]!) - bodies.radius[b]! - bodies.radius[tb]!;
    return gap < BESIDE && length(bodies.vx[tb]! - bodies.vx[b]!, bodies.vy[tb]! - bodies.vy[b]!) < STEADY_BESIDE;
}

/** Off body `b`, at `speed` out from the middle of it besides what that was carrying it round at. */
function letGo(ships: Ships, bodies: Bodies, b: number, leaper: Leaper, speed = 0): void {
    dropAll(leaper.robot);
    leaper.on = -1;
    const inertia = bodies.inertia[b]!;
    shipBreakup.settleMass(ships, bodies, b);
    ships.discardedL += (inertia - bodies.inertia[b]!) * bodies.angularVel[b]!;
    throwOff(ships, bodies, b, leaper, speed);
}

/** Destroy each companion in open space that a round or a beam went through this step. */
export function shoot(ships: Ships, projectiles: Projectiles, beams: Beams): void {
    for (let k = ships.leapers.length - 1; k >= 0; k--) {
        const { on, over, adrift, leaving, x, y } = ships.leapers[k]!;
        // Just thrown off a hull, it is covered by that until it is clear of it.
        if (on >= 0 || over >= 0 || (adrift && leaving >= 0)) continue;
        let hit = false;
        // By the paths flown rather than the rounds left, since one that went on into a hull is gone by now.
        const { path } = projectiles;
        for (let i = 0; i < 4 * projectiles.pathCount && !hit; i += 4)
            hit = passes(path[i]!, path[i + 1]!, path[i + 2]!, path[i + 3]!, x, y);
        for (let i = 0; i < beams.highWater && !hit; i++)
            hit = beams.alive[i] !== 0 && passes(beams.startX[i]!, beams.startY[i]!, beams.endX[i]!, beams.endY[i]!, x, y);
        if (hit) ships.leapers.splice(k, 1);
    }
}

/** Whether the line from (`x0`, `y0`) to (`x1`, `y1`) passes within a companion's width of (`x`, `y`). */
function passes(x0: number, y0: number, x1: number, y1: number, x: number, y: number): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const along = dx * dx + dy * dy;
    const t = along > 0 ? max(0, min(1, ((x - x0) * dx + (y - y0) * dy) / along)) : 0;
    return length(x0 + dx * t - x, y0 + dy * t - y) <= LEAPER_RADIUS;
}

/** Ship `i`'s companion off its ship, or undefined while it is aboard. */
export function leaperOf(ships: Ships, i: number): Leaper | undefined {
    for (let k = 0; k < ships.leapers.length; k++) if (ships.leapers[k]!.home === i) return ships.leapers[k];
    return undefined;
}

/** Whether ship `i`'s companion is at the edge about to leap, off its body `b` or back to it. */
export function poised(ships: Ships, i: number, b: number): boolean {
    const leaper = leaperOf(ships, i);
    if (leaper !== undefined) return leaper.on >= 0 && leaper.robot.body !== null && leaper.robot.body.winding > 0;
    if ((ships.fetching[i] ?? null) === null) return false;
    const robots = ships.robots.on(b) ?? NONE;
    for (let r = 0; r < robots.length; r++) {
        const { body, bay } = robots[r]!;
        if (body !== null && body.edging && ships.pilotAt(b, bay) === i) return true;
    }
    return false;
}

/** Whether ship `i`'s companion is in the air on its way back to it. */
export function incoming(ships: Ships, i: number): boolean {
    const leaper = leaperOf(ships, i);
    return leaper !== undefined && leaper.on < 0 && leaper.goal === i && !leaper.adrift;
}

/** Whether ship `i`'s companion is off it by no choice of its own, to be gone and got: adrift, or on a piece that has come away. */
export function isCastOff(ships: Ships, i: number): boolean {
    const leaper = leaperOf(ships, i);
    return leaper !== undefined && (leaper.adrift || (leaper.on >= 0 && leaper.cast === true));
}

/** Whether ship `i`'s companion has a wreck to leap across to, or is off its ship. */
export function leaping(ships: Ships, i: number): boolean {
    return (ships.fetching[i] ?? null) !== null || leaperOf(ships, i) !== undefined;
}
