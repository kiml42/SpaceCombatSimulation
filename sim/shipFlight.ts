import { Bodies } from "./bodies.js";
import { radiusOf, type ShipDesign } from "./blueprint.js";
import { HULL_LAYER, moduleLayers, OWN_LAYERS, WEAPONS_LAYER } from "./hull.js";
import { DamageEffect } from "./damage.js";
import { leakRate, leakSpeed, noteFill } from "./fuel.js";
import { Claim, Resource } from "./supply.js";
import { geometryOf, plumeLayers, plumeRays, WEAPON_PLUME_SHARE } from "./exhaust.js";
import { cohesionUrge } from "./targeting.js";
import { abs, atan2, angleDelta, PI, brakingRate, clamp, cos, distanceToSegment, length, max, min, sin, sqrt } from "./math.js";
import { EngineLayout } from "./engines.js";
import { wellPull } from "./gravity.js";
import {
    burnGain,
    pushBearing,
    pushTorque,
    spinCheck,
    spinWay,
    steerHeading,
    STEER_HOLD_SPEED,
    STEER_SPIN,
    turnLever,
    turnTime,
} from "./helm.js";
import { addFlame, addTurret, attackBearing, type AttackArcs } from "./attack.js";
import { interceptTime } from "./turrets.js";
import { edgeFade } from "./doctrine.js";
import type { SpatialGrid } from "./index.js";
import type { FtlProbe } from "./probe.js";
import type { Rng } from "./rng.js";
import { bayDoor, bayDoorLeaves, bayWall, moduleOutline, SLIPWAY_CLEAR_TIME } from "./modules.js";
import { distanceToOutline, shapeOf } from "./shape.js";
import * as shipSupply from "./shipSupply.js";
import * as shipBreakup from "./shipBreakup.js";
import * as shipLeap from "./shipLeap.js";
import * as shipForage from "./shipForage.js";
import * as shipClaw from "./shipClaw.js";
import * as shipDocking from "./shipDocking.js";
import * as shipBay from "./shipBay.js";
import { hullsOverlap } from "./collision.js";
import * as shipBuild from "./shipBuild.js";
import { type Ships, FACE, NO_TARGET, STEER, CLAW_RETRY, movable, type Spot, type Order } from "./ships.js";
import * as shipAim from "./shipAim.js";
import * as shipOrders from "./shipOrders.js";
import * as shipDecide from "./shipDecide.js";
import * as shipRoute from "./shipRoute.js";

/**
 * Flying a ship: what each of its orders asks of the hull as an acceleration,
 * the heading to turn to and the engines to burn for it, and the fuel the burn
 * and any leaks cost.
 */

/**
 * The weight an order is flown with, so a doctrine number of this much is
 * worth exactly as much as doing what it was told.
 */
export const URGE_REFERENCE = 100;

/**
 * The fastest a craft can be closing and still stop within `gap` metres
 * braking at `brake` m/s², once `delay` seconds have gone by at that speed.
 */
export function stoppingSpeed(brake: number, gap: number, delay: number): number {
    if (!(brake > 0) || !Number.isFinite(delay)) return 0;
    const lag = brake * delay;
    return sqrt(2 * brake * gap + lag * lag) - lag;
}

/** Half of each of a design's modules' diagonals, metres: the circle round its box. */
const SIZES = new WeakMap<ShipDesign, Float64Array>();

/**
 * What a craft with nothing pointing the way it would brake plans to stop on,
 * as a share of what it has pointing the other way. It has no such thing, so
 * it overshoots and comes about; without it, it would never set out. A
 * stop-gap until a craft can turn to brake (ROADMAP.md §12).
 */
const BRAKE_FLOOR = 0.25;

/**
 * How long a hull takes to settle the last few degrees onto its heading,
 * seconds. Landing in a single step instead asks for full torque over a
 * hundredth of a degree, and the hull rocks either side of its bearing with a
 * pair of its engines at full — which is thrust the ship meant to brake with.
 */
const HEADING_SETTLE_TIME = 0.25;

/**
 * How near, as a share of its own radius, a hull will let its turn swing a
 * part of it towards another hull, over and above the room it needs to stop.
 */
const TURN_CLEARANCE_RADII = 0.1;

/**
 * Roughly how long it takes to cover `gap` metres and stop: at the fastest of
 * `cruise` and what it can stop from (`stoppingSpeed`), then braking at
 * `brake` m/s². From that speed, so a measure of a plan, not of a craft.
 */
function arrivalTime(brake: number, gap: number, cruise: number, delay: number): number {
    const v = min(cruise, stoppingSpeed(brake, gap, delay));
    if (!(v > 0)) return Infinity;
    const braking = (v * v) / (2 * brake);
    return max(0, gap - braking) / v + v / brake;
}

/**
 * How far one of turning to burn and holding the guns on target has to
 * outscore the other to take over from it, as a share: enough that a craft
 * near the line between them does not flip its hull back and forth across it.
 */
const BURN_MARGIN = 0.25;

/** The least share of a change turning to burn must make sooner than holding would, to start. */
const BURN_START = 0.25;

/** How hard a fleeing ship eases off once clear of every enemy's reach, m/s². */
const FLEE_EASE = 3;

/** How many times a pilot may halve its ask for force to keep the torque to turn with. */
const FORCE_HALVINGS = 6;

const HURRY = 2;

/**
 * A turn short by less than this share of the torque the ship has is no turn
 * at all, and not worth giving up thrust for: a craft dead on its heading asks
 * for round-off.
 */
const TORQUE_NEGLIGIBLE = 1e-6;

/**
 * A turn asking less than this share of the torque a craft has is not worth
 * giving up thrust for, nor is one given more than this share of what it asked.
 */
const TURN_SHARE = 0.1;

/**
 * How long, seconds, a docking ship takes to trust a change in how what it is
 * docking with is accelerating: long enough that a knock does not throw it,
 * short enough to follow a carrier opening its throttle.
 */
const DOCK_ACCEL_SETTLE = 0.25;

function moduleSizes(design: ShipDesign): Float64Array {
    let sizes = SIZES.get(design);
    if (sizes === undefined) {
        sizes = new Float64Array(design.modules.length);
        for (let m = 0; m < sizes.length; m++) sizes[m] = 0.5 * length(design.modules[m]!.spec.length, design.modules[m]!.spec.width);
        SIZES.set(design, sizes);
    }
    return sizes;
}

/**
 * One ship's pilot: hold the range band of its order, or of what doctrine
 * chose, and face the target.
 *
 * It brakes into the band, holds station by matching the target's velocity,
 * and points the bow at whatever it is fighting, blended with escorting and
 * keeping clear. What to fight and how close to sit are doctrine's to say
 * (§2), not the pilot's; it only turns them into a demand wrench for the
 * allocator. There is no evasion, approach angle or propellant budget.
 */
/** The most it leaves its speed off by while its companion is in the air on its way back, m/s, rather than move out from under it. */
const LEFT_FOR_LANDING = 2;
/** The most drift a ship lets be while its companion has a leap to make, m/s. */
const STILL_FOR_LEAP = 0.3;
/** How far off the skin of a piece its companion is on a ship holds for it to leap back, m, at the nearest. */
const LEAP_ROOM = 3;
/** Where a companion adrift is, for the ship going to fetch it. */
const ADRIFT: Spot = { x: 0, y: 0, vx: 0, vy: 0, radius: 0 };

/** How long a fighter a pad's field has taken hold of takes to hand itself over, easing its engines off, seconds. */
const HANDOFF_TIME = 0.5;

