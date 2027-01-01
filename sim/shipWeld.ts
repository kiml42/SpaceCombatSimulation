import { TubeFlow } from "./clawTubes.js";
import { Bodies } from "./bodies.js";
import { weldDesigns, type ShipDesign, type DockAt } from "./blueprint.js";
import { DamageEffect, DISASSEMBLY_WASTE } from "./damage.js";
import { clamp, cos, max, min, sin } from "./math.js";
import type { World } from "./world.js";
import { type Contacts, CLAW_ALIGN, CLAW_GRIP_DEPTH, CLAW_STILL, CLAW_STRENGTH, OUTLET_A, OUTLET_B, Stab } from "./collision.js";
import { clawReach, type ModuleSpec } from "./modules.js";
import { CLAW_SPEED_MAX, workingClaw } from "./shipClaw.js";
import * as shipRebuild from "./shipRebuild.js";
import { type Ships, REST_SPEED, REST_TIME } from "./ships.js";
import * as shipSupply from "./shipSupply.js";
import * as shipBreakup from "./shipBreakup.js";
import * as shipForage from "./shipForage.js";
import * as shipBuild from "./shipBuild.js";
import { PORT_SPEED } from "./shipDocking.js";
import { ROBOT_SPENT } from "./shipRobots.js";

/**
 * Welding: two hulls that meet slowly enough, or a claw that closes on what its
 * bow meets, become one body flown by both.
 */

/** How often a claw with its arms in takes a sound module, a second, pressed as firmly as helps. */
export const CLAW_GRIP_RATE = 6;

/** How hard a claw must be pressed in to close as readily as it can, newtons per metre of its width, and its share of `CLAW_GRIP_RATE` barely touching. */
export const CLAW_FIRM = 2e4;
export const CLAW_LOOSE = 0.3;

/** A claw's share of `CLAW_GRIP_RATE` coming in as hard as its arms can stop. */
export const CLAW_DRIVEN = 0.2;

/** Seconds a pilot leans on a claw that is in, for it to close, before backing off to come again. */
const CLAW_LEAN_TIME = 2;

/**
 * Seconds a hull that has just come apart must drift before it can hook
 * again. A break leaves both faces torn and touching, and without this the
 * pieces would catch each other again on the next step.
 */
export const WELD_SETTLE = 2;

/**
 * How fast a claw with no robots melts fuel out of the rock it grips, kg/s,
 * and the charge each kilogram takes, J: it heats the rock round the ice too,
 * and keeps none of the ore. First guesses, slower and far dearer than robots.
 */
export const CLAW_HEAT_RATE = 1;

export const CLAW_HEAT_ENERGY = 5e6;

/**
 * Closing speed at or below which a ragged edge hooks rather than glancing
 * off, m/s — a drift, not a ram. A dial, in ROADMAP.md §12 with the others.
 */
export const WELD_SPEED = 2;

/** How near a claw's arms must be to `CLAW_GRIP_DEPTH` to close there, as a share of it: slowing to it, they only near it. */
const CLAW_DEEP_ENOUGH = 0.9;

/**
 * How often, a second, a claw with its arms in closes on a module left at
 * `integrity`, pressed in with `force` newtons per metre of its width:
 * oftener the more torn the module, and the firmer it is pressed up to
 * `CLAW_FIRM`, but less the nearer it comes to driving its block home, which
 * it does at an `over` of 1. So one leant on takes hold, and one that bounces seldom does.
 */
export function clawRate(integrity: number, force: number, over: number): number {
    const worn = 1 - clamp(integrity, 0, 1);
    const firm = CLAW_LOOSE + (1 - CLAW_LOOSE) * min(1, force / CLAW_FIRM);
    return CLAW_GRIP_RATE * (1 + worn) * firm * (1 - (1 - CLAW_DRIVEN) * min(1, over));
}

/** What a claw's arms have left to stop body `o` with, `depth` metres in, as a share of what is needed: at 1 its block is driven home. */
function overshoot(bodies: Bodies, b: number, o: number, spec: ModuleSpec, depth: number, closing: number): number {
    const left = CLAW_STRENGTH * spec.width * (clawReach(spec) - depth) * (bodies.invMass[b]! + bodies.invMass[o]!);
    return left > 0 ? (0.5 * closing * closing) / left : 1;
}

