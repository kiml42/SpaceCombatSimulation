import type { Bodies } from "./bodies.js";
import {
    BAY_CLEARANCE,
    bayInside,
    bayLayout,
    bayNoseOut,
    baySlotsFor,
    CATAPULT_PRESSURE,
    bayHandling,
    catapultCharge,
    catapultRecharge,
    catapultSpeed,
    footprintOf,
    subDesign,
    type BayLayout,
    type Footprint,
    type ShipDesign,
} from "./blueprint.js";
import { DAMAGE_ENERGY_PER_KG, DamageEffect, REPAIR_ENERGY_PER_JOULE, REPAIR_WASTE, repairWork, shedShare } from "./damage.js";
import { overriddenDoctrine, type DoctrineOverride } from "./doctrine.js";
import { abs, clamp, cos, floor, HALF_PI, length, max, min, normalizeAngle, PI, sin, sqrt } from "./math.js";
import {
    bayDoor,
    bayDoorTime,
    bayWall,
    BAY_WORK_PER_VOLUME,
    DOCK_POWER_PER_METRE,
    fillOf,
    partPriority,
    type ModuleSpec,
} from "./modules.js";
import { buildWork } from "./rebuild.js";
import type { Store } from "./store.js";
import { Claim, Resource } from "./supply.js";
import type { World } from "./world.js";
import * as shipBreakup from "./shipBreakup.js";
import * as shipBuild from "./shipBuild.js";
import * as shipFlight from "./shipFlight.js";
import * as shipRebuild from "./shipRebuild.js";
import * as shipRoute from "./shipRoute.js";
import * as shipSupply from "./shipSupply.js";
import { modulePlace, newPlace } from "./shipDocking.js";
import { URGE_REFERENCE, stoppingSpeed } from "./shipFlight.js";
import { NO_TARGET, STEER, movable, type Ships, type Spot } from "./ships.js";
import { WELD_SETTLE } from "./shipWeld.js";
import { NONE } from "./none.js";

/** Each place a module is asked for every step, kept so asking allocates nothing. */
const PLACE_INSIDE = newPlace();
const PLACE_BAY = newPlace();

/**
 * Fighter bays: a fighter flying in through a bay's door to be stowed, the
 * bay mending and filling what it holds, and letting it out again.
 *
 * **A stowed fighter is not a body.** The bay keeps a record of it (`Stowed`):
 * what it is built to, who it is, what each of its modules holds, and how far
 * each is from whole. Its weight rides in its carrier at the bay. It is taken
 * in once the whole of it is inside the bay's walls, and leaves from there: a
 * ship again, as whole as the bay made it.
 */

/** The most a fighter inside a bay may be moving against it and still be taken in, m/s. */
export const BAY_SPEED = 2;

/** How fast a pilot flies in through a bay's door, m/s: slower than it may be taken in at. */
export const BAY_ARRIVAL_SPEED = 1.5;

/** How far out in front of the door a pilot stops to line up before flying in, in its own radii, and at least, metres. */
const BAY_STANDOFF_RADII = 3;
const BAY_STANDOFF = 10;

/** How far out in front of a bay's door a ship `radius` across stops to line up before flying in, metres. */
export function bayStandoff(radius: number): number {
    return max(BAY_STANDOFF_RADII * radius, BAY_STANDOFF);
}

/**
 * Whether `craft`, let out of a bay, would come back aboard to be filled up,
 * as `shipDecide.canRestock` would send it whole: a fighter with engines, a
 * doctrine that approaches at all, and landing gear. A ship that is not a
 * fighter goes about its business and does not.
 */
export function comesBack(craft: ShipDesign): boolean {
    if (!craft.fighter || craft.engines.length === 0 || !(craft.doctrine.approach.approachSpeed > 0)) return false;
    return craft.cores.some((core) => craft.modules[core]!.spec.landingGear !== false);
}

/** How near square to the way it lies in the bay a pilot must be to fly in through the door, radians. */
const BAY_ALIGN = 0.05;

/** The share of the room either side of it a pilot must be within, across a bay's door, to fly in through it. */
const BAY_ENTRY = 0.75;

/** How far a fighter may stand into a bay's walls, pressed against them, and still be inside it, metres. */
const BAY_SLOP = 0.02;

/** The share of its doctrine's braking a pilot coming in to a bay plans on: the hull is just past the doorway. */
const PLACING_BRAKE = 0.5;

/** A fighter stowed in a fighter bay. */
export interface Stowed {
    /** The bay, as an index into its carrier's launch design. */
    readonly bay: number;
    /** What it is built to. */
    readonly design: ShipDesign;
    readonly serial: number;
    readonly name: string;
    readonly override: DoctrineOverride | undefined;
    /** What each of its design's modules holds, kg of fuel and metal and joules of charge. */
    readonly fuel: Float64Array;
    readonly metal: Float64Array;
    readonly charge: Float64Array;
    /** The round loaded in each module's gun, kg. */
    readonly loaded: Float64Array;
    /** How much of each module is built, kg: its whole walls and fittings once it is there (`wholeOf`). */
    readonly built: Float64Array;
    /** The damage each module there has taken, J. */
    readonly hurt: Float64Array;
    /** The fittings each module there still lacks, kg. */
    readonly unbuilt: Float64Array;
    /** The work still owed to make it whole, J. */
    work: number;
    /** The work it owed when it came in or was begun, J: how far on its mending or building is. */
    owedFrom: number;
    /** Whether the bay could pay for none of that the last time it tried. */
    stalled: boolean;
    /** The ship it was when it was taken in, or -1 for one set out or built stowed. */
    readonly was: number;
    /** The carrier, and the bay of its launch design, whose fighter it is (`Ships.bayOrigin`), or -1. */
    readonly origin: number;
    readonly originBay: number;
    /** Being built: a fighter the bay started, not one that came in. */
    building: boolean;
}

/** What module `l` of `design` weighs whole, kg: its walls and fittings, as damage counts them. */
function wholeOf(design: ShipDesign, l: number): number {
    const stats = design.modules[l]!.stats;
    return stats.structureMass + stats.fittingMass;
}

/** What module `l` of a stowed fighter has shed to its damage, kg. */
function shedOf(record: Stowed, l: number): number {
    const stats = record.design.modules[l]!.stats;
    return shedShare(record.hurt[l]!, stats.hitPoints * DAMAGE_ENERGY_PER_KG) * wholeOf(record.design, l);
}

/** Whether module `l` of a stowed fighter is there: built whole, if maybe hurt and unfitted. */
function there(record: Stowed, l: number): boolean {
    return record.built[l]! >= wholeOf(record.design, l);
}

/** The work owed on module `l` of a stowed fighter, J. */
function workOn(record: Stowed, l: number): number {
    const stats = record.design.modules[l]!.stats;
    if (!there(record, l)) return (wholeOf(record.design, l) - record.built[l]!) * buildWork(stats);
    return record.hurt[l]! * repairWork(stats) + record.unbuilt[l]! * buildWork(stats);
}

/** The work owed to make a stowed fighter whole, J. */
function owed(record: Stowed): number {
    let work = 0;
    for (let l = 0; l < record.built.length; l++) work += workOn(record, l);
    return work;
}

/** Whether a stowed fighter could fly if let out as it is: a core and an engine of it there. */
function flies(record: Stowed): boolean {
    const design = record.design;
    return design.cores.some((l) => there(record, l)) && design.engines.some((e) => e.module !== undefined && there(record, e.module));
}

/** What a stowed fighter weighs, kg: what of it is built, less what it has shed and lacks, and what it holds. */
export function stowedMass(record: Stowed): number {
    let kg = 0;
    for (let l = 0; l < record.built.length; l++) {
        kg += record.fuel[l]! + record.metal[l]! + record.loaded[l]!;
        kg += there(record, l) ? record.built[l]! - shedOf(record, l) - record.unbuilt[l]! : record.built[l]!;
    }
    return kg;
}

/** The order a design's modules are mended and built in: cores first, then by priority, highest first. */
const MEND_ORDER = new WeakMap<ShipDesign, Int32Array>();
function mendOrder(design: ShipDesign): Int32Array {
    let order = MEND_ORDER.get(design);
    if (order !== undefined) return order;
    const rank = (l: number): number => (design.cores.includes(l) ? -Infinity : -partPriority(design.modules[l]!.spec));
    const sorted = design.modules.map((_, l) => l).sort((a, b) => rank(a) - rank(b) || a - b);
    order = Int32Array.from(sorted);
    MEND_ORDER.set(design, order);
    return order;
}

/** The launch-design index of carrier `c`'s module `m`, or -1. */
function launchIndex(ships: Ships, c: number, m: number): number {
    return shipRebuild.rebuildFor(ships, c, ships.designs[c]!).at.indexOf(m);
}

/**
 * How ship `c`'s bay `spec`, launch index `l`, is laid out: round the fighter
 * its launch design gave it, or, naming none, round one of footprint `box`.
 */
