import type { Bodies } from "./bodies.js";
import { bayInside, bayLayout, bayNoseOut, footprintOf, type BayLayout, type ShipDesign } from "./blueprint.js";
import { wellPull } from "./gravity.js";
import { abs, angleDelta, clamp, cos, length, max, min, PI, sin } from "./math.js";
import { Claim, Resource } from "./supply.js";
import { dockFree, modulePlace, newPlace, padFree } from "./shipDocking.js";
import { bayDoor, bayWall, type ModuleSpec } from "./modules.js";
import * as shipSupply from "./shipSupply.js";
import * as shipFlight from "./shipFlight.js";
import { NO_TARGET, type Ships } from "./ships.js";
import { NONE } from "./none.js";

/** Each place a module is asked for every step, kept so asking allocates nothing. */
const PLACE_HELD = newPlace();
const PLACE_PULL = newPlace();
const PLACE_FIELD = newPlace();

/**
 * A pad's field: magnets that take hold of a fighter over the pad it is
 * landing on and bring it to rest on it, centred and squared up, so the
 * fighter only has to get there, not settle there. It pushes and turns the
 * fighter as a damped spring towards the pad's middle, moving and turning
 * with it, and pushes and turns the carrier back as hard, so the pair's
 * momentum is kept. How hard it can is the pad's size; what it does costs
 * the carrier charge, and less charge holds less hard.
 *
 * **A fighter bay has one too**, over its inside and a short way out of its
 * open door, which draws a fighter coming in to land in through the door to
 * where it is stowed, squared up to lie the way it fits. The catapult is what
 * moves fighters in a bay, so the field goes by it: it pushes as hard as the
 * catapult (`BayLayout.force`) and reaches out as far as `BAY_FIELD_REACH` of
 * its runway, strongest inside and fading to nothing at the end of its reach.
 */

/** How far out of its door a bay's field reaches, as a share of its catapult's runway. */
export const BAY_FIELD_REACH = 0.5;

/** The most a pad's field pushes with, newtons per square metre of pad. */
export const PAD_FIELD_PER_AREA = 400;
/** What the field draws, joules per newton-second of push; turning it costs as a push at the pad's edge would. */
export const PAD_FIELD_POWER_PER_NEWTON = 50;
/** How quickly the field brings a fighter to where it should be, rad/s: a critically damped spring's. */
const FIELD_RATE = 1;
/** How far out from the pad's edge, in the fighter's own radii, the field reaches: none, so it takes hold only of one whose middle is over the pad. */
const FIELD_REACH_RADII = 0;
/** How long a fighter held by a pad takes to be lowered most of the way to it, and how quickly one let go rises, seconds. */
const LOWER_TIME = 2;
const RISE_TIME = 0.5;
/** How far a held fighter is lowered before it lands, as a share of the way: landing takes it the rest, and waits for it. */
export const HELD_LOWEST = 0.9;
/**
 * How near where it will come to rest a held fighter must be, as a share of
 * its radius, and how near squared up, radians, before it is lowered: only
 * once it is mostly in place.
 */
const SETTLE_RADII = 0.25;
const SETTLE_ANGLE = 0.15;
/** Where across the field's reach, from the pad's middle (0) to its edge (1), it starts to weaken, fading to nothing at the edge. */
const FIELD_FULL = 0.3;

/** Whether the fighter `hold` last held is mostly in place: set by it, for `holdOnPads`. */
let settled = false;

/**
 * Hold every fighter over the pad it is landing on, for this step: its push
 * and turn on the fighter and the carrier, into their bodies' forces, and
 * `padHeld` and `lowered` for the pilot and the view.
 */
export function holdOnPads(ships: Ships, bodies: Bodies, dt: number): void {
    // Which fighters are over the pads they are landing on, and how near its middle.
    const near = ships.padReach;
    for (let i = 0; i < ships.alive.length; i++) near[i] = ships.alive[i] === 0 || ships.isParked(i) ? Infinity : over(ships, bodies, i);
    for (let i = 0; i < ships.alive.length; i++) {
        const was = ships.lowered[i]!;
        const held = ships.padHeld[i] === 1;
        ships.padHeld[i] = 0;
        ships.padPush[i] = 0;
        if (ships.alive[i] === 0) continue;
        if (ships.isParked(i)) {
            ships.lowered[i] = 1;
            continue;
        }
        if (near[i] !== Infinity && first(ships, i, held) && hold(ships, bodies, i, dt)) {
            ships.padHeld[i] = 1;
            // Lowered once it is mostly in place; raised again if it is pushed out of it.
            ships.lowered[i] = settled ? min(HELD_LOWEST, was + dt / LOWER_TIME) : max(0, was - dt / RISE_TIME);
        } else ships.lowered[i] = max(0, was - dt / RISE_TIME);
    }
}

