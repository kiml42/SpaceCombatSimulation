import { clawReach, wellPull, type ModuleSpec, type ShipDesign, type ShipView, type Snapshot } from "../sim/index.js";
import { shapesOf } from "./blocks.js";
import { armLinks, armThickness, clawFront, openArm } from "./clawArms.js";
import { chainFrom, jointsOf, setChain, swingChain, type LooseChain } from "./looseChain.js";
import { isFighterModule, isFitted } from "./moduleFills.js";

/**
 * Where a claw's arms are this frame: each reaching for the surface in front
 * of it, spread on the way in and drawing together as the surface sinks in
 * among them, so each point meets it where it is. Only drawn: the simulation
 * knows nothing of it. DOM-free, so it is unit-tested.
 *
 * What is ahead is measured once a claw, as how far off it is at `SAMPLES`
 * places across it; each arm picks its point from those, and its joints
 * follow from where its point is. A destroyed claw's arms reach for nothing,
 * and hang loose, swinging as its hull is knocked about (`looseChain.ts`).
 */

/** How many places across the claw the surface ahead is measured at, and how far out the last is, in half widths. */
const SAMPLES = 9;
const MIDDLE = (SAMPLES - 1) / 2;
const OUTERMOST = 0.98;
/** How far ahead a surface has the arms spread for it, in reaches. */
const NOTICE = 3;
/** How far out an arm's point goes, in half widths: for a surface just at its reach, and for one half its reach in or nearer. */
const SPREAD = 0.8;
const GATHERED = 0.4;
/** How far into the surface a point digs, in reaches. */
const DIG = 0.08;
/** Where a destroyed claw's arms come to rest, one fallen in and the other out, so it looks broken: how far along, in reaches, and out, in half widths. */
const SLACK_IN = [0.62, 0.05] as const;
const SLACK_OUT = [0.75, 1] as const;
/** How fast a point makes for where it should be, a second: this share of what is left. */
const EASE = 9;
/** A gap in time past which the arms are put where they should be, not moved there, seconds. */
const JUMP = 0.5;

/** How many of the frames last drawn a loose claw's arms are remembered at, for winding back to, and how far off one is still the same, seconds. */
const REMEMBERED = 240;
const SAME = 0.02;

/** What of a battle is read to pose its claws. */
export type Battle = Pick<Snapshot, "ships" | "shipCount" | "time" | "dt"> & Partial<Pick<Snapshot, "wells">>;

/** The arms of one claw: at +y, at -y, and those above and below it, which 2D does not show. */
export interface ClawPose {
    readonly plus: Float64Array;
    readonly minus: Float64Array;
    readonly upright: Float64Array;
}

interface Held extends ClawPose {
    time: number;
    /** The claw it was made for. */
    spec: ModuleSpec;
    /** Each arm's point, `along, out`, in the order above. */
    readonly points: Float64Array;
    /** How fast its hull carried each arm's shoulder, `x, y` in the world, in that order, its spin, and gravity's pull there: NaN before it is first seen. */
    readonly carried: Float64Array;
    /** Its arms while it is broken, in that order. */
    loose: Loose | null;
}

interface Loose {
    readonly chains: readonly LooseChain[];
    /** The frames last drawn: each its time and then every link, round and round. */
    readonly past: Float64Array;
    next: number;
}

/** The battle a ship's view is in, and its claws by module. */
interface Posed {
    readonly snapshot: Battle;
    readonly state: State;
    /** The view it was copied from, in the world's own frame. */
    readonly original: ShipView;
}

interface State {
    /** Which ship the view was last of: views are used again for others. */
    body: number;
    readonly claws: Map<number, Held>;
}

/** Each view's claws, by the view it was copied from if it was. */
const states = new WeakMap<ShipView, State>();
const originals = new WeakMap<ShipView, ShipView>();

/** Have `copy`, a view of `ship` in another frame, go on holding its arms as `ship`'s last view did. */
export function sameClaws(copy: ShipView, ship: ShipView): void {
    if (hasClaw(ship.currentStructure)) originals.set(copy, originals.get(ship) ?? ship);
}

