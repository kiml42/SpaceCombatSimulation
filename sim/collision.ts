import type { Bodies } from "./bodies.js";
import type { ShipDesign } from "./blueprint.js";
import { BOTH_LAYERS, HULL_LAYER, moduleLayers, OWN_LAYERS, type HullDesigns } from "./hull.js";
import { abs, ceil, cos, max, min, sin, sqrt } from "./math.js";
import { domeRadius, isDomed, MOST_CORNERS, shapeOf } from "./shape.js";
import {
    bayDoor,
    bayDoorLeaves,
    bayWall,
    BEAM_STALK_WIDTH,
    isHullBeam,
    isHullMount,
    lensDiscRadius,
    clawReach,
    mountGeometryOf,
    type ModuleSpec,
} from "./modules.js";

/**
 * Hulls that are solid: ships meeting each other rather than passing through.
 *
 * **Impulse-based, single pass** (DESIGN.md §4). Stacking and resting contact
 * are artefacts of a persistent force pressing bodies together; in space there
 * is no such force, so the hard case a contact solver is usually built for
 * never arises. A collision here is a rare, violent event between two things
 * that were flying free a moment ago and will be flying free a moment later.
 *
 * Geometry is the same two-stage question shots ask: the bounding circles say
 * which pairs *could* have met, and the module boxes say whether they did and
 * where. A circle is not where the hull is, so resolving against one would
 * have ships bouncing off empty space beside each other's bows.
 *
 * A body with no hull does not collide. Everything in a battle is a ship or
 * the wreck of one, and a bare mass with a radius — a test fixture's drifting
 * target — is not a shape anything can hit.
 */

/** How much of the closing speed is given back. Ships are not billiard balls. */
export const RESTITUTION = 0.15;

/**
 * Overlap left alone, metres.
 *
 * Pushing out the last centimetre buys nothing and costs a jitter: two hulls
 * touching within this are treated as touching, not as overlapping.
 */
const PENETRATION_SLOP = 0.02;

/** How much of the remaining overlap is corrected each step. */
const CORRECTION = 0.8;

/**
 * Rock gives under a hull: within `ROCK_SINK` of overlap it pushes back like a
 * damper, `ROCK_DAMPING` newtons for each metre a second it is closing, and
 * nothing once the two stop, so a slow touch settles in rather than rings.
 * Deeper, it is met hard. A loaded Salvager at a claw's 2.5 m/s stops in about
 * a metre, spread over the steps it takes rather than in one blow.
 */
export const ROCK_DAMPING = 4e5;
export const ROCK_SINK = 1;

/**
 * Nothing sinks into rock further than this share of its own thinnest module,
 * or a piece thinner than `ROCK_SINK` would sink in whole and on through.
 */
export const ROCK_SINK_SHARE = 0.5;

/**
 * How hard what rests on rock or a kernel holds against sliding: the most
 * sideways impulse a contact gives, as a share of the impulse along it. A
 * wreck lying on a slowly turning major turns with it, rather than sliding
 * to and fro across a facet under the pull of its well.
 */
export const ROCK_FRICTION = 0.6;

/**
 * A claw's arms give: they sink into whatever they meet, and only its block
 * stops hard. Meeting something square on they stab in, pushing back evenly
 * enough to stop it `CLAW_GRIP_DEPTH` of their reach in, but no harder than
 * `CLAW_STRENGTH` newtons per metre of the claw's width; sideways they hold.
 * Met any other way they drag, as rock does (`ROCK_DAMPING`).
 */
export const CLAW_STRENGTH = 1.5e6;
export const CLAW_GRIP_DEPTH = 0.5;

/** How slowly a claw's arms must be sinking in, m/s, to have stopped as deep as they will go. */
export const CLAW_STILL = 0.1;

/** Cosine of how far off its bow a claw can meet something and still close on it: 45°. */
export const CLAW_ALIGN = 0.7071067811865476;

/** What a contact's claw is doing: nothing, stabbing in from `a` or from `b`, or going in too fast for its arms to stop short of its block. */
export const enum Stab {
    None = 0,
    A = 1,
    B = 2,
    Stopped = 3,
}

/**
 * Contacts found this step, in the order the bodies are indexed.
 *
 * Parallel arrays, reused between steps, so a fleet action's worth of contacts
 * allocates nothing — and the order is the body order, which is what keeps the
 * resolution reproducible.
 */
/** `Contacts.outlet`: body `a`'s side of the contact is on a barrel or lens. */
export const OUTLET_A = 1;
/** `Contacts.outlet`: body `b`'s side is. */
export const OUTLET_B = 2;
/** `Contacts.outlet`: body `a`'s side of the contact is on a claw's arms, which `OUTLET_A` is set for too. */
export const ARMS_A = 4;
/** `Contacts.outlet`: body `b`'s side is. */
export const ARMS_B = 8;

export class Contacts {
    /** The two bodies, always with `a` the lower index. */
    a = new Int32Array(64);
    b = new Int32Array(64);
    /** Where they met, world frame. */
    x = new Float64Array(64);
    y = new Float64Array(64);
    /** Unit normal, pointing from `a` towards `b`. */
    nx = new Float64Array(64);
    ny = new Float64Array(64);
    /** How far they overlap along that normal, metres. */
    depth = new Float64Array(64);
    /** Which module of each hull met, for a damage model to spend the hit on. */
    moduleA = new Int32Array(64);
    moduleB = new Int32Array(64);
    /** Closing speed along the normal when they met, m/s. Zero if separating. */
    closing = new Float64Array(64);
    /**
     * Impulse the solver put through the contact, newton-seconds, along the
     * normal — what `a` took one way and `b` the other. Zero for a pair already
     * coming apart, and what decides whether a hull holds together (§4).
     */
    impulse = new Float64Array(64);
    /** What the claw at the contact is doing (`Stab`), if one met it. */
    stab = new Uint8Array(64);
    /** Which side met a barrel, a lens or a claw's arms rather than a block: `OUTLET_A`, `OUTLET_B`, `ARMS_A`, `ARMS_B`. */
    outlet = new Uint8Array(64);
    /**
     * How far `b` overshot `a` this step, metres, for a pair met partway
     * through it: the solver takes them back that far before it resolves them,
     * as their masses share it. Zero for a contact found where they ended.
     */
    rewindX = new Float64Array(64);
    rewindY = new Float64Array(64);
    /**
     * Joules of each hull's share of what the contact lost that its crush could
     * not spend, `a`'s and `b`'s: past what its modules could take or pass on.
     * What a module shattered there throws on as wreckage is no more than this.
     */
    spareA = new Float64Array(64);
    spareB = new Float64Array(64);
    /** Which side the contact would destroy outright, spent on the other as rounds (`spendHulls`): `OUTLET_A`, `OUTLET_B`, both or neither. */
    spent = new Uint8Array(64);
    count = 0;

    clear(): void {
        this.count = 0;
    }

    push(a: number, b: number, x: number, y: number, nx: number, ny: number, depth: number, moduleA: number, moduleB: number): void {
        if (this.count === this.a.length) this.grow();
        const i = this.count++;
        this.a[i] = a;
        this.b[i] = b;
        this.x[i] = x;
        this.y[i] = y;
        this.nx[i] = nx;
        this.ny[i] = ny;
        this.depth[i] = depth;
        this.moduleA[i] = moduleA;
        this.moduleB[i] = moduleB;
        this.closing[i] = 0;
        this.impulse[i] = 0;
        this.stab[i] = Stab.None;
        this.outlet[i] = 0;
        this.rewindX[i] = 0;
        this.rewindY[i] = 0;
        this.spareA[i] = 0;
        this.spareB[i] = 0;
        this.spent[i] = 0;
    }

    private grow(): void {
        const size = this.a.length * 2;
        const a = new Int32Array(size);
        const b = new Int32Array(size);
        const x = new Float64Array(size);
        const y = new Float64Array(size);
        const nx = new Float64Array(size);
        const ny = new Float64Array(size);
        const depth = new Float64Array(size);
        const moduleA = new Int32Array(size);
        const moduleB = new Int32Array(size);
        const closing = new Float64Array(size);
        const impulse = new Float64Array(size);
        const stab = new Uint8Array(size);
        stab.set(this.stab);
        this.stab = stab;
        const outlet = new Uint8Array(size);
        outlet.set(this.outlet);
        this.outlet = outlet;
        const rewindX = new Float64Array(size);
        const rewindY = new Float64Array(size);
        rewindX.set(this.rewindX);
        rewindY.set(this.rewindY);
        this.rewindX = rewindX;
        this.rewindY = rewindY;
        const spareA = new Float64Array(size);
        const spareB = new Float64Array(size);
        spareA.set(this.spareA);
        spareB.set(this.spareB);
        this.spareA = spareA;
        this.spareB = spareB;
        const spent = new Uint8Array(size);
        spent.set(this.spent);
        this.spent = spent;
        a.set(this.a);
        b.set(this.b);
        x.set(this.x);
        y.set(this.y);
        nx.set(this.nx);
        ny.set(this.ny);
        depth.set(this.depth);
        moduleA.set(this.moduleA);
        moduleB.set(this.moduleB);
        closing.set(this.closing);
        impulse.set(this.impulse);
        this.impulse = impulse;
        this.a = a;
        this.b = b;
        this.x = x;
        this.y = y;
        this.nx = nx;
        this.ny = ny;
        this.depth = depth;
        this.moduleA = moduleA;
        this.moduleB = moduleB;
        this.closing = closing;
    }
}

