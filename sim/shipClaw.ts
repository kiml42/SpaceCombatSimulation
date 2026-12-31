import { Bodies } from "./bodies.js";
import { moduleLayers } from "./hull.js";
import { DamageEffect } from "./damage.js";
import { clawReach, isHullMount, moduleOutline, weldBox, type ModuleSpec } from "./modules.js";
import { abs, asin, atan2, angleDelta, clamp, cos, distanceToSegment, HALF_PI, length, max, min, PI, sin, sqrt } from "./math.js";
import { pushBearing } from "./helm.js";
import { CLAW_GRIP_DEPTH, CLAW_STRENGTH } from "./collision.js";
import * as shipForage from "./shipForage.js";
import { NONE } from "./none.js";
import { type Ships, movable, NO_TARGET } from "./ships.js";
import * as shipFlight from "./shipFlight.js";
import { URGE_REFERENCE, stoppingSpeed } from "./shipFlight.js";

/**
 * Bringing a claw to what it means to grip: matching the target's turn, choosing
 * a grip with a clear way in, squaring up to it and closing.
 */

/**
 * The closing speeds a claw takes best between, m/s: quicker than a ragged
 * edge hooks, since jaws are made to close on what meets them, and short of
 * a ram. Below the band it has too little to bite with; above it, up to
 * `CLAW_SPEED_MAX`, it is more likely to glance off.
 */
export const CLAW_SPEED_LOW = 1;
export const CLAW_SPEED_HIGH = 4;
export const CLAW_SPEED_MAX = 8;

/**
 * How fast a craft flying down `stoppingSpeed(brake, gap, delay)` slows as it
 * goes, m/s², where that curve is at `speed`: what its controller has to be
 * told to expect, or it lags the curve by this times its response time.
 */
function curveDeceleration(brake: number, speed: number, delay: number): number {
    if (!(brake > 0) || !(speed > 0) || !Number.isFinite(delay)) return 0;
    return (brake * speed) / (speed + brake * delay);
}

/** The closing speed a pilot brings its claw in at, m/s: the middle of its band. */
const CLAW_APPROACH = (CLAW_SPEED_LOW + CLAW_SPEED_HIGH) / 2;

/** The closing speed for a ship that can brake and push sideways to hold to it, m/s: slower, to crush less of what it takes hold of. */
const CLAW_GENTLE = 1.5;

/** Seconds a claw ship keeps the face it chose to grip before looking again, while still out past the gate. */
const GRIP_RECHOOSE = 1;

/**
 * How far out from a face, in the gripping ship's radii, nothing of its source
 * may stand for the face to have room in front of it: room to come in, and
 * for what docks with it once it holds on, rather than the floor of a notch.
 */
const GRIP_CLEAR = 4;

/** The share of the braking it has that a claw ship plans its last approach on. */
const GRIP_BRAKING = 0.5;

/** How far round its source from its gate, radians, a ship must be to go round it rather than straight for the gate. */
const ROUND_TURN = 0.3;

/** The least it aims ahead of itself going round, radians. */
const ROUND_STEP = 0.6;

/** How far out it goes round, as a share of where the two hulls would only just clear each other. */
const ROUND_CLEAR = 1.05;

/** The least push towards its source a ship plans its speed round it on, m/s². */
const ROUND_PUSH = 0.05;

/** How far off square to its face, radians, a claw may be and still close on it. */
const GRIP_SQUARE = 0.15;

/** How far off the line out from its grip point a claw may be and still close, as a share of the jaws' width, where its face leaves it less. */
const GRIP_LINE = 0.5;

/**
 * How many times over a ship can push itself back from an asteroid, jaws
 * first, against its pull at the surface: Infinity for one with no well.
 */
export function holdsOff(ships: Ships, bodies: Bodies, i: number, b: number, claw: number, tb: number): number {
    const pull = surfacePull(ships, bodies, tb);
    if (!(pull > 0)) return Infinity;
    const jaws = ships.designs[i]!.modules[claw]!.spec.angle ?? 0;
    const back = ships.layoutOf(i).maxThrustAlong(-cos(jaws), -sin(jaws)) / movable(bodies.mass[b]!);
    return back / pull;
}

/** How hard body `tb`'s well pulls body `b` where it is, m/s², into `partAt`: nothing for a body that rides none. */
export function wellPullOn(ships: Ships, bodies: Bodies, b: number, tb: number): void {
    ships.partAt.x = 0;
    ships.partAt.y = 0;
    const well = ships.rides[tb];
    if (well === undefined) return;
    const dx = bodies.x[tb]! - bodies.x[b]!;
    const dy = bodies.y[tb]! - bodies.y[b]!;
    const soft = well.softening ?? 0;
    const r2 = dx * dx + dy * dy + soft * soft;
    if (!(r2 > 0)) return;
    const k = well.gm / (r2 * sqrt(r2));
    ships.partAt.x = dx * k;
    ships.partAt.y = dy * k;
}

/** How hard body `tb`'s well pulls at its edge, m/s²: none for a body that rides none. */
export function surfacePull(ships: Ships, bodies: Bodies, tb: number): number {
    const well = ships.rides[tb];
    if (well === undefined) return 0;
    const r = bodies.radius[tb]!;
    const soft = well.softening ?? 0;
    const r2 = r * r + soft * soft;
    return (well.gm * r) / (r2 * sqrt(r2));
}

/**
 * Whether the claw at module `claw` of body `b` shares a layer with any
 * module of body `tb`: a thin claw cannot close on a fighter or a piece of
 * one, which flies above the deck.
 */
export function clawReaches(ships: Ships, b: number, claw: number, tb: number): boolean {
    const mine = moduleLayers(ships.hullDesign[b]!.modules[claw]!, ships.layersOf(b));
    const design = ships.hullDesign[tb];
    if (design === null || design === undefined) return false;
    const theirs = ships.layersOf(tb);
    for (const module of design.modules) if ((moduleLayers(module, theirs) & mine) !== 0) return true;
    return false;
}