/**
 * Whether fighter `i` is the one its pad holds, of all over it: the one it
 * already held, else the nearest its middle, else the first. A pad holds one
 * at a time, or it would pull two making for it into each other.
 */
function first(ships: Ships, i: number, held: boolean): boolean {
    const near = ships.padReach;
    const c = ships.salvaging[i]!;
    const pad = ships.landingPad[i]!;
    for (let j = 0; j < ships.alive.length; j++) {
        if (j === i || near[j] === Infinity || ships.salvaging[j] !== c || ships.landingPad[j] !== pad) continue;
        const theirs = ships.padHeld[j] === 1;
        if (theirs && !held) return false;
        if (theirs === held && (near[j]! < near[i]! || (near[j] === near[i] && j < i))) return false;
    }
    return true;
}

/** How far fighter `i` is from the middle of the pad it is landing on, if within the pad's reach and it may be held there, or `Infinity`. */
function over(ships: Ships, bodies: Bodies, i: number): number {
    const pad = ships.landingPad[i]!;
    const c = ships.salvaging[i]!;
    const design = ships.designs[i]!;
    if (pad < 0 || c === NO_TARGET || ships.alive[c] === 0 || ships.committed[i] === 1 || !design.fighter) return Infinity;
    const b = bodies.indexOf(ships.bodyIds[i]!);
    const cb = bodies.indexOf(ships.bodyIds[c]!);
    if (b < 0 || cb < 0 || b === cb) return Infinity;
    const host = ships.designs[c]!;
    const module = host.modules[pad];
    if (module === undefined) return Infinity;
    if (module.spec.kind === "fighterBay") {
        // Only through a door wide open, into a bay with room for it.
        if ((ships.bayDoors[c]?.[pad] ?? 0) < 1 || !dockFree(ships, bodies, i, c, pad)) return Infinity;
        const bay = bayFrame(ships, bodies, c, cb, pad, i, BAY);
        const rx = bodies.x[b]! - bay.x;
        const ry = bodies.y[b]! - bay.y;
        const along = rx * bay.ux + ry * bay.uy;
        if (along < -bay.halfDepth || along > bay.halfDepth + bay.reach) return Infinity;
        if (abs(-rx * bay.uy + ry * bay.ux) > bay.halfAcross) return Infinity;
        return length(rx, ry);
    }
    if (!padFree(ships, bodies, c, pad)) return Infinity;
    const place = modulePlace(bodies, cb, host, pad, PLACE_HELD);
    const pc = cos(place.angle);
    const ps = sin(place.angle);
    const rx = bodies.x[b]! - place.x;
    const ry = bodies.y[b]! - place.y;
    const reach = FIELD_REACH_RADII * bodies.radius[b]!;
    const along = rx * pc + ry * ps;
    const across = -rx * ps + ry * pc;
    if (abs(along) > module.spec.length / 2 + reach || abs(across) > module.spec.width / 2 + reach) return Infinity;
    return length(rx, ry);
}

/** Fighter `i`, over its pad (`over`), held there this step, if it is over the one it is landing on and the carrier has the charge to; whether it was. */
function hold(ships: Ships, bodies: Bodies, i: number, dt: number): boolean {
    const pad = ships.landingPad[i]!;
    const c = ships.salvaging[i]!;
    const design = ships.designs[i]!;
    const b = bodies.indexOf(ships.bodyIds[i]!);
    const cb = bodies.indexOf(ships.bodyIds[c]!);
    const host = ships.designs[c]!;
    const spec = host.modules[pad]!.spec;
    settled = false;
    if (spec.kind === "fighterBay") return holdInBay(ships, bodies, i, b, c, cb, pad, spec, dt);
    const place = modulePlace(bodies, cb, host, pad, PLACE_PULL);

    // Squared up whichever way round its whole design fits that is nearest how it lies, so it is not
    // laid across a pad it only fits that way while damage has shortened it.
    const whole = footprintOf(ships.blueprint(i));
    const long = whole.maxX - whole.minX;
    const wide = whole.maxY - whole.minY;
    const heading = bodies.angle[b]!;
    const lengthwise = long <= spec.length && wide <= spec.width;
    const crosswise = long <= spec.width && wide <= spec.length;
    let want = place.angle;
    let off = Infinity;
    for (let k = 0; k < 4; k++) {
        if (k % 2 === 0 ? !lengthwise && crosswise : !crosswise) continue;
        const angle = place.angle + (k * PI) / 2;
        const d = abs(angleDelta(heading, angle));
        if (d < off) {
            off = d;
            want = angle;
        }
    }
    // Its outline, not its centre of mass, centred on the pad.
    const box = footprintOf(design);
    const ox = (box.minX + box.maxX) / 2;
    const oy = (box.minY + box.maxY) / 2;
    const gx = place.x - (ox * cos(heading) - oy * sin(heading));
    const gy = place.y - (ox * sin(heading) + oy * cos(heading));
    settled = length(gx - bodies.x[b]!, gy - bodies.y[b]!) <= SETTLE_RADII * bodies.radius[b]! && off <= SETTLE_ANGLE;

    // As hard as the pad can where the fighter is over it, and its charge lets it: as hard as it can
    // over its middle, weakening towards the edge of its reach, so one skimming its edge slips through.
    const area = spec.length * spec.width;
    const full = PAD_FIELD_PER_AREA * area * ships.damage.integrity(cb, pad);
    const reach = FIELD_REACH_RADII * bodies.radius[b]!;
    const rx = bodies.x[b]! - place.x;
    const ry = bodies.y[b]! - place.y;
    const pc = cos(place.angle);
    const ps = sin(place.angle);
    const out = max(abs(rx * pc + ry * ps) / (spec.length / 2 + reach), abs(-rx * ps + ry * pc) / (spec.width / 2 + reach));
    const fade = clamp((out - FIELD_FULL) / (1 - FIELD_FULL), 0, 1);
    const most = full * (1 - fade * fade * (3 - 2 * fade));
    return push(ships, bodies, i, b, c, cb, pad, gx, gy, place.vx, place.vy, want, most, full, min(spec.length, spec.width) / 2, dt);
}

