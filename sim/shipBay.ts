import type { Bodies } from "./bodies.js";
import { footprintOf, type Footprint, type ShipDesign } from "./blueprint.js";
import { DamageEffect, REPAIR_ENERGY_PER_JOULE, REPAIR_WASTE, repairWork } from "./damage.js";
import { overriddenDoctrine, type DoctrineOverride } from "./doctrine.js";
import { abs, cos, length, max, min, sin } from "./math.js";
import { bayHoldsBox } from "./shipDecide.js";
import { BAY_WORK_PER_VOLUME, DOCK_POWER_PER_METRE, fillOf, SLIPWAY_PUSH, type ModuleSpec } from "./modules.js";
import { buildWork, fittingOf } from "./rebuild.js";
import type { Store } from "./store.js";
import { Claim, Resource } from "./supply.js";
import type { World } from "./world.js";
import * as shipBreakup from "./shipBreakup.js";
import * as shipBuild from "./shipBuild.js";
import * as shipFlight from "./shipFlight.js";
import * as shipRebuild from "./shipRebuild.js";
import * as shipRoute from "./shipRoute.js";
import * as shipSupply from "./shipSupply.js";
import { modulePlace } from "./shipDocking.js";
import { URGE_REFERENCE, stoppingSpeed } from "./shipFlight.js";
import { NO_TARGET, STEER, movable, type Ships, type Spot } from "./ships.js";
import { WELD_SETTLE } from "./shipWeld.js";

/**
 * Fighter bays: a fighter flying in through a bay's door to be stowed, the
 * bay mending and filling what it holds, and letting it out again.
 *
 * **A stowed fighter is not a body.** The bay keeps a record of it (`Stowed`):
 * what it is built to, who it is, what it holds and what it still needs to be
 * whole. Its weight rides in its carrier at the bay. Leaving, it is a ship
 * again, spawned just outside the door.
 */

/** The most a fighter may be moving against its bay's doorway and still be taken in by its field, m/s. */
export const BAY_SPEED = 2;

/** How far out from the middle of the doorway, or in past it, a fighter in the door's width may be for the bay's field to take it in, in its own radii. */
const BAY_REACH_RADII = 2;

/** How fast a pilot closes the last stretch to a bay's doorway, m/s: slower than it may be taken in at. */
const BAY_ARRIVAL_SPEED = 1.5;

/** How far out in front of the doorway a pilot stops before closing in, in its own radii, and at least, metres. */
const BAY_STANDOFF_RADII = 3;
const BAY_STANDOFF = 10;

/** How far past the door a fighter leaving lies, metres: clear of the bay it leaves. */
const DOOR_GAP = 0.25;

/** The share of its doctrine's braking a pilot coming in to a bay plans on: the hull is just past the doorway. */
const PLACING_BRAKE = 0.5;

/** A fighter stowed in a fighter bay. */
export interface Stowed {
    /** The bay, as an index into its carrier's launch design. */
    readonly bay: number;
    /** What it is built to, and comes out as. */
    readonly design: ShipDesign;
    readonly serial: number;
    readonly name: string;
    readonly override: DoctrineOverride | undefined;
    /** What each of its design's modules holds, kg of fuel and metal and joules of charge. */
    readonly fuel: Float64Array;
    readonly metal: Float64Array;
    readonly charge: Float64Array;
    /** The work still owed to make it whole, J. */
    work: number;
    /** The metal still owed to make it whole, kg, waste and all. */
    owed: number;
    /** What its hull and fittings weigh now, kg. */
    dry: number;
    /** The ship it was when it was taken in, or -1 for one set out or built stowed. */
    readonly was: number;
    /** The carrier, and the bay of its launch design, whose fighter it is (`Ships.bayOrigin`), or -1. */
    readonly origin: number;
    readonly originBay: number;
    /** Being built: a fighter the bay started, not one that came in. */
    building: boolean;
}

/** What a stowed fighter weighs, kg. */
export function stowedMass(record: Stowed): number {
    let kg = record.dry;
    for (let l = 0; l < record.fuel.length; l++) kg += record.fuel[l]! + record.metal[l]!;
    return kg;
}