/** The first claw this ship works that can still close, or -1. */
export function workingClaw(ships: Ships, i: number, b: number): number {
    const design = ships.designs[i]!;
    for (let m = 0; m < design.modules.length; m++) {
        if (design.modules[m]!.spec.kind === "claw" && ships.left(i, b, m, DamageEffect.Grip) > 0) return m;
    }
    return -1;
}

/**
 * The ship in the claw of ship `i`, on body `b`, the two one body; `i` itself for wreckage that was nobody's and so became
 * part of it; `NO_TARGET` for nothing, or for an asteroid, which it moors to instead.
 */
export function heldBy(ships: Ships, i: number, b: number): number {
    for (const seam of ships.hullDesign[b]?.seams ?? NONE) {
        if (seam.dock === "claw" && ships.pilotAt(b, seam.a) === i) return ships.pilotAt(b, seam.b);
    }
    return NO_TARGET;
}

/**
 * The heading to hold closing on an asteroid: `jawsOn`, the claw towards it,
 * unless its motion is off what `grapple` asks for (`radial`, closing) by
 * more than it can put right with its jaws held on before it arrives, and
 * turning its mains along the difference, and back, would put it right
 * sooner. An asteroid in orbit, or one pulling it in, is never as still as
 * a wreck.
 */
export function matchOrbit(ships: Ships, bodies: Bodies, i: number, b: number, tb: number, jawsOn: number, radial: number): number {
    const dx = bodies.x[tb]! - bodies.x[b]!;
    const dy = bodies.y[tb]! - bodies.y[b]!;
    const range = length(dx, dy);
    if (!(range > 0)) return jawsOn;
    const ux = dx / range;
    const uy = dy / range;
    const ex = bodies.vx[tb]! + ux * radial - bodies.vx[b]!;
    const ey = bodies.vy[tb]! + uy * radial - bodies.vy[b]!;
    const error = length(ex, ey);
    if (!(error > CLAW_SPEED_HIGH - CLAW_APPROACH)) return jawsOn;
    const closing = (bodies.vx[b]! - bodies.vx[tb]!) * ux + (bodies.vy[b]! - bodies.vy[tb]!) * uy;
    const left = max(0, range - bodies.radius[tb]!) / max(closing, CLAW_APPROACH);
    const jawsTime = error / shipFlight.accelerationAlong(ships, bodies, i, b, ex / error, ey / error, jawsOn);
    if (jawsTime <= left) return jawsOn;
    const mains = atan2(ey, ex) - pushBearing(ships.layoutOf(i), ships.designs[i]!.thrustBearing);
    const mainsTime =
        4 * shipFlight.halfTurnTime(ships, bodies, i, b) +
        error / shipFlight.accelerationAlong(ships, bodies, i, b, ex / error, ey / error, mains);
    return mainsTime < left && mainsTime < jawsTime ? mains : jawsOn;
}

/**
 * How fast ship `i`, on body `b`, brings claw `claw` in to touch: `CLAW_GENTLE`
 * if it has the engines to come in so slowly and stay on its line, or else
 * `CLAW_APPROACH`, unless that is more than its arms could stop it from by the
 * depth they close at, a heavy ship's claw otherwise driven home on its block
 * and torn off.
 */
export function clawArrival(ships: Ships, bodies: Bodies, i: number, b: number, claw: number): number {
    const spec = ships.hullDesign[b]!.modules[claw]!.spec;
    const depth = CLAW_GRIP_DEPTH * clawReach(spec);
    const mass = bodies.mass[b]!;
    // Its arms' work over that depth, as the hull's speed.
    const most = mass > 0 ? sqrt((2 * CLAW_STRENGTH * spec.width * depth) / mass) : CLAW_APPROACH;
    return min(
        pushesSideways(ships, i, claw) && pushesBack(ships, i, claw) && pushesOn(ships, i, claw) ? CLAW_GENTLE : CLAW_APPROACH,
        most,
    );
}

/**
 * The most of its thrust towards its jaws a ship will spend being carried round
 * a spinning source at its gate, the pull in that keeps it going round with the
 * gate: past it, there is too little left to close on a face.
 */
const SPIN_HOLD = 0.5;

/** `Ships.gripClosing` of a ship going straight in on a source spinning too fast to line up with. */
export const GOING_STRAIGHT_IN = 2;

/** `Ships.gripClosing` of a ship turned off its jaws to burn, having nothing to push it that way with them on. */
export const TURNED_TO_BURN = 3;

/** `Ships.gripClosing` of a ship with nothing to push it on, backing off its source for room to burn towards it again. */
export const BACKING_OFF = 4;

/** The closing speed below which such a ship has stopped short, m/s, and how far off it goes for another run, in its own radii. */
const STOPPED_SHORT = 0.25;
const RUN_UP = 6;

/** The share of its way in such a ship plans to be able to turn back and brake in, once it has turned to burn. */
const TURN_BACK = 0.6;

/** The least of its mains' push a ship must have a way to be able to steer or brake by it. */
const STEERING_SHARE = 0.1;

/** How far off the speed it wants a ship may be, the way it has nothing to push, before it turns to burn, and once it has, m/s. */
const BURN_MOST = 0.5;
const BURN_DONE = 0.15;

/** The share of the speed it wants on towards its source that a ship with nothing to push it on may want for before it turns to burn. */
const SHORT_SHARE = 0.5;

/** Whether ship `i` has engines to push it a way, `c`, `s` in its frame. */
function pushes(ships: Ships, i: number, c: number, s: number): boolean {
    const layout = ships.layoutOf(i);
    return layout.maxThrustAlong(c, s) >= STEERING_SHARE * layout.mostThrust;
}

/** Whether ship `i` has engines to push it sideways, its jaws held on, at least one way. */
export function pushesSideways(ships: Ships, i: number, claw: number): boolean {
    const jaws = ships.designs[i]!.modules[claw]!.spec.angle ?? 0;
    return pushes(ships, i, -sin(jaws), cos(jaws)) || pushes(ships, i, sin(jaws), -cos(jaws));
}

