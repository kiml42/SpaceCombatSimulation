import { Bodies } from "./bodies.js";
import { footprintOf, type ShipDesign } from "./blueprint.js";
import { DamageEffect } from "./damage.js";
import { abs, angleDelta, PI, cos, length, max, min, sin } from "./math.js";
import { DOCK_POWER_PER_METRE } from "./modules.js";
import * as shipSupply from "./shipSupply.js";
import * as shipBreakup from "./shipBreakup.js";
import * as shipForage from "./shipForage.js";
import * as shipBay from "./shipBay.js";
import * as shipFlight from "./shipFlight.js";
import * as shipRoute from "./shipRoute.js";
import { URGE_REFERENCE, stoppingSpeed } from "./shipFlight.js";
import { type Ships, NO_TARGET, movable, STEER, type Spot } from "./ships.js";

/** The point round the other hull a craft coming in to a port makes for, when it has one. */
const ROUTE: Spot = { x: 0, y: 0, vx: 0, vy: 0, radius: 0 };

/**
 * Coming aboard another hull: choosing a friend's fighter bay to fly in
 * through (`shipBay`), and docking port to port.
 */

/** The most two ports may be closing at and still mate, m/s: a nudge, not a bump. */
export const PORT_SPEED = 1;

/** The speed a pilot closes the last stretch onto a port at, m/s. */
const PORT_APPROACH = 0.5;

/** How far off a port, in its own radii, a pilot lines up before closing in. */
const PORT_STANDOFF_RADII = 1;

/** How far off its heading, radians, a pilot may be and still close the last stretch. */
const PORT_HEADING_SLACK = 0.1;

/** How far out a craft making for a port lines itself up with it, in its own radii. Further off it points where it is going. */
const PORT_ALIGN_RADII = 4;

/**
 * The share of its doctrine's braking a craft coming in to a port allows that
 * it may really have: the doctrine's `brake` is for holding a range band, where
 * stopping a little long costs nothing, and a docking craft has the other
 * ship's hull just past the port.
 */
const PLACING_BRAKE = 0.5;

/** Whether module `m` of ship `t` could take fighter `i` aboard now: a fighter bay with room for it. */
export function dockFree(ships: Ships, bodies: Bodies, i: number, t: number, m: number): boolean {
    return shipBay.bayRoom(ships, bodies, t, m, footprintOf(ships.blueprint(i))) > 0;
}

/**
 * Whether ship `i`, on body `b`, can come aboard a fighter bay: not a fighter,
 * which docks by port instead, or a fighter with a working core that has its
 * landing gear (`ModuleSpec.landingGear`).
 */
export function hasLandingGear(ships: Ships, i: number, b: number): boolean {
    const design = ships.designs[i]!;
    if (!design.fighter) return true;
    for (const core of design.cores) {
        if (design.modules[core]!.spec.landingGear !== false && ships.ownsAt(i, b, core) && !ships.damage.spent(b, core)) return true;
    }
    return false;
}

/**
 * The best friend's fighter bay to come aboard of those with room for it, by the fuel, metal and
 * charge its ship can spare for the time it would take to get there and be
 * filled, put off by armed enemies near it by its `dockDanger`, and by every
 * other fighter already making for it. None for one that has lost the turn it set out with,
 * nor down a well whose pull is more than it can hold itself up against.
 */
