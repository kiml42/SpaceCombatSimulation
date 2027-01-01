import { Bodies } from "./bodies.js";
import { originOf, type ShipDesign } from "./blueprint.js";
import { joints } from "./connectivity.js";
import { DAMAGE_ENERGY_PER_KG, DamageEffect, REPAIR_ENERGY_PER_JOULE, REPAIR_WASTE, repairWork, DISASSEMBLY_WASTE } from "./damage.js";
import { buildWork, fittingOf, SHELL_STEPS } from "./rebuild.js";
import { Claim, Resource } from "./supply.js";
import {
    robotsOn,
    ROBOT_BUILD_ENERGY,
    ROBOT_BUILD_TIME,
    berthRate,
    isCompanionCore,
    robotsKept,
    ROBOT_LOAD,
    ROBOT_MASS,
    ROBOT_REFILL_TIME,
    partPriority,
    type ModuleStats,
} from "./modules.js";
import { ceil, floor, length, max, min } from "./math.js";
import {
    chargeOf,
    crawl,
    Handling,
    loadOf,
    pathTo,
    robotOn,
    RobotMode,
    shareOut,
    sharesOut,
    walk,
    walkTime,
    workRate,
    type Robot,
} from "./robots.js";
import type { World } from "./world.js";
import * as shipRobotViews from "./shipRobotViews.js";
import { type Ships, repairTier } from "./ships.js";
import * as shipRebuild from "./shipRebuild.js";
import type { Rebuild } from "./shipRebuild.js";
import * as shipSupply from "./shipSupply.js";
import * as shipBreakup from "./shipBreakup.js";
import type { Rng } from "./rng.js";
import { tendBodies } from "./companionTend.js";
import * as shipLeap from "./shipLeap.js";
import * as shipForage from "./shipForage.js";
import { NONE } from "./none.js";

/**
 * Each hull's robots at their work: out from their bays to mend, rebuild or
 * take wreckage apart, out onto a rock to mine it, and home to be refilled.
 */

/** Less metal than this a robot carries, or a hull holds, is rounding rather than metal, kg. */
export const ROBOT_SPENT = 1e-6;

/** The module of its compiled design a hull module is, for what tier rebuilding it falls in. */
export function originTier(design: ShipDesign, m: number): number {
    const origin = originOf(design, m);
    return repairTier(origin.design, origin.module);
}

/**
 * What a ship is flown and worked on with: cores, robot bays and the
 * generators that charge its robots, which a refit puts up first and takes
 * down last, so as much of the work goes on as can.
 */
export function workforce(kind: string): boolean {
    return kind === "core" || kind === "robotBay" || kind === "generator";
}

/** Robots a bay is building, the most nearly finished first. */
function mostDone(a: number, b: number): number {
    return b - a;
}

/** Seconds of a robot's work short of `ROBOT_BUILD_TIME` that still counts as done, for what rounding leaves. */
const BUILD_SLACK = 1e-9;

/**
 * How much more charge a kilogram of rock takes robots to mine than a
 * kilogram of wreckage to strip: they smelt its ore and melt its ice as they
 * cut it out. A first guess.
 */
export const MINING_POWER = 3;

/**
 * Send every hull's robots about their work: out from their bays to what
 * needs mending most, mending it, and home to be refilled.
 *
 * A robot works only for the ship that works its bay, and only on that
 * ship's modules, but on what it carries: neither a ship with no control
 * nor a bay out of command or broken stops it, only one that cannot refill
 * it once it is spent. It goes
 * for cores first, then engines and weapons, then the rest, the nearest of
 * each, sharing out the work so two do not crowd one module while another
 * waits. Mending costs what it costs on a pad (`mend`), in charge and metal,
 * all of it from what the robot carries.
 */
export function tend(ships: Ships, world: World): void {
    ships.tick = world.tick;
    const bodies = world.bodies;
    ships.bodyStore = bodies;
    const dt = world.dt;
    for (let b = 0; b < bodies.highWater; b++) {
        const robots = ships.robots.on(b);
        const design = ships.hullDesign[b];
        if (robots === null || design === null || design === undefined || bodies.alive[b] === 0) continue;
        // What was shed is settled before any of it comes back.
        ships.damage.takeUnsettledAt(b, ships);
        const mass = bodies.mass[b]!;
        const inertia = bodies.inertia[b]!;
        let mended = false;
        for (let r = 0; r < robots.length; r++) {
            const robot = robots[r]!;
            // Out on the rock its ship is moored to, it works there.
            if (robot.away >= 0) {
                const owner = ships.pilotAt(b, robot.bay);
                const kept = tendAway(ships, bodies, b, design, robot, owner, dt);
                if (kept === -2) {
                    ships.robots.lose(b, r--);
                    mended = true;
                    continue;
                }
                // Its ship gone from the rock: left there, for whichever friend comes for it.
                if (kept < 0) {
                    strand(ships, bodies, robot, owner >= 0 ? owner : ships.shipByBody[b]!);
                    ships.robots.lose(b, r--);
                }
                if (kept !== 0) mended = true;
                continue;
            }
            // A module destroyed under a robot takes it with it, all but the companion, which is thrown clear.
            const on = robotOn(design, robot);
            const left = ships.damage.integrity(b, on);
            if (robot.stoodOn === on && robot.stood > 0 && !(left > 0)) {
                if (robot.companion && ships.pilotAt(b, robot.bay) >= 0) {
                    shipLeap.lostFooting(ships, bodies, b, robots, r--);
                    continue;
                }
                ships.robots.lose(b, r--);
                mended = true;
                continue;
            }
            robot.stoodOn = on;
            robot.stood = left;
            const owner = ships.pilotAt(b, robot.bay);
            if (owner < 0) continue;
            // Home to a bay a refit is about to take down: taken apart, its metal to the holds.
            if (robot.mode === RobotMode.Berthed && shipRebuild.due(ships, owner, b, design, robot.bay)) {
                ships.metal.add(b, robot.bay, ROBOT_MASS + robot.metal);
                if (robot.cargoFuel > 0) ships.fuel.add(b, robot.bay, robot.cargoFuel);
                ships.robots.lose(b, r--);
                mended = true;
                continue;
            }
            const { at, path } = robot;
            const off = robot.path === null ? shipRobotViews.jobHere(robot) : NaN;
            if (tendOne(ships, b, design, robots, robot, owner, dt, world.rng)) mended = true;
            // Arrived, it is at its spot.
            if (!robot.companion && path !== null && robot.path === null) robot.offX = robot.offY = 0;
            // Now to stand elsewhere on the same module, at the edge it builds from or back from it.
            const stands = !robot.companion && !Number.isNaN(off) && robot.at === at && robot.away < 0;
            const now = robot.path === null ? shipRobotViews.jobHere(robot) : -1;
            if (stands && now !== off) {
                ships.placeOwner = ships.shipByBody[b]!;
                ships.placeHull = b;
                shipRobotViews.stepOver(ships, design, robots, r, off);
            }
            // Come to what is going up or coming down: beside it, until there is room on it.
            if (path !== null && robot.path === null && !robot.companion && robot.mode === RobotMode.Working) {
                robot.beside = robot.at === robot.target && sharesOut(design, robot, robot.at);
                const stood = robot.beside ? shipRobotViews.whereStood(ships, b, design) : NONE;
                shareOut(design, robots, robot.at);
                shipRobotViews.keepStanding(ships, b, design, stood);
            }
            // Off on a leap, it is one of the hull's robots no longer.
            if (robots[r] !== robot) r--;
        }
        if (buildRobots(ships, b, design, robots, dt)) mended = true;
        if (emptyGoing(ships, b, design)) mended = true;
        if (mended) {
            shipBreakup.settleMass(ships, bodies, b);
            shipBreakup.discardFrom(ships, bodies, b, mass, inertia);
        }
        shipRebuild.growAll(ships, world);
        const done = ships.stripped[b] ?? -1;
        if (done >= 0) {
            ships.stripped[b] = -1;
            shipRebuild.stepDown(ships, world, b, done);
        }
    }
    tendStranded(ships, bodies);
    shipLeap.tendLeapers(ships, world);
    tendBodies(ships, world);
    // Rock robots from moored ships have taken a step of, which has none of its own.
    while (ships.rockSteps.length > 0) {
        const m = ships.rockSteps.pop()!;
        const rb = ships.rockSteps.pop()!;
        if (bodies.alive[rb] === 1) shipRebuild.stepDown(ships, world, rb, m);
    }
}

/** Which modules of a body are no part of what its refits keep, 1 for each: kept, so looking allocates nothing. */
let going = new Uint8Array(0);

/**
 * Pour the fuel and metal in what a refit is to take down of a ship's own
 * hull into what it keeps, whenever that has room, so less is lost when it
 * comes down. Says whether any moved.
 */
function emptyGoing(ships: Ships, b: number, design: ShipDesign): boolean {
    const n = design.modules.length;
    if (going.length < n) going = new Uint8Array(n);
    let any = false;
    for (let m = 0; m < n; m++) {
        const owner = ships.pilotAt(b, m);
        going[m] = owner >= 0 && ships.refitting[owner] === 1 && shipRebuild.wreckage(ships, owner, b, m) ? 1 : 0;
        if (going[m] === 1) any = true;
    }
    if (!any) return false;
    let moved = 0;
    for (let m = 0; m < n; m++) {
        if (going[m] !== 1) continue;
        const owner = ships.pilotAt(b, m);
        if (design.pieces !== undefined && design.pieces[m] !== shipRebuild.ownPiece(ships, owner, b)) continue;
        moved += ships.fuel.spill(b, m, going) + ships.metal.spill(b, m, going);
    }
    return moved > 0;
}

