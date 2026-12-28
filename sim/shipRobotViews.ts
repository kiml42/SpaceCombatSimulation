import type { Bodies } from "./bodies.js";
import type { ShipDesign } from "./blueprint.js";
import { berthGrid, ROBOT_BUILD_TIME, ROBOT_REFILL_TIME } from "./modules.js";
import { atan2, cos, floor, length, max, min, normalizeAngle, sin } from "./math.js";
import { chargeOf, legLength, loadOf, RobotMode, type Robot } from "./robots.js";
import * as wayStep from "./robots.js";
import type { Ships } from "./ships.js";
import type { Leaper } from "./shipLeap.js";
import { CompanionTask, nearestOn, REST, viewBody, viewMarks } from "./companionBody.js";
import * as shipRebuild from "./shipRebuild.js";
import * as shipRobots from "./shipRobots.js";
import * as shipForage from "./shipForage.js";
import { NONE } from "./none.js";

/**
 * Where each ship's robots are and what they are doing, as the renderer and the
 * inspector read them: berthed, docked, at work, and each one's spot on the hull.
 */

/**
 * How full a robot's bar is drawn, 0 to 1: what it is carrying home while it
 * fetches, whether taking wreckage apart or bound for or out on rock, or else
 * what it still has to spend mending.
 */
function robotLoad(robot: Robot): number {
    const fetching = robot.strip || robot.bound >= 0 || robot.away >= 0 || robot.cargo + robot.cargoFuel > 0;
    return (fetching ? robot.cargo + robot.cargoFuel : robot.metal) / loadOf(robot);
}

/** How far about where its claw grips a robot of a moored ship stands, as a share of its spot on the claw. */
const ROBOT_GRIP_SPREAD = 0.3;

/**
 * How many robots are home in each module of ship `i`'s hull, by module,
 * into `out`: all nought unless `i` is the ship that flies the body.
 */
export function robotsBerthed(ships: Ships, i: number, out: number[]): void {
    const b = ships.bodyStore === null ? -1 : ships.bodyStore.indexOf(ships.bodyIds[i]!);
    const design = b >= 0 ? ships.hullDesign[b] : null;
    out.length = design?.modules.length ?? 0;
    out.fill(0);
    if (b < 0 || ships.shipByBody[b] !== i) return;
    for (const robot of ships.robots.on(b) ?? NONE) if (robot.mode === RobotMode.Berthed) out[robot.bay] = (out[robot.bay] ?? 0) + 1;
}

/** How full the metal bar of a robot at home is: unloading what it fetched, it empties; topping up what it mends with, it fills. */
function dockedMetal(robot: Robot): number {
    const left = robot.refill / ROBOT_REFILL_TIME;
    if (!(robot.refill > 0)) return robot.metal / loadOf(robot);
    return robot.brought > 0 ? robot.brought * left : 1 - left;
}

/**
 * Each robot home on ship `i`'s hull, four numbers apiece into `out`: its
 * bay, the share of its charge and of its metal it has, its metal counted
 * up over its refill, or what it brought home counted down as it unloads,
 * so that is seen happening, and its berth there. Nothing unless `i`
 * is the ship that flies the body.
 */
export function robotsDocked(ships: Ships, i: number, out: number[]): void {
    out.length = 0;
    const b = ships.bodyStore === null ? -1 : ships.bodyStore.indexOf(ships.bodyIds[i]!);
    if (b < 0 || ships.shipByBody[b] !== i) return;
    const robots = ships.robots.on(b) ?? NONE;
    for (let r = 0; r < robots.length; r++) {
        const robot = robots[r]!;
        if (robot.mode !== RobotMode.Berthed) continue;
        out.push(robot.bay, robot.charge / chargeOf(robot), dockedMetal(robot), berthOf(robots, r));
    }
}

/**
 * For each module of ship `i`'s hull, how many robots it is the bay of,
 * home or out, into `bayRobots`, and how many of those are aboard, holding a
 * berth, into `aboard`; and each robot a bay is building, as its bay and how
 * far it is through, 0 to 1, into `builds`, two numbers apiece, the most
 * nearly finished of a bay first. Nothing unless `i` is the ship that flies the body.
 */