/**
 * Push and turn fighter `i`, on body `b`, as a critically damped spring to
 * `(gx, gy)` moving at `(vx, vy)` and to heading `want`, with no more than
 * `most` newtons and `most` by `lever` of torque, of the `full` it has at its
 * strongest, from module `pad` of carrier
 * `c` on body `cb`, which pays for it in charge and takes it back: for a
 * pad's field and a bay's. Whether it could.
 */
function push(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    c: number,
    cb: number,
    pad: number,
    gx: number,
    gy: number,
    vx: number,
    vy: number,
    want: number,
    most: number,
    full: number,
    lever: number,
    dt: number,
): boolean {
    const heading = bodies.angle[b]!;
    // A critically damped spring to there, moving and speeding up with the module, holding it up against a rock the carrier is anchored to.
    shipFlight.dockingAccel(ships, i, vx, vy, dt);
    const k2 = FIELD_RATE * FIELD_RATE;
    let ax = k2 * (gx - bodies.x[b]!) + 2 * FIELD_RATE * (vx - bodies.vx[b]!) + ships.dockAx[i]!;
    let ay = k2 * (gy - bodies.y[b]!) + 2 * FIELD_RATE * (vy - bodies.vy[b]!) + ships.dockAy[i]!;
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
    const need = PAD_FIELD_POWER_PER_NEWTON * (length(fx, fy) + abs(torque) / lever) * dt;
    if (!(need > 0)) return true;
    const allowed = shipSupply.allowed(ships, Resource.Charge, cb, pad, Claim.Pads, need);
    const got = ships.power.draw(cb, pad, need < allowed ? need : allowed);
    shipSupply.took(ships, Resource.Charge, cb, pad, Claim.Pads, got);
    if (!(got > 0)) return false;
    const share = min(1, got / need);
    fx *= share;
    fy *= share;
    const turn = torque * share;
    // How hard it is working, for a pad's lights.
    if (full > 0) ships.padPush[i] = min(1, max(length(fx, fy) / full, abs(turn) / (full * lever)));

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

/** A fighter bay's inside in the world, and its field's reach and strength: for `over` and `holdInBay`. */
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
    const place = modulePlace(bodies, cb, host, m, PLACE_FIELD);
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
    for (const order of host.bays ?? NONE) if (order.bay === m) return order.layout;
    return bayLayout(footprintOf(fighter), spec);
}

/**
 * Fighter `i`, on body `b`, held this step by the field of bay `m` of carrier
 * `c`, on body `cb`: drawn to where it lies stowed, its outline in the middle
 * of the bay, squared up nose or tail to the door if it fits that way and
 * across it if not, whichever is nearer. Whether it was.
 */
function holdInBay(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    c: number,
    cb: number,
    m: number,
    spec: ModuleSpec,
    dt: number,
): boolean {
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
    const full = bay.force * ships.damage.integrity(cb, m);
    const most = full * (1 - fade * fade * (3 - 2 * fade));
    return push(ships, bodies, i, b, c, cb, m, gx, gy, bay.vx, bay.vy, want, most, full, min(bay.halfDepth, bay.halfAcross), dt);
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