/** Note that ship `i`'s arms are in what it came for at `tick`, and say whether its pilot still leans on them. */
function leans(ships: Ships, i: number, tick: number, dt: number): boolean {
    if (ships.clawInAt[i]! < tick - 1) ships.clawInFrom[i] = tick;
    ships.clawInAt[i] = tick;
    return tick - ships.clawInFrom[i]! < CLAW_LEAN_TIME / dt;
}

/** A claw driven in past the depth it closes at bends its arms: the work of stopping it from there is damage to it. */
function bendArms(ships: Ships, b: number, m: number, depth: number, closing: number, impulse: number): void {
    const spec = ships.hullDesign[b]!.modules[m]!.spec;
    if (closing > CLAW_STILL && depth > CLAW_GRIP_DEPTH * clawReach(spec)) ships.damage.absorb(b, m, impulse * closing);
}

/** Share of a gripped module's capacity the jaws take as they close. */
export const CLAW_BITE = 0.1;

/** How much of the smaller module's narrower side a hooked edge catches. */
const HOOK_SHARE = 0.5;

/** Cosine of how far from face to face two ports may meet and still mate: 30°. */
const PORT_ALIGN = 0.8660254037844386;

/**
 * Hook together the hulls this step's slow contacts pressed a ragged edge
 * into, and say how many pairs became one.
 *
 * Torn metal catches where a clean hull would glance off, so a contact
 * closing at no more than `WELD_SPEED` where either module is ragged
 * (`Damage.ragged`) makes the two bodies one, held by a seam. A ship hooked
 * onto a wreck carries it and gains nothing it can use, since command never
 * crosses a seam. Two ships hooked together both ride the one body, each
 * flying and fighting with what it brought, so they pull against each other.
 * A seam holds and tears like any weld, so a blow can part them again.
 *
 * **A claw closes on what its bow meets**, sound or torn, at up to
 * `CLAW_SPEED_MAX` and by chance (`clawRate`), and its seam holds
 * `DOCK_HOLD` times harder and carries a fuel line (`pump`).
 *
 * Every weld *removes* a body rather than holding two in a lasting contact.
 */