export function pickBay(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    room: number,
    metalRoom: number,
    chargeRoom: number,
    hurt: boolean,
    only = NO_TARGET,
): void {
    const approach = ships.doctrines[i]!.approach;
    ships.salvaging[i] = NO_TARGET;
    ships.landingBay[i] = -1;
    ships.dockPort[i] = -1;
    if (!(approach.approachSpeed > 0)) return;
    // A fighter with no landing gear left never comes aboard.
    if (!hasLandingGear(ships, i, b)) return;
    // One that has lost all its turn cannot bring its mains round to steer in, and would
    // hang by its carrier for good; one still being built has yet to get it. One that
    // can turn one way spins in (`spinWay`).
    const set = (ships.launched[i] ?? ships.designs[i]!).engineLayout;
    const now = ships.layoutOf(i);
    const arm = approach.usefulArm;
    if (
        ships.unfinished[i] !== 1 &&
        (set.maxTorque(1, arm) > 0 || set.maxTorque(-1, arm) > 0) &&
        !(now.maxTorque(1, arm) > 0 || now.maxTorque(-1, arm) > 0)
    )
        return;
    // Its whole design, not what damage has left of it, which the bay will build back.
    const box = footprintOf(ships.blueprint(i));
    const lift = shipFlight.pushAbility(ships, bodies, i, b);
    let bestScore = 0;
    for (let t = 0; t < ships.alive.length; t++) {
        if (t === i || ships.alive[t] === 0 || ships.derelict[t] === 1 || (only !== NO_TARGET && t !== only)) continue;
        if (ships.team[t] !== ships.team[i] || ships.hostile(i, t)) continue;
        const tb = bodies.indexOf(ships.bodyIds[t]!);
        if (tb < 0 || tb === b) continue;
        const design = ships.designs[t]!;
        // Sent to it, it goes whatever is near.
        let danger = only !== NO_TARGET ? 0 : -1;
        for (let bay = 0; bay < design.modules.length; bay++) {
            const spec = design.modules[bay]!.spec;
            if (spec.kind !== "fighterBay" || shipBay.bayRoom(ships, bodies, t, bay, box) <= 0) continue;
            const spare = ships.fuel.pieceHeld(tb, bay) - shipSupply.fuelReserve(ships, tb, bay);
            const spareMetal = ships.metal.pieceHeld(tb, bay) - shipSupply.metalReserve(ships, tb, bay);
            const pump = design.modules[bay]!.stats.pumpRate;
            const fuelTake = max(0, min(spare, room));
            const metalTake = max(0, min(spareMetal, metalRoom));
            const take = fuelTake + metalTake;
            const spareCharge = ships.power.pieceHeld(tb, bay) - shipSupply.chargeReserve(ships, tb, bay);
            const chargeTake = max(0, min(spareCharge, chargeRoom));
            const cable = DOCK_POWER_PER_METRE * spec.width;
            // Mending is paid for in charge and metal, reserves and all.
            const mends = hurt && ships.power.pieceHeld(tb, bay) > 0 && ships.metal.pieceHeld(tb, bay) > 0;
            if (!(take > 0 || chargeTake > 0 || mends) || !(pump > 0)) continue;
            // To the bay, not the carrier's middle: one waiting at a bay would otherwise
            // take the far one as soon as it is free, and cross whoever is coming the other way.
            const place = modulePlace(bodies, tb, design, bay);
            // Not a bay down a well it cannot hold itself up in: it would hang over it until its
            // fuel ran out, or fall on it. Some damage leaves a fighter unable to land at all.
            if (!shipFlight.keepsWith(ships, bodies, lift, t, place.x, place.y)) continue;
            const gap = length(place.x - bodies.x[b]!, place.y - bodies.y[b]!);
            if (danger < 0) danger = approach.dockDanger > 0 ? shipForage.dangerNear(ships, bodies, i, tb) : 0;
            // A bay another fighter is already making for is a wait behind it.
            let queue = 0;
            for (let o = 0; o < ships.alive.length; o++) {
                if (o !== i && ships.alive[o] === 1 && ships.salvaging[o] === t && ships.landingBay[o] === bay) queue++;
            }
            // Fuel and metal come aboard together, each at the bay's rate. For
            // charge alone, the bay that has it soonest.
            const time = gap / approach.approachSpeed + max(fuelTake / pump, metalTake / pump, chargeTake / cable);
            const score = (take > 0 ? take : 1) / time / (1 + max(0, approach.dockDanger) * danger) / (1 + queue);
            if (score > bestScore) {
                bestScore = score;
                ships.salvaging[i] = t;
                ships.landingBay[i] = bay;
            }
        }
    }
}

/**
 * Let ship `f` off the rock it is moored to, moving as its mooring was: the
 * rock no longer carries its weight, nor the momentum it had going round with it.
 */