/** Whether ship `i` has engines to push it back, its jaws held on. */
function pushesBack(ships: Ships, i: number, claw: number): boolean {
    const jaws = ships.designs[i]!.modules[claw]!.spec.angle ?? 0;
    return pushes(ships, i, -cos(jaws), -sin(jaws));
}

/** Whether ship `i` has engines to push it on, the way its jaws point. */
export function pushesOn(ships: Ships, i: number, claw: number): boolean {
    const jaws = ships.designs[i]!.modules[claw]!.spec.angle ?? 0;
    return pushes(ships, i, cos(jaws), sin(jaws));
}

/** Whether ship `i`, with nothing to push it on, has stopped short of body `tb` and is to back off it, or still to be further off. */
export function backsOff(ships: Ships, bodies: Bodies, i: number, b: number, tb: number): boolean {
    const dx = bodies.x[tb]! - bodies.x[b]!;
    const dy = bodies.y[tb]! - bodies.y[b]!;
    const range = length(dx, dy);
    const mine = bodies.radius[b]!;
    const gap = range - bodies.radius[tb]! - mine;
    if (ships.gripClosing[i] === BACKING_OFF) return gap < RUN_UP * mine;
    const closing = (bodies.vx[b]! - bodies.vx[tb]!) * dx + (bodies.vy[b]! - bodies.vy[tb]!) * dy;
    return gap < mine && closing < STOPPED_SHORT * range;
}

/**
 * The heading for ship `i` to turn off its jaws and burn on to the speed it
 * wants, on its mains or on what pushes the other way if that is less of a
 * turn; NaN if it wants for nothing it could not do with its jaws on body
 * `tb`, or has no time to turn, burn and turn back before it is there. What
 * it cannot do is push `sideways`, or `on` towards `tb`, if they are false:
 * with nothing to push it on, all it wants is burnt off in the one turn, as a
 * drift left over it might not hold its jaws on and correct as well.
 */
export function turnToBurn(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    tb: number,
    claw: number,
    sideways: boolean,
    on: boolean,
): number {
    if (!(ships.urgeWeight > 0)) return NaN;
    let ex = ships.urgeVx / ships.urgeWeight - bodies.vx[b]!;
    let ey = ships.urgeVy / ships.urgeWeight - bodies.vy[b]!;
    const dx = bodies.x[tb]! - bodies.x[b]!;
    const dy = bodies.y[tb]! - bodies.y[b]!;
    const range = length(dx, dy);
    const gap = range - bodies.radius[tb]! - bodies.radius[b]!;
    if (!(gap > 0)) return NaN;
    const turned = ships.gripClosing[i] === TURNED_TO_BURN;
    const layout = ships.layoutOf(i);
    const mains = pushBearing(layout, ships.designs[i]!.thrustBearing);
    const push = layout.maxThrustAlong(cos(mains), sin(mains));
    if (!(push > 0)) return NaN;
    const mass = movable(bodies.mass[b]!);
    const turn = shipFlight.halfTurnTime(ships, bodies, i, b);
    const aside = clamp(jawsAside(ships, i, claw) / range, -1, 1);
    const ahead = sqrt(1 - aside * aside);
    const ux = (dx * ahead + dy * aside) / range;
    const uy = (dy * ahead - dx * aside) / range;
    const closing = (bodies.vx[b]! - bodies.vx[tb]!) * ux + (bodies.vy[b]! - bodies.vy[tb]!) * uy;
    const across = abs(ex * uy - ey * ux);
    if (on) {
        if (!(across > (turned ? BURN_DONE : BURN_MOST))) return NaN;
        if (!turned && closing * (2 * turn + (length(ex, ey) * mass) / push) > gap) return NaN;
    } else {
        // No faster than it can turn back from and brake.
        const jaws = ships.designs[i]!.modules[claw]!.spec.angle ?? 0;
        const back = (GRIP_BRAKING * layout.maxThrustAlong(-cos(jaws), -sin(jaws))) / mass;
        const wanting = ex * ux + ey * uy;
        const wanted = wanting + closing;
        const most = back > 0 ? min(wanted, stoppingSpeed(back, TURN_BACK * gap, turn)) : wanted;
        const short = most - closing;
        const wants = turned
            ? short > BURN_DONE || across > BURN_DONE
            : short > max(BURN_MOST, SHORT_SHARE * most) || (!sideways && across > BURN_MOST);
        if (!wants) return NaN;
        if (turned && closing > (back > 0 ? stoppingSpeed(back, gap, turn) : gap / turn)) return NaN;
        ex += (short - wanting) * ux;
        ey += (short - wanting) * uy;
    }
    const heading = atan2(ey, ex) - mains;
    const reverses = layout.maxThrustAlong(-cos(mains), -sin(mains)) > 0.5 * push;
    return reverses && abs(angleDelta(bodies.angle[b]!, heading)) > HALF_PI ? heading + PI : heading;
}

/** How much slower than too fast a spin must be, as a share, for a ship already going straight in to line up after all. */
const SPIN_SLACK = 5 / 6;

/** Whether body `tb` spins too fast for ship `i`, on body `b`, to be carried round with it at its gate, `spin` rad/s if not as it is. */
export function spinsTooFast(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    tb: number,
    claw: number,
    spin: number = bodies.angularVel[tb]!,
): boolean {
    const jaws = ships.designs[i]!.modules[claw]!.spec.angle ?? 0;
    const toward = ships.layoutOf(i).maxThrustAlong(cos(jaws), sin(jaws)) / movable(bodies.mass[b]!);
    return spin * spin * (bodies.radius[tb]! + bodies.radius[b]!) > SPIN_HOLD * toward;
}

/** Whether ship `i` closes straight in on body `tb` rather than lining up with a face of it, keeping to that once it has begun. */
export function goesStraightIn(ships: Ships, bodies: Bodies, i: number, b: number, tb: number, claw: number): boolean {
    const slack = ships.gripClosing[i] === GOING_STRAIGHT_IN ? SPIN_SLACK : 1;
    return spinsTooFast(ships, bodies, i, b, tb, claw, bodies.angularVel[tb]! / slack);
}