/**
 * One module's outline in the world: where it is, and what shape it is there.
 *
 * A box is held as its centre, its two axes and its half extents, which is
 * what the separating-axis test below wants and is two of our own sines to
 * build. A module that is not a box (`shape.ts`) carries its corners instead,
 * and `count` is which of the two it is: zero for a box, three for a triangle.
 */
interface Box {
    x: number;
    y: number;
    /** Unit axis along the module's length, and the one across it. */
    ux: number;
    uy: number;
    halfLength: number;
    halfWidth: number;
    /** Corner distance, for rejecting a pair before the separating-axis test. */
    radius: number;
    /** Corners in the world, `x, y` pairs, for a module that is not a box. */
    corners: Float64Array;
    /** How many of them there are, and zero for a box. */
    count: number;
    /** A circle of `radius` round its centre, as a turret's dome is: no corners and no extents. */
    round: boolean;
    /** Bit `i` set where edge `i`, corner `i` to the next, is shared with another module of the hull (`markSeams`). */
    seams: number;
    /** A part of a hull mount's block (a pillbox's rounded front, a platform), rather than a barrel or lens. */
    block: boolean;
    /** A claw's arms, which give (`CLAW_STRENGTH`). */
    arms: boolean;
}

/** Fill `out` with a module's outline in the world, given its body's pose. */
function boxOf(design: ShipDesign, module: number, bx: number, by: number, angle: number, out: Box): void {
    const m = design.modules[module]!;
    const triangle = shapeOf(m.spec);
    out.round = false;
    out.seams = 0;
    const c = cos(angle);
    const s = sin(angle);
    out.x = bx + m.x * c - m.y * s;
    out.y = by + m.x * s + m.y * c;
    const own = angle + m.angle;
    out.ux = cos(own);
    out.uy = sin(own);
    if (triangle === null) {
        out.count = 0;
        out.halfLength = m.spec.length * 0.5;
        out.halfWidth = m.spec.width * 0.5;
        out.radius = sqrt(out.halfLength * out.halfLength + out.halfWidth * out.halfWidth);
        return;
    }
    // The corners are written about the module's own centre, which is where its
    // position puts it, so the pose turns them and the centre carries them.
    out.count = triangle.length / 2;
    let furthest = 0;
    for (let i = 0; i < triangle.length; i += 2) {
        const x = triangle[i]!;
        const y = triangle[i + 1]!;
        out.corners[i] = out.x + x * out.ux - y * out.uy;
        out.corners[i + 1] = out.y + x * out.uy + y * out.ux;
        furthest = max(furthest, sqrt(x * x + y * y));
    }
    out.halfLength = 0;
    out.halfWidth = 0;
    out.radius = furthest;
}

/**
 * Every module of a hull, in the world.
 *
 * Built once per hull per pair rather than once per module pair: the boxes
 * cost two of our own sines apiece, and a thirteen-module ship against another
 * is a hundred and sixty-nine pairs that would otherwise rebuild them.
 */
function boxesOf(design: ShipDesign, bx: number, by: number, angle: number, out: Box[]): void {
    for (let m = 0; m < design.modules.length; m++) {
        if (out.length <= m) {
            out.push({
                x: 0,
                y: 0,
                ux: 1,
                uy: 0,
                halfLength: 0,
                halfWidth: 0,
                radius: 0,
                corners: new Float64Array(MOST_CORNERS * 2),
                count: 0,
                round: false,
                seams: 0,
                block: false,
                arms: false,
            });
        }
        boxOf(design, m, bx, by, angle, out[m]!);
    }
}

/**
 * What of each hull mount stands out of its block, as it is drawn: a gun's
 * barrels where they point now, a beam's lenses on their discs and stalks;
 * and a claw's arms, as the box they reach over.
 * Module `m`'s are `boxes[first[m]]` up to `boxes[first[m + 1]]`.
 */
interface Parts {
    boxes: Box[];
    first: Int32Array;
}

function partAt(out: Parts, k: number): Box {
    if (out.boxes.length <= k) out.boxes.push(blankBox());
    const box = out.boxes[k]!;
    box.count = 0;
    box.round = false;
    box.seams = 0;
    box.block = false;
    box.arms = false;
    return box;
}

function boxPart(box: Box, x: number, y: number, ux: number, uy: number, halfLength: number, halfWidth: number): void {
    box.x = x;
    box.y = y;
    box.ux = ux;
    box.uy = uy;
    box.halfLength = halfLength;
    box.halfWidth = halfWidth;
    box.radius = sqrt(halfLength * halfLength + halfWidth * halfWidth);
}

/** A disc of a hull mount's block, `radius` round `(x, y)`. */
function discPart(disc: Box, x: number, y: number, radius: number): void {
    disc.x = x;
    disc.y = y;
    disc.radius = radius;
    disc.round = true;
    disc.halfLength = 0;
    disc.halfWidth = 0;
    disc.block = true;
}

/**
 * Cut each hull mount of a hull's `boxes` back to its block, and put what
 * stands out of it into `out`. A gun's barrels point where `hulls` says
 * they do, or at rest where it cannot say.
 */
function partsOf(design: ShipDesign, body: number, angle: number, hulls: HullDesigns | null, boxes: Box[], out: Parts): void {
    const n = design.modules.length;
    if (out.first.length <= n) out.first = new Int32Array(2 * (n + 1));
    let k = 0;
    for (let m = 0; m < n; m++) {
        out.first[m] = k;
        const spec = design.modules[m]!.spec;
        if (spec.kind === "fighterBay" && boxes[m]!.count === 0) {
            k = bayDoorParts(spec, boxes[m]!, hulls === null ? 0 : (hulls.bayDoor?.(body, m) ?? 0), out, k);
            bayWalls(spec, boxes[m]!, out, k);
            k += 2;
            continue;
        }
        if (spec.kind === "claw") {
            const block = boxes[m]!;
            const half = clawReach(spec) * 0.5;
            if (hulls?.armsGone?.(body, m) !== true) {
                const arms = partAt(out, k++);
                const front = block.halfLength - half;
                boxPart(arms, block.x + block.ux * front, block.y + block.uy * front, block.ux, block.uy, half, block.halfWidth);
                arms.arms = true;
            }
            block.x -= block.ux * half;
            block.y -= block.uy * half;
            block.halfLength -= half;
            block.radius = sqrt(block.halfLength * block.halfLength + block.halfWidth * block.halfWidth);
            continue;
        }
        if (!isHullMount(spec.kind)) continue;
        const mount = mountGeometryOf(spec);
        const block = boxes[m]!;
        const ux = block.ux;
        const uy = block.uy;
        const mx = block.x + ux * mount.trains;
        const my = block.y + uy * mount.trains;
        const back = mount.reach * 0.5;
        const cx = block.x;
        const cy = block.y;
        block.x -= ux * back;
        block.y -= uy * back;
        block.halfLength = mount.blockLength * 0.5;
        block.radius = sqrt(block.halfLength * block.halfLength + block.halfWidth * block.halfWidth);
        // A pillbox's cap, a half ellipse out of the block's face, as its corners.
        if (mount.cap > 0) {
            const cap = partAt(out, k++);
            const fx = cx + ux * mount.pivot;
            const fy = cy + uy * mount.pivot;
            const corners = mount.capCorners;
            let furthest = 0;
            for (let i = 0; i < corners.length; i += 2) {
                const along = corners[i]!;
                const across = corners[i + 1]!;
                cap.corners[i] = fx + along * ux - across * uy;
                cap.corners[i + 1] = fy + along * uy + across * ux;
                furthest = max(furthest, sqrt(along * along + across * across));
            }
            cap.x = fx;
            cap.y = fy;
            cap.ux = ux;
            cap.uy = uy;
            cap.halfLength = 0;
            cap.halfWidth = 0;
            cap.count = corners.length / 2;
            cap.radius = furthest;
            cap.block = true;
        }
        // A platform: as wide as the block out to its turret, and round in front of it.
        if (mount.platform > 0) {
            const half = mount.standoff * 0.5;
            const deck = partAt(out, k++);
            boxPart(deck, cx + ux * (mount.pivot + half), cy + uy * (mount.pivot + half), ux, uy, half, block.halfWidth);
            deck.block = true;
            discPart(partAt(out, k++), mx, my, mount.platform);
        }
        const count = mount.outlets;
        const spacing = mount.outletSpacing;
        if (isHullBeam(spec.kind)) {
            const disc = lensDiscRadius(mount);
            const stalk = (mount.trains - mount.pivot) * 0.5;
            for (let o = 0; o < count; o++) {
                const lat = count > 1 ? (o - (count - 1) * 0.5) * spacing : 0;
                const cx = mx - uy * lat;
                const cy = my + ux * lat;
                const lens = partAt(out, k++);
                lens.x = cx;
                lens.y = cy;
                lens.radius = disc;
                lens.round = true;
                lens.halfLength = 0;
                lens.halfWidth = 0;
                boxPart(partAt(out, k++), cx - ux * stalk, cy - uy * stalk, ux, uy, stalk, mount.outletWidth * BEAM_STALK_WIDTH * 0.5);
            }
            continue;
        }
        let dx = ux;
        let dy = uy;
        let turret = -1;
        for (let t = 0; t < design.turrets.length && turret < 0; t++) if (design.turrets[t]!.module === m) turret = t;
        const bearing = turret < 0 || hulls === null ? NaN : (hulls.mountBearing?.(body, turret) ?? NaN);
        if (bearing === bearing) {
            dx = cos(angle + bearing);
            dy = sin(angle + bearing);
        }
        // Rails that end at the block stand out of it not at all.
        if (!(mount.barrelLength > 0)) continue;
        const half = mount.barrelLength * 0.5;
        for (let o = 0; o < count; o++) {
            const lat = count > 1 ? (o - (count - 1) * 0.5) * spacing : 0;
            boxPart(partAt(out, k++), mx + dx * half - dy * lat, my + dy * half + dx * lat, dx, dy, half, mount.outletWidth * 0.5);
        }
    }
    out.first[n] = k;
}