export function unpark(ships: Ships, bodies: Bodies, f: number, tick: number): void {
    const k = ships.parkedShips.indexOf(f);
    if (k < 0) return;
    const cb = ships.carrierBodyOf(bodies, f);
    const fb = bodies.indexOf(ships.bodyIds[f]!);
    ships.parkedShips.splice(k, 1);
    ships.parkedOn[f] = -1;
    ships.mooredClaw[f] = -1;
    ships.partedAt[f] = tick;
    if (cb < 0) return;
    shipBreakup.settleMass(ships, bodies, cb);
    if (fb < 0) return;
    // Counted at the rock's middle while moored, it was going round it as well.
    const share = bodies.mass[fb]! / movable(bodies.mass[cb]!);
    bodies.vx[cb] = bodies.vx[cb]! - share * (bodies.vx[fb]! - bodies.vx[cb]!);
    bodies.vy[cb] = bodies.vy[cb]! - share * (bodies.vy[fb]! - bodies.vy[cb]!);
}

/** Put moored ship `f` where it sits on its rock, moving with it. */
export function pin(ships: Ships, bodies: Bodies, f: number): void {
    shipForage.pinMoored(ships, bodies, f);
}

/**
 * Where module `m` of body `tb` is and how it is moving, world frame, and
 * which way it faces.
 */
export function modulePlace(
    bodies: Bodies,
    tb: number,
    design: ShipDesign,
    m: number,
): { x: number; y: number; vx: number; vy: number; angle: number } {
    const module = design.modules[m]!;
    const angle = bodies.angle[tb]!;
    const c = cos(angle);
    const s = sin(angle);
    const rx = module.x * c - module.y * s;
    const ry = module.x * s + module.y * c;
    const spin = bodies.angularVel[tb]!;
    return {
        x: bodies.x[tb]! + rx,
        y: bodies.y[tb]! + ry,
        vx: bodies.vx[tb]! - spin * ry,
        vy: bodies.vy[tb]! + spin * rx,
        angle: angle + (module.spec.angle ?? 0),
    };
}

/** The first of this ship's ports still working and not already mated, or -1. */
export function workingPort(ships: Ships, bodies: Bodies, i: number, b: number): number {
    const design = ships.designs[i]!;
    for (let m = 0; m < design.modules.length; m++) {
        if (design.modules[m]!.spec.kind === "port" && ships.ownsAt(i, b, m) && portFree(ships, bodies, i, m)) return m;
    }
    return -1;
}

/** Whether module `port` of ship `t` is a port still working, mated to nothing. */
export function portFree(ships: Ships, bodies: Bodies, t: number, port: number): boolean {
    const design = ships.designs[t]!;
    if (design.modules[port]?.spec.kind !== "port") return false;
    const tb = bodies.indexOf(ships.bodyIds[t]!);
    if (tb < 0 || !(ships.left(t, tb, port, DamageEffect.Grip) > 0)) return false;
    for (const seam of design.seams ?? []) {
        if (seam.dock === "port" && (seam.a === port || seam.b === port)) return false;
    }
    return true;
}

/**
 * The best friend's port to dock with, as a bay is chosen: the fuel its ship
 * can spare for the time to get there and be filled through the slower of
 * the two ports, put off by armed enemies near it and by every other ship
 * already making for it. A friend that is refuelling itself has none to spare.
 */