/** Send the companion home from wherever it is, if it is not home or on its way. */
function comeIn(ships: Ships, bodies: Bodies, b: number, design: ShipDesign, robot: Robot, owner: number): void {
    if (robot.mode === RobotMode.Berthed || robot.mode === RobotMode.Home) return;
    if (robot.away >= 0) {
        const cb = owner < 0 || ships.parkedOn[owner] !== robot.away ? -1 : ships.carrierBodyOf(bodies, owner);
        if (cb >= 0 && ships.hullDesign[cb] === robot.awayDesign) homeOnRock(ships, cb, robot, owner);
        return;
    }
    // Between two modules, it turns back once it is across.
    if (robot.path !== null && robot.along > 0) {
        if (robot.path.length > robot.leg + 2) robot.path = robot.path.slice(0, robot.leg + 2);
        return;
    }
    robot.bound = -1;
    robot.target = -1;
    robot.build = -1;
    robot.strip = false;
    route(ships, b, design, robot, owner, robot.bay);
    robot.mode = RobotMode.Home;
}

/** Whether ship `f`, on body `b`, has its companion out on the rock it is moored to. */
export function companionOnRock(ships: Ships, b: number, f: number): boolean {
    for (const robot of ships.robots.on(b) ?? NONE)
        if (robot.companion && robot.away >= 0 && ships.pilotAt(b, robot.bay) === f) return true;
    return false;
}

/** Call ship `f`'s companion on body `b` in from wherever it is, job or no job. */
export function callCompanion(ships: Ships, bodies: Bodies, b: number, design: ShipDesign, f: number): void {
    for (const robot of ships.robots.on(b) ?? NONE)
        if (robot.companion && ships.pilotAt(b, robot.bay) === f) comeIn(ships, bodies, b, design, robot, f);
}

/**
 * Whether a dock of body `b` between ships `f` and `g` has to hold on for a
 * companion of either: one off its core's piece of hull, which is called in.
 * A core no longer working waits for nobody.
 */
export function awaitsCompanion(ships: Ships, bodies: Bodies, b: number, design: ShipDesign, f: number, g: number): boolean {
    const pieces = design.pieces;
    if (pieces === undefined) return false;
    let waits = false;
    for (const robot of ships.robots.on(b) ?? NONE) {
        if (!robot.companion || robot.away >= 0) continue;
        const owner = ships.pilotAt(b, robot.bay);
        if (owner < 0 || (owner !== f && owner !== g) || !(ships.damage.remaining(b, robot.bay, DamageEffect.Control) > 0)) continue;
        const home = pieces[robot.bay];
        const next = robot.path !== null && robot.along > 0 ? (robot.path[robot.leg + 1] ?? robot.at) : robot.at;
        if (pieces[robot.at] === home && pieces[next] === home) continue;
        comeIn(ships, bodies, b, design, robot, owner);
        waits = true;
    }
    return waits;
}

/**
 * Each of a body's working bays that is short of robots builds them.
 *
 * **Metal to start one, charge to finish it.** A bay starts a robot in each
 * free berth it is short of one for, so long as its piece of hull holds a
 * robot's mass of metal and `REPAIR_WASTE` more to pay for it then: the
 * metal is aboard from the start, as the robot it will be. Each then takes
 * `ROBOT_BUILD_TIME` of a berth's work, slower as the bay is damaged, and
 * `ROBOT_BUILD_ENERGY` of charge from the piece as it goes, so metal sets how
 * many it builds at once and charge how fast. Short of charge, the most
 * nearly finished are built first. Only from what is over what its doctrine
 * keeps for its own engines and weapons (`metalReserve`, `chargeReserve`). Short by `robotsKept`,
 * counting those out on a rock. Says whether one was started or finished.
 */
export function buildRobots(ships: Ships, b: number, design: ShipDesign, robots: Robot[], dt: number): boolean {
    const building = ships.robots.buildingOn(b);
    if (building === null) return false;
    let changed = false;
    const cost = ROBOT_MASS * (1 + REPAIR_WASTE);
    const perSecond = ROBOT_BUILD_ENERGY / ROBOT_BUILD_TIME;
    for (let m = 0; m < design.modules.length; m++) {
        const berths = design.modules[m]!.stats.robots;
        const owner = ships.pilotAt(b, m);
        if (!(berths > 0) || owner < 0) continue;
        // Lost, the companion stays lost.
        if (isCompanionCore(design.modules[m]!.spec)) continue;
        // One a refit is taking down builds no more.
        if (ships.refitting[owner] === 1 && shipRebuild.wreckage(ships, owner, b, m)) continue;
        const working = ships.left(owner, b, m, DamageEffect.Tending);
        if (!(working > 0)) continue;
        const making = building[m]!;
        let assigned = making.length;
        let aboard = making.length;
        for (let r = 0; r < robots.length; r++) {
            if (robots[r]!.bay !== m) continue;
            assigned++;
            if (robots[r]!.away < 0) aboard++;
        }
        const kept = robotsKept(design.modules[m]!.spec, design.modules[m]!.stats, ships.isMoored(owner));
        const missing = min(kept - assigned, berths - aboard);
        let metal = missing > 0 ? shipSupply.allowed(ships, Resource.Metal, b, m, Claim.Robots, missing * cost) : 0;
        if (missing > 0) metal -= shipSupply.ammoReserve(ships, owner, b, m);
        while (assigned < kept && aboard < berths && metal >= cost) {
            ships.metal.drain(b, m, cost);
            shipSupply.took(ships, Resource.Metal, b, m, Claim.Robots, cost);
            metal -= cost;
            ships.robots.start(b, m);
            assigned++;
            aboard++;
            changed = true;
        }
        if (making.length === 0) continue;
        making.sort(mostDone);
        const step = dt * working * berthRate(design.modules[m]!.stats);
        let wanted = 0;
        for (let k = 0; k < making.length; k++) wanted += (ROBOT_BUILD_TIME - making[k]!) * perSecond;
        let spare = shipSupply.allowed(ships, Resource.Charge, b, m, Claim.Robots, wanted);
        for (let k = 0; k < making.length; k++) {
            const want = min(step, ROBOT_BUILD_TIME - making[k]!) * perSecond;
            if (!(spare > 0)) break;
            const got = ships.power.drain(b, m, want < spare ? want : spare);
            shipSupply.took(ships, Resource.Charge, b, m, Claim.Robots, got);
            spare -= got;
            making[k] = making[k]! + got / perSecond;
        }
        for (let k = making.length - 1; k >= 0; k--) {
            if (making[k]! < ROBOT_BUILD_TIME - BUILD_SLACK) continue;
            ships.robots.finish(b, m, k);
            changed = true;
        }
    }
    return changed;
}

