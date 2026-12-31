import type { DesignModule, ShipDesign } from "./blueprint.js";
import { joints } from "./connectivity.js";
import { abs, cos, floor, imul, length, max, min, sin, sqrt } from "./math.js";
import {
    blockBox,
    blockIn,
    COMPANION_BULK,
    COMPANION_PACE,
    isCompanionCore,
    moduleOutline,
    type ModuleSpec,
    ROBOT_CHARGE,
    ROBOT_LOAD,
    ROBOT_REPAIR_RATE,
    ROBOT_SPEED,
    robotMassIn,
    ROBOT_WORK_AREA,
    robotSpeedOver,
    COMPANION_SCALE,
    ROBOT_ROOM_TO_STAND,
} from "./modules.js";
import { newBody, type CompanionBody } from "./companionBody.js";
import { NONE } from "./none.js";

/**
 * Robots that crawl a hull mending it (ROADMAP.md §8, repair stage 3).
 *
 * A robot is not a body: it is a place on its hull, moving module to module
 * across the welds the hull was built with, and across a seam only onto
 * wreckage it is taking apart. It sets out
 * from its bay with an allowance of metal and charge, works until either runs
 * out, and comes home to be refilled. What it does with them is `Ships`'s;
 * this holds where each robot is and how it gets about.
 */

/** How many numbers a snapshot gives each robot: x, y, heading, the shares of its charge and metal left, 1 for the companion, what its tools are at (`CompanionTask`), and a number of its own. */
export const ROBOT_VIEW_STRIDE = 8;

export const enum RobotMode {
    /** In its bay, being refilled or waiting for work. */
    Berthed = 0,
    /** Crawling to the module it is to mend. */
    Out = 1,
    /** On that module, mending it. */
    Working = 2,
    /** Crawling back to its bay. */
    Home = 3,
}

export interface Robot {
    /** The bay it berths in, by module of its body's design. */
    bay: number;
    /** The module it is on, or last left. */
    at: number;
    mode: RobotMode;
    /** The module it is going to mend, or build against, or -1. */
    target: number;
    /** The module of its ship's launch design it is to start building against `target`, or -1. */
    build: number;
    /** Whether `target` is wreckage it is taking apart rather than its own hull. */
    strip: boolean;
    /**
     * Metal in its own hold, kg, picked up from its bay's holds or taken off
     * wreckage: all it mends and builds with, and its hull's mass until then.
     */
    metal: number;
    /**
     * Fuel it has melted out of rock and is carrying home to its bay's tanks, kg:
     * in the same hold as `metal`, the two together no more than `loadOf`.
     */
    cargoFuel: number;
    /** Modules it will cross, from `at`, and how far along the leg from `path[leg]` to the next it is, m. */
    path: Int32Array | null;
    leg: number;
    along: number;
    /** What charge it may still spend before it must go home, J. */
    charge: number;
    /** What it is doing with the metal in its hold while berthed. */
    handling: Handling;
    /** The damage version of its body when it last found nothing to mend, or -1. */
    idleAt: number;
    /**
     * The module it stood on last step, and how much of that module was left:
     * a module destroyed under it takes it with it, where one it reaches already
     * destroyed does not.
     */
    stood: number;
    stoodOn: number;
    /**
     * The asteroid, by ship, its own ship is moored to that it is out on, or
     * -1 for one on its own hull. Out there, `at`, `target` and `path` are
     * modules of the rock's design as it was when it last looked
     * (`awayDesign`), and `bay` is still its own hull's.
     */
    away: number;
    awayDesign: ShipDesign | null;
    /** The asteroid it is crossing to, walking to its ship's claw to get there, or -1. */
    bound: number;
    /** Which of its body's robots it is, for the pace it keeps and where on a module it stands (`robotShare`). */
    tag: number;
    /**
     * Whether it is the campaign's companion (campaign/campaign.allium), which
     * berths in the player's core: bigger, quicker and never rebuilt.
     */
    readonly companion: boolean;
    /** The companion's body and feet; null for any other robot. */
    readonly body: CompanionBody | null;
    /** Where it is from its spot on the module it is on, until it has stepped over there, m, body frame: where the companion came down from a leap, or a robot's last spot on that module. */
    offX: number;
    offY: number;
    /** Which way it faced as it set out from there, and how far it had to go, m. */
    offFaced: number;
    offFar: number;
    /** Whether it stands beside what it is putting up or taking apart, there being no room on that for it (`shareOut`). */
    beside: boolean;
    /** Whether it is on its way home across its ship's claw from the rock that holds. */
    offRock: boolean;
}

/** What a berthed robot is doing with the metal in its hold. */
export const enum Handling {
    /** Just home, and yet to see what it is wanted for next. */
    Undecided = 0,
    /** Filling up from its bay's holds, to mend or build with. */
    PickingUp = 1,
    /** Emptying into its bay's holds. */
    PuttingDown = 2,
    /** Done, and ready to go. */
    Settled = 3,
}