/**
 * A fighter bay as its three walls, so what flies in through its door meets
 * only them: its block narrowed to the back wall, and a side wall at each of
 * `out.boxes[k]` and `[k + 1]`.
 */
function bayWalls(spec: ModuleSpec, block: Box, out: Parts, k: number): void {
    const half = bayWall(spec) * 0.5;
    const ux = block.ux;
    const uy = block.uy;
    const across = block.halfWidth - half;
    for (let side = -1; side <= 1; side += 2) {
        const wall = partAt(out, k++);
        boxPart(wall, block.x - uy * across * side, block.y + ux * across * side, ux, uy, block.halfLength, half);
        wall.block = true;
    }
    const back = block.halfLength - half;
    block.x -= ux * back;
    block.y -= uy * back;
    block.halfLength = half;
    block.radius = sqrt(half * half + block.halfWidth * block.halfWidth);
}

/**
 * A fighter bay's door as parts of `out` from `k`, across the front of its
 * block, `open` of the way open (`bayDoorLeaves`): one panel when shut, else
 * its four leaves. Says where the next part goes.
 */
function bayDoorParts(spec: ModuleSpec, block: Box, open: number, out: Parts, k: number): number {
    const door = bayDoor(spec);
    const ux = block.ux;
    const uy = block.uy;
    const front = block.halfLength - door * 0.5;
    if (!(open > 0)) {
        const panel = partAt(out, k++);
        boxPart(panel, block.x + ux * front, block.y + uy * front, ux, uy, door * 0.5, block.halfWidth - bayWall(spec));
        panel.block = true;
        return k;
    }
    const leaves = bayDoorLeaves(spec, open, LEAVES);
    for (let leaf = 0; leaf < 4; leaf++) {
        const along = leaves[leaf * 4]!;
        const across = leaves[leaf * 4 + 1]!;
        const dx = leaves[leaf * 4 + 2]!;
        const dy = leaves[leaf * 4 + 3]!;
        const part = partAt(out, k++);
        boxPart(
            part,
            block.x + ux * along - uy * across,
            block.y + uy * along + ux * across,
            ux * dx - uy * dy,
            uy * dx + ux * dy,
            leaves[16]! * 0.5,
            door * 0.5,
        );
        part.block = true;
    }
    return k;
}

const LEAVES = new Float64Array(17);

/** How near two corners must be to be the same corner of a seam, metres: far more than rounding. */
const SEAM_SLACK = 1e-3;

/**
 * Mark each edge of a hull's outlines that another of its outlines shares,
 * corner for corner: a seam inside the hull rather than a face of it. An
 * asteroid's wedges meet along seams running in to its middle, and a module
 * pushed out of one wedge across one is only pushed into the next.
 */
function markSeams(boxes: Box[], count: number): void {
    for (let m = 0; m < count; m++) {
        const a = boxes[m]!;
        for (let i = 0; i < a.count; i++) {
            const ax = a.corners[i * 2]!;
            const ay = a.corners[i * 2 + 1]!;
            const k = ((i + 1) % a.count) * 2;
            const bx = a.corners[k]!;
            const by = a.corners[k + 1]!;
            for (let n = 0; n < count && (a.seams & (1 << i)) === 0; n++) {
                const o = boxes[n]!;
                if (n === m) continue;
                for (let j = 0; j < o.count; j++) {
                    const px = o.corners[j * 2]!;
                    const py = o.corners[j * 2 + 1]!;
                    const l = ((j + 1) % o.count) * 2;
                    const qx = o.corners[l]!;
                    const qy = o.corners[l + 1]!;
                    // The same two corners, either way round.
                    if ((near(px, py, ax, ay) && near(qx, qy, bx, by)) || (near(px, py, bx, by) && near(qx, qy, ax, ay))) {
                        a.seams |= 1 << i;
                        break;
                    }
                }
            }
        }
    }
}

function near(x0: number, y0: number, x1: number, y1: number): boolean {
    return abs(x0 - x1) < SEAM_SLACK && abs(y0 - y1) < SEAM_SLACK;
}

/**
 * Whether a module leaving outline `box` going `dx`, `dy` leaves it across a
 * seam: the edge it would leave by, the one facing most that way, is shared.
 */
function leavesBySeam(box: Box, dx: number, dy: number): boolean {
    if (box.seams === 0) return false;
    let most = -Infinity;
    let edge = 0;
    for (let i = 0; i < box.count; i++) {
        const k = ((i + 1) % box.count) * 2;
        const ex = box.corners[k]! - box.corners[i * 2]!;
        const ey = box.corners[k + 1]! - box.corners[i * 2 + 1]!;
        const span = sqrt(ex * ex + ey * ey);
        if (!(span > 0)) continue;
        // Outward whichever way the corners wind: away from the middle.
        const mx = (box.corners[k]! + box.corners[i * 2]!) * 0.5 - box.x;
        const my = (box.corners[k + 1]! + box.corners[i * 2 + 1]!) * 0.5 - box.y;
        const out = ey * mx - ex * my >= 0 ? 1 : -1;
        const facing = (out * (ey * dx - ex * dy)) / span;
        if (facing > most) {
            most = facing;
            edge = i;
        }
    }
    return (box.seams & (1 << edge)) !== 0;
}

/** How far a box reaches along an axis from its centre. */
function reach(box: Box, ax: number, ay: number): number {
    // The across axis is the along axis turned a quarter turn: (-uy, ux).
    return abs(box.halfLength * (box.ux * ax + box.uy * ay)) + abs(box.halfWidth * (-box.uy * ax + box.ux * ay));
}

/**
 * The nearest and furthest an outline reaches along an axis, written into
 * `span` as absolute projections rather than as a reach from a centre.
 *
 * A box reaches the same distance either way from its middle, so a half extent
 * says everything about it; a triangle does not, and asking it for one would
 * put its centroid halfway between its corners' projections and leave contacts
 * resolving against a shape the ship has not got.
 */
function project(box: Box, ax: number, ay: number, span: { lo: number; hi: number }): void {
    if (box.count === 0) {
        const centre = box.x * ax + box.y * ay;
        const half = reach(box, ax, ay);
        span.lo = centre - half;
        span.hi = centre + half;
        return;
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < box.count * 2; i += 2) {
        const p = box.corners[i]! * ax + box.corners[i + 1]! * ay;
        lo = min(lo, p);
        hi = max(hi, p);
    }
    span.lo = lo;
    span.hi = hi;
}