export function robotsByBay(ships: Ships, i: number, bayRobots: number[], aboard: number[], builds: number[]): void {
    const b = ships.bodyStore === null ? -1 : ships.bodyStore.indexOf(ships.bodyIds[i]!);
    const design = b >= 0 ? ships.hullDesign[b] : null;
    bayRobots.length = aboard.length = design?.modules.length ?? 0;
    builds.length = 0;
    bayRobots.fill(0);
    aboard.fill(0);
    if (b < 0 || ships.shipByBody[b] !== i) return;
    for (const robot of ships.robots.on(b) ?? NONE) {
        bayRobots[robot.bay] = (bayRobots[robot.bay] ?? 0) + 1;
        if (robot.away < 0) aboard[robot.bay] = (aboard[robot.bay] ?? 0) + 1;
    }
    // Off its ship, the companion is still its ship's.
    for (let k = 0; k < ships.leapers.length; k++) {
        if (ships.leapers[k]!.home !== i) continue;
        const bay = shipRobots.freeBerth(ships, ships.bodyStore!, i, true);
        if (bay >= 0) bayRobots[bay]!++;
    }
    const making = ships.robots.buildingOn(b);
    if (making !== null) for (let m = 0; m < making.length; m++) for (const done of making[m]!) builds.push(m, done / ROBOT_BUILD_TIME);
}

/**
 * Each robot out on ship `i`'s hull, `ROBOT_VIEW_STRIDE` numbers apiece into
 * `out`: where it is and which way it faces, in its body's frame, and the
 * share of its charge and of its metal it has left, and 1 for the companion. Nothing unless `i` is
 * the ship that flies the body, so a hull two ships share shows its robots
 * once.
 */
export function robotViews(ships: Ships, i: number, out: number[]): void {
    out.length = 0;
    const b = ships.bodyStore === null ? -1 : ships.bodyStore.indexOf(ships.bodyIds[i]!);
    if (b < 0 || ships.shipByBody[b] !== i) return;
    const robots = ships.robots.on(b) ?? NONE;
    const design = ships.hullDesign[b];
    const bodies = ships.bodyStore!;
    if (design === null || design === undefined) return;
    ships.placeOwner = i;
    ships.placeHull = b;
    // A rock shows the robots stranded on it, where they stand, dotted over the module as any are.
    const here = ships.strandedHere;
    here.length = 0;
    for (let k = 0; k < ships.stranded.length; k++) {
        const robot = ships.stranded[k]!.robot;
        if (robot.awayDesign === design && bodies.indexOf(ships.bodyIds[robot.away]!) === b) here.push(robot);
    }
    for (let k = 0; k < here.length; k++) {
        const robot = here[k]!;
        const module = design.modules[robot.at]!;
        const heading = robotFacing(ships, design, here, k);
        out.push(
            module.x + ships.robotDx,
            module.y + ships.robotDy,
            heading,
            robot.charge / chargeOf(robot),
            (robot.cargo + robot.cargoFuel) / loadOf(robot),
            robot.companion ? 1 : 0,
            taskOf(robot),
            robot.tag,
        );
    }
    for (let r = 0; r < robots.length; r++) {
        const robot = robots[r]!;
        if (robot.mode === RobotMode.Berthed) continue;
        if (robot.away >= 0) {
            awayView(ships, b, robots, r, out);
            continue;
        }
        const here = design.modules[robot.at]!;
        const charge = robot.charge / chargeOf(robot);
        // Taking wreckage apart, it fills with what it carries home.
        const metal = robotLoad(robot);
        const heading = robotFacing(ships, design, robots, r);
        out.push(here.x + ships.robotDx, here.y + ships.robotDy, heading, charge, metal, robot.companion ? 1 : 0, taskOf(robot), robot.tag);
    }
    for (let k = 0; k < ships.leapers.length; k++) if (ships.leapers[k]!.home === i) leaperView(ships, b, ships.leapers[k]!, out);
}

/**
 * Each companion `robotViews` or `robotsDocked` would have for ship `i`, home or out,
 * `COMPANION_VIEW_STRIDE` numbers apiece into `out` (`viewBody`), in its body's frame.
 */