const posed = new WeakMap<ShipView, Posed>();
const clawed = new WeakMap<ShipDesign, boolean>();

function hasClaw(design: ShipDesign): boolean {
    let has = clawed.get(design);
    if (has === undefined) clawed.set(design, (has = design.modules.some((m) => m.spec.kind === "claw")));
    return has;
}

/** Have the claws of `snapshot`'s ships reach for what is by them, as each view starts to draw it; those of a ship in none stay open. */
export function poseClawsIn(snapshot: Battle): void {
    for (let s = 0; s < snapshot.shipCount; s++) {
        const ship = snapshot.ships[s]!;
        if (!hasClaw(ship.currentStructure)) continue;
        const original = originals.get(ship) ?? ship;
        let state = states.get(original);
        if (state === undefined) states.set(original, (state = { body: ship.body, claws: new Map() }));
        else if (state.body !== ship.body) {
            state.body = ship.body;
            state.claws.clear();
        }
        if (posed.get(ship)?.snapshot !== snapshot) posed.set(ship, { snapshot, state, original });
    }
}

const profile = new Float64Array(SAMPLES);

/** How claw `i` of `ship` holds its arms at its battle's time, in metres as `openArm` has them: worked out once, however many views draw it. */
export function clawPose(ship: ShipView, i: number): ClawPose {
    const spec = ship.currentStructure.modules[i]!.spec;
    const all = posed.get(ship);
    if (all === undefined) return openPose(spec);
    const { time, dt } = all.snapshot;
    const claws = all.state.claws;
    let held = claws.get(i);
    // A design being edited, in a battle or none, changes with no time going by.
    const still = dt === 0 || (held !== undefined && held.spec !== spec && held.time === time);
    if (held !== undefined && held.spec !== spec) {
        if (sameSize(held.spec, spec)) held.spec = spec;
        else held = undefined;
    }
    if (held !== undefined && held.time === time && !still) return held;
    const joints = openArm(spec).length;
    const elapsed = held === undefined ? NaN : time - held.time;
    if (held === undefined) {
        held = {
            time,
            spec,
            plus: new Float64Array(joints),
            minus: new Float64Array(joints),
            upright: new Float64Array(joints),
            points: new Float64Array(6).fill(NaN),
            carried: new Float64Array(9).fill(NaN),
            loose: null,
        };
        claws.set(i, held);
    }
    held.time = time;
    // Time gone back, or on by a jump, puts them straight where they should be.
    const share = !still && elapsed >= 0 && elapsed <= JUMP ? 1 - Math.exp(-EASE * elapsed) : 1;
    const passed = !still && elapsed >= 0 && elapsed <= JUMP ? elapsed : 0;
    carry(all, i, passed, held);
    if (isBroken(ship, i)) {
        hang(held, passed);
        return held;
    }
    held.loose = null;
    surfaceAhead(all.snapshot, ship, i, profile);
    move(spec, held.points, 0, 1, share, held.plus);
    move(spec, held.points, 2, -1, share, held.minus);
    move(spec, held.points, 4, 0, share, held.upright);
    return held;
}

/** The sides of a claw its arms are on, in the order they are held. */
const SIDES = [1, -1, 0] as const;
/** How hard each shoulder is being pushed, along the claw and out from it, m/s², and its hull's spin and what that gains. */
const push = { along: new Float64Array(3), out: new Float64Array(3), spin: 0, gain: 0 };