/** The launch-design index of carrier `c`'s module `m`, or -1. */
function launchIndex(ships: Ships, c: number, m: number): number {
    return shipRebuild.rebuildFor(ships, c, ships.designs[c]!).at.indexOf(m);
}

/** How many of ship `t`'s stowed fighters are in its bay `l`, by launch index. */
function stowedIn(ships: Ships, t: number, l: number): number {
    const stowed = ships.stowed[t];
    if (stowed === null || stowed === undefined) return 0;
    let n = 0;
    for (const record of stowed) if (record.bay === l) n++;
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
    return max(0, bayHoldsBox(box, spec) - stowedIn(ships, t, l));
}

/** Where the middle of a fighter of footprint `box` lies in bay `m` of body `tb`'s doorway, world frame, and the way out. */
function doorway(
    bodies: Bodies,
    tb: number,
    design: ShipDesign,
    m: number,
    box: Footprint,
): { x: number; y: number; vx: number; vy: number; angle: number } {
    const place = modulePlace(bodies, tb, design, m);
    const out = design.modules[m]!.spec.length / 2 + (box.maxX - box.minX) / 2 + DOOR_GAP;
    const ux = cos(place.angle);
    const uy = sin(place.angle);
    const spin = bodies.angularVel[tb]!;
    return {
        x: place.x + ux * out,
        y: place.y + uy * out,
        vx: place.vx - spin * uy * out,
        vy: place.vy + spin * ux * out,
        angle: place.angle,
    };
}

const ROUTE: Spot = { x: 0, y: 0, vx: 0, vy: 0, radius: 0 };

/**
 * Fly to bay `bay` of body `tb`'s doorway, as a ship docks at a port: round
 * the hull to a point out in front of the door and stopped there, matching
 * how the doorway is moving, then in along the bay's axis at
 * `BAY_ARRIVAL_SPEED`. Where it faces is the helm's: the bay squares it up as
 * it takes it in. Returns the heading.
 */