/** Within how many of its gate's rings of a turning source a ship goes for the gate itself, moving as it does, rather than for where to meet it. */
const ENTRY_RINGS = 1.5;

/** How far a source must turn before a ship gets to it, radians, for the ship to plan where to meet it. */
const ENTRY_TURN = 0.5;

/** Where a ship means to come on to its gate's ring: how far round it from the source, how fast, m/s, and in how many seconds. */
const entry = { bearing: 0, speed: 0, time: 0 };

/**
 * Into `entry`, where body `b` should come on to the circle `ring` metres round
 * the turning body `tb` to be going round with it already: as fast round as
 * the source turns there, and `inward` in. So straight at a source hardly
 * turning, and nearer the tangent the faster it turns. False where there is
 * nothing to plan, near it or with it hardly turning before it is reached.
 */
function planEntry(bodies: Bodies, b: number, tb: number, ring: number, inward: number): boolean {
    const fromX = bodies.x[b]! - bodies.x[tb]!;
    const fromY = bodies.y[b]! - bodies.y[tb]!;
    const from = length(fromX, fromY);
    if (!(from > ENTRY_RINGS * ring)) return false;
    const spin = bodies.angularVel[tb]!;
    const around = abs(spin) * ring;
    const speed = length(around, inward);
    if (!(speed > 0)) return false;
    const lean = asin(around / speed) - asin((ring * around) / (speed * from));
    entry.bearing = atan2(fromY, fromX) + (spin > 0 ? lean : -lean);
    entry.speed = speed;
    const dx = cos(entry.bearing) * ring - fromX;
    const dy = sin(entry.bearing) * ring - fromY;
    const far = length(dx, dy);
    const closing = ((bodies.vx[b]! - bodies.vx[tb]!) * dx + (bodies.vy[b]! - bodies.vy[tb]!) * dy) / far;
    entry.time = (2 * far) / (max(closing, speed) + speed);
    return abs(spin) * entry.time > ENTRY_TURN;
}

/** Where the jaws of claw `claw` of ship `i` reach to, in its body frame about its centre of mass, into `partAt`. */
export function jawsTip(ships: Ships, i: number, claw: number): void {
    const module = ships.designs[i]!.modules[claw]!;
    const turned = module.spec.angle ?? 0;
    ships.partAt.x = module.x + (cos(turned) * module.spec.length) / 2;
    ships.partAt.y = module.y + (sin(turned) * module.spec.length) / 2;
}

/**
 * Choose, or keep, where ship `i`'s claw will take hold of body `tb`: a
 * point on an outside face of its hull, the one whose gate, out along its
 * normal, is the shortest way round from the jaws, of those wide enough for
 * the jaws and with room in front of them for the ship to come straight in,
 * if any are, or else of those wide enough, or with room. One facing away
 * from the claw needs that room. With `tb` turning, it is chosen from where
 * the jaws will be as they get there (`planEntry`). Kept in `tb`'s frame so it
 * turns with the hull, and kept once the jaws are near its gate, unless the
 * hull changes or the module is spent; looked at again every `GRIP_RECHOOSE`
 * before that. False with no such face, for it to close on the middle instead.
 */