function layoutAt(ships: Ships, c: number, l: number, spec: ModuleSpec, box: Footprint): BayLayout | null {
    for (const order of ships.launched[c]?.bays ?? NONE) if (order.bay === l) return order.layout;
    return bayLayout(box, spec);
}

/** The fighter ship `c`'s bay at launch index `l` was built round, or null if it names none. */
function builtFor(ships: Ships, c: number, l: number): ShipDesign | null {
    for (const order of ships.launched[c]?.bays ?? NONE) if (order.bay === l) return order.design;
    return null;
}

/** How big ship `c`'s bay `m`, launch index `l`, has its workshop, m³: what its slots and catapult leave, or the whole of it laid out for no fighter. */
function workshopAt(ships: Ships, c: number, l: number, m: number): number {
    for (const order of ships.launched[c]?.bays ?? NONE) if (order.bay === l) return order.workshop;
    return ships.designs[c]!.modules[m]!.stats.interior;
}

/** How many of `layout`'s slots ship `t`'s stowed fighters take in its bay `spec`, launch index `l`. */
function slotsTaken(ships: Ships, t: number, l: number, spec: ModuleSpec, layout: BayLayout): number {
    const stowed = ships.stowed[t];
    if (stowed === null || stowed === undefined) return 0;
    let n = 0;
    for (const record of stowed) if (record.bay === l) n += max(1, baySlotsFor(footprintOf(record.design), layout, spec));
    return n;
}

/**
 * How many more fighters of footprint `box` module `m` of ship `t` has room
 * for: none unless it is a fighter bay of its launch design still working.
 */
export function bayRoom(ships: Ships, bodies: Bodies, t: number, m: number, box: Footprint): number {
    const design = ships.designs[t]!;
    const spec = design.modules[m]?.spec;
    if (spec?.kind !== "fighterBay") return 0;
    const tb = bodies.indexOf(ships.bodyIds[t]!);
    if (tb < 0 || !ships.ownsAt(t, tb, m) || !(ships.left(t, tb, m, DamageEffect.Grip) > 0)) return 0;
    const l = launchIndex(ships, t, m);
    if (l < 0) return 0;
    const layout = layoutAt(ships, t, l, spec, box);
    const takes = layout === null ? 0 : baySlotsFor(box, layout, spec);
    if (layout === null || takes < 1) return 0;
    return max(0, floor((layout.slots - slotsTaken(ships, t, l, spec, layout)) / takes));
}

/** The inside of a fighter bay, in the world: its middle, how that moves, the way out through its door, and half its depth and width. */
interface Inside {
    x: number;
    y: number;
    vx: number;
    vy: number;
    angle: number;
    halfDepth: number;
    halfAcross: number;
}

const INSIDE: Inside = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, halfDepth: 0, halfAcross: 0 };

/** The inside of bay `m` of body `tb`, of hull `design`, into `out`. */
function insideOf(bodies: Bodies, tb: number, design: ShipDesign, m: number, out: Inside = INSIDE): Inside {
    const place = modulePlace(bodies, tb, design, m, PLACE_INSIDE);
    const spec = design.modules[m]!.spec;
    const inside = bayInside(spec);
    // Between the back wall and the door.
    const forward = (bayWall(spec) - bayDoor(spec)) / 2;
    const rx = place.x - bodies.x[tb]! + cos(place.angle) * forward;
    const ry = place.y - bodies.y[tb]! + sin(place.angle) * forward;
    const spin = bodies.angularVel[tb]!;
    out.x = bodies.x[tb]! + rx;
    out.y = bodies.y[tb]! + ry;
    out.vx = bodies.vx[tb]! - spin * ry;
    out.vy = bodies.vy[tb]! + spin * rx;
    out.angle = place.angle;
    out.halfDepth = inside.depth / 2;
    out.halfAcross = inside.across / 2;
    return out;
}

/**
 * Which way a fighter of footprint `box` lies in fighter bay `spec`, whose door
 * faces `out`: nose to the door where it fits that way, else across it, either
 * way round, whichever is nearer `now`.
 */
function lineUp(box: Footprint, spec: ModuleSpec, out: number, now: number): number {
    const way = bayNoseOut(box, spec) ? out : out + HALF_PI;
    return abs(normalizeAngle(way - now)) <= HALF_PI ? way : way + PI;
}

/** How far the furthest corner of footprint `box` lies from its centre of mass. */
function cornerReach(box: Footprint): number {
    const x = max(-box.minX, box.maxX);
    const y = max(-box.minY, box.maxY);
    return sqrt(x * x + y * y);
}

/**
 * Whether any of fighter `i`, on body `b`, lies inside a fighter bay of its own
 * carrier or of the ship it is making for: under the bay's roof, as the view
 * draws it.
 */
export function inBay(ships: Ships, bodies: Bodies, i: number, b: number): boolean {
    if (!ships.designs[i]!.fighter) return false;
    const box = footprintOf(ships.hullDesign[b]!);
    const c0 = cos(bodies.angle[b]!);
    const s0 = sin(bodies.angle[b]!);
    for (let k = 0; k < 2; k++) {
        const c = k === 0 ? ships.home[i]! : ships.salvaging[i]!;
        if (c < 0 || ships.alive[c] === 0) continue;
        const cb = bodies.indexOf(ships.bodyIds[c]!);
        if (cb < 0 || cb === b) continue;
        const design = ships.designs[c]!;
        for (let m = 0; m < design.modules.length; m++) {
            if (design.modules[m]!.spec.kind !== "fighterBay") continue;
            const inside = insideOf(bodies, cb, design, m);
            const ux = cos(inside.angle);
            const uy = sin(inside.angle);
            // Some corner of it, or its middle, inside the bay's walls.
            for (let n = 0; n < 5; n++) {
                const x = n === 4 ? 0 : n < 2 ? box.minX : box.maxX;
                const y = n === 4 ? 0 : n % 2 === 0 ? box.minY : box.maxY;
                const rx = bodies.x[b]! + x * c0 - y * s0 - inside.x;
                const ry = bodies.y[b]! + x * s0 + y * c0 - inside.y;
                if (abs(rx * ux + ry * uy) <= inside.halfDepth && abs(-rx * uy + ry * ux) <= inside.halfAcross) return true;
            }
        }
    }
    return false;
}

/** Whether the whole of a hull of footprint `box`, as body `b` lies, is inside `inside`. */
function concealed(bodies: Bodies, b: number, box: Footprint, inside: Inside): boolean {
    const c = cos(bodies.angle[b]!);
    const s = sin(bodies.angle[b]!);
    const ux = cos(inside.angle);
    const uy = sin(inside.angle);
    for (let k = 0; k < 4; k++) {
        const x = k < 2 ? box.minX : box.maxX;
        const y = k % 2 === 0 ? box.minY : box.maxY;
        const rx = bodies.x[b]! + x * c - y * s - inside.x;
        const ry = bodies.y[b]! + x * s + y * c - inside.y;
        if (abs(rx * ux + ry * uy) > inside.halfDepth + BAY_SLOP) return false;
        if (abs(-rx * uy + ry * ux) > inside.halfAcross + BAY_SLOP) return false;
    }
    return true;
}

const ROUTE: Spot = { x: 0, y: 0, vx: 0, vy: 0, radius: 0 };

/**
 * Fly into fighter bay `bay` of body `tb`: round the hull to a point out in
 * front of its door, stopped there and turned to lie the way it fits the bay
 * (`lineUp`), waiting there for the door to open, then in through the door
 * at `BAY_ARRIVAL_SPEED` to the middle of the bay, matching how the bay is
 * moving all the while. Returns the heading:
 * the helm's until it is near enough to be lining up.
 */