/** The separating axes an outline contributes, written into `out`. */
function axesOf(box: Box, out: Float64Array, at: number): number {
    if (box.count === 0) {
        out[at] = box.ux;
        out[at + 1] = box.uy;
        out[at + 2] = -box.uy;
        out[at + 3] = box.ux;
        return 2;
    }
    for (let i = 0; i < box.count; i++) {
        const a = i * 2;
        const b = ((i + 1) % box.count) * 2;
        const ex = box.corners[b]! - box.corners[a]!;
        const ey = box.corners[b + 1]! - box.corners[a + 1]!;
        const span = sqrt(ex * ex + ey * ey);
        out[at + i * 2] = span > 0 ? ey / span : 1;
        out[at + i * 2 + 1] = span > 0 ? -ex / span : 0;
    }
    return box.count;
}

/**
 * The middle of the region two overlapping boxes share, written into `point`.
 *
 * The middle rather than the deepest corner, which is the difference between a
 * hull that shoves and a hull that spins: two boxes meeting face to face share
 * a strip of face, and the force acts through the middle of it. Taking a
 * corner instead invents a lever arm, and two ships meeting squarely nose to
 * nose would come apart tumbling.
 *
 * Measured along the contact normal and across it, which are orthogonal, so
 * the two midpoints are the point.
 */
function contactPoint(a: Box, b: Box, nx: number, ny: number): void {
    const tx = -ny;
    const ty = nx;

    // Across the normal: the strip both outlines cover.
    project(a, tx, ty, spanA);
    project(b, tx, ty, spanB);
    const across = (max(spanA.lo, spanB.lo) + min(spanA.hi, spanB.hi)) * 0.5;

    // Along it: between the face of one and the face of the other.
    project(a, nx, ny, spanA);
    project(b, nx, ny, spanB);
    const depth = (spanA.hi + spanB.lo) * 0.5;

    point.x = nx * depth + tx * across;
    point.y = ny * depth + ty * across;
}

/** Scratch, so finding contacts allocates nothing after the first few steps. */
const boxesA: Box[] = [];
const boxesB: Box[] = [];
const blankBox = (): Box => ({
    x: 0,
    y: 0,
    ux: 1,
    uy: 0,
    halfLength: 0,
    halfWidth: 0,
    radius: 0,
    corners: new Float64Array(MOST_CORNERS * 2),
    count: 0,
    round: false,
    seams: 0,
    block: false,
    arms: false,
});
const partsA: Parts = { boxes: [], first: new Int32Array(64) };
const partsB: Parts = { boxes: [], first: new Int32Array(64) };
/** A turret's dome on either hull of a pair, where they meet above the deck alone. */
const domeA = blankBox();
const domeB = blankBox();
/** The bodies that have hulls this step, and what they are built from. */
const solid: number[] = [];
const solidDesigns: ShipDesign[] = [];
/** The body each is parked on (`HullDesigns.carrierOf`), or -1. */
const solidCarriers: number[] = [];
/**
 * The layers each hull's modules are in: a fighter's all in whatever it
 * occupies, an ordinary ship's each its own (`OWN_LAYERS`). So a fighter
 * skimming a deck overflies thin hull and meets what stands above it.
 */
const solidLayers: number[] = [];
/**
 * How many of the `solid` arrays' entries are this step's. Written by index
 * past it rather than emptied and pushed to, which would drop and regrow their
 * storage every step.
 */
let solidCount = 0;
const point = { x: 0, y: 0 };

/**
 * The sweep: each solid body's left edge, the bodies in order of it, and the
 * pairs whose spans across x meet, as `a * count + b` in solid order. Grown,
 * never shrunk, so a step allocates nothing.
 */
let sweepLeft = new Float64Array(64);
let sweepRight = new Float64Array(64);
let sweepOrder = new Int32Array(64);
let candidates = new Int32Array(256);
/**
 * The least two modules must move across each other in a step to be swept,
 * metres: 15 m/s at 60 steps a second. Slower is landing, grinding or sinking
 * into rock, which may be deep by design, and nothing that slow gets through a
 * hull.
 */
const SWEEP_FLOOR = 0.25;
/** Slack on the sweep, metres: far more than rounding, so it only ever lets extra pairs through. */
const SWEEP_SLACK = 1e-3;
const axes = new Float64Array(MOST_CORNERS * 2 * 2);
const spanA = { lo: 0, hi: 0 };
const spanB = { lo: 0, hi: 0 };

/**
 * The shallowest way to push two boxes apart, or nothing if they are clear.
 *
 * Separating-axis test over the four face normals, which is all a pair of
 * rectangles has. Returns the overlap along the best axis, with the axis
 * written into `axes[0..1]` pointing from A towards B.
 */
function overlap(a: Box, b: Box): number {
    if (a.round || b.round) return roundOverlap(a, b);
    const used = axesOf(a, axes, 0) * 2;
    const count = used + axesOf(b, axes, used) * 2;

    const dx = b.x - a.x;
    const dy = b.y - a.y;

    let best = Infinity;
    let bestX = 0;
    let bestY = 0;
    // The shallowest way out that does not cross a seam, which is the one taken
    // where there is one: pushed out across a seam is pushed into the next module.
    let face = Infinity;
    let faceX = 0;
    let faceY = 0;
    const seams = a.seams !== 0 || b.seams !== 0;
    // Two boxes are measured as half extents from their centres, which is the
    // same answer as the projections below and a handful of multiplications
    // cheaper — and it is the pair nearly every contact in a battle is.
    const boxes = a.count === 0 && b.count === 0;
    for (let k = 0; k < count; k += 2) {
        const ax = axes[k]!;
        const ay = axes[k + 1]!;
        let gap: number;
        // Always from A towards B, so the impulse has a side to push from.
        let forward: boolean;
        if (boxes) {
            gap = reach(a, ax, ay) + reach(b, ax, ay) - abs(dx * ax + dy * ay);
            forward = dx * ax + dy * ay >= 0;
        } else {
            project(a, ax, ay, spanA);
            project(b, ax, ay, spanB);
            // How far to push B either way to clear A, not the length they share:
            // that is only the inner one's own width when one is inside the other.
            const ahead = spanA.hi - spanB.lo;
            const behind = spanB.hi - spanA.lo;
            forward = ahead <= behind;
            gap = forward ? ahead : behind;
        }
        // A single axis with daylight along it is a proof of separation.
        if (gap <= 0) return 0;
        const nx = forward ? ax : -ax;
        const ny = forward ? ay : -ay;
        if (gap < best) {
            best = gap;
            bestX = nx;
            bestY = ny;
        }
        // A leaves B back along the normal, and B leaves A on along it.
        if (seams && gap < face && !leavesBySeam(b, -nx, -ny) && !leavesBySeam(a, nx, ny)) {
            face = gap;
            faceX = nx;
            faceY = ny;
        }
    }
    if (face < Infinity) {
        axes[0] = faceX;
        axes[1] = faceY;
        return face;
    }
    axes[0] = bestX;
    axes[1] = bestY;
    return best;
}

/** How far `box` reaches along an axis, either way from the origin, into `out`. */
function reachAlong(box: Box, ax: number, ay: number, out: { lo: number; hi: number }): void {
    if (!box.round) return project(box, ax, ay, out);
    const at = box.x * ax + box.y * ay;
    out.lo = at - box.radius;
    out.hi = at + box.radius;
}

/**
 * `overlap` of a pair one of which is a claw's arms, `vx`, `vy` how `b` is
 * moving against `a` there. What came in from the arms' open end is measured
 * along them: they go in deeper than the shallowest way out, which may be
 * sideways and would turn the claw aside. What came in across them is
 * measured across, however little of it is past their points.
 */
function armsOverlap(a: Box, b: Box, vx: number, vy: number): number {
    const depth = overlap(a, b);
    if (!(depth > 0)) return 0;
    const claw = a.arms ? a : b;
    const other = a.arms ? b : a;
    const way = a.arms ? 1 : -1;
    reachAlong(other, claw.ux, claw.uy, spanB);
    const from = spanB.lo - (claw.x * claw.ux + claw.y * claw.uy);
    // How the other is moving against the claw: onto its block, and across it.
    const onto = -way * (vx * claw.ux + vy * claw.uy);
    const across = way * (vy * claw.ux - vx * claw.uy);
    const speed = abs(across);
    const resting = speed <= CLAW_STILL && onto <= CLAW_STILL;
    reachAlong(other, -claw.uy, claw.ux, spanB);
    const middle = claw.y * claw.ux - claw.x * claw.uy;
    const below = spanB.hi - middle + claw.halfWidth;
    const above = middle + claw.halfWidth - spanB.lo;
    // The side it came in by, or at rest the side it is nearer.
    const side = resting ? (below < above ? 1 : -1) : across > 0 ? 1 : -1;
    const entered = side > 0 ? below : above;
    const along = claw.halfLength - from;
    // Back the way it came, or at rest the shorter way, does it leave across them before it leaves their points?
    if (resting ? entered < along : entered * max(onto, 0) < along * speed) {
        axes[0] = way * side * claw.uy;
        axes[1] = -way * side * claw.ux;
        return min(depth, entered);
    }
    if (way * (axes[0]! * claw.ux + axes[1]! * claw.uy) >= CLAW_ALIGN) return depth;
    // Beside them, or reaching back past where they start.
    if (from < -claw.halfLength) return depth;
    axes[0] = way * claw.ux;
    axes[1] = way * claw.uy;
    return along;
}

