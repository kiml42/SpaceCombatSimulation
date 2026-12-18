import type { Approach } from "./doctrine.js";
import { Bodies } from "./bodies.js";
import { type Seam } from "./blueprint.js";
import { jointBetween } from "./connectivity.js";
import { DamageEffect } from "./damage.js";
import { Claim, Resource } from "./supply.js";
import { length, min } from "./math.js";
import type { Store } from "./store.js";
import type { World } from "./world.js";
import { DOCK_POWER_PER_METRE, SLIPWAY_BUILD_PER_METRE, partPriority } from "./modules.js";
import * as shipRebuild from "./shipRebuild.js";
import * as shipWeld from "./shipWeld.js";
import { type Ships, short } from "./ships.js";
import * as shipBreakup from "./shipBreakup.js";
import * as shipForage from "./shipForage.js";
import * as shipDocking from "./shipDocking.js";
import * as shipBuild from "./shipBuild.js";

/**
 * Supply between hulls: fuel, metal and charge pumped across docking seams and
 * claws, and what each ship's doctrine keeps back for itself.
 */

/** Seconds of closing at its approach speed that stand in for an unarmed rammer's reach in choosing a target. */
const RAM_HORIZON = 60;

/**
 * Pump what every working claw holds into its own piece of hull, and let go
 * once its piece is full or what it holds is dry, and say how many let go.
 *
 * A claw keeps hold while it cannot pump — its jaws are shut — so only one
 * that is still working decides it is done.
 */