export function chooseGrip(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    tb: number,
    source: number,
    claw: number,
    dt: number,
): boolean {
    const hull = ships.hullDesign[tb];
    if (hull === null || hull === undefined) return false;
    const angle = bodies.angle[tb]!;
    const c = cos(angle);
    const s = sin(angle);
    // The jaws in the target's frame.
    jawsTip(ships, i, claw);
    const reach = length(ships.partAt.x, ships.partAt.y);
    const shipAngle = bodies.angle[b]!;
    const wx = bodies.x[b]! + ships.partAt.x * cos(shipAngle) - ships.partAt.y * sin(shipAngle) - bodies.x[tb]!;
    const wy = bodies.y[b]! + ships.partAt.x * sin(shipAngle) + ships.partAt.y * cos(shipAngle) - bodies.y[tb]!;
    let qx = wx * c + wy * s;
    let qy = wy * c - wx * s;
    const gate = bodies.radius[b]!;
    const kept =
        ships.gripBody[i] === tb &&
        ships.gripHull[i] === hull &&
        ships.gripModule[i]! >= 0 &&
        !ships.damage.spent(tb, ships.gripModule[i]!);
    if (kept) {
        const gateX = ships.gripX[i]! + ships.gripNx[i]! * gate;
        const gateY = ships.gripY[i]! + ships.gripNy[i]! * gate;
        if (length(gateX - qx, gateY - qy) < 2 * gate || (ships.now - ships.gripAt[i]!) * dt < GRIP_RECHOOSE) return true;
    }

    const ring =
        ships.gripBody[i] === tb
            ? length(ships.gripX[i]! + ships.gripNx[i]! * (gate + reach), ships.gripY[i]! + ships.gripNy[i]! * (gate + reach))
            : bodies.radius[tb]! + gate + reach;
    if (planEntry(bodies, b, tb, ring, clawArrival(ships, bodies, i, b, claw))) {
        const there = entry.bearing - angle - bodies.angularVel[tb]! * entry.time;
        qx = cos(there) * (ring - reach);
        qy = sin(there) * (ring - reach);
    }
    const bearing = atan2(qy, qx);

    const outlines = ships.gripOutlines;
    const starts = ships.gripStarts;
    const corners = ships.faceCorners;
    outlines.length = 0;
    starts.length = 0;
    for (let m = 0; m < hull.modules.length; m++) {
        starts.push(outlines.length);
        if (ships.damage.spent(tb, m)) continue;
        const count = moduleOutline(hull.modules[m]!.spec, corners);
        for (let v = 0; v < count * 2; v += 2) outlines.push(corners[v]! - hull.centreOfMassX, corners[v + 1]! - hull.centreOfMassY);
    }
    starts.push(outlines.length);
    gatherObstacles(ships, bodies, i, b, tb, source, c, s);
    const width = ships.designs[i]!.modules[claw]!.spec.width;
    let best = Infinity;
    // How good the best face so far is, before how near: wide enough for the jaws counts for more than room in front of it.
    let bestTier = -1;
    for (let m = 0; m < hull.modules.length; m++) {
        // Only the source's own: a friend anchored to the same rock stands in the way, and is no face to grip.
        if (ships.pilotAt(tb, m) !== source) continue;
        // A hull mount's barrels or lenses are no grip, nor a claw's arms: only its block, and not the face they stand on.
        const spec = hull.modules[m]!.spec;
        const block = isHullMount(spec.kind) || spec.kind === "claw" ? blockOutline(spec) : null;
        const faces = block ?? outlines;
        const from = block === null ? starts[m]! : 0;
        const n = block === null ? (starts[m + 1]! - from) / 2 : block.length / 2;
        const ox = block === null ? 0 : hull.centreOfMassX;
        const oy = block === null ? 0 : hull.centreOfMassY;
        for (let e = 0; e < n; e++) {
            const ax = faces[from + e * 2]! - ox;
            const ay = faces[from + e * 2 + 1]! - oy;
            const bx = faces[from + ((e + 1) % n) * 2]! - ox;
            const by = faces[from + ((e + 1) % n) * 2 + 1]! - oy;
            const span = length(bx - ax, by - ay);
            if (!(span > 0)) continue;
            const tx = (bx - ax) / span;
            const ty = (by - ay) / span;
            // Outward, the outline being anticlockwise.
            const nx = ty;
            const ny = -tx;
            const behind = (qx - ax) * nx + (qy - ay) * ny <= 0;
            // Where the jaws are square across from, but the middle of a face only a few jaws wide.
            const margin = min(width, span) / 2;
            const slides = span >= 4 * width;
            const alongs = ships.gripAlongs;
            alongs.length = 0;
            alongs.push(slides ? clamp((qx - ax) * tx + (qy - ay) * ty, margin, span - margin) : span / 2);
            // Along a long face, also either side of what lies about it, just clear of it on the way in.
            for (let k = 0; slides && k < ships.gripObstacles.length; k += 3) {
                const ox = ships.gripObstacles[k]! - ax;
                const oy = ships.gripObstacles[k + 1]! - ay;
                const keep = ships.gripObstacles[k + 2]!;
                const on = ox * nx + oy * ny;
                const beyond = on - clamp(on, reach, reach + GRIP_CLEAR * gate);
                if (!(abs(beyond) < keep)) continue;
                const aside = sqrt(keep * keep - beyond * beyond) + 0.5;
                const oa = ox * tx + oy * ty;
                alongs.push(clamp(oa - aside, margin, span - margin), clamp(oa + aside, margin, span - margin));
            }
            for (let k = 0; k < alongs.length; k++) {
                const along = alongs[k]!;
                const px = ax + tx * along;
                const py = ay + ty * along;
                // Outside: no other module just beyond it, nor a mount's own barrels.
                if (insideAnyOutline(ships, m, px + nx * 0.01, py + ny * 0.01)) continue;
                if (block !== null && insideOutline(ships, m, px + nx * 0.01, py + ny * 0.01)) continue;
                // Nearer, going round to it, and on rock richer in what a rock holds: the robots mine out from where it grips.
                const gateX = px + nx * gate;
                const gateY = py + ny * gate;
                const around = (bodies.radius[tb]! + gate) * abs(angleDelta(bearing, atan2(gateY, gateX)));
                const cost = (around + length(gateX - qx, gateY - qy)) / (RICH_FLOOR + wedgeWorth(spec));
                const fits = span >= width ? 2 : 0;
                // Not worth asking about room in front of one that could not win with it.
                if (fits + 1 < bestTier || (fits + 1 === bestTier && !(cost < best))) continue;
                // Room in front of it, as wide as the ship, to come straight in, and nothing on the way it would shy from.
                const room =
                    corridorClear(ships, px, py, nx, ny, gate, GRIP_CLEAR * gate) &&
                    wayInClear(ships, px, py, nx, ny, reach, GRIP_CLEAR * gate);
                if (behind && !room) continue;
                const tier = fits + (room ? 1 : 0);
                if (tier < bestTier || (tier === bestTier && !(cost < best))) continue;
                bestTier = tier;
                best = cost;
                ships.gripModule[i] = m;
                ships.gripX[i] = px;
                ships.gripY[i] = py;
                ships.gripNx[i] = nx;
                ships.gripNy[i] = ny;
                ships.gripSlack[i] = max(0, min(along, span - along) - width / 2);
            }
        }
    }
    if (best === Infinity) {
        ships.gripBody[i] = -1;
        return false;
    }
    ships.gripBody[i] = tb;
    ships.gripHull[i] = hull;
    ships.gripAt[i] = ships.now;
    return true;
}

/** How much a barren wedge still counts for, against a wedge all ore and ice, in choosing where to grip. */
const RICH_FLOOR = 0.25;

/** What a module holds for mining, 0 to 1: a rock wedge's ore and ice; anything else, all of it. */
function wedgeWorth(spec: ModuleSpec): number {
    if (spec.kind !== "rock") return 1;
    return min(1, (spec.ore ?? 0) + (spec.ice ?? 0));
}

/**
 * Whether the strip in front of a face at `px`, `py` with outward normal
 * `nx`, `ny`, `half` either side of it and `depth` out, misses every
 * module of `gripOutlines`: room for a ship to come straight in to it.
 */