/** A module's dome, into `out`: a circle at the centre of the box it stands on. */
function domeOf(block: Box, spec: ModuleSpec, out: Box): Box {
    out.x = block.x;
    out.y = block.y;
    out.radius = domeRadius(spec);
    out.round = true;
    out.count = 0;
    out.halfLength = 0;
    out.halfWidth = 0;
    return out;
}

/**
 * `overlap` where either is a circle, the contact point into `point`: the
 * nearest point of the other's outline to the circle's centre, or of the face
 * it is nearest leaving by, where its centre is inside.
 */
function roundOverlap(a: Box, b: Box): number {
    if (a.round && b.round) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = sqrt(dx * dx + dy * dy);
        const gap = a.radius + b.radius - d;
        if (!(gap > 0)) return 0;
        const nx = d > 0 ? dx / d : 1;
        const ny = d > 0 ? dy / d : 0;
        axes[0] = nx;
        axes[1] = ny;
        point.x = a.x + nx * (a.radius - gap * 0.5);
        point.y = a.y + ny * (a.radius - gap * 0.5);
        return gap;
    }
    const flip = b.round;
    const gap = flip ? circleAgainst(b, a) : circleAgainst(a, b);
    // Always from A towards B, and the circle's test gives it from the circle.
    if (flip) {
        axes[0] = -axes[0]!;
        axes[1] = -axes[1]!;
    }
    return gap;
}

/** How deep circle `c` is into outline `o`, the normal from the circle into `axes[0..1]` and the contact into `point`. */
function circleAgainst(c: Box, o: Box): number {
    const r = c.radius;
    if (o.count === 0) {
        // In the box's own frame, where it is axis-aligned.
        const rx = c.x - o.x;
        const ry = c.y - o.y;
        const lx = rx * o.ux + ry * o.uy;
        const ly = -rx * o.uy + ry * o.ux;
        const hl = o.halfLength;
        const hw = o.halfWidth;
        let qx = lx < -hl ? -hl : lx > hl ? hl : lx;
        let qy = ly < -hw ? -hw : ly > hw ? hw : ly;
        let gap: number;
        let nx: number;
        let ny: number;
        if (qx !== lx || qy !== ly) {
            const dx = qx - lx;
            const dy = qy - ly;
            const d = sqrt(dx * dx + dy * dy);
            gap = r - d;
            if (!(gap > 0)) return 0;
            nx = dx / d;
            ny = dy / d;
        } else if (hl - abs(lx) < hw - abs(ly)) {
            // Inside: out by the nearer face, the box pushed the other way.
            const side = lx < 0 ? -1 : 1;
            gap = r + hl - abs(lx);
            nx = -side;
            ny = 0;
            qx = side * hl;
        } else {
            const side = ly < 0 ? -1 : 1;
            gap = r + hw - abs(ly);
            nx = 0;
            ny = -side;
            qy = side * hw;
        }
        axes[0] = nx * o.ux - ny * o.uy;
        axes[1] = nx * o.uy + ny * o.ux;
        point.x = o.x + qx * o.ux - qy * o.uy;
        point.y = o.y + qx * o.uy + qy * o.ux;
        return gap;
    }
    // A convex polygon, wound anticlockwise: outside, its nearest point; inside,
    // out by the edge it is nearest.
    let inside = true;
    let shallowest = -Infinity;
    let best = Infinity;
    let bestX = 0;
    let bestY = 0;
    let faceX = 0;
    let faceY = 0;
    for (let i = 0; i < o.count; i++) {
        const ax = o.corners[i * 2]!;
        const ay = o.corners[i * 2 + 1]!;
        const k = ((i + 1) % o.count) * 2;
        const ex = o.corners[k]! - ax;
        const ey = o.corners[k + 1]! - ay;
        const span = sqrt(ex * ex + ey * ey);
        if (!(span > 0)) continue;
        const outside = ((c.x - ax) * ey - (c.y - ay) * ex) / span;
        if (outside > 0) inside = false;
        if (outside > shallowest) {
            shallowest = outside;
            faceX = ey / span;
            faceY = -ex / span;
        }
        const t = max(0, min(1, ((c.x - ax) * ex + (c.y - ay) * ey) / (span * span)));
        const qx = ax + ex * t;
        const qy = ay + ey * t;
        const d2 = (qx - c.x) * (qx - c.x) + (qy - c.y) * (qy - c.y);
        if (d2 < best) {
            best = d2;
            bestX = qx;
            bestY = qy;
        }
    }
    if (inside) {
        axes[0] = -faceX;
        axes[1] = -faceY;
        point.x = c.x - faceX * shallowest;
        point.y = c.y - faceY * shallowest;
        return r - shallowest;
    }
    const d = sqrt(best);
    const gap = r - d;
    if (!(gap > 0)) return 0;
    axes[0] = (bestX - c.x) / d;
    axes[1] = (bestY - c.y) / d;
    point.x = bestX;
    point.y = bestY;
    return gap;
}

/**
 * Find every pair of hulls that are overlapping: one contact per pair, and
 * another where a claw's arms are in the other hull, since they give and what
 * else has met does not.
 *
 * **Each body against its neighbours along x** (`sweep`), per §4, then the
 * bounding circles, taken in body order whatever the sort did, so the
 * contacts come out in the order every pair against every other gave them.
 *
 * One contact per pair — the deepest module meeting the deepest module — which
 * is the approximation this makes. A manifold of two points would hold two
 * hulls flat against each other; nothing in space presses them together for
 * long enough to need it.
 *
 * **Given the step `dt`, a pair moving fast across each other is swept**: two
 * modules that close by more than half the thinner one in a step, and by more
 * than `SWEEP_FLOOR`, are tested along the way rather than only where they
 * ended, since past halfway the shallowest way out is the far side, and past
 * both they never overlap at all. Where that has happened — the pair not found, found coming apart while
 * it was closing, or found past halfway and pushed out well off the way it
 * came — the first touch along the way is the contact, and `Contacts.rewindX`
 * and `rewindY` say how far to take the pair back to it. Otherwise where they
 * ended stands, as for any other pair.
 */