/** Take how claw `i`'s hull carries its shoulders into `held`, and how that has changed in `passed` seconds into `push`. */
function carry({ original, snapshot }: Posed, i: number, passed: number, held: Held): void {
    const claw = original.currentStructure.modules[i]!;
    const front = clawFront(claw.spec);
    const root = openArm(claw.spec)[1]!;
    const spin = original.angularVel ?? 0;
    const turn = original.angle + claw.angle;
    const ux = Math.cos(turn);
    const uy = Math.sin(turn);
    const c = Math.cos(original.angle);
    const s = Math.sin(original.angle);
    // Gravity pulls the arms along with the hull, so moves neither past the other.
    let gx = 0;
    let gy = 0;
    for (const well of snapshot.wells ?? []) {
        const pull = wellPull(well, original.x, original.y);
        gx += (well.x - original.x) * pull;
        gy += (well.y - original.y) * pull;
    }
    const { carried } = held;
    const known = passed > 0 && !Number.isNaN(carried[6]!);
    push.spin = spin;
    push.gain = known ? (spin - carried[6]!) / passed : 0;
    carried[6] = spin;
    // What it did over the time passed, not what it does by the end of it.
    const fellX = (gx + carried[7]!) / 2;
    const fellY = (gy + carried[8]!) / 2;
    carried[7] = gx;
    carried[8] = gy;
    SIDES.forEach((side, k) => {
        const x = claw.x * c - claw.y * s + front * ux - side * root * uy;
        const y = claw.x * s + claw.y * c + front * uy + side * root * ux;
        const vx = original.vx - spin * y;
        const vy = original.vy + spin * x;
        const ax = known ? (vx - carried[2 * k]!) / passed - fellX : 0;
        const ay = known ? (vy - carried[2 * k + 1]!) / passed - fellY : 0;
        push.along[k] = ax * ux + ay * uy;
        push.out[k] = side * (ay * ux - ax * uy);
        carried[2 * k] = vx;
        carried[2 * k + 1] = vy;
    });
}

/** Let a broken claw's arms swing for `passed` seconds, or put them where they were when this moment was last drawn, or else at rest. */
function hang(held: Held, passed: number): void {
    const { spec, points } = held;
    const arms = [held.plus, held.minus, held.upright];
    let { loose } = held;
    if (loose === null) {
        const seen = !Number.isNaN(points[0]!);
        const chains = arms.map((arm, k) => {
            const slack = new Float64Array(arm.length);
            hangSlack(spec, SIDES[k]!);
            bendTo(spec, goal.along, goal.out, slack);
            const chain = chainFrom(slack);
            // Let go of from where it was reaching.
            if (seen) setChain(chain, arm);
            arm[0] = slack[0]!;
            arm[1] = slack[1]!;
            return chain;
        });
        const row = 1 + chains.length * chains[0]!.links.length;
        held.loose = loose = { chains, past: new Float64Array(REMEMBERED * row).fill(NaN), next: 0 };
    }
    const { chains } = loose;
    if (passed > 0) {
        chains.forEach((chain, k) => {
            const side = SIDES[k]!;
            swingChain(chain, push.along[k]!, push.out[k]!, side * push.spin, side * push.gain, passed);
        });
        remember(loose, held.time);
    } else if (!recall(loose, held.time)) {
        for (const chain of chains) {
            chain.links.fill(0);
            chain.rest.forEach((rest, k) => (chain.links[2 * k] = rest));
        }
        remember(loose, held.time);
    }
    chains.forEach((chain, k) => {
        const arm = arms[k]!;
        jointsOf(chain, arm);
        // Where it is mended from.
        points[2 * k] = arm[arm.length - 2]!;
        points[2 * k + 1] = arm[arm.length - 1]!;
    });
}

function remember(loose: Loose, time: number): void {
    const { chains, past } = loose;
    let at = loose.next * (past.length / REMEMBERED);
    past[at++] = time;
    for (const { links } of chains) {
        past.set(links, at);
        at += links.length;
    }
    loose.next = (loose.next + 1) % REMEMBERED;
}

/** Put a claw's arms as they were at `time`, if that is remembered. */
function recall(loose: Loose, time: number): boolean {
    const { chains, past } = loose;
    const row = past.length / REMEMBERED;
    let best = -1;
    let off = SAME;
    for (let at = 0; at < past.length; at += row) {
        const from = Math.abs(past[at]! - time);
        if (from < off) [best, off] = [at + 1, from];
    }
    if (best < 0) return false;
    for (const { links } of chains) {
        links.set(past.subarray(best, best + links.length));
        best += links.length;
    }
    return true;
}