export function flyOne(ships: Ships, dt: number, bodies: Bodies, i: number, grid?: SpatialGrid, rng?: Rng): void {
    ships.dodgingFrom[i] = -1;
    const b = bodies.indexOf(ships.bodyIds[i]!);
    if (b < 0) return;

    // **Where a craft wants to go is several wants added up.** Holding the
    // station it has been given, staying with what it is covering, and keeping
    // out of everybody's way are not alternatives to choose between: a craft
    // does all three at once, more or less, and what decides how much of each
    // is one weight against another in metres per second — which is a currency
    // they all share, unlike a target's score.
    //
    // Every urge is a *velocity* it would like to have and how much it would
    // like it, and the result is their weighted average. With one urge that is
    // exactly the urge, so a craft with nothing to avoid and nobody to cover
    // flies its orders as it always did.
    ships.urgeVx = 0;
    ships.urgeVy = 0;
    ships.urgeAx = 0;
    ships.urgeAy = 0;
    ships.urgeWeight = 0;
    ships.clearVx = 0;
    ships.clearVy = 0;
    ships.clearWeight = 0;
    ships.intent = FACE;
    ships.steerSlack = STEER_HOLD_SPEED;
    ships.steerFree = false;
    ships.dodgeWeight = 0;
    ships.dodgeRock = false;
    ships.fightFade = 1;
    let wantAngle = bodies.angle[b]!;
    // The body of what it is fighting, if anything.
    let fighting = -1;
    // Whether it fights from where it is, a wreck in its claw: it turns its guns on its enemy, and otherwise coasts.
    let holding = false;

    // Of two ships docked by their ports, the smaller idles and the larger
    // flies the pair: two pilots on one body would pull it apart.
    const partner = shipDocking.portPartner(ships, i, b);
    if (partner >= 0) {
        const mass = shipDocking.ownMass(ships, i, b);
        const theirs = shipDocking.ownMass(ships, partner, b);
        if (mass < theirs || (mass === theirs && i > partner)) {
            ships.idle(i);
            return;
        }
    }

    // Sat on a pad, however it got there, or held over one by its field: the
    // pad lets it go or sets it down, and its engines would only fight it and
    // burn the deck.
    // Handed over to a pad's field over `HANDOFF_TIME`, its engines easing off as it is (`Ships.command`).
    ships.handoff[i] = ships.padHeld[i] === 1 ? min(1, ships.handoff[i]! + dt / HANDOFF_TIME) : 0;
    if (ships.onPad(i, b) || ships.handoff[i] === 1) {
        ships.idle(i);
        return;
    }

    // Just off a slipway or out of a bay, drifting clear: its engines stay off
    // while they would burn its builder, unless it is drifting back into it, as
    // a well under an anchored builder pulls it, or, out of a bay, has fallen
    // against it already, where drifting would leave it there.
    const builder = ships.clearing[i]!;
    if (builder >= 0) {
        const bb = ships.alive[builder] === 1 ? bodies.indexOf(ships.bodyIds[builder]!) : -1;
        const waited = (ships.now - ships.clearingSince[i]!) * dt;
        // Still being carried out of a bay, it is moving as its catapult and the bay take it, which may be
        // towards its carrier's middle from a runway reaching across it: not drifting back.
        const carried = bb >= 0 && ships.home[i] === builder && ships.leavingBay[i]! >= 0;
        const back =
            bb >= 0 &&
            !carried &&
            ((bodies.x[b]! - bodies.x[bb]!) * (bodies.vx[b]! - bodies.vx[bb]!) +
                (bodies.y[b]! - bodies.y[bb]!) * (bodies.vy[b]! - bodies.vy[bb]!) <
                0 ||
                (ships.home[i] === builder && hullsOverlap(bodies, b, ships.hullDesign[b]!, bb, ships.hullDesign[bb]!)));
        if (
            carried ||
            (bb >= 0 && grid !== undefined && waited < SLIPWAY_CLEAR_TIME && !back && shipBuild.wouldBurn(ships, bodies, grid, i, bb))
        ) {
            ships.idle(i);
            return;
        }
        ships.clearing[i] = -1;
    }

    // No order at all is the same problem as an order with no target: hold
    // what you are doing and wait to be told something.
    const order = shipOrders.effectiveOrder(ships, i);
    const target = order?.target ?? NO_TARGET;
    const fleeing = order?.flee === true;
    if (fleeing) {
        if (flee(ships, bodies, i, b, order!)) {
            ships.intent = STEER;
            ships.steerFree = true;
        }
        avoid(ships, bodies, i, b, NO_TARGET, NO_TARGET);
    } else if (order?.probe !== undefined && ships.probe !== null) {
        placeByProbe(ships, bodies, i, b, ships.probe, order.probe, order.approachSpeed);
        const enemy = ships.chosenOf(i);
        const eb = enemy === NO_TARGET ? -1 : bodies.indexOf(ships.bodyIds[enemy]!);
        if (eb >= 0 && eb !== b) {
            const at = ships.locate(bodies, enemy, eb, ships.fightAt);
            wantAngle = attackHeading(ships, i, b, at, bodies, atan2(at.y - bodies.y[b]!, at.x - bodies.x[b]!), enemy, eb);
            fighting = eb;
        } else ships.intent = STEER;
        avoid(ships, bodies, i, b, NO_TARGET, NO_TARGET);
    } else if (order?.recover === true) {
        // Right up to it, so that its hull comes within reach.
        const adrift = shipLeap.leaperOf(ships, i);
        const on = adrift === undefined || adrift.on < 0 ? -1 : bodies.indexOf(ships.bodyIds[adrift.on]!);
        if (on >= 0) {
            // Close by what it is on, for it to leap from.
            const touching = bodies.radius[b]! + bodies.radius[on]!;
            const at = ships.locate(bodies, adrift!.on, on, ships.fightAt);
            hold(ships, bodies, i, b, at, touching + LEAP_ROOM, touching + 3 * LEAP_ROOM, order.approachSpeed, URGE_REFERENCE);
            ships.intent = STEER;
        } else if (adrift !== undefined && !adrift.adrift) {
            // On its way back: just as it is.
            urge(ships, URGE_REFERENCE, bodies.vx[b]!, bodies.vy[b]!);
            ships.intent = STEER;
        } else if (adrift !== undefined) {
            ADRIFT.x = adrift.x;
            ADRIFT.y = adrift.y;
            ADRIFT.vx = adrift.vx;
            ADRIFT.vy = adrift.vy;
            hold(ships, bodies, i, b, ADRIFT, 0, 1, order.approachSpeed, URGE_REFERENCE);
            // Turned to stop what drift across the way it has, or it would circle it.
            ships.intent = STEER;
        }
        avoid(ships, bodies, i, b, on >= 0 ? adrift!.on : NO_TARGET, NO_TARGET);
    } else if (order !== undefined && target !== NO_TARGET && ships.alive[target] === 1) {
        const tb = bodies.indexOf(ships.bodyIds[target]!);
        // Holding it in its claw, or sat on its pad: nothing to fly for while it drinks.
        if ((order.grapple || order.land) && tb === b) {
            ships.gripClosing[i] = 0;
            const enemy = order.grapple ? enemyInReach(ships, bodies, i, b) : NO_TARGET;
            if (enemy === NO_TARGET) {
                ships.idle(i);
                if (order.grapple && !ships.isAsteroid(target)) steadyHeld(ships, bodies, i, b);
                return;
            }
            fighting = bodies.indexOf(ships.bodyIds[enemy]!);
            const at = ships.locate(bodies, enemy, fighting, ships.fightAt);
            wantAngle = attackHeading(ships, i, b, at, bodies, atan2(at.y - bodies.y[b]!, at.x - bodies.x[b]!), enemy, fighting);
            holding = true;
        }
        const claw = order.grapple ? shipClaw.workingClaw(ships, i, b) : -1;
        if (holding) {
            // Nowhere to fly to: only its heading is wanted.
        } else if (order.dock) {
            // Docked and the larger, it flies the pair, wanting nothing but to hold still.
            if (tb >= 0 && tb !== b) wantAngle = shipDocking.dockOn(ships, dt, bodies, i, b, tb, ships.dockPort[i]!, ships.ownPort[i]!);
        } else if (order.land && tb >= 0) {
            const dock = ships.landingPad[i]!;
            wantAngle =
                ships.designs[target]!.modules[dock]?.spec.kind === "fighterBay"
                    ? shipBay.enterBay(ships, dt, bodies, i, b, tb, dock)
                    : shipDocking.landOn(ships, dt, bodies, i, b, tb, dock);
        } else if (order.grapple && claw < 0) {
            ships.salvaging[i] = NO_TARGET;
        } else if (claw >= 0 && tb >= 0) {
            // The jaws, not the bow, are what point at it.
            const jaws = ships.designs[i]!.modules[claw]!.spec.angle ?? 0;
            // Round whatever stands between it and its source, by a corner (`shipRoute`).
            if (shipRoute.route(ships, bodies, i, b, bodies.x[tb]!, bodies.y[tb]!, target, shipRoute.GOAL_CLEAR, ROUTE)) {
                seek(ships, bodies, b, ROUTE, ships.doctrines[i]!.approach.clawSpeed, URGE_REFERENCE);
                wantAngle = atan2(ROUTE.y - bodies.y[b]!, ROUTE.x - bodies.x[b]!) - jaws;
            } else {
                const standOff = ships.now - ships.touchedSource[i]! < CLAW_RETRY / dt;
                const clawIn = !standOff && ships.now - ships.clawInAt[i]! < 3;
                let radial: number;
                // Lining up square takes turning both ways: one that cannot stop a turn closes on the middle.
                // So does one whose source spins too fast to line up with, taking whichever face comes round to it,
                // and one with nothing to push it sideways, or on towards its source, once it has turned to burn.
                const layout = ships.layoutOf(i);
                const arm = ships.doctrines[i]!.approach.usefulArm;
                const sidelong = shipClaw.pushesSideways(ships, i, claw);
                const onward = shipClaw.pushesOn(ships, i, claw);
                if (
                    sidelong &&
                    onward &&
                    layout.maxTorque(1, arm) > 0 &&
                    layout.maxTorque(-1, arm) > 0 &&
                    !shipClaw.goesStraightIn(ships, bodies, i, b, tb, claw) &&
                    shipClaw.chooseGrip(ships, bodies, i, b, tb, target, claw, dt)
                ) {
                    radial = shipClaw.squareUp(ships, bodies, i, b, tb, claw, standOff);
                    wantAngle = ships.gripHeading;
                } else {
                    wantAngle = shipClaw.jawsBearing(ships, bodies, i, b, tb, claw) - jaws;
                    const backs = !onward && !clawIn && !ships.isAsteroid(target) && shipClaw.backsOff(ships, bodies, i, b, tb);
                    radial = shipClaw.grapple(ships, bodies, i, b, tb, claw, wantAngle, standOff || backs);
                    const burn =
                        (sidelong && onward) || backs || clawIn || ships.isAsteroid(target)
                            ? NaN
                            : shipClaw.turnToBurn(ships, bodies, i, b, tb, claw, sidelong, onward);
                    if (burn === burn) {
                        wantAngle = burn;
                        ships.gripClosing[i] = shipClaw.TURNED_TO_BURN;
                    } else if (backs) ships.gripClosing[i] = shipClaw.BACKING_OFF;
                    else ships.gripClosing[i] = shipClaw.goesStraightIn(ships, bodies, i, b, tb, claw) ? shipClaw.GOING_STRAIGHT_IN : 0;
                }
                // With its claw in, it leans on it until it closes.
                if (clawIn && onward) {
                    const bow = bodies.angle[b]! + jaws;
                    ships.urgeVx += cos(bow) * CLAW_LEAN * ships.urgeWeight;
                    ships.urgeVy += sin(bow) * CLAW_LEAN * ships.urgeWeight;
                }
                // An asteroid comes on in its orbit: match its motion on the mains first, then turn the jaws to it.
                if (ships.isAsteroid(target)) wantAngle = shipClaw.matchOrbit(ships, bodies, i, b, tb, wantAngle, radial);
            }
        } else if (tb >= 0 && tb !== b) {
            // Not hooked on to it, which would leave nowhere to steer for.
            const at = ships.locate(bodies, target, tb, ships.fightAt);
            wantAngle = atan2(at.y - bodies.y[b]!, at.x - bodies.x[b]!);
            if (!order.ram) {
                wantAngle = attackHeading(ships, i, b, at, bodies, wantAngle, target, tb);
                fighting = tb;
            }
            if (order.ram) {
                // The part its doctrine goes for, where it is now; else the middle of what is left of it.
                // Moving as the hull does, its turn left out, as a gun leads a part: a part
                // swinging round is not going along the tangent it has now.
                const part = shipAim.ramPart(ships, bodies, i, b, target, tb);
                ships.ramPart[i] = part;
                if (part >= 0) {
                    shipAim.ramSpot(ships.designs[target]!, part, RAM_SPOT);
                    const c = cos(bodies.angle[tb]!);
                    const s = sin(bodies.angle[tb]!);
                    at.x = bodies.x[tb]! + RAM_SPOT.x * c - RAM_SPOT.y * s;
                    at.y = bodies.y[tb]! + RAM_SPOT.x * s + RAM_SPOT.y * c;
                    at.vx = bodies.vx[tb]!;
                    at.vy = bodies.vy[tb]!;
                    wantAngle = atan2(at.y - bodies.y[b]!, at.x - bodies.x[b]!);
                }
                ships.destX[i] = at.x;
                ships.destY[i] = at.y;
                // Round whatever stands between it and what it rams, by a corner (`shipRoute`), then straight in.
                if (shipRoute.route(ships, bodies, i, b, at.x, at.y, target, shipRoute.GOAL_CLEAR, ROUTE)) {
                    const fast = min(order.approachSpeed, cornerSpeed(ships, bodies, i, b, ROUTE, at.x, at.y));
                    seek(ships, bodies, b, ROUTE, fast, URGE_REFERENCE);
                    wantAngle = atan2(ROUTE.y - bodies.y[b]!, ROUTE.x - bodies.x[b]!);
                } else charge(ships, bodies, i, b, at, order.approachSpeed, tb);
                ships.intent = HURRY;
            } else if (ships.guarding[i] !== 1) {
                const minRange = min(order.minRange, roomBehind(ships, bodies, i, b, at));
                hold(ships, bodies, i, b, at, minRange, order.maxRange, order.approachSpeed, URGE_REFERENCE, wantAngle, target);
            }
            // Guarding, it fights from its station by its charge: only the escort moves it.
            if (ships.guarding[i] !== 1) orbit(ships, bodies, i, b, at, tb);
        }
    }

    // A ram overrides the rest of the doctrine: no cover, and no keeping clear
    // but of rocks and friends; and so does closing on a source, which means
    // touching it, but for a hulk coming through. Landing keeps clear of all
    // but its carrier, since two making for neighbouring pads cross.
    if (order?.grapple === true && !holding) avoid(ships, bodies, i, b, target, NO_TARGET, true);
    if (order?.ram === true) avoid(ships, bodies, i, b, target, NO_TARGET, false, true);
    if (order?.land === true) avoid(ships, bodies, i, b, target, NO_TARGET, false, false, true);
    let station = -1;
    if (shipOrders.escorts(order)) {
        const covering = cover(ships, bodies, i, b);
        station = covering;
        if (target === NO_TARGET && covering >= 0) {
            const cb = bodies.indexOf(ships.bodyIds[covering]!);
            if (cb >= 0) wantAngle = atan2(bodies.y[cb]! - bodies.y[b]!, bodies.x[cb]! - bodies.x[b]!);
            // Defending, its main battery is for the attacker, as burning or fighting has it.
            const attacker = covering === ships.defendingOf(i) ? ships.chosenOf(i) : NO_TARGET;
            const ab = attacker === NO_TARGET ? -1 : bodies.indexOf(ships.bodyIds[attacker]!);
            if (cb >= 0 && ab >= 0 && ab !== b) {
                const at = ships.locate(bodies, attacker, ab, ships.fightAt);
                wantAngle = attackHeading(ships, i, b, at, bodies, atan2(at.y - bodies.y[b]!, at.x - bodies.x[b]!), attacker, ab);
                fighting = ab;
            }
        }
        // With no orders, it coasts round whatever is pulling on it, less as a charge holds it. Told to hold, it holds.
        if (order === undefined && ships.urgeWeight < URGE_REFERENCE) settle(ships, bodies, b, URGE_REFERENCE - ships.urgeWeight);
        // Clear of what it is covering, as of anything else: a charge is
        // stationed on, never flown into.
        avoid(ships, bodies, i, b, target, covering);
    }

    // Nothing to want is a want of its own: a craft with no orders, no charge,
    // no well's pull and nothing in its way kills its drift and waits.
    let wantVx = ships.urgeWeight > 0 ? ships.urgeVx / ships.urgeWeight : 0;
    let wantVy = ships.urgeWeight > 0 ? ships.urgeVy / ships.urgeWeight : 0;
    // Evading a gun aimed at it, unless it means to touch something; less as keeping clear of
    // something is more of what it wants, so it does not evade into a neighbour.
    const touchingAnything = order !== undefined && (order.ram || order.grapple || order.land || order.dock);
    let evading = 0;
    if (!touchingAnything && rng !== undefined && evade(ships, bodies, i, b, dt, rng)) {
        evading = ships.urgeWeight > 0 ? max(0, 1 - ships.dodgeWeight / ships.urgeWeight) : 1;
        // Covering a charge, no further than its station's outer edge: past it, the pull back wins.
        const cb = station >= 0 ? bodies.indexOf(ships.bodyIds[station]!) : -1;
        const edge = cb >= 0 ? ships.coverBandOf(i, station) : 0;
        if (edge > 0) {
            const off = length(bodies.x[b]! - bodies.x[cb]!, bodies.y[b]! - bodies.y[cb]!);
            evading *= 1 - edgeFade(off - edge, edge, ships.doctrines[i]!.approach.bandFade);
        }
    } else {
        ships.evadePush[i] = 0;
        ships.evadeUntil[i] = 0;
        ships.evadeFrom[i] = -1;
    }
    // What it wants to speed up by, and holding up against an FTL probe's push and the wells' pull: only as much of that as going
    // round each well at the speed it wants does not already answer, so in an orbit nothing.
    let leadAx = ships.urgeWeight > 0 ? ships.urgeAx / ships.urgeWeight : 0;
    let leadAy = ships.urgeWeight > 0 ? ships.urgeAy / ships.urgeWeight : 0;
    holdAgainst(ships, bodies, b, wantVx, wantVy, touchingAnything);
    leadAx += HOLD.x;
    leadAy += HOLD.y;
    // Thrown about by an FTL probe's wave harder than it could push, it lets it, rather than burn its tanks dry
    // against it: much of the speed the wave gives, it soon takes back.
    if (holding || waveAbove(ships, bodies, i, b)) {
        wantVx = bodies.vx[b]!;
        wantVy = bodies.vy[b]!;
        leadAx = 0;
        leadAy = 0;
    }

    if (fighting < 0) ships.brakingOnMains[i] = 0;
    if (fighting >= 0 && !holding) wantAngle = burnOrFight(ships, i, b, ships.fightAt, bodies, wantAngle, wantVx, wantVy);
    else ships.burning[i] = 0;
    // With nothing to point its guns at, where its bow points is the helm's, for
    // its best push: making for a waypoint, with a charge, or waiting. Not where
    // it is closing on a port, pad or source, which it must face, nor under an
    // order to hold its heading. Small corrections it leaves to its other
    // engines, so a craft on station does not weave.
    if (fighting < 0 && ships.intent === FACE && order === undefined) ships.intent = STEER;
    // Its companion leaps only between hulls all but still, so it turns for a drift it would otherwise let be.
    if (ships.intent === STEER && shipLeap.leaping(ships, i)) ships.steerSlack = min(ships.steerSlack, STILL_FOR_LEAP);

    // Getting out of a rock's way, once that is most of what it wants, is a
    // matter of where it goes rather than which way it faces: held on target,
    // a heavy hull's thrusters push it aside too slowly to miss.
    if (ships.intent === FACE && ships.dodgeRock && 2 * ships.dodgeWeight >= ships.urgeWeight) ships.intent = STEER;

    const mass = bodies.mass[b]!;
    // The allocator works in the body frame, so the demand is rotated into it.
    const angle = bodies.angle[b]!;
    const approach = ships.doctrines[i]!.approach;
    const response = approach.responseTime;
    const arm = approach.usefulArm;
    const layout = ships.layoutOf(i);
    // Steering, the helm turns its push onto the change it needs, or, on a
    // layout that cannot hold a heading, keeps a slow spin and fires as its
    // push comes round. Hurrying never spins, which gives up two thirds of its
    // push: it turns its push round, the long way if it must, and burns.
    let spin = 0;
    // Its companion at its edge, about to go: it neither turns nor burns under it, unless it is getting out of a rock's way.
    const steady =
        fighting < 0 &&
        !ships.dodgeRock &&
        (shipLeap.poised(ships, i, b) ||
            (shipLeap.incoming(ships, i) && length(wantVx - bodies.vx[b]!, wantVy - bodies.vy[b]!) < LEFT_FOR_LANDING));
    if (steady) wantAngle = bodies.angle[b]!;
    else if (ships.intent !== FACE) {
        const bearing = pushBearing(layout, ships.designs[i]!.thrustBearing);
        spin =
            ships.intent === STEER ? spinWay(layout, bearing, arm, turnLever(bodies.inertia[b]!, bodies.mass[b]!, bodies.radius[b]!)) : 0;
        if (spin === 0) {
            const dvx = wantVx - bodies.vx[b]! + leadAx * response;
            const dvy = wantVy - bodies.vy[b]! + leadAy * response;
            wantAngle = steerHeading(dvx, dvy, angle, wantAngle, bearing, ships.steerSlack, ships.steerFree);
        }
    }
    // Hurrying asks for far more than any layout gives, and a saturated ask for
    // force leaves nothing to stop a turn with. So it points, then burns: the
    // force asked for falls away with how far off its heading still is.
    const hurry = ships.intent === HURRY && spin === 0;
    const aligned = steady ? 0 : hurry ? max(0, cos(angleDelta(angle, wantAngle))) : 1;
    let worldFx = aligned * mass * ((wantVx - bodies.vx[b]!) / response + leadAx);
    let worldFy = aligned * mass * ((wantVy - bodies.vy[b]!) / response + leadAy);
    // For the view: what its pilot asks for, in parts that add up to it, and on top of it what evading does.
    // The blend is a weighted average, so each want's part is its share of the change it asks for.
    const share = ships.urgeWeight > 0 ? aligned / (ships.urgeWeight * response) : 0;
    ships.clearAx[i] = share * (ships.clearVx - ships.clearWeight * bodies.vx[b]!);
    ships.clearAy[i] = share * (ships.clearVy - ships.clearWeight * bodies.vy[b]!);
    ships.holdAx[i] = aligned * HOLD.x;
    ships.holdAy[i] = aligned * HOLD.y;
    ships.pilotAx[i] = worldFx / mass - ships.clearAx[i]! - ships.holdAx[i]!;
    ships.pilotAy[i] = worldFy / mass - ships.clearAy[i]! - ships.holdAy[i]!;
    ships.evadeAx[i] = 0;
    ships.evadeAy[i] = 0;
    // Not on a body with no mass to move: one pinned to a rock it has lodged on.
    if (evading > 0 && mass > 0) {
        // Across the line of fire, flat out the way it has chosen, or harder if its pilot wants that anyway:
        // never less, since any easing off is what lets the gun's lead come good.
        const ux = ships.evadeUx;
        const uy = ships.evadeUy;
        let push = ships.evadePush[i]!;
        const along = (worldFx * ux + worldFy * uy) / mass;
        // Choosing a way, the one its pilot is already asking for, if it asks either: the other would only ease off.
        if (ships.evadeDrawn && along * push < 0) {
            const side = along > 0 ? 1 : -1;
            ships.evadeSide[i] = side;
            push = side * accelerationAlong(ships, bodies, i, b, side * ux, side * uy, bodies.angle[b]!);
            ships.evadePush[i] = push;
        }
        const wanted = push > 0 ? max(along, push) : min(along, push);
        const extra = evading * (wanted - along);
        ships.evadeAx[i] = extra * ux;
        ships.evadeAy[i] = extra * uy;
        worldFx += mass * ships.evadeAx[i]!;
        worldFy += mass * ships.evadeAy[i]!;
    }
    ships.helmAngle[i] = wantAngle;
    const c = cos(angle);
    const s = sin(angle);
    const localFx = worldFx * c + worldFy * s;
    const localFy = -worldFx * s + worldFy * c;

    // Heading: the same braking law the turrets use, at hull scale. The
    // available angular acceleration comes from the layout rather than a
    // guess, so a sluggish ship turns sluggishly because of what it is made
    // of.
    const error = angleDelta(angle, wantAngle);
    const inertia = bodies.inertia[b]!;
    const maxTorque = layout.maxTorque(error >= 0 ? 1 : -1, arm);
    // Planned on the torque that stops the turn, not the one that starts it.
    // On a lopsided layout those differ, and a turn planned on the stronger
    // overshoots past half round, where the error wraps and it goes round again.
    // And on what of it is left while it pushes as it means to: thrusters that push and turn it the
    // wrong way take their share, and a turn planned on the whole overshoots. The helm gives up push
    // for no more than `TURN_SHARE` of a starved turn, so it plans on no less.
    // Setting down, it steers as much by what its pushes turn it as by its turning engines, so it takes the turn as it comes.
    const acrossCost = order !== undefined && (order.land || order.dock) ? 0 : approach.acrossCost;
    const brakeSense = error >= 0 ? -1 : 1;
    let brakeTorque = layout.maxTorque(brakeSense, arm);
    if (spin === 0 && brakeTorque > 0 && (localFx !== 0 || localFy !== 0)) {
        layout.allocate(
            localFx,
            localFy,
            brakeSense * brakeTorque,
            ships.throttles[i]!,
            ships.allocation,
            approach.offAxisCost,
            acrossCost,
        );
        brakeTorque = clamp(brakeSense * ships.allocation.torque, TURN_SHARE * brakeTorque, brakeTorque);
    }
    const maxAlpha = inertia > 0 ? brakeTorque / inertia : 0;
    const turn = min(brakingRate(error, maxAlpha, dt), (error >= 0 ? error : -error) / HEADING_SETTLE_TIME);
    let wantRate = error >= 0 ? turn : -turn;
    // Held on what it fights, also at the rate the line to it turns: on the error alone it would trail
    // a target going round it by that rate for `HEADING_SETTLE_TIME`, which at range is a miss.
    if (fighting >= 0 && ships.burning[i] === 0 && ships.intent === FACE) {
        const at = ships.fightAt;
        const dx = at.x - bodies.x[b]!;
        const dy = at.y - bodies.y[b]!;
        const range = dx * dx + dy * dy;
        if (range > 0) wantRate += (dx * (at.vy - bodies.vy[b]!) - dy * (at.vx - bodies.vx[b]!)) / range;
    }
    if (spin !== 0) wantRate = spin * STEER_SPIN;
    // Never round into something, but for what it means to touch: a turn that
    // would swing the hull into a neighbour is not started, and one already
    // under way is stopped.
    const touching = order !== undefined && (order.ram || order.grapple || order.land || order.dock) ? target : NO_TARGET;
    if (wantRate !== 0 && turnBlocked(ships, bodies, i, b, layout, wantRate > 0 ? 1 : -1, touching)) wantRate = 0;
    const localTorque = dt > 0 ? (inertia * (wantRate - bodies.angularVel[b]!)) / dt : 0;

    // Engines the designer meant as weapons, lit because something worth
    // burning is behind them. Decided before the allocation and taken off the
    // demand, so the rest of the layout spends its step cancelling the push
    // rather than discovering it next step and chasing it forever.
    const firing = aimEngines(ships, bodies, grid, i, layout);
    let demandFx = localFx;
    let demandFy = localFy;
    let demandTorque = clamp(localTorque, -layout.maxTorque(-1, arm), layout.maxTorque(1, arm));
    if (firing > 0) {
        const forced = ships.forced;
        for (let t = 0; t < layout.count; t++) {
            if (forced[t] === 0) continue;
            demandFx -= layout.wfx[t]!;
            demandFy -= layout.wfy[t]!;
            demandTorque -= layout.wt[t]!;
        }
    }

    // Spinning, it can turn back little or not at all, so a push adds to the spin:
    // it asks for what a straight push would turn it by, or a spin-up if more, rather
    // than for no turn, which the allocator would buy by not pushing at all.
    if (spin !== 0) demandTorque = spin * max(spin * demandTorque, spin * pushTorque(layout, demandFx, demandFy));
    // Past the clamp, so a spin it cannot stop still holds back the push that feeds it.
    demandTorque += spinCheck(layout, bodies.angularVel[b]!, approach.spinResist, arm);
    const throttles = ships.throttles[i]!;
    layout.allocate(demandFx, demandFy, demandTorque, throttles, ships.allocation, approach.offAxisCost, acrossCost);
    // Asked for more force than it has, the allocator can give up the turn for
    // it, and a lopsided layout can even turn the wrong way. So ask for less:
    // hurrying, until it gets most of its turn; otherwise only while a turn worth
    // having is starved, since a lopsided hull loses a little whenever it pushes.
    for (let k = 0; k < FORCE_HALVINGS; k++) {
        const got = ships.allocation.torque;
        const short = demandTorque - got;
        if (abs(short) <= maxTorque * TORQUE_NEGLIGIBLE) break;
        if (hurry) {
            if (abs(short) <= 0.5 * abs(demandTorque)) break;
        } else {
            const sense = demandTorque >= 0 ? 1 : -1;
            if (abs(demandTorque) <= TURN_SHARE * layout.maxTorque(sense, arm)) break;
            if (got * sense >= TURN_SHARE * abs(demandTorque)) break;
            const missX = demandFx - ships.allocation.fx;
            const missY = demandFy - ships.allocation.fy;
            if (missX * missX + missY * missY <= 0.25 * (demandFx * demandFx + demandFy * demandFy)) break;
        }
        demandFx *= 0.5;
        demandFy *= 0.5;
        layout.allocate(demandFx, demandFy, demandTorque, throttles, ships.allocation, approach.offAxisCost, acrossCost);
    }

    if (firing === 0) {
        ships.demandFx[i] = ships.allocation.fx;
        ships.demandFy[i] = ships.allocation.fy;
        ships.demandTorque[i] = ships.allocation.torque;
        return;
    }

    // A weapon engine burns flat out whatever the allocator made of it, and
    // the wrench is read back off the throttles rather than off the solve,
    // which knew nothing about them.
    let fx = 0;
    let fy = 0;
    let torque = 0;
    for (let t = 0; t < layout.count; t++) {
        if (ships.forced[t] === 1) throttles[t] = 1;
        const u = throttles[t]!;
        fx += layout.wfx[t]! * u;
        fy += layout.wfy[t]! * u;
        torque += layout.wt[t]! * u;
    }
    ships.demandFx[i] = fx;
    ships.demandFy[i] = fy;
    ships.demandTorque[i] = torque;
}