export function enterBay(ships: Ships, dt: number, bodies: Bodies, i: number, b: number, tb: number, bay: number): number {
    const host = ships.designOf(tb);
    if (host === null || host.modules[bay] === undefined) return bodies.angle[b]!;
    const approach = ships.doctrines[i]!.approach;
    const box = footprintOf(ships.hullDesign[b]!);
    const inside = insideOf(bodies, tb, host, bay);
    shipFlight.dockingAccel(ships, i, inside.vx, inside.vy, dt);
    const ax = ships.dockAx[i]!;
    const ay = ships.dockAy[i]!;
    const nx = cos(inside.angle);
    const ny = sin(inside.angle);
    const heading = lineUp(box, host.modules[bay]!.spec, inside.angle, bodies.angle[b]!);
    // Small enough to fit whichever way it is turned, as one that cannot stop turning must be.
    const reach = cornerReach(box);
    const round = reach + BAY_CLEARANCE / 2 <= min(inside.halfDepth, inside.halfAcross);
    // Where its middle goes: its outline in the middle of the bay, or its centre of mass, if it fits either way.
    const hc = cos(heading);
    const hs = sin(heading);
    const mx = round ? 0 : (box.minX + box.maxX) / 2;
    const my = round ? 0 : (box.minY + box.maxY) / 2;
    const goalX = inside.x - (mx * hc - my * hs);
    const goalY = inside.y - (mx * hs + my * hc);
    // From the middle of the door.
    const rx = bodies.x[b]! - (inside.x + nx * inside.halfDepth);
    const ry = bodies.y[b]! - (inside.y + ny * inside.halfDepth);
    const ahead = rx * nx + ry * ny;
    const lateral = abs(-rx * ny + ry * nx);
    const mine = bodies.radius[b]!;
    const standoff = bayStandoff(mine);
    const lined = round || abs(normalizeAngle(bodies.angle[b]! - heading)) <= BAY_ALIGN;
    const slow = length(bodies.vx[b]! - inside.vx, bodies.vy[b]! - inside.vy) <= 2 * BAY_ARRIVAL_SPEED + BAY_SPEED;
    // Through the door and within the bay already, or out in front of it, lined up and no further out than it stops, once the door is open: straight in.
    const creeping =
        (ahead <= 0 && ahead >= -2 * inside.halfDepth && lateral <= inside.halfAcross) ||
        (ahead > 0 && ahead <= 1.5 * standoff && lateral <= inside.halfAcross + mine && lined && slow && ships.bayDoor(tb, bay) >= 1);
    ships.destX[i] = goalX;
    ships.destY[i] = goalY;
    let vx = inside.vx;
    let vy = inside.vy;
    if (creeping) {
        // Where its outline's middle is from the middle of the bay, along the way out and across it.
        const dx = bodies.x[b]! - goalX;
        const dy = bodies.y[b]! - goalY;
        const along = dx * nx + dy * ny;
        const across = -dx * ny + dy * nx;
        // How far it may stray across and still clear the door's edges, and how far it reaches ahead of its middle.
        const nose = bayNoseOut(box, host.modules[bay]!.spec);
        const room = inside.halfAcross - (round ? reach : (nose ? box.maxY - box.minY : box.maxX - box.minX) / 2);
        const front = round ? reach : (nose ? box.maxX - box.minX : box.maxY - box.minY) / 2;
        // Onto the bay's axis, and in along it once it would clear the door's edges, or is through them.
        const side = clamp(-across / approach.responseTime, -BAY_ARRIVAL_SPEED, BAY_ARRIVAL_SPEED);
        let inward = clamp(-along / approach.responseTime, -BAY_ARRIVAL_SPEED, BAY_ARRIVAL_SPEED);
        if (along - front > inside.halfDepth && abs(across) > BAY_ENTRY * room) inward = max(inward, 0);
        vx += nx * inward - ny * side;
        vy += ny * inward + nx * side;
    } else {
        // Round the hull, and whatever else is in the way, to a point in front of the door, and stopped there.
        const offX = inside.x + nx * (inside.halfDepth + standoff);
        const offY = inside.y + ny * (inside.halfDepth + standoff);
        let tx = offX;
        let ty = offY;
        ships.viaX[i] = offX;
        ships.viaY[i] = offY;
        if (shipRoute.route(ships, bodies, i, b, offX, offY, ships.salvaging[i]!, shipRoute.GOAL_SOLID, ROUTE)) {
            tx = ROUTE.x;
            ty = ROUTE.y;
        }
        const left = length(tx - bodies.x[b]!, ty - bodies.y[b]!) + length(offX - tx, offY - ty);
        const dx = tx - bodies.x[b]!;
        const dy = ty - bodies.y[b]!;
        const range = length(dx, dy);
        if (range > 0) {
            const pull = shipFlight.pullOnWay(ships, bodies.x[b]!, bodies.y[b]!, dx / range, dy / range, left);
            const spare = max(0, shipFlight.pushAbility(ships, bodies, i, b) - length(ax, ay) - pull);
            const radial = min(
                approach.approachSpeed,
                stoppingSpeed(PLACING_BRAKE * approach.brake * spare, left, ships.pushDelay),
                left / approach.responseTime,
            );
            vx += (dx / range) * radial;
            vy += (dy / range) * radial;
        }
    }
    shipFlight.urge(ships, URGE_REFERENCE, vx, vy, ax, ay);
    ships.intent = STEER;
    return length(rx, ry) <= 2 * standoff ? heading : bodies.angle[b]!;
}

/**
 * Take in every fighter wholly inside the bay it is making for, or any of its
 * own carrier's it has come to lie in without one, slow enough, with a place
 * free: its body leaves the world and its carrier keeps it as a record
 * (`Stowed`), the two moving off together with the momentum they had between
 * them. Says how many were taken in.
 */
export function stow(ships: Ships, world: World): number {
    const settled = world.tick - WELD_SETTLE / world.dt;
    let stowed = 0;
    for (let i = 0; i < ships.alive.length; i++) {
        if (ships.alive[i] === 0 || ships.committed[i] === 1 || !ships.designs[i]!.fighter || ships.partedAt[i]! > settled) continue;
        if (ships.leavingBay[i]! >= 0) continue;
        const bay = ships.landingPad[i]!;
        // The bay it is making for, or, making for none, any of its own carrier's it has come to lie in.
        if (bay >= 0) {
            if (takenIn(ships, world, i, ships.salvaging[i]!, bay)) stowed++;
            continue;
        }
        const c = ships.home[i]!;
        if (c < 0 || ships.alive[c] === 0) continue;
        const host = ships.designs[c]!;
        for (let m = 0; m < host.modules.length; m++) {
            if (host.modules[m]!.spec.kind === "fighterBay" && takenIn(ships, world, i, c, m)) {
                stowed++;
                break;
            }
        }
    }
    return stowed;
}

/** Take fighter `i` into bay `bay` of ship `c`, if the whole of it is inside, slow enough, with a place free. Says whether it went. */
function takenIn(ships: Ships, world: World, i: number, c: number, bay: number): boolean {
    const bodies = world.bodies;
    if (c === NO_TARGET || ships.alive[c] === 0) return false;
    const host = ships.designs[c]!;
    if (host.modules[bay]?.spec.kind !== "fighterBay") return false;
    const b = bodies.indexOf(ships.bodyIds[i]!);
    const cb = bodies.indexOf(ships.bodyIds[c]!);
    if (b < 0 || cb < 0 || b === cb || ships.isParked(i) || !alone(ships, i, b)) return false;
    if (ships.damage.isProtected(b) || ships.damage.isProtected(cb) || shipSupply.threatened(ships, bodies, i, cb, true)) return false;
    if (bayRoom(ships, bodies, c, bay, footprintOf(ships.blueprint(i))) <= 0) return false;
    // The whole of it inside the bay's walls.
    const inside = insideOf(bodies, cb, host, bay);
    if (!concealed(bodies, b, footprintOf(ships.hullDesign[b]!), inside)) return false;
    if (length(bodies.vx[b]! - inside.vx, bodies.vy[b]! - inside.vy) > BAY_SPEED) return false;
    take(ships, world, c, cb, i, b, launchIndex(ships, c, bay));
    return true;
}

/**
 * Whether fighter `i` is alone on body `b`: every module of it its own, so
 * nothing welded to it, gripped by it or riding with it is taken in with it.
 */
function alone(ships: Ships, i: number, b: number): boolean {
    if (ships.mooredClaw[i]! >= 0) return false;
    const hull = ships.hullDesign[b]!;
    for (let m = 0; m < hull.modules.length; m++) if (!ships.ownsAt(i, b, m)) return false;
    return true;
}

/**
 * Stow fighter `i`, on body `b`, in bay `l` of carrier `c` on body `cb`. What
 * of it is whole and in place is kept, hurt and unfitted as it is; a shell
 * part built, or a module spent, is not, and goes as discarded, as does
 * anything it held there.
 */