export function findContacts(bodies: Bodies, hulls: HullDesigns, out: Contacts, dt = 0): void {
    out.clear();

    // The hulls, once. Asking which body has which design inside the pair loop
    // would ask it forty-five thousand times a step in a three-hundred-ship
    // action, and the answer cannot change while the loop runs.
    solidCount = 0;
    for (let i = 0; i < bodies.highWater; i++) {
        if (bodies.alive[i] === 0 || bodies.ghost[i] === 1) continue;
        const design = hulls.designOf(i);
        if (design === null) continue;
        solid[solidCount] = i;
        solidCarriers[solidCount] = hulls.carrierOf?.(i) ?? -1;
        solidDesigns[solidCount] = design;
        solidLayers[solidCount] = hulls.layersOf?.(i) ?? OWN_LAYERS;
        solidCount++;
    }

    const pairs = sweep(bodies, dt);
    let a = -1;
    // Built on the first pair that gets past the circles, and not at all for a
    // ship nothing is near — which is most of them, most of the time.
    let builtA = false;
    for (let k = 0; k < pairs; k++) {
        const pair = candidates[k]!;
        const b = pair % solidCount;
        if ((pair - b) / solidCount !== a) {
            a = (pair - b) / solidCount;
            builtA = false;
        }
        const i = solid[a]!;
        const designA = solidDesigns[a]!;
        const j = solid[b]!;
        const designB = solidDesigns[b]!;
        const layersA = solidLayers[a]!;
        const layersB = solidLayers[b]!;
        if ((reachOf(layersA) & reachOf(layersB)) === 0) continue;
        // A fighter parked on a pad never meets its carrier, nor what else is parked on it.
        const carrierA = solidCarriers[a]!;
        const carrierB = solidCarriers[b]!;
        if (carrierA === j || carrierB === i || (carrierA >= 0 && carrierA === carrierB)) continue;

        // Could they have met at all? Bounding circles, as the broad phase,
        // anywhere along how far `j` moved against `i` this step.
        const dx = bodies.x[j]! - bodies.x[i]!;
        const dy = bodies.y[j]! - bodies.y[i]!;
        const reach = bodies.radius[i]! + bodies.radius[j]!;
        const moveX = (bodies.vx[j]! - bodies.vx[i]!) * dt;
        const moveY = (bodies.vy[j]! - bodies.vy[i]!) * dt;
        const move = sqrt(moveX * moveX + moveY * moveY);
        if (!closestApproach(dx, dy, moveX, moveY, reach)) continue;

        if (!builtA) {
            boxesOf(designA, bodies.x[i]!, bodies.y[i]!, bodies.angle[i]!, boxesA);
            markSeams(boxesA, designA.modules.length);
            partsOf(designA, i, bodies.angle[i]!, hulls, boxesA, partsA);
            builtA = true;
        }
        boxesOf(designB, bodies.x[j]!, bodies.y[j]!, bodies.angle[j]!, boxesB);
        markSeams(boxesB, designB.modules.length);
        partsOf(designB, j, bodies.angle[j]!, hulls, boxesB, partsB);

        found.depth = 0;
        gripped.depth = 0;
        met.when = 1;

        for (let ma = 0; ma < designA.modules.length; ma++) {
            const inA = moduleLayers(designA.modules[ma]!, layersA);
            for (let mb = 0; mb < designB.modules.length; mb++) {
                const shared = inA & moduleLayers(designB.modules[mb]!, layersB);
                if (shared === 0) continue;
                let blockA = boxesA[ma]!;
                let blockB = boxesB[mb]!;
                // Met above the deck alone, a turret is its dome rather than its block.
                if ((shared & HULL_LAYER) === 0) {
                    const specA = designA.modules[ma]!.spec;
                    const specB = designB.modules[mb]!.spec;
                    if (isDomed(specA.kind)) blockA = domeOf(blockA, specA, domeA);
                    if (isDomed(specB.kind)) blockB = domeOf(blockB, specB, domeB);
                }
                // The block, then each part standing out of it.
                const firstA = partsA.first[ma]!;
                const firstB = partsB.first[mb]!;
                for (let pa = firstA - 1; pa < partsA.first[ma + 1]!; pa++) {
                    const boxA = pa < firstA ? blockA : partsA.boxes[pa]!;
                    for (let pb = firstB - 1; pb < partsB.first[mb + 1]!; pb++) {
                        const boxB = pb < firstB ? blockB : partsB.boxes[pb]!;
                        // Corner circles first: most module pairs on two hulls that are
                        // touching somewhere are nowhere near each other.
                        const corners = boxA.radius + boxB.radius;
                        if (!closestApproach(boxB.x - boxA.x, boxB.y - boxA.y, moveX, moveY, corners)) continue;

                        // A claw's arms give, so never stand in for what has met hard, and are never swept.
                        if (boxA.arms || boxB.arms) {
                            const arms = (boxA.arms ? OUTLET_A | ARMS_A : 0) | (boxB.arms ? OUTLET_B | ARMS_B : 0);
                            const outletA = pa < firstA || boxA.block ? 0 : OUTLET_A;
                            const outletB = pb < firstB || boxB.block ? 0 : OUTLET_B;
                            // How `j` moves against `i` at the arms, their turning included.
                            const at = boxA.arms ? boxA : boxB;
                            const wa = bodies.angularVel[i]!;
                            const wb = bodies.angularVel[j]!;
                            const vx = bodies.vx[j]! - wb * (at.y - bodies.y[j]!) - bodies.vx[i]! + wa * (at.y - bodies.y[i]!);
                            const vy = bodies.vy[j]! + wb * (at.x - bodies.x[j]!) - bodies.vy[i]! - wa * (at.x - bodies.x[i]!);
                            consider(gripped, armsOverlap(boxA, boxB, vx, vy), boxA, boxB, ma, mb, arms | outletA | outletB);
                            continue;
                        }
                        const outlet = (pa < firstA || boxA.block ? 0 : OUTLET_A) | (pb < firstB || boxB.block ? 0 : OUTLET_B);
                        const half = 0.5 * min(thinOf(boxA), thinOf(boxB));
                        if (consider(found, overlap(boxA, boxB), boxA, boxB, ma, mb, outlet)) found.half = half;
                        // Slow enough that where they ended says which way they met; or one
                        // has no thickness, which nothing passes through.
                        if (!(half > 0) || !(move > half) || !(move > SWEEP_FLOOR)) continue;
                        // Already touching as the step began: met before it.
                        shifted(boxB, -moveX, -moveY, sweptB);
                        if (overlap(boxA, sweptB) > 0) continue;
                        // In strides of half the thinner, so the first overlap is a shallow one.
                        const strides = ceil(move / half);
                        for (let k = 1; k <= strides; k++) {
                            const when = k / strides;
                            if (!(when < met.when)) break;
                            const back = 1 - when;
                            shifted(boxB, -moveX * back, -moveY * back, sweptB);
                            const depth = overlap(boxA, sweptB);
                            if (depth > 0) {
                                met.depth = 0;
                                consider(met, depth, boxA, sweptB, ma, mb, outlet);
                                met.when = when;
                                break;
                            }
                        }
                    }
                }
            }
        }

        // Where they ended says which way they met unless it misses them, has them
        // coming apart while they were closing, or is past halfway through what it
        // found and pushing them out more than 60° off the way they came: then the
        // first touch along the way.
        const along = found.nx * moveX + found.ny * moveY;
        const wrong = !(found.depth > 0) || along >= 0 || (found.depth >= found.half && along > -0.5 * move);
        const swept = met.when < 1 && wrong;
        const contact = swept ? met : found;
        if (contact.depth > 0) {
            out.push(i, j, contact.x, contact.y, contact.nx, contact.ny, contact.depth, contact.moduleA, contact.moduleB);
            out.outlet[out.count - 1] = contact.outlet;
            if (swept) {
                out.rewindX[out.count - 1] = moveX * (1 - met.when);
                out.rewindY[out.count - 1] = moveY * (1 - met.when);
            }
        }
        if (gripped.depth > 0) {
            const arms = gripped;
            out.push(i, j, arms.x, arms.y, arms.nx, arms.ny, arms.depth, arms.moduleA, arms.moduleB);
            out.outlet[out.count - 1] = arms.outlet;
        }
    }
}

/** The best contact a pair of hulls has offered so far, and when along the step they met there. */
interface Found {
    depth: number;
    x: number;
    y: number;
    nx: number;
    ny: number;
    moduleA: number;
    moduleB: number;
    outlet: number;
    when: number;
    /** Half the thinner of the two modules that met there: past that, the shallowest way out is the far side. */
    half: number;
}

const blankFound = (): Found => ({ depth: 0, x: 0, y: 0, nx: 0, ny: 0, moduleA: -1, moduleB: -1, outlet: 0, when: 1, half: 0 });
/** The deepest overlap where the hulls ended the step. */
const found = blankFound();
/** The deepest a claw's arms are in the other hull. */
const gripped = blankFound();
/** The earliest a fast pair touched partway through it. */
const met = blankFound();
const sweptB = blankBox();

/** Keep `depth`, the overlap `overlap` just found between `a` and `b`, in `into` if it is deeper than what is there, and say whether it was. */
function consider(into: Found, depth: number, a: Box, b: Box, moduleA: number, moduleB: number, outlet: number): boolean {
    if (!(depth > into.depth)) return false;
    const nx = axes[0]!;
    const ny = axes[1]!;
    // A circle's contact is found with its overlap.
    if (!a.round && !b.round) contactPoint(a, b, nx, ny);
    into.depth = depth;
    into.nx = nx;
    into.ny = ny;
    into.x = point.x;
    into.y = point.y;
    into.moduleA = moduleA;
    into.moduleB = moduleB;
    into.outlet = outlet;
    return true;
}

/** Whether a point at `x`, `y` that got there by moving `moveX`, `moveY` came within `reach` of the origin on the way. */
function closestApproach(x: number, y: number, moveX: number, moveY: number, reach: number): boolean {
    const length = moveX * moveX + moveY * moveY;
    // From where it started, back along the move, to the nearest point of it.
    let along = length > 0 ? (x * moveX + y * moveY) / length : 0;
    along = max(0, min(1, along));
    const cx = x - moveX * along;
    const cy = y - moveY * along;
    return cx * cx + cy * cy <= reach * reach;
}

/** The narrowest an outline is across any direction, metres. */
function thinOf(box: Box): number {
    if (box.round) return 2 * box.radius;
    if (box.count === 0) return 2 * min(box.halfLength, box.halfWidth);
    // A convex outline is narrowest across one of its own edges.
    let thinnest = Infinity;
    const count = axesOf(box, axes, 0) * 2;
    for (let k = 0; k < count; k += 2) {
        project(box, axes[k]!, axes[k + 1]!, spanA);
        thinnest = min(thinnest, spanA.hi - spanA.lo);
    }
    return thinnest;
}