function sameSize(a: ModuleSpec, b: ModuleSpec): boolean {
    return a.length === b.length && a.width === b.width && clawReach(a) === clawReach(b);
}

const opened = new WeakMap<ModuleSpec, ClawPose>();

function openPose(spec: ModuleSpec): ClawPose {
    let pose = opened.get(spec);
    if (pose === undefined) {
        const arm = new Float64Array(openArm(spec));
        opened.set(spec, (pose = { plus: arm, minus: arm, upright: arm }));
    }
    return pose;
}

/** Arms reaching less than this on screen are not drawn. */
const MIN_ARMS_PX = 1.5;

/** Whether claw `i` of `ship` is destroyed, its arms still on it. */
const isBroken = (ship: ShipView, i: number): boolean => (ship.integrity?.[i] ?? 1) <= 0;

/** Whether claw `i` of `ship` has arms to draw: they are not on until it is fitted, and may be too small to see. */
export function hasArms(ship: ShipView, i: number, metresToPx: number): boolean {
    if (clawReach(ship.currentStructure.modules[i]!.spec) * metresToPx < MIN_ARMS_PX) return false;
    return isFitted(ship, i);
}

/** Move the point at `at` of `points`, an arm's on `side` of the claw, `share` of the way to where it should be, and its joints with it into `arm`. */
function move(spec: ModuleSpec, points: Float64Array, at: number, side: number, share: number, arm: Float64Array): void {
    const reach = clawReach(spec);
    reachFor(spec, side);
    const was = points[at]!;
    if (Number.isNaN(was)) {
        points[at] = goal.along;
        points[at + 1] = goal.out;
    } else {
        points[at] = was + (goal.along - was) * share;
        points[at + 1] = points[at + 1]! + (goal.out - points[at + 1]!) * share;
    }
    // Never left behind inside what is coming in at it.
    if (goal.met && points[at]! > goal.along) points[at] = goal.along;
    bendTo(spec, Math.min(points[at]!, reach), points[at + 1]!, arm);
}

const goal = { along: 0, out: 0, met: false };

/** Where a destroyed claw's arm on `side` hangs at rest, into `goal`. */
function hangSlack(spec: ModuleSpec, side: number): void {
    const [along, out] = side > 0 ? SLACK_OUT : SLACK_IN;
    goal.met = false;
    goal.along = along * clawReach(spec);
    goal.out = (out * spec.width) / 2;
}

/** Where the arm on `side` of a claw should have its point, from `profile`, into `goal`; `side` 0 for one above or below it. */
function reachFor(spec: ModuleSpec, side: number): void {
    const reach = clawReach(spec);
    const w = spec.width / 2;
    const rest = openArm(spec);
    let nearest = Infinity;
    for (let k = 0; k <= MIDDLE; k++) nearest = Math.min(nearest, profile[MIDDLE + side * k]!);
    goal.met = false;
    if (nearest > reach * NOTICE) {
        goal.along = rest[rest.length - 2]!;
        goal.out = rest[rest.length - 1]!;
        return;
    }
    const near = Math.min(1, Math.max(0, (nearest / reach - 0.5) * 2));
    const out = GATHERED + (SPREAD - GATHERED) * near;
    goal.along = reach * 0.96;
    goal.out = out * w;
    if (nearest > reach) return;
    // The place nearest that far out with something in reach there.
    let best = Infinity;
    for (let k = 0; k <= MIDDLE; k++) {
        const ahead = profile[MIDDLE + side * k]!;
        if (ahead > reach) continue;
        const at = (k / MIDDLE) * OUTERMOST;
        const off = Math.abs(at - out);
        if (off >= best) continue;
        best = off;
        goal.met = true;
        goal.along = Math.min(reach, ahead + DIG * reach);
        goal.out = (side === 0 ? out : at) * w;
        // Between two places, on the slope between them.
        const next = k + (at < out ? 1 : -1);
        if (side === 0 || next < 0 || next > MIDDLE) continue;
        const beside = profile[MIDDLE + side * next]!;
        if (beside > reach) continue;
        const between = Math.min(1, off / (OUTERMOST / MIDDLE));
        goal.along = Math.min(reach, ahead + (beside - ahead) * between + DIG * reach);
        goal.out = (at + (at < out ? 1 : -1) * between * (OUTERMOST / MIDDLE)) * w;
    }
}