export function pump(ships: Ships, world: World): number {
    ships.tick = world.tick;
    const bodies = world.bodies;
    ships.bodyStore = bodies;
    let released = 0;
    for (let i = 0; i < ships.alive.length; i++) {
        if (ships.alive[i] === 0) continue;
        const b = bodies.indexOf(ships.bodyIds[i]!);
        // A body is walked once, by its primary, however many ships ride it.
        if (b < 0 || ships.shipByBody[b] !== i) continue;
        const design = ships.designs[i]!;
        const seams = design.seams;
        if (seams === undefined || ships.damage.isProtected(b)) continue;
        let moved = false;
        for (const seam of seams) {
            if (seam.dock === undefined) continue;
            const working = ships.damage.remaining(b, seam.a, DamageEffect.Grip);
            if (!(working > 0)) continue;
            if (seam.dock === "slipway") {
                // Held while its walls go up, fitted out once they are, filled from
                // what the builder can spare, and let go once it has all it can take.
                const built = ships.pilotAt(b, seam.b);
                if (built >= 0 && ships.printing[built] === 1) continue;
                if (built >= 0 && ships.unfinished[built] === 1) {
                    const joules = SLIPWAY_BUILD_PER_METRE * design.modules[seam.a]!.spec.width * working * world.dt;
                    if (shipBuild.tendAtFace(ships, bodies, b, built, seam.a, joules)) ships.builtAt[ships.pilotAt(b, seam.a)] = world.tick;
                    else if (!shipBuild.atFace(ships, b, built, seam.a)) ships.unfinished[built] = 0;
                    continue;
                }
                if (built >= 0) {
                    const rate = design.modules[seam.a]!.stats.pumpRate * working * world.dt;
                    const cable = DOCK_POWER_PER_METRE * design.modules[seam.a]!.spec.width * working * world.dt;
                    if (dockPump(ships, Resource.Fuel, ships.fuel, b, seam.a, seam.b, rate, Claim.Slipway) > 0) moved = true;
                    if (dockPump(ships, Resource.Metal, ships.metal, b, seam.a, seam.b, rate, Claim.Slipway) > 0) moved = true;
                    dockPump(ships, Resource.Charge, ships.power, b, seam.a, seam.b, cable, Claim.Slipway);
                    // Held, as a bay holds a fighter, until it has what its doctrine leaves
                    // with, or its builder has no more to spare and is not anchored to get more.
                    const launch = ships.doctrines[built]!.approach;
                    const coming = ships.isMoored(ships.pilotAt(b, seam.a));
                    const fuelLeft =
                        short(ships.fuel, b, seam.b, launch.launchFuel) &&
                        (coming || ships.fuel.pieceHeld(b, seam.a) > fuelReserve(ships, b, seam.a));
                    const metalLeft =
                        short(ships.metal, b, seam.b, launch.launchMetal) &&
                        (coming || ships.metal.pieceHeld(b, seam.a) > metalReserve(ships, b, seam.a));
                    const chargeLeft =
                        short(ships.power, b, seam.b, launch.launchCharge) &&
                        (coming || ships.power.pieceHeld(b, seam.a) > chargeReserve(ships, b, seam.a));
                    if (fuelLeft || metalLeft || chargeLeft) continue;
                }
            }
            const rate = design.modules[seam.a]!.stats.pumpRate * working * world.dt;
            // A ship that minds danger lets go the moment an armed enemy is in reach.
            if (seam.dock !== "slipway" && !threatenedAt(ships, bodies, b, seam)) {
                if (seam.dock === "claw") {
                    // A claw drinks what it holds, and holds on while its robots can take it apart.
                    const holder = ships.pilotAt(b, seam.a);
                    const source = ships.pilotAt(b, seam.b);
                    // A friend still flying, which it was sent to, gives what it holds above its reserve.
                    const kept =
                        holder >= 0 && source >= 0 && !shipForage.drinkable(ships, holder, source) ? fuelReserve(ships, b, seam.b) : 0;
                    const offered = ships.fuel.pieceHeld(b, seam.b) - kept;
                    if (offered > 0 && ships.fuel.transfer(b, seam.b, seam.a, rate < offered ? rate : offered) > 0) moved = true;
                    if (ships.fuel.pieceRoom(b, seam.a) > 0 && ships.fuel.pieceHeld(b, seam.b) > kept) continue;
                    if (
                        holder >= 0 &&
                        shipRebuild.canStrip(ships, b, holder, seam.a, world.dt) &&
                        shipRebuild.strippable(ships, holder, b, design, seam.a)
                    )
                        continue;
                    // Anchored while it builds, it holds on until what it is building is let go.
                    if (holder >= 0 && shipBuild.wantsAnchor(ships, bodies, holder)) continue;
                    // With no robots to mine it, it melts the ice out of the rock itself.
                    if (holder >= 0 && shipWeld.heat(ships, b, design, seam.a, seam.b, working * world.dt)) {
                        moved = true;
                        continue;
                    }
                } else if (seam.dock === "port") {
                    // Two ports pass fuel, metal and charge into whichever ship is
                    // refuelling, from what the other can spare, and part once it is
                    // full, nothing more can be spared, or either is given an order.
                    const oa = ships.pilotAt(b, seam.a);
                    const ob = ships.pilotAt(b, seam.b);
                    // Or out of whichever is delivering, whether the other asked or not.
                    const intoB = (ships.docking[ob] === 1 && ships.docking[oa] !== 1) || ships.delivering[oa] === 1;
                    const intoA = (ships.docking[oa] === 1 && ships.docking[ob] !== 1) || ships.delivering[ob] === 1;
                    const ordered = ships.commanded(oa) || ships.commanded(ob);
                    const bothWorking = ships.damage.remaining(b, seam.b, DamageEffect.Grip);
                    if (!(bothWorking > 0)) continue;
                    if (!ordered && (intoA || intoB)) {
                        const from = intoB ? seam.a : seam.b;
                        const to = intoB ? seam.b : seam.a;
                        // Through the narrower of the two couplings, as worn as the worse.
                        const narrower = min(design.modules[seam.a]!.stats.pumpRate, design.modules[seam.b]!.stats.pumpRate);
                        const flow = narrower * min(working, bothWorking) * world.dt;
                        // Delivering, it keeps what it means to keep over its reserve.
                        const over = ships.fuel.pieceHeld(b, from) - shipForage.keepsBack(ships, b, from);
                        if (dockPump(ships, Resource.Fuel, ships.fuel, b, from, to, flow < over ? flow : over, Claim.Ports) > 0)
                            moved = true;
                        if (dockPump(ships, Resource.Metal, ships.metal, b, from, to, flow, Claim.Ports) > 0) moved = true;
                        // Charge alongside, through the narrower coupling's cabling.
                        const cable =
                            DOCK_POWER_PER_METRE *
                            min(design.modules[seam.a]!.spec.width, design.modules[seam.b]!.spec.width) *
                            min(working, bothWorking) *
                            world.dt;
                        dockPump(ships, Resource.Charge, ships.power, b, from, to, cable, Claim.Ports);
                        const fuelLeft =
                            ships.fuel.pieceRoom(b, to) > 0 && ships.fuel.pieceHeld(b, from) > shipForage.keepsBack(ships, b, from);
                        const metalLeft = ships.metal.pieceRoom(b, to) > 0 && ships.metal.pieceHeld(b, from) > metalReserve(ships, b, from);
                        const chargeLeft =
                            ships.power.pieceRoom(b, to) > 0 && ships.power.pieceHeld(b, from) > chargeReserve(ships, b, from);
                        if (fuelLeft || metalLeft || chargeLeft) continue;
                    }
                }
            }
            // Done: the dock lets go, which `sever` reads as the seam cut through.
            if (seam.dock === "slipway") {
                // What it built holds its engines until it is clear (`pushOff`).
                const built = ships.pilotAt(b, seam.b);
                if (built >= 0) {
                    ships.clearing[built] = ships.pilotAt(b, seam.a);
                    ships.clearingSince[built] = world.tick;
                }
            }
            const k = jointBetween(design, seam.a, seam.b);
            ships.damage.cutWeld(b, k, seam.width);
            released++;
        }
        if (moved) shipBreakup.settleMass(ships, bodies, b);
        shipRebuild.growAll(ships, world);
    }
    for (let k = 0; k < ships.parkedShips.length; k++) {
        const f = ships.parkedShips[k]!;
        if (shipForage.tendMoored(ships, world, f)) continue;
        shipDocking.unpark(ships, bodies, f, world.tick);
        released++;
        k--;
    }
    shipRebuild.growAll(ships, world);
    return released;
}

