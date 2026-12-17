import type { Bodies } from "./bodies.js";
import { footprintOf, subDesign, type Footprint, type ShipDesign } from "./blueprint.js";
import { DAMAGE_ENERGY_PER_KG, DamageEffect, REPAIR_ENERGY_PER_JOULE, REPAIR_WASTE, repairWork, shedShare } from "./damage.js";
import { overriddenDoctrine, type DoctrineOverride } from "./doctrine.js";
import { abs, cos, length, max, min, sin } from "./math.js";
import { bayHoldsBox } from "./shipDecide.js";
import { BAY_WORK_PER_VOLUME, DOCK_POWER_PER_METRE, fillOf, partPriority, SLIPWAY_PUSH, type ModuleSpec } from "./modules.js";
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
import { modulePlace } from "./shipDocking.js";
import { URGE_REFERENCE, stoppingSpeed } from "./shipFlight.js";
import { NO_TARGET, STEER, movable, type Ships, type Spot } from "./ships.js";
import { WELD_SETTLE } from "./shipWeld.js";

/**
 * Fighter bays: a fighter flying in through a bay's door to be stowed, the
 * bay mending and filling what it holds, and letting it out again.
 *
 * **A stowed fighter is not a body.** The bay keeps a record of it (`Stowed`):
 * what it is built to, who it is, what each of its modules holds, and how far
 * each is from whole. Its weight rides in its carrier at the bay. Leaving, it
 * is a ship again, spawned just outside the door, as whole as the bay made it.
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
        const bay = ships.landingBay[i]!;
        if (ships.alive[i] === 0 || bay < 0 || ships.committed[i] === 1 || !ships.designs[i]!.fighter) continue;
        const c = ships.salvaging[i]!;
        if (c === NO_TARGET || ships.alive[c] === 0 || ships.partedAt[i]! > settled) continue;
        const host = ships.designs[c]!;
        if (host.modules[bay]?.spec.kind !== "fighterBay") continue;
        const b = bodies.indexOf(ships.bodyIds[i]!);
        const cb = bodies.indexOf(ships.bodyIds[c]!);
        if (b < 0 || cb < 0 || b === cb || ships.isParked(i) || !alone(ships, i, b)) continue;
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
    if (leaving !== null && launch(ships, world, c, cb, m, leaving)) return;
    if (next === null) next = start(ships, c, cb, m, l);
    if (next === null) return;
    const spec = ships.designs[c]!.modules[m]!.spec;
    const working = ships.left(c, cb, m, DamageEffect.Grip);
    if (next.work > 0) {
        mend(ships, bodies, cb, m, next, BAY_WORK_PER_VOLUME * ships.designs[c]!.modules[m]!.stats.interior * working * world.dt);
        // Building or mending keeps a battle from being called quiet.
        if (working > 0) ships.builtAt[c] = world.tick;
    }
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
 * it lacks built. Paid for from the bay's piece of
 * hull: `REPAIR_ENERGY_PER_JOULE` of charge for every joule of work, and the
 * metal it puts back with `REPAIR_WASTE` more, which is discarded.
 */