/**
 * Bend an arm so its point is `along` and `out`, or as near as it goes, into
 * `arm`: its links as long as `openArm` has them, its elbow outward, and a
 * third joint's talon leaning in as it does at rest.
 */
export function bendTo(spec: ModuleSpec, along: number, out: number, arm: Float64Array): void {
    const rest = openArm(spec);
    const root = rest[1]!;
    arm[0] = 0;
    arm[1] = root;
    const joints = rest.length / 2 - 1;
    const link = (k: number): number => {
        const dx = rest[2 * k + 2]! - rest[2 * k]!;
        const dr = rest[2 * k + 3]! - rest[2 * k + 1]!;
        return Math.sqrt(dx * dx + dr * dr);
    };
    if (joints === 1) {
        // One link only swings: in, to be as far along as asked.
        const long = link(0);
        const x = Math.min(long, Math.max(0, along));
        arm[2] = x;
        arm[3] = root - Math.sqrt(long * long - x * x);
        return;
    }
    let endX = along;
    let endR = out;
    if (joints === 3) {
        endX = along - (rest[6]! - rest[4]!);
        endR = out - (rest[7]! - rest[5]!);
    }
    // Two links, from the shoulder to there: the elbow where circles round each end cross, on the outer side.
    const a = link(0);
    const b = link(1);
    let dx = endX;
    let dr = endR - root;
    let far = Math.sqrt(dx * dx + dr * dr);
    if (!(far > 1e-6)) [dx, dr, far] = [1e-6, 0, 1e-6];
    const held = Math.min((a + b) * 0.999, Math.max(Math.abs(a - b) * 1.001 + 1e-6, far));
    const ux = dx / far;
    const ur = dr / far;
    const mid = (a * a - b * b + held * held) / (2 * held);
    const up = Math.sqrt(Math.max(0, a * a - mid * mid));
    arm[2] = ux * mid - ur * up;
    arm[3] = root + ur * mid + ux * up;
    arm[4] = ux * held;
    arm[5] = root + ur * held;
    if (joints === 3) {
        // On to the point from wherever the wrist got to.
        const tx = along - arm[4];
        const tr = out - arm[5];
        const long = link(2);
        const to = Math.sqrt(tx * tx + tr * tr) || 1;
        arm[6] = arm[4] + (tx / to) * long;
        arm[7] = arm[5] + (tr / to) * long;
    }
}

/**
 * How far ahead of claw `i` of `ship` something stands, metres from its
 * block's face, at each place across it from -y to +y, into `out`: `Infinity`
 * where nothing does within `NOTICE` reaches.
 */