/**
 * Pump up to `most` of resource `r` across a dock of body `b`, from module
 * `from`'s piece to module `to`'s, as `claim` of the giver, wanting what
 * the receiver has room for, and say how much went.
 */
export function dockPump(ships: Ships, r: Resource, store: Store, b: number, from: number, to: number, most: number, claim: Claim): number {
    if (!(most > 0)) return 0;
    const spare = allowed(ships, r, b, from, claim, store.pieceRoom(b, to));
    if (!(spare > 0)) return 0;
    const moved = store.transfer(b, from, to, most < spare ? most : spare);
    took(ships, r, b, from, claim, moved);
    return moved;
}

/** Whether the ship a dock is filling minds danger and has an armed enemy in reach of the pair. */
export function threatenedAt(ships: Ships, bodies: Bodies, b: number, seam: Seam): boolean {
    let receiver: number;
    if (seam.dock === "claw") receiver = ships.pilotAt(b, seam.a);
    else {
        const oa = ships.pilotAt(b, seam.a);
        const ob = ships.pilotAt(b, seam.b);
        receiver = ships.docking[oa] === 1 ? oa : ships.docking[ob] === 1 ? ob : -1;
    }
    if (receiver < 0 || ships.sentTo(receiver)) return false;
    if (threatened(ships, bodies, receiver, b, seam.dock !== "claw")) return true;
    // Holding a wreck, it cannot get out of the way of anything: what can
    // will, but a hulk cannot.
    return seam.dock === "claw" && hulkBearingDown(ships, bodies, receiver, b);
}

/** Whether a hulk will hit body `b` within ship `i`'s look-ahead. */
export function hulkBearingDown(ships: Ships, bodies: Bodies, i: number, b: number): boolean {
    const approach = ships.doctrines[i]!.approach;
    if (!(approach.separation > 0)) return false;
    const mine = bodies.radius[b]!;
    for (let t = 0; t < ships.alive.length; t++) {
        if (ships.alive[t] === 0 || ships.hasControl(t)) continue;
        const ob = bodies.indexOf(ships.bodyIds[t]!);
        if (ob < 0 || ob === b || bodies.ghost[ob] === 1 || !ships.meets(b, ob)) continue;
        const dx = bodies.x[ob]! - bodies.x[b]!;
        const dy = bodies.y[ob]! - bodies.y[b]!;
        const rvx = bodies.vx[ob]! - bodies.vx[b]!;
        const rvy = bodies.vy[ob]! - bodies.vy[b]!;
        const closing = dx * rvx + dy * rvy;
        if (!(closing < 0)) continue;
        const when = -closing / (rvx * rvx + rvy * rvy);
        if (when > approach.avoidHorizon) continue;
        if (length(dx + rvx * when, dy + rvy * when) < mine + bodies.radius[ob]!) return true;
    }
    return false;
}