export function corridorClear(ships: Ships, px: number, py: number, nx: number, ny: number, half: number, depth: number): boolean {
    const outlines = ships.gripOutlines;
    const starts = ships.gripStarts;
    // From just off the face, so the module the face is on does not count.
    const lo = 0.05;
    for (let m = 0; m + 1 < starts.length; m++) {
        const from = starts[m]!;
        const n = (starts[m + 1]! - from) / 2;
        if (n < 3) continue;
        // Apart along the strip's own axes?
        let minOut = Infinity;
        let maxOut = -Infinity;
        let minSide = Infinity;
        let maxSide = -Infinity;
        for (let v = 0; v < n; v++) {
            const dx = outlines[from + v * 2]! - px;
            const dy = outlines[from + v * 2 + 1]! - py;
            const out = dx * nx + dy * ny;
            const side = dy * nx - dx * ny;
            minOut = min(minOut, out);
            maxOut = max(maxOut, out);
            minSide = min(minSide, side);
            maxSide = max(maxSide, side);
        }
        if (maxOut <= lo || minOut >= depth || maxSide <= -half || minSide >= half) continue;
        // Apart along one of the module's edge normals?
        let apart = false;
        for (let e = 0; e < n && !apart; e++) {
            const ax = outlines[from + e * 2]!;
            const ay = outlines[from + e * 2 + 1]!;
            const ex = outlines[from + ((e + 1) % n) * 2]! - ax;
            const ey = outlines[from + ((e + 1) % n) * 2 + 1]! - ay;
            // Outward, (ey, -ex): the strip apart if every corner of it lies beyond the edge.
            let nearest = Infinity;
            for (let k = 0; k < 4; k++) {
                const o = k < 2 ? lo : depth;
                const sd = k % 2 === 0 ? -half : half;
                const cx = px + nx * o - ny * sd - ax;
                const cy = py + ny * o + nx * sd - ay;
                nearest = min(nearest, cx * ey - cy * ex);
            }
            if (nearest >= 0) apart = true;
        }
        if (!apart) return false;
    }
    return true;
}

/**
 * Into `gripObstacles`, everything ship `i` closing on body `tb` would keep
 * clear of on the way in, as `avoid` does when it grapples: hulks, and a
 * friend moored to the same source. In `tb`'s frame, turned by `c`, `s`.
 */
export function gatherObstacles(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    tb: number,
    source: number,
    c: number,
    s: number,
): void {
    const out = ships.gripObstacles;
    out.length = 0;
    const approach = ships.doctrines[i]!.approach;
    if (!(approach.separation > 0) || !(approach.separationRadii > 0)) return;
    const mine = ships.designs[i]!.radius;
    for (let t = 0; t < ships.alive.length; t++) {
        if (t === i || t === source || ships.alive[t] === 0 || ships.home[t] === i) continue;
        const neighbour = ships.hasControl(t) && shipForage.isMoored(ships, t) && ships.parkedOn[t] === source;
        if (ships.hasControl(t) && !neighbour) continue;
        const ob = bodies.indexOf(ships.bodyIds[t]!);
        if (ob < 0 || ob === b || ob === tb || bodies.ghost[ob] === 1 || !ships.meets(b, ob)) continue;
        const touching = mine + ships.designs[t]!.radius;
        const keep = touching + (neighbour ? mine : touching * approach.separationRadii);
        const dx = bodies.x[ob]! - bodies.x[tb]!;
        const dy = bodies.y[ob]! - bodies.y[tb]!;
        if (length(dx, dy) > bodies.radius[tb]! + keep + GRIP_CLEAR * bodies.radius[b]!) continue;
        out.push(dx * c + dy * s, dy * c - dx * s, keep);
    }
}

/**
 * Whether a ship whose jaws reach `reach` ahead of its middle, coming
 * straight in to a face at `px`, `py` with outward normal `nx`, `ny` from
 * `depth` out, keeps clear of everything in `gripObstacles` all the way.
 */
export function wayInClear(ships: Ships, px: number, py: number, nx: number, ny: number, reach: number, depth: number): boolean {
    const obstacles = ships.gripObstacles;
    for (let k = 0; k < obstacles.length; k += 3) {
        const dx = obstacles[k]! - px;
        const dy = obstacles[k + 1]! - py;
        const out = dx * nx + dy * ny;
        const side = dy * nx - dx * ny;
        const along = out - clamp(out, reach, reach + depth);
        if (along * along + side * side < obstacles[k + 2]! * obstacles[k + 2]!) return false;
    }
    return true;
}

/** Whether a point in a hull's frame lies inside any module of `gripOutlines` but `skip`. */
export function insideAnyOutline(ships: Ships, skip: number, x: number, y: number): boolean {
    for (let m = 0; m + 1 < ships.gripStarts.length; m++) if (m !== skip && insideOutline(ships, m, x, y)) return true;
    return false;
}

/** Whether `x`, `y` is inside module `m`'s outline of `gripOutlines`. */
function insideOutline(ships: Ships, m: number, x: number, y: number): boolean {
    const outlines = ships.gripOutlines;
    const from = ships.gripStarts[m]!;
    const n = (ships.gripStarts[m + 1]! - from) / 2;
    if (n < 3) return false;
    for (let e = 0; e < n; e++) {
        const ax = outlines[from + e * 2]!;
        const ay = outlines[from + e * 2 + 1]!;
        const bx = outlines[from + ((e + 1) % n) * 2]!;
        const by = outlines[from + ((e + 1) % n) * 2 + 1]!;
        if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) <= 0) return false;
    }
    return true;
}

const blockOutlines = new WeakMap<ModuleSpec, number[]>();

/** A hull mount's or claw's block, the only part of it a claw closes on, as `moduleOutline` gives it. */
function blockOutline(spec: ModuleSpec): number[] {
    let corners = blockOutlines.get(spec);
    if (corners === undefined) {
        corners = [];
        moduleOutline(weldBox(spec), corners);
        blockOutlines.set(spec, corners);
    }
    return corners;
}

/**
 * Bring claw `claw` in square to the face `chooseGrip` chose: make for where
 * to meet its gate, a ship's radius out along its normal, if the source is
 * turning (`planEntry`), then for the gate, round the source where it is in
 * the way, down a stopping curve, the
 * jaws on the source's middle until it is near and then turned on to the
 * face; and there, once the jaws are on that
 * line and square to the face, straight in, down a stopping curve as
 * `grapple`'s, onto the face. All moving as that point of the hull does,
 * turning with it included, and held against its well's pull. Sets
 * `gripHeading`, and returns the speed it closes at, negative backing off.
 */