function mend(ships: Ships, bodies: Bodies, cb: number, m: number, record: Stowed, joules: number): void {
    // A joule of work puts back no more than a kilogram's worth of damage (`DAMAGE_ENERGY_PER_KG`).
    let metal = shipSupply.allowed(ships, Resource.Metal, cb, m, Claim.Bays, ((1 + REPAIR_WASTE) * joules) / DAMAGE_ENERGY_PER_KG);
    let charge = shipSupply.allowed(ships, Resource.Charge, cb, m, Claim.Bays, joules * REPAIR_ENERGY_PER_JOULE);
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
    shipSupply.took(ships, Resource.Metal, cb, m, Claim.Bays, ships.metal.drain(cb, m, usedMetal));
    shipSupply.took(ships, Resource.Charge, cb, m, Claim.Bays, ships.power.drain(cb, m, usedWork * REPAIR_ENERGY_PER_JOULE));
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
    const taken = store.drain(cb, m, min(want, shipSupply.allowed(ships, r, cb, m, Claim.Bays, want)));
    shipSupply.took(ships, r, cb, m, Claim.Bays, taken);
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
 * facing out and pushed off at `SLIPWAY_PUSH`, as whole as it is, its damage
 * and missing fittings carried, and holding what it held stowed. One lacking
 * modules comes out without them, built towards its whole design. Not while a
 * ship under control, with engines to move off with, is where it would be;
 * wreckage there does not stop it. Says whether it went.
 */
function launch(ships: Ships, world: World, c: number, cb: number, m: number, record: Stowed): boolean {
    const bodies = world.bodies;
    const design = record.design;
    const box = footprintOf(design);
    const door = doorway(bodies, cb, ships.hullDesign[cb]!, m, box);
    if (doorBlocked(ships, bodies, c, cb, door, box)) return false;
    const kept: number[] = [];
    for (let l = 0; l < design.modules.length; l++) if (there(record, l)) kept.push(l);
    if (kept.length === 0) return false;
    const out = kept.length === design.modules.length ? design : subDesign(design, kept);
    // Its outline, not its centre of mass, centred in the doorway.
    const bx = (box.minX + box.maxX) / 2;
    const by = (box.minY + box.maxY) / 2;
    const ux = cos(door.angle);
    const uy = sin(door.angle);
    // Placed by its whole design's origin, so a part one sits where it would in the whole.
    const ox = out.centreOfMassX - design.centreOfMassX - bx;
    const oy = out.centreOfMassY - design.centreOfMassY - by;
    const x = door.x + (ox * ux - oy * uy);
    const y = door.y + (ox * uy + oy * ux);
    const stowed = ships.stowed[c]!;
    stowed.splice(stowed.indexOf(record), 1);
    const kg = stowedMass(record);
    shipBreakup.settleMass(ships, bodies, cb);
    const f = ships.spawn(world, {
        design: out,
        x,
        y,
        angle: door.angle,
        vx: door.vx + ux * SLIPWAY_PUSH,
        vy: door.vy + uy * SLIPWAY_PUSH,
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
    // The push off, given back to the carrier.
    const share = kg / movable(bodies.mass[cb]!);
    bodies.vx[cb] = bodies.vx[cb]! - share * ux * SLIPWAY_PUSH;
    bodies.vy[cb] = bodies.vy[cb]! - share * uy * SLIPWAY_PUSH;
    if (record.override !== undefined) {
        ships.overrides[f] = record.override;
        ships.doctrines[f] = overriddenDoctrine(design.doctrine, record.override);
    }
    ships.home[f] = c;
    ships.partedAt[f] = world.tick;
    // Drifting out, its engines off while they would burn the carrier, as off a slipway.
    ships.clearing[f] = c;
    ships.clearingSince[f] = world.tick;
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
        // One it let out still drifting clear, whose engines would light on the next as it came out.
        if (ships.clearing[ship] === c) return true;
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

/** Whether a fighter of `design`, flown by `override`, can fight: a gun, an engine fired as a weapon, or engines and a doctrine that rams. */
function fights(design: ShipDesign, override: DoctrineOverride | undefined): boolean {
    if (design.turrets.length > 0 || design.weaponEngines.length > 0) return true;
    return overriddenDoctrine(design.doctrine, override).approach.ramRadii > 0 && design.engines.length > 0;
}

/** Whether ship `i` has a stowed fighter that can fight, for a battle's decision. */
export function holdsArmed(ships: Ships, i: number): boolean {
    for (const record of ships.stowed[i] ?? []) if (!record.building && fights(record.design, record.override)) return true;
    return false;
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
 * keeps more than are in the fight and has room for one: a record with
 * nothing of it built, which the bay builds as it mends, and fills once whole.
 * Only one at a time, only under control, and only anchored if it builds only
 * anchored.
 */
function start(ships: Ships, c: number, cb: number, m: number, l: number): Stowed | null {
    const orders = ships.launched[c]?.bays ?? [];
    let k = 0;
    while (k < orders.length && orders[k]!.bay !== l) k++;
    const order = orders[k];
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
    return record;
}

/**
 * How many of the fighters bay `l` of carrier `c` set out with or built are
 * still in the fight: stowed anywhere, or under control and either not
 * mission killed or moored.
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
    for (const record of ships.stowed[c] ?? []) if (record.was === i) return record;
    return null;
}

/** Whether a stowed record's fighter can fight: for a match, which counts it only while it could. */
export function recordFights(record: Stowed): boolean {
    return fights(record.design, record.override);
}