export function pickPort(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    own: number,
    room: number,
    metalRoom = 0,
    chargeRoom = 0,
    only = NO_TARGET,
): void {
    const design = ships.designs[i]!;
    const approach = ships.doctrines[i]!.approach;
    ships.salvaging[i] = NO_TARGET;
    ships.landingBay[i] = -1;
    ships.dockPort[i] = -1;
    ships.ownPort[i] = -1;
    if (!(approach.approachSpeed > 0)) return;
    const ownPump = design.modules[own]!.stats.pumpRate;
    let bestScore = 0;
    for (let t = 0; t < ships.alive.length; t++) {
        if (t === i || ships.alive[t] === 0 || ships.derelict[t] === 1 || ships.docking[t] === 1) continue;
        if (only !== NO_TARGET && t !== only) continue;
        if (ships.team[t] !== ships.team[i] || ships.hostile(i, t) || !ships.hasControl(t)) continue;
        const tb = bodies.indexOf(ships.bodyIds[t]!);
        if (tb < 0 || tb === b) continue;
        const host = ships.designs[t]!;
        let danger = only !== NO_TARGET ? 0 : -1;
        for (let p = 0; p < host.modules.length; p++) {
            if (host.modules[p]!.spec.kind !== "port" || !ships.ownsAt(t, tb, p) || !portFree(ships, bodies, t, p)) continue;
            const spare = ships.fuel.pieceHeld(tb, p) - shipSupply.fuelReserve(ships, tb, p);
            const pump = min(ownPump, host.modules[p]!.stats.pumpRate);
            const spareMetal = metalRoom > 0 ? ships.metal.pieceHeld(tb, p) - shipSupply.metalReserve(ships, tb, p) : 0;
            const spareCharge = chargeRoom > 0 ? ships.power.pieceHeld(tb, p) - shipSupply.chargeReserve(ships, tb, p) : 0;
            const others = max(0, min(spareMetal, metalRoom)) + (spareCharge > 0 ? 1 : 0);
            if (!(spare > 0 || others > 0) || !(pump > 0)) continue;
            const take = max(0, spare < room ? spare : room) + others;
            const gap = length(bodies.x[tb]! - bodies.x[b]!, bodies.y[tb]! - bodies.y[b]!);
            if (danger < 0) danger = approach.dockDanger > 0 ? shipForage.dangerNear(ships, bodies, i, tb) : 0;
            let queue = 0;
            for (let o = 0; o < ships.alive.length; o++) {
                if (o !== i && ships.alive[o] === 1 && ships.salvaging[o] === t && ships.dockPort[o] === p) queue++;
            }
            const score = take / (gap / approach.approachSpeed + take / pump) / (1 + max(0, approach.dockDanger) * danger) / (1 + queue);
            if (score > bestScore) {
                bestScore = score;
                ships.salvaging[i] = t;
                ships.dockPort[i] = p;
                ships.ownPort[i] = own;
            }
        }
    }
}

/**
 * Bring this ship's port `own` onto port `theirs` of body `tb`, face to face.
 * It flies to a point a little off their port first, mains along the change
 * of velocity it needs as a ram does, and round their hull to the front of
 * the port if it starts anywhere else; once there, lined up and on the port's
 * axis, it closes the last stretch at `PORT_APPROACH`, slow enough to mate.
 * Returns the heading to hold.
 */