export function squareUp(ships: Ships, bodies: Bodies, i: number, b: number, tb: number, claw: number, standOff: boolean): number {
    const angle = bodies.angle[tb]!;
    const c = cos(angle);
    const s = sin(angle);
    const gx = ships.gripX[i]!;
    const gy = ships.gripY[i]!;
    const px = bodies.x[tb]! + gx * c - gy * s;
    const py = bodies.y[tb]! + gx * s + gy * c;
    const nx = ships.gripNx[i]! * c - ships.gripNy[i]! * s;
    const ny = ships.gripNx[i]! * s + ships.gripNy[i]! * c;

    const module = ships.designs[i]!.modules[claw]!;
    const jaws = module.spec.angle ?? 0;
    ships.gripHeading = atan2(-ny, -nx) - jaws;
    jawsTip(ships, i, claw);
    const shipAngle = bodies.angle[b]!;
    const tipX = bodies.x[b]! + ships.partAt.x * cos(shipAngle) - ships.partAt.y * sin(shipAngle);
    const tipY = bodies.y[b]! + ships.partAt.x * sin(shipAngle) + ships.partAt.y * cos(shipAngle);
    const out = (tipX - px) * nx + (tipY - py) * ny;
    const across = (tipX - px) * -ny + (tipY - py) * nx;

    const approach = ships.doctrines[i]!.approach;
    const gate = bodies.radius[b]!;
    // The gate, and how it moves with the hull.
    const gateX = px + nx * gate;
    const gateY = py + ny * gate;
    const spin = bodies.angularVel[tb]!;
    const vx = bodies.vx[tb]! - spin * (gateY - bodies.y[tb]!);
    const vy = bodies.vy[tb]! + spin * (gateX - bodies.x[tb]!);
    const pull = surfacePull(ships, bodies, tb);
    let wantX = 0;
    let wantY = 0;
    let closing = 0;
    // Once closing, it keeps on with twice the room it was let start with, so a wobble does not send it back.
    const loose = ships.gripClosing[i] === 1 ? 2 : 1;
    const lined =
        out <= 1.5 * gate &&
        abs(across) <= loose * max(GRIP_LINE * module.spec.width, ships.gripSlack[i]!) &&
        abs(angleDelta(shipAngle, ships.gripHeading)) <= loose * GRIP_SQUARE;
    ships.destX[i] = px;
    ships.destY[i] = py;
    // Turned off the way in, it looks again: what turned it may be in the way.
    if (ships.gripClosing[i] === 1 && !lined && !standOff) ships.gripBody[i] = -1;
    ships.gripClosing[i] = lined && !standOff ? 1 : 0;
    if (standOff) {
        closing = -CLAW_APPROACH;
        wantX = nx * CLAW_APPROACH;
        wantY = ny * CLAW_APPROACH;
    } else if (lined) {
        // Straight in at the speed it means to arrive at, from the gate: it
        // came to the gate slowing for this, so has nothing to brake, and
        // braking this near would throw its exhaust on to what it is closing on.
        const arrive = clawArrival(ships, bodies, i, b, claw);
        closing = arrive;
        const sideways = clamp(-across / max(approach.responseTime, 1e-3), -arrive, arrive);
        // Out to the gate's line, then in: relative to the gate point, out by how far in it is.
        wantX = -nx * closing - ny * sideways;
        wantY = -ny * closing + nx * sideways;
    } else {
        // To the gate, slowing as it gets there.
        let dx = gateX - tipX;
        let dy = gateY - tipY;
        // How far on from there it still has to go, and the fastest it may be going there, to go round.
        let beyond = 0;
        let fastest = Infinity;
        // How fast it is to be going there, and what the gate's own motion is short of the source's.
        const arrive = clawArrival(ships, bodies, i, b, claw);
        let meeting = arrive;
        let baseX = 0;
        let baseY = 0;
        // Its middle about the source's, now and once its jaws are at the gate.
        const reach = length(ships.partAt.x, ships.partAt.y);
        const fromX = bodies.x[b]! - bodies.x[tb]!;
        const fromY = bodies.y[b]! - bodies.y[tb]!;
        const from = length(fromX, fromY);
        const toX = gateX + nx * reach - bodies.x[tb]!;
        const toY = gateY + ny * reach - bodies.y[tb]!;
        const ring = length(toX, toY);
        if (planEntry(bodies, b, tb, ring, arrive)) {
            dx = cos(entry.bearing) * ring - fromX;
            dy = sin(entry.bearing) * ring - fromY;
            meeting = entry.speed;
            baseX = bodies.vx[tb]! - vx;
            baseY = bodies.vy[tb]! - vy;
            // Where the face will be as it gets there, as that is what it is flying to.
            const turn = spin * entry.time;
            const faceX = px - bodies.x[tb]!;
            const faceY = py - bodies.y[tb]!;
            ships.destX[i] = bodies.x[tb]! + faceX * cos(turn) - faceY * sin(turn);
            ships.destY[i] = bodies.y[tb]! + faceX * sin(turn) + faceY * cos(turn);
        } else {
            const clear = bodies.radius[tb]! + bodies.radius[b]!;
            const bearing = atan2(fromY, fromX);
            const turn = angleDelta(bearing, atan2(toY, toX));
            if (abs(turn) > ROUND_TURN && distanceToSegment(0, 0, fromX, fromY, toX, toY) < min(clear, 0.95 * ring)) {
                // By the tangent to the circle clear of it, or along that circle once there.
                const step = min(abs(turn), max(from > clear ? HALF_PI - asin(clear / from) : 0, ROUND_STEP));
                const out = ROUND_CLEAR * clear;
                const on = bearing + (turn < 0 ? -step : step);
                dx = cos(on) * out - fromX;
                dy = sin(on) * out - fromY;
                beyond = (abs(turn) - step) * out + abs(out - ring);
                const inward = shipFlight.accelerationAlong(ships, bodies, i, b, -fromX / from, -fromY / from, shipAngle);
                fastest = sqrt(GRIP_BRAKING * out * max(ROUND_PUSH, inward));
            }
        }
        ships.viaX[i] = tipX + dx;
        ships.viaY[i] = tipY + dy;
        const span = length(dx, dy);
        if (span > 0) {
            const ux = dx / span;
            const uy = dy / span;
            // Well short of it, the jaws on its middle as any claw ship closing on
            // a source holds them, so its mains carry it there.
            if (span > 2 * gate) ships.gripHeading = atan2(bodies.y[tb]! - bodies.y[b]!, bodies.x[tb]! - bodies.x[b]!) - jaws;
            const retro = shipFlight.accelerationAlong(ships, bodies, i, b, -ux, -uy, ships.gripHeading);
            const braking = GRIP_BRAKING * max(approach.brake * retro - pull, 0.1 * approach.brake * retro);
            const stopping = min(
                length(fastest, stoppingSpeed(braking, span, approach.responseTime)),
                stoppingSpeed(braking, span + beyond, approach.responseTime),
            );
            // Slower still over the last of it, but where it means to be going as it gets there.
            const settle = (meeting > arrive ? meeting : 0) + (span + beyond) / max(approach.responseTime, 1e-3);
            const speed = min(approach.clawSpeed, sqrt(stopping * stopping + meeting * meeting), settle);
            wantX = baseX + ux * speed;
            wantY = baseY + uy * speed;
            closing = -(wantX * nx + wantY * ny);
        }
    }
    // What is flown is the middle, so less the jaws' own swing about it as it turns.
    const turn = bodies.angularVel[b]!;
    const reachX = tipX - bodies.x[b]!;
    const reachY = tipY - bodies.y[b]!;
    // Carried round with a spinning source rather than flung off it, once near enough to be going round with it:
    // from further off this would only hurry it in.
    const near = lined || standOff || length(gateX - tipX, gateY - tipY) <= 2 * gate;
    const swing = near ? spin * spin : 0;
    // And turned with the source as it moves in or along, or it circles its gate rather than settling there.
    const turning = near ? 2 * spin : 0;
    shipFlight.urge(
        ships,
        URGE_REFERENCE,
        vx + wantX + turn * reachY,
        vy + wantY - turn * reachX,
        -swing * (bodies.x[b]! - bodies.x[tb]!) - turning * wantY,
        -swing * (bodies.y[b]! - bodies.y[tb]!) + turning * wantX,
    );
    return closing;
}