export function enterBay(ships: Ships, dt: number, bodies: Bodies, i: number, b: number, tb: number, bay: number): number {
    const host = ships.designOf(tb);
    if (host === null || host.modules[bay] === undefined) return bodies.angle[b]!;
    const approach = ships.doctrines[i]!.approach;
    // Outline-centred, not by its centre of mass, which is near enough at a doorway.
    const door = doorway(bodies, tb, host, bay, footprintOf(ships.blueprint(i)));
    shipFlight.dockingAccel(ships, i, door.vx, door.vy, dt);
    const ax = ships.dockAx[i]!;
    const ay = ships.dockAy[i]!;
    const nx = cos(door.angle);
    const ny = sin(door.angle);
    const rx = bodies.x[b]! - door.x;
    const ry = bodies.y[b]! - door.y;
    const ahead = rx * nx + ry * ny;
    const lateral = abs(-rx * ny + ry * nx);
    const mine = bodies.radius[b]!;
    const standoff = max(BAY_STANDOFF_RADII * mine, BAY_STANDOFF);
    // In front of the door, on its axis and no further out than it lines up: straight in.
    const creeping =
        ahead > -mine &&
        ahead <= 1.5 * standoff &&
        lateral <= host.modules[bay]!.spec.width / 2 + mine &&
        length(bodies.vx[b]! - door.vx, bodies.vy[b]! - door.vy) <= 2 * BAY_ARRIVAL_SPEED + BAY_SPEED;
    ships.destX[i] = door.x;
    ships.destY[i] = door.y;
    let vx = door.vx;
    let vy = door.vy;
    if (creeping) {
        // Along the axis, and back onto it.
        const range = length(rx, ry);
        if (range > 0) {
            const radial = min(BAY_ARRIVAL_SPEED, range / approach.responseTime);
            vx -= (rx / range) * radial;
            vy -= (ry / range) * radial;
        }
    } else {
        // Round the hull, and whatever else is in the way, to a point in front of the door, and stopped there.
        const offX = door.x + nx * standoff;
        const offY = door.y + ny * standoff;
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
    return bodies.angle[b]!;
}

/**
 * Take in every fighter that has reached the doorway of the bay it is making
 * for, slow enough, with a place free: its body leaves the world and its
 * carrier keeps it as a record (`Stowed`), the two moving off together with
 * the momentum they had between them. Says how many were taken in.
 */
export function stow(ships: Ships, world: World): number {
    const bodies = world.bodies;
    const settled = world.tick - WELD_SETTLE / world.dt;
    let stowed = 0;
    for (let i = 0; i < ships.alive.length; i++) {
        const bay = ships.landingPad[i]!;
        if (ships.alive[i] === 0 || bay < 0 || ships.committed[i] === 1 || !ships.designs[i]!.fighter) continue;
        const c = ships.salvaging[i]!;
        if (c === NO_TARGET || ships.alive[c] === 0 || ships.partedAt[i]! > settled) continue;
        const host = ships.designs[c]!;
        if (host.modules[bay]?.spec.kind !== "fighterBay") continue;
        const b = bodies.indexOf(ships.bodyIds[i]!);
        const cb = bodies.indexOf(ships.bodyIds[c]!);
        if (b < 0 || cb < 0 || b === cb || ships.isParked(i)) continue;
        if (ships.damage.isProtected(b) || ships.damage.isProtected(cb) || shipSupply.threatened(ships, bodies, i, cb, true)) continue;
        const box = footprintOf(ships.blueprint(i));
        if (bayRoom(ships, bodies, c, bay, box) <= 0) continue;
        const door = doorway(bodies, cb, host, bay, box);
        // In the mouth of the doorway: its middle within the door's width, and not far out.
        const rx = bodies.x[b]! - door.x;
        const ry = bodies.y[b]! - door.y;
        const ahead = rx * cos(door.angle) + ry * sin(door.angle);
        const lateral = abs(-rx * sin(door.angle) + ry * cos(door.angle));
        if (lateral > host.modules[bay]!.spec.width / 2 || abs(ahead) > BAY_REACH_RADII * bodies.radius[b]!) continue;
        if (length(bodies.vx[b]! - door.vx, bodies.vy[b]! - door.vy) > BAY_SPEED) continue;
        take(ships, world, c, cb, i, b, launchIndex(ships, c, bay));
        stowed++;
    }
    return stowed;
}

/** Stow fighter `i`, on body `b`, in bay `l` of carrier `c` on body `cb`. */
function take(ships: Ships, world: World, c: number, cb: number, i: number, b: number, l: number): void {
    const bodies = world.bodies;
    const design = ships.launched[i] ?? ships.designs[i]!;
    const hull = ships.hullDesign[b]!;
    const at = shipRebuild.rebuildFor(ships, i, ships.designs[i]!).at;
    shipBreakup.settleShed(ships, bodies);
    const n = design.modules.length;
    const fuel = new Float64Array(n);
    const metal = new Float64Array(n);
    const charge = new Float64Array(n);
    let work = 0;
    let owed = 0;
    let held = 0;
    for (let k = 0; k < n; k++) {
        const whole = design.modules[k]!.stats;
        const kg = whole.structureMass + fittingOf(whole);
        const m = at[k] ?? -1;
        if (m < 0 || !ships.ownsAt(i, b, m)) {
            work += kg * buildWork(whole);
            owed += kg;
            continue;
        }
        fuel[k] = ships.fuel.held(b, m);
        metal[k] = ships.metal.held(b, m);
        charge[k] = ships.power.held(b, m);
        held += fuel[k]! + metal[k]!;
        const now = hull.modules[m]!.stats;
        // A shell still to finish, and fittings still to put in.
        const missing = max(0, kg - (now.structureMass + fittingOf(now))) + ships.damage.unbuiltAt(b, m);
        work += missing * buildWork(whole) + ships.damage.absorbedAt(b, m) * repairWork(now);
        owed += missing + ships.damage.shedAt(b, m);
    }
    const record: Stowed = {
        bay: l,
        design,
        serial: ships.serialOf(i),
        name: ships.names[i]!,
        override: ships.overrides[i],
        fuel,
        metal,
        charge,
        work,
        owed: owed * (1 + REPAIR_WASTE),
        dry: max(0, bodies.mass[b]! - held),
        was: i,
        origin: ships.bayOrigin[i]!,
        originBay: ships.bayOriginBay[i]!,
        building: false,
    };
    ships.stowedAboard[i] = c;

    // About the carrier's middle, which stays put: what each brought.
    const mc = bodies.mass[cb]!;
    const mf = bodies.mass[b]!;
    if (mc > 0) {
        const rx = bodies.x[b]! - bodies.x[cb]!;
        const ry = bodies.y[b]! - bodies.y[cb]!;
        const vx = (mc * bodies.vx[cb]! + mf * bodies.vx[b]!) / (mc + mf);
        const vy = (mc * bodies.vy[cb]! + mf * bodies.vy[b]!) / (mc + mf);
        const spin =
            bodies.inertia[cb]! * bodies.angularVel[cb]! +
            bodies.inertia[b]! * bodies.angularVel[b]! +
            mf * (rx * (bodies.vy[b]! - vy) - ry * (bodies.vx[b]! - vx));
        bodies.vx[cb] = vx;
        bodies.vy[cb] = vy;
        (ships.stowed[c] ??= []).push(record);
        ships.anyStowed = true;
        shipBreakup.settleMass(ships, bodies, cb);
        bodies.angularVel[cb] = spin / bodies.inertia[cb]!;
    } else {
        (ships.stowed[c] ??= []).push(record);
        ships.anyStowed = true;
    }

    ships.damage.forget(b);
    ships.fuel.forget(b);
    ships.metal.forget(b);
    ships.power.forget(b);
    ships.robots.forget(b);
    ships.shipByBody[b] = -1;
    ships.remove(i);
    world.destroy(ships.bodyIds[i]!);
}

/**
 * What every fighter stowed on body `b` weighs, kg, and its moment of inertia
 * about the body's middle, kg·m², each at its bay: for `settleMass`.
 */
export function stowedOn(ships: Ships, bodies: Bodies, b: number, out: { mass: number; inertia: number }): void {
    out.mass = 0;
    out.inertia = 0;
    if (!ships.anyStowed) return;
    const design = ships.hullDesign[b];
    if (design === null || design === undefined) return;
    for (let c = 0; c < ships.stowed.length; c++) {
        const stowed = ships.stowed[c];
        if (stowed === null || stowed === undefined || stowed.length === 0 || ships.alive[c] === 0) continue;
        if (bodies.indexOf(ships.bodyIds[c]!) !== b) continue;
        const at = shipRebuild.rebuildFor(ships, c, ships.designs[c]!).at;
        for (const record of stowed) {
            const kg = stowedMass(record);
            const m = at[record.bay] ?? -1;
            const module = m >= 0 ? design.modules[m] : undefined;
            const r2 = module === undefined ? 0 : module.x * module.x + module.y * module.y;
            out.mass += kg;
            out.inertia += kg * r2;
        }
    }
}

/**
 * Work every ship's fighter bays, for this step: a bay no longer working
 * loses what it holds; one working mends and fills the one of its fighters
 * nearest ready, and lets out any that is ready and has a fight to go to,
 * one at a time, while nothing under control is in its doorway.
 */
export function tendBays(ships: Ships, world: World): void {
    const bodies = world.bodies;
    for (let c = 0; c < ships.stowed.length; c++) {
        // A bay with nothing in it may still have one to build.
        if ((ships.stowed[c] === null || ships.stowed[c]!.length === 0) && (ships.alive[c] === 0 || !keepsAny(ships, c))) continue;
        const stowed = (ships.stowed[c] ??= []);
        if (ships.alive[c] === 0) {
            for (const record of stowed) forget(ships, record);
            stowed.length = 0;
            continue;
        }
        const cb = bodies.indexOf(ships.bodyIds[c]!);
        if (cb < 0) continue;
        const design = ships.designs[c]!;
        const at = shipRebuild.rebuildFor(ships, c, design).at;
        // A bay gone, or one that can no longer hold them, loses what it holds.
        const mass = bodies.mass[cb]!;
        const inertia = bodies.inertia[cb]!;
        let lost = false;
        for (let k = stowed.length - 1; k >= 0; k--) {
            const m = at[stowed[k]!.bay] ?? -1;
            if (m >= 0 && ships.ownsAt(c, cb, m) && ships.left(c, cb, m, DamageEffect.Grip) > 0) continue;
            forget(ships, stowed[k]!);
            stowed.splice(k, 1);
            lost = true;
        }
        if (lost) {
            shipBreakup.settleMass(ships, bodies, cb);
            shipBreakup.discardFrom(ships, bodies, cb, mass, inertia);
        }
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

/** Bay `m` of carrier `c`, launch index `l`: mend and fill the fighter in it nearest ready, and let out one that is ready. */
function work(ships: Ships, world: World, c: number, cb: number, m: number, l: number): void {
    const bodies = world.bodies;
    const stowed = ships.stowed[c]!;
    let next: Stowed | null = null;
    let leaving: Stowed | null = null;
    for (const record of stowed) {
        if (record.bay !== l) continue;
        const loaded = isLoaded(ships, c, cb, m, record);
        if (record.work <= 0) record.building = false;
        if (record.work <= 0 && loaded && leaving === null && wantsOut(ships, bodies, c, cb, record)) leaving = record;
        if (record.work <= 0 && loaded) continue;
        if (next === null || nearer(record, next)) next = record;
    }
    if (leaving !== null && launch(ships, world, c, cb, m, leaving)) return;
    if (next === null) next = start(ships, c, cb, m, l);
    if (next === null) return;
    const spec = ships.designs[c]!.modules[m]!.spec;
    const working = ships.left(c, cb, m, DamageEffect.Grip);
    if (next.work > 0)
        mend(ships, bodies, cb, m, next, BAY_WORK_PER_VOLUME * ships.designs[c]!.modules[m]!.stats.interior * working * world.dt);
    else fill(ships, bodies, cb, m, next, spec, working * world.dt);
}

/** Whether ship `c` has a fighter bay that keeps any. */
function keepsAny(ships: Ships, c: number): boolean {
    for (const order of ships.launched[c]?.bays ?? []) if (order.keep > 0) return true;
    return false;
}

/** A record lost with its bay: the ship it was is gone for good. */
function forget(ships: Ships, record: Stowed): void {
    if (record.was >= 0) ships.stowedAboard[record.was] = -1;
}

/**
 * Start building a fighter in bay `m` of carrier `c`, launch index `l`, if it
 * keeps more than are in the fight and has room for one: a record owing its
 * whole build, which the bay works off as it mends, and fills once whole.
 * Only one at a time, only under control, and only anchored if it builds only
 * anchored.
 */
function start(ships: Ships, c: number, cb: number, m: number, l: number): Stowed | null {
    const order = ships.launched[c]?.bays?.find((o) => o.bay === l);
    if (order === undefined || !(order.keep > 0)) return null;
    for (const record of ships.stowed[c] ?? []) if (record.bay === l && record.building) return null;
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

/** A record of `design` in bay `l` of carrier `c`: whole and full, or owing its whole build and empty. */
function fresh(ships: Ships, c: number, l: number, design: ShipDesign, whole: boolean): Stowed {
    const n = design.modules.length;
    const fuel = new Float64Array(n);
    const metal = new Float64Array(n);
    const charge = new Float64Array(n);
    let work = 0;
    let owed = 0;
    let dry = 0;
    for (let k = 0; k < n; k++) {
        const module = design.modules[k]!;
        const kg = module.stats.structureMass + fittingOf(module.stats);
        if (whole) {
            fuel[k] = module.stats.fuel * fillOf(module.spec);
            metal[k] = module.stats.metal;
            charge[k] = module.stats.charge;
            dry += kg;
        } else {
            work += kg * buildWork(module.stats);
            owed += kg;
        }
    }
    return {
        bay: l,
        design,
        serial: ships.nextSerial(ships.team[c]!),
        name: "",
        override: undefined,
        fuel,
        metal,
        charge,
        work,
        owed: owed * (1 + REPAIR_WASTE),
        dry,
        was: -1,
        origin: c,
        originBay: l,
        building: false,
    };
}

/**
 * How many of the fighters bay `l` of carrier `c` set out with or built are
 * still in the fight: stowed anywhere, or flying under control and not
 * mission killed, or aboard a friend.
 */
export function fielded(ships: Ships, c: number, l: number): number {
    let count = 0;
    for (let t = 0; t < ships.stowed.length; t++) {
        for (const record of ships.stowed[t] ?? []) if (record.origin === c && record.originBay === l) count++;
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
    const orders = ships.launched[i]?.bays ?? [];
    if (orders.length === 0 || !ships.hasControl(i)) return false;
    const bodies = ships.bodyStore!;
    const b = bodies.indexOf(ships.bodyIds[i]!);
    if (b < 0) return false;
    const at = shipRebuild.rebuildFor(ships, i, ships.designs[i]!).at;
    for (const order of orders) {
        if (!(order.keep > 0)) continue;
        const design = ships.craftFor(i, order.bay, order.design);
        if (!fights(design)) continue;
        const m = at[order.bay] ?? -1;
        if (m < 0 || !(ships.left(i, b, m, DamageEffect.Grip) > 0)) continue;
        const core = design.modules[design.cores[0] ?? 0]!.stats;
        if (ships.metal.pieceHeld(b, m) >= (core.structureMass + fittingOf(core)) * (1 + REPAIR_WASTE)) return true;
    }
    return false;
}

/** Whether a fighter of `design` can fight: a gun, an engine fired as a weapon, or engines and a doctrine that rams. */
function fights(design: ShipDesign): boolean {
    return (
        design.turrets.length > 0 || design.weaponEngines.length > 0 || (design.doctrine.approach.ramRadii > 0 && design.engines.length > 0)
    );
}

/** Whether `a` is nearer ready than `b`: less work owed, then less to fill. */
function nearer(a: Stowed, b: Stowed): boolean {
    if (a.work !== b.work) return a.work < b.work;
    return stowedMass(a) > stowedMass(b);
}

/**
 * Put up to `joules` of the bay's work into what `record` is owed, paid for
 * in metal and charge from the bay's piece of hull as a pad's mending is.
 */
function mend(ships: Ships, bodies: Bodies, cb: number, m: number, record: Stowed, joules: number): void {
    const want = min(joules, record.work);
    if (!(want > 0)) return;
    const metalNeed = (record.owed * want) / record.work;
    const chargeNeed = want * REPAIR_ENERGY_PER_JOULE;
    const metal = metalNeed > 0 ? shipSupply.allowed(ships, Resource.Metal, cb, m, Claim.Pads, metalNeed) : 0;
    const charge = shipSupply.allowed(ships, Resource.Charge, cb, m, Claim.Pads, chargeNeed);
    const share = min(1, metalNeed > 0 ? metal / metalNeed : 1, charge / chargeNeed);
    if (!(share > 0)) return;
    const mass = bodies.mass[cb]!;
    const inertia = bodies.inertia[cb]!;
    const kg = ships.metal.drain(cb, m, metalNeed * share);
    shipSupply.took(ships, Resource.Metal, cb, m, Claim.Pads, kg);
    shipSupply.took(ships, Resource.Charge, cb, m, Claim.Pads, ships.power.drain(cb, m, chargeNeed * share));
    record.work = record.work - want * share < 1e-6 ? 0 : record.work - want * share;
    record.owed = record.work === 0 ? 0 : max(0, record.owed - kg);
    // What did not waste goes into the fighter; the waste is discarded.
    record.dry += kg / (1 + REPAIR_WASTE);
    shipBreakup.settleMass(ships, bodies, cb);
    shipBreakup.discardFrom(ships, bodies, cb, mass, inertia);
}

/** Fill `record` with fuel and metal at bay `spec`'s pump, and charge at its cabling, from what the carrier can spare, for `dt` of working. */
function fill(ships: Ships, bodies: Bodies, cb: number, m: number, record: Stowed, spec: ModuleSpec, dt: number): void {
    const pump = ships.hullDesign[cb]!.modules[m]!.stats.pumpRate * dt;
    const moved =
        pour(ships, Resource.Fuel, ships.fuel, cb, m, record.fuel, record.design, "fuel", pump) +
        pour(ships, Resource.Metal, ships.metal, cb, m, record.metal, record.design, "metal", pump);
    pour(ships, Resource.Charge, ships.power, cb, m, record.charge, record.design, "charge", DOCK_POWER_PER_METRE * spec.width * dt);
    if (moved > 0) shipBreakup.settleMass(ships, bodies, cb);
}

/** Up to `most` of resource `r` from the bay's piece of hull into `into`, each module of `design` to what it holds; how much. */
function pour(
    ships: Ships,
    r: Resource,
    store: Store,
    cb: number,
    m: number,
    into: Float64Array,
    design: ShipDesign,
    what: "fuel" | "metal" | "charge",
    most: number,
): number {
    let room = 0;
    for (let k = 0; k < into.length; k++) room += max(0, design.modules[k]!.stats[what] - into[k]!);
    const want = min(most, room);
    if (!(want > 0)) return 0;
    const taken = store.drain(cb, m, min(want, shipSupply.allowed(ships, r, cb, m, Claim.Pads, want)));
    shipSupply.took(ships, r, cb, m, Claim.Pads, taken);
    let left = taken;
    for (let k = 0; k < into.length && left > 0; k++) {
        const put = min(left, max(0, design.modules[k]!.stats[what] - into[k]!));
        into[k] = into[k]! + put;
        left -= put;
    }
    return taken;
}

/** Whether `record` holds what its doctrine leaves with, or all the carrier can spare of what it lacks and the carrier is not getting more. */
function isLoaded(ships: Ships, c: number, cb: number, m: number, record: Stowed): boolean {
    const approach = overriddenDoctrine(record.design.doctrine, record.override).approach;
    const coming = ships.isMoored(c);
    const lacks = (held: Float64Array, what: "fuel" | "metal" | "charge", share: number): boolean => {
        let h = 0;
        let full = 0;
        for (let k = 0; k < held.length; k++) {
            h += held[k]!;
            full += record.design.modules[k]!.stats[what];
        }
        return full > h && h < share * full;
    };
    const fuel =
        lacks(record.fuel, "fuel", approach.launchFuel) && (coming || ships.fuel.pieceHeld(cb, m) > shipSupply.fuelReserve(ships, cb, m));
    const metal =
        lacks(record.metal, "metal", approach.launchMetal) &&
        (coming || ships.metal.pieceHeld(cb, m) > shipSupply.metalReserve(ships, cb, m));
    const charge =
        lacks(record.charge, "charge", approach.launchCharge) &&
        (coming || ships.power.pieceHeld(cb, m) > shipSupply.chargeReserve(ships, cb, m));
    return !fuel && !metal && !charge;
}

/** Whether `record` has a fight to go to: an enemy under control within its `sortieRange` of its reach of its carrier. A fighter that cannot fight never waits. */
function wantsOut(ships: Ships, bodies: Bodies, c: number, cb: number, record: Stowed): boolean {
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
 * Let `record` out of bay `m` of carrier `c`: spawned just outside the door,
 * facing out and pushed off at `SLIPWAY_PUSH`, holding what it held stowed.
 * Not while a ship under control, with engines to move off with, is where it
 * would be; wreckage there does not stop it. Says whether it went.
 */
function launch(ships: Ships, world: World, c: number, cb: number, m: number, record: Stowed): boolean {
    const bodies = world.bodies;
    const design = record.design;
    const box = footprintOf(design);
    const door = doorway(bodies, cb, ships.hullDesign[cb]!, m, box);
    if (doorBlocked(ships, bodies, c, cb, door, box)) return false;
    // Its outline, not its centre of mass, centred in the doorway.
    const bx = (box.minX + box.maxX) / 2;
    const by = (box.minY + box.maxY) / 2;
    const ux = cos(door.angle);
    const uy = sin(door.angle);
    const x = door.x - (bx * ux - by * uy);
    const y = door.y - (bx * uy + by * ux);
    const stowed = ships.stowed[c]!;
    stowed.splice(stowed.indexOf(record), 1);
    const mc = bodies.mass[cb]!;
    const kg = stowedMass(record);
    shipBreakup.settleMass(ships, bodies, cb);
    const f = ships.spawn(world, {
        design,
        x,
        y,
        angle: door.angle,
        vx: door.vx + ux * SLIPWAY_PUSH,
        vy: door.vy + uy * SLIPWAY_PUSH,
        angularVel: bodies.angularVel[cb]!,
        team: ships.team[c]!,
        serial: record.serial,
        ...(record.name === "" ? {} : { name: record.name }),
    });
    const fb = bodies.indexOf(ships.bodyIds[f]!);
    for (let k = 0; k < design.modules.length; k++) {
        if (design.modules[k]!.stats.fuel > 0) ships.fuel.setHeld(fb, k, record.fuel[k]!);
        if (design.modules[k]!.stats.metal > 0 || record.metal[k]! > 0) ships.metal.setHeld(fb, k, record.metal[k]!);
        if (design.modules[k]!.stats.charge > 0) ships.power.setHeld(fb, k, record.charge[k]!);
    }
    shipBreakup.settleMass(ships, bodies, fb);
    // The push off, given back to the carrier.
    if (mc > 0) {
        const share = kg / movable(bodies.mass[cb]!);
        bodies.vx[cb] = bodies.vx[cb]! - share * ux * SLIPWAY_PUSH;
        bodies.vy[cb] = bodies.vy[cb]! - share * uy * SLIPWAY_PUSH;
    }
    if (record.override !== undefined) {
        ships.overrides[f] = record.override;
        ships.doctrines[f] = overriddenDoctrine(design.doctrine, record.override);
    }
    ships.home[f] = c;
    ships.partedAt[f] = world.tick;
    ships.landedReach[f] = shipSupply.fightReach(ships, f);
    ships.bayOrigin[f] = record.origin;
    ships.bayOriginBay[f] = record.originBay;
    if (record.was >= 0) {
        ships.successor[record.was] = f;
        ships.stowedAboard[record.was] = -1;
    }
    return true;
}

/** Whether a ship under control, with engines, other than carrier `c` and what is parked on it, reaches into the doorway at `door`. */
function doorBlocked(
    ships: Ships,
    bodies: Bodies,
    c: number,
    cb: number,
    door: { x: number; y: number; angle: number },
    box: Footprint,
): boolean {
    const halfX = (box.maxX - box.minX) / 2;
    const halfY = (box.maxY - box.minY) / 2;
    const ux = cos(door.angle);
    const uy = sin(door.angle);
    for (let o = 0; o < bodies.count; o++) {
        if (o === cb) continue;
        const ship = ships.shipByBody[o];
        if (ship === undefined || ship < 0 || ship === c || ships.parkedOn[ship] === c) continue;
        if (!ships.hasControl(ship) || ships.hasNoEngines(ship)) continue;
        const dx = bodies.x[o]! - door.x;
        const dy = bodies.y[o]! - door.y;
        const along = max(0, abs(dx * ux + dy * uy) - halfX);
        const across = max(0, abs(-dx * uy + dy * ux) - halfY);
        const r = bodies.radius[o]!;
        if (along * along + across * across < r * r) return true;
    }
    return false;
}

/** Whether ship `i` has a stowed fighter that can fight, for a battle's decision. */
export function holdsArmed(ships: Ships, i: number): boolean {
    for (const record of ships.stowed[i] ?? []) if (!record.building && fights(record.design)) return true;
    return false;
}

/** The record of ship `i`, while it is stowed, or null. */
export function stowedRecord(ships: Ships, i: number): Stowed | null {
    const c = ships.stowedAboard[i] ?? -1;
    if (c < 0) return null;
    for (const record of ships.stowed[c] ?? []) if (record.was === i) return record;
    return null;
}