export function companionViews(ships: Ships, i: number, out: number[]): void {
    companionsHere(ships, i, out, (bodies, robot, b) => {
        const metal = robot.mode === RobotMode.Berthed ? dockedMetal(robot) : robotLoad(robot);
        viewBody(bodies, robot.body!, b, robot.charge / chargeOf(robot), metal, out);
    });
}

/** The scrapes the feet of ship `i`'s companions have left on whatever they skidded over, `MARK_VIEW_STRIDE` numbers apiece into `out`, in its body's frame. */
export function companionMarks(ships: Ships, i: number, out: number[]): void {
    companionsHere(ships, i, out, (bodies, robot, b) => viewMarks(bodies, robot.body!, b, out));
}

/** Each companion of ship `i`, home or out, whose body is `b`, with `out` emptied first. */
function companionsHere(ships: Ships, i: number, out: number[], visit: (bodies: Bodies, robot: Robot, b: number) => void): void {
    out.length = 0;
    const bodies = ships.bodyStore;
    const b = bodies === null ? -1 : bodies.indexOf(ships.bodyIds[i]!);
    if (bodies === null || b < 0 || ships.shipByBody[b] !== i || ships.robots.companions === 0) return;
    const view = (robot: Robot): void => {
        // Not stood anywhere until the first step.
        if (robot.body !== null && !Number.isNaN(robot.body.x)) visit(bodies, robot, b);
    };
    for (const robot of ships.robots.on(b) ?? NONE) view(robot);
    for (const { robot } of ships.stranded) if (bodies.indexOf(ships.bodyIds[robot.away]!) === b) view(robot);
    for (const { robot, home } of ships.leapers) if (home === i) view(robot);
}

/**
 * Where robot `r` is drawn from the middle of the module it is on, into
 * `robotDx` and `robotDy`, and which way it faces. Each robot has its own
 * spot on each module (`spotOn`), works there, and crawls straight from its
 * spot on one module to its spot on the next, so it arrives where it works.
 */
export function robotPlace(ships: Ships, design: ShipDesign, robots: readonly Robot[], r: number): number {
    const robot = robots[r]!;
    const here = design.modules[robot.at]!;
    const path = robot.path;
    const walking = path !== null && robot.leg < path.length - 1;
    // Only passing over the module it is on, or the next, it keeps to the way through rather than its spot there.
    if (!walking || robot.leg === 0 || !passSpot(ships, design, path, robot.leg, robot.tag)) spotFor(ships, design, robot.at, robots, r);
    // It sets out from wherever it is.
    const off = walking && robot.leg === 0 && !robot.companion;
    const fromX = ships.spotX + (off ? robot.offX : 0);
    const fromY = ships.spotY + (off ? robot.offY : 0);
    if (walking) {
        const next = path[robot.leg + 1]!;
        const there = design.modules[next]!;
        if (robot.leg + 1 === path.length - 1 || !passSpot(ships, design, path, robot.leg + 1, robot.tag))
            spotFor(ships, design, next, robots, r);
        const leg = legLength(design, path, robot.leg, robot.tag);
        const t = leg > 0 ? min(1, robot.along / leg) : 0;
        const toX = there.x + ships.spotX - here.x;
        const toY = there.y + ships.spotY - here.y;
        // By where the two meet, so it never crosses a gap between their corners.
        const ends = robot.leg + 1 === path.length - 1 && wayStep.standsBy(design, robot, next) === robot.at;
        const door = ends ? null : wayStep.crossedAt(design, path, robot.leg);
        const doorX = door === null ? fromX : door[0] - here.x;
        const doorY = door === null ? fromY : door[1] - here.y;
        const first = length(doorX - fromX, doorY - fromY);
        const second = length(toX - doorX, toY - doorY);
        const gone = t * (first + second);
        if (gone < first) {
            const share = first > 0 ? gone / first : 0;
            ships.robotDx = fromX + (doorX - fromX) * share;
            ships.robotDy = fromY + (doorY - fromY) * share;
            // Facing the way it crawls.
            return atan2(doorY - fromY, doorX - fromX);
        }
        const share = second > 0 ? (gone - first) / second : 1;
        ships.robotDx = doorX + (toX - doorX) * share;
        ships.robotDy = doorY + (toY - doorY) * share;
        return atan2(toY - doorY, toX - doorX);
    }
    ships.robotDx = fromX + robot.offX;
    ships.robotDy = fromY + robot.offY;
    // Facing where it steps to.
    if (robot.offX !== 0 || robot.offY !== 0) return atan2(-robot.offY, -robot.offX);
    // Facing what it is to start building, over the edge, or what it stands beside, or in to the middle of the block it is on.
    const x = here.x + fromX;
    const y = here.y + fromY;
    const beside = startAt(ships, design, robot, robot.at) ?? (wayStep.standsBy(design, robot, robot.at) >= 0 ? here : null);
    if (beside !== null && nearestOn(beside, x, y) > 0) return atan2(REST.y - y, REST.x - x);
    wayStep.middleOf(here);
    return atan2(wayStep.middle.y - fromY, wayStep.middle.x - fromX);
}