/** Slower than this, rad/s, a ship holding a wreck leaves the spin be rather than burn fuel on the last of it. */
const HELD_STILL = 0.01;

/** Turn ship `i` against the spin of itself and the wreck in its claw, as hard as its doctrine's `spinResist` says. */
function steadyHeld(ships: Ships, bodies: Bodies, i: number, b: number): void {
    const approach = ships.doctrines[i]!.approach;
    const spin = bodies.angularVel[b]!;
    if (!(approach.spinResist > 0) || abs(spin) < HELD_STILL) return;
    const layout = ships.layoutOf(i);
    const torque = spinCheck(layout, spin, approach.spinResist, approach.usefulArm);
    layout.allocate(0, 0, torque, ships.throttles[i]!, ships.allocation, approach.offAxisCost, approach.acrossCost);
    ships.demandFx[i] = ships.allocation.fx;
    ships.demandFy[i] = ships.allocation.fy;
    ships.demandTorque[i] = ships.allocation.torque;
}

/** What ship `i` chose to fight, if it is in reach and turning the hull would bring a main gun to bear past what it holds; else `NO_TARGET`. */
function enemyInReach(ships: Ships, bodies: Bodies, i: number, b: number): number {
    const enemy = ships.chosenOf(i);
    const eb = enemy === NO_TARGET ? -1 : bodies.indexOf(ships.bodyIds[enemy]!);
    if (eb < 0 || eb === b) return NO_TARGET;
    const at = ships.locate(bodies, enemy, eb, ships.fightAt);
    if (length(at.x - bodies.x[b]!, at.y - bodies.y[b]!) > shipAim.reachAt(ships, i, enemy)) return NO_TARGET;
    return mainArcs(ships, i, b).count > 0 ? enemy : NO_TARGET;
}

/** The arcs ship `i`'s working main weapons bear through, in `Ships.attackArcs`. */
function mainArcs(ships: Ships, i: number, b: number): AttackArcs {
    const design = ships.designs[i]!;
    const arcs = ships.attackArcs;
    arcs.clear();
    for (let t = 0; t < design.turrets.length; t++) {
        const turret = design.turrets[t]!;
        if (turret.main && !ships.isTurretDisabled(i, t)) addTurret(arcs, turret.mount);
    }
    for (const t of design.mainWeaponEngines) {
        if (ships.left(i, b, design.engines[t]!.module ?? -1, DamageEffect.Thrust) > 0) addFlame(arcs, design, t);
    }
    return arcs;
}

/** Where a ram goes for on the part it picked, in the target's frame (`shipAim.ramSpot`). */
const RAM_SPOT = { x: 0, y: 0 };

/** How far past a gun's reach a ship still evades it, as a multiple of that reach: a little, since it may be closing. */
const EVADE_REACH = 1.2;

/**
 * Whether ship `i` is evading, and if so how hard it pushes across the line
 * of fire, `evadeUx`, `evadeUy`, signed, into `evadePush[i]`
 * (`evadeSideways`). It evades while an armed enemy's
 * mount is aimed at it with a gun whose rounds take time to arrive, and it is
 * within about that gun's reach (`EVADE_REACH`), the nearest such setting the
 * line and the flight time.
 */
function evade(ships: Ships, bodies: Bodies, i: number, b: number, dt: number, rng: Rng): boolean {
    const approach = ships.doctrines[i]!.approach;
    // Room for a sideways speed to change in, or none to evade with; and a push to hold, or none to make.
    if (!(approach.tangentialMax > approach.tangentialMin) || !(approach.evasionHold > 0)) return false;
    let nearest = Infinity;
    let gunner = -1;
    let flight = 0;
    for (let e = 0; e < ships.alive.length; e++) {
        if (ships.alive[e] !== 1 || !ships.hostile(i, e) || !aimsAt(ships, e, i)) continue;
        const eb = bodies.indexOf(ships.bodyIds[e]!);
        if (eb < 0 || eb === b) continue;
        const d = length(bodies.x[b]! - bodies.x[eb]!, bodies.y[b]! - bodies.y[eb]!);
        if (!(d < nearest) || !(d > 0)) continue;
        // The fastest of its guns aimed at this ship that would fire from there.
        const aiming = ships.turretAiming[e]!;
        const turrets = ships.designs[e]!.turrets;
        let speed = 0;
        for (let t = 0; t < aiming.length; t++) {
            if (aiming[t] !== i) continue;
            const mount = turrets[t]!;
            if (mount.gun.muzzleSpeed > speed && d <= EVADE_REACH * shipAim.reachFor(ships, e, mount, bodies.radius[b]!))
                speed = mount.gun.muzzleSpeed;
        }
        if (!(speed > 0)) continue;
        nearest = d;
        gunner = e;
        flight = d / speed;
    }
    if (gunner < 0) return false;

    const gb = bodies.indexOf(ships.bodyIds[gunner]!);
    ships.evadeUx = -(bodies.y[b]! - bodies.y[gb]!) / nearest;
    ships.evadeUy = (bodies.x[b]! - bodies.x[gb]!) / nearest;
    return evadeSideways(
        ships,
        bodies,
        i,
        b,
        dt,
        rng,
        gunner,
        gb,
        approach.tangentialMin,
        approach.tangentialMax,
        approach.evasionHold,
        flight,
    );
}

/** The least it holds a sideways push before it may choose again, seconds, however close the gun. */
const EVADE_MIN_HOLD = 0.5;

/**
 * Evasion by pushing sideways: across the line of fire, flat out on the push
 * it has where it faces, one way for a while, then a way drawn afresh. A gun leads on how the ship was moving when
 * it fired, so what spoils the lead is how the ship accelerates while the
 * round is in flight; a change of course finished before the shot is in the
 * lead already. So it pushes nearly all the time, and holds each push for
 * `hold` to twice `hold` flight times of the gun: a flip within a round's
 * flight undoes the push before it, and one about 0.3 of a flight after the
 * shot cancels it entirely.
 *
 * Which way is random, so there is no pattern to lead, but leans towards the
 * middle of its band of sideways speeds (`tangentialMin` to `tangentialMax`)
 * the further from it it is, and turns back at either edge whatever the draw. It
 * pushes on the thrusters it has where it faces, and never turns its mains
 * to it.
 */
function evadeSideways(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    dt: number,
    rng: Rng,
    gunner: number,
    gb: number,
    lo: number,
    hi: number,
    hold: number,
    flight: number,
): boolean {
    const ux = ships.evadeUx;
    const uy = ships.evadeUy;
    // How fast it is going across the line of fire, against the gun, and which way.
    const across = (bodies.vx[b]! - bodies.vx[gb]!) * ux + (bodies.vy[b]! - bodies.vy[gb]!) * uy;
    const speed = abs(across);
    let side = ships.evadeFrom[i] === gunner ? ships.evadeSide[i]! : 0;
    const way = across > 0 ? 1 : across < 0 ? -1 : side !== 0 ? side : 1;
    // Pushing out of its band: faster than its most, or slower than its least.
    const out = (side === way && speed >= hi) || (lo > 0 && side === -way && speed <= lo);
    ships.evadeDrawn = false;
    if (side === 0 || out || ships.now >= ships.evadeUntil[i]!) {
        // Towards the middle of its band, by how far from it it is; at an edge, back for certain.
        const middle = (lo + hi) / 2;
        const inward = speed < middle ? way : -way;
        const lean = 0.5 + 0.5 * min(1, abs(speed - middle) / ((hi - lo) / 2));
        const edge = speed >= hi || (lo > 0 && speed <= lo);
        ships.evadeDrawn = !edge;
        side = speed >= hi ? -way : lo > 0 && speed <= lo ? way : rng.nextFloat() < lean ? inward : -inward;
        ships.evadeFrom[i] = gunner;
        ships.evadeSide[i] = side;
        const held = max(EVADE_MIN_HOLD, hold * flight * (1 + rng.nextFloat()));
        ships.evadeUntil[i] = ships.now + (dt > 0 ? held / dt : 1);
    }
    const push = accelerationAlong(ships, bodies, i, b, side * ux, side * uy, bodies.angle[b]!);
    ships.evadePush[i] = side * push;
    return true;
}

/**
 * The heading that puts a target lying at `towards` where this ship's
 * working main guns bear most (`attackBearing`), led by those guns' time of
 * flight, so a battery that cannot train far is pointed where its shot will
 * meet the target rather than where the target is.
 *
 * Where its main guns are after a part of `target` rather than the whole of
 * it (`aimedMount`), the hull is pointed where that gun is aiming, which is
 * its lead on that part, held within what it will fire at.
 */
export function attackHeading(
    ships: Ships,
    i: number,
    b: number,
    at: Spot,
    bodies: Bodies,
    towards: number,
    target: number = NO_TARGET,
    tb: number = -1,
): number {
    const design = ships.designs[i]!;
    const arcs = mainArcs(ships, i, b);
    const ax = at.x;
    const ay = at.y;
    const avx = at.vx;
    const avy = at.vy;
    // Where the main mount the hull aims for that part leads it, its own lead and its own limits included:
    // the hull pointed anywhere else holds that gun off where it would fire.
    const mount = tb >= 0 ? aimedMount(ships, i, target, tb) : -1;
    if (mount >= 0) {
        towards = bodies.angle[b]! + ships.turrets.wanted[ships.turretIndex[i]![mount]!]!;
        const region = attackBearing(
            arcs,
            angleDelta(bodies.angle[b]!, towards),
            ships.doctrines[i]!.approach.turnBias,
            design.thrustBearing,
            ships.attackRegion,
        );
        return towards - region.aim;
    }
    const current = angleDelta(bodies.angle[b]!, towards);
    const region = attackBearing(arcs, current, ships.doctrines[i]!.approach.turnBias, design.thrustBearing, ships.attackRegion);
    if (region.speed > 0) {
        const dx = ax - bodies.x[b]!;
        const dy = ay - bodies.y[b]!;
        const dvx = avx - bodies.vx[b]!;
        const dvy = avy - bodies.vy[b]!;
        const t = interceptTime(dx, dy, dvx, dvy, region.speed);
        if (t > 0) towards = atan2(dy + dvy * t, dx + dvx * t);
    }
    return towards - region.aim;
}

/**
 * Which of ship `i`'s main mounts is after a part of `target`, on body `tb`,
 * taking the one the hull aims most nearly (its narrowest arc), or -1 where
 * none is: the whole ship, or another ship. A mount that trains all the way
 * round needs nothing of the hull, so is left out.
 */
function aimedMount(ships: Ships, i: number, target: number, tb: number): number {
    const design = ships.designs[i]!;
    const parts = ships.designs[target]?.modules.length ?? 0;
    let best = -1;
    let narrowest = Infinity;
    for (let t = 0; t < design.turrets.length; t++) {
        const turret = design.turrets[t]!;
        if (!turret.main || ships.isTurretDisabled(i, t) || ships.turretAiming[i]![t] !== target) continue;
        const part = ships.turretAimModule[i]![t]!;
        if (part < 0 || part >= parts || ships.damage.spent(tb, part)) continue;
        const arc = (turret.mount.leftArc ?? PI) + (turret.mount.rightArc ?? PI);
        if (arc < 2 * PI && arc < narrowest) {
            narrowest = arc;
            best = t;
        }
    }
    return best;
}

/**
 * The attack heading, or the heading that points the main thrust axis along
 * the change of velocity this ship wants, whichever its doctrine scores
 * higher: `burnWeight` for the share of that change turning makes before
 * holding would, turn included, against `rangeHold` for how near its main
 * guns' reach the target is — all of it within reach, falling away beyond, so
 * the further out it is the longer it has to turn back, and none for a ship
 * with no main gun. Held by `BURN_MARGIN` either way.
 *
 * A ship whose guns-on thrust already gives what the pilot asks for never
 * turns. When a dodge is most of what it wants, only what each makes
 * before the near miss counts, so a quick sidestep beats a slow flip.
 */
export function burnOrFight(
    ships: Ships,
    i: number,
    b: number,
    at: Spot,
    bodies: Bodies,
    attack: number,
    wantVx: number,
    wantVy: number,
): number {
    const approach = ships.doctrines[i]!.approach;
    const layout = ships.layoutOf(i);
    const bearing = pushBearing(layout, ships.designs[i]!.thrustBearing);
    // What turning its push buys over holding its guns on is the helm's to say;
    // when a dodge is most of what it wants, only what each makes before the
    // near miss counts.
    const dodging = ships.dodgeWeight > 0 && 2 * ships.dodgeWeight >= ships.urgeWeight;
    const gain =
        approach.burnWeight > 0
            ? burnGain(
                  layout,
                  bodies.mass[b]!,
                  bodies.inertia[b]!,
                  attack,
                  wantVx - bodies.vx[b]!,
                  wantVy - bodies.vy[b]!,
                  approach.responseTime,
                  bearing,
                  approach.usefulArm,
                  dodging ? ships.dodgeWhen : Infinity,
              )
            : -1;
    if (gain < 0) {
        ships.burning[i] = 0;
        return attack;
    }

    const range = length(at.x - bodies.x[b]!, at.y - bodies.y[b]!);
    const reach = ships.designs[i]!.reach;
    // On the run out of a pass or back in, its guns wait for its push.
    const near = ships.running[i] === 1 || !(reach > 0) ? 0 : range > reach ? reach / range : 1;
    // Worth less the further into its band's fade it is: the last of the
    // closing there is no reason to take its guns off.
    const burn = approach.burnWeight * gain * ships.fightFade;
    const hold = approach.rangeHold * near;
    // Committed to stopping on its push: it holds it against its way in
    // whatever the score, since its approach was planned on it.
    if (ships.brakingOnMains[i] === 1) {
        ships.burning[i] = 1;
        return atan2(bodies.y[b]! - at.y, bodies.x[b]! - at.x) - bearing;
    }
    // Turning has to be worth a share of the change to start, as well as
    // beating holding, so a craft whose want hovers where its guns-on thrust
    // can nearly make it does not flip its hull to and fro; once turned, it
    // stays turned while turning is worth anything. Turned, where it faces
    // is the helm's, onto any change at all.
    const now = ships.burning[i] === 1 ? burn * (1 + BURN_MARGIN) > hold : burn > hold * (1 + BURN_MARGIN) && gain > BURN_START;
    ships.burning[i] = now ? 1 : 0;
    if (now) {
        ships.intent = STEER;
        ships.steerSlack = 0;
    }
    return attack;
}

/**
 * Whether turning the way `sense` says (+1 anticlockwise) would swing part
 * of this hull into a neighbour other than `touching`.
 *
 * Module by module, each as the circle round its box, since what a turn
 * sweeps is the ends of a hull and not its middle. It would when a module
 * the turn carries towards a module of another hull is nearer it than the
 * hull needs to stop turning that way, from the rate it has, plus
 * `TURN_CLEARANCE_RADII`.
 */
/** Spin below which a body's modules are measured by their outlines in `turnBlocked`, rad/s. */
const STILL_SPIN = 1e-3;

/** Scratch for a module's outline, for `turnBlocked`. */
const OUTLINE: number[] = [];