function take(ships: Ships, world: World, c: number, cb: number, i: number, b: number, l: number): void {
    const bodies = world.bodies;
    const design = ships.launched[i] ?? ships.designs[i]!;
    const hull = ships.hullDesign[b]!;
    const at = shipRebuild.rebuildFor(ships, i, ships.designs[i]!).at;
    shipBreakup.settleShed(ships, bodies);
    const n = design.modules.length;
    const record: Stowed = {
        bay: l,
        design,
        serial: ships.serialOf(i),
        name: ships.names[i]!,
        override: ships.overrides[i],
        fuel: new Float64Array(n),
        metal: new Float64Array(n),
        charge: new Float64Array(n),
        loaded: new Float64Array(n),
        built: new Float64Array(n),
        hurt: new Float64Array(n),
        unbuilt: new Float64Array(n),
        work: 0,
        owedFrom: 0,
        stalled: false,
        was: i,
        origin: ships.bayOrigin[i]!,
        originBay: ships.bayOriginBay[i]!,
        building: false,
    };
    ships.stowedAboard[i] = c;
    for (let k = 0; k < n; k++) {
        const m = at[k] ?? -1;
        if (m < 0 || hull.modules[m]!.shell !== undefined || ships.damage.spent(b, m)) continue;
        record.built[k] = wholeOf(design, k);
        record.hurt[k] = ships.damage.absorbedAt(b, m);
        record.unbuilt[k] = ships.damage.unbuiltAt(b, m);
        record.fuel[k] = ships.fuel.held(b, m);
        record.metal[k] = ships.metal.held(b, m);
        record.charge[k] = ships.power.held(b, m);
        record.loaded[k] = ships.metal.loadedAt(b, m);
    }
    record.work = owed(record);
    record.owedFrom = record.work;

    // About the carrier's middle, which stays put: what each brought, less what
    // was not kept, which goes as discarded at the hull's speed.
    const mc = bodies.mass[cb]!;
    const mf = bodies.mass[b]!;
    const rx = bodies.x[b]! - bodies.x[cb]!;
    const ry = bodies.y[b]! - bodies.y[cb]!;
    const together = bodies.inertia[cb]! + bodies.inertia[b]! + mf * (rx * rx + ry * ry);
    const vx = (mc * bodies.vx[cb]! + mf * bodies.vx[b]!) / (mc + mf);
    const vy = (mc * bodies.vy[cb]! + mf * bodies.vy[b]!) / (mc + mf);
    const spin =
        bodies.inertia[cb]! * bodies.angularVel[cb]! +
        bodies.inertia[b]! * bodies.angularVel[b]! +
        mf * (rx * (bodies.vy[b]! - vy) - ry * (bodies.vx[b]! - vx));
    (ships.stowed[c] ??= []).push(record);
    ships.anyStowed = true;
    if (mc > 0) {
        bodies.vx[cb] = vx;
        bodies.vy[cb] = vy;
        bodies.angularVel[cb] = spin / together;
        shipBreakup.settleMass(ships, bodies, cb);
        shipBreakup.discardFrom(ships, bodies, cb, mc + mf, together);
        bodies.angularVel[cb] = spin / bodies.inertia[cb]!;
    }

    ships.damage.forget(b);
    ships.fuel.forget(b);
    ships.metal.forget(b);
    ships.power.forget(b);
    ships.robots.forget(b);
    ships.clawTubes.forget(b);
    ships.shipByBody[b] = -1;
    ships.remove(i);
    world.destroy(ships.bodyIds[i]!);
}

/**
 * What every fighter stowed on body `b` weighs, kg, and its moment of inertia
 * about the body's middle, kg·m², each at its bay: for `settleMass`. A carrier
 * gone counts until its bays are next worked, which discards them.
 */
export function stowedOn(ships: Ships, bodies: Bodies, b: number, out: { mass: number; inertia: number }): void {
    out.mass = 0;
    out.inertia = 0;
    if (!ships.anyStowed) return;
    const design = ships.hullDesign[b];
    if (design === null || design === undefined) return;
    for (let c = 0; c < ships.stowed.length; c++) {
        const stowed = ships.stowed[c];
        if (stowed === null || stowed === undefined || stowed.length === 0) continue;
        if (bodies.indexOf(ships.bodyIds[c]!) !== b) continue;
        const at = ships.alive[c] === 1 ? shipRebuild.rebuildFor(ships, c, ships.designs[c]!).at : null;
        for (const record of stowed) {
            const kg = stowedMass(record);
            const m = at === null ? -1 : (at[record.bay] ?? -1);
            const module = m >= 0 ? design.modules[m] : undefined;
            const r2 = module === undefined ? 0 : module.x * module.x + module.y * module.y;
            out.mass += kg;
            out.inertia += kg * r2;
        }
    }
}

/**
 * Work every ship's fighter bays, for this step: a bay no longer working, or
 * whose carrier is gone, loses what it holds; one working mends and fills the
 * one of its fighters nearest ready, and lets out one that is ready and has a
 * fight to go to, while nothing under control is in its doorway.
 */
export function tendBays(ships: Ships, world: World): void {
    const bodies = world.bodies;
    carryOut(ships, bodies, world);
    swingDoors(ships, world);
    for (let c = 0; c < ships.stowed.length; c++) {
        // A bay with nothing in it may still have one to build.
        const none = ships.stowed[c] === null || ships.stowed[c]!.length === 0;
        if (none && (ships.alive[c] === 0 || !keepsAny(ships, c))) continue;
        const stowed = (ships.stowed[c] ??= []);
        const cb = bodies.indexOf(ships.bodyIds[c]!);
        if (ships.alive[c] === 0 || cb < 0) {
            lose(ships, bodies, cb, stowed, null);
            continue;
        }
        const design = ships.designs[c]!;
        const at = shipRebuild.rebuildFor(ships, c, design).at;
        // A bay gone, or one that can no longer hold them, loses what it holds.
        lose(ships, bodies, cb, stowed, (record) => {
            const m = at[record.bay] ?? -1;
            return m >= 0 && ships.ownsAt(c, cb, m) && ships.left(c, cb, m, DamageEffect.Grip) > 0;
        });
        if (ships.damage.isProtected(cb) || !ships.hasControl(c)) continue;
        // Each bay works on one at a time, and lets one out at a time.
        for (let m = 0; m < design.modules.length; m++) {
            if (design.modules[m]!.spec.kind !== "fighterBay") continue;
            const l = at.indexOf(m);
            if (l < 0) continue;
            work(ships, world, c, cb, m, l);
        }
    }
}

/**
 * Ship `f` no longer being carried out of its carrier's bay: clear of the
 * door, or gone. Its bay's next launch waits from now (`bayReadyAt`), for the
 * catapult to charge up again and the next craft to be brought onto it.
 */
function cleared(ships: Ships, f: number, world: World): void {
    ships.leavingBay[f] = -1;
    const c = ships.home[f]!;
    const l = ships.leavingIndex[f]!;
    if (c < 0 || l < 0) return;
    (ships.bayReadyAt[c] ??= [])[l] = world.tick + ships.leavingWait[f]! / world.dt;
    (ships.bayWaitFrom[c] ??= [])[l] = world.tick;
    ships.leavingIndex[f] = -1;
}

/**
 * Carry each fighter a bay is letting out through its door: moving as the bay
 * does where it is, its catapult speeding it out (`ships.leavingPush`) to
 * its launch speed (`ships.leavingSpeed`), the push given back to the carrier,
 * and turning as the carrier turns, until the whole of it is past the door.
 * Its engines are off while it drifts clear, so without this a carrier
 * accelerating or turning would knock it about its bay's walls.
 */
function carryOut(ships: Ships, bodies: Bodies, world: World): void {
    const dt = world.dt;
    for (let f = 0; f < ships.leavingBay.length; f++) {
        const m = ships.leavingBay[f]!;
        if (m < 0) continue;
        const c = ships.home[f]!;
        const b = ships.alive[f] === 1 ? bodies.indexOf(ships.bodyIds[f]!) : -1;
        const cb = c >= 0 && ships.alive[c] === 1 ? bodies.indexOf(ships.bodyIds[c]!) : -1;
        const hull = cb >= 0 ? ships.hullDesign[cb] : null;
        if (b < 0 || cb < 0 || b === cb || hull?.modules[m]?.spec.kind !== "fighterBay") {
            cleared(ships, f, world);
            continue;
        }
        const inside = insideOf(bodies, cb, hull, m);
        const ux = cos(inside.angle);
        const uy = sin(inside.angle);
        // How far in its furthest-in corner is, from the middle of the bay along the way out.
        const box = footprintOf(ships.hullDesign[b]!);
        const c0 = cos(bodies.angle[b]!);
        const s0 = sin(bodies.angle[b]!);
        let back = Infinity;
        for (let k = 0; k < 4; k++) {
            const x = k < 2 ? box.minX : box.maxX;
            const y = k % 2 === 0 ? box.minY : box.maxY;
            back = min(back, (bodies.x[b]! + x * c0 - y * s0 - inside.x) * ux + (bodies.y[b]! + x * s0 + y * c0 - inside.y) * uy);
        }
        // Clear of the module, its door's thickness past the inside, not only through the door: short of that it
        // overlaps its carrier, and would take itself for having fallen against it.
        if (back >= inside.halfDepth + bayDoor(hull.modules[m]!.spec)) {
            cleared(ships, f, world);
            continue;
        }
        const rx = bodies.x[b]! - bodies.x[cb]!;
        const ry = bodies.y[b]! - bodies.y[cb]!;
        const spin = bodies.angularVel[cb]!;
        const vx = bodies.vx[cb]! - spin * ry;
        const vy = bodies.vy[cb]! + spin * rx;
        const was = max(0, (bodies.vx[b]! - vx) * ux + (bodies.vy[b]! - vy) * uy);
        const now = min(ships.leavingSpeed[f]!, was + ships.leavingPush[f]! * dt);
        bodies.vx[b] = vx + ux * now;
        bodies.vy[b] = vy + uy * now;
        bodies.angularVel[b] = spin;
        // The catapult's push, given back to the carrier.
        const share = bodies.mass[b]! / movable(bodies.mass[cb]!);
        bodies.vx[cb] = bodies.vx[cb]! - share * ux * max(0, now - was);
        bodies.vy[cb] = bodies.vy[cb]! - share * uy * max(0, now - was);
    }
}