/** What a robot does of work, mending, building or taking apart, W. */
export function workRate(robot: Robot): number {
    return robot.companion ? COMPANION_PACE * ROBOT_REPAIR_RATE : ROBOT_REPAIR_RATE;
}

/** The most a robot carries in its hold, kg. */
export function loadOf(robot: Robot): number {
    return robot.companion ? COMPANION_BULK * ROBOT_LOAD : ROBOT_LOAD;
}

/** The most charge a robot carries, J. */
export function chargeOf(robot: Robot): number {
    return robot.companion ? COMPANION_BULK * ROBOT_CHARGE : ROBOT_CHARGE;
}

/** Where to go next across a design's welds, and its seams: each module's neighbours, and the distances to them. */
interface Graph {
    readonly next: readonly (readonly number[])[];
    readonly far: readonly (readonly number[])[];
    readonly seamNext: readonly (readonly number[])[];
    readonly seamFar: readonly (readonly number[])[];
}

const graphs = new WeakMap<ShipDesign, Graph>();

function graphOf(design: ShipDesign): Graph {
    const known = graphs.get(design);
    if (known !== undefined) return known;
    const next: number[][] = design.modules.map(() => []);
    const far: number[][] = design.modules.map(() => []);
    const seamNext: number[][] = design.modules.map(() => []);
    const seamFar: number[][] = design.modules.map(() => []);
    for (const joint of joints(design)) {
        const a = design.modules[joint.a]!;
        const b = design.modules[joint.b]!;
        const d = length(a.x - b.x, a.y - b.y);
        const to = joint.seam === true ? seamNext : next;
        const by = joint.seam === true ? seamFar : far;
        to[joint.a]!.push(joint.b);
        by[joint.a]!.push(d);
        to[joint.b]!.push(joint.a);
        by[joint.b]!.push(d);
    }
    const graph = { next, far, seamNext, seamFar };
    graphs.set(design, graph);
    return graph;
}

/**
 * Distances over the welds from module `from` to every module, and the module
 * each is reached from, into `dist` and `prev` (sized to the design). Modules
 * `crosses` refuses are not walked through, and a seam is crossed only where
 * `seam` allows it. Unreachable is Infinity.
 */
export function walk(
    design: ShipDesign,
    from: number,
    dist: Float64Array,
    prev: Int32Array,
    crosses: (m: number) => boolean,
    seam: (a: number, b: number) => boolean = never,
): void {
    const n = design.modules.length;
    const { next, far, seamNext, seamFar } = graphOf(design);
    dist.fill(Infinity, 0, n);
    prev.fill(-1, 0, n);
    if (done.length < n) done = new Uint8Array(n * 2);
    else done.fill(0, 0, n);
    dist[from] = 0;
    // A hull is a few hundred modules at most, so a plain scan for the nearest beats a heap.
    for (;;) {
        let u = -1;
        let best = Infinity;
        for (let m = 0; m < n; m++) {
            if (done[m] === 0 && dist[m]! < best) {
                best = dist[m]!;
                u = m;
            }
        }
        if (u < 0) return;
        done[u] = 1;
        if (u !== from && !crosses(u)) continue;
        const to = next[u]!;
        const d = far[u]!;
        for (let k = 0; k < to.length; k++) {
            const v = to[k]!;
            const via = best + d[k]!;
            if (via < dist[v]!) {
                dist[v] = via;
                prev[v] = u;
            }
        }
        const over = seamNext[u]!;
        const across = seamFar[u]!;
        for (let k = 0; k < over.length; k++) {
            const v = over[k]!;
            const via = best + across[k]!;
            if (via < dist[v]! && seam(u, v)) {
                dist[v] = via;
                prev[v] = u;
            }
        }
    }
}

const never = (): boolean => false;

/** The modules `walk` has settled, kept between calls so walking allocates nothing once grown. */
let done = new Uint8Array(16);

/** Each module's neighbours across every joint, seams included. */
const linked = new WeakMap<ShipDesign, readonly (readonly number[])[]>();

function linksOf(design: ShipDesign): readonly (readonly number[])[] {
    const known = linked.get(design);
    if (known !== undefined) return known;
    const links: number[][] = design.modules.map(() => []);
    for (const joint of joints(design)) {
        links[joint.a]!.push(joint.b);
        links[joint.b]!.push(joint.a);
    }
    linked.set(design, links);
    return links;
}

/** Each design's answers from `staysWhole`, by module: 1 yes, 0 no, -1 not yet asked. */
const whole = new WeakMap<ShipDesign, Int8Array>();

/** Whether the rest of a hull still holds together with module `m` gone. */
export function staysWhole(design: ShipDesign, m: number): boolean {
    const n = design.modules.length;
    if (n < 2) return false;
    let known = whole.get(design);
    if (known === undefined) {
        known = new Int8Array(n).fill(-1);
        whole.set(design, known);
    }
    if (known[m]! < 0) known[m] = floodsAllBut(design, m) ? 1 : 0;
    return known[m] === 1;
}