export function weld(ships: Ships, world: World, contacts: Contacts): number {
    const bodies = world.bodies;
    ships.bodyStore = bodies;
    let welded = 0;
    // Made only on a weld, which is rare, so a quiet step allocates nothing.
    let joined = null as Set<number> | null;
    const settled = world.tick - WELD_SETTLE / world.dt;
    const probe = ships.probe?.ship ?? -1;
    for (let k = 0; k < contacts.count; k++) {
        const a = contacts.a[k]!;
        const b = contacts.b[k]!;
        const i = ships.shipAt(bodies, a);
        const j = ships.shipAt(bodies, b);
        // Nothing takes hold of an FTL probe: it all bounces off.
        if (probe >= 0 && (i === probe || j === probe)) continue;
        // A pilot pressed against its source has to stand off and come again, but leans a while on a claw that is in.
        const inA = contacts.stab[k] === Stab.A;
        const inB = contacts.stab[k] === Stab.B;
        if (i >= 0 && j >= 0 && ships.salvaging[i] === j && !(inA && leans(ships, i, world.tick, world.dt)))
            ships.touchedSource[i] = world.tick;
        if (i >= 0 && j >= 0 && ships.salvaging[j] === i && !(inB && leans(ships, j, world.tick, world.dt)))
            ships.touchedSource[j] = world.tick;
        if (inA) bendArms(ships, a, contacts.moduleA[k]!, contacts.depth[k]!, contacts.closing[k]!, contacts.impulse[k]!);
        else if (inB) bendArms(ships, b, contacts.moduleB[k]!, contacts.depth[k]!, contacts.closing[k]!, contacts.impulse[k]!);
        // Pressed together, slowly: touching or drifting apart hooks nothing,
        // but for a claw stabbing in, which closes once its arms are deep enough or have stopped.
        const closing = contacts.closing[k]!;
        const stab = contacts.stab[k]!;
        // Rock meeting rock is judged by how fast it met, before giving slowed it.
        if (i >= 0 && j >= 0 && ships.isAsteroid(i) && ships.isAsteroid(j)) {
            rockTouch(ships, i, closing, world.tick);
            rockTouch(ships, j, closing, world.tick);
        }
        // Robots weld on loose wreckage lying slowly against their hull, to take it apart.
        const salvager = closing > WELD_SPEED ? -1 : salvages(ships, a, i, b, j) ? a : salvages(ships, b, j, a, i) ? b : -1;
        const salvage = salvager >= 0;
        // Wreckage come to rest on rock lodges there, for whoever mines the rock to take apart,
        // and so does a ship of any kind that has lain still against it a while.
        const restA = rests(ships, bodies, world, k, contacts, a, i, b, j);
        const restB = rests(ships, bodies, world, k, contacts, b, j, a, i);
        const lodged = closing <= WELD_SPEED && (lodges(ships, a, i, j) || lodges(ships, b, j, i) || restA || restB);
        if (stab !== Stab.A && stab !== Stab.B && !salvage && !lodged && (!(closing > 0) || closing > CLAW_SPEED_MAX)) continue;
        if (i < 0 || j < 0 || joined?.has(i) === true || joined?.has(j) === true) continue;
        if (ships.partedAt[i]! > settled || ships.partedAt[j]! > settled) continue;
        if (ships.damage.isProtected(a) || ships.damage.isProtected(b)) continue;
        // Nothing joins a hull parked on a pad: it would lose its pad. One moored
        // keeps its body and its grip, so may weld on what it salvages.
        if (ships.isParkedBody(a) && !(a === salvager && ships.mooredClaw[i]! >= 0)) continue;
        if (ships.isParkedBody(b) && !(b === salvager && ships.mooredClaw[j]! >= 0)) continue;
        const ma = contacts.moduleA[k]!;
        const mb = contacts.moduleB[k]!;
        // A claw closes on what its bow meets, ragged or not.
        const nx = contacts.nx[k]!;
        const ny = contacts.ny[k]!;
        let claw: "a" | "b" | null = null;
        const depth = contacts.depth[k]!;
        const force = contacts.impulse[k]! / world.dt;
        // Nor does a claw close on a barrel, a lens or another's arms.
        const outlet = contacts.outlet[k]!;
        if (stab === Stab.A && (outlet & OUTLET_B) === 0 && grips(ships, world, a, ma, b, mb, nx, ny, depth, closing, force)) claw = "a";
        else if (stab === Stab.B && (outlet & OUTLET_A) === 0 && grips(ships, world, b, mb, a, ma, -nx, -ny, depth, closing, force))
            claw = "b";
        // A barrel, a lens or a claw's arms do not tear in a way that hooks.
        if (claw === null && outlet !== 0) continue;
        // Two ports nudged face to face mate, when one ship was making for the other.
        const port = claw === null && mates(ships, world, a, ma, b, mb, closing);
        // Rock meeting rock slowly sticks, as rubble does, torn or not; a minor
        // onto a major rides its rail, and two majors never meet on one.
        const pinnedA = bodies.pinned[a] === 1;
        const pinnedB = bodies.pinned[b] === 1;
        const rubble = claw === null && ships.isAsteroid(i) && ships.isAsteroid(j) && !(pinnedA && pinnedB);
        if (rubble && max(ships.rockMet[i]!, ships.rockMet[j]!) > WELD_SPEED) continue;
        // Nothing else but a claw or lodged wreckage holds on to an asteroid nothing moves.
        if ((pinnedA || pinnedB) && claw === null && !rubble && !lodged) continue;
        if (claw === null && !port && !rubble && !salvage && !lodged) {
            if (closing > WELD_SPEED) continue;
            if (!ships.damage.ragged(a, ma) && !ships.damage.ragged(b, mb)) continue;
            // One bringing its claw to the other shakes free to come again, rather than be held by whatever caught.
            if (clawsAt(ships, i, a, j) || clawsAt(ships, j, b, i)) continue;
        }
        // A claw on an asteroid moors to it, keeping its own body, rather than becoming one with it.
        if (claw !== null) {
            const holderBody = claw === "a" ? a : b;
            const rockBody = claw === "a" ? b : a;
            const holder = ships.pilotAt(holderBody, claw === "a" ? ma : mb);
            const rock = ships.pilotAt(rockBody, claw === "a" ? mb : ma);
            if (rock >= 0 && ships.isAsteroid(rock)) {
                // Only a ship flying its own body moors: one riding another's has no body of its own to pin.
                if (holder < 0 || ships.shipByBody[holderBody] !== holder) continue;
                shipForage.moor(ships, bodies, holder, rock, claw === "a" ? ma : mb, contacts.x[k]!, contacts.y[k]!);
                joined ??= new Set<number>();
                joined.add(i);
                joined.add(j);
                settlePair(contacts, k);
                welded++;
                continue;
            }
        }
        // A salvager keeps its body; rock what lodges on it; a pinned major its body and
        // its rail; otherwise a flown hull keeps its body; two wrecks keep the older's slot.
        const swap = salvage
            ? salvager === b
            : lodged
              ? ships.isAsteroid(j)
              : pinnedB || (!pinnedA && ships.derelict[i] === 1 && ships.derelict[j] === 0);
        // Whatever is moored to either rock stays where it is on the one they make.
        if (rubble) shipForage.holdMoorings(ships, bodies, [i, j]);
        const dock: DockAt | null = port
            ? { at: swap ? "b" : "a", kind: "port" }
            : claw === null
              ? null
              : { at: (claw === "a") !== swap ? "a" : "b", kind: "claw" };
        if (swap) merge(ships, world, j, i, mb, ma, dock);
        else merge(ships, world, i, j, ma, mb, dock);
        if (rubble) shipForage.rebaseMoorings(ships, bodies);
        joined ??= new Set<number>();
        joined.add(i);
        joined.add(j);
        settlePair(contacts, k);
        welded++;
    }
    return welded;
}