/** How far out from its door a fighter making for a bay asks for the door open, in standoffs: in time for it to be open when it gets there. */
const DOOR_CALL_STANDOFFS = 3;

/** Ask for door `m` of carrier `c` open this step. */
function callDoor(ships: Ships, c: number, m: number, tick: number): void {
    (ships.bayDoorCalls[c] ??= [])[m] = tick;
}

/** How far open door `m` of carrier `c` is, 0 shut to 1 open. */
export function doorOpen(ships: Ships, c: number, m: number): number {
    return ships.bayDoors[c]?.[m] ?? 0;
}

/**
 * Open or close every fighter bay door a step's worth (`bayDoorTime`): open
 * while a fighter is coming or going through it, a bay letting one out having
 * asked already (`launch`), and shut otherwise. A fighter of the carrier's
 * making for a bay asks once it is near, and one let out keeps it open until
 * it has drifted clear, or the leaves would swing shut on it.
 */
function swingDoors(ships: Ships, world: World): void {
    const bodies = world.bodies;
    const tick = world.tick;
    for (let f = 0; f < ships.alive.length; f++) {
        if (ships.alive[f] !== 1) continue;
        if (ships.leavingBay[f]! >= 0 && ships.home[f]! >= 0) {
            ships.leftThrough[f] = ships.leavingBay[f]!;
            callDoor(ships, ships.home[f]!, ships.leavingBay[f]!, tick);
            continue;
        }
        // Still drifting clear of its carrier, so the leaves would swing shut on it.
        if (ships.leftThrough[f]! >= 0) {
            if (ships.clearing[f] === ships.home[f] && ships.home[f]! >= 0) {
                callDoor(ships, ships.home[f]!, ships.leftThrough[f]!, tick);
                continue;
            }
            ships.leftThrough[f] = -1;
        }
        const t = ships.salvaging[f]!;
        const bay = ships.landingPad[f]!;
        if (t < 0 || bay < 0 || ships.alive[t] !== 1) continue;
        const host = ships.designs[t]!;
        if (host.modules[bay]?.spec.kind !== "fighterBay") continue;
        const b = bodies.indexOf(ships.bodyIds[f]!);
        const tb = bodies.indexOf(ships.bodyIds[t]!);
        if (b < 0 || tb < 0) continue;
        const inside = insideOf(bodies, tb, host, bay);
        const standoff = bayStandoff(bodies.radius[b]!);
        const dx = bodies.x[b]! - (inside.x + cos(inside.angle) * inside.halfDepth);
        const dy = bodies.y[b]! - (inside.y + sin(inside.angle) * inside.halfDepth);
        const reach = DOOR_CALL_STANDOFFS * standoff;
        if (dx * dx + dy * dy <= reach * reach) callDoor(ships, t, bay, tick);
    }
    for (let c = 0; c < ships.bayDoorCalls.length; c++) {
        const calls = ships.bayDoorCalls[c];
        if (calls === null || calls === undefined) continue;
        // A carrier gone takes its doors with it.
        if (ships.alive[c] !== 1 || ships.designs[c] === null || ships.designs[c] === undefined) {
            ships.bayDoorCalls[c] = null;
            ships.bayDoors[c] = null;
            continue;
        }
        const doors = (ships.bayDoors[c] ??= []);
        const modules = ships.designs[c]!.modules;
        let busy = false;
        for (let m = 0; m < calls.length; m++) {
            if (calls[m] === undefined) continue;
            const spec = modules[m]?.spec;
            if (spec?.kind !== "fighterBay") {
                doors[m] = 0;
                continue;
            }
            // Asked for this step or the last, as a bay letting one out asks after this is stepped.
            const wanted = calls[m]! >= tick - 1;
            const step = world.dt / max(bayDoorTime(spec), world.dt);
            const was = doors[m] ?? 0;
            doors[m] = wanted ? min(1, was + step) : max(0, was - step);
            if (doors[m]! > 0 || wanted) busy = true;
        }
        // Every door shut and none asked for: nothing more to step.
        if (!busy) {
            ships.bayDoorCalls[c] = null;
            ships.bayDoors[c] = null;
        }
    }
}

/** Drop every record of `stowed` that `kept` does not keep, or all of them, discarding their mass from body `cb` if it is still there. */
function lose(ships: Ships, bodies: Bodies, cb: number, stowed: Stowed[], kept: ((record: Stowed) => boolean) | null): void {
    let lost = false;
    for (let k = stowed.length - 1; k >= 0; k--) {
        if (kept !== null && kept(stowed[k]!)) continue;
        forget(ships, stowed[k]!);
        stowed.splice(k, 1);
        lost = true;
    }
    if (!lost || cb < 0) return;
    const mass = bodies.mass[cb]!;
    const inertia = bodies.inertia[cb]!;
    shipBreakup.settleMass(ships, bodies, cb);
    shipBreakup.discardFrom(ships, bodies, cb, mass, inertia);
}

/**
 * Bay `m` of carrier `c`, launch index `l`: mend and fill the fighter in it
 * nearest ready, and let out one that is ready: whole, or as whole as the
 * carrier can pay to make it, and loaded.
 */
function work(ships: Ships, world: World, c: number, cb: number, m: number, l: number): void {
    const bodies = world.bodies;
    const stowed = ships.stowed[c]!;
    let next: Stowed | null = null;
    let leaving: Stowed | null = null;
    for (const record of stowed) {
        if (record.bay !== l) continue;
        if (record.work <= 0) record.building = false;
        const loaded = isLoaded(ships, c, cb, m, record);
        // Left part mended for want of metal only once it can fly: built, with a core and an engine there.
        const mended = record.work <= 0 || (record.stalled && !record.building && flies(record));
        if (mended && loaded && leaving === null && wantsOut(ships, bodies, c, cb, record)) leaving = record;
        if (record.work <= 0 && loaded) continue;
        if (next === null || nearer(record, next)) next = record;
    }
    if (leaving !== null && launch(ships, world, c, cb, m, l, leaving)) return;
    if (next === null) next = start(ships, c, cb, m, l);
    if (next === null) return;
    const spec = ships.designs[c]!.modules[m]!.spec;
    const working = ships.left(c, cb, m, DamageEffect.Grip);
    if (next.work > 0) mend(ships, bodies, cb, m, next, BAY_WORK_PER_VOLUME * workshopAt(ships, c, l, m) * working * world.dt);
    // Filled once whole, or while there is nothing to mend it with.
    if (next.work <= 0 || next.stalled) fill(ships, bodies, cb, m, next, spec, working * world.dt);
}

/** Whether `a` is nearer ready than `b`: less work owed, then less to fill. */
function nearer(a: Stowed, b: Stowed): boolean {
    if (a.work !== b.work) return a.work < b.work;
    return stowedMass(a) > stowedMass(b);
}

/**
 * Put up to `joules` of the bay's work into `record`, module by module in
 * mending order: its damage undone, then its fittings put in, then a module
 * it lacks built. Paid for as a pad's mending is, from the bay's piece of
 * hull: `REPAIR_ENERGY_PER_JOULE` of charge for every joule of work, and the
 * metal it puts back with `REPAIR_WASTE` more, which is discarded.
 */