/** What robot `robot` is to start building from module `m`, or null if it is not, or there is no edge there to build it from. The companion finds its own way to it (`companionTend.ts`). */
function startAt(ships: Ships, design: ShipDesign, robot: Robot, m: number): shipRebuild.Start | null {
    if (robot.build < 0 || robot.companion || robot.away >= 0 || m !== robot.target) return null;
    if (robot.mode !== RobotMode.Out && robot.mode !== RobotMode.Working) return null;
    const owner = ships.placeHull < 0 ? -1 : ships.pilotAt(ships.placeHull, robot.bay);
    if (owner < 0) return null;
    const start = shipRebuild.startOf(ships, owner, design, robot.build, m);
    return start === null || start.door === null ? null : start;
}

/** What robot `robot` is at, on the module it is on, that its spot there goes by. */
export const jobHere = (robot: Robot): number =>
    robot.at === robot.target && (robot.mode === RobotMode.Working || robot.mode === RobotMode.Out)
        ? robot.build >= 0
            ? robot.build
            : AT_IT
        : -1;
/** `jobHere` for one at the module it is on, rather than starting another from it. */
const AT_IT = -2;

/**
 * Have robot `r`, whose spot on the module it is on has changed, step over
 * there from where it was, `was` then being what it was at (`jobHere`).
 */
export function stepOver(ships: Ships, design: ShipDesign, robots: readonly Robot[], r: number, was: number): void {
    const robot = robots[r]!;
    const { mode, target, build, path } = robot;
    robot.mode = RobotMode.Working;
    robot.target = was === -1 ? -1 : robot.at;
    robot.build = was === AT_IT ? -1 : was;
    robot.path = null;
    const faced = robotFacing(ships, design, robots, r);
    const x = ships.robotDx;
    const y = ships.robotDy;
    robot.mode = mode;
    robot.target = target;
    robot.build = build;
    robot.path = path;
    stepFrom(ships, design, robots, r, x, y, faced);
}

/** Have robot `r` be at (`x`, `y`) from the middle of the module it is on, facing `faced`, on its way to its spot there. */
function stepFrom(ships: Ships, design: ShipDesign, robots: readonly Robot[], r: number, x: number, y: number, faced: number): void {
    const robot = robots[r]!;
    spotFor(ships, design, robot.at, robots, r);
    robot.offX = x - ships.spotX;
    robot.offY = y - ships.spotY;
    robot.offFaced = faced;
    robot.offFar = length(robot.offX, robot.offY);
}

/** A robot standing on a hull about to be remade, where that is in its blueprint's frame, and which way it faces. */
interface Stood {
    readonly robot: Robot;
    readonly x: number;
    readonly y: number;
    readonly faced: number;
}

/** Closer than this to its new spot, a robot is there, m: its spot shifts a little with each strip of what it works on. */
const NEAR_ENOUGH = 0.2;

/** Where each robot out on body `b`, of `design`, stands, for `keepStanding` once the hull is remade. */
export function whereStood(ships: Ships, b: number, design: ShipDesign): readonly Stood[] {
    const robots = ships.robots.on(b);
    if (robots === null) return NONE;
    ships.placeOwner = ships.shipByBody[b]!;
    ships.placeHull = b;
    const stood: Stood[] = [];
    for (let r = 0; r < robots.length; r++) {
        const robot = robots[r]!;
        if (robot.companion || robot.away >= 0 || robot.mode === RobotMode.Berthed) continue;
        const faced = robotFacing(ships, design, robots, r);
        const { x, y } = design.modules[robot.at]!;
        stood.push({ robot, x: x + ships.robotDx + design.centreOfMassX, y: y + ships.robotDy + design.centreOfMassY, faced });
    }
    return stood;
}

