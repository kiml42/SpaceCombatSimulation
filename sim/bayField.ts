import type { Bodies } from "./bodies.js";
import { bayInside, bayLayout, bayNoseOut, footprintOf, type BayLayout, type ShipDesign } from "./blueprint.js";
import { wellPull } from "./gravity.js";
import { abs, angleDelta, clamp, cos, length, min, PI, sin } from "./math.js";
import { Claim, Resource } from "./supply.js";
import { dockFree, modulePlace } from "./shipDocking.js";
import { bayDoor, bayWall, type ModuleSpec } from "./modules.js";
import * as shipSupply from "./shipSupply.js";
import * as shipFlight from "./shipFlight.js";
import { NO_TARGET, type Ships } from "./ships.js";

/**
 * A fighter bay's holding field: magnets over its inside and a short way out
 * of its open door, which take hold of a fighter coming in to land and draw
 * it in to where it is stowed, squared up to lie the way it fits, so the
 * fighter only has to get there, not settle there. It pushes and turns the
 * fighter as a damped spring, moving and turning with the bay, and pushes and
 * turns the carrier back as hard, so the pair's momentum is kept.
 *
 * The catapult is what moves fighters in a bay, so the field goes by it: it
 * pushes as hard as the catapult (`BayLayout.force`) and reaches out as far as
 * `BAY_FIELD_REACH` of its runway, strongest inside and fading to nothing at
 * the end of its reach. What it does costs the carrier charge, and less charge
 * holds less hard.
 */

/** How far out of its door a bay's field reaches, as a share of its catapult's runway. */
export const BAY_FIELD_REACH = 0.5;
/** What the field draws, joules per newton-second of push; turning it costs as a push at the bay's narrower half would. */
export const BAY_FIELD_POWER_PER_NEWTON = 50;
/** How quickly the field brings a fighter to where it should be, rad/s: a critically damped spring's. */
const FIELD_RATE = 1;

/**
 * Hold every fighter in or before the bay it is landing on, for this step:
 * its push and turn on the fighter and the carrier, into their bodies'
 * forces, and `bayHeld` for the pilot.
 */
export function holdInBays(ships: Ships, bodies: Bodies, dt: number): void {
    // Which fighters are within the fields of the bays they are landing in, and how near the middle.
    const near = ships.bayReach;
    for (let i = 0; i < ships.alive.length; i++) near[i] = ships.alive[i] === 0 || ships.isParked(i) ? Infinity : over(ships, bodies, i);
    for (let i = 0; i < ships.alive.length; i++) {
        const held = ships.bayHeld[i] === 1;
        ships.bayHeld[i] = 0;
        if (ships.alive[i] === 0 || ships.isParked(i)) continue;
        if (near[i] !== Infinity && first(ships, i, held) && hold(ships, bodies, i, dt)) ships.bayHeld[i] = 1;
    }
}

/**
 * Whether fighter `i` is the one its bay holds, of all within its field: the
 * one it already held, else the nearest its middle, else the first. A bay
 * holds one at a time, or it would pull two making for it into each other.
 */
function first(ships: Ships, i: number, held: boolean): boolean {
    const near = ships.bayReach;
    const c = ships.salvaging[i]!;
    const bay = ships.landingBay[i]!;
    for (let j = 0; j < ships.alive.length; j++) {
        if (j === i || near[j] === Infinity || ships.salvaging[j] !== c || ships.landingBay[j] !== bay) continue;
        const theirs = ships.bayHeld[j] === 1;
        if (theirs && !held) return false;
        if (theirs === held && (near[j]! < near[i]! || (near[j] === near[i] && j < i))) return false;
    }
    return true;
}