function mend(ships: Ships, bodies: Bodies, cb: number, m: number, record: Stowed, joules: number): void {
    // A joule of work puts back no more than a kilogram's worth of damage (`DAMAGE_ENERGY_PER_KG`).
    let metal = shipSupply.allowed(ships, Resource.Metal, cb, m, Claim.Pads, ((1 + REPAIR_WASTE) * joules) / DAMAGE_ENERGY_PER_KG);
    let charge = shipSupply.allowed(ships, Resource.Charge, cb, m, Claim.Pads, joules * REPAIR_ENERGY_PER_JOULE);
    metal = min(metal, ships.metal.pieceHeld(cb, m));
    charge = min(charge, ships.power.pieceHeld(cb, m));
    let left = min(joules, charge / REPAIR_ENERGY_PER_JOULE);
    let usedMetal = 0;
    let usedWork = 0;
    const design = record.design;
    const order = mendOrder(design);
    for (let k = 0; k < order.length && left > 0; k++) {
        const l = order[k]!;
        const stats = design.modules[l]!.stats;
        const whole = wholeOf(design, l);
        if (!there(record, l)) {
            // Built a kilogram at a time, as robots build.
            const bw = buildWork(stats);
            let kg = min(whole - record.built[l]!, left / bw);
            kg = min(kg, (metal - usedMetal) / (1 + REPAIR_WASTE));
            if (!(kg > 0)) break;
            record.built[l] = whole - record.built[l]! - kg < 1e-9 ? whole : record.built[l]! + kg;
            usedMetal += kg * (1 + REPAIR_WASTE);
            usedWork += kg * bw;
            left -= kg * bw;
            continue;
        }
        if (record.hurt[l]! > 0) {
            const rw = repairWork(stats);
            const cap = stats.hitPoints * DAMAGE_ENERGY_PER_KG;
            const a = record.hurt[l]!;
            let x = min(a, left / rw);
            let kg = (shedShare(a, cap) - shedShare(a - x, cap)) * whole;
            const room = (metal - usedMetal) / (1 + REPAIR_WASTE);
            if (kg > room) {
                x *= room / kg;
                kg = (shedShare(a, cap) - shedShare(a - x, cap)) * whole;
            }
            if (!(x > 0)) break;
            record.hurt[l] = a - x < 1e-9 ? 0 : a - x;
            usedMetal += kg * (1 + REPAIR_WASTE);
            usedWork += x * rw;
            left -= x * rw;
            if (record.hurt[l]! > 0) break;
        }
        if (record.unbuilt[l]! > 0 && left > 0) {
            const bw = buildWork(stats);
            let kg = min(record.unbuilt[l]!, left / bw);
            kg = min(kg, (metal - usedMetal) / (1 + REPAIR_WASTE));
            if (!(kg > 0)) break;
            record.unbuilt[l] = record.unbuilt[l]! - kg < 1e-9 ? 0 : record.unbuilt[l]! - kg;
            usedMetal += kg * (1 + REPAIR_WASTE);
            usedWork += kg * bw;
            left -= kg * bw;
        }
    }
    record.stalled = !(usedWork > 0);
    if (record.stalled) return;
    const mass = bodies.mass[cb]!;
    const inertia = bodies.inertia[cb]!;
    shipSupply.took(ships, Resource.Metal, cb, m, Claim.Pads, ships.metal.drain(cb, m, usedMetal));
    shipSupply.took(ships, Resource.Charge, cb, m, Claim.Pads, ships.power.drain(cb, m, usedWork * REPAIR_ENERGY_PER_JOULE));
    record.work = owed(record);
    // What did not waste went into the fighter; the waste is discarded.
    shipBreakup.settleMass(ships, bodies, cb);
    shipBreakup.discardFrom(ships, bodies, cb, mass, inertia);
}

/** Fill `record` with fuel and metal at bay `spec`'s pump, and charge at its cabling, from what the carrier can spare, for `dt` of working. */
function fill(ships: Ships, bodies: Bodies, cb: number, m: number, record: Stowed, spec: ModuleSpec, dt: number): void {
    const pump = ships.hullDesign[cb]!.modules[m]!.stats.pumpRate * dt;
    const moved =
        pour(ships, Resource.Fuel, ships.fuel, cb, m, record, record.fuel, "fuel", pump) +
        pour(ships, Resource.Metal, ships.metal, cb, m, record, record.metal, "metal", pump);
    pour(ships, Resource.Charge, ships.power, cb, m, record, record.charge, "charge", DOCK_POWER_PER_METRE * spec.width * dt);
    if (moved > 0) shipBreakup.settleMass(ships, bodies, cb);
}

/** Up to `most` of resource `r` from the bay's piece of hull into `into`, each module of `record` that is there to what it holds; how much. */
function pour(
    ships: Ships,
    r: Resource,
    store: Store,
    cb: number,
    m: number,
    record: Stowed,
    into: Float64Array,
    what: "fuel" | "metal" | "charge",
    most: number,
): number {
    const design = record.design;
    let room = 0;
    for (let k = 0; k < into.length; k++) if (there(record, k)) room += max(0, design.modules[k]!.stats[what] - into[k]!);
    const want = min(most, room);
    if (!(want > 0)) return 0;
    const taken = store.drain(cb, m, min(want, shipSupply.allowed(ships, r, cb, m, Claim.Pads, want)));
    shipSupply.took(ships, r, cb, m, Claim.Pads, taken);
    let left = taken;
    for (let k = 0; k < into.length && left > 0; k++) {
        if (!there(record, k)) continue;
        const put = min(left, max(0, design.modules[k]!.stats[what] - into[k]!));
        into[k] = into[k]! + put;
        left -= put;
    }
    return taken;
}

/**
 * Whether `record` holds what its doctrine leaves with, in the modules it has,
 * or all the carrier can spare of what it lacks and the carrier is not getting more.
 */
function isLoaded(ships: Ships, c: number, cb: number, m: number, record: Stowed): boolean {
    const approach = overriddenDoctrine(record.design.doctrine, record.override).approach;
    const coming = ships.isMoored(c);
    const fuel =
        lacks(record, record.fuel, "fuel", approach.launchFuel) &&
        (coming || ships.fuel.pieceHeld(cb, m) > shipSupply.fuelReserve(ships, cb, m));
    const metal =
        lacks(record, record.metal, "metal", approach.launchMetal) &&
        (coming || ships.metal.pieceHeld(cb, m) > shipSupply.metalReserve(ships, cb, m));
    const charge =
        lacks(record, record.charge, "charge", approach.launchCharge) &&
        (coming || ships.power.pieceHeld(cb, m) > shipSupply.chargeReserve(ships, cb, m));
    return !fuel && !metal && !charge;
}

/**
 * The ships carrier `c`'s bays are moving, on body `cb`, as its view shows
 * them (`ShipView.bayPulse`), into `out`, emptied first: for each, the bay's
 * module, how far along the bay's facing from the module's middle the ship
 * reaches back and forward, metres, 1 if the bay is pushing it out (its
 * catapult, `carryOut`) or -1 pulling it in (its field), and how hard, 0 to 1.
 */
export function bayPulses(ships: Ships, bodies: Bodies, c: number, cb: number, out: number[]): void {
    out.length = 0;
    const hull = ships.hullDesign[cb]!;
    for (let f = 0; f < ships.alive.length; f++) {
        if (ships.alive[f] === 0 || f === c) continue;
        let m = -1;
        let way = 0;
        let strength = 0;
        if (ships.leavingBay[f]! >= 0 && ships.home[f] === c) {
            m = ships.leavingBay[f]!;
            way = 1;
            strength = 1;
        } else if (ships.padHeld[f] === 1 && ships.salvaging[f] === c && hull.modules[ships.landingPad[f]!]?.spec.kind === "fighterBay") {
            m = ships.landingPad[f]!;
            way = -1;
            strength = ships.padPush[f]!;
        }
        if (m < 0 || hull.modules[m]?.spec.kind !== "fighterBay") continue;
        const b = bodies.indexOf(ships.bodyIds[f]!);
        if (b < 0 || b === cb) continue;
        const place = modulePlace(bodies, cb, hull, m, PLACE_BAY);
        const ux = cos(place.angle);
        const uy = sin(place.angle);
        const box = footprintOf(ships.hullDesign[b]!);
        const c0 = cos(bodies.angle[b]!);
        const s0 = sin(bodies.angle[b]!);
        let back = Infinity;
        let front = -Infinity;
        for (let k = 0; k < 4; k++) {
            const x = k < 2 ? box.minX : box.maxX;
            const y = k % 2 === 0 ? box.minY : box.maxY;
            const along = (bodies.x[b]! + x * c0 - y * s0 - place.x) * ux + (bodies.y[b]! + x * s0 + y * c0 - place.y) * uy;
            back = min(back, along);
            front = max(front, along);
        }
        out.push(m, back, front, way, strength);
    }
}

/** What a craft in a bay is doing, as its carrier's view shows it (`ShipView.bayCraft`): ready to go out, being mended or filled, or being built. */
export const BAY_CRAFT_READY = 0;
export const BAY_CRAFT_SERVICING = 1;
export const BAY_CRAFT_BUILDING = 2;

/**
 * Carrier `c`'s stowed craft, on body `cb`, as its view shows them, into
 * `craft`, emptied first: for each, the module of its bay (`at`, by launch
 * index), what it is doing (`BAY_CRAFT_READY` and on), how far on that is, 0
 * to 1, and 1 if the bay could pay for none of its work the last time it
 * tried, else 0. Into `load`, by module, how far the wait for each bay's next
 * launch has run (`bayReadyAt`), 0 to 1, for a bay with a craft ready to go,
 * and 0 for any other.
 */
export function bayCraftView(
    ships: Ships,
    c: number,
    cb: number,
    at: ArrayLike<number>,
    tick: number,
    craft: number[],
    load: number[],
): void {
    craft.length = 0;
    for (const record of ships.stowed[c] ?? NONE) {
        const m = at[record.bay] ?? -1;
        if (m < 0) continue;
        const mended = record.work <= 0 || (record.stalled && !record.building && flies(record));
        const mending = record.owedFrom > 0 ? max(0, min(1, 1 - record.work / record.owedFrom)) : 1;
        let state = BAY_CRAFT_BUILDING;
        let progress = mending;
        if (!record.building) {
            const ready = mended && isLoaded(ships, c, cb, m, record);
            state = ready ? BAY_CRAFT_READY : BAY_CRAFT_SERVICING;
            progress = ready ? 1 : min(mending, filled(record));
        }
        craft.push(m, state, progress, record.stalled ? 1 : 0);
        if (state !== BAY_CRAFT_READY) continue;
        const readyAt = ships.bayReadyAt[c]?.[record.bay];
        const from = ships.bayWaitFrom[c]?.[record.bay];
        load[m] = readyAt === undefined || from === undefined || !(readyAt > from) ? 1 : max(0, min(1, (tick - from) / (readyAt - from)));
    }
}