/** Have each robot that `stood` on body `b`, now of `design`, walk to where it is to stand on that, if it is elsewhere. */
export function keepStanding(ships: Ships, b: number, design: ShipDesign, stood: readonly Stood[]): void {
    const robots = ships.robots.on(b);
    if (robots === null) return;
    ships.placeOwner = ships.shipByBody[b]!;
    ships.placeHull = b;
    for (const { robot, x, y, faced } of stood) {
        const r = robots.indexOf(robot);
        // One on its way keeps to it.
        if (r < 0 || robot.path !== null) continue;
        const here = design.modules[robot.at]!;
        const stepping = robot.offX !== 0 || robot.offY !== 0;
        const { offFaced, offFar } = robot;
        stepFrom(ships, design, robots, r, x - design.centreOfMassX - here.x, y - design.centreOfMassY - here.y, faced);
        if (stepping) {
            // Already stepping over, it turns as it was going to.
            if (offFar > robot.offFar) [robot.offFaced, robot.offFar] = [offFaced, offFar];
        } else if (robot.offFar < NEAR_ENOUGH) robot.offX = robot.offY = 0;
    }
}

/** What a robot's tools are at. */
const taskOf = (robot: Robot): CompanionTask =>
    robot.mode !== RobotMode.Working || robot.target < 0 || robot.bound >= 0 || robot.offX !== 0 || robot.offY !== 0
        ? CompanionTask.None
        : robot.strip
          ? CompanionTask.Cut
          : CompanionTask.Weld;

/** How far either side of where it is a robot's way is taken from, to turn by, m: it swings round over twice that, rather than all at once. */
const TURNS_OVER = 0.3;

/**
 * Which way robot `r` is seen to face: as `robotPlace` has it, but for turning
 * as it goes, from the way it faced where it set out to the way it will face
 * where it stops. Leaves `robotPlace`'s place. For a view alone.
 */
export function robotFacing(ships: Ships, design: ShipDesign, robots: readonly Robot[], r: number): number {
    const robot = robots[r]!;
    const { path, leg, along, at } = robot;
    const off = robot.offX !== 0 || robot.offY !== 0;
    if (off && robot.companion) return robotPlace(ships, design, robots, r);
    if (path === null || leg >= path.length - 1)
        return off ? stepFacing(ships, design, robots, r) : standing(ships, design, robots, r, robot.at);
    const length0 = legLength(design, path, leg, robot.tag);
    wayOn(ships, design, robots, r, along - TURNS_OVER, length0);
    const behindX = WAY.x;
    const behindY = WAY.y;
    const start = WAY.past;
    wayOn(ships, design, robots, r, along + TURNS_OVER, length0);
    const dx = WAY.x - behindX;
    const dy = WAY.y - behindY;
    const stop = WAY.past;
    robot.leg = leg;
    robot.along = along;
    robot.at = at;
    let heading = dx * dx + dy * dy > 1e-12 ? atan2(dy, dx) : robotPlace(ships, design, robots, r);
    // Short of either end of its way, from or to how it stands there.
    if (start < 0) heading = partWay(heading, off ? robot.offFaced : facingAt(ships, design, robots, r, path[0]!), -start / TURNS_OVER);
    if (stop > 0) heading = partWay(heading, facingAt(ships, design, robots, r, path[path.length - 1]!), stop / TURNS_OVER);
    robotPlace(ships, design, robots, r);
    return heading;
}

/** Which way robot `r` faces as it steps over to its spot: round from how it stood to the way it goes, and then to how it will stand. */
function stepFacing(ships: Ships, design: ShipDesign, robots: readonly Robot[], r: number): number {
    const robot = robots[r]!;
    const left = length(robot.offX, robot.offY);
    const stands = facingAt(ships, design, robots, r, robot.at);
    let heading = robotPlace(ships, design, robots, r);
    const over = min(TURNS_OVER, robot.offFar / 2);
    if (robot.offFar - left < over) heading = partWay(robot.offFaced, heading, (robot.offFar - left) / over);
    else if (left < over) heading = partWay(heading, stands, 1 - left / over);
    return heading;
}