/** How far fighter `i` is from the middle of the bay it is landing in, if within its field and it may be held there, or `Infinity`. */
function over(ships: Ships, bodies: Bodies, i: number): number {
    const m = ships.landingBay[i]!;
    const c = ships.salvaging[i]!;
    if (m < 0 || c === NO_TARGET || ships.alive[c] === 0 || ships.committed[i] === 1 || !ships.designs[i]!.fighter) return Infinity;
    const b = bodies.indexOf(ships.bodyIds[i]!);
    const cb = bodies.indexOf(ships.bodyIds[c]!);
    if (b < 0 || cb < 0 || b === cb) return Infinity;
    if (ships.designs[c]!.modules[m]?.spec.kind !== "fighterBay") return Infinity;
    // Only through a door wide open, into a bay with room for it.
    if ((ships.bayDoors[c]?.[m] ?? 0) < 1 || !dockFree(ships, bodies, i, c, m)) return Infinity;
    const bay = bayFrame(ships, bodies, c, cb, m, i, BAY);
    const rx = bodies.x[b]! - bay.x;
    const ry = bodies.y[b]! - bay.y;
    const along = rx * bay.ux + ry * bay.uy;
    if (along < -bay.halfDepth || along > bay.halfDepth + bay.reach) return Infinity;
    if (abs(-rx * bay.uy + ry * bay.ux) > bay.halfAcross) return Infinity;
    return length(rx, ry);
}

/** A fighter bay's inside in the world, and its field's reach and strength: for `over` and `hold`. */
interface BayFrame {
    x: number;
    y: number;
    vx: number;
    vy: number;
    ux: number;
    uy: number;
    angle: number;
    halfDepth: number;
    halfAcross: number;
    reach: number;
    force: number;
}

const BAY: BayFrame = { x: 0, y: 0, vx: 0, vy: 0, ux: 0, uy: 0, angle: 0, halfDepth: 0, halfAcross: 0, reach: 0, force: 0 };

/** Bay `m` of carrier `c`, on body `cb`, laid out for fighter `i` where it names none, into `out` (`BayFrame`). */
function bayFrame(ships: Ships, bodies: Bodies, c: number, cb: number, m: number, i: number, out: BayFrame): BayFrame {
    const host = ships.designs[c]!;
    const spec = host.modules[m]!.spec;
    const place = modulePlace(bodies, cb, host, m);
    const inside = bayInside(spec);
    out.ux = cos(place.angle);
    out.uy = sin(place.angle);
    out.angle = place.angle;
    // Between its back wall and its door.
    const forward = (bayWall(spec) - bayDoor(spec)) / 2;
    out.x = place.x + out.ux * forward;
    out.y = place.y + out.uy * forward;
    const spin = bodies.angularVel[cb]!;
    out.vx = bodies.vx[cb]! - spin * (out.y - bodies.y[cb]!);
    out.vy = bodies.vy[cb]! + spin * (out.x - bodies.x[cb]!);
    out.halfDepth = inside.depth / 2;
    out.halfAcross = inside.across / 2;
    const layout = layoutOf(host, m, spec, ships.designs[i]!);
    out.reach = layout === null ? 0 : BAY_FIELD_REACH * layout.runway;
    out.force = layout === null ? 0 : layout.force;
    return out;
}

/** How bay `m` of `host` is laid out: round the fighter it names, else round `fighter`. */
function layoutOf(host: ShipDesign, m: number, spec: ModuleSpec, fighter: ShipDesign): BayLayout | null {
    for (const order of host.bays ?? []) if (order.bay === m) return order.layout;
    return bayLayout(footprintOf(fighter), spec);
}

/**
 * Fighter `i`, within its bay's field (`over`), held this step if the carrier
 * has the charge to: drawn to where it lies stowed, its outline in the middle
 * of the bay, squared up nose or tail to the door if it fits that way and
 * across it if not, whichever is nearer. Whether it was.
 */