/** Two bodies now joined, at contact `k`: what was between them is no blow to answer, at that contact or any other they had. */
function settlePair(contacts: Contacts, k: number): void {
    const a = contacts.a[k]!;
    const b = contacts.b[k]!;
    for (let n = 0; n < contacts.count; n++) if (contacts.a[n] === a && contacts.b[n] === b) contacts.impulse[n] = 0;
}

/**
 * Whether ship `i`, flying body `a`, would weld on ship `j`, flying body `b`:
 * `i` under control with robots aboard, `j` neither rock nor anyone's to fly or mend.
 */
export function salvages(ships: Ships, a: number, i: number, b: number, j: number): boolean {
    if (i < 0 || j < 0 || !ships.hasControl(i) || ships.hasControl(j) || ships.isAsteroid(i) || ships.isAsteroid(j)) return false;
    return shipRebuild.hasRobots(ships, a, i) && !shipRebuild.hasRobots(ships, b, j);
}

/**
 * Note ship `i`, on body `a`, touching asteroid `rock`, on body `b`, at
 * contact `k`, and say whether it has now lain still against it for
 * `REST_TIME`: under `REST_SPEED` where they touch, through a run of
 * touching steps.
 */
export function rests(
    ships: Ships,
    bodies: Bodies,
    world: World,
    k: number,
    contacts: Contacts,
    a: number,
    i: number,
    b: number,
    rock: number,
): boolean {
    if (i < 0 || rock < 0 || ships.isAsteroid(i) || !ships.isAsteroid(rock)) return false;
    const tick = world.tick;
    const x = contacts.x[k]!;
    const y = contacts.y[k]!;
    const ax = x - bodies.x[a]!;
    const ay = y - bodies.y[a]!;
    const bx = x - bodies.x[b]!;
    const by = y - bodies.y[b]!;
    const vx = bodies.vx[a]! - bodies.angularVel[a]! * ay - (bodies.vx[b]! - bodies.angularVel[b]! * by);
    const vy = bodies.vy[a]! + bodies.angularVel[a]! * ax - (bodies.vy[b]! + bodies.angularVel[b]! * bx);
    if (vx * vx + vy * vy > REST_SPEED * REST_SPEED) {
        ships.restFrom[i] = tick;
        ships.restAt[i] = tick;
        return false;
    }
    if (ships.restAt[i]! < tick - 1) ships.restFrom[i] = tick;
    ships.restAt[i] = tick;
    return tick - ships.restFrom[i]! >= REST_TIME / world.dt;
}

/** Whether ship `i`, on body `a`, is wreckage that lodges on asteroid `rock`: no one's to fly or mend. */
export function lodges(ships: Ships, a: number, i: number, rock: number): boolean {
    if (i < 0 || rock < 0 || ships.isAsteroid(i) || !ships.isAsteroid(rock)) return false;
    return !ships.hasControl(i) && !shipRebuild.hasRobots(ships, a, i);
}

/** Note asteroid `i` touching rock at `closing` m/s at `tick`: the fastest of a run of touching steps, afresh after a step apart. */
export function rockTouch(ships: Ships, i: number, closing: number, tick: number): void {
    if (ships.rockMetAt[i]! < tick - 1) ships.rockMet[i] = 0;
    ships.rockMetAt[i] = tick;
    if (closing > ships.rockMet[i]!) ships.rockMet[i] = closing;
}