/** Where a robot is `s` along its leg, or on or back past it, design frame; and how far past either end of its way that would be. */
const WAY = { x: 0, y: 0, past: 0 };
function wayOn(ships: Ships, design: ShipDesign, robots: readonly Robot[], r: number, s: number, here: number): void {
    const robot = robots[r]!;
    const path = robot.path!;
    let leg = robot.leg;
    let far = here;
    while (s < 0 && leg > 0) s += legLength(design, path, --leg, robot.tag);
    if (leg !== robot.leg) far = legLength(design, path, leg, robot.tag);
    while (s > far && leg < path.length - 2) {
        s -= far;
        far = legLength(design, path, ++leg, robot.tag);
    }
    const on = max(0, min(far, s));
    const was = [robot.leg, robot.along, robot.at] as const;
    robot.leg = leg;
    robot.along = on;
    robot.at = path[leg]!;
    robotPlace(ships, design, robots, r);
    WAY.x = design.modules[robot.at]!.x + ships.robotDx;
    WAY.y = design.modules[robot.at]!.y + ships.robotDy;
    WAY.past = s - on;
    [robot.leg, robot.along, robot.at] = was;
}

/** Which way robot `r` faces standing where its way starts or ends, on module `m`. */
function facingAt(ships: Ships, design: ShipDesign, robots: readonly Robot[], r: number, m: number): number {
    const robot = robots[r]!;
    const { path, at, offX, offY } = robot;
    robot.path = null;
    robot.at = m;
    robot.offX = robot.offY = 0;
    const heading = standing(ships, design, robots, r, m);
    robot.path = path;
    robot.at = at;
    robot.offX = offX;
    robot.offY = offY;
    return heading;
}

/** Which way it faces standing on module `m`: ahead in its berth, and otherwise as `robotPlace` has it, whose place this leaves. */
function standing(ships: Ships, design: ShipDesign, robots: readonly Robot[], r: number, m: number): number {
    const robot = robots[r]!;
    const heading = robotPlace(ships, design, robots, r);
    if (robot.away < 0 && m === robot.bay) return design.modules[m]!.angle;
    const rock = grippedBy(ships, robot, m);
    if (rock < 0) return heading;
    // The way the claw points, on it and on the rock alike, as it steps from one to the other.
    const angle = ships.bodyStore!.angle;
    const hull = ships.placeHull;
    const points = ships.hullDesign[hull]!.modules[ships.mooredClaw[ships.placeOwner]!]!.angle;
    return robot.away < 0 ? points : points + angle[hull]! - angle[rock]!;
}

/** The body of the rock its ship's claw has hold of, if module `m` is that claw and `robot` is crossing it, or, for one out on the rock where it is gripped; or -1. */
function grippedBy(ships: Ships, robot: Robot, m: number): number {
    const owner = ships.placeOwner;
    const bodies = ships.bodyStore!;
    const claw = ships.mooredClaw[owner]!;
    if (claw < 0 || ships.placeHull < 0) return -1;
    // Bound for the rock, or back from it: mending the claw, it is on its block as at any part.
    const crossing = robot.bound >= 0 || robot.cargo + robot.cargoFuel > 0;
    const here =
        robot.away < 0 ? m === claw && crossing : robot.away === ships.parkedOn[owner] && m === shipForage.heldRock(ships, bodies, owner);
    return here ? ships.carrierBodyOf(bodies, owner) : -1;
}

/** `share` of the way round from `from` to `to`, the short way. */
const partWay = (from: number, to: number, share: number): number => from + normalizeAngle(to - from) * min(1, share);

/**
 * Robot `r`'s spot on module `m` of `design`, its own hull's or, out, its
 * rock's, from the module's middle, into `spotX` and `spotY`. Its own bay's
 * is its berth, so it walks home onto its pad. Moored, its claw's is where
 * the claw grips, and the gripped rock's is the same place, so it steps
 * across without moving; by what it is to start building, the edge that will
 * join on to; elsewhere, its own spot on the module (`spotOn`).
 */