function floodsAllBut(design: ShipDesign, m: number): boolean {
    const n = design.modules.length;
    const links = linksOf(design);
    if (seen.length < n) {
        seen = new Uint8Array(n * 2);
        queue = new Int32Array(n * 2);
    } else seen.fill(0, 0, n);
    const start = m === 0 ? 1 : 0;
    let size = 0;
    queue[size++] = start;
    seen[start] = 1;
    seen[m] = 1;
    let reached = 1;
    while (size > 0) {
        const u = queue[--size]!;
        for (const v of links[u]!) {
            if (seen[v] === 1) continue;
            seen[v] = 1;
            reached++;
            queue[size++] = v;
        }
    }
    return reached === n - 1;
}

let seen = new Uint8Array(16);
let queue = new Int32Array(16);

/** A module joined to `m`, the first of them; `m` itself if none is. */
export function neighbourOf(design: ShipDesign, m: number): number {
    return linksOf(design)[m]![0] ?? m;
}

/** The modules from `walk`'s start to `to`, both ends included, or null if it is unreachable. */
export function pathTo(prev: Int32Array, dist: Float64Array, to: number): Int32Array | null {
    if (!Number.isFinite(dist[to]!)) return null;
    let count = 1;
    for (let m = to; prev[m]! >= 0; m = prev[m]!) count++;
    const path = new Int32Array(count);
    let k = count - 1;
    for (let m = to; m >= 0; m = prev[m]!) path[k--] = m;
    return path;
}

/** How much of the half sizes of a module's block a robot's spot on it may lie out from the block's middle. */
export const ROBOT_SPOT_SHARE = 0.6;
/** How far from the straight way through a robot passing over a module strays, as a share of its spot there. */
const ROBOT_PASS_SPREAD = 0.2;

/** Where on the way a robot is, design frame, as `wayPoint` and its kind fill it. */
export const spot = { x: 0, y: 0 };

/** How far in from its edge a robot stands on a part to work on what is welded to it, m. */
const ROBOT_STANDS_IN = 0.35;

const footholds = new WeakMap<ShipDesign, Map<number, number>>();

/**
 * The module a robot stands on to work on module `m` of a design, where that is
 * less than `room` across (`besideOf`). -1 where it stands on `m` itself, as it
 * is big enough or nothing beside it is.
 */
export const footholdOf = (design: ShipDesign, m: number, room = ROBOT_ROOM_TO_STAND): number =>
    acrossOf(design, m) < room ? besideOf(design, m, room) : -1;

/** The biggest module that `m` of a design is welded to, at least `room` across, which is what it is built out from; or -1 with none. */
export function besideOf(design: ShipDesign, m: number, room = ROBOT_ROOM_TO_STAND): number {
    let known = footholds.get(design);
    if (known === undefined) footholds.set(design, (known = new Map()));
    // Rooms are metres, so well under the thousand between modules.
    const key = 1000 * m + room;
    const before = known.get(key);
    if (before !== undefined) return before;
    let best = -1;
    let most = 0;
    for (const next of graphOf(design).next[m]!) {
        const { spec } = design.modules[next]!;
        const long = blockIn(spec).length;
        const { width } = spec;
        if (!(acrossOf(design, next) >= room) || !(long * width > most) || doorBetween(design, m, next) === null) continue;
        best = next;
        most = long * width;
    }
    known.set(key, best);
    return best;
}

/**
 * The module `robot` stands on to work on module `m`: `footholdOf`, and while
 * `m` is going up or coming down, still the one beside it while there is no
 * room on `m` for this robot too (`shareOut`). -1 for `m` itself.
 */
export function standsBy(design: ShipDesign, robot: Robot, m: number): number {
    if (robot.companion || robot.away >= 0 || m !== robot.target || !sharesOut(design, robot, m))
        return footholdOf(design, m, roomToStand(robot));
    return robot.beside || robot.mode === RobotMode.Out ? besideOf(design, m) : footholdOf(design, m);
}

/** Whether `robot` shares the deck of module `m` as it works on it: only walls, or being taken apart. */
export const sharesOut = (design: ShipDesign, robot: Robot, m: number): boolean => robot.strip || design.modules[m]!.shell !== undefined;

/**
 * Have as many of the robots putting module `m` up, or taking it apart, stand
 * on it as it has the deck for (`ROBOT_WORK_AREA` each), those on it staying, and
 * the rest beside it.
 */
export function shareOut(design: ShipDesign, robots: readonly Robot[], m: number): void {
    if (m >= design.modules.length) return;
    const { spec } = design.modules[m]!;
    let room = acrossOf(design, m) < ROBOT_ROOM_TO_STAND ? 0 : floor((blockIn(spec).length * spec.width) / ROBOT_WORK_AREA);
    const works = (robot: Robot): boolean =>
        robot.target === m && robot.mode === RobotMode.Working && robot.away < 0 && !robot.companion && sharesOut(design, robot, m);
    for (const robot of robots) if (works(robot) && !robot.beside && --room < 0) robot.beside = true;
    for (const robot of robots) if (room > 0 && works(robot) && robot.beside && room-- > 0) robot.beside = false;
}