/** `box` moved by `dx`, `dy`, into `out`. */
function shifted(box: Box, dx: number, dy: number, out: Box): void {
    out.x = box.x + dx;
    out.y = box.y + dy;
    out.ux = box.ux;
    out.uy = box.uy;
    out.halfLength = box.halfLength;
    out.halfWidth = box.halfWidth;
    out.radius = box.radius;
    out.count = box.count;
    out.round = box.round;
    out.seams = box.seams;
    for (let k = 0; k < box.count * 2; k += 2) {
        out.corners[k] = box.corners[k]! + dx;
        out.corners[k + 1] = box.corners[k + 1]! + dy;
    }
}

/**
 * The pairs of solid bodies whose spans across x meet, into `candidates` in
 * the order the pair loop always took them, and how many. Sorted along x so
 * each body is held against only its neighbours there, rather than everything.
 */
function sweep(bodies: Bodies, dt: number): number {
    const n = solidCount;
    if (sweepLeft.length < n) {
        sweepLeft = new Float64Array(2 * n);
        sweepRight = new Float64Array(2 * n);
        sweepOrder = new Int32Array(2 * n);
    }
    for (let a = 0; a < n; a++) {
        const i = solid[a]!;
        // Its span over the whole step, from where it was to where it is.
        const was = bodies.x[i]! - bodies.vx[i]! * dt;
        sweepLeft[a] = min(was, bodies.x[i]!) - bodies.radius[i]!;
        sweepRight[a] = max(was, bodies.x[i]!) + bodies.radius[i]!;
        sweepOrder[a] = a;
    }
    sweepOrder.subarray(0, n).sort(byLeft);
    let count = 0;
    for (let s = 0; s < n; s++) {
        const p = sweepOrder[s]!;
        const right = sweepRight[p]! + SWEEP_SLACK;
        for (let t = s + 1; t < n; t++) {
            const q = sweepOrder[t]!;
            if (!(sweepLeft[q]! <= right)) break;
            if (count === candidates.length) {
                const grown = new Int32Array(2 * count);
                grown.set(candidates);
                candidates = grown;
            }
            candidates[count++] = p < q ? p * n + q : q * n + p;
        }
    }
    candidates.subarray(0, count).sort();
    return count;
}

const byLeft = (p: number, q: number): number => sweepLeft[p]! - sweepLeft[q]!;

/** Every layer some module of a hull could be in: all of them, if each module has its own. */
function reachOf(layers: number): number {
    return layers === OWN_LAYERS ? BOTH_LAYERS : layers;
}

/** Whether any module of one hull overlaps any of another's, whatever layers they are in. */
export function hullsOverlap(bodies: Bodies, i: number, designA: ShipDesign, j: number, designB: ShipDesign): boolean {
    const dx = bodies.x[j]! - bodies.x[i]!;
    const dy = bodies.y[j]! - bodies.y[i]!;
    const reach = bodies.radius[i]! + bodies.radius[j]!;
    if (dx * dx + dy * dy > reach * reach) return false;
    boxesOf(designA, bodies.x[i]!, bodies.y[i]!, bodies.angle[i]!, boxesA);
    boxesOf(designB, bodies.x[j]!, bodies.y[j]!, bodies.angle[j]!, boxesB);
    for (let ma = 0; ma < designA.modules.length; ma++) {
        for (let mb = 0; mb < designB.modules.length; mb++) {
            if (overlap(boxesA[ma]!, boxesB[mb]!) > 0) return true;
        }
    }
    return false;
}

const lone: Box[] = [];

/** Whether module `m` of a hull posed at `bx`, `by`, `angle` would overlap any module of body `j`'s. */
export function moduleOverlapsHull(
    design: ShipDesign,
    m: number,
    bx: number,
    by: number,
    angle: number,
    bodies: Bodies,
    j: number,
    other: ShipDesign,
): boolean {
    const dx = bodies.x[j]! - bx;
    const dy = bodies.y[j]! - by;
    const reach = design.radius + bodies.radius[j]!;
    if (dx * dx + dy * dy > reach * reach) return false;
    if (lone.length === 0) {
        lone.push({
            x: 0,
            y: 0,
            ux: 1,
            uy: 0,
            halfLength: 0,
            halfWidth: 0,
            radius: 0,
            corners: new Float64Array(MOST_CORNERS * 2),
            count: 0,
            round: false,
            seams: 0,
            block: false,
            arms: false,
        });
    }
    boxOf(design, m, bx, by, angle, lone[0]!);
    boxesOf(other, bodies.x[j]!, bodies.y[j]!, bodies.angle[j]!, boxesB);
    for (let mb = 0; mb < other.modules.length; mb++) if (overlap(lone[0]!, boxesB[mb]!) > 0) return true;
    return false;
}

/**
 * Turn the contacts into impulses, and push the hulls out of each other.
 *
 * One pass, in contact order. Each contact is solved as if it were the only
 * one, which is what "single pass" costs and what §4 says is affordable: a
 * second contact on the same hull in the same step is already the rare case,
 * and a third is a pile-up that does not happen without gravity to make one.
 */