export function surfaceAhead(snapshot: Battle, ship: ShipView, i: number, out: Float64Array): void {
    out.fill(Infinity);
    const claw = ship.currentStructure.modules[i]!;
    const spec = claw.spec;
    const reach = clawReach(spec);
    const w = spec.width / 2;
    const c = Math.cos(ship.angle);
    const s = Math.sin(ship.angle);
    // The claw's axis, and the middle of its block's face, from its ship's middle.
    const ux = Math.cos(ship.angle + claw.angle);
    const uy = Math.sin(ship.angle + claw.angle);
    const front = spec.length / 2 - reach;
    const fx = claw.x * c - claw.y * s + ux * front;
    const fy = claw.x * s + claw.y * c + uy * front;
    // A circle round everywhere an arm could meet anything.
    const half = (reach * NOTICE) / 2;
    const round = Math.sqrt(half * half + w * w);
    for (let n = 0; n < snapshot.shipCount; n++) {
        const other = snapshot.ships[n]!;
        const design: ShipDesign = other.currentStructure;
        const ox = other.x - ship.x - fx;
        const oy = other.y - ship.y - fy;
        const mx = ox - ux * half;
        const my = oy - uy * half;
        const near = design.radius + round;
        if (mx * mx + my * my > near * near || (other.ghost ?? 1) < 1) continue;
        const oc = Math.cos(other.angle);
        const os = Math.sin(other.angle);
        for (let m = 0; m < design.modules.length; m++) {
            if (other.drawn?.[m] === false || (other === ship && m === i)) continue;
            const module = design.modules[m]!;
            const px = ox + module.x * oc - module.y * os;
            const py = oy + module.x * os + module.y * oc;
            const dx = px - ux * half;
            const dy = py - uy * half;
            const box = module.spec;
            const size = round + (box.length + box.width) / 2;
            if (dx * dx + dy * dy > size * size) continue;
            // A fighter flies over a claw that does not stand up to it.
            if (!claw.weaponsLayer && isFighterModule(design, m)) continue;
            // From its frame to the claw's.
            const turn = other.angle + module.angle;
            const tc = Math.cos(turn);
            const ts = Math.sin(turn);
            const ax = tc * ux + ts * uy;
            const ay = -ts * ux + tc * uy;
            const x0 = px * ux + py * uy;
            const y0 = -px * uy + py * ux;
            for (const corners of shapesOf(box)) measure(corners, x0, y0, ax, ay, w, reach * NOTICE, out);
        }
    }
}

/** Lower `out` to where a convex outline is met across the claw: its corners turned by (`ax`, `ay`) and moved to `x0`, `y0`. */
function measure(
    corners: readonly number[],
    x0: number,
    y0: number,
    ax: number,
    ay: number,
    w: number,
    most: number,
    out: Float64Array,
): void {
    const step = (OUTERMOST * w) / MIDDLE;
    const n = corners.length;
    for (let k = 0; k < SAMPLES; k++) {
        const y = (k - MIDDLE) * step;
        let lo = Infinity;
        let hi = -Infinity;
        let px = x0 + corners[n - 2]! * ax + corners[n - 1]! * ay;
        let py = y0 - corners[n - 2]! * ay + corners[n - 1]! * ax;
        for (let v = 0; v < n; v += 2) {
            const qx = x0 + corners[v]! * ax + corners[v + 1]! * ay;
            const qy = y0 - corners[v]! * ay + corners[v + 1]! * ax;
            if (py > y !== qy > y) {
                const x = px + ((qx - px) * (y - py)) / (qy - py);
                lo = Math.min(lo, x);
                hi = Math.max(hi, x);
            }
            px = qx;
            py = qy;
        }
        // Behind the face, past where it matters, or under the claw as well as ahead of it, so flown over.
        if (!(hi > 0) || lo > most || lo < -most / NOTICE) continue;
        out[k] = Math.min(out[k]!, Math.max(0, lo));
    }
}

/** Each length of claw `i` of `ship`'s two arms seen from above, as a line in world metres; returns how wide to draw them all. */
export function armLines(ship: ShipView, i: number, visit: (x0: number, y0: number, x1: number, y1: number) => void): number {
    const m = ship.currentStructure.modules[i]!;
    const spec = m.spec;
    const pose = clawPose(ship, i);
    const front = clawFront(spec);
    const c = Math.cos(ship.angle);
    const s = Math.sin(ship.angle);
    const x = ship.x + m.x * c - m.y * s;
    const y = ship.y + m.x * s + m.y * c;
    const ux = Math.cos(ship.angle + m.angle);
    const uy = Math.sin(ship.angle + m.angle);
    for (const side of [1, -1]) {
        armLinks(spec, side > 0 ? pose.plus : pose.minus, (x0, r0, x1, r1) =>
            visit(
                x + (front + x0) * ux - side * r0 * uy,
                y + (front + x0) * uy + side * r0 * ux,
                x + (front + x1) * ux - side * r1 * uy,
                y + (front + x1) * uy + side * r1 * ux,
            ),
        );
    }
    return 1.5 * armThickness(spec);
}