/** How far across a module's block is: a bell, a barrel or a claw's arms is nothing to stand on, or to work on. */
const acrossOf = (design: ShipDesign, m: number): number => min(blockIn(design.modules[m]!.spec).length, design.modules[m]!.spec.width);

/** The middle of a module's block, from the module's own, design frame, into `middle`. */
export const middle = { x: 0, y: 0 };
export function middleOf(module: DesignModule): void {
    const { along } = blockIn(module.spec);
    middle.x = along * cos(module.angle);
    middle.y = along * sin(module.angle);
}

/**
 * Where robot `tag` stands to work on module `m` of a design, from the
 * module's middle, into `spot`: its own spot on it, or, where it is too small
 * to stand on, by it on its foothold.
 */
export function spotOn(design: ShipDesign, m: number, tag: number, foothold = footholdOf(design, m)): void {
    if (foothold < 0) {
        pointOn(design, m, tag);
        return;
    }
    const part = design.modules[m]!;
    const on = design.modules[foothold]!;
    const door = doorBetween(design, m, foothold)!;
    middleOf(part);
    standBy(on, door, door[0] - part.x - middle.x, door[1] - part.y - middle.y, tag);
    spot.x -= part.x;
    spot.y -= part.y;
}

/**
 * Where robot `tag` stands on module `on`, at its edge by `door`,
 * to work on what is welded to it there, which is the other way from
 * (`inX`, `inY`): design frame, into `spot`.
 */
export function standBy(on: DesignModule, door: Door, inX: number, inY: number, tag: number): void {
    const far = max(1e-6, length(inX, inY));
    // Beside one another along the edge, robots numbered together as far apart as they may be.
    const along = (2 * ((0.5 + tag * 0.6180339887) % 1) - 1) * max(ROBOT_ROOM_TO_STAND, door[2] - ROBOT_STANDS_IN);
    const x = door[0] + (inX * ROBOT_STANDS_IN - inY * along) / far - on.x;
    const y = door[1] + (inY * ROBOT_STANDS_IN + inX * along) / far - on.y;
    const c = cos(on.angle);
    const s = sin(on.angle);
    const block = blockIn(on.spec);
    const halfL = max(0, block.length / 2 - ROBOT_STANDS_IN);
    const halfW = max(0, on.spec.width / 2 - ROBOT_STANDS_IN);
    const u = block.along + max(-halfL, min(halfL, x * c + y * s - block.along));
    const v = max(-halfW, min(halfW, y * c - x * s));
    spot.x = on.x + u * c - v * s;
    spot.y = on.y + u * s + v * c;
}

/**
 * Robot `tag`'s own point on module `m` of a design, from the module's middle,
 * into `spot`: a low-discrepancy sequence by tag, so robots numbered together
 * are apart.
 */
export function pointOn(design: ShipDesign, m: number, tag: number): void {
    const { spec, angle } = design.modules[m]!;
    const u = (tag * 0.7548776662 + robotShare(m, 1)) % 1;
    const v = (tag * 0.5698402911 + robotShare(m, 2)) % 1;
    const corners = spec.vertices;
    if (corners !== undefined) {
        // A shaped module's box is not centred on it: one triangle of the fan
        // from its middle, and a point within it, so the spot is on the matter.
        const n = corners.length / 2;
        const k = floor(u * n);
        const f = u * n - k;
        const reach = ROBOT_SPOT_SHARE * sqrt(v);
        const j = (k + 1) % n;
        const x = reach * ((1 - f) * corners[2 * k]! + f * corners[2 * j]!);
        const y = reach * ((1 - f) * corners[2 * k + 1]! + f * corners[2 * j + 1]!);
        const c = cos(spec.angle ?? 0);
        const s = sin(spec.angle ?? 0);
        spot.x = x * c - y * s;
        spot.y = x * s + y * c;
        return;
    }
    const block = blockIn(spec);
    const along = block.along + (2 * u - 1) * ROBOT_SPOT_SHARE * 0.5 * block.length;
    const across = (2 * v - 1) * ROBOT_SPOT_SHARE * 0.5 * spec.width;
    const c = cos(angle);
    const s = sin(angle);
    spot.x = along * c - across * s;
    spot.y = along * s + across * c;
}

/**
 * Where robot `tag` crosses module `path[j]`, which it only passes over on its
 * way from `path[j - 1]` to `path[j + 1]`, from the module's middle, into
 * `spot`: halfway between where it comes in and where it goes out, strayed
 * from by a little of its own spot so a file of robots does not walk in one
 * another's steps. False where either way across is not a face.
 */