export function turnBlocked(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    layout: EngineLayout,
    sense: number,
    touching: number,
): boolean {
    const design = ships.designs[i]!;
    const x = bodies.x[b]!;
    const y = bodies.y[b]!;
    const w = bodies.angularVel[b]! * sense;
    const inertia = bodies.inertia[b]!;
    // How far round it would go before it could stop, at most half a turn:
    // past that it reaches everything it can.
    const alpha = inertia > 0 ? layout.maxTorque(-sense, ships.doctrines[i]!.approach.usefulArm) / inertia : 0;
    const stop = w > 0 ? (alpha > 0 ? min(PI, (w * w) / (2 * alpha)) : PI) : 0;
    // A point turned through that is moved this share of its distance out.
    const chord = 2 * sin(0.5 * stop);
    const margin = TURN_CLEARANCE_RADII * design.radius;
    const sweep = design.radius * chord + margin;
    let c = NaN;
    let sn = NaN;
    const myLayers = shipAim.shipLayers(ships, i);
    // By body: a carrier holding something in its claw is one body with it, which either may ride first.
    const touched = touching === NO_TARGET || ships.alive[touching] === 0 ? -1 : bodies.indexOf(ships.bodyIds[touching]!);
    for (let t = 0; t < ships.alive.length; t++) {
        if (t === i || t === touching || ships.alive[t] === 0) continue;
        const ob = bodies.indexOf(ships.bodyIds[t]!);
        if (ob < 0) continue;
        const theirs = ships.designs[t]!;
        const ox = bodies.x[ob]!;
        const oy = bodies.y[ob]!;
        // First, as it rules out nearly every ship in a fleet battle.
        if (!(length(ox - x, oy - y) < design.radius + theirs.radius + sweep)) continue;
        if (ob === b || ob === touched || bodies.ghost[ob] === 1 || !ships.meets(b, ob)) continue;
        // A body walked once, however many ships ride it.
        if (ships.shipByBody[ob] !== t) continue;
        if (c !== c) {
            c = cos(bodies.angle[b]!);
            sn = sin(bodies.angle[b]!);
        }
        const oc = cos(bodies.angle[ob]!);
        const os = sin(bodies.angle[ob]!);
        const mine = moduleSizes(design);
        const sizes = moduleSizes(theirs);
        const theirLayers = ships.layersOf(ob);
        for (let k = 0; k < design.modules.length; k++) {
            const m = design.modules[k]!;
            const layers = moduleLayers(m, myLayers);
            const rx = m.x * c - m.y * sn;
            const ry = m.x * sn + m.y * c;
            const room = length(rx, ry) * chord + margin;
            const size = mine[k]!;
            // Too far from the whole of the other hull to reach any of it.
            if (!(length(ox - x - rx, oy - y - ry) < size + theirs.radius + room)) continue;
            for (let q = 0; q < theirs.modules.length; q++) {
                const n = theirs.modules[q]!;
                // A fighter overflies thin hull, its own pad among it.
                if ((moduleLayers(n, theirLayers) & layers) === 0) continue;
                const dx = ox + n.x * oc - n.y * os - x - rx;
                const dy = oy + n.x * os + n.y * oc - y - ry;
                // Clearly out of reach, without the square root.
                const reach = size + sizes[q]! + room;
                if (dx * dx + dy * dy > reach * reach * (1 + 1e-9) + 1e-9) continue;
                // Anticlockwise carries this module along (-ry, rx).
                if (!(sense * (-ry * dx + rx * dy) > 0)) continue;
                if (!(length(dx, dy) - size - sizes[q]! < room)) continue;
                // A wedge of a rock is far smaller than the circle round it, which
                // reaches hundreds of metres past its face: so by its own outline,
                // unless it is spinning, when its faces sweep the circle anyway.
                if (shapeOf(n.spec) === null || abs(bodies.angularVel[ob]!) > STILL_SPIN) return true;
                const px = x + rx - ox;
                const py = y + ry - oy;
                const count = moduleOutline(n.spec, OUTLINE);
                const at = distanceToOutline(OUTLINE, count, px * oc + py * os - n.x + n.spec.x, -px * os + py * oc - n.y + n.spec.y);
                if (at - size < room) return true;
            }
        }
    }
    return false;
}

/**
 * Mark every engine this ship should fire as a weapon this step, in
 * `forced`, and say how many.
 *
 * An engine burns on its own account when something worth burning is in the
 * part of its plume that would actually hurt — asked at full throttle, since
 * the question is whether to open up rather than what the current burn
 * happens to reach. What counts as worth burning is what a gun would shoot
 * at: not its own hull, not a friend, not wreckage, and not a hulk, which
 * can never be finished off and is not worth being shoved about for.
 */
export function aimEngines(ships: Ships, bodies: Bodies, grid: SpatialGrid | undefined, i: number, layout: EngineLayout): number {
    const design = ships.designs[i]!;
    const armed = design.weaponEngines;
    const lit = ships.lit[i]!;
    lit.fill(0);
    if (grid === undefined || armed.length === 0) return 0;

    if (ships.forced.length < layout.count) ships.forced = new Uint8Array(layout.count);
    const forced = ships.forced;
    forced.fill(0);

    const b = bodies.indexOf(ships.bodyIds[i]!);
    if (b < 0) return 0;

    let firing = 0;
    for (let k = 0; k < armed.length; k++) {
        const t = armed[k]!;
        // What the nozzle throws rather than what the ship gets — a buried engine
        // has a full flame and no thrust, and it is the flame that burns — less
        // whatever damage has taken off it, since an engine that cannot burn
        // cannot burn anybody.
        const force = ships.exhaustOf(i, design, b, t);
        if (!(force > 0)) continue;
        // Any ray will do: a hull off to one side of a nozzle is as much worth
        // burning as one dead astern, and the rays exist precisely so that the
        // flame's width counts.
        let worth = false;
        // A thick engine's flame is in each layer, so is worth firing for
        // what either of them would burn.
        const engine = design.modules[design.engines[t]?.module ?? -1];
        const rays = engine === undefined ? 0 : plumeRays(geometryOf(engine));
        const layers = plumeLayers(design, t, ships.layersOf(b));
        for (let layer = HULL_LAYER; layer <= WEAPONS_LAYER && !worth; layer <<= 1) {
            if ((layers & layer) === 0) continue;
            for (let ray = 0; ray < rays && !worth; ray++) {
                if (!ships.plumes.cast(design, t, ray, force, bodies, b, grid, ships.hulls, layer)) continue;
                if (ships.plumes.share < WEAPON_PLUME_SHARE) continue;
                if (ships.plumes.body === b) continue;
                const other = ships.shipAt(bodies, ships.plumes.body);
                if (other < 0 || ships.derelict[other] === 1) continue;
                if (ships.team[other] === ships.team[i] || ships.isDisabled(other)) continue;
                worth = true;
            }
        }
        if (!worth) continue;
        forced[t] = 1;
        lit[t] = 1;
        firing++;
    }
    return firing;
}

/**
 * Add one want to the blend: a velocity, how much it is wanted, and the
 * acceleration of whatever that velocity is following, which is matched as
 * well as closed on: a velocity alone is always a step behind a target that
 * is speeding up.
 */
export function urge(ships: Ships, weight: number, vx: number, vy: number, ax = 0, ay = 0): void {
    if (!(weight > 0)) return;
    ships.urgeVx += weight * vx;
    ships.urgeVy += weight * vy;
    ships.urgeAx += weight * ax;
    ships.urgeAy += weight * ay;
    ships.urgeWeight += weight;
}

/**
 * How ship `i`, docking, sees the point it is docking with accelerating, from
 * that point's velocity now and when it last looked, into `dockAx`, `dockAy`.
 * A look that is not the step after the last starts afresh; a second in the same step changes nothing.
 */
export function dockingAccel(ships: Ships, i: number, vx: number, vy: number, dt: number): void {
    // Seen once a step, whoever asks: the pilot coming in and the pad's field holding it both do.
    if (ships.dockSeenAt[i] === ships.now) return;
    if (ships.dockSeenAt[i] === ships.now - 1 && dt > 0) {
        const settle = min(1, dt / DOCK_ACCEL_SETTLE);
        ships.dockAx[i] = ships.dockAx[i]! + ((vx - ships.dockSeenVx[i]!) / dt - ships.dockAx[i]!) * settle;
        ships.dockAy[i] = ships.dockAy[i]! + ((vy - ships.dockSeenVy[i]!) / dt - ships.dockAy[i]!) * settle;
    } else {
        ships.dockAx[i] = 0;
        ships.dockAy[i] = 0;
    }
    ships.dockSeenVx[i] = vx;
    ships.dockSeenVy[i] = vy;
    ships.dockSeenAt[i] = ships.now;
}

/**
 * Want to be somewhere between two ranges of another body, and moving with
 * it once there.
 *
 * Station-keeping is matching the other's velocity; closing or opening is
 * that plus a radial component. Inside the band a craft simply keeps pace,
 * which is what makes a range band a place to sit rather than a line to
 * oscillate across.
 *
 * **The radial part is flown down a stopping curve.** A craft speeds up
 * towards the band on `accelerate` of the thrust it has that way, holds
 * `approachSpeed`, and starts braking where `brake` of what it has the
 * other way will just stop it at the edge — so it arrives rather than
 * sailing through, however far out it started. Both are read off the layout
 * in the heading it is holding, since that is what it will have to do it
 * with: a hull whose guns keep it facing its target brakes on its retros.
 * For a craft fighting the other, that is `fightingAt`, its attack heading,
 * not however it lies mid-turn.
 *
 * Every positional want in the game is this one — an order and a charge to
 * cover are the same shape with different bands.
 */
/**
 * Close on `other` at `speed`, with nothing across the line between them,
 * and no braking to arrive: a ram is meant to hit.
 */
/**
 * Go round an asteroid hiding `at`, on body `tb`, from ship `i`: orbit it
 * the short way round to where `at` is, at the distance it is now, or clear
 * of it if that is too close. As fast as holds that distance in the rock's
 * pull, so it coasts round on a free orbit; a rock with no pull keeps it
 * going round at the speed it has. As loud as the rock is deep in the way.
 */
export function orbit(ships: Ships, bodies: Bodies, i: number, b: number, at: Spot, tb: number): void {
    const approach = ships.doctrines[i]!.approach;
    if (!(approach.orbitWeight > 0)) return;
    const x = bodies.x[b]!;
    const y = bodies.y[b]!;
    const rock = shipAim.blockingRock(ships, bodies, x, y, at.x, at.y, b, tb);
    if (rock < 0) return;
    const rb = bodies.indexOf(ships.bodyIds[rock]!);
    const ox = x - bodies.x[rb]!;
    const oy = y - bodies.y[rb]!;
    const r = length(ox, oy);
    if (!(r > 0)) return;
    const ux = ox / r;
    const uy = oy / r;
    // The way round that is shorter to where the target is.
    const sense = ux * (at.y - bodies.y[rb]!) - uy * (at.x - bodies.x[rb]!) >= 0 ? 1 : -1;
    const rvx = bodies.vx[b]! - bodies.vx[rb]!;
    const rvy = bodies.vy[b]! - bodies.vy[rb]!;
    shipClaw.wellPullOn(ships, bodies, b, rb);
    const free = sqrt(length(ships.partAt.x, ships.partAt.y) * r);
    const speed = free > 0 ? free : min(length(rvx, rvy), approach.approachSpeed);
    const clear = bodies.radius[rb]! + ships.designs[i]!.radius * (1 + approach.separationRadii);
    const out = r < clear ? (clear - r) / approach.responseTime : 0;
    // Falling round it: the pull, which the helm leaves to bend its way, is all it speeds up by.
    urge(
        ships,
        approach.orbitWeight * URGE_REFERENCE * ships.blockDepth,
        bodies.vx[rb]! - sense * uy * speed + ux * out,
        bodies.vy[rb]! + sense * ux * speed + uy * out,
        ships.partAt.x,
        ships.partAt.y,
    );
}

/**
 * Coast on a circular orbit of the well pulling hardest on body `b`, at its
 * present height and the way it already goes round: holding still against
 * the pull would burn its tanks dry and then drop it. Nothing in no pull.
 */
export function settle(ships: Ships, bodies: Bodies, b: number, weight: number): void {
    const x = bodies.x[b]!;
    const y = bodies.y[b]!;
    let best = -1;
    let strongest = 0;
    for (let w = 0; w < ships.wells.length; w++) {
        const well = ships.wells[w]!;
        const pull = wellPull(well, x, y) * length(well.x - x, well.y - y);
        if (pull > strongest) {
            strongest = pull;
            best = w;
        }
    }
    if (best < 0) return;
    const well = ships.wells[best]!;
    const ox = x - well.x;
    const oy = y - well.y;
    const r = length(ox, oy);
    if (!(r > 0)) return;
    const speed = sqrt(strongest * r);
    const ux = ox / r;
    const uy = oy / r;
    const sense = ox * (bodies.vy[b]! - (well.vy ?? 0)) - oy * (bodies.vx[b]! - (well.vx ?? 0)) >= 0 ? 1 : -1;
    // Its speed round the well holds it up there, so nothing more is asked of its engines (`holdAgainst`).
    urge(ships, weight, (well.vx ?? 0) - sense * uy * speed, (well.vy ?? 0) + sense * ux * speed);
}

/**
 * Close on `at` at `speed`, cancelling any sideways drift on the way. With a
 * rock or a friend's hull across the line to body `tb`, it keeps the speed it
 * has rather than adding to it, which leaves keeping clear and going round the
 * time they need.
 */
export function charge(ships: Ships, bodies: Bodies, i: number, b: number, at: Spot, speed: number, tb: number): void {
    const dx = at.x - bodies.x[b]!;
    const dy = at.y - bodies.y[b]!;
    const range = length(dx, dy);
    if (!(range > 0)) {
        urge(ships, URGE_REFERENCE, at.vx, at.vy);
        return;
    }
    const ux = dx / range;
    const uy = dy / range;
    const rvx = bodies.vx[b]! - at.vx;
    const rvy = bodies.vy[b]! - at.vy;
    const closing = rvx * ux + rvy * uy;
    const x = bodies.x[b]!;
    const y = bodies.y[b]!;
    // A fighter overflies a friend's hull until it commits, which is not until it is about to strike (`commitOne`).
    const friend = !ships.designs[i]!.fighter && shipAim.friendBetween(ships, bodies, i, b, at.x, at.y, tb);
    const blocked = friend || shipAim.blockingRock(ships, bodies, x, y, at.x, at.y, b, tb) >= 0;
    // Never kept faster than it was told to hit at.
    let want = blocked ? min(speed, max(0, closing)) : speed;
    // Drifting across the line by more than the target is wide in the time it
    // will take to arrive, it misses unless it takes the drift out first. Its
    // push goes along the change of velocity it asks for, so the more of that
    // is speeding up the less goes into the drift: it speeds up only by what
    // still leaves enough across to take the drift out in the time it has,
    // and holds its speed if none would. A ram that sped up at where the
    // target was put a sliver of its push into the drift and flew past.
    const drift = abs(rvx * uy - rvy * ux);
    const push = pushAbility(ships, bodies, i, b);
    if (push > 0 && drift * range > bodies.radius[tb]! * max(0, closing) && closing > 0) {
        const spare = push * (range / closing - ships.pushDelay);
        want = min(want, closing + (spare > drift ? sqrt(spare * spare - drift * drift) : 0));
    }
    urge(ships, URGE_REFERENCE, at.vx + ux * want, at.vy + uy * want);
}

/**
 * How fast ship `i` may make for corner `corner` on its way to (`gx`, `gy`),
 * m/s, so the turn there is one it can make on its push: the change of
 * velocity the turn asks, twice the speed by the sine of half the angle, in
 * the time it has to the corner.
 */
function cornerSpeed(ships: Ships, bodies: Bodies, i: number, b: number, corner: Spot, gx: number, gy: number): number {
    const ax = corner.x - bodies.x[b]!;
    const ay = corner.y - bodies.y[b]!;
    const bx = gx - corner.x;
    const by = gy - corner.y;
    const la = length(ax, ay);
    const lb = length(bx, by);
    const push = pushAbility(ships, bodies, i, b);
    if (!(la > 0) || !(lb > 0) || !(push > 0)) return Infinity;
    const halfSine = sqrt(max(0, (1 - (ax * bx + ay * by) / (la * lb)) / 2));
    return sqrt((push * la) / max(2 * halfSine, CORNER_FLOOR));
}

export function hold(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    at: Spot,
    minRange: number,
    maxRange: number,
    approachSpeed: number,
    weight: number,
    fightingAt?: number,
    goal: number = NO_TARGET,
): void {
    const fighting = fightingAt !== undefined;
    // Set again below while it is still closing on a curve planned on its mains.
    const wasOnMains = ships.brakingOnMains[i] === 1;
    if (fighting) {
        ships.brakingOnMains[i] = 0;
        ships.running[i] = 0;
    }
    if (!(weight > 0)) return;
    if (goal !== NO_TARGET && waitForProbe(ships, bodies, i, b, at, maxRange, approachSpeed, weight)) return;
    const dx = at.x - bodies.x[b]!;
    const dy = at.y - bodies.y[b]!;
    const range = length(dx, dy);
    // Still to close, by a corner round whatever stands in the way (`shipRoute`).
    if (goal !== NO_TARGET && range > maxRange && shipRoute.route(ships, bodies, i, b, at.x, at.y, goal, shipRoute.GOAL_CLEAR, ROUTE)) {
        seek(ships, bodies, b, ROUTE, approachSpeed, weight);
        return;
    }
    if (fighting && range > 0 && ships.doctrines[i]!.approach.tangentialMax > 0) {
        pass(ships, bodies, i, b, at, dx / range, dy / range, range, minRange, maxRange, approachSpeed, fightingAt, weight);
        return;
    }
    let vx = at.vx;
    let vy = at.vy;
    if (range > 0) {
        // How far into the fade at either edge, signed: positive means too far
        // away. Measured from the fade's inner side, where the pull starts.
        const fade = ships.doctrines[i]!.approach.bandFade;
        let near = minRange * (1 + fade);
        let far = maxRange * (1 - fade);
        if (near > far) near = far = (near + far) / 2;
        // A craft coming in plans to stop by the middle of the band rather than
        // at its edge, braking across the band's width, and so goes on gliding
        // in past the edge while it is still closing.
        const middle = (near + far) / 2;
        const closingIn = ((bodies.vx[b]! - vx) * dx + (bodies.vy[b]! - vy) * dy) / range;
        const sense = range > far || (range > middle && closingIn > 0) ? 1 : range < near ? -1 : 0;
        if (sense !== 0) {
            // The way the band lies, and how fast this craft is already heading
            // that way relative to the other.
            const share = sense > 0 ? edgeFade(range - maxRange, maxRange, fade) : edgeFade(minRange - range, minRange, fade);
            if (fighting) ships.fightFade = share;
            const ux = (sense * dx) / range;
            const uy = (sense * dy) / range;
            const making = sense * closingIn;

            const approach = ships.doctrines[i]!.approach;
            const facing = fightingAt ?? bodies.angle[b]!;
            const push = accelerationAlong(ships, bodies, i, b, ux, uy, facing);
            const retro = max(accelerationAlong(ships, bodies, i, b, -ux, -uy, facing), BRAKE_FLOOR * push);
            const accelerate = approach.accelerate * push;
            const gap = sense > 0 ? range - middle : near - range;
            // Braking against the strongest pull on the way, but on a tenth of what it has at least.
            const against = pullOnWay(ships, bodies.x[b]!, bodies.y[b]!, ux, uy, gap);
            const brake = approach.brake * max(retro - against, BRAKE_FLOOR * retro);

            // The fastest it can be making and still stop in the gap, allowing for
            // the pilot taking its response time to answer. Braking itself is
            // never capped: `brake` is what the curve plans on, and a craft that
            // has fallen behind it spends whatever it has.
            const response = approach.responseTime;
            let stopping = stoppingSpeed(brake, gap, response);
            // A craft that turns to burn brakes on its mains, once it has turned,
            // and is held to it: a curve planned on them is one it cannot stop on
            // otherwise.
            if (fighting) {
                const onRetros = stopping;
                const mains = max(0, mainsBrake(ships, bodies, i, b, retro) - approach.brake * against);
                // Turned away and back again: it fights facing the other way. Only
                // when that gets it there sooner, turns and all, since on a short run
                // in a flip costs more than it saves; and coming in, only when its
                // retros could not stop it by the middle of the band with its guns
                // on, allowing for the pilot running a response time behind its
                // curve: a wide band is room to brake gently, guns on.
                const turn = halfTurnTime(ships, bodies, i, b);
                const turned = mains > brake ? stoppingSpeed(mains, gap, response + turn) : 0;
                const flipped = arrivalTime(mains, gap, approachSpeed, response + turn) + turn;
                const held = arrivalTime(brake, gap, approachSpeed, response);
                const sooner = turned > stopping && flipped < held && (sense < 0 || making > stoppingSpeed(brake, gap, 0));
                if (sooner) stopping = turned;
                // Already turned onto them: planned on them, with no turn to allow for.
                if (wasOnMains && mains > 0) stopping = max(stopping, stoppingSpeed(mains, gap, response));
                // Once on it, held to it until it has stopped closing, or in the fade,
                // where it is asked for a crawl rather than a stop, until its retros
                // could stop it with its guns on.
                // On the curve: going as fast as it can stop from on its mains, so it
                // has to turn and start now.
                const onCurve = sooner && turned < approachSpeed && making >= turned;
                const done = share < 1 ? onRetros : 0;
                ships.brakingOnMains[i] = sense > 0 && making > done && (onCurve || wasOnMains) ? 1 : 0;
            }
            // Eased in across the fade, so it settles where this balances
            // whatever else it wants rather than bouncing off the edge. Coming in,
            // asked to speed up only by the pull into the band, and otherwise to
            // keep what it is making, down the curve that stops it by the middle.
            let radial =
                sense > 0
                    ? min(
                          approachSpeed,
                          stopping,
                          max(making, min(approachSpeed, stoppingSpeed(brake, max(0, range - far), response)) * share),
                      )
                    : min(approachSpeed, stopping) * share;
            // A share below one caps how much faster it asks to be going within
            // one response time, which caps the push the pilot demands. At one it
            // is left alone, since the layout is the cap then, and capping the want
            // as well would only let a sideways correction crowd it out.
            if (approach.accelerate < 1) {
                radial = min(radial, max(making, 0) + accelerate * response);
            }
            vx += ux * radial;
            vy += uy * radial;
        }
    }
    urge(ships, weight, vx, vy);
}