export function resolveContacts(bodies: Bodies, contacts: Contacts, hulls?: HullDesigns, dt = 0): void {
    for (let k = 0; k < contacts.count; k++) {
        // A fighter parked on a pad cannot move, so its carrier moves for it.
        const parkedA = hulls?.carrierOf?.(contacts.a[k]!) ?? -1;
        const parkedB = hulls?.carrierOf?.(contacts.b[k]!) ?? -1;
        const a = parkedA >= 0 ? parkedA : contacts.a[k]!;
        const b = parkedB >= 0 ? parkedB : contacts.b[k]!;
        const nx = contacts.nx[k]!;
        const ny = contacts.ny[k]!;
        const depth = contacts.depth[k]!;

        // Met partway through the step: back to where they touched, each as far as
        // its mass lets it, so the pair's centre of mass stays where it was.
        const rewindX = contacts.rewindX[k]!;
        const rewindY = contacts.rewindY[k]!;
        if (rewindX !== 0 || rewindY !== 0) {
            const free = bodies.invMass[a]! + bodies.invMass[b]!;
            if (free > 0) {
                const shareA = bodies.invMass[a]! / free;
                const shareB = bodies.invMass[b]! / free;
                bodies.x[a]! += rewindX * shareA;
                bodies.y[a]! += rewindY * shareA;
                bodies.x[b]! -= rewindX * shareB;
                bodies.y[b]! -= rewindY * shareB;
                // Found with `a` where it ended, so the point goes back with it.
                contacts.x[k]! += rewindX * shareA;
                contacts.y[k]! += rewindY * shareA;
            }
        }

        // Arms from each centre of mass to the contact, which is what turns a
        // glancing hit into a spin.
        const rax = contacts.x[k]! - bodies.x[a]!;
        const ray = contacts.y[k]! - bodies.y[a]!;
        const rbx = contacts.x[k]! - bodies.x[b]!;
        const rby = contacts.y[k]! - bodies.y[b]!;

        // Velocity of each hull *at the contact*, its spin included.
        const vax = bodies.vx[a]! - bodies.angularVel[a]! * ray;
        const vay = bodies.vy[a]! + bodies.angularVel[a]! * rax;
        const vbx = bodies.vx[b]! - bodies.angularVel[b]! * rby;
        const vby = bodies.vy[b]! + bodies.angularVel[b]! * rbx;
        const vn = (vbx - vax) * nx + (vby - vay) * ny;

        const crossA = rax * ny - ray * nx;
        const crossB = rbx * ny - rby * nx;
        const invMassSum =
            bodies.invMass[a]! + bodies.invMass[b]! + crossA * crossA * bodies.invInertia[a]! + crossB * crossB * bodies.invInertia[b]!;
        // Two immovable objects. Neither can give, so nothing happens to either.
        if (!(invMassSum > 0)) continue;

        const outlet = contacts.outlet[k]!;
        if ((outlet & (ARMS_A | ARMS_B)) !== 0) {
            if (hulls === undefined || !(dt > 0)) continue;
            const specA = hulls.designOf(contacts.a[k]!)?.modules[contacts.moduleA[k]!]?.spec;
            const specB = hulls.designOf(contacts.b[k]!)?.modules[contacts.moduleB[k]!]?.spec;
            const clawA = (outlet & ARMS_A) !== 0 && facing(bodies, contacts.a[k]!, specA?.angle ?? 0, nx, ny) >= CLAW_ALIGN;
            const clawB = !clawA && (outlet & ARMS_B) !== 0 && facing(bodies, contacts.b[k]!, specB?.angle ?? 0, -nx, -ny) >= CLAW_ALIGN;
            const claw = clawA ? specA : clawB ? specB : undefined;
            const closing = vn < 0 ? -vn : 0;
            contacts.closing[k] = closing;
            // No more than stops it: arms never throw anything back.
            const stop = closing / invMassSum;
            if (claw === undefined) {
                if (!(closing > 0)) continue;
                const impulse = min(ROCK_DAMPING * closing * dt, stop);
                contacts.impulse[k] = impulse;
                push(bodies, a, b, impulse * nx, impulse * ny, crossA * impulse, crossB * impulse);
                rub(bodies, a, b, nx, ny, rax, ray, rbx, rby, impulse, depth);
                continue;
            }
            // Drawing back out.
            if (vn > CLAW_STILL) continue;
            const reach = clawReach(claw);
            const strength = CLAW_STRENGTH * claw.width;
            const energy = 0.5 * closing * stop;
            contacts.stab[k] = energy > strength * (reach - depth) ? Stab.Stopped : clawA ? Stab.A : Stab.B;
            const left = CLAW_GRIP_DEPTH * reach - depth;
            const force = left > 0 ? min(strength, energy / left) : strength;
            const impulse = min(force * dt, stop);
            contacts.impulse[k] = impulse;
            push(bodies, a, b, impulse * nx, impulse * ny, crossA * impulse, crossB * impulse);
            // Stiff sideways: what slides across the arms is stopped.
            const tx = -ny;
            const ty = nx;
            const vt = (vbx - vax) * tx + (vby - vay) * ty;
            const tA = rax * ty - ray * tx;
            const tB = rbx * ty - rby * tx;
            const invTSum = bodies.invMass[a]! + bodies.invMass[b]! + tA * tA * bodies.invInertia[a]! + tB * tB * bodies.invInertia[b]!;
            if (invTSum > 0) {
                const jt = -vt / invTSum;
                push(bodies, a, b, jt * tx, jt * ty, tA * jt, tB * jt);
            }
            continue;
        }

        // A hull whose half of what a bounce would lose is more than all of it can
        // stand is not bounced: it is destroyed, and goes on as rounds (`spendHulls`).
        if (vn < 0 && hulls?.toughness !== undefined) {
            const half = 0.25 * (1 - RESTITUTION * RESTITUTION) * ((vn * vn) / invMassSum);
            const spent = (half > hulls.toughness(contacts.a[k]!) ? OUTLET_A : 0) | (half > hulls.toughness(contacts.b[k]!) ? OUTLET_B : 0);
            if (spent !== 0) {
                contacts.closing[k] = -vn;
                contacts.spent[k] = spent;
                continue;
            }
        }

        // Rock gives.
        let give = 0;
        let rough = false;
        if (hulls !== undefined && dt > 0) {
            const specA = hulls.designOf(contacts.a[k]!)?.modules[contacts.moduleA[k]!]?.spec;
            const specB = hulls.designOf(contacts.b[k]!)?.modules[contacts.moduleB[k]!]?.spec;
            rough = isGround(specA) || isGround(specB);
            if (specA?.kind === "rock" || specB?.kind === "rock") {
                if (vn >= 0) continue;
                contacts.closing[k] = -vn;
                const sink = min(ROCK_SINK, ROCK_SINK_SHARE * min(thinnest(specA), thinnest(specB)));
                if (depth < sink) {
                    const impulse = min(ROCK_DAMPING * -vn * dt, -vn / invMassSum);
                    contacts.impulse[k] = impulse;
                    push(bodies, a, b, impulse * nx, impulse * ny, crossA * impulse, crossB * impulse);
                    rub(bodies, a, b, nx, ny, rax, ray, rbx, rby, impulse, depth);
                    continue;
                }
                give = sink;
            }
        }

        // Already coming apart: they met on an earlier step and are leaving.
        if (vn >= 0) continue;
        contacts.closing[k] = -vn;

        const impulse = (-(1 + RESTITUTION) * vn) / invMassSum;
        contacts.impulse[k] = impulse;
        push(bodies, a, b, impulse * nx, impulse * ny, crossA * impulse, crossB * impulse);
        if (rough) rub(bodies, a, b, nx, ny, rax, ray, rbx, rby, impulse, depth);

        // And out of each other, or a fast hull meeting a heavy one sinks into it
        // faster than the impulse can carry it back out. What gives is left in.
        const correction = (max(depth - give - PENETRATION_SLOP, 0) * CORRECTION) / invMassSum;
        bodies.x[a]! -= correction * nx * bodies.invMass[a]!;
        bodies.y[a]! -= correction * ny * bodies.invMass[a]!;
        bodies.x[b]! += correction * nx * bodies.invMass[b]!;
        bodies.y[b]! += correction * ny * bodies.invMass[b]!;
    }
}

/** How square on to the normal `nx`, `ny` a module turned `turn` on body `body` faces: the cosine between them. */
function facing(bodies: Bodies, body: number, turn: number, nx: number, ny: number): number {
    const angle = bodies.angle[body]! + turn;
    return nx * cos(angle) + ny * sin(angle);
}

/** Whether a module is the ground of an asteroid: rock, or its kernel. */
function isGround(spec: ModuleSpec | undefined): boolean {
    return spec?.kind === "rock" || spec?.kind === "kernel";
}

/** A module's thinnest extent, metres, a claw's its block's, and no bound for none. */
function thinnest(spec: ModuleSpec | undefined): number {
    if (spec === undefined) return Infinity;
    return min(spec.kind === "claw" ? spec.length - clawReach(spec) : spec.length, spec.width);
}

/**
 * Friction across the normal `nx`, `ny`, at the arms `ra`, `rb`: what stops
 * the two sliding over each other, no more than `ROCK_FRICTION` of the
 * impulse `normal` the contact put through along it. What has sunk `depth`
 * in cannot roll freely either: the same share of it, on that arm, holds it
 * against turning, or one point of contact turns sliding into rolling.
 */
function rub(
    bodies: Bodies,
    a: number,
    b: number,
    nx: number,
    ny: number,
    rax: number,
    ray: number,
    rbx: number,
    rby: number,
    normal: number,
    depth: number,
): void {
    const tx = -ny;
    const ty = nx;
    const vt =
        (bodies.vx[b]! - bodies.angularVel[b]! * rby - bodies.vx[a]! + bodies.angularVel[a]! * ray) * tx +
        (bodies.vy[b]! + bodies.angularVel[b]! * rbx - bodies.vy[a]! - bodies.angularVel[a]! * rax) * ty;
    const tA = rax * ty - ray * tx;
    const tB = rbx * ty - rby * tx;
    const invTSum = bodies.invMass[a]! + bodies.invMass[b]! + tA * tA * bodies.invInertia[a]! + tB * tB * bodies.invInertia[b]!;
    if (invTSum > 0) {
        const most = ROCK_FRICTION * normal;
        const jt = max(-most, min(most, -vt / invTSum));
        push(bodies, a, b, jt * tx, jt * ty, tA * jt, tB * jt);
    }
    const invISum = bodies.invInertia[a]! + bodies.invInertia[b]!;
    if (invISum > 0) {
        const most = ROCK_FRICTION * normal * depth;
        const spin = max(-most, min(most, (bodies.angularVel[a]! - bodies.angularVel[b]!) / invISum));
        bodies.angularVel[a]! -= spin * bodies.invInertia[a]!;
        bodies.angularVel[b]! += spin * bodies.invInertia[b]!;
    }
}

/** Put an impulse `jx`, `jy` through a contact into `b`, and its opposite into `a`, with the torques `ta`, `tb` its arms give it. */
function push(bodies: Bodies, a: number, b: number, jx: number, jy: number, ta: number, tb: number): void {
    bodies.vx[a]! -= jx * bodies.invMass[a]!;
    bodies.vy[a]! -= jy * bodies.invMass[a]!;
    bodies.angularVel[a]! -= ta * bodies.invInertia[a]!;
    bodies.vx[b]! += jx * bodies.invMass[b]!;
    bodies.vy[b]! += jy * bodies.invMass[b]!;
    bodies.angularVel[b]! += tb * bodies.invInertia[b]!;
}

/**
 * Finding and resolving together, with the contacts kept for whatever wants to
 * read them — a damage model, or a renderer drawing where two hulls met.
 *
 * Call it after the world has stepped and before the index is rebuilt: the
 * impulse belongs to the positions the hulls actually reached.
 */
export class Collisions {
    readonly contacts = new Contacts();

    step(bodies: Bodies, hulls: HullDesigns, dt = 0): void {
        findContacts(bodies, hulls, this.contacts, dt);
        resolveContacts(bodies, this.contacts, hulls, dt);
    }
}