export function passSpot(design: ShipDesign, path: Int32Array, j: number, tag: number): boolean {
    const m = path[j]!;
    const into = doorBetween(design, path[j - 1]!, m);
    const out = doorBetween(design, m, path[j + 1]!);
    if (into === null || out === null) return false;
    pointOn(design, m, tag);
    const module = design.modules[m]!;
    spot.x = (into[0] + out[0]) / 2 - module.x + ROBOT_PASS_SPREAD * spot.x;
    spot.y = (into[1] + out[1]) / 2 - module.y + ROBOT_PASS_SPREAD * spot.y;
    return true;
}

/**
 * Where robot `tag`'s way along `path` turns at `path[j]`, design frame, into
 * `spot`: its own spot at either end, and where it passes over each module
 * between. What it walks, and what it is drawn walking.
 */
export function wayPoint(design: ShipDesign, path: Int32Array, j: number, tag: number, last = path.length - 1): void {
    if (j === 0 || j === last || !passSpot(design, path, j, tag)) spotOn(design, path[j]!, tag);
    const module = design.modules[path[j]!]!;
    spot.x += module.x;
    spot.y += module.y;
}

/**
 * The length of robot `tag`'s leg out of `path[leg]`, m, on a path ending at
 * `path[last]`: from where it turns there, by the door the two modules share,
 * to where it turns next, as it is drawn walking.
 */
export function legLength(design: ShipDesign, path: Int32Array, leg: number, tag: number, last = path.length - 1): number {
    wayPoint(design, path, leg, tag, last);
    const x = spot.x;
    const y = spot.y;
    wayPoint(design, path, leg + 1, tag, last);
    const door = crossedAt(design, path, leg, last);
    if (door === null) return length(spot.x - x, spot.y - y);
    return length(door[0] - x, door[1] - y) + length(spot.x - door[0], spot.y - door[1]);
}

/** The module a robot is on: where it stands, or of the two its leg joins, the nearer. At a part too small to stand on, it is on that part's foothold. */
export function robotOn(design: ShipDesign, robot: Robot): number {
    const { path, leg, at } = robot;
    const walking = path !== null && leg < path.length - 1;
    const on = walking && robot.along * 2 >= legLength(design, path, leg, robot.tag) ? path[leg + 1]! : at;
    // In its berth, or passing over it on the way to somewhere else.
    if ((on === robot.bay && robot.away < 0) || (walking && on !== path[0] && on !== path[path.length - 1])) return on;
    const beside = standsBy(design, robot, on);
    return beside < 0 ? on : beside;
}

/** How far across a module must be for `robot` to stand on it, m. */
export const roomToStand = (robot: Robot): number => ROBOT_ROOM_TO_STAND * (robot.companion ? COMPANION_SCALE : 1);

/** Where a robot crosses on leg `leg` of a path ending at `path[last]`, or null where it goes straight there: over a seam, or stopping on, or starting from, its foothold for the part beyond. */
export function crossedAt(design: ShipDesign, path: Int32Array, leg: number, last = path.length - 1): Door | null {
    const from = path[leg]!;
    const to = path[leg + 1]!;
    if ((leg + 1 === last && footholdOf(design, to) === from) || (leg === 0 && footholdOf(design, from) === to)) return null;
    return doorBetween(design, from, to);
}

/**
 * A share, from 0 up to 1, that robot `tag` has of something numbered `salt`:
 * scattered, but the same every time it is asked.
 */