/** One robot's step. Says whether it mended anything. */
export function tendOne(
    ships: Ships,
    b: number,
    design: ShipDesign,
    robots: Robot[],
    robot: Robot,
    owner: number,
    dt: number,
    rng: Rng,
): boolean {
    if (robot.companion) {
        ships.leapAsks[owner] = shipLeap.LeapAsks.Nothing;
        if (shipLeap.gettingUp(robot) || shipLeap.findsFeet(robot, dt)) return false;
        // Up off its pad before it goes anywhere.
        if (robot.mode !== RobotMode.Berthed && robot.body!.folded > 0) return false;
    } else if (robot.mode === RobotMode.Berthed || (robot.path !== null && robot.leg > 0)) robot.offX = robot.offY = 0;
    // With something to do where it is, it steps over to its spot first; else it sets out from where it stands.
    else if (robot.path === null && robot.target >= 0 && shipLeap.findsFeet(robot, dt)) return false;
    if (robot.mode === RobotMode.Berthed) {
        if (robot.handling === Handling.Undecided) decide(ships, b, design, robots, robot, owner);
        const moved = handle(ships, b, design, robot, owner, dt);
        // A working bay tops its charge up from its piece of hull, as fast as there is
        // charge to give over what the ship keeps for its engines and weapons.
        const working = ships.left(owner, b, robot.bay, DamageEffect.Tending) * berthRate(design.modules[robot.bay]!.stats);
        if (working > 0) {
            const want = min(chargeOf(robot) - robot.charge, (chargeOf(robot) / ROBOT_REFILL_TIME) * dt * working);
            const spare = shipSupply.allowed(ships, Resource.Charge, b, robot.bay, Claim.Robots, chargeOf(robot) - robot.charge);
            if (want > 0 && spare > 0) {
                const got = ships.power.drain(b, robot.bay, want < spare ? want : spare);
                shipSupply.took(ships, Resource.Charge, b, robot.bay, Claim.Robots, got);
                robot.charge += got;
            }
            // Waits to be full while its piece of hull has the charge to fill it.
            if (robot.charge < chargeOf(robot) - 1 && spare > want) return moved;
        }
        // It goes on what it carries, whether its bay can still charge it or not.
        if (robot.handling !== Handling.Settled || robot.cargoFuel > 0) return moved;
        if (!(robot.charge >= workRate(robot) * REPAIR_ENERGY_PER_JOULE * dt)) return moved;
        // Something has been hit, or metal come aboard, since it last looked and found nothing to do.
        if (robot.idleAt !== idleKey(ships, b, robot.bay)) {
            if (robot.target >= 0 && robot.metal > ROBOT_SPENT) loadedFor = jobKey(robot.target, robot.build);
            robot.target = -1;
            sendOut(ships, b, design, robots, robot, owner);
            loadedFor = NaN;
            if (robot.target < 0) robot.idleAt = idleKey(ships, b, robot.bay);
            else if (!(robot.metal > ROBOT_SPENT) && takesMetal(ships, b, robot)) {
                holdBack(robot, Handling.PickingUp);
                return moved;
            }
        }
        if (robot.target >= 0) return moved;
        // Nothing to spend its metal on: back in the holds, and then it looks for something to fetch.
        if (robot.metal > ROBOT_SPENT && ships.metal.pieceRoom(b, robot.bay) > ROBOT_SPENT) {
            robot.handling = Handling.PuttingDown;
            robot.idleAt = -1;
            return moved;
        }
        // Nothing on its own hull: over to the rock its ship is moored to, if it has room for any.
        sendAcross(ships, b, design, robot, owner);
        if (robot.target < 0 && robot.companion) shipLeap.sendLeaping(ships, b, design, robot, owner);
        return moved;
    }
    if (robot.mode === RobotMode.Out || robot.mode === RobotMode.Home) {
        if (robot.path === null) {
            // Come over to a remade hull with nowhere to be, or sent home from its own bay: home.
            route(ships, b, design, robot, owner, robot.bay);
            if (robot.path === null && robot.at !== robot.bay) return false;
            if (robot.path === null) robot.mode = RobotMode.Home;
        }
        const path = robot.path;
        if (path !== null) {
            if (shipLeap.burnsAhead(ships, b, design, robot, dt)) return false;
            crawl(design, robot, dt);
            if (robot.leg < path.length - 1) return false;
        }
        robot.path = null;
        robot.leg = 0;
        robot.along = 0;
        if (robot.mode === RobotMode.Home) {
            robot.mode = RobotMode.Berthed;
            robot.handling = Handling.Undecided;
            robot.offRock = false;
            robot.target = -1;
            robot.strip = false;
        } else {
            robot.mode = RobotMode.Working;
        }
        return false;
    }
    if (robot.bound >= 0 && robot.bound === ships.fetching[owner]?.from) {
        // Its own ship's needs come first, should it have been hit or redesigned since the companion set out.
        const key = idleKey(ships, b, robot.bay);
        if (robot.idleAt !== key) {
            const { bound } = robot;
            robot.bound = -1;
            sendOut(ships, b, design, robots, robot, owner);
            if (robot.target >= 0) return false;
            robot.idleAt = key;
            robot.bound = bound;
            robot.target = robot.at;
            robot.path = null;
            robot.mode = RobotMode.Working;
        }
        shipLeap.atThePad(ships, b, design, robots, robot, owner, rng, dt);
        return false;
    }
    if (robot.bound >= 0) {
        crossOver(ships, b, design, robots, robot, owner);
        return false;
    }
    if (robot.strip) return stripOne(ships, b, design, robots, robot, owner, dt);
    // Working: mending what is hurt before building any more of it.
    const m = robot.target;
    const owned = m >= 0 && ships.ownsAt(owner, b, m);
    const hurt = owned && robot.build < 0 && ships.damage.absorbedAt(b, m) > 0;
    if (owned && !hurt && (robot.build >= 0 || design.modules[m]!.shell !== undefined || ships.damage.unbuiltAt(b, m) > 0)) {
        return buildOne(ships, b, design, robots, robot, owner, dt);
    }
    if (!hurt) {
        sendOut(ships, b, design, robots, robot, owner);
        return false;
    }
    const work = repairWork(design.modules[m]!.stats);
    const step = (workRate(robot) * dt) / work;
    let undo = min(step, robot.charge / (work * REPAIR_ENERGY_PER_JOULE));
    // Short of charge for a full step's work: this is its last.
    let short = undo < step;
    const kg = ships.damage.repairMetal(b, m, undo) * (1 + REPAIR_WASTE);
    if (kg > 0 && kg > robot.metal) {
        undo *= robot.metal / kg;
        short = true;
    }
    const cost = ships.damage.repairMetal(b, m, undo) * (1 + REPAIR_WASTE);
    const undone = ships.damage.repair(b, m, undo);
    // Its holes are the first thing plugged.
    if (undone > 0) ships.fuel.seal(b, m);
    robot.charge -= undone * work * REPAIR_ENERGY_PER_JOULE;
    robot.metal = max(0, robot.metal - cost);
    // Out of what this needs, short of finishing it: home for more.
    if (short && ships.damage.absorbedAt(b, m) > 0) sendHome(ships, b, design, robot, owner);
    return undone > 0;
}

/**
 * One robot's step building module `robot.target`: putting its fittings in,
 * or for a shell, or a module lost against it (`robot.build`), the walls of
 * the next step, which go up once all their metal is laid (`grow`). A
 * kilogram is the work of mending a kilogram's worth of damage, and costs
 * `REPAIR_WASTE` more metal than ends up in the module, out of the robot's
 * own hold. Says whether it put anything in.
 */
export function buildOne(ships: Ships, b: number, design: ShipDesign, robots: Robot[], robot: Robot, owner: number, dt: number): boolean {
    const m = robot.target;
    const fitting = robot.build < 0 && design.modules[m]!.shell === undefined;
    const rebuild = fitting ? null : shipRebuild.rebuildFor(ships, owner, design);
    const l = rebuild === null ? -1 : robot.build >= 0 ? robot.build : rebuild.at.indexOf(m);
    // Begun for a design it has since been refitted from: nothing to build there now.
    if (rebuild !== null && l < 0) {
        robot.build = -1;
        sendOut(ships, b, design, robots, robot, owner);
        return false;
    }
    const origin = rebuild === null ? null : originOf(ships.launched[owner]!, l);
    const whole = origin === null ? design.modules[m]!.stats : origin.design.modules[origin.module]!.stats;
    const work = buildWork(whole);
    const step = (workRate(robot) / work) * dt;
    const charge = work * REPAIR_ENERGY_PER_JOULE;
    const waste = 1 + REPAIR_WASTE;
    let kg = min(step, min(robot.charge / charge, robot.metal / waste));
    const short = kg < step;
    let more: boolean;
    let put: number;
    if (rebuild === null) {
        put = ships.damage.fit(b, m, kg);
        more = ships.damage.unbuiltAt(b, m) > 0;
    } else {
        const wall = whole.structureMass / SHELL_STEPS;
        // Waiting on a step that is in the way of something: mending comes first, if any has come up since.
        if (rebuild.work[l]! >= wall && robot.idleAt !== idleKey(ships, b, robot.bay)) {
            robot.idleAt = idleKey(ships, b, robot.bay);
            sendOut(ships, b, design, robots, robot, owner);
            return false;
        }
        kg = min(kg, wall - rebuild.work[l]!);
        put = kg > 0 ? kg : 0;
        rebuild.work[l] = rebuild.work[l]! + put;
        rebuild.laid[l] = rebuild.laid[l]! + put * waste;
        if (rebuild.work[l]! >= wall) ships.grows.push(owner, l, m, m, -1);
        more = true;
    }
    robot.charge -= put * charge;
    robot.metal = max(0, robot.metal - put * waste);
    // It found something to do, so it looks again once refilled.
    if (put > 0) robot.idleAt = -1;
    // Out of what this needs, short of finishing it: home for more.
    if (short && more) {
        sendHome(ships, b, design, robot, owner);
        robot.build = -1;
    }
    return put > 0;
}

/** Send a robot home, short of what its work needs or with its hold full. */
export function sendHome(ships: Ships, b: number, design: ShipDesign, robot: Robot, owner: number): void {
    route(ships, b, design, robot, owner, robot.bay);
    robot.mode = RobotMode.Home;
}

/** Keep a berthed robot that `sendOut` has found work home for now, to see to its hold; what it is to do is still spoken for. */
function holdBack(robot: Robot, handling: Handling): void {
    robot.mode = RobotMode.Berthed;
    robot.path = null;
    robot.leg = 0;
    robot.along = 0;
    robot.strip = false;
    robot.handling = handling;
    robot.idleAt = -1;
}

/** Whether the mending or building a robot has been given takes metal. */
function takesMetal(ships: Ships, b: number, robot: Robot): boolean {
    if (robot.target < 0 || robot.strip) return false;
    const hurt = robot.build < 0 ? ships.damage.absorbedAt(b, robot.target) : 0;
    return !(hurt > 0) || ships.damage.repairMetal(b, robot.target, hurt) > ROBOT_SPENT;
}

/** Have a robot just home pick metal up if what it would do next takes any, and otherwise put down what it has. */
function decide(ships: Ships, b: number, design: ShipDesign, robots: Robot[], robot: Robot, owner: number): void {
    robot.target = -1;
    sendOut(ships, b, design, robots, robot, owner);
    holdBack(robot, takesMetal(ships, b, robot) ? Handling.PickingUp : Handling.PuttingDown);
}

/**
 * One step of a berthed robot moving what is in its hold, a full load in
 * `ROBOT_REFILL_TIME`: fuel out first, then metal out or in. It does this
 * itself, so a bay out of command does not stop it. It picks up no more than
 * there is work for, leaving the rest for the guns. Says whether any moved.
 */