/**
 * Whether port `ma` of body `a` and port `mb` of body `b` mate: both still
 * working, worked by two friends both under control, met within 30° of face
 * to face at no more than `PORT_SPEED`, and one of the two making for
 * exactly this pair of ports.
 */
export function mates(ships: Ships, world: World, a: number, ma: number, b: number, mb: number, closing: number): boolean {
    if (closing > PORT_SPEED) return false;
    const da = ships.hullDesign[a];
    const db = ships.hullDesign[b];
    if (da === null || da === undefined || db === null || db === undefined) return false;
    const sa = da.modules[ma]!.spec;
    const sb = db.modules[mb]!.spec;
    if (sa.kind !== "port" || sb.kind !== "port") return false;
    const i = ships.pilotAt(a, ma);
    const j = ships.pilotAt(b, mb);
    if (i < 0 || j < 0 || i === j || ships.hostile(i, j) || ships.team[i] !== ships.team[j]) return false;
    if (!ships.hasControl(i) || !ships.hasControl(j)) return false;
    if (!(ships.left(i, a, ma, DamageEffect.Grip) > 0) || !(ships.left(j, b, mb, DamageEffect.Grip) > 0)) return false;
    const bodies = world.bodies;
    const fa = bodies.angle[a]! + (sa.angle ?? 0);
    const fb = bodies.angle[b]! + (sb.angle ?? 0);
    if (cos(fa - fb) > -PORT_ALIGN) return false;
    const wants = (s: number, t: number, own: number, theirs: number): boolean =>
        ships.salvaging[s] === t &&
        ships.ownPort[s] === own &&
        ships.dockPort[s] === theirs &&
        !shipSupply.threatened(ships, bodies, s, s === i ? b : a, true);
    return wants(i, j, ma, mb) || wants(j, i, mb, ma);
}

/** Whether ship `s`, on body `b`, is bringing a claw that can still close to ship `t`. */
function clawsAt(ships: Ships, s: number, b: number, t: number): boolean {
    return ships.salvaging[s] === t && workingClaw(ships, s, b) >= 0;
}

/**
 * Whether module `m` of body `b` is a claw that closes on module `mo` of
 * body `o`, met along `nx`, `ny` (pointing from the claw into what it met)
 * its arms `depth` in and sinking at `closing` m/s: once they are
 * `CLAW_GRIP_DEPTH` of their reach in, or have stopped short of it. Rolls for it every step they stay in (`clawRate`), so only a claw
 * that could take asks the battle's generator anything. Taking bites the module it closes on.
 *
 * A claw goes for wrecks and enemies, never a friend still under control,
 * and only for fuel it has room for, or for a wreck its ship's robots could
 * take apart into metal it has room for. Told to scavenge that one, it needs no room.
 */