export function dockOn(ships: Ships, dt: number, bodies: Bodies, i: number, b: number, tb: number, theirs: number, own: number): number {
    const host = ships.designOf(tb);
    const design = ships.designs[i]!;
    if (host === null || host.modules[theirs] === undefined || design.modules[own] === undefined) return bodies.angle[b]!;
    const approach = ships.doctrines[i]!.approach;
    const place = modulePlace(bodies, tb, host, theirs);
    shipFlight.dockingAccel(ships, i, place.vx, place.vy, dt);
    const ax = ships.dockAx[i]!;
    const ay = ships.dockAy[i]!;
    const nx = cos(place.angle);
    const ny = sin(place.angle);
    const face = host.modules[theirs]!.spec.length / 2;
    // Where its own port's face is from its centre of mass, in its own frame.
    const mine = design.modules[own]!;
    const turned = mine.spec.angle ?? 0;
    const ox = mine.x + cos(turned) * mine.spec.length * 0.5;
    const oy = mine.y + sin(turned) * mine.spec.length * 0.5;
    const heading = place.angle + PI - turned;
    const c = cos(heading);
    const s = sin(heading);
    // Its centre of mass with the two faces touching.
    const gx = place.x + nx * face - (ox * c - oy * s);
    const gy = place.y + ny * face - (ox * s + oy * c);
    const rx = bodies.x[b]! - gx;
    const ry = bodies.y[b]! - gy;
    const lateral = abs(-rx * ny + ry * nx);
    const width = min(mine.spec.width, host.modules[theirs]!.spec.width);
    const lined = abs(angleDelta(bodies.angle[b]!, heading)) <= PORT_HEADING_SLACK && lateral <= width * 0.25;
    const standoff = PORT_STANDOFF_RADII * bodies.radius[b]!;
    let tx = lined ? gx : gx + nx * standoff;
    let ty = lined ? gy : gy + ny * standoff;
    ships.destX[i] = place.x + nx * face;
    ships.destY[i] = place.y + ny * face;
    if (!lined) {
        ships.viaX[i] = tx;
        ships.viaY[i] = ty;
    }
    // Not out in front of their port: round their hull to a point a radius of
    // theirs off it first, rather than through the hull.
    const fx = bodies.x[b]! - (place.x + nx * face);
    const fy = bodies.y[b]! - (place.y + ny * face);
    const ahead = fx * nx + fy * ny;
    let left = -1;
    if (!lined && !(ahead > 0 && abs(fy * nx - fx * ny) <= ahead)) {
        // Round their hull, and whatever else is in the way, to a point a radius of theirs off it (`shipRoute`).
        const reach = bodies.radius[tb]!;
        tx = place.x + nx * (face + reach);
        ty = place.y + ny * (face + reach);
        const offX = tx;
        const offY = ty;
        ships.viaX[i] = offX;
        ships.viaY[i] = offY;
        if (shipRoute.route(ships, bodies, i, b, offX, offY, ships.salvaging[i]!, shipRoute.GOAL_SOLID, ROUTE)) {
            tx = ROUTE.x;
            ty = ROUTE.y;
        }
        left = length(tx - bodies.x[b]!, ty - bodies.y[b]!) + length(offX - tx, offY - ty) + reach;
    }
    const dx = tx - bodies.x[b]!;
    const dy = ty - bodies.y[b]!;
    const range = length(dx, dy);
    if (left < 0) left = range;
    let vx = place.vx;
    let vy = place.vy;
    if (range > 0) {
        let radial: number;
        if (lined) {
            radial = PORT_APPROACH;
        } else {
            // Braking on what is left once it is keeping up.
            // Less what it takes to keep up with the port and hold off the strongest pull on the way.
            const pull = shipFlight.pullOnWay(ships, bodies.x[b]!, bodies.y[b]!, dx / range, dy / range, left);
            const spare = max(0, shipFlight.pushAbility(ships, bodies, i, b) - length(ax, ay) - pull);
            radial = min(approach.approachSpeed, stoppingSpeed(PLACING_BRAKE * approach.brake * spare, left, ships.pushDelay));
        }
        vx += (dx / range) * radial;
        vy += (dy / range) * radial;
    }
    shipFlight.urge(ships, URGE_REFERENCE, vx, vy, ax, ay);
    // Far off, where it faces is the helm's to choose, so long as it turns for
    // any change it could not mate at; near, it faces the port it mates with.
    if (left > PORT_ALIGN_RADII * bodies.radius[b]!) {
        ships.intent = STEER;
        ships.steerSlack = PORT_SPEED;
    }
    return heading;
}

/** The ship docked to this one by a port on the body they share, or -1. */
export function portPartner(ships: Ships, i: number, b: number): number {
    const seams = ships.designs[i]!.seams;
    if (seams === undefined) return -1;
    for (const seam of seams) {
        if (seam.dock !== "port") continue;
        const pa = ships.pilotAt(b, seam.a);
        const pb = ships.pilotAt(b, seam.b);
        if (pa === i && pb !== i) return pb;
        if (pb === i && pa !== i) return pa;
    }
    return -1;
}

/** The mass of the modules ship `i` works on body `b`, kg: what it brought to a dock. */
export function ownMass(ships: Ships, i: number, b: number): number {
    const design = ships.designs[i]!;
    let mass = 0;
    for (let m = 0; m < design.modules.length; m++) if (ships.ownsAt(i, b, m)) mass += design.modules[m]!.stats.mass;
    return mass;
}