function handle(ships: Ships, b: number, design: ShipDesign, robot: Robot, owner: number, dt: number): boolean {
    const most = (loadOf(robot) / ROBOT_REFILL_TIME) * dt * berthRate(design.modules[robot.bay]!.stats);
    if (robot.cargoFuel > 0) {
        const kg = min(robot.cargoFuel, most);
        // What the tanks have no room for is let go, not carried out again.
        robot.cargoFuel = ships.fuel.add(b, robot.bay, kg) < kg ? 0 : robot.cargoFuel - kg;
        return true;
    }
    if (robot.handling === Handling.PuttingDown) {
        const kg = min(robot.metal, most);
        // Taking its own hull down for a refit, or clearing a slipway, what the holds have no room for is thrown away.
        const scrapped = ships.refitting[owner] === 1 || ships.waitsOnWreck[owner] === 1;
        const put = ships.metal.add(b, robot.bay, kg);
        const gone = scrapped ? kg : put;
        robot.metal = max(0, robot.metal - gone);
        if (!(robot.metal > ROBOT_SPENT) || gone < kg) robot.handling = Handling.Settled;
        return gone > 0;
    }
    if (robot.handling === Handling.PickingUp) {
        const room = min(loadOf(robot), metalWanted(ships, b, design, owner) + METAL_OVER) - robot.metal;
        if (room < 0) {
            // More than there is work for: some of it back.
            const kg = min(-room, most);
            const put = ships.metal.add(b, robot.bay, kg);
            robot.metal -= put;
            if (put < kg || !(kg < -room)) robot.handling = Handling.Settled;
            return put > 0;
        }
        const mends = robot.build < 0 && robot.target >= 0 && ships.damage.absorbedAt(b, robot.target) > 0;
        const kept = mends ? 0 : shipSupply.ammoReserve(ships, owner, b, robot.bay);
        const spare = shipSupply.allowed(ships, Resource.Metal, b, robot.bay, Claim.Mend, room, jobPriority(ships, design, robot, owner));
        const got = ships.metal.drain(b, robot.bay, max(0, min(room, most, spare - kept)));
        shipSupply.took(ships, Resource.Metal, b, robot.bay, Claim.Mend, got);
        robot.metal += got;
        // All it wants, or all there is to be had: off with it, or with none, to look for something else.
        if (!(room - got > ROBOT_SPENT) || !(got > ROBOT_SPENT))
            robot.handling = robot.metal > ROBOT_SPENT ? Handling.Settled : Handling.Undecided;
        return got > 0;
    }
    return false;
}

/** What a robot picks up over what its ship's hull wants, for what is hit while it is out, kg. */
const METAL_OVER = ROBOT_LOAD / 10;

/** The metal that all there is to mend and build of ship `owner`'s hull on body `b` would take, waste and all, kg. */
function metalWanted(ships: Ships, b: number, design: ShipDesign, owner: number): number {
    let kg = 0;
    for (let m = 0; m < design.modules.length; m++) {
        if (!ships.ownsAt(owner, b, m) || shipRebuild.wreckage(ships, owner, b, m)) continue;
        kg += ships.damage.repairMetal(b, m, ships.damage.absorbedAt(b, m)) + ships.damage.unbuiltAt(b, m);
    }
    const launch = ships.launched[owner];
    if (launch === undefined) return kg * (1 + REPAIR_WASTE);
    const { at, laid } = shipRebuild.rebuildFor(ships, owner, design);
    let paid = 0;
    for (let l = 0; l < at.length; l++) {
        const { spec, stats } = launch.modules[l]!;
        const shell = at[l]! < 0 ? undefined : design.modules[at[l]!]!.shell;
        if (at[l]! < 0 ? isCompanionCore(spec) : shell === undefined) continue;
        kg += dryMass(stats) - (shell?.share ?? 0) * stats.structureMass;
        paid += laid[l]!;
    }
    return kg * (1 + REPAIR_WASTE) - paid;
}

/** The priority of the part a robot is to mend or build, which its metal is claimed at. */
function jobPriority(ships: Ships, design: ShipDesign, robot: Robot, owner: number): number {
    const of = robot.build >= 0 ? ships.launched[owner] : design;
    return partPriority((of?.modules[robot.build >= 0 ? robot.build : robot.target] ?? design.modules[robot.bay]!).spec);
}

/** How much more or less metal aboard has an idle robot look for work again, kg. */
const METAL_NOTICED = ROBOT_LOAD / 10;
/** More than the steps of `METAL_NOTICED` any hull holds. */
const METAL_STEPS = 0x100000;

/**
 * What a robot of body `b`, its bay module `bay`, last looked for work at:
 * the hull's damage as it was, and about how much metal there was to work with.
 * Either changing sends it to look again.
 */
export function idleKey(ships: Ships, b: number, bay: number): number {
    const held = ships.metal.pieceHeld(b, bay);
    const steps = held > ROBOT_SPENT ? min(METAL_STEPS - 1, 1 + floor(held / METAL_NOTICED)) : 0;
    return ships.damage.version(b) * METAL_STEPS + steps;
}

/**
 * Send a berthed robot of moored ship `owner` to its claw, body `b`, to
 * cross onto the rock and mine it, if the rock has any it has room for.
 */
export function sendAcross(ships: Ships, b: number, design: ShipDesign, robot: Robot, owner: number): boolean {
    const claw = ships.mooredClaw[owner]!;
    if (claw < 0 || ships.bodyStore === null || ships.commanded(owner)) return false;
    // Nor once its ship means to let go: it would only be called back.
    if (ships.sentAway(owner) || ships.clawTubes.isLeaving(b, claw)) return false;
    const cb = ships.carrierBodyOf(ships.bodyStore, owner);
    if (cb < 0 || !shipForage.strippableAcross(ships, owner, b, robot.bay, cb)) return false;
    route(ships, b, design, robot, owner, claw);
    if (robot.path === null && robot.at !== claw) return false;
    robot.bound = ships.parkedOn[owner]!;
    robot.target = claw;
    robot.strip = false;
    robot.mode = robot.path === null ? RobotMode.Working : RobotMode.Out;
    return true;
}

/** A robot of ship `owner` at its claw, body `b`, stepping onto the rock it is bound for, or home if it has let go. */
export function crossOver(ships: Ships, b: number, design: ShipDesign, robots: Robot[], robot: Robot, owner: number): void {
    const rock = robot.bound;
    robot.bound = -1;
    const bodies = ships.bodyStore!;
    const cb = ships.parkedOn[owner] === rock && ships.mooredClaw[owner]! >= 0 ? ships.carrierBodyOf(bodies, owner) : -1;
    const entry = cb < 0 ? -1 : shipForage.heldRock(ships, bodies, owner);
    if (entry < 0) {
        sendHome(ships, b, design, robot, owner);
        return;
    }
    robot.away = rock;
    robot.awayDesign = ships.hullDesign[cb]!;
    robot.at = entry;
    robot.path = null;
    if (!sendOnRock(ships, b, cb, robots, robot, owner)) homeOnRock(ships, cb, robot, owner);
}

/**
 * Give a robot of ship `owner` out on its rock, body `cb`, rock to take
 * apart for what its bay on body `b` has room for: as `sendToStrip` does on
 * a hull, but for the rock its claw holds, which stays to hold it by. It
 * goes where a trip, there and back, brings home the most a second; a wedge
 * of rock is too big for robots to crowd, so fewer there only breaks a tie.
 */
export function sendOnRock(ships: Ships, b: number, cb: number, robots: Robot[], robot: Robot, owner: number): boolean {
    const rd = ships.hullDesign[cb]!;
    const metalRoom = ships.metal.pieceRoom(b, robot.bay) > ROBOT_SPENT;
    const fuelRoom = ships.fuel.pieceRoom(b, robot.bay) > ROBOT_SPENT;
    const room = loadOf(robot) - robot.metal - robot.cargoFuel;
    if (!(metalRoom || fuelRoom) || !(room > ROBOT_SPENT)) return false;
    const held = shipForage.heldRock(ships, ships.bodyStore!, owner);
    const { dist, prev } = walkScratch(ships, rd.modules.length);
    walkRock(ships, rd, cb, owner, robot.at, dist, prev);
    let best = -1;
    let bestRate = -1;
    let bestCrowd = Infinity;
    // Wreckage lodged on the rock is cleared first, whatever the walk: it is in the way of what grips and lands.
    let bestWreck = false;
    for (let m = 0; m < rd.modules.length; m++) {
        if (m === held || !Number.isFinite(dist[m]!) || !onRock(ships, cb, m, owner) || !shipRebuild.comesOff(ships, owner, cb, rd, m))
            continue;
        if (!shipRebuild.minable(rd, m, metalRoom, fuelRoom)) continue;
        // What it would bring home, as `mineRock` takes it, and the time it would take.
        const spec = rd.modules[m]!.spec;
        const rock = spec.kind === "rock";
        // Wreckage lodged on it is all metal.
        const ore = rock ? (spec.ore ?? 0) : 1;
        const kept = ((metalRoom ? ore : 0) + (rock && fuelRoom ? (spec.ice ?? 0) : 0)) * (1 - DISASSEMBLY_WASTE);
        const step = shipRebuild.stripStep(ships, cb, rd, m);
        const work = buildWork(step.stats);
        let kg = robot.charge / (work * REPAIR_ENERGY_PER_JOULE * MINING_POWER);
        if (kept > 0) kg = min(kg, room / kept);
        const time = 2 * walkTime(rd, prev, m, robot.tag) + (kg * work) / workRate(robot);
        const rate = time > 0 ? (kg * kept) / time : 0;
        let crowd = 0;
        for (let k = 0; k < robots.length; k++)
            if (robots[k] !== robot && robots[k]!.away === robot.away && robots[k]!.target === m) crowd++;
        // Wreckage comes first only while it wants more hands than it has: as
        // many loads as there is left of it, and one at least.
        const left = (step.kg - ships.damage.unbuiltAt(cb, m)) * (kept > 0 ? kept : 1);
        const wreck = rd.modules[m]!.spec.kind !== "rock" && crowd < max(1, ceil(left / loadOf(robot)));
        if (wreck !== bestWreck ? wreck : rate > bestRate || (rate === bestRate && crowd < bestCrowd)) {
            best = m;
            bestRate = rate;
            bestCrowd = crowd;
            bestWreck = wreck;
        }
    }
    if (best < 0) return false;
    robot.target = best;
    robot.strip = true;
    robot.path = pathTo(prev, dist, best);
    robot.leg = 0;
    robot.along = 0;
    robot.mode = robot.path !== null && robot.path.length > 1 ? RobotMode.Out : RobotMode.Working;
    if (robot.mode === RobotMode.Working) robot.path = null;
    return true;
}