/** How far ship `i` fights from, metres (`reachOf`). */
export function fightReach(ships: Ships, i: number): number {
    return reachOf(ships.designs[i]!.reach, ships.doctrines[i]!.approach);
}

/**
 * How far a ship with weapons that reach `reach` fights from, metres: that,
 * or a ram's run if it has none. One that rams whatever it carries
 * (`ramArmed` of one), as a torpedo does, fights from its ram's run however
 * close its warhead goes off.
 */
export function reachOf(reach: number, approach: Approach): number {
    const run = approach.ramRadii > 0 ? approach.approachSpeed * RAM_HORIZON : 0;
    if (approach.ramArmed >= 1) return reach > run ? reach : run;
    return reach > 0 ? reach : run;
}

/**
 * Whether ship `i` minds danger and has an armed enemy within reach of body
 * `at`: by its `scavengeDanger` at a source, by its `dockDanger` at a friend's dock.
 */
export function threatened(ships: Ships, bodies: Bodies, i: number, at: number, dock: boolean): boolean {
    const approach = ships.doctrines[i]!.approach;
    return (dock ? approach.dockDanger : approach.scavengeDanger) > 0 && shipForage.dangerNear(ships, bodies, i, at) > 0;
}

/**
 * The fuel the ship working module `m` of body `b` keeps back from that
 * module's piece of hull for its own engines and weapons, kg: its
 * doctrine's `fuelReserve` of a full load.
 */
export function fuelReserve(ships: Ships, b: number, m: number): number {
    const owner = ships.pilotAt(b, m);
    const kept = owner < 0 ? 0 : ships.doctrines[owner]!.approach.fuelReserve;
    return kept > 0 ? kept * (ships.fuel.pieceHeld(b, m) + ships.fuel.pieceRoom(b, m)) : 0;
}

/** The same for charge, its doctrine's `chargeReserve`. */
export function chargeReserve(ships: Ships, b: number, m: number): number {
    const owner = ships.pilotAt(b, m);
    const kept = owner < 0 ? 0 : ships.doctrines[owner]!.approach.chargeReserve;
    return kept > 0 ? kept * (ships.power.pieceHeld(b, m) + ships.power.pieceRoom(b, m)) : 0;
}

/** The same for metal, its doctrine's `metalReserve`. */
export function metalReserve(ships: Ships, b: number, m: number): number {
    const owner = ships.pilotAt(b, m);
    const kept = owner < 0 ? 0 : ships.doctrines[owner]!.approach.metalReserve;
    return kept > 0 ? kept * (ships.metal.pieceHeld(b, m) + ships.metal.pieceRoom(b, m)) : 0;
}

/**
 * How much module `m` of body `b`, drawing for `claim`, may take of resource
 * `r` now from its piece (`Supply.allow`), wanting `want` in all, at its own
 * priority unless given `priority`. Ask once a step with what it wants, and
 * again with nothing to look again.
 */
export function allowed(ships: Ships, r: Resource, b: number, m: number, claim: Claim, want: number, priority?: number): number {
    const reserve =
        r === Resource.Fuel ? fuelReserve(ships, b, m) : r === Resource.Metal ? metalReserve(ships, b, m) : chargeReserve(ships, b, m);
    const at = priority ?? partPriority(ships.hullDesign[b]!.modules[m]!.spec);
    return ships.supply.allow(b, r, m, claim, at, want, reserve, ships.tick);
}

/** Note what `claim` took (`Supply.took`). */
export function took(ships: Ships, r: Resource, b: number, m: number, claim: Claim, amount: number): void {
    ships.supply.took(b, r, m, claim, amount);
}