/** How far claw `claw` of ship `i` is off its middle, to the left as its jaws point, m. */
function jawsAside(ships: Ships, i: number, claw: number): number {
    const module = ships.designs[i]!.modules[claw]!;
    const jaws = module.spec.angle ?? 0;
    return module.y * cos(jaws) - module.x * sin(jaws);
}

/**
 * The way for ship `i` to point claw `claw`, and to go, to bring its jaws
 * rather than its middle on to the middle of body `tb`.
 */
export function jawsBearing(ships: Ships, bodies: Bodies, i: number, b: number, tb: number, claw: number): number {
    const dx = bodies.x[tb]! - bodies.x[b]!;
    const dy = bodies.y[tb]! - bodies.y[b]!;
    const range = length(dx, dy);
    return atan2(dy, dx) - (range > 0 ? asin(jawsAside(ships, i, claw) / range) : 0);
}

/**
 * Close on a source jaws first: down a stopping curve onto its edge that
 * stops not at nothing but at `clawArrival`, so the claw arrives inside
 * its band. `facing` is the heading it holds to point the claw. `standOff`
 * backs it away instead, for another run at it.
 */
export function grapple(
    ships: Ships,
    bodies: Bodies,
    i: number,
    b: number,
    tb: number,
    claw: number,
    facing: number,
    standOff: boolean,
): number {
    const dx = bodies.x[tb]! - bodies.x[b]!;
    const dy = bodies.y[tb]! - bodies.y[b]!;
    const range = length(dx, dy);
    let vx = bodies.vx[tb]!;
    let vy = bodies.vy[tb]!;
    let radial = 0;
    let slowing = 0;
    let ax = 0;
    let ay = 0;
    if (range > 0) {
        // To one side of its middle by as much as the jaws are off this ship's own (`jawsBearing`).
        const aside = clamp(jawsAside(ships, i, claw) / range, -1, 1);
        const ahead = sqrt(1 - aside * aside);
        const ux = (dx * ahead + dy * aside) / range;
        const uy = (dy * ahead - dx * aside) / range;
        const design = ships.designs[i]!;
        const module = design.modules[claw]!;
        const turned = module.spec.angle ?? 0;
        // How far ahead of the centre of mass its jaws reach.
        const jaws = module.x * cos(turned) + module.y * sin(turned) + module.spec.length / 2;
        const gap = max(0, range * ahead - bodies.radius[tb]! - jaws);
        const approach = ships.doctrines[i]!.approach;
        // Planned on what it really has astern with its jaws held on, with no
        // floor: a claw has to arrive slowly, so a craft that cannot brake
        // facing its source comes in no faster than it can stop.
        const retro = shipFlight.accelerationAlong(ships, bodies, i, b, -ux, -uy, facing);
        const braking = max(approach.brake * retro - surfacePull(ships, bodies, tb), 0.1 * approach.brake * retro);
        const stopping = stoppingSpeed(braking, gap, approach.responseTime);
        const arrive = clawArrival(ships, bodies, i, b, claw);
        radial = standOff ? -CLAW_APPROACH : min(approach.clawSpeed, sqrt(stopping * stopping + arrive * arrive));
        vx += ux * radial;
        vy += uy * radial;
        if (!standOff && radial < approach.clawSpeed) slowing = curveDeceleration(braking, stopping, approach.responseTime);
        ax = -ux * slowing;
        ay = -uy * slowing;
    }
    shipFlight.urge(ships, URGE_REFERENCE, vx, vy, ax, ay);
    return radial;
}