/** Set a robot of ship `owner` out on its rock, body `cb`, walking back to where its claw grips. */
export function homeOnRock(ships: Ships, cb: number, robot: Robot, owner: number): void {
    const rd = ships.hullDesign[cb]!;
    const entry = shipForage.heldRock(ships, ships.bodyStore!, owner);
    robot.mode = RobotMode.Home;
    robot.target = -1;
    robot.strip = false;
    robot.leg = 0;
    robot.along = 0;
    robot.path = null;
    if (entry < 0 || robot.at === entry) return;
    const { dist, prev } = walkScratch(ships, rd.modules.length);
    walkRock(ships, rd, cb, owner, robot.at, dist, prev);
    const path = pathTo(prev, dist, entry);
    robot.path = path !== null && path.length > 1 ? path : null;
}

/**
 * One step of a robot of ship `owner` out on the rock it is moored to, its
 * bay on body `b`: walking, mining, and back across to its claw. Says 1 if
 * it mined, -1 if it was lost, with its ship no longer moored there, -2 if
 * it was taken apart, with no berth to come home to, and 0 otherwise.
 */
export function tendAway(ships: Ships, bodies: Bodies, b: number, design: ShipDesign, robot: Robot, owner: number, dt: number): number {
    const rock = robot.away;
    if (owner < 0 || ships.parkedOn[owner] !== rock || !(ships.mooredClaw[owner]! >= 0)) return -1;
    const cb = ships.carrierBodyOf(bodies, owner);
    const rd = cb < 0 ? null : ships.hullDesign[cb];
    if (rd === null || rd === undefined) return -1;
    // The rock has changed under it: on the nearest of what is left, and about its work afresh.
    if (rd !== robot.awayDesign) {
        remapOnRock(robot, rd);
        robot.path = null;
        robot.leg = 0;
        robot.along = 0;
        if (robot.mode !== RobotMode.Home) {
            robot.mode = RobotMode.Out;
            robot.target = -1;
        }
    }
    if (robot.mode === RobotMode.Out || robot.mode === RobotMode.Home) {
        if (robot.path === null) {
            if (robot.mode === RobotMode.Out && robot.target < 0) {
                if (!sendOnRock(ships, b, cb, ships.robots.on(b)!, robot, owner)) homeOnRock(ships, cb, robot, owner);
                return 0;
            }
            if (robot.mode === RobotMode.Home && robot.at !== shipForage.heldRock(ships, bodies, owner)) {
                homeOnRock(ships, cb, robot, owner);
                if (robot.path === null) return 0;
            }
        }
        const path = robot.path;
        if (path !== null) {
            crawl(rd, robot, dt);
            if (robot.leg < path.length - 1) return 0;
        }
        robot.path = null;
        robot.leg = 0;
        robot.along = 0;
        if (robot.mode === RobotMode.Out) {
            robot.mode = RobotMode.Working;
            return 0;
        }
        // Back where its claw grips: across onto its own hull and home, once
        // its bay has a berth for it; the extra a moored bay keeps wait here,
        // and are taken apart into the holds once their ship is sent away.
        if (shipRobotViews.aboardIn(ships, b, robot.bay) >= design.modules[robot.bay]!.stats.robots) {
            if (!ships.sentAway(owner)) return 0;
            ships.metal.add(b, robot.bay, ROBOT_MASS + robot.metal);
            if (robot.cargoFuel > 0) ships.fuel.add(b, robot.bay, robot.cargoFuel);
            return -2;
        }
        robot.away = -1;
        robot.awayDesign = null;
        robot.at = ships.mooredClaw[owner]!;
        robot.offRock = true;
        route(ships, b, design, robot, owner, robot.bay);
        return 0;
    }
    return mineRock(ships, b, cb, rd, robot, owner, dt) ? 1 : 0;
}

/**
 * Put a robot out on a rock whose design has changed under it, as mining
 * does, on the nearest module of the new design to where it stood.
 */
export function remapOnRock(robot: Robot, rd: ShipDesign): void {
    const was = robot.awayDesign!.modules[robot.at];
    robot.at = nearestModule(
        rd,
        (was?.x ?? 0) + robot.awayDesign!.centreOfMassX - rd.centreOfMassX,
        (was?.y ?? 0) + robot.awayDesign!.centreOfMassY - rd.centreOfMassY,
    );
    robot.awayDesign = rd;
}

/** The module of `design` nearest body-frame point `x`, `y`. */
export function nearestModule(design: ShipDesign, x: number, y: number): number {
    let near = 0;
    let gap = Infinity;
    for (let m = 0; m < design.modules.length; m++) {
        const d = length(design.modules[m]!.x - x, design.modules[m]!.y - y);
        if (d < gap) {
            gap = d;
            near = m;
        }
    }
    return near;
}

/**
 * Leave a robot of ship `owner` where it is on the rock it is out on, its
 * ship no longer moored there: still carrying what it had mined, waiting
 * for a friend to moor there with a berth for it. Lost if the rock is.
 */
export function strand(ships: Ships, bodies: Bodies, robot: Robot, owner: number): void {
    const rock = robot.away;
    if (rock < 0 || ships.alive[rock] === 0 || bodies.indexOf(ships.bodyIds[rock]!) < 0 || owner < 0) return;
    robot.mode = RobotMode.Home;
    robot.target = -1;
    robot.strip = false;
    robot.bound = -1;
    robot.path = null;
    robot.leg = 0;
    robot.along = 0;
    ships.stranded.push({ robot, team: ships.team[owner]!, home: owner });
}

/**
 * Each robot stranded on a rock, waiting where it is, or taken aboard by a
 * ship of its side moored to that rock with a berth for it: the ship that
 * left it before any other. It then walks to that ship's claw and goes home
 * to its new bay with what it carries. One whose rock is gone is lost.
 */
export function tendStranded(ships: Ships, bodies: Bodies): void {
    for (let k = ships.stranded.length - 1; k >= 0; k--) {
        const { robot, team, home } = ships.stranded[k]!;
        const rock = robot.away;
        const cb = ships.alive[rock] === 1 ? bodies.indexOf(ships.bodyIds[rock]!) : -1;
        const rd = cb < 0 ? null : ships.hullDesign[cb];
        if (rd === null || rd === undefined) {
            ships.stranded.splice(k, 1);
            continue;
        }
        if (rd !== robot.awayDesign) remapOnRock(robot, rd);
        let taker = -1;
        let bay = -1;
        for (let p = 0; p < ships.parkedShips.length && taker !== home; p++) {
            const f = ships.parkedShips[p]!;
            if (ships.mooredClaw[f]! < 0 || ships.team[f] !== team || !ships.hasControl(f) || ships.carrierBodyOf(bodies, f) !== cb)
                continue;
            const berth = freeBerth(ships, bodies, f, robot.companion);
            if (berth < 0) continue;
            if (taker < 0 || f === home) {
                taker = f;
                bay = berth;
            }
        }
        if (taker < 0) continue;
        const fb = bodies.indexOf(ships.bodyIds[taker]!);
        ships.stranded.splice(k, 1);
        robot.bay = bay;
        robot.away = ships.parkedOn[taker]!;
        ships.robots.adopt(fb, robot);
        makeRoomFor(ships, fb, taker, bay);
        homeOnRock(ships, cb, robot, taker);
    }
}

/**
 * Bay `bay` of ship `f`, on body `fb`, having taken a robot aboard: if that
 * and those it is building are more than it keeps, it stops building the
 * least finished, and the metal goes back into its piece of hull.
 */
export function makeRoomFor(ships: Ships, fb: number, f: number, bay: number): void {
    const design = ships.hullDesign[fb];
    const robots = ships.robots.on(fb);
    if (design === null || design === undefined || robots === null) return;
    let assigned = ships.robots.buildingOn(fb)?.[bay]?.length ?? 0;
    for (let r = 0; r < robots.length; r++) if (robots[r]!.bay === bay) assigned++;
    if (assigned > robotsKept(design.modules[bay]!.spec, design.modules[bay]!.stats, ships.isMoored(f)) && ships.robots.cancel(fb, bay)) {
        ships.metal.add(fb, bay, ROBOT_MASS);
    }
}