export function robotShare(tag: number, salt: number): number {
    let h = imul(tag + 1, 0x9e3779b1) ^ imul(salt + 1, 0x85ebca6b);
    h = imul(h ^ (h >>> 16), 0x7feb352d);
    h = imul(h ^ (h >>> 15), 0x846ca68b);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** How much of what a broad module lets it run beyond `ROBOT_SPEED` a robot may give up, at most, at its own pace. */
const ROBOT_PACE_SPREAD = 0.3;

/**
 * How fast robot `tag` crosses between modules `a` and `b` of a design: as
 * fast as the narrower lets it, less some of what that is beyond `ROBOT_SPEED`
 * by its own pace, so a crowd out on rock spreads rather than keeping step.
 */
function stepSpeed(design: ShipDesign, a: number, b: number, tag: number): number {
    const over = robotSpeedOver(design.modules[a]!.spec);
    const onto = robotSpeedOver(design.modules[b]!.spec);
    const room = (over < onto ? over : onto) - ROBOT_SPEED;
    return ROBOT_SPEED + room * (1 - ROBOT_PACE_SPREAD * robotShare(tag, 0));
}

/** Move a robot `dt` seconds along its path over `design`, each leg at its own speed. */
export function crawl(design: ShipDesign, robot: Robot, dt: number): void {
    const path = robot.path!;
    let time = dt;
    while (robot.leg < path.length - 1) {
        const speed = stepSpeed(design, path[robot.leg]!, path[robot.leg + 1]!, robot.tag);
        const left = legLength(design, path, robot.leg, robot.tag) - robot.along;
        if (speed * time < left) {
            robot.along += speed * time;
            return;
        }
        time -= left / speed;
        robot.along = 0;
        robot.leg++;
        robot.at = path[robot.leg]!;
    }
}

/** Seconds robot `tag` takes to walk to module `to` by the routes `walk` left in `prev`. */
export function walkTime(design: ShipDesign, prev: Int32Array, to: number, tag: number): number {
    let count = 1;
    for (let m = to; prev[m]! >= 0; m = prev[m]!) count++;
    if (count < 2) return 0;
    if (walked.length < count) walked = new Int32Array(count * 2);
    for (let m = to, k = count - 1; k >= 0; m = prev[m]!, k--) walked[k] = m;
    let time = 0;
    for (let leg = 0; leg < count - 1; leg++)
        time += legLength(design, walked, leg, tag, count - 1) / stepSpeed(design, walked[leg]!, walked[leg + 1]!, tag);
    return time;
}

/** The way `walkTime` measures, kept between calls so measuring allocates nothing once grown. */
let walked = new Int32Array(16);

/** How near two faces must lie to be the one weld, m: well past `ATTACHMENT_TOLERANCE`, for rounding. */
const DOOR_TOLERANCE = 0.05;

/** The middle of where two modules meet, x and y, and how far along that goes to either side, m. */
export type Door = readonly [number, number, number];
const doors = new WeakMap<ShipDesign, Map<number, Door | null>>();
const outlineA: number[] = [];
const outlineB: number[] = [];

/**
 * The middle of where the blocks of modules `a` and `b` of a design meet, in its frame: the
 * longest stretch of a face of one lying along a face of the other, or the
 * corner they touch at, the way a robot crosses from one to the other. Null
 * where no face of one lies along one of the other, as a seam's may not.
 */
export function doorBetween(design: ShipDesign, a: number, b: number): Door | null {
    let byPair = doors.get(design);
    if (byPair === undefined) {
        byPair = new Map();
        doors.set(design, byPair);
    }
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const key = lo * design.modules.length + hi;
    const known = byPair.get(key);
    if (known !== undefined) return known;
    const { spec, x, y } = design.modules[lo]!;
    const met = meeting(spec, design.modules[hi]!.spec);
    // From the blueprint's frame, which outlines are in, to the design's.
    const door = met === null ? null : ([met[0] - (spec.x - x), met[1] - (spec.y - y), met[2]] as const);
    byPair.set(key, door);
    return door;
}

/** The middle of where the blocks of two modules meet, as `doorBetween` has it, in their blueprint's frame. */
export function meeting(a: ModuleSpec, b: ModuleSpec): Door | null {
    const na = moduleOutline(blockBox(a), outlineA);
    const nb = moduleOutline(blockBox(b), outlineB);
    // A corner they only touch at is a stretch of nought, still a way across.
    let best = -DOOR_TOLERANCE;
    let door: Door | null = null;
    for (let i = 0; i < na; i++) {
        const px = outlineA[2 * i]!;
        const py = outlineA[2 * i + 1]!;
        const ex = outlineA[2 * ((i + 1) % na)]! - px;
        const ey = outlineA[2 * ((i + 1) % na) + 1]! - py;
        const span = length(ex, ey);
        if (!(span > 0)) continue;
        const ux = ex / span;
        const uy = ey / span;
        for (let j = 0; j < nb; j++) {
            const qx = outlineB[2 * j]! - px;
            const qy = outlineB[2 * j + 1]! - py;
            const fx = outlineB[2 * ((j + 1) % nb)]! - px;
            const fy = outlineB[2 * ((j + 1) % nb) + 1]! - py;
            // Facing it, and on the same line: what touches, wound the other way.
            const along = (fx - qx) * ux + (fy - qy) * uy;
            if (!(along < 0) || abs(qx * uy - qy * ux) > DOOR_TOLERANCE || abs(fx * uy - fy * ux) > DOOR_TOLERANCE) continue;
            const s0 = qx * ux + qy * uy;
            const s1 = fx * ux + fy * uy;
            const from = (s0 < s1 ? s0 : s1) > 0 ? (s0 < s1 ? s0 : s1) : 0;
            const to = (s0 < s1 ? s1 : s0) < span ? (s0 < s1 ? s1 : s0) : span;
            if (!(to - from > best)) continue;
            best = to - from;
            const mid = 0.5 * (from + to);
            door = [px + ux * mid, py + uy * mid, max(0, best / 2)];
        }
    }
    return door;
}

/** Every body's robots, by body index, and what each body's bays are building. */
export class Robots {
    private readonly of: (Robot[] | null)[] = [];
    private readonly designs: (ShipDesign | null)[] = [];
    /**
     * The robots each bay is building, by module: seconds of a berth's work each
     * has had, out of `ROBOT_BUILD_TIME`. Its metal is paid and aboard from the start.
     */
    private readonly building: (number[][] | null)[] = [];
    /** The mass of the robots each body's bays are short of, kg, and its moment of inertia, kg·m². */
    private readonly missing: number[] = [];
    private readonly missingSpin: number[] = [];
    /** How many companions have ever been aboard anything: none in most battles, which then need not look for any. */
    companions = 0;

    /**
     * A hull's robots: those `carried` over to it, or for a fresh one every bay
     * full, every robot berthed and ready; and the robots each bay was building
     * (`built`, by module), which a remade hull keeps.
     */
    register(bodyIndex: number, design: ShipDesign, carried?: Robot[], built?: (module: number) => readonly number[]): void {
        let robots: Robot[];
        if (carried !== undefined) {
            robots = carried;
        } else {
            robots = [];
            for (let m = 0; m < design.modules.length; m++) {
                const count = design.modules[m]!.stats.robots;
                const companion = isCompanionCore(design.modules[m]!.spec);
                if (companion) this.companions += count;
                for (let r = 0; r < count; r++) robots.push(stocked(m, robots.length, companion));
            }
        }
        let berths = 0;
        let missing = 0;
        let missingSpin = 0;
        const building: number[][] = [];
        for (let m = 0; m < design.modules.length; m++) {
            const count = design.modules[m]!.stats.robots;
            building.push(count > 0 && built !== undefined ? [...built(m)] : []);
            if (!(count > 0)) continue;
            berths += count;
            let home = building[m]!.length;
            for (const robot of robots) if (robot.bay === m) home++;
            missing += (count - home) * robotMassIn(design.modules[m]!.spec);
            missingSpin += (count - home) * robotMassIn(design.modules[m]!.spec) * spinOf(design, m);
        }
        // A hull with bays keeps a list, empty or not, so a bay that has lost every robot still builds.
        this.of[bodyIndex] = berths > 0 || robots.length > 0 ? robots : null;
        this.designs[bodyIndex] = design;
        this.building[bodyIndex] = berths > 0 ? building : null;
        this.missing[bodyIndex] = missing;
        this.missingSpin[bodyIndex] = missingSpin;
    }

    /** A body's robots, or null for a body with no bays and none aboard. */
    on(bodyIndex: number): Robot[] | null {
        return this.of[bodyIndex] ?? null;
    }

    /** The robots each of a body's bays is building, by module, or null for a body with no bays. */
    buildingOn(bodyIndex: number): number[][] | null {
        return this.building[bodyIndex] ?? null;
    }

    /** What the robots a body's bays are short of weigh, kg. */
    missingMass(bodyIndex: number): number {
        return this.missing[bodyIndex] ?? 0;
    }

    /** What a body's robots have in their holds, kg: part of the body's mass while they do. */
    cargoMass(bodyIndex: number): number {
        let kg = 0;
        for (const robot of this.of[bodyIndex] ?? NONE) kg += robot.metal + robot.cargoFuel;
        return kg;
    }

    /** What they would add to the body's moment of inertia, kg·m². */
    missingInertia(bodyIndex: number): number {
        return this.missingSpin[bodyIndex] ?? 0;
    }

    /** Lose robot `r` of a body: its bay is a robot short. */
    lose(bodyIndex: number, r: number): void {
        const robots = this.of[bodyIndex];
        const design = this.designs[bodyIndex];
        if (!robots || !design) return;
        const robot = robots[r]!;
        robots.splice(r, 1);
        const kg = robotMassIn(design.modules[robot.bay]!.spec);
        this.missing[bodyIndex] = (this.missing[bodyIndex] ?? 0) + kg;
        this.missingSpin[bodyIndex] = (this.missingSpin[bodyIndex] ?? 0) + kg * spinOf(design, robot.bay);
    }

    /** Take robot `robot` aboard a body, into bay `robot.bay`, which has a berth for it. */
    adopt(bodyIndex: number, robot: Robot): void {
        const robots = this.of[bodyIndex];
        const design = this.designs[bodyIndex];
        if (!robots || !design) return;
        robots.push(robot);
        const kg = robotMassIn(design.modules[robot.bay]!.spec);
        this.missing[bodyIndex] = (this.missing[bodyIndex] ?? 0) - kg;
        this.missingSpin[bodyIndex] = (this.missingSpin[bodyIndex] ?? 0) - kg * spinOf(design, robot.bay);
    }

    /** Start a robot in bay `bay` of a body, its metal paid and aboard from now. */
    start(bodyIndex: number, bay: number): void {
        const building = this.building[bodyIndex];
        const design = this.designs[bodyIndex];
        if (!building || !design) return;
        building[bay]!.push(0);
        const kg = robotMassIn(design.modules[bay]!.spec);
        this.missing[bodyIndex] = (this.missing[bodyIndex] ?? 0) - kg;
        this.missingSpin[bodyIndex] = (this.missingSpin[bodyIndex] ?? 0) - kg * spinOf(design, bay);
    }

    /**
     * Stop the least finished of the robots bay `bay` of a body is building,
     * its metal no longer aboard as a robot: the caller puts it back. Says
     * whether there was one.
     */
    cancel(bodyIndex: number, bay: number): boolean {
        const making = this.building[bodyIndex]?.[bay];
        const design = this.designs[bodyIndex];
        if (!making || making.length === 0 || !design) return false;
        let least = 0;
        for (let k = 1; k < making.length; k++) if (making[k]! < making[least]!) least = k;
        making.splice(least, 1);
        const kg = robotMassIn(design.modules[bay]!.spec);
        this.missing[bodyIndex] = (this.missing[bodyIndex] ?? 0) + kg;
        this.missingSpin[bodyIndex] = (this.missingSpin[bodyIndex] ?? 0) + kg * spinOf(design, bay);
        return true;
    }

    /** Finish robot `k` of those bay `bay` of a body is building: a new robot in the bay, without charge until the bay has given it some. */
    finish(bodyIndex: number, bay: number, k: number): void {
        const robots = this.of[bodyIndex];
        const building = this.building[bodyIndex];
        if (!robots || !building) return;
        building[bay]!.splice(k, 1);
        let tag = 0;
        for (const robot of robots) if (robot.tag >= tag) tag = robot.tag + 1;
        robots.push(empty(bay, tag));
    }

    /**
     * The robots that go with a remade hull, renumbered by `moduleOf`, which
     * gives a module of the old body's design its index in the new one, or -1.
     * Only one whose bay comes over, with the module it is at or its foothold
     * for that, goes: it can still get home. Taken from the old body, so a piece cut off takes its robots with it.
     * Each carries on where it was and about what it was about, walking the
     * same welds; one whose way or whose work did not come over finds new
     * (`Ships.tend`).
     */
    take(bodyIndex: number, moduleOf: (module: number) => number): Robot[] {
        const robots = this.of[bodyIndex];
        const out: Robot[] = [];
        if (robots === null || robots === undefined) return out;
        const left: Robot[] = [];
        const design = this.designs[bodyIndex];
        for (const robot of robots) {
            const bay = moduleOf(robot.bay);
            let at = robot.away >= 0 ? bay : moduleOf(robot.at);
            if (bay >= 0 && at < 0 && design !== null && design !== undefined) {
                // Its part has gone, but not what it stood on to work on it.
                const on = robotOn(design, robot);
                if (on === footholdOf(design, robot.at, roomToStand(robot))) at = moduleOf(on);
            }
            if (bay < 0 || at < 0) {
                left.push(robot);
                continue;
            }
            robot.bay = bay;
            // Out on its rock, it is where it was there.
            if (robot.away >= 0) {
                out.push(robot);
                continue;
            }
            robot.at = at;
            robot.target = robot.target >= 0 ? moduleOf(robot.target) : -1;
            if (robot.target < 0) {
                robot.build = -1;
                robot.strip = false;
            }
            robot.idleAt = -1;
            robot.stoodOn = -1;
            const path = robot.path;
            if (path !== null) {
                for (let k = 0; k < path.length && robot.path !== null; k++) {
                    const to = moduleOf(path[k]!);
                    if (to < 0) robot.path = null;
                    else path[k] = to;
                }
                if (robot.path === null) {
                    robot.leg = 0;
                    robot.along = 0;
                }
            }
            out.push(robot);
        }
        this.of[bodyIndex] = left;
        return out;
    }

    forget(bodyIndex: number): void {
        this.of[bodyIndex] = null;
        this.designs[bodyIndex] = null;
        this.building[bodyIndex] = null;
        this.missing[bodyIndex] = 0;
        this.missingSpin[bodyIndex] = 0;
    }
}

/** Moment about the centre of mass per kilogram at module `m`, m². */
function spinOf(design: ShipDesign, m: number): number {
    const module = design.modules[m]!;
    const { length, width } = module.spec;
    return (length * length + width * width) / 12 + module.x * module.x + module.y * module.y;
}

/** A robot in its bay, charged, its hold empty: the metal it works with comes out of its ship's holds. */
function stocked(bay: number, tag: number, companion = false): Robot {
    return {
        companion,
        body: companion ? newBody() : null,
        offX: 0,
        offY: 0,
        offFaced: 0,
        offFar: 0,
        beside: false,
        bay,
        at: bay,
        mode: RobotMode.Berthed,
        target: -1,
        build: -1,
        strip: false,
        metal: 0,
        cargoFuel: 0,
        path: null,
        leg: 0,
        along: 0,
        charge: companion ? COMPANION_BULK * ROBOT_CHARGE : ROBOT_CHARGE,
        handling: Handling.Settled,
        idleAt: -1,
        stood: 1,
        stoodOn: -1,
        away: -1,
        awayDesign: null,
        bound: -1,
        tag,
        offRock: false,
    };
}

/** A robot just built, to be charged before it goes anywhere. */
function empty(bay: number, tag: number): Robot {
    return { ...stocked(bay, tag), charge: 0 };
}