/** How near `record` is to holding what it goes out with (`isLoaded`), 0 to 1: the least filled of its fuel, metal and charge. */
function filled(record: Stowed): number {
    const approach = overriddenDoctrine(record.design.doctrine, record.override).approach;
    return min(
        heldShare(record, record.fuel, "fuel", approach.launchFuel),
        heldShare(record, record.metal, "metal", approach.launchMetal),
        heldShare(record, record.charge, "charge", approach.launchCharge),
    );
}

/** How much of `share` of what the modules `record` has hold of `what` it holds, 0 to 1. */
function heldShare(record: Stowed, held: Float64Array, what: "fuel" | "metal" | "charge", share: number): number {
    let h = 0;
    let full = 0;
    for (let k = 0; k < held.length; k++) {
        if (!there(record, k)) continue;
        h += held[k]!;
        full += record.design.modules[k]!.stats[what];
    }
    return full > 0 && share > 0 ? min(1, h / (share * full)) : 1;
}

/** Whether `record` holds less than `share` of what the modules it has hold of `what`. */
function lacks(record: Stowed, held: Float64Array, what: "fuel" | "metal" | "charge", share: number): boolean {
    let h = 0;
    let full = 0;
    for (let k = 0; k < held.length; k++) {
        if (!there(record, k)) continue;
        h += held[k]!;
        full += record.design.modules[k]!.stats[what];
    }
    return full > h && h < share * full;
}

/** Whether `record` has a fight to go to: an enemy under control within its `sortieRange` of its reach of its carrier. A fighter that cannot fight never waits, nor does a ship that is not a fighter. */
function wantsOut(ships: Ships, bodies: Bodies, c: number, cb: number, record: Stowed): boolean {
    // A ship that is not a fighter goes about its business once it is ready, as one off a slipway does.
    if (!record.design.fighter) return true;
    const approach = overriddenDoctrine(record.design.doctrine, record.override).approach;
    const reach = shipSupply.reachOf(record.design.reach, approach);
    if (!(reach > 0)) return true;
    const range = approach.sortieRange * reach;
    for (let e = 0; e < ships.alive.length; e++) {
        if (ships.alive[e] === 0 || !ships.hostile(c, e) || ships.derelict[e] === 1 || !ships.hasControl(e)) continue;
        const eb = bodies.indexOf(ships.bodyIds[e]!);
        if (eb < 0) continue;
        if (length(bodies.x[eb]! - bodies.x[cb]!, bodies.y[eb]! - bodies.y[cb]!) <= range) return true;
    }
    return false;
}

/**
 * Let `record` out of bay `m` of carrier `c`, launch index `l`: spawned at the
 * back of its catapult's runway, nose to the door if it fits that way, and
 * carried out (`carryOut`), as whole as it is, once the bay's piece of hull
 * can pay its catapult's charge (`catapultCharge`), its damage
 * and missing fittings carried, and holding what it held stowed. One lacking
 * modules comes out without them, built towards its whole design. Not while a
 * ship under control, with engines to move off with, is where it would be;
 * wreckage there does not stop it. Says whether it went.
 */
function launch(ships: Ships, world: World, c: number, cb: number, m: number, l: number, record: Stowed): boolean {
    const bodies = world.bodies;
    const design = record.design;
    const box = footprintOf(design);
    const hull = ships.hullDesign[cb]!;
    const inside = insideOf(bodies, cb, hull, m);
    // Ready and wanting out: the door held open for it, between launches too, and out once it is open.
    callDoor(ships, c, m, world.tick);
    if (doorBlocked(ships, bodies, c, cb, inside, box)) return false;
    const kept: number[] = [];
    for (let k = 0; k < design.modules.length; k++) if (there(record, k)) kept.push(k);
    if (kept.length === 0) return false;
    const out = kept.length === design.modules.length ? design : subDesign(design, kept);
    const spec = hull.modules[m]!.spec;
    const layout = layoutAt(ships, c, l, spec, box);
    // Nose first out of the door where it fits that way, else across it; its outline, not its centre of mass, at the runway's back.
    const noseOut = bayNoseOut(box, spec);
    const angle = noseOut ? inside.angle : inside.angle + HALF_PI;
    const long = noseOut ? box.maxX - box.minX : box.maxY - box.minY;
    const runway = min(inside.halfDepth * 2 - BAY_CLEARANCE, max(long, layout?.runway ?? long));
    const along = max(-inside.halfDepth + long / 2, inside.halfDepth - runway + long / 2);
    // Pushed from the runway's back until its middle is at the door, paid for from the bay's piece of hull.
    const kg = stowedMass(record);
    const force = layout?.force ?? CATAPULT_PRESSURE * long * (noseOut ? box.maxY - box.minY : box.maxX - box.minX);
    const speed = catapultSpeed(force, runway - long / 2, kg);
    const charge = catapultCharge(kg, speed);
    if (world.tick < (ships.bayReadyAt[c]?.[l] ?? -Infinity)) return false;
    if (min(shipSupply.allowed(ships, Resource.Charge, cb, m, Claim.Pads, charge), ships.power.pieceHeld(cb, m)) < charge) return false;
    if (doorOpen(ships, c, m) < 1) return false;
    // The next waits for this one to clear the door (`cleared`), and then for the catapult to charge up again and to be
    // brought onto it at the pace of the fighter the bay was built round.
    const built = builtFor(ships, c, l);
    const rail = layout ?? bayLayout(box, spec);
    const wait = max(bayHandling(built === null ? box : footprintOf(built), spec), rail === null ? 0 : catapultRecharge(rail, charge));
    (ships.bayReadyAt[c] ??= [])[l] = Infinity;
    (ships.bayWaitFrom[c] ??= [])[l] = world.tick;
    const bx = (box.minX + box.maxX) / 2;
    const by = (box.minY + box.maxY) / 2;
    const c0 = cos(angle);
    const s0 = sin(angle);
    const ux = cos(inside.angle);
    const uy = sin(inside.angle);
    // Placed by its whole design's origin, so a part one sits where it would in the whole.
    const ox = out.centreOfMassX - design.centreOfMassX - bx;
    const oy = out.centreOfMassY - design.centreOfMassY - by;
    const x = inside.x + ux * along + (ox * c0 - oy * s0);
    const y = inside.y + uy * along + (ox * s0 + oy * c0);
    shipSupply.took(ships, Resource.Charge, cb, m, Claim.Pads, ships.power.drain(cb, m, charge));
    const stowed = ships.stowed[c]!;
    stowed.splice(stowed.indexOf(record), 1);
    shipBreakup.settleMass(ships, bodies, cb);
    const f = ships.spawn(world, {
        design: out,
        x,
        y,
        angle,
        vx: inside.vx,
        vy: inside.vy,
        angularVel: bodies.angularVel[cb]!,
        team: ships.team[c]!,
        serial: record.serial,
        ...(record.name === "" ? {} : { name: record.name }),
        madeInBattle: true,
    });
    const fb = bodies.indexOf(ships.bodyIds[f]!);
    const hurt = kept.map((l) => record.hurt[l]!);
    const unbuilt = kept.map((l) => record.unbuilt[l]!);
    // As it went in, less what was mended and with what was filled.
    ships.damage.register(fb, out, hurt, undefined, unbuilt);
    ships.fuel.register(
        fb,
        out,
        kept.map((l) => record.fuel[l]!),
    );
    ships.metal.register(
        fb,
        out,
        kept.map((l) => record.metal[l]!),
        kept.map((l) => record.loaded[l]!),
    );
    ships.power.register(
        fb,
        out,
        kept.map((l) => record.charge[l]!),
    );
    shipBreakup.settleMass(ships, bodies, fb);
    if (out !== design) {
        ships.launched[f] = design;
        shipBuild.buildsFor(ships, f, design);
    }
    if (record.override !== undefined) {
        ships.overrides[f] = record.override;
        ships.doctrines[f] = overriddenDoctrine(design.doctrine, record.override);
    }
    ships.home[f] = c;
    ships.holdingFire[f] = ships.holdingFire[c]!;
    ships.partedAt[f] = world.tick;
    // Drifting out, its engines off while they would burn the carrier, as off a slipway.
    ships.clearing[f] = c;
    ships.clearingSince[f] = world.tick;
    ships.leavingBay[f] = m;
    ships.leavingIndex[f] = l;
    ships.leavingWait[f] = wait;
    ships.leavingSpeed[f] = speed;
    ships.leavingPush[f] = kg > 0 ? force / kg : 0;
    ships.landedReach[f] = shipSupply.fightReach(ships, f);
    ships.bayOrigin[f] = record.origin;
    ships.bayOriginBay[f] = record.originBay;
    if (record.was >= 0) {
        ships.successor[record.was] = f;
        ships.stowedAboard[record.was] = -1;
    }
    return true;
}