/** A robot bay of ship `f`'s short of the robots it keeps (`robotsKept`), or for the companion its core, or -1. */
export function freeBerth(ships: Ships, bodies: Bodies, f: number, companion: boolean): number {
    const fb = bodies.indexOf(ships.bodyIds[f]!);
    const design = fb < 0 ? null : ships.hullDesign[fb];
    const robots = ships.robots.on(fb);
    if (design === null || design === undefined || robots === null) return -1;
    for (let m = 0; m < design.modules.length; m++) {
        const berths = design.modules[m]!.stats.robots;
        if (!(berths > 0) || ships.pilotAt(fb, m) !== f || isCompanionCore(design.modules[m]!.spec) !== companion) continue;
        // Not counting those it is building: one it takes aboard takes the place of one of them.
        let assigned = 0;
        for (let r = 0; r < robots.length; r++) if (robots[r]!.bay === m) assigned++;
        if (assigned < robotsKept(design.modules[m]!.spec, design.modules[m]!.stats, ships.isMoored(f))) return m;
    }
    return -1;
}

/** How many robots are stranded on asteroid `rock`, by its ship. */
export function strandedOn(ships: Ships, rock: number): number {
    let count = 0;
    for (const { robot } of ships.stranded) if (robot.away === rock) count++;
    return count;
}

/**
 * One step of a robot out on its rock, body `cb`, taking module
 * `robot.target` apart as `stripOne` does wreckage: ore smelted and ice
 * melted into what it carries, for its charge, until it is full or short
 * of charge, when it walks back. Says whether it took any.
 */
export function mineRock(ships: Ships, b: number, cb: number, rd: ShipDesign, robot: Robot, owner: number, dt: number): boolean {
    const m = robot.target;
    if (
        m < 0 ||
        m >= rd.modules.length ||
        m === shipForage.heldRock(ships, ships.bodyStore!, owner) ||
        !onRock(ships, cb, m, owner) ||
        !shipRebuild.comesOff(ships, owner, cb, rd, m)
    ) {
        if (!sendOnRock(ships, b, cb, ships.robots.on(b)!, robot, owner)) homeOnRock(ships, cb, robot, owner);
        return false;
    }
    const room = loadOf(robot) - robot.metal - robot.cargoFuel;
    if (!(room > ROBOT_SPENT)) {
        homeOnRock(ships, cb, robot, owner);
        return false;
    }
    const spec = rd.modules[m]!.spec;
    // Wreckage lodged on it is all metal.
    const ore = spec.kind === "rock" ? (spec.ore ?? 0) : 1;
    // Its ice is kept only while its bay's tanks have room for it.
    const ice = spec.kind === "rock" && ships.fuel.pieceRoom(b, robot.bay) > ROBOT_SPENT ? (spec.ice ?? 0) : 0;
    const step = shipRebuild.stripStep(ships, cb, rd, m);
    const work = buildWork(step.stats);
    const per = work * REPAIR_ENERGY_PER_JOULE * MINING_POWER;
    const done = ships.damage.unbuiltAt(cb, m);
    let kg = min((workRate(robot) / work) * dt, robot.charge / per);
    const short = kg < (workRate(robot) / work) * dt;
    const yieldPerKg = (ore + ice) * (1 - DISASSEMBLY_WASTE);
    kg = min(kg, yieldPerKg > 0 ? room / yieldPerKg : Infinity, step.kg - done);
    if (kg > 0) {
        ships.damage.unfit(cb, m, kg);
        robot.charge -= kg * per;
        robot.metal += kg * ore * (1 - DISASSEMBLY_WASTE);
        robot.cargoFuel += kg * ice * (1 - DISASSEMBLY_WASTE);
        ships.gatheredMetal[owner]! += kg * ore * (1 - DISASSEMBLY_WASTE);
        ships.gatheredFuel[owner]! += kg * ice * (1 - DISASSEMBLY_WASTE);
        shipRebuild.countTaken(ships, owner, step, kg);
        shipBreakup.settleMass(ships, ships.bodyStore!, cb);
    }
    if (done + (kg > 0 ? kg : 0) >= step.kg - ROBOT_SPENT && !rockStepped(ships, cb)) ships.rockSteps.push(cb, m);
    if (short || !(loadOf(robot) - robot.metal - robot.cargoFuel > ROBOT_SPENT)) homeOnRock(ships, cb, robot, owner);
    return kg > 0;
}

/**
 * Whether module `m` of rock body `cb` is one a moored ship's robots may
 * walk and mine: the asteroid's, or wreckage lodged on it.
 */
export function onRock(ships: Ships, cb: number, m: number, owner: number): boolean {
    const p = ships.pilotAt(cb, m);
    if (p < 0 || ships.isAsteroid(p) || ships.derelict[p] === 1 || !ships.hasControl(p)) return true;
    // A ship lodged there still flown: an enemy's to take, a friend's once it can do nothing.
    return p !== owner && (ships.hostile(owner, p) || ships.isMissionKilled(p));
}

/** Whether a step of rock body `cb` is already due to come down this step. */
export function rockStepped(ships: Ships, cb: number): boolean {
    for (let k = 0; k < ships.rockSteps.length; k += 2) if (ships.rockSteps[k] === cb) return true;
    return false;
}

/** Whether any robot of ship `f`'s, on body `b`, is out on its rock or on its way there. */
export function anyAway(ships: Ships, b: number, f: number): boolean {
    for (const robot of ships.robots.on(b) ?? NONE)
        if (ships.pilotAt(b, robot.bay) === f && (robot.away >= 0 || robot.bound >= 0)) return true;
    return false;
}

/** Call ship `f`'s robots on body `b` in off its rock, body `cb`: those out there walk back, those on their way turn round. */
export function recallAway(ships: Ships, b: number, design: ShipDesign, f: number, cb: number): void {
    for (const robot of ships.robots.on(b) ?? NONE) {
        if (ships.pilotAt(b, robot.bay) !== f) continue;
        if (robot.bound >= 0) {
            robot.bound = -1;
            sendHome(ships, b, design, robot, f);
        } else if (robot.away >= 0 && robot.mode !== RobotMode.Home) {
            homeOnRock(ships, cb, robot, f);
        }
    }
}

/**
 * Give a robot something of its ship's launch design to rebuild, once there
 * is nothing to mend: the fittings of a module whose walls are up, the
 * walls of a shell, or a module lost, against a module of its hull that is
 * whole. The first tier with anything in it, of that what has room for
 * another robot, then what is nearest to finished, what fewest robots are
 * after, and the nearest. Says whether it found anything.
 */
export function sendToBuild(
    ships: Ships,
    b: number,
    design: ShipDesign,
    robots: Robot[],
    robot: Robot,
    owner: number,
    dist: Float64Array,
): boolean {
    const launch = ships.launched[owner];
    if (launch === undefined) return false;
    const rebuild = shipRebuild.rebuildFor(ships, owner, design);
    const pick = PICK;
    pick.best = -1;
    pick.build = -1;
    pick.tier = Infinity;
    pick.isFull = true;
    pick.done = -1;
    pick.crowd = Infinity;
    pick.dist = Infinity;
    // Refitted, what flies and works on the ship goes up first, to get more of the work going sooner.
    const refit = ships.refitting[owner] === 1;
    const ammo = shipSupply.ammoReserve(ships, owner, b, robot.bay);
    for (let m = 0; m < design.modules.length; m++) {
        if (!Number.isFinite(dist[m]!) || !ships.ownsAt(owner, b, m) || shipRebuild.wreckage(ships, owner, b, m)) continue;
        if (design.modules[m]!.shell === undefined && !(ships.damage.unbuiltAt(b, m) > 0)) continue;
        const done = builtShare(ships, b, design, rebuild, m);
        const { stats } = originOf(design, m).design.modules[originOf(design, m).module]!;
        // Building takes metal: a trip's worth not to be had, nothing to build with.
        if (affords(ships, b, design, launch, m, -1, robot, (1 - done) * dryMass(stats) * (1 + REPAIR_WASTE), ammo))
            consider(pick, design, launch, robots, robot, dist, refit, m, -1, originTier(design, m), done);
    }
    if (rebuild.frame >= 0) {
        const compiled = originOf(design, rebuild.frame).design;
        for (const joint of joints(launch)) {
            if (joint.seam === true) continue;
            // Each way across it: built onto either side from the other.
            for (let side = 0; side < 2; side++) {
                const l = side === 0 ? joint.a : joint.b;
                const against = side === 0 ? joint.b : joint.a;
                const m = rebuild.at[against]!;
                // One of a kind: gone, it stays gone.
                if (isCompanionCore(launch.modules[l]!.spec)) continue;
                if (rebuild.at[l]! >= 0 || m < 0 || !Number.isFinite(dist[m]!) || !ships.ownsAt(owner, b, m)) continue;
                const { stats } = launch.modules[l]!;
                const needs = dryMass(stats) * (1 + REPAIR_WASTE) - rebuild.laid[l]!;
                if (shipRebuild.wreckage(ships, owner, b, m) || !affords(ships, b, design, launch, m, l, robot, needs, ammo)) continue;
                if (design.modules[m]!.shell !== undefined || originOf(design, m).design !== compiled) continue;
                // Refitted, what is in the way comes down before this goes up.
                if (ships.refitting[owner] === 1 && shipRebuild.inTheWay(design, rebuild, launch, l)) continue;
                consider(
                    pick,
                    design,
                    launch,
                    robots,
                    robot,
                    dist,
                    refit,
                    m,
                    l,
                    repairTier(launch, l),
                    isHeldUp(rebuild, l, stats) ? HELD_UP : rebuild.work[l]! / dryMass(stats),
                );
            }
        }
    }
    if (pick.best < 0) return false;
    robot.target = pick.best;
    robot.build = pick.build;
    return true;
}