export function spotFor(ships: Ships, design: ShipDesign, m: number, robots: readonly Robot[], r: number): void {
    const robot = robots[r]!;
    const owner = ships.placeOwner;
    const hull = ships.placeHull;
    // At the edge of what it builds from, where that will be.
    const start = startAt(ships, design, robot, m);
    if (start !== null) {
        const on = design.modules[m]!;
        const door = start.door!;
        wayStep.standBy(on, door, door[0] - start.x, door[1] - start.y, robot.tag);
        ships.spotX = wayStep.spot.x - on.x;
        ships.spotY = wayStep.spot.y - on.y;
        return;
    }
    if (robot.away < 0 && m === robot.bay) {
        berthSpot(ships, design, m, robots, r);
        return;
    }
    const claw = ships.mooredClaw[owner]!;
    const bodies = ships.bodyStore!;
    const cb = grippedBy(ships, robot, m);
    if (cb < 0) {
        wayStep.spotOn(design, m, robot.tag, wayStep.standsBy(design, robot, m));
        ships.spotX = wayStep.spot.x;
        ships.spotY = wayStep.spot.y;
        return;
    }
    // The grip, in the hull's frame, by way of the world, with a little of its own spot on the claw about it.
    const hd = ships.hullDesign[hull]!;
    const rd = ships.hullDesign[cb]!;
    const rc = cos(bodies.angle[cb]!);
    const rs = sin(bodies.angle[cb]!);
    const gx = ships.mooredGripX[owner]! - rd.centreOfMassX;
    const gy = ships.mooredGripY[owner]! - rd.centreOfMassY;
    const wx = bodies.x[cb]! + gx * rc - gy * rs - bodies.x[hull]!;
    const wy = bodies.y[cb]! + gx * rs + gy * rc - bodies.y[hull]!;
    const hc = cos(bodies.angle[hull]!);
    const hs = sin(bodies.angle[hull]!);
    wayStep.pointOn(hd, claw, robot.tag);
    wayStep.middleOf(hd.modules[claw]!);
    ships.spotX = wayStep.spot.x - wayStep.middle.x;
    ships.spotY = wayStep.spot.y - wayStep.middle.y;
    const px = wx * hc + wy * hs + ROBOT_GRIP_SPREAD * ships.spotX;
    const py = -wx * hs + wy * hc + ROBOT_GRIP_SPREAD * ships.spotY;
    if (robot.away < 0) {
        ships.spotX = px - hd.modules[claw]!.x;
        ships.spotY = py - hd.modules[claw]!.y;
        return;
    }
    // And back out into the rock's frame, as the design it is out on has it.
    const qx = bodies.x[hull]! + px * hc - py * hs - bodies.x[cb]!;
    const qy = bodies.y[hull]! + px * hs + py * hc - bodies.y[cb]!;
    ships.spotX = qx * rc + qy * rs + rd.centreOfMassX - design.centreOfMassX - design.modules[m]!.x;
    ships.spotY = -qx * rs + qy * rc + rd.centreOfMassY - design.centreOfMassY - design.modules[m]!.y;
}

/**
 * Robot `r`'s berth in its bay `m`, from the bay's middle, into `spotX` and
 * `spotY`: the pad of the bay's grid (`berthGrid`) its place among the
 * bay's robots gives it, where it is drawn once home.
 */
export function berthSpot(ships: Ships, design: ShipDesign, m: number, robots: readonly Robot[], r: number): void {
    const spec = design.modules[m]!.spec;
    const { across, down } = berthGrid(spec);
    const slot = berthOf(robots, r);
    const along = -0.5 * spec.length + (spec.length / max(1, across)) * ((slot % max(1, across)) + 0.5);
    const side = -0.5 * spec.width + (spec.width / max(1, down)) * (floor(slot / max(1, across)) + 0.5);
    const angle = spec.angle ?? 0;
    const c = cos(angle);
    const s = sin(angle);
    ships.spotX = along * c - side * s;
    ships.spotY = along * s + side * c;
}