function hold(ships: Ships, bodies: Bodies, i: number, dt: number): boolean {
    const m = ships.landingBay[i]!;
    const c = ships.salvaging[i]!;
    const b = bodies.indexOf(ships.bodyIds[i]!);
    const cb = bodies.indexOf(ships.bodyIds[c]!);
    const spec = ships.designs[c]!.modules[m]!.spec;
    const bay = bayFrame(ships, bodies, c, cb, m, i, BAY);
    const box = footprintOf(ships.designs[i]!);
    const heading = bodies.angle[b]!;
    const way = bayNoseOut(box, spec) ? bay.angle : bay.angle + PI / 2;
    const want = abs(angleDelta(heading, way)) <= PI / 2 ? way : way + PI;
    const ox = (box.minX + box.maxX) / 2;
    const oy = (box.minY + box.maxY) / 2;
    const gx = bay.x - (ox * cos(heading) - oy * sin(heading));
    const gy = bay.y - (ox * sin(heading) + oy * cos(heading));
    // Strongest inside, fading to nothing at the end of its reach out of the door.
    const along = (bodies.x[b]! - bay.x) * bay.ux + (bodies.y[b]! - bay.y) * bay.uy;
    const fade = bay.reach > 0 ? clamp((along - bay.halfDepth) / bay.reach, 0, 1) : along > bay.halfDepth ? 1 : 0;
    const most = bay.force * ships.damage.integrity(cb, m) * (1 - fade * fade * (3 - 2 * fade));
    const lever = min(bay.halfDepth, bay.halfAcross);

    // A critically damped spring to there, moving and speeding up with the bay, holding it up against a rock the carrier is anchored to.
    shipFlight.dockingAccel(ships, i, bay.vx, bay.vy, dt);
    const k2 = FIELD_RATE * FIELD_RATE;
    let ax = k2 * (gx - bodies.x[b]!) + 2 * FIELD_RATE * (bay.vx - bodies.vx[b]!) + ships.dockAx[i]!;
    let ay = k2 * (gy - bodies.y[b]!) + 2 * FIELD_RATE * (bay.vy - bodies.vy[b]!) + ships.dockAy[i]!;
    const root = ships.carrierOf(c);
    const well = ships.rides[root >= 0 ? root : c];
    if (well !== undefined) {
        const pull = wellPull(well, bodies.x[b]!, bodies.y[b]!);
        ax -= (well.x - bodies.x[b]!) * pull;
        ay -= (well.y - bodies.y[b]!) * pull;
    }
    const alpha = k2 * angleDelta(heading, want) + 2 * FIELD_RATE * (bodies.angularVel[cb]! - bodies.angularVel[b]!);

    const mass = bodies.mass[b]!;
    let fx = mass * ax;
    let fy = mass * ay;
    const size = length(fx, fy);
    if (size > most) {
        fx *= most / size;
        fy *= most / size;
    }
    const torque = clamp(bodies.inertia[b]! * alpha, -most * lever, most * lever);
    const need = BAY_FIELD_POWER_PER_NEWTON * (length(fx, fy) + abs(torque) / lever) * dt;
    if (!(need > 0)) return true;
    const allowed = shipSupply.allowed(ships, Resource.Charge, cb, m, Claim.Bays, need);
    const got = ships.power.draw(cb, m, need < allowed ? need : allowed);
    shipSupply.took(ships, Resource.Charge, cb, m, Claim.Bays, got);
    if (!(got > 0)) return false;
    const share = min(1, got / need);
    fx *= share;
    fy *= share;
    const turn = torque * share;

    // On the fighter, and back on whatever holds the carrier still: the carrier, or the rock it is moored to.
    const hb = holdingBody(ships, bodies, c, cb);
    bodies.fx[b] = bodies.fx[b]! + fx;
    bodies.fy[b] = bodies.fy[b]! + fy;
    bodies.torque[b] = bodies.torque[b]! + turn;
    bodies.fx[hb] = bodies.fx[hb]! - fx;
    bodies.fy[hb] = bodies.fy[hb]! - fy;
    bodies.torque[hb] = bodies.torque[hb]! - turn - ((bodies.x[b]! - bodies.x[hb]!) * fy - (bodies.y[b]! - bodies.y[hb]!) * fx);
    return true;
}

/** The body that takes the carrier's half of the field's push: its own, or that of whatever it is parked or moored on, all the way down. */
function holdingBody(ships: Ships, bodies: Bodies, c: number, cb: number): number {
    let ship = c;
    let body = cb;
    for (let depth = 0; depth < 8 && ships.isParked(ship); depth++) {
        const under = ships.carrierBodyOf(bodies, ship);
        if (under < 0) break;
        ship = ships.parkedCarrier(ship);
        body = under;
    }
    return body;
}