/** What `sendToBuild` has found so far: kept, so looking allocates nothing. */
const PICK = { best: -1, build: -1, tier: Infinity, isFull: true, done: -1, crowd: Infinity, dist: Infinity };

/** What there is of a module to build, kg: its walls and its fittings. */
const dryMass = (stats: ModuleStats): number => stats.structureMass + fittingOf(stats);

/** How much of a module counts as built while it is held up: less than of one not begun, so whatever can go on comes first. */
const HELD_UP = -1;

/** Whether launch module `l`'s next step is worked for and waiting to go up, on room or on metal. */
const isHeldUp = (rebuild: Rebuild, l: number, stats: ModuleStats): boolean => rebuild.work[l]! >= stats.structureMass / SHELL_STEPS;

/** How much of module `m` of body `b`, a shell or one being fitted out, has been built, 0 to 1, or `HELD_UP`. */
function builtShare(ships: Ships, b: number, design: ShipDesign, rebuild: Rebuild, m: number): number {
    const origin = originOf(design, m);
    const { stats } = origin.design.modules[origin.module]!;
    const whole = dryMass(stats);
    const { shell } = design.modules[m]!;
    if (shell === undefined) return 1 - ships.damage.unbuiltAt(b, m) / whole;
    const l = rebuild.at.indexOf(m);
    if (l < 0) return shell.share * (stats.structureMass / whole);
    if (isHeldUp(rebuild, l, stats)) return HELD_UP;
    return (shell.share * stats.structureMass + rebuild.work[l]!) / whole;
}

/** How many of `robots` but `robot` are after building part `l` at module `m`. */
function crowdOf(robots: readonly Robot[], robot: Robot, m: number, l: number): number {
    let crowd = 0;
    for (let k = 0; k < robots.length; k++) {
        const other = robots[k]!;
        if (other !== robot && other.target === m && other.build === l) crowd++;
    }
    return crowd;
}

/** Part `l` built at module `m` (a fitting or shell where -1), in tier `kept` and `done` of it built, taken into `pick` if it is the best yet. */
function consider(
    pick: typeof PICK,
    design: ShipDesign,
    launch: ShipDesign,
    robots: readonly Robot[],
    robot: Robot,
    dist: Float64Array,
    refit: boolean,
    m: number,
    l: number,
    kept: number,
    done: number,
): void {
    const kind = l >= 0 ? launch.modules[l]!.spec.kind : originOf(design, m).design.modules[originOf(design, m).module]!.spec.kind;
    const tier = refit && workforce(kind) ? -Infinity : kept;
    const crowd = crowdOf(robots, robot, m, l);
    const isFull = crowd >= robotsOn((l >= 0 ? launch : design).modules[l >= 0 ? l : m]!.spec);
    if (
        tier !== pick.tier
            ? tier < pick.tier
            : isFull !== pick.isFull
              ? pick.isFull
              : done !== pick.done
                ? done > pick.done
                : crowd !== pick.crowd
                  ? crowd < pick.crowd
                  : dist[m]! < pick.dist
    ) {
        pick.best = m;
        pick.build = l;
        pick.tier = tier;
        pick.isFull = isFull;
        pick.done = done;
        pick.crowd = crowd;
        pick.dist = dist[m]!;
    }
}

/**
 * Whether there is metal for robot `robot` to do a trip's work on part `l` of
 * `launch`, built against module `m` of body `b`, or on `m` itself where -1:
 * what that work's claim may take from the piece of hull there (`allowed`),
 * with what the robot has in its hold, against a robot's load, or `needs` if
 * the work wants less. A robot short of it goes mining instead. `kept` is
 * left for the guns (`ammoReserve`), even by a robot with enough in its hold.
 */
function affords(
    ships: Ships,
    b: number,
    design: ShipDesign,
    launch: ShipDesign,
    m: number,
    l: number,
    robot: Robot,
    needs: number,
    kept: number,
): boolean {
    // The companion starts on what an ordinary robot would, rather than wait for its bigger load.
    const trip = min(ROBOT_LOAD, needs);
    if (jobKey(m, l) === loadedFor || (kept === 0 && !(trip > robot.metal))) return true;
    const { spec } = l >= 0 ? launch.modules[l]! : design.modules[m]!;
    return robot.metal + shipSupply.allowed(ships, Resource.Metal, b, m, Claim.Mend, 0, partPriority(spec)) - kept >= trip;
}

/** Work on part `l`, or on module `m` where -1, as one number. */
const jobKey = (m: number, l: number): number => (l >= 0 ? l : -1 - m);

/**
 * The work (`jobKey`) the robot being sent out has picked up metal for, or
 * NaN. It goes to that with all there was to be had, however little its
 * share, rather than put it back.
 */
let loadedFor = NaN;

/**
 * Give a robot the next module to mend, from where it is: the first tier
 * with anything in it, and of that the module fewest robots are already
 * after, the nearest of those. With nothing to mend, something to rebuild
 * (`sendToBuild`). Home when there is nothing.
 */
export function sendOut(ships: Ships, b: number, design: ShipDesign, robots: Robot[], robot: Robot, owner: number): void {
    const n = design.modules.length;
    const { dist, prev } = walkScratch(ships, n);
    walkFrom(ships, b, design, robot, owner, dist, prev);
    let best = -1;
    let bestTier = Infinity;
    let bestCrowd = Infinity;
    let bestDist = Infinity;
    robot.build = -1;
    robot.strip = false;
    // What the companion is asked for comes before mending, or a ship always under fire is never rebuilt.
    const job = robot.companion && (ships.scripted[owner] === 1 || ships.isRefitting(owner));
    const found =
        job && (sendToBuild(ships, b, design, robots, robot, owner, dist) || sendToStrip(ships, b, design, robots, robot, owner, dist));
    if (found) best = robot.target;
    for (let m = found ? n : 0; m < n; m++) {
        if (!Number.isFinite(dist[m]!) || !(ships.damage.absorbedAt(b, m) > 0) || !ships.ownsAt(owner, b, m)) continue;
        if (shipRebuild.wreckage(ships, owner, b, m)) continue;
        // Nothing to mend it with: no sense walking there.
        const mendMetal = ships.damage.repairMetal(b, m, ships.damage.absorbedAt(b, m)) * (1 + REPAIR_WASTE);
        if (mendMetal > ROBOT_SPENT && !affords(ships, b, design, design, m, -1, robot, mendMetal, 0)) continue;
        const tier = repairTier(design, m);
        let crowd = 0;
        for (let k = 0; k < robots.length; k++) if (robots[k] !== robot && robots[k]!.target === m) crowd++;
        // No more on it than it has room for: the rest mend something else, or go mining.
        if (crowd >= robotsOn(design.modules[m]!.spec)) continue;
        if (tier < bestTier || (tier === bestTier && (crowd < bestCrowd || (crowd === bestCrowd && dist[m]! < bestDist)))) {
            best = m;
            bestTier = tier;
            bestCrowd = crowd;
            bestDist = dist[m]!;
        }
    }
    if (best < 0 && sendToBuild(ships, b, design, robots, robot, owner, dist)) best = robot.target;
    if (best < 0 && sendToStrip(ships, b, design, robots, robot, owner, dist)) best = robot.target;
    if (best < 0) {
        robot.target = -1;
        if (robot.mode !== RobotMode.Berthed) {
            route(ships, b, design, robot, owner, robot.bay);
            robot.mode = robot.at === robot.bay ? RobotMode.Berthed : RobotMode.Home;
        }
        return;
    }
    robot.target = best;
    // Out with nothing to do it with: home for some first.
    if (robot.mode !== RobotMode.Berthed && !(robot.metal > ROBOT_SPENT) && takesMetal(ships, b, robot)) {
        sendHome(ships, b, design, robot, owner);
        return;
    }
    robot.path = pathTo(prev, dist, best);
    robot.leg = 0;
    robot.along = 0;
    robot.mode = robot.path !== null && robot.path.length > 1 ? RobotMode.Out : RobotMode.Working;
    if (robot.mode === RobotMode.Working) robot.path = null;
}

/** Set a robot walking from where it is to module `to`, over its owner's modules; no path if it cannot. */
export function route(ships: Ships, b: number, design: ShipDesign, robot: Robot, owner: number, to: number): void {
    robot.leg = 0;
    robot.along = 0;
    if (robot.at === to) {
        robot.path = null;
        return;
    }
    const { dist, prev } = walkScratch(ships, design.modules.length);
    walkFrom(ships, b, design, robot, owner, dist, prev);
    const path = pathTo(prev, dist, to);
    robot.path = path !== null && path.length > 1 ? path : null;
}

/**
 * Distances from where a robot of ship `owner` stands to every module it may
 * go to: over its own hull's welds, and across a seam onto wreckage and over
 * that, but never onto a ship still in the fight. A ship its slipways are
 * building it may cross, to reach wreckage caught on it.
 */
export function walkFrom(
    ships: Ships,
    b: number,
    design: ShipDesign,
    robot: Robot,
    owner: number,
    dist: Float64Array,
    prev: Int32Array,
): void {
    walkShips = ships;
    walkBody = b;
    walkOwner = owner;
    walk(design, robot.at, dist, prev, ownedOrOver, seamOver);
}