/** Which of its bay's berths robot `r` has: its place among the robots of that bay aboard. */
export function berthOf(robots: readonly Robot[], r: number): number {
    let slot = 0;
    for (let k = 0; k < r; k++) if (robots[k]!.bay === robots[r]!.bay && robots[k]!.away < 0) slot++;
    return slot;
}

/** How many berths of body `b`'s bay `bay` are taken: its robots aboard, not out on a rock, and those it is building. */
export function aboardIn(ships: Ships, b: number, bay: number): number {
    const robots = ships.robots.on(b);
    let aboard = ships.robots.buildingOn(b)?.[bay]?.length ?? 0;
    if (robots !== null) for (let r = 0; r < robots.length; r++) if (robots[r]!.bay === bay && robots[r]!.away < 0) aboard++;
    return aboard;
}

/**
 * Robot `tag`'s spot on module `m`, from its middle, into `spotX` and
 * `spotY`: over the middle of the module, the robots of one body dotted
 * evenly over it, each module laid out its own way.
 */
/** `robots.ts`'s `passSpot`, into `spotX` and `spotY`. */
export function passSpot(ships: Ships, design: ShipDesign, path: Int32Array, j: number, tag: number): boolean {
    if (!wayStep.passSpot(design, path, j, tag)) return false;
    ships.spotX = wayStep.spot.x;
    ships.spotY = wayStep.spot.y;
    return true;
}

/** `robots.ts`'s `spotOn`, into `spotX` and `spotY`. */
export function spotOn(ships: Ships, design: ShipDesign, m: number, tag: number): void {
    wayStep.spotOn(design, m, tag);
    ships.spotX = wayStep.spot.x;
    ships.spotY = wayStep.spot.y;
}

/** `robotViews` for robot `r`, out on its rock, put in the frame of its own ship's body `b`. */
export function awayView(ships: Ships, b: number, robots: readonly Robot[], r: number, out: number[]): void {
    const bodies = ships.bodyStore!;
    const robot = robots[r]!;
    const rock = robot.away;
    const cb = ships.alive[rock] === 1 ? bodies.indexOf(ships.bodyIds[rock]!) : -1;
    const rd = robot.awayDesign;
    const here = rd?.modules[robot.at];
    if (cb < 0 || rd === null || here === undefined) return;
    const heading = robotFacing(ships, rd, robots, r);
    const x = here.x + ships.robotDx;
    const y = here.y + ships.robotDy;
    // From the rock's frame to the world's, and into its own ship's.
    const rc = cos(bodies.angle[cb]!);
    const rs = sin(bodies.angle[cb]!);
    const wx = bodies.x[cb]! + x * rc - y * rs - bodies.x[b]!;
    const wy = bodies.y[cb]! + x * rs + y * rc - bodies.y[b]!;
    const turn = bodies.angle[cb]! - bodies.angle[b]!;
    const c = cos(-bodies.angle[b]!);
    const s = sin(-bodies.angle[b]!);
    const metal = robotLoad(robot);
    out.push(
        wx * c - wy * s,
        wx * s + wy * c,
        heading + turn,
        robot.charge / chargeOf(robot),
        metal,
        robot.companion ? 1 : 0,
        taskOf(robot),
        robot.tag,
    );
}

/** `robotViews` for a companion off its ship, put in the frame of its ship's body `b`. */
function leaperView(ships: Ships, b: number, leaper: Leaper, out: number[]): void {
    const { robot } = leaper;
    if (leaper.on >= 0) {
        ONE[0] = robot;
        awayView(ships, b, ONE, 0, out);
        return;
    }
    const bodies = ships.bodyStore!;
    const c = cos(bodies.angle[b]!);
    const s = sin(bodies.angle[b]!);
    const dx = leaper.x - bodies.x[b]!;
    const dy = leaper.y - bodies.y[b]!;
    const load = (robot.cargo + robot.cargoFuel) / loadOf(robot);
    out.push(
        dx * c + dy * s,
        dy * c - dx * s,
        leaper.angle - bodies.angle[b]!,
        robot.charge / chargeOf(robot),
        load,
        1,
        CompanionTask.None,
        robot.tag,
    );
}
/** Scratch: the one robot being drawn, where a list of them is wanted. */
const ONE: Robot[] = [];