export function grips(
    ships: Ships,
    world: World,
    b: number,
    m: number,
    o: number,
    mo: number,
    nx: number,
    ny: number,
    depth: number,
    closing: number,
    force: number,
): boolean {
    const design = ships.hullDesign[b];
    if (design === null || design === undefined) return false;
    const spec = design.modules[m]!.spec;
    if (spec.kind !== "claw") return false;
    if (depth < CLAW_DEEP_ENOUGH * CLAW_GRIP_DEPTH * clawReach(spec) && closing > CLAW_STILL) return false;
    if (!(ships.damage.remaining(b, m, DamageEffect.Grip) > 0)) return false;
    const bodies = world.bodies;
    const facing = bodies.angle[b]! + (spec.angle ?? 0);
    if (nx * cos(facing) + ny * sin(facing) < CLAW_ALIGN) return false;
    const holder = ships.pilotAt(b, m);
    const held = ships.pilotAt(o, mo);
    if (holder < 0 || held < 0 || holder === held) return false;
    const friend = !shipForage.drinkable(ships, holder, held);
    if (friend && !shipForage.sentToDrink(ships, holder, held)) return false;
    // A friend still flying gives only what it holds above its own reserve.
    const told = shipForage.toldToHold(ships, holder, held);
    const fuelRoom = told || ships.fuel.pieceRoom(b, m) > 0;
    const metalRoom = told || ships.metal.pieceRoom(b, m) > 0;
    const drinks = fuelRoom && ships.fuel.pieceHeld(o, mo) > (friend ? shipSupply.fuelReserve(ships, o, mo) : 0);
    // Rock is mined for its ice as well as its ore, and a claw alone can melt the ice out.
    const rock = ships.hullDesign[o]?.modules[mo]?.spec;
    const ice = rock?.kind === "rock" ? (rock.ice ?? 0) : 0;
    const heats = ice > 0 && fuelRoom && ships.power.pieceHeld(b, m) > 0;
    const strips =
        (metalRoom || (ice > 0 && fuelRoom)) &&
        shipForage.strippableWreck(ships, holder, held) &&
        shipRebuild.canStrip(ships, b, holder, m, world.dt);
    if (!drinks && !strips && !heats && !shipBuild.wantsAnchor(ships, bodies, holder)) return false;
    // One anchoring to build holds its ground: let go, it would only come back to the rock.
    if (!ships.sentTo(holder) && !shipBuild.wantsAnchor(ships, bodies, holder) && shipSupply.threatened(ships, bodies, holder, o, false))
        return false;
    const over = overshoot(bodies, b, o, spec, depth, closing);
    if (world.rng.nextFloat() >= clawRate(ships.damage.integrity(o, mo), force / spec.width, over) * world.dt) return false;
    const capacity = ships.damage.capacityLeft(o, mo) + ships.damage.absorbedAt(o, mo);
    ships.damage.absorb(o, mo, CLAW_BITE * capacity);
    ships.lettingGo[holder] = 0;
    ships.clawTubes.hold(b, m);
    return true;
}

/**
 * A claw melting fuel out of the rock it grips, for `dt` seconds of its
 * working: as fast as `CLAW_HEAT_RATE`, its piece's tanks have room and its
 * charge pays for, the rock it heats taken off whatever it gives. Says
 * whether it melted any, or will once its tube is through.
 */
export function heat(ships: Ships, b: number, design: ShipDesign, claw: number, held: number, dt: number): boolean {
    const spec = design.modules[held]!.spec;
    if (spec.kind !== "rock") return false;
    const ice = (spec.ice ?? 0) * (1 - DISASSEMBLY_WASTE);
    if (!(ice > 0) || !(dt > 0)) return false;
    const left = design.modules[held]!.stats.mass - ships.damage.unbuiltAt(b, held);
    let fuel = min(CLAW_HEAT_RATE * dt, ships.fuel.pieceRoom(b, claw), left * ice);
    fuel = min(fuel, ships.power.pieceHeld(b, claw) / CLAW_HEAT_ENERGY);
    if (!(fuel > ROBOT_SPENT)) return false;
    if (!ships.clawTubes.ready(b, claw)) return true;
    ships.clawTubes.carry(b, claw, TubeFlow.Ice);
    ships.power.drain(b, claw, fuel * CLAW_HEAT_ENERGY);
    ships.damage.unfit(b, held, fuel / ice);
    ships.fuel.add(b, claw, fuel);
    return true;
}

/**
 * Make `other` part of `keep`, hooked where module `mk` of one met module
 * `mo` of the other. Momentum and angular momentum come out as they went in:
 * one rigid body moving as the two did between them.
 */