/** `walk` over rock body `cb`'s steps a robot of `owner` may cross (`onRock`), into `dist` and `prev`. */
export function walkRock(
    ships: Ships,
    rd: ShipDesign,
    cb: number,
    owner: number,
    from: number,
    dist: Float64Array,
    prev: Int32Array,
): void {
    walkShips = ships;
    walkBody = cb;
    walkOwner = owner;
    walk(rd, from, dist, prev, rockCrossed, seamOnRock);
}

// What the walks below ask about, set before each so their tests are not closures made every step.
let walkShips: Ships;
let walkBody = 0;
let walkOwner = 0;

const rockCrossed = (m: number): boolean => onRock(walkShips, walkBody, m, walkOwner);
const seamOnRock = (u: number, v: number): boolean => rockCrossed(u) && rockCrossed(v);
const over = (m: number): boolean =>
    shipRebuild.wreckage(walkShips, walkOwner, walkBody, m) || shipRebuild.buildingFor(walkShips, walkOwner, walkBody, m);
const ownedOrOver = (m: number): boolean => walkShips.ownsAt(walkOwner, walkBody, m) || over(m);
const seamOver = (u: number, v: number): boolean => over(u) || over(v);

/**
 * Give a robot wreckage to take apart, once there is nothing to mend or
 * build and its bay's holds have room for what it brings home: a module
 * whose going leaves the rest held on, so a wreck comes off from its far
 * end inwards and never drifts free. What its ship's refit takes down of its
 * own hull first, as far as there is room round it, then fewest robots already at it, less
 * what its priority counts for on a wreck (`stripPriority`), the nearest of
 * those. Says whether it found any.
 */
export function sendToStrip(
    ships: Ships,
    b: number,
    design: ShipDesign,
    robots: Robot[],
    robot: Robot,
    owner: number,
    dist: Float64Array,
): boolean {
    const metalRoom = ships.metal.pieceRoom(b, robot.bay) > ROBOT_SPENT || ships.refitting[owner] === 1 || ships.waitsOnWreck[owner] === 1;
    const fuelRoom = ships.fuel.pieceRoom(b, robot.bay) > ROBOT_SPENT;
    if (!(metalRoom || fuelRoom) || !(robot.metal + robot.cargoFuel < loadOf(robot) - ROBOT_SPENT)) return false;
    const prizes = max(0, ships.doctrines[owner]!.approach.stripPriority);
    const own = shipRebuild.ownPiece(ships, owner, b);
    let best = -1;
    let bestRefit = false;
    let bestCrowd = Infinity;
    let bestDist = Infinity;
    for (let m = 0; m < design.modules.length; m++) {
        if (!Number.isFinite(dist[m]!) || !shipRebuild.wreckage(ships, owner, b, m) || !shipRebuild.comesOff(ships, owner, b, design, m))
            continue;
        // Rock is worth taking only for what the bay has room for of what it holds.
        if (!shipRebuild.minable(design, m, metalRoom, fuelRoom)) continue;
        // Its own hull's cores, bays and generators come down last of all, and only when due.
        if (shipRebuild.ownWorkforce(ships, owner, b, design, m) && !shipRebuild.due(ships, owner, b, design, m)) continue;
        // A bay comes down once its robots are home and taken apart; its own go home for that.
        if (design.modules[m]!.spec.kind === "robotBay" && shipRebuild.ownWorkforce(ships, owner, b, design, m)) {
            if (robot.bay === m) {
                sendHome(ships, b, design, robot, owner);
                return true;
            }
            let homing = false;
            for (let k = 0; k < robots.length && !homing; k++) homing = robots[k]!.bay === m;
            if (homing) continue;
        }
        let crowd = 0;
        for (let k = 0; k < robots.length; k++) if (robots[k] !== robot && robots[k]!.target === m) crowd++;
        const isOwn = ships.pilotAt(b, m) === owner && (design.pieces?.[m] ?? 0) === own;
        const refit = isOwn && crowd < robotsOn(design.modules[m]!.spec);
        // Not on its own hull, where a refit would take its guns and engines down first.
        if (!isOwn) crowd -= prizes * partPriority(design.modules[m]!.spec);
        if (refit !== bestRefit ? refit : crowd < bestCrowd || (crowd === bestCrowd && dist[m]! < bestDist)) {
            best = m;
            bestRefit = refit;
            bestCrowd = crowd;
            bestDist = dist[m]!;
        }
    }
    if (best < 0) return false;
    robot.target = best;
    robot.strip = true;
    return true;
}

/**
 * One robot's step taking wreckage apart, which is building run backwards:
 * any metal the wreck holds first, as it is, then its fittings out and its
 * walls down a step at a time (`stepDown`), a kilogram the work it took to
 * build, paid for in charge. What comes off goes into the robot, less
 * `DISASSEMBLY_WASTE`, and once it is full, or short of charge, it takes it
 * home to its bay's holds.
 */
export function stripOne(ships: Ships, b: number, design: ShipDesign, robots: Robot[], robot: Robot, owner: number, dt: number): boolean {
    const m = robot.target;
    if (
        m < 0 ||
        m >= design.modules.length ||
        !shipRebuild.wreckage(ships, owner, b, m) ||
        !shipRebuild.comesOff(ships, owner, b, design, m)
    ) {
        sendOut(ships, b, design, robots, robot, owner);
        return false;
    }
    const room = loadOf(robot) - robot.metal - robot.cargoFuel;
    if (!(room > ROBOT_SPENT)) {
        bringIn(ships, b, design, robots, robot, owner);
        return false;
    }
    const lift = (workRate(robot) / DAMAGE_ENERGY_PER_KG) * dt;
    // On its own piece of hull, what the module holds is its ship's: poured
    // into the rest of its stores before any of it comes down, and the rest
    // of the piece's metal left where it is.
    const own = (design.pieces?.[m] ?? 0) === (design.pieces === undefined ? 0 : shipRebuild.ownPiece(ships, owner, b));
    if (own && ships.fuel.spill(b, m) + ships.metal.spill(b, m) + ships.power.spill(b, m) > 0) return true;
    const loose = own ? 0 : ships.metal.pieceHeld(b, m);
    if (loose > ROBOT_SPENT) {
        const drained = ships.metal.drain(b, m, min(lift, room));
        robot.metal += drained;
        ships.gatheredMetal[owner]! += drained;
        return true;
    }
    const step = shipRebuild.stripStep(ships, b, design, m);
    // Refitted in place, only its fittings come out.
    if (shipRebuild.swapFor(ships, owner, b, design, m) >= 0)
        step.kg = fittingOf(step.stats) * (1 - ships.damage.shedAt(b, m) / (step.stats.structureMass + step.stats.fittingMass));
    const work = buildWork(step.stats);
    // Rock is mined, not unbuilt: its ore smelted to metal and its ice melted
    // to fuel as it comes off, for more charge, and the rest of it lost.
    const spec = design.modules[m]!.spec;
    const rock = spec.kind === "rock";
    const ore = rock ? (spec.ore ?? 0) : 1;
    const ice = rock && ships.fuel.pieceRoom(b, robot.bay) > ROBOT_SPENT ? (spec.ice ?? 0) : 0;
    const per = work * REPAIR_ENERGY_PER_JOULE * (rock ? MINING_POWER : 1);
    const done = ships.damage.unbuiltAt(b, m);
    let kg = min((workRate(robot) / work) * dt, robot.charge / per);
    // Short of charge for a full step's work: this is its last.
    const short = kg < (workRate(robot) / work) * dt;
    const yieldPerKg = (ore + ice) * (1 - DISASSEMBLY_WASTE);
    kg = min(kg, yieldPerKg > 0 ? room / yieldPerKg : Infinity, step.kg - done);
    if (kg > 0) {
        ships.damage.unfit(b, m, kg);
        robot.charge -= kg * per;
        robot.metal += kg * ore * (1 - DISASSEMBLY_WASTE);
        robot.cargoFuel += kg * ice * (1 - DISASSEMBLY_WASTE);
        ships.gatheredMetal[owner]! += kg * ore * (1 - DISASSEMBLY_WASTE);
        ships.gatheredFuel[owner]! += kg * ice * (1 - DISASSEMBLY_WASTE);
        if (!own) shipRebuild.countTaken(ships, owner, step, kg);
    }
    if (done + (kg > 0 ? kg : 0) >= step.kg - ROBOT_SPENT) ships.stripped[b] = m;
    if (short) sendHome(ships, b, design, robot, owner);
    else if (!(loadOf(robot) - robot.metal - robot.cargoFuel > ROBOT_SPENT)) bringIn(ships, b, design, robots, robot, owner);
    return kg > 0;
}

/** Send a robot with a full load straight to what wants mending or building with it, or home if nothing does. */
function bringIn(ships: Ships, b: number, design: ShipDesign, robots: Robot[], robot: Robot, owner: number): void {
    const { target } = robot;
    sendOut(ships, b, design, robots, robot, owner);
    if (robot.target >= 0) return;
    // Still its own to come back to: the others leave it room there.
    robot.target = target;
    robot.strip = true;
    sendHome(ships, b, design, robot, owner);
}

export function walkScratch(ships: Ships, n: number): { dist: Float64Array; prev: Int32Array } {
    if (ships.walkDist.length < n) {
        ships.walkDist = new Float64Array(n);
        ships.walkPrev = new Int32Array(n);
    }
    return { dist: ships.walkDist, prev: ships.walkPrev };
}