/** The share of its pull a turn at the band's edge may take for a craft to plan on circling there. */
const CIRCLE_MARGIN = 0.5;

/**
 * Attack on the move, for a doctrine that wants sideways speed: hold it
 * between `tangentialMin` and `tangentialMax` relative to the target, going
 * round whichever way it already is, since that costs the least.
 *
 * Out past the band it comes in, no faster than it can slow by the band to
 * the speed it means to pass at, changing its sideways speed only as far as
 * it must to meet the band with one in its band: the least change, so a
 * doctrine whose band starts at nought keeps what it has. In the band it circles if it has
 * the speed and its thrust can hold the turn at it, closing no further inside
 * the inner edge; otherwise it carries on through on a pass. Out past the
 * band on the far side, the same line points it back, which is a turn onto
 * its mains for the next pass.
 */
export function pass(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    at: Spot,
    ux: number,
    uy: number,
    range: number,
    minRange: number,
    maxRange: number,
    approachSpeed: number,
    facing: number,
    weight: number,
): void {
    const approach = ships.doctrines[i]!.approach;
    const lo = approach.tangentialMin;
    const hi = approach.tangentialMax;
    const rvx = bodies.vx[b]! - at.vx;
    const rvy = bodies.vy[b]! - at.vy;
    const across = ux * rvy - uy * rvx;
    // Kept until it is plainly going round the other way, so a craft with
    // next to no sideways speed does not flip from side to side.
    let side = ships.passSide[i]!;
    if (side === 0 || across * side < -lo / 2) side = across < 0 ? -1 : 1;
    ships.passSide[i] = side;
    const tx = -uy * side;
    const ty = ux * side;
    const closing = rvx * ux + rvy * uy;
    const speed = clamp(across * side, lo, hi);
    const inner = minRange > 0 ? minRange : maxRange / 2;
    const arrive = clamp(approachSpeed, lo, hi);
    // Across the fade at the outer edge it is part way from going round to
    // coming back in, so a craft riding that edge leans on its mains gently
    // and steadily rather than in bursts each time it crosses the line.
    const out = edgeFade(range - maxRange, maxRange, approach.bandFade);
    let wantX = 0;
    let wantY = 0;
    if (range > maxRange) ships.running[i] = 1;
    if (out > 0) {
        // Sideways, only as much change as it takes to meet the band's edge with a speed in its band: on a
        // straight line sideways speed grows as range shrinks, so what it has now meets the edge
        // `range / maxRange` times as fast.
        const k = maxRange / range;
        const sideways = clamp(across * side, lo * k, hi * k);
        // In, as fast as it can slow from by the band to crossing its edge as fast as a line grazing the
        // inner edge would; or, if it will circle at the speed it meets the band with, no faster than it
        // can stop from across the band.
        const brake = approach.brake * accelerationAlong(ships, bodies, i, b, -ux, -uy, facing);
        const edge = min(1, inner / maxRange);
        const grazing = arrive * sqrt(1 - edge * edge);
        const meets = sideways / k;
        const pull = approach.accelerate * accelerationAlong(ships, bodies, i, b, ux, uy, facing);
        const circles = (meets * meets) / maxRange <= CIRCLE_MARGIN * pull;
        const arriveIn = circles ? min(grazing, sqrt(2 * brake * max(0, maxRange - inner))) : grazing;
        const inward = max(arriveIn, min(approachSpeed, sqrt(arriveIn * arriveIn + 2 * brake * max(0, range - maxRange))));
        wantX += (ux * inward + tx * sideways) * out;
        wantY += (uy * inward + ty * sideways) * out;
    }
    if (out < 1) {
        // Circles only once it has the speed. Short of it, it carries on through
        // if it is passing, or heads out if not, and the run back in on its
        // mains brings it.
        const pull = approach.accelerate * accelerationAlong(ships, bodies, i, b, ux, uy, facing);
        const circling = across * side >= lo && (speed * speed) / range <= pull;
        const passing = circling || closing > lo / 2;
        const inside = edgeFade(inner - range, inner, approach.bandFade);
        // Neither: it carries on the way it is going, which takes it out past the
        // band, and is pushed out only once into the inner edge's fade, harder
        // the deeper it is; a craft still on its way in turned to burn away
        // before it had come anywhere near.
        const radial = circling ? min(closing, 0) * inside : passing ? closing : closing + (min(closing, -arrive) - closing) * inside;
        if (!passing && inside > 0.5 && range <= maxRange) ships.running[i] = 1;
        wantX += (ux * radial + tx * speed) * (1 - out);
        wantY += (uy * radial + ty * speed) * (1 - out);
    }
    urge(ships, weight, at.vx + wantX, at.vy + wantY);
}

/**
 * What this craft plans to brake at turned onto its mains, m/s²: `brake` of
 * its main thrust axis's acceleration, if its doctrine would turn to burn for
 * that over the `retro` it has with its guns held on, and 0 if not. Weighed
 * as `burnOrFight` weighs a change too big for the turn to matter, against
 * holding its guns on inside the band.
 */
export function mainsBrake(ships: Ships, bodies: Bodies, i: number, b: number, retro: number): number {
    const design = ships.designs[i]!;
    const approach = ships.doctrines[i]!.approach;
    const layout = ships.layoutOf(i);
    const bearing = pushBearing(layout, design.thrustBearing);
    const axis = layout.maxThrustAlong(cos(bearing), sin(bearing)) / movable(bodies.mass[b]!);
    if (!(axis > retro)) return 0;
    const turns = approach.burnWeight * ((axis - retro) / axis) > approach.rangeHold * (1 + BURN_MARGIN);
    return turns ? approach.brake * axis : 0;
}

/**
 * How hard ship `i` on body `b` can push along its strongest push, m/s², as
 * the helm would deliver it, and in `pushDelay` how long before it starts to:
 * its response time and a half turn, or, spinning (`spinWay`), a 1/π share of
 * that push on average, with half a spin to bring it round.
 */
export function pushAbility(ships: Ships, bodies: Bodies, i: number, b: number): number {
    const layout = ships.layoutOf(i);
    const approach = ships.doctrines[i]!.approach;
    const response = approach.responseTime;
    const bearing = pushBearing(layout, ships.designs[i]!.thrustBearing);
    const push = layout.maxThrustAlong(cos(bearing), sin(bearing)) / movable(bodies.mass[b]!);
    if (spinWay(layout, bearing, approach.usefulArm, turnLever(bodies.inertia[b]!, bodies.mass[b]!, bodies.radius[b]!)) !== 0) {
        ships.pushDelay = response + PI / STEER_SPIN;
        return push / PI;
    }
    ships.pushDelay = response + halfTurnTime(ships, bodies, i, b);
    return push;
}

/** Whether an FTL probe's wave pushes ship `i`, body `b`, harder than it can itself. The rest of its pushes a pilot answers. */
function waveAbove(ships: Ships, bodies: Bodies, i: number, b: number): boolean {
    const probe = ships.probe;
    if (probe === null || probe.wave === 0) return false;
    probe.pushHull(bodies.x[b]!, bodies.y[b]!);
    return length(probe.pushX, probe.pushY) > pushAbility(ships, bodies, i, b);
}

/** Seconds to turn half round from rest and stop there, flat out both ways. */
export function halfTurnTime(ships: Ships, bodies: Bodies, i: number, b: number): number {
    return hullTurnTime(ships, bodies, i, b, PI);
}

/** Seconds to turn through `by` radians from rest and stop there, flat out both ways. */
export function hullTurnTime(ships: Ships, bodies: Bodies, i: number, b: number, by: number): number {
    return turnTime(ships.layoutOf(i), bodies.inertia[b]!, by, ships.doctrines[i]!.approach.usefulArm);
}

/** What holding body `b` up against the wells and an FTL probe's push takes, m/s², from `holdAgainst`. */
const HOLD = { x: 0, y: 0 };

/**
 * How hard body `b` has to push away from each well to stay up against it, into `HOLD`: the well's pull,
 * less what going round it at the speed it means to have across the line to it, (`vx`, `vy`), already
 * answers, `v²/r`. None in an orbit, all of it to stop. All of it, `all`, closing on something to touch:
 * a landing on a rock in a well kills its speed round it faster than the pilot would catch it falling.
 * And all of an FTL probe's steady push where it is: over the hump at its circle's edge, and against being hurried in past it.
 */
function holdAgainst(ships: Ships, bodies: Bodies, b: number, vx: number, vy: number, all: boolean): void {
    HOLD.x = 0;
    HOLD.y = 0;
    const x = bodies.x[b]!;
    const y = bodies.y[b]!;
    for (let w = 0; w < ships.wells.length; w++) {
        const well = ships.wells[w]!;
        const dx = x - well.x;
        const dy = y - well.y;
        const r = length(dx, dy);
        if (!(r > 0)) continue;
        const ux = dx / r;
        const uy = dy / r;
        const across = ux * (vy - (well.vy ?? 0)) - uy * (vx - (well.vx ?? 0));
        const hold = max(0, wellPull(well, x, y) * r - (all ? 0 : (across * across) / r));
        HOLD.x += ux * hold;
        HOLD.y += uy * hold;
    }
    const { probe } = ships;
    if (probe === null) return;
    probe.steadyAt(x, y);
    HOLD.x -= probe.pushX;
    HOLD.y -= probe.pushY;
}

/** The wells' pull at a point, m/s², from `pullAt`. */
export const PULL = { x: 0, y: 0 };

/** The pull of every well in the battle at (`x`, `y`), into `PULL`. */
export function pullAt(ships: Ships, x: number, y: number): void {
    PULL.x = 0;
    PULL.y = 0;
    for (let w = 0; w < ships.wells.length; w++) {
        const well = ships.wells[w]!;
        const pull = wellPull(well, x, y);
        PULL.x += (well.x - x) * pull;
        PULL.y += (well.y - y) * pull;
    }
}

/**
 * Whether a craft that can push `lift` m/s² against the wells (`pushAbility`)
 * could keep at (`x`, `y`) with ship `t`, if `t` is moored or parked: the pull
 * there less what it is held to falls by, which a rock at a well's middle does
 * not. Something flying free is kept with by passing it or orbiting with it, not
 * by holding against the pull. Doctrine sends nothing where it could not climb
 * back out but a ram, which passes an infinite `lift`; one with no push goes
 * nowhere it could be sent from.
 */
export function keepsWith(ships: Ships, bodies: Bodies, lift: number, t: number, x: number, y: number): boolean {
    if (lift === Infinity || !(lift > 0)) return true;
    let held = t;
    for (let k = 0; k < 4 && ships.parkedOn[held]! >= 0 && ships.alive[ships.parkedOn[held]!] === 1; k++) held = ships.parkedOn[held]!;
    const hb = held === t ? -1 : bodies.indexOf(ships.bodyIds[held]!);
    if (hb < 0) return true;
    pullAt(ships, bodies.x[hb]!, bodies.y[hb]!);
    const fallX = PULL.x;
    const fallY = PULL.y;
    pullAt(ships, x, y);
    return length(PULL.x - fallX, PULL.y - fallY) <= lift;
}

/** How many points along the way to a stop `pullOnWay` reads the pull at. */
const PULL_SAMPLES = 6;

/**
 * The strongest pull of the wells, m/s², anywhere on the way from (`x`, `y`)
 * `gap` metres along (`ux`, `uy`): what a craft planning to stop there must
 * hold off as well as stop, wherever on the way it is braking, rather than
 * the pull where it is now, which far up a well is a fraction of the pull at
 * the bottom.
 */
export function pullOnWay(ships: Ships, x: number, y: number, ux: number, uy: number, gap: number): number {
    let most = 0;
    for (let k = 0; k <= PULL_SAMPLES; k++) {
        const along = (gap * k) / PULL_SAMPLES;
        pullAt(ships, x + ux * along, y + uy * along);
        most = max(most, length(PULL.x, PULL.y));
    }
    return most;
}

/** How hard this craft can accelerate along a world direction facing `angle`, m/s². */
export function accelerationAlong(ships: Ships, bodies: Bodies, i: number, b: number, dirX: number, dirY: number, angle: number): number {
    const c = cos(angle);
    const s = sin(angle);
    const force = ships.layoutOf(i).maxThrustAlong(dirX * c + dirY * s, -dirX * s + dirY * c);
    return force / movable(bodies.mass[b]!);
}

/** Where a craft covering first stations, filled by `guardStation`. */
const GUARD_AT = { x: 0, y: 0, vx: 0, vy: 0, radius: 0 };
/** Scratch for where the enemy it guards against is. */
const GUARDED = { x: 0, y: 0, vx: 0, vy: 0, radius: 0 };

/**
 * The place on ship `i`'s band round `charge`, from `inner` to `station` out,
 * nearest the range it would fight its chosen enemy from, into `GUARD_AT`,
 * moving with its charge; false with no enemy to place it by.
 */
function guardStation(ships: Ships, bodies: Bodies, i: number, charge: Spot, inner: number, station: number): boolean {
    const enemy = ships.chosen[i]!;
    const eb = enemy === NO_TARGET ? -1 : bodies.indexOf(ships.bodyIds[enemy]!);
    const order = shipOrders.effectiveOrder(ships, i);
    if (eb < 0 || order === undefined) return false;
    const at = ships.locate(bodies, enemy, eb, GUARDED);
    const dx = at.x - charge.x;
    const dy = at.y - charge.y;
    const apart = length(dx, dy);
    if (!(apart > 0)) return false;
    // Along the line to the enemy, by as much as the charge is off the middle of
    // its fighting band, within the band; never inside its inside edge.
    let along = clamp(apart - (order.minRange + order.maxRange) / 2, -station, station);
    if (abs(along) < inner) along = along < 0 ? -inner : inner;
    GUARD_AT.x = charge.x + (dx / apart) * along;
    GUARD_AT.y = charge.y + (dy / apart) * along;
    GUARD_AT.vx = charge.vx;
    GUARD_AT.vy = charge.vy;
    return true;
}

/**
 * Fighting first, make for its band round `charge` only across the line to
 * its enemy, as firmly as the fight: what it already wants along that line is
 * kept as it is, so it holds its range and its guns on target while it closes
 * up. False with no enemy, or nothing wanted yet to keep.
 */
function sideways(ships: Ships, bodies: Bodies, i: number, b: number, charge: Spot, inner: number, station: number): boolean {
    const enemy = ships.chosen[i]!;
    const eb = enemy === NO_TARGET ? -1 : bodies.indexOf(ships.bodyIds[enemy]!);
    if (eb < 0 || !(ships.urgeWeight > 0)) return false;
    const at = ships.locate(bodies, enemy, eb, GUARDED);
    const ex = bodies.x[b]! - at.x;
    const ey = bodies.y[b]! - at.y;
    const range = length(ex, ey);
    const cx = bodies.x[b]! - charge.x;
    const cy = bodies.y[b]! - charge.y;
    const gap = length(cx, cy);
    if (!(range > 0) || !(gap > 0)) return false;
    const ux = ex / range;
    const uy = ey / range;
    // Towards the nearest place on its band, or with its charge once there.
    const off = clamp(gap, inner, station) - gap;
    let vx = charge.vx;
    let vy = charge.vy;
    if (abs(off) > (station - inner) / 2) {
        const speed = (off > 0 ? 1 : -1) * ships.doctrines[i]!.approach.approachSpeed;
        vx += (cx * speed) / gap;
        vy += (cy * speed) / gap;
    }
    const across = vx * ux + vy * uy;
    const along = (ships.urgeVx * ux + ships.urgeVy * uy) / ships.urgeWeight;
    urge(ships, URGE_REFERENCE, vx - across * ux + along * ux, vy - across * uy + along * uy);
    return true;
}