export function merge(ships: Ships, world: World, keep: number, other: number, mk: number, mo: number, dock: DockAt | null = null): void {
    const bodies = world.bodies;
    shipBreakup.settleShed(ships, bodies);
    const idK = ships.bodyIds[keep]!;
    const bk = bodies.indexOf(idK);
    const bo = bodies.indexOf(ships.bodyIds[other]!);
    const dk = ships.designs[keep]!;
    const dO = ships.designs[other]!;

    // The other's blueprint frame, in the keeper's.
    const angleK = bodies.angle[bk]!;
    const turn = bodies.angle[bo]! - angleK;
    const ck = cos(angleK);
    const sk = sin(angleK);
    const ct = cos(turn);
    const st = sin(turn);
    const wx = bodies.x[bo]! - bodies.x[bk]!;
    const wy = bodies.y[bo]! - bodies.y[bk]!;
    const dx = dk.centreOfMassX + (wx * ck + wy * sk) - (dO.centreOfMassX * ct - dO.centreOfMassY * st);
    const dy = dk.centreOfMassY + (-wx * sk + wy * ck) - (dO.centreOfMassX * st + dO.centreOfMassY * ct);
    const specK = dk.modules[mk]!.spec;
    const specO = dO.modules[mo]!.spec;
    // A dock holds across the whole of its part; torn metal catches on part of an edge.
    const width =
        dock === null
            ? HOOK_SHARE * min(min(specK.length, specK.width), min(specO.length, specO.width))
            : dock.at === "a"
              ? specK.width
              : specO.width;
    const design = weldDesigns(dk, dO, dx, dy, turn, mk, mo, width, dock);

    const massK = bodies.mass[bk]!;
    const massO = bodies.mass[bo]!;
    const total = massK + massO;
    const cx = bodies.x[bk]! + (design.centreOfMassX - dk.centreOfMassX) * ck - (design.centreOfMassY - dk.centreOfMassY) * sk;
    const cy = bodies.y[bk]! + (design.centreOfMassX - dk.centreOfMassX) * sk + (design.centreOfMassY - dk.centreOfMassY) * ck;
    // A pinned keeper goes on as its rail has it, whatever joins it.
    const pinned = bodies.pinned[bk] === 1;
    const vx = pinned ? bodies.vx[bk]! : (massK * bodies.vx[bk]! + massO * bodies.vx[bo]!) / total;
    const vy = pinned ? bodies.vy[bk]! : (massK * bodies.vy[bk]! + massO * bodies.vy[bo]!) / total;
    // About the new centre: each body's own spin, and its motion around it.
    const spinOf = (body: number, mass: number): number =>
        bodies.inertia[body]! * bodies.angularVel[body]! +
        mass * ((bodies.x[body]! - cx) * bodies.vy[body]! - (bodies.y[body]! - cy) * bodies.vx[body]!);
    const angular = spinOf(bk, massK) + spinOf(bo, massO);

    bodies.x[bk] = cx;
    bodies.y[bk] = cy;
    bodies.vx[bk] = vx;
    bodies.vy[bk] = vy;
    bodies.setMass(idK, design.mass);
    bodies.setInertia(idK, design.inertia);
    bodies.angularVel[bk] = angular / design.inertia;
    bodies.radius[bk] = design.radius;

    // Who works what: a wreck is nobody's once a second pilot is aboard, and a
    // ship alone keeps working all of it.
    const n = dk.modules.length;
    const flown = ships.derelict[other] === 0;
    const staying = ships.ridersOf(bodies, bk);
    const moving = flown ? ships.ridersOf(bodies, bo) : [];
    const wasK = ships.pilots[bk] ?? null;
    const wasO = ships.pilots[bo] ?? null;
    let pilots: Int32Array | null = null;
    if (flown || wasK !== null) {
        pilots = new Int32Array(design.modules.length);
        for (let m = 0; m < n; m++) pilots[m] = wasK === null ? keep : wasK[m]!;
        for (let m = n; m < pilots.length; m++) pilots[m] = !flown ? -1 : wasO === null ? other : wasO[m - n]!;
    }

    shipBreakup.adopt(
        ships,
        keep,
        bk,
        design,
        (m) => (m < n ? keep : other),
        (m) => (m < n ? m : m - n),
    );
    ships.pilots[bk] = pilots;
    // Spun up against the inertia the fuel left aboard gives it.
    bodies.angularVel[bk] = angular / bodies.inertia[bk]!;

    const gone = ships.bodyIds[other]!;
    ships.damage.forget(bo);
    ships.fuel.forget(bo);
    ships.metal.forget(bo);
    ships.power.forget(bo);
    ships.robots.forget(bo);
    ships.clawTubes.forget(bo);
    ships.shipByBody[bo] = -1;
    ships.pilots[bo] = null;
    ships.sides[bo] = null;
    ships.paint[bo] = null;
    // Everyone already aboard takes the new design, wreckage hooked on or not:
    // a ship left on the old one would be drawn, aimed and fired from a layout
    // the body no longer has.
    for (const r of staying) if (r !== keep) ships.board(r, keep);
    if (flown) {
        const old = ships.turretIndex[other]!;
        for (let t = 0; t < old.length; t++) ships.turrets.remove(old[t]!);
        for (const r of moving) ships.board(r, keep);
    } else {
        // Gone as a ship, what it was told to scavenge is now part of whoever holds it (`shipClaw.heldBy`).
        for (const r of staying)
            for (const order of ships.orders[r]!) if (order.errand === "scavenge" && order.target === other) order.target = r;
        ships.remove(other);
    }
    world.destroy(gone);
}