/**
 * Whether a ship under control, with engines, other than carrier `c` and what
 * is parked on it, reaches into bay `inside` or the way out of it for a
 * fighter of footprint `box`.
 */
function doorBlocked(ships: Ships, bodies: Bodies, c: number, cb: number, inside: Inside, box: Footprint): boolean {
    const out = max(box.maxX - box.minX, box.maxY - box.minY);
    // From the back wall to as far past the door as it is long.
    const halfAlong = inside.halfDepth + out / 2;
    const ux = cos(inside.angle);
    const uy = sin(inside.angle);
    const cx = inside.x + ux * (out / 2);
    const cy = inside.y + uy * (out / 2);
    for (let o = 0; o < bodies.count; o++) {
        if (o === cb) continue;
        const ship = ships.shipByBody[o];
        if (ship === undefined || ship < 0 || ship === c || ships.parkedOn[ship] === c) continue;
        // One it let out still drifting clear, whose engines would light on the next as it came out.
        if (ships.clearing[ship] === c) return true;
        if (!ships.hasControl(ship) || ships.hasNoEngines(ship)) continue;
        const dx = bodies.x[o]! - cx;
        const dy = bodies.y[o]! - cy;
        const along = max(0, abs(dx * ux + dy * uy) - halfAlong);
        const across = max(0, abs(-dx * uy + dy * ux) - inside.halfAcross);
        const r = bodies.radius[o]!;
        if (along * along + across * across < r * r) return true;
    }
    return false;
}

/** Whether a fighter of `design`, flown by `override`, can fight: a gun, an engine fired as a weapon, or engines and a doctrine that rams. */
function fights(design: ShipDesign, override: DoctrineOverride | undefined): boolean {
    if (design.turrets.length > 0 || design.weaponEngines.length > 0) return true;
    return overriddenDoctrine(design.doctrine, override).approach.ramRadii > 0 && design.engines.length > 0;
}

/** Whether ship `i` has a stowed fighter that can fight, for a battle's decision. */
export function holdsArmed(ships: Ships, i: number): boolean {
    for (const record of ships.stowed[i] ?? NONE) if (!record.building && fights(record.design, record.override)) return true;
    return false;
}

/** Whether ship `c` has a fighter bay that keeps any. */
function keepsAny(ships: Ships, c: number): boolean {
    for (const order of ships.launched[c]?.bays ?? NONE) if (order.keep > 0) return true;
    return false;
}

/** A record lost with its bay: the ship it was is gone for good. */
function forget(ships: Ships, record: Stowed): void {
    if (record.was >= 0) ships.stowedAboard[record.was] = -1;
}

/**
 * Start building a fighter in bay `m` of carrier `c`, launch index `l`, if it
 * keeps more than are in the fight and has room for one: a record with
 * nothing of it built, which the bay builds as it mends, and fills once whole.
 * Only one at a time, only under control, and only anchored if it builds only
 * anchored.
 */
function start(ships: Ships, c: number, cb: number, m: number, l: number): Stowed | null {
    const orders = ships.launched[c]?.bays ?? NONE;
    let k = 0;
    while (k < orders.length && orders[k]!.bay !== l) k++;
    const order = orders[k];
    if (order === undefined || !(order.keep > 0)) return null;
    for (const record of ships.stowed[c] ?? NONE) if (record.bay === l && record.building) return null;
    const design = ships.craftFor(c, l, order.design);
    if (bayRoom(ships, ships.bodyStore!, c, m, footprintOf(design)) <= 0) return null;
    if (fielded(ships, c, l) >= ships.keepFor(c, l, order.keep)) return null;
    if (!shipBuild.mayBuild(ships, c, cb, ships.launched[c]!.modules[l]!.spec)) return null;
    const record = fresh(ships, c, l, design, false);
    record.building = true;
    (ships.stowed[c] ??= []).push(record);
    ships.anyStowed = true;
    return record;
}

/** A record of `design` in bay `l` of carrier `c`, a new ship of its side: whole and full, or with nothing of it built yet. */
function fresh(ships: Ships, c: number, l: number, design: ShipDesign, whole: boolean): Stowed {
    const n = design.modules.length;
    const record: Stowed = {
        bay: l,
        design,
        serial: ships.nextSerial(ships.team[c]!),
        name: "",
        override: undefined,
        fuel: new Float64Array(n),
        metal: new Float64Array(n),
        charge: new Float64Array(n),
        loaded: new Float64Array(n),
        built: new Float64Array(n),
        hurt: new Float64Array(n),
        unbuilt: new Float64Array(n),
        work: 0,
        owedFrom: 0,
        stalled: false,
        was: -1,
        origin: c,
        originBay: l,
        building: false,
    };
    for (let k = 0; whole && k < n; k++) {
        const module = design.modules[k]!;
        record.built[k] = wholeOf(design, k);
        record.fuel[k] = module.stats.fuel * fillOf(module.spec);
        record.metal[k] = module.stats.metal;
        record.charge[k] = module.stats.charge;
    }
    record.work = owed(record);
    record.owedFrom = record.work;
    return record;
}

/**
 * How many of the fighters bay `l` of carrier `c` set out with or built are
 * still in the fight: stowed anywhere, or flying under control and not
 * mission killed, or aboard a friend.
 */
export function fielded(ships: Ships, c: number, l: number): number {
    let count = 0;
    for (let t = 0; t < ships.stowed.length; t++) {
        for (const record of ships.stowed[t] ?? NONE) if (record.origin === c && record.originBay === l) count++;
    }
    for (let f = 0; f < ships.alive.length; f++) {
        if (ships.alive[f] === 0 || ships.bayOrigin[f] !== c || ships.bayOriginBay[f] !== l || !ships.hasControl(f)) continue;
        if (!ships.isMissionKilled(f) || ships.parkedOn[f]! >= 0) count++;
    }
    return count;
}

/**
 * Set out ship `i` with the fighters its bays start with stowed
 * (`BayOrder.docked`), whole and full: those of `layout`, the design it was
 * spawned from, whose modules `at` maps to its own, -1 for one that another
 * ship docked port to port took.
 */
export function setOut(ships: Ships, world: World, i: number, layout: ShipDesign, at: (m: number) => number): void {
    const orders = layout.bays;
    if (orders === undefined) return;
    let any = false;
    for (const order of orders) {
        const m = at(order.bay);
        if (m < 0 || order.docked <= 0) continue;
        const l = launchIndex(ships, i, m);
        if (l < 0) continue;
        const design = ships.craftFor(i, l, order.design);
        for (let n = 0; n < order.docked; n++) (ships.stowed[i] ??= []).push(fresh(ships, i, l, design, true));
        any = true;
    }
    if (!any) return;
    ships.anyStowed = true;
    const b = world.bodies.indexOf(ships.bodyIds[i]!);
    if (b >= 0) shipBreakup.settleMass(ships, world.bodies, b);
}

/** Whether ship `i` could still put an armed fighter out of a bay that builds: under control, the bay working, and the metal for its core. */
export function canBuildArmed(ships: Ships, i: number): boolean {
    const orders = ships.launched[i]?.bays ?? NONE;
    if (orders.length === 0 || !ships.hasControl(i)) return false;
    const bodies = ships.bodyStore!;
    const b = bodies.indexOf(ships.bodyIds[i]!);
    if (b < 0) return false;
    const at = shipRebuild.rebuildFor(ships, i, ships.designs[i]!).at;
    for (const order of orders) {
        if (!(order.keep > 0)) continue;
        const design = ships.craftFor(i, order.bay, order.design);
        if (!fights(design, undefined)) continue;
        const m = at[order.bay] ?? -1;
        if (m < 0 || !(ships.left(i, b, m, DamageEffect.Grip) > 0)) continue;
        if (ships.metal.pieceHeld(b, m) >= wholeOf(design, design.cores[0] ?? 0) * (1 + REPAIR_WASTE)) return true;
    }
    return false;
}

/** The record of ship `i`, while it is stowed, or null. */
export function stowedRecord(ships: Ships, i: number): Stowed | null {
    const c = ships.stowedAboard[i] ?? -1;
    if (c < 0) return null;
    for (const record of ships.stowed[c] ?? NONE) if (record.was === i) return record;
    return null;
}

/** Whether a stowed record's fighter can fight: for a match, which counts it only while it could. */
export function recordFights(record: Stowed): boolean {
    return fights(record.design, record.override);
}