/**
 * Stay with what this craft is covering, and say what that is.
 *
 * The pull fades to nothing as the gap closes (`cohesionUrge`), so a craft
 * that has caught up is steered by the fight alone until the fight has drawn
 * it off again — which is what has a fleet close up, advance while it is
 * closed up, and gather when it straggles, rather than either huddling or
 * stringing out.
 */
export function cover(ships: Ships, bodies: Bodies, i: number, b: number): number {
    const consort = shipDecide.liveConsort(ships, bodies, i, b);
    if (consort === NO_TARGET) return NO_TARGET;
    const cb = bodies.indexOf(ships.bodyIds[consort]!);

    const design = ships.designs[i]!;
    const station = shipDecide.escortBand(ships, i, design, consort);
    const inner = shipDecide.escortInnerEdge(ships, i, design, consort, station);
    const charge = ships.locate(bodies, consort, cb, ships.coverAt);
    if (ships.guarding[i] === 1 && guardStation(ships, bodies, i, charge, inner, station)) {
        // Covering first: for the place on its band nearest where it would fight
        // from, as firmly as an order, so it burns there rather than sidling.
        const told = shipOrders.effectiveOrder(ships, i);
        hold(
            ships,
            bodies,
            i,
            b,
            GUARD_AT,
            0,
            (station - inner) / 2,
            told?.approachSpeed ?? ships.doctrines[i]!.approach.approachSpeed,
            URGE_REFERENCE,
            undefined,
            consort,
        );
        return consort;
    }
    if (ships.guarding[i] !== 1 && sideways(ships, bodies, i, b, charge, inner, station)) return consort;
    const gap = length(bodies.x[cb]! - bodies.x[b]!, bodies.y[cb]! - bodies.y[b]!);
    // Told to, it holds the band as firmly as it would a station.
    const weight =
        ships.defendingOf(i) === consort
            ? URGE_REFERENCE
            : cohesionUrge(ships.doctrines[i]!.targeting, gap, station, ships.doctrines[i]!.approach.bandFade, inner);
    const told = ships.getCurrentOrder(i);
    const speed = told?.defend === true && told.target === consort ? told.speed : undefined;
    hold(ships, bodies, i, b, charge, inner, station, speed ?? ships.doctrines[i]!.approach.approachSpeed, weight, undefined, consort);
    return consort;
}

/**
 * Keep out of everybody's way.
 *
 * Whoever it is: a collision hurts both hulls whichever side they are on,
 * and a craft that swerved only for its friends would ram its enemies by
 * accident and call it tactics.
 *
 * **Steered by where a neighbour will be, not by where it is.** Distance
 * alone cannot do this job: a craft holding station a hull's width away is
 * no danger at all and one crossing at two hundred metres a second is,
 * and a bubble treats them the same — so it shoves at things already moving
 * apart and has nothing to say about the thing about to arrive. Measured,
 * a plain bubble moved a fleet action's contacts by a tenth and made some of
 * them worse.
 *
 * So: how long until this pair is at its closest, and how close that will
 * be. A pair that is already opening is left alone, and one that is closing
 * is answered by a want to be somewhere else *at that moment* — steering
 * away from where the gap will be, which is a heading change rather than a
 * stop, so a craft keeps the speed it is carrying and passes wider.
 *
 * The urgency is how little room the pass will leave and how soon it is, so
 * keeping clear is a whisper at the edge of the look-ahead and the loudest
 * thing in the blend just before a collision.
 */
/** Whether ship `e` can hurt anything: a main gun that can fire, or a ram doctrine and the control to fly it. */
export function armed(ships: Ships, e: number): boolean {
    if (ships.alive[e] !== 1 || ships.derelict[e] === 1) return false;
    return !ships.isDisarmed(e) || (ships.doctrines[e]!.approach.ramRadii > 0 && ships.hasControl(e));
}

/**
 * What a flee order runs from or hides behind now: its target, or
 * `NO_TARGET` for every armed enemy, which is also what it falls back on
 * once an enemy it was running from can no longer hurt it, or cover it was
 * hiding behind is gone altogether. Cover destroyed is still hidden behind,
 * as a wreck.
 */
export function fleeTarget(ships: Ships, order: Readonly<Order>): number {
    const t = order.target;
    if (t === NO_TARGET || ships.alive[t] !== 1) return NO_TARGET;
    return order.hide === true || armed(ships, t) ? t : NO_TARGET;
}

/**
 * Weigh the armed enemies of ship `i` whose reach, times its `fleeMargin`,
 * point (`x`, `y`) is inside: `only` alone, or all of them for `NO_TARGET`.
 * Each by how deep inside it is, and one with a gun on ship `i` by its
 * `aimedWeight` more. Leaves the weighted sum of directions to them in
 * `threatX` and `threatY`, and says how much they weigh in all.
 */
export function threats(ships: Ships, bodies: Bodies, i: number, b: number, x: number, y: number, only: number): number {
    const approach = ships.doctrines[i]!.approach;
    const mine = ships.designs[i]!.radius;
    let tx = 0;
    let ty = 0;
    let total = 0;
    for (let e = 0; e < ships.alive.length; e++) {
        if ((only !== NO_TARGET && e !== only) || !ships.hostile(i, e) || !armed(ships, e)) continue;
        const eb = bodies.indexOf(ships.bodyIds[e]!);
        if (eb < 0 || eb === b) continue;
        const clear = (shipSupply.fightReach(ships, e) + mine) * approach.fleeMargin;
        const dx = bodies.x[eb]! - x;
        const dy = bodies.y[eb]! - y;
        const d = length(dx, dy);
        if (!(d < clear) || !(d > 0)) continue;
        const weight = (1 - d / clear) * (aimsAt(ships, e, i) ? approach.aimedWeight : 1);
        tx += (weight * dx) / d;
        ty += (weight * dy) / d;
        total += weight;
    }
    ships.threatX = tx;
    ships.threatY = ty;
    return total;
}

/** Whether any of ship `e`'s mounts is aimed at ship `i`. */
export function aimsAt(ships: Ships, e: number, i: number): boolean {
    const aiming = ships.turretAiming[e]!;
    for (let t = 0; t < aiming.length; t++) if (aiming[t] === i) return true;
    return false;
}

/**
 * Fly a flee order. Running from what is within reach of it, straight away
 * at its approach speed; clear of them all, easing off at `FLEE_EASE`, so it
 * neither leaves its friends behind nor has to brake hard to run again.
 * Hiding, round to its cover's side away from the threats to it, as close as
 * its keeping clear of anything holds it, and moving with it there. Says
 * whether it is running, to point its mains that way.
 */
export function flee(ships: Ships, bodies: Bodies, i: number, b: number, order: Readonly<Order>): boolean {
    const approach = ships.doctrines[i]!.approach;
    const from = fleeTarget(ships, order);
    const vx = bodies.vx[b]!;
    const vy = bodies.vy[b]!;
    const cb = from !== NO_TARGET && order.hide === true ? bodies.indexOf(ships.bodyIds[from]!) : -1;
    if (cb >= 0 && cb !== b) return hide(ships, bodies, i, b, cb);

    const weight = threats(ships, bodies, i, b, bodies.x[b]!, bodies.y[b]!, from);
    if (weight > 0) {
        const away = length(ships.threatX, ships.threatY);
        if (away > 0) {
            urge(ships, URGE_REFERENCE, (-ships.threatX / away) * approach.approachSpeed, (-ships.threatY / away) * approach.approachSpeed);
            return true;
        }
    }
    const speed = length(vx, vy);
    const keep = speed > 0 ? max(0, 1 - (FLEE_EASE * approach.responseTime) / speed) : 0;
    urge(ships, URGE_REFERENCE, vx * keep, vy * keep);
    return false;
}

/** How far from the centre of cover of radius `cover` a ship of radius `own` hides, metres: its avoidance distance off the cover's skin. */
export function hidingDistance(own: number, cover: number, separationRadii: number): number {
    return cover + own * (1 + max(0, separationRadii));
}

/**
 * Whether the spot ship `i` would hide at behind cover `cb` is open to an
 * armed enemy: in its reach, with the cover's bounding circle not across the
 * line between them. The spot is the one `hide` makes for from the threats
 * to the cover; with none, nothing can reach it. Threats on every side leave
 * no spot behind it at all.
 */
export function exposedBehind(ships: Ships, bodies: Bodies, i: number, b: number, cb: number): boolean {
    const cx = bodies.x[cb]!;
    const cy = bodies.y[cb]!;
    if (!(threats(ships, bodies, i, b, cx, cy, NO_TARGET) > 0)) return false;
    const toward = length(ships.threatX, ships.threatY);
    if (!(toward > 0)) return true;
    const mine = ships.designs[i]!.radius;
    const cover = bodies.radius[cb]!;
    const off = hidingDistance(mine, cover, ships.doctrines[i]!.approach.separationRadii);
    const sx = cx - (ships.threatX / toward) * off;
    const sy = cy - (ships.threatY / toward) * off;
    for (let e = 0; e < ships.alive.length; e++) {
        if (!ships.hostile(i, e) || !armed(ships, e)) continue;
        const eb = bodies.indexOf(ships.bodyIds[e]!);
        if (eb < 0 || eb === b || eb === cb) continue;
        const ex = bodies.x[eb]!;
        const ey = bodies.y[eb]!;
        if (length(ex - sx, ey - sy) > shipSupply.fightReach(ships, e) + mine) continue;
        if (distanceToSegment(cx, cy, ex, ey, sx, sy) >= cover) return true;
    }
    return false;
}

/** Fly round behind cover `cb`, from the threats to it, or the nearest armed enemy when none is in reach of it. */
export function hide(ships: Ships, bodies: Bodies, i: number, b: number, cb: number): boolean {
    const approach = ships.doctrines[i]!.approach;
    const cx = bodies.x[cb]!;
    const cy = bodies.y[cb]!;
    let tx = 0;
    let ty = 0;
    if (threats(ships, bodies, i, b, cx, cy, NO_TARGET) > 0) {
        tx = ships.threatX;
        ty = ships.threatY;
    } else {
        let nearest = Infinity;
        for (let e = 0; e < ships.alive.length; e++) {
            if (!ships.hostile(i, e) || !armed(ships, e)) continue;
            const eb = bodies.indexOf(ships.bodyIds[e]!);
            if (eb < 0 || eb === b || eb === cb) continue;
            const d = length(bodies.x[eb]! - cx, bodies.y[eb]! - cy);
            if (d < nearest && d > 0) {
                nearest = d;
                tx = (bodies.x[eb]! - cx) / d;
                ty = (bodies.y[eb]! - cy) / d;
            }
        }
    }
    // With nothing to hide from, it stays on whichever side it is.
    let sx = cx - bodies.x[b]!;
    let sy = cy - bodies.y[b]!;
    const toward = length(tx, ty);
    if (toward > 0) {
        sx = tx / toward;
        sy = ty / toward;
    } else {
        const d = length(sx, sy);
        if (d > 0) {
            sx /= d;
            sy /= d;
        }
    }
    const touching = ships.designs[i]!.radius + bodies.radius[cb]!;
    const off = hidingDistance(ships.designs[i]!.radius, bodies.radius[cb]!, approach.separationRadii);
    // The spot, and the way to it.
    const dx = cx - sx * off - bodies.x[b]!;
    const dy = cy - sy * off - bodies.y[b]!;
    const gap = length(dx, dy);
    let wx = bodies.vx[cb]!;
    let wy = bodies.vy[cb]!;
    if (gap > 0) {
        const ux = dx / gap;
        const uy = dy / gap;
        const push = accelerationAlong(ships, bodies, i, b, ux, uy, bodies.angle[b]!);
        const retro = max(accelerationAlong(ships, bodies, i, b, -ux, -uy, bodies.angle[b]!), BRAKE_FLOOR * push);
        const brake = approach.brake * max(retro - pullOnWay(ships, bodies.x[b]!, bodies.y[b]!, ux, uy, gap), BRAKE_FLOOR * retro);
        const speed = min(approach.approachSpeed, stoppingSpeed(brake, gap, approach.responseTime));
        wx += ux * speed;
        wy += uy * speed;
    }
    urge(ships, URGE_REFERENCE, wx, wy);
    return gap > touching;
}

/** How far round a rock from its carrier, as a cosine, a craft coming in to land may be and still pass over the rock. */
const CARRIER_SIDE = 0.5;

/** Scratch for `avoid`: what it is keeping clear of this call, gathered before any of it is pushed from. */
const AVOID = {
    count: 0,
    t: new Int32Array(16),
    flags: new Uint8Array(16),
    ox: new Float64Array(16),
    oy: new Float64Array(16),
    ovx: new Float64Array(16),
    ovy: new Float64Array(16),
    cx: new Float64Array(16),
    cy: new Float64Array(16),
    cvx: new Float64Array(16),
    cvy: new Float64Array(16),
    touching: new Float64Array(16),
    room: new Float64Array(16),
    shared: new Float64Array(16),
    presence: new Float64Array(16),
    awayX: new Float64Array(16),
    awayY: new Float64Array(16),
    weight: new Float64Array(16),
    dodge: new Float64Array(16),
};
const ROCK = 1;
const SOFT = 2;

/** A copy of `array` with room for `size`. */
function grown<T extends Float64Array | Int32Array | Uint8Array>(array: T, size: number): T {
    const copy = new (array.constructor as new (n: number) => T)(size);
    copy.set(array);
    return copy;
}

/** The next slot in `AVOID`, growing it first if `needed` slots would not fit: rarely, and never again once grown. */
function gathered(needed: number): number {
    if (needed > AVOID.t.length) {
        const size = 2 * needed;
        AVOID.t = grown(AVOID.t, size);
        AVOID.flags = grown(AVOID.flags, size);
        AVOID.ox = grown(AVOID.ox, size);
        AVOID.oy = grown(AVOID.oy, size);
        AVOID.ovx = grown(AVOID.ovx, size);
        AVOID.ovy = grown(AVOID.ovy, size);
        AVOID.cx = grown(AVOID.cx, size);
        AVOID.cy = grown(AVOID.cy, size);
        AVOID.cvx = grown(AVOID.cvx, size);
        AVOID.cvy = grown(AVOID.cvy, size);
        AVOID.touching = grown(AVOID.touching, size);
        AVOID.room = grown(AVOID.room, size);
        AVOID.shared = grown(AVOID.shared, size);
        AVOID.presence = grown(AVOID.presence, size);
        AVOID.awayX = grown(AVOID.awayX, size);
        AVOID.awayY = grown(AVOID.awayY, size);
        AVOID.weight = grown(AVOID.weight, size);
        AVOID.dodge = grown(AVOID.dodge, size);
    }
    return AVOID.count;
}

/**
 * Each room in `AVOID`, shared with what stands across from it where both will not fit between them:
 * the smaller kept if it fits in half the gap, the larger given the rest, so the two meet in it and a
 * craft between them is pushed to there rather than hard away from the nearer. As much as the other
 * is there to be kept clear of (`presence`), and as squarely across as it stands, so nothing steps.
 * Only where one of the two is a rock, which cannot give way: ships across from each other both can,
 * and an escort's ring is full of them, kept apart by their soft edges.
 */
function shareGaps(): void {
    const n = AVOID.count;
    for (let k = 0; k < n; k++) AVOID.shared[k] = AVOID.room[k]!;
    for (let k = 0; k < n; k++) {
        for (let m = k + 1; m < n; m++) {
            if (((AVOID.flags[k]! | AVOID.flags[m]!) & ROCK) === 0) continue;
            const ax = AVOID.cx[k]! - AVOID.ox[k]!;
            const ay = AVOID.cy[k]! - AVOID.oy[k]!;
            const bx = AVOID.cx[m]! - AVOID.ox[m]!;
            const by = AVOID.cy[m]! - AVOID.oy[m]!;
            const la = length(ax, ay);
            const lb = length(bx, by);
            if (!(la > 0) || !(lb > 0)) continue;
            const across = -(ax * bx + ay * by) / (la * lb);
            if (!(across > 0)) continue;
            const rk = AVOID.room[k]!;
            const rm = AVOID.room[m]!;
            const gap = max(0, length(AVOID.cx[k]! - AVOID.cx[m]!, AVOID.cy[k]! - AVOID.cy[m]!) - AVOID.touching[k]! - AVOID.touching[m]!);
            if (rk + rm <= gap) continue;
            let fk: number;
            let fm: number;
            if (rk <= rm) {
                fk = min(rk, gap / 2);
                fm = gap - fk;
            } else {
                fm = min(rm, gap / 2);
                fk = gap - fm;
            }
            AVOID.shared[k] = min(AVOID.shared[k]!, rk - across * AVOID.presence[m]! * (rk - fk));
            AVOID.shared[m] = min(AVOID.shared[m]!, rm - across * AVOID.presence[k]! * (rm - fm));
        }
    }
}

/** How much further out than its clearance a ship waiting for an FTL probe may stand, in its own radii. */
const WAIT_ROOM = 2;
const BY_PROBE: Spot = { x: 0, y: 0, vx: 0, vy: 0, radius: 0 };

/** Put `BY_PROBE` at the middle of a probe's circle. */
function atProbe({ middle }: FtlProbe): void {
    BY_PROBE.x = middle.x;
    BY_PROBE.y = middle.y;
    BY_PROBE.vx = middle.vx;
    BY_PROBE.vy = middle.vy;
}

/** How far from the middle of a probe's circle ship `i` is clear of it, m. */
function outsideProbe(ships: Ships, probe: FtlProbe, i: number): number {
    return probe.radius + ships.designs[i]!.radius * (1 + ships.doctrines[i]!.approach.separationRadii);
}

/**
 * Making for something in the circle an FTL probe is about to come to, closer than `maxRange`,
 * which it would have to go in for: wait just outside instead. Returns whether it does.
 */
function waitForProbe(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    at: Spot,
    maxRange: number,
    approachSpeed: number,
    weight: number,
): boolean {
    const probe = ships.probe;
    if (probe === null || !probe.coming || !probe.holds(at.x, at.y) || maxRange > outsideProbe(ships, probe, i)) return false;
    waitOutside(ships, bodies, i, b, probe, approachSpeed, weight);
    return true;
}

function waitOutside(ships: Ships, bodies: Bodies, i: number, b: number, probe: FtlProbe, speed: number, weight: number): void {
    const from = outsideProbe(ships, probe, i);
    atProbe(probe);
    hold(ships, bodies, i, b, BY_PROBE, from, from + WAIT_ROOM * ships.designs[i]!.radius, speed, weight);
}

/**
 * Stay in an FTL probe's circle, clear of the probe and the edge, or outside it
 * until it comes; or for `out`, get out of the circle and go no nearer.
 */
function placeByProbe(ships: Ships, bodies: Bodies, i: number, b: number, probe: FtlProbe, way: "in" | "out", speed: number): void {
    if (way === "in" && probe.coming) {
        waitOutside(ships, bodies, i, b, probe, speed, URGE_REFERENCE);
        return;
    }
    atProbe(probe);
    if (way === "out") {
        hold(ships, bodies, i, b, BY_PROBE, outsideProbe(ships, probe, i), Infinity, speed, URGE_REFERENCE);
        return;
    }
    const mine = ships.designs[i]!.radius;
    const room = probe.roomFor(mine);
    const inner = probe.skin + mine + room;
    hold(ships, bodies, i, b, BY_PROBE, inner, max(inner, probe.radius - mine - room), speed, URGE_REFERENCE);
}

/** Add to `AVOID` the circle an FTL probe is about to come to, as something to keep `clearance` off like a rock: whatever is in it then is destroyed. */
function avoidProbe(ships: Ships, bodies: Bodies, i: number, b: number, clearance: number): void {
    const probe = ships.probe;
    if (probe === null || !probe.coming) return;
    const { x, y, vx, vy } = probe.middle;
    const n = gathered(AVOID.count + 1);
    AVOID.t[n] = NO_TARGET;
    AVOID.ox[n] = bodies.x[b]!;
    AVOID.oy[n] = bodies.y[b]!;
    AVOID.ovx[n] = bodies.vx[b]!;
    AVOID.ovy[n] = bodies.vy[b]!;
    AVOID.cx[n] = x;
    AVOID.cy[n] = y;
    AVOID.cvx[n] = vx;
    AVOID.cvy[n] = vy;
    AVOID.touching[n] = probe.radius + ships.designs[i]!.radius;
    AVOID.room[n] = clearance;
    AVOID.flags[n] = ROCK;
    AVOID.presence[n] = 1;
    AVOID.count = n + 1;
}

/** How long before it must start to stop for the edge a ship begins to, s, and how fast it goes back in from beyond where it means to stop, m/s. */
const EDGE_MARGIN = 3;
const EDGE_RETURN = 8;

/** How far off the edge of a bubble ship `i` keeps its hull, m. */
function edgeClearance(ships: Ships, probe: FtlProbe, i: number): number {
    const mine = ships.designs[i]!.radius;
    return min(mine * ships.doctrines[i]!.approach.separationRadii, probe.roomFor(mine));
}

/**
 * The furthest from `at` ship `i` can back off straight away from it before the edge of
 * the bubble it is in stops it (`keepInside`), m: asking for more would have it burn
 * outwards there, its back to what it is fighting. No limit out of a bubble.
 */
function roomBehind(ships: Ships, bodies: Bodies, i: number, b: number, at: Spot): number {
    const probe = ships.probe;
    if (probe === null || !probe.along) return Infinity;
    const x = bodies.x[b]! - probe.middle.x;
    const y = bodies.y[b]! - probe.middle.y;
    const dx = bodies.x[b]! - at.x;
    const dy = bodies.y[b]! - at.y;
    const range = length(dx, dy);
    if (!(range > 0)) return Infinity;
    const { radius } = ships.designs[i]!;
    const stop = max(0, probe.radius - radius - edgeClearance(ships, probe, i));
    const along = (x * dx + y * dy) / range;
    const across = stop * stop - (x * x + y * y - along * along);
    // `hold` backs off until it is this much further than the least range.
    const { bandFade } = ships.doctrines[i]!.approach;
    return max(0, range - along + sqrt(max(0, across))) / (1 + bandFade);
}

/**
 * In the bubble of an FTL probe, keep off its edge, which destroys what reaches
 * it: `avoid` inside out. Asks for the way it is going less what of it is
 * outwards, the louder the less time it has left to stop in.
 */
function keepInside(ships: Ships, bodies: Bodies, i: number, b: number): void {
    const probe = ships.probe;
    if (probe === null || !probe.along) return;
    const { approach } = ships.doctrines[i]!;
    const { middle } = probe;
    if (!(probe.radius > ships.designs[i]!.radius)) return;
    const clearance = edgeClearance(ships, probe, i);
    const stop = probe.radius - ships.designs[i]!.radius - clearance;
    const dx = bodies.x[b]! - middle.x;
    const dy = bodies.y[b]! - middle.y;
    const vx = bodies.vx[b]! - middle.vx;
    const vy = bodies.vy[b]! - middle.vy;
    const out = length(dx, dy);
    // Where it is going to cross where it means to stop, and when; or where it is, if it is past that.
    let when = 0;
    let nx = out > 0 ? dx / out : 0;
    let ny = out > 0 ? dy / out : 0;
    if (out < stop) {
        const speedSq = vx * vx + vy * vy;
        if (!(speedSq > 0)) return;
        const along = dx * vx + dy * vy;
        when = (sqrt(along * along + speedSq * (stop * stop - out * out)) - along) / speedSq;
        nx = (dx + vx * when) / stop;
        ny = (dy + vy * when) / stop;
    }
    const outwards = vx * nx + vy * ny;
    const past = clearance > 0 ? clamp((out - stop) / clearance, 0, 1) : 0;
    const push = pushAbility(ships, bodies, i, b);
    const takes = ships.pushDelay + (push > 0 ? max(0, outwards) / push : Infinity);
    const soon = outwards > 0 ? clamp((takes + EDGE_MARGIN - when) / EDGE_MARGIN, 0, 1) : 0;
    const weight = approach.separation * max(soon, past);
    if (!(weight > 0)) return;
    if (weight > ships.dodgeWeight) {
        ships.dodgeWeight = weight;
        ships.dodgeWhen = when;
        ships.dodgeRock = true;
        ships.dodgingFrom[i] = -1;
    }
    const back = max(0, outwards) + EDGE_RETURN * past;
    const wantVx = bodies.vx[b]! - nx * back;
    const wantVy = bodies.vy[b]! - ny * back;
    urge(ships, weight, wantVx, wantVy);
    ships.clearVx += weight * wantVx;
    ships.clearVy += weight * wantVy;
    ships.clearWeight += weight;
}

export function avoid(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    flying: number,
    covering: number,
    hulksOnly = false,
    ramming = false,
    landing = false,
): void {
    const approach = ships.doctrines[i]!.approach;
    if (!(approach.separation > 0) || !(approach.separationRadii > 0)) return;
    const mine = ships.designs[i]!.radius;
    // A rock or a friend it is ramming rides the body it is ramming.
    const flyingBody = flying === NO_TARGET ? -1 : bodies.indexOf(ships.bodyIds[flying]!);
    // Landing, nor the rock its carrier is moored to, which its pad sits against.
    const under = landing && flying !== NO_TARGET ? ships.carrierBodyOf(bodies, flying) : -1;
    const vx = bodies.vx[b]!;
    const vy = bodies.vy[b]!;
    const x = bodies.x[b]!;
    const y = bodies.y[b]!;
    // Its circle is its hull's, or its weapons layer's, which is off its middle (`hitCircle`).
    const own = ships.designs[i]!;
    const ownOff = abs(own.raisedX) + abs(own.raisedY);
    const reach = max(own.radius, own.raisedRadius);
    const swing = abs(bodies.angularVel[b]!) * ownOff;
    const horizon = max(0, approach.avoidHorizon);
    AVOID.count = 0;

    for (let t = 0; t < ships.alive.length; t++) {
        if (t === i || ships.alive[t] === 0) continue;
        // Never the thing it is flying at. Where a craft wants to be relative to
        // that is already decided, by an order or by the doctrine that chose it,
        // and a second opinion here is this code arguing with the orders it is
        // meant to be carrying out — a ship told to ram would sheer off at the
        // last moment and call it seamanship.
        // But for the carrier it lands on, whose deck it comes down onto between what stands up from it.
        const deck = landing && t === flying;
        if (t === flying && !deck) continue;
        // Nor its own fighters: a carrier trusts what flies from its pads to
        // keep clear of it, rather than running from its wing as it comes and goes.
        if (ships.home[t] === i) continue;
        const ob = bodies.indexOf(ships.bodyIds[t]!);
        // Before anything dearer is asked of it: in a fleet battle this is nearly every pair.
        if (ob < 0) continue;
        // Too far apart to come within the room kept between them inside the look-ahead, however they turn. A bound
        // on what follows, so it skips only what that would; not for a rock, looked for further ahead.
        if (!deck && ships.rockFlag[t] !== 1) {
            const theirs = ships.designs[t]!;
            const off = abs(theirs.raisedX) + abs(theirs.raisedY);
            const touching = reach + max(theirs.radius, theirs.raisedRadius);
            const dvx = bodies.vx[ob]! - vx;
            const dvy = bodies.vy[ob]! - vy;
            const closing = sqrt(dvx * dvx + dvy * dvy) + swing + abs(bodies.angularVel[ob]!) * off;
            const within = touching + max(mine, touching * approach.separationRadii) + ownOff + off + closing * horizon;
            const dx = bodies.x[ob]! - x;
            const dy = bodies.y[ob]! - y;
            // A little over, so that rounding never decides it.
            if (dx * dx + dy * dy > within * within * 1.0001) continue;
        }
        // Closing on a rock, it keeps clear of hulks, and of a friend moored to that rock, which stands where it is.
        const neighbour = hulksOnly && ships.hasControl(t) && shipForage.isMoored(ships, t) && ships.parkedOn[t] === flying;
        if (hulksOnly && ships.hasControl(t) && !neighbour) continue;
        // Ramming, it keeps clear of rocks and its own side, which nothing rams on purpose.
        if (ramming && !ships.isAsteroid(t) && !(ships.team[t] === ships.team[i] && ships.hasControl(t))) continue;
        // Nothing to keep clear of in something that cannot be hit.
        if (ob === b || bodies.ghost[ob] === 1 || !ships.meets(b, ob)) continue;
        // Wreckage lodged on the rock it closes on is part of that rock, for its robots to clear.
        if (hulksOnly && !neighbour && ob === flyingBody) continue;
        // Nor is a hulk the far side of the wreck it closes on, which it meets first, in its way.
        if (hulksOnly && !neighbour && flyingBody >= 0 && !ships.isAsteroid(flying)) {
            const nearX = bodies.x[b]! - bodies.x[flyingBody]!;
            const nearY = bodies.y[b]! - bodies.y[flyingBody]!;
            if (nearX * (bodies.x[ob]! - bodies.x[flyingBody]!) + nearY * (bodies.y[ob]! - bodies.y[flyingBody]!) < 0) continue;
        }
        // Coming in to grip, it is among rocks on purpose, and keeps clear of them as of anything.
        const rock = ships.rockFlag[t] === 1 && !hulksOnly;
        // Landing, nothing riding the hull it lands on: a copy on its carrier's slipway is that hull.
        if ((ramming || rock || landing) && ob === flyingBody && !deck) continue;
        // Nor the rock its carrier is moored to, which its pad sits against, once on the carrier's side of
        // it; round the far side, that rock is in its way like any other.
        if (ob === under && flyingBody >= 0) {
            const fx = bodies.x[b]! - bodies.x[ob]!;
            const fy = bodies.y[b]! - bodies.y[ob]!;
            const cx = bodies.x[flyingBody]! - bodies.x[ob]!;
            const cy = bodies.y[flyingBody]! - bodies.y[ob]!;
            if (fx * cx + fy * cy >= CARRIER_SIDE * length(fx, fy) * length(cx, cy)) continue;
        }

        // Only the part of each the other can hit: a fighter flies over a hull's deck.
        hitCircle(ships, bodies, i, b, t, OWN_CIRCLE);
        hitCircle(ships, bodies, t, ob, i, THEIR_CIRCLE);
        // Its deck's superstructure one piece at a time: the nearest miss of all of it.
        // Not the bay it is flying into, whose door it has to come up to, while it is out in front of the door;
        // nor anything of that ship once inside, where the bay's walls are all round it.
        const door = deck ? atDoor(ships, bodies, b, t, ob, ships.landingPad[i]!) : Door.Elsewhere;
        if (door === Door.Inside) continue;
        const into = door === Door.InFront ? ships.landingPad[i]! : -1;
        if (deck && !nearestRaised(ships, bodies, t, ob, OWN_CIRCLE, THEIR_CIRCLE, into)) continue;
        if (!(OWN_CIRCLE.r > 0) || !(THEIR_CIRCLE.r > 0)) continue;
        const touching = OWN_CIRCLE.r + THEIR_CIRCLE.r;
        // Clear of a rock, or of what it rams, by its own size, not by theirs, which would keep it a rock's breadth off.
        let room = (ramming || rock ? mine : touching) * approach.separationRadii;
        const aProbe = ships.probe !== null && t === ships.probe.ship;
        if (aProbe) room = min(room, ships.probe!.roomFor(mine));
        // From a neighbour on the rock only by its own size, or it could never grip the face beside it.
        if (neighbour) room = mine;
        // From another coming down on the same deck, only from touching: neighbouring pads are closer than the clearance.
        if (landing && ((ships.salvaging[t] === flying && ships.landingPad[t]! >= 0) || deck)) room = 0;
        // Closing straight in on a face chosen clear of both (`wayInClear`), only from touching them.
        if (hulksOnly && ships.gripClosing[i] === 1) room = 0;
        // Its charge no further out than its station, or the two wants fight:
        // covering pulls it in to where keeping clear pushes it out.
        if (t === covering) room = min(room, max(0, shipDecide.escortBand(ships, i, ships.designs[i]!, t) - touching));
        // And one covering it only inside the inside of that one's band, where it
        // keeps itself, or it runs from its own escort settling in the band.
        const escort = ships.consort[t] === i && ships.hasControl(t);
        // Two covering the same charge are both pulled to it, as an escort and its charge are.
        const fellow = covering !== NO_TARGET && ships.consort[t] === covering && ships.hasControl(t);
        if (escort) {
            const band = shipDecide.escortBand(ships, t, ships.designs[t]!, i);
            room = min(room, max(0, shipDecide.escortInnerEdge(ships, t, ships.designs[t]!, i, band) - touching));
        }
        const dx = THEIR_CIRCLE.x - OWN_CIRCLE.x;
        const dy = THEIR_CIRCLE.y - OWN_CIRCLE.y;
        const rvx = THEIR_CIRCLE.vx - OWN_CIRCLE.vx;
        const rvy = THEIR_CIRCLE.vy - OWN_CIRCLE.vy;

        // When they will be at their closest, and how far apart that is. A pair
        // already opening is at its closest *now*, which is what the clamp says
        // — and saying it that way rather than dropping the pair is what keeps
        // this continuous: an urge that vanished the instant two craft stopped
        // closing would step from its loudest to nothing at the very moment it
        // was loudest, and that discontinuity is enough to make two runs of the
        // same battle diverge from a rounding difference.
        const speedSq = rvx * rvx + rvy * rvy;
        const closing = dx * rvx + dy * rvy;
        const closest = speedSq > 0 ? max(0, -closing / speedSq) : 0;
        const missX = dx + rvx * closest;
        const missY = dy + rvy * closest;
        let miss = length(missX, missY);
        if (miss >= touching + room) continue;
        // Soon is when they touch, if they will: the closest the middles come is
        // far later than that for anything large.
        let when = miss < touching && speedSq > 0 ? max(0, closest - sqrt((touching * touching - miss * miss) / speedSq)) : closest;
        // Its charge, which covering pulls it towards, is kept clear of with a
        // soft edge, so the two settle where they balance, and so are its escort
        // and those covering the same charge; anything else is dodged flat out,
        // since nothing pulls it back, and so is a rock, which will not move.
        const soft = (t === covering || escort || fellow) && !rock;
        // Its charge already too close, and drawing closer too slowly to matter
        // within the look-ahead: answered as it stands now, or a pair drifting
        // together at a crawl, or at rest, would never be kept apart at all.
        if (soft && when > approach.avoidHorizon && length(dx, dy) < touching + room) {
            when = 0;
            miss = length(dx, dy);
        }
        // A pass that would come within its own clearance of a rock is looked for
        // however far ahead it is: a rock is big, and does not get out of the way.
        const clearance = aProbe ? room : mine * approach.separationRadii;
        const need = rock ? touching + clearance - miss : 0;
        if (when > approach.avoidHorizon && !(need > 0)) continue;
        // Nor a friend coming to land on it, dock with it or drink from it with
        // its claw: shying away from that is refusing it.
        if (ships.salvaging[t] === i && (ships.landingPad[t]! >= 0 || ships.dockPort[t]! >= 0 || !ships.hostile(t, i))) continue;

        const n = gathered(AVOID.count + 1);
        AVOID.t[n] = t;
        AVOID.ox[n] = OWN_CIRCLE.x;
        AVOID.oy[n] = OWN_CIRCLE.y;
        AVOID.ovx[n] = OWN_CIRCLE.vx;
        AVOID.ovy[n] = OWN_CIRCLE.vy;
        AVOID.cx[n] = THEIR_CIRCLE.x;
        AVOID.cy[n] = THEIR_CIRCLE.y;
        AVOID.cvx[n] = THEIR_CIRCLE.vx;
        AVOID.cvy[n] = THEIR_CIRCLE.vy;
        AVOID.touching[n] = touching;
        AVOID.room[n] = room;
        AVOID.flags[n] = (rock ? ROCK : 0) | (soft ? SOFT : 0);
        // How much it is there to be kept clear of, from nothing at the edge of being looked at at all.
        const soon = when < approach.avoidHorizon ? (1 - miss / (touching + room)) * (1 - when / approach.avoidHorizon) : 0;
        AVOID.presence[n] = clamp(max(soon, clearance > 0 ? need / clearance : 0), 0, 1);
        AVOID.count = n + 1;
    }

    avoidProbe(ships, bodies, i, b, mine * approach.separationRadii);
    keepInside(ships, bodies, i, b);

    // Gathered first, so that what it must keep clear of on both sides can share the gap between them.
    shareGaps();

    // Then each pushed from as above, on the room it was left.
    for (let n = 0; n < AVOID.count; n++) {
        AVOID.weight[n] = 0;
        const t = AVOID.t[n]!;
        const rock = (AVOID.flags[n]! & ROCK) !== 0;
        const soft = (AVOID.flags[n]! & SOFT) !== 0;
        const touching = AVOID.touching[n]!;
        // What sharing a gap took off its room comes off a rock's clearance too.
        const room = AVOID.shared[n]!;
        const aProbe = ships.probe !== null && t === ships.probe.ship;
        const clearance = aProbe ? room : max(0, mine * approach.separationRadii - (AVOID.room[n]! - room));
        const dx = AVOID.cx[n]! - AVOID.ox[n]!;
        const dy = AVOID.cy[n]! - AVOID.oy[n]!;
        const rvx = AVOID.cvx[n]! - AVOID.ovx[n]!;
        const rvy = AVOID.cvy[n]! - AVOID.ovy[n]!;
        const speedSq = rvx * rvx + rvy * rvy;
        const closing = dx * rvx + dy * rvy;
        let closest = speedSq > 0 ? max(0, -closing / speedSq) : 0;
        let missX = dx + rvx * closest;
        let missY = dy + rvy * closest;
        let miss = length(missX, missY);
        if (miss >= touching + room) continue;
        let when = miss < touching && speedSq > 0 ? max(0, closest - sqrt((touching * touching - miss * miss) / speedSq)) : closest;
        if (soft && when > approach.avoidHorizon && length(dx, dy) < touching + room) {
            closest = 0;
            when = 0;
            missX = dx;
            missY = dy;
            miss = length(dx, dy);
        }
        const need = rock ? touching + clearance - miss : 0;
        if (when > approach.avoidHorizon && !(need > 0)) continue;

        // Away from where the gap is going to be. A pass that would be dead on
        // has no side to go to, so the side is taken across the closing motion
        // — either way opens it, and taking the same one every time is what
        // keeps this deterministic.
        let awayX: number;
        let awayY: number;
        if (miss > 0) {
            awayX = -missX / miss;
            awayY = -missY / miss;
        } else if (speedSq > 0) {
            const speed = sqrt(speedSq);
            awayX = -rvy / speed;
            awayY = rvx / speed;
        } else {
            continue;
        }

        const depth = 1 - miss / (touching + room);
        let weight = when < approach.avoidHorizon ? approach.separation * depth * (1 - when / approach.avoidHorizon) : 0;
        if (need > 0) weight = max(weight, approach.separation * rockUrgency(ships, bodies, i, b, need, clearance, when, awayX, awayY));
        if (weight > ships.dodgeWeight) {
            ships.dodgeWeight = weight;
            ships.dodgeWhen = when;
            ships.dodgeRock = rock;
            ships.dodgingFrom[i] = t;
            ships.dodgingRoom[i] = touching + room;
            ships.dodgingTouch[i] = touching;
            ships.dodgingX[i] = AVOID.cx[n]!;
            ships.dodgingY[i] = AVOID.cy[n]!;
        }
        // From its charge, opening at a speed that grows with how deep inside
        // the clearance it is, less what it is opening at already, so a pair
        // drawing apart eases off as it leaves rather than flying apart flat out.
        const ds = approach.dodgeSpeed;
        const opening = -(rvx * awayX + rvy * awayY);
        let dodge: number;
        if (!soft) dodge = ds;
        else if (closest > 0) dodge = clamp(ds * depth - opening, 0, ds);
        else {
            // Not closing, so nothing to dodge in time for: it opens no faster
            // than it can stop from by the edge, and slows if it is, so it
            // comes to rest there rather than sailing on past what pulls it back.
            const push = accelerationAlong(ships, bodies, i, b, awayX, awayY, bodies.angle[b]!);
            const brake =
                approach.brake * max(accelerationAlong(ships, bodies, i, b, -awayX, -awayY, bodies.angle[b]!), BRAKE_FLOOR * push);
            const opens = min(ds * depth, stoppingSpeed(brake, touching + room - miss, approach.responseTime));
            dodge = clamp(opens - opening, -ds, ds);
        }
        AVOID.awayX[n] = awayX;
        AVOID.awayY[n] = awayY;
        AVOID.weight[n] = weight;
        AVOID.dodge[n] = dodge;
    }

    // Each pushed less as a stronger one already pushes the same way: two hulks side by side are one
    // thing to keep clear of, not twice the reason. Opposite pushes are left whole, to meet in the gap.
    // A soft edge is a balance with what pulls it back, not a threat, and is left as it is.
    for (let n = 0; n < AVOID.count; n++) {
        const weight = AVOID.weight[n]!;
        if (!(weight > 0)) continue;
        const soft = (AVOID.flags[n]! & SOFT) !== 0;
        let overlap = 0;
        for (let m = 0; m < AVOID.count && !soft; m++) {
            const other = AVOID.weight[m]!;
            if (m === n || (AVOID.flags[m]! & SOFT) !== 0 || !(other > weight || (other === weight && m < n))) continue;
            const along = max(0, AVOID.awayX[m]! * AVOID.awayX[n]! + AVOID.awayY[m]! * AVOID.awayY[n]!);
            overlap = max(overlap, along * along);
        }
        const dodge = AVOID.dodge[n]!;
        const pushed = weight * (1 - overlap);
        urge(ships, pushed, vx + AVOID.awayX[n]! * dodge, vy + AVOID.awayY[n]! * dodge);
        if (pushed > 0) {
            ships.clearVx += pushed * (vx + AVOID.awayX[n]! * dodge);
            ships.clearVy += pushed * (vy + AVOID.awayY[n]! * dodge);
            ships.clearWeight += pushed;
        }
    }
}

/** A circle a ship can be hit in, where it is and how it moves: world frame. */
export interface HitCircle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
}
const OWN_CIRCLE: HitCircle = { x: 0, y: 0, vx: 0, vy: 0, r: 0 };
const THEIR_CIRCLE: HitCircle = { x: 0, y: 0, vx: 0, vy: 0, r: 0 };

/** The least turn `cornerSpeed` plans for at a corner, as twice the sine of half its angle: about six degrees. */
const CORNER_FLOOR = 0.1;

/** How much faster than it means to touch down a pilot pushes on once its claw is in, m/s, to lean on it. */
const CLAW_LEAN = 1;

/** The corner a ship closing on its target makes for, when it has one. */
const ROUTE: Spot = { x: 0, y: 0, vx: 0, vy: 0, radius: 0 };

/** Fly body `b` through `at` at `speed` relative to it, not stopping there, wanting it by `weight`. */
function seek(ships: Ships, bodies: Bodies, b: number, at: Spot, speed: number, weight: number): void {
    const dx = at.x - bodies.x[b]!;
    const dy = at.y - bodies.y[b]!;
    const d = length(dx, dy);
    let vx = at.vx;
    let vy = at.vy;
    if (d > 0) {
        vx += (dx / d) * speed;
        vy += (dy / d) * speed;
    }
    urge(ships, weight, vx, vy);
}

/**
 * The module of ship `of`, on body `ob`, standing up into the weapons layer
 * that circle `own` will pass closest to, as a circle into `out`; false for none.
 */
const LEAVES = new Float64Array(17);

/** Where body `b` is against the door of a fighter bay (`atDoor`). */
const enum Door {
    Elsewhere,
    /** Past the door along the way it faces, within a wedge from its edges flaring out at 45°. */
    InFront,
    /** Its middle through the door, between the bay's side walls. */
    Inside,
}

/**
 * Where body `b` is against the door of fighter bay `bay` of ship `t` on body
 * `ob`: out in front of it, so it may come up to the door without keeping
 * clear of the bay, or inside. Elsewhere for anything but a fighter bay.
 */
function atDoor(ships: Ships, bodies: Bodies, b: number, t: number, ob: number, bay: number): Door {
    const module = ships.designs[t]!.modules[bay];
    if (module?.spec.kind !== "fighterBay") return Door.Elsewhere;
    const angle = bodies.angle[ob]!;
    const c = cos(angle);
    const s = sin(angle);
    const facing = angle + (module.spec.angle ?? 0);
    const nx = cos(facing);
    const ny = sin(facing);
    // The middle of the door.
    const half = module.spec.length / 2;
    const dx = bodies.x[b]! - (bodies.x[ob]! + module.x * c - module.y * s + nx * half);
    const dy = bodies.y[b]! - (bodies.y[ob]! + module.x * s + module.y * c + ny * half);
    const out = dx * nx + dy * ny;
    const lateral = abs(-dx * ny + dy * nx);
    if (out <= 0) return out > -module.spec.length && lateral <= module.spec.width / 2 ? Door.Inside : Door.Elsewhere;
    // Between the door's leaves folded open, which it keeps clear of as of anything else; then flaring out at
    // 45° past either edge of the door, so it has room to line up as it closes.
    const opening = module.spec.width / 2 - bayWall(module.spec);
    const leaves = bayDoorLeaves(module.spec, 1, LEAVES)[16]!;
    if (out <= leaves) return lateral <= opening - bayDoor(module.spec) / 2 ? Door.InFront : Door.Elsewhere;
    return lateral <= module.spec.width / 2 + out - leaves ? Door.InFront : Door.Elsewhere;
}

function nearestRaised(ships: Ships, bodies: Bodies, of: number, ob: number, own: HitCircle, out: HitCircle, skip = -1): boolean {
    const design = ships.designs[of]!;
    const c = cos(bodies.angle[ob]!);
    const s = sin(bodies.angle[ob]!);
    const spin = bodies.angularVel[ob]!;
    let best = Infinity;
    for (let m = 0; m < design.modules.length; m++) {
        const module = design.modules[m]!;
        if (m === skip || !module.weaponsLayer || ships.damage.spent(ob, m)) continue;
        const ox = module.x * c - module.y * s;
        const oy = module.x * s + module.y * c;
        const x = bodies.x[ob]! + ox;
        const y = bodies.y[ob]! + oy;
        const vx = bodies.vx[ob]! - spin * oy;
        const vy = bodies.vy[ob]! + spin * ox;
        const r = radiusOf(module);
        const dx = x - own.x;
        const dy = y - own.y;
        const rvx = vx - own.vx;
        const rvy = vy - own.vy;
        const speedSq = rvx * rvx + rvy * rvy;
        const closest = speedSq > 0 ? max(0, -(dx * rvx + dy * rvy) / speedSq) : 0;
        const gap = length(dx + rvx * closest, dy + rvy * closest) - r;
        if (gap < best) {
            best = gap;
            out.x = x;
            out.y = y;
            out.vx = vx;
            out.vy = vy;
            out.r = r;
        }
    }
    return best < Infinity;
}

/**
 * Where ship `of`, on body `ob`, can be hit by ship `by`, into `out`: round its
 * weapons layer alone against a fighter in that layer, as collisions meet them,
 * which is off its middle wherever that layer is, and swung round as it turns.
 */
export function hitCircle(ships: Ships, bodies: Bodies, of: number, ob: number, by: number, out: HitCircle): void {
    const design = ships.designs[of]!;
    out.x = bodies.x[ob]!;
    out.y = bodies.y[ob]!;
    out.vx = bodies.vx[ob]!;
    out.vy = bodies.vy[ob]!;
    out.r = design.radius;
    if (shipAim.shipLayers(ships, by) !== WEAPONS_LAYER || shipAim.shipLayers(ships, of) !== OWN_LAYERS) return;
    const c = cos(bodies.angle[ob]!);
    const s = sin(bodies.angle[ob]!);
    const ox = design.raisedX * c - design.raisedY * s;
    const oy = design.raisedX * s + design.raisedY * c;
    const spin = bodies.angularVel[ob]!;
    out.x += ox;
    out.y += oy;
    out.vx -= spin * oy;
    out.vy += spin * ox;
    out.r = design.raisedRadius;
}

/**
 * How loudly ship `i` should keep clear of a rock it will pass `need` metres
 * too close to in `when` seconds, from nothing to one.
 *
 * Against how long a sidestep takes it: turning its mains to (`awayX`,
 * `awayY`), and then pushing `need` metres aside on them. Loudest from when it
 * must start to make it, rising from nothing `rockMargin` seconds before
 * that, so a heavy hull that turns slowly looks further ahead than a fighter.
 * A dodge that only grew with nearness had a ship keep its guns on target
 * until a rock was too close to miss. Scaled by `need` against `clearance`
 * too, so it fades out at the edge of the clearance rather than stopping dead.
 */
export function rockUrgency(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    need: number,
    clearance: number,
    when: number,
    awayX: number,
    awayY: number,
): number {
    const design = ships.designs[i]!;
    const approach = ships.doctrines[i]!.approach;
    const layout = ships.layoutOf(i);
    const bearing = pushBearing(layout, design.thrustBearing);
    const push = layout.maxThrustAlong(cos(bearing), sin(bearing)) / bodies.mass[b]!;
    const turn = hullTurnTime(ships, bodies, i, b, angleDelta(bodies.angle[b]!, atan2(awayY, awayX) - bearing));
    const takes = turn + approach.responseTime + (push > 0 ? sqrt((2 * need) / push) : Infinity);
    const soon = clamp((takes + approach.rockMargin - when) / approach.rockMargin, 0, 1);
    return (clearance > 0 ? min(1, need / clearance) : 1) * soon;
}

/**
 * The share of a magnetic engine's thrust its ring's power keeps this step,
 * having drawn it: 1 when powered, `unpowered` when not, and 1 for any other engine.
 */
function ringAim(ships: Ships, design: ShipDesign, b: number, module: number, u: number, dt: number): number {
    const placed = design.modules[module];
    const need = u * (placed?.stats.ringPower ?? 0) * dt;
    if (!(need > 0)) return 1;
    const allowed = shipSupply.allowed(ships, Resource.Charge, b, module, Claim.Thrust, need);
    const got = ships.power.draw(b, module, need < allowed ? need : allowed);
    shipSupply.took(ships, Resource.Charge, b, module, Claim.Thrust, got);
    const { unpowered } = geometryOf(placed!);
    return unpowered + (1 - unpowered) * (got / need);
}

/**
 * Draw what this ship's engines burned this step from its tanks, and throttle
 * back any engine whose tanks could not supply it.
 *
 * Paid by gas thrown rather than by thrust delivered: an engine firing into
 * its own hull burns its fuel all the same (`exhaustOf`). A magnetic nozzle
 * also draws its ring's power; short of it, the same gas leaves aimed only as
 * well as its bell aims it, so it pushes with less.
 */
export function burn(ships: Ships, dt: number, bodies: Bodies, i: number): void {
    const b = bodies.indexOf(ships.bodyIds[i]!);
    if (b < 0) return;
    const design = ships.designs[i]!;
    const throttles = ships.throttles[i]!;
    let burned = false;
    let short = false;
    for (let t = 0; t < design.engines.length; t++) {
        const u = throttles[t]!;
        if (!(u > 0)) continue;
        const module = design.engines[t]!.module ?? -1;
        const exhaust = design.modules[module]?.stats.exhaustVelocity ?? 0;
        // A layout built by hand has no modules, and so nothing to run dry.
        if (!(exhaust > 0)) continue;
        const wanted = (u * ships.exhaustOf(i, design, b, t) * dt) / exhaust;
        if (!(wanted > 0)) continue;
        const allowed = shipSupply.allowed(ships, Resource.Fuel, b, module, Claim.Thrust, wanted);
        const got = ships.fuel.feed(b, module, wanted < allowed ? wanted : allowed, ships.damage);
        shipSupply.took(ships, Resource.Fuel, b, module, Claim.Thrust, got);
        burned = true;
        const aimed = ringAim(ships, design, b, module, u, dt);
        if (got < wanted || aimed < 1) {
            throttles[t] = ((u * got) / wanted) * aimed;
            short = true;
        }
    }
    if (burned) shipBreakup.settleMass(ships, bodies, b);
    if (!short) return;

    // What the engines that ran short actually push with.
    const layout = ships.layoutOf(i);
    let fx = 0;
    let fy = 0;
    let torque = 0;
    for (let t = 0; t < layout.count; t++) {
        const u = throttles[t]!;
        fx += layout.wfx[t]! * u;
        fy += layout.wfy[t]! * u;
        torque += layout.wt[t]! * u;
    }
    ships.demandFx[i] = fx;
    ships.demandFy[i] = fy;
    ships.demandTorque[i] = torque;
}

/**
 * Let fuel out of every hole in this ship's body, and push the body the
 * other way. Once per body: a ship riding another's leaks nothing of its own.
 */
export function leak(ships: Ships, dt: number, bodies: Bodies, i: number): void {
    ships.leakFx[i] = 0;
    ships.leakFy[i] = 0;
    ships.leakTorque[i] = 0;
    const b = bodies.indexOf(ships.bodyIds[i]!);
    if (b < 0 || ships.shipByBody[b] !== i || !(dt > 0)) return;
    const leaks = ships.fuel.leaksOf(b);
    if (leaks.length === 0) return;
    const design = ships.hullDesign[b]!;
    let fx = 0;
    let fy = 0;
    let torque = 0;
    let vented = false;
    for (const leak of leaks) {
        leak.age += dt;
        // The lining swells into the hole, pinching it off as far as it can reach.
        if (leak.width > leak.floor) {
            leak.width = max(leak.floor, leak.width - leak.closing * dt);
            if (!(leak.width > 0) && leak.closed < 0) leak.closed = leak.age;
        }
        const fill = ships.fuel.fill(b, leak.module);
        noteFill(leak, fill);
        const taken = ships.fuel.vent(b, leak.module, leakRate(PI * 0.25 * leak.width * leak.width, fill) * dt);
        leak.rate = taken / dt;
        if (!(taken > 0)) continue;
        vented = true;
        leak.lastOut = leak.age;
        const m = design.modules[leak.module]!;
        const c = cos(m.angle);
        const s = sin(m.angle);
        const hx = m.x + leak.x * c - leak.y * s;
        const hy = m.y + leak.x * s + leak.y * c;
        // Pushed against the jet, at the hole.
        const thrust = leak.rate * leakSpeed(fill);
        const px = -(leak.nx * c - leak.ny * s) * thrust;
        const py = -(leak.nx * s + leak.ny * c) * thrust;
        fx += px;
        fy += py;
        torque += hx * py - hy * px;
    }
    if (vented) shipBreakup.settleMass(ships, bodies, b);
    ships.leakFx[i] = fx;
    ships.leakFy[i] = fy;
    ships.leakTorque[i] = torque;
}
