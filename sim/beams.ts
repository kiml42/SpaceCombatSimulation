import type { Bodies } from "./bodies.js";
import { sqrt } from "./math.js";
import { RayHit, type SpatialGrid, MAX_CELLS_PER_RAY } from "./spatialGrid.js";
import { NO_OWNER } from "./projectiles.js";
import { HEIGHTS, layerHeight } from "./heights.js";
import { HULL_LAYER, WEAPONS_LAYER, type Hulls } from "./hull.js";
import { BEAM_ABSORBED_SHARE } from "./damage.js";

/**
 * Beams: lasers, particle beams, and anything else taken to go from its
 * emitter to its target instantaneously.
 *
 * Hits are *reported*, not applied.
 *
 * A beam is a segment rather than a moving point, which is the whole of what
 * separates this from `Projectiles`: `start` and `end` are both positions,
 * nothing advances between steps, and a beam has already struck whatever it is
 * going to strike by the time `shoot` returns.
 */

/**
 * How far a beam is drawn out from its muzzle, metres.
 *
 * A beam has no natural range. Nothing slows it, and until intensity falls off
 * with distance nothing weakens it either — so this is a culling distance and
 * not a rule about how far a laser shoots, the same kind of quantity as a
 * round's flight time. It wants to sit comfortably past any engagement range
 * and no further: every metre is grid cells a cast walks through before it can
 * report a miss, and a missing beam pays for all of them.
 *
 * Sixty kilometres is twice as far as a round carries — `ROUND_FLIGHT_TIME`
 * at the muzzle velocities these guns reach — so a beam is never the weapon
 * that runs out of range first, which is the property worth having: a beam
 * that stopped short of where shells were still arriving would look broken
 * rather than balanced. It costs about 1,300 cells a cast at 64 m cells, and
 * measured that is a few microseconds.
 *
 * **It must stay inside what the index will actually cast**, and the margin is
 * smaller than the naive arithmetic suggests. `SpatialGrid` gives up after
 * `MAX_CELLS_PER_RAY` cells, and a segment crosses `(|cos a| + |sin a|)/cell`
 * of them per metre — up to √2 times as many as a length-over-cell-size sum
 * says, at 45°. So the true ceiling is `MAX_CELLS_PER_RAY * cellSize / √2`,
 * which at 64 m cells is about 185 km rather than 262. A beam past that is
 * *silently* cut short: the cast stops and reports a miss, with nothing said.
 *
 * `castableBeamLength` computes it from a grid's own cell size, since the cell
 * size belongs to the grid rather than to this module.
 */
export const MAX_BEAM_LENGTH = 60_000;

/**
 * A beam's `kind` for a plasma lance's pulse: fired only as far as it reaches,
 * its power falling off along it to nothing there, and never reflected, since
 * it is hot gas rather than light.
 */
export const BEAM_PLASMA = 1;

/** The least share of a beam worth following further into a hull. */
const MIN_BEAM_SHARE = 1e-3;

/**
 * How much of what a hull's face stops it reflects, head on. It rises towards
 * a grazing beam, to all of what the face would otherwise radiate away, so a
 * reflection never takes from what the hull is damaged by.
 */
export const BEAM_REFLECTANCE = 0.1;
/** The most a face reflects, at grazing: everything it stops but takes in. */
const MAX_REFLECTANCE = 1 - BEAM_ABSORBED_SHARE;
/** The least power a reflection is worth following, W. */
export const MIN_REFLECTED_POWER = 1e5;
/** How many times one shot may be reflected, one bounce after another. */
export const MAX_REFLECTIONS = 3;

/**
 * The share of a beam a face reflects, by how squarely it is met: `cosine` is
 * of the angle between the beam and the face's normal. Schlick's
 * approximation, which needs nothing but multiplication.
 */
export function reflectance(cosine: number): number {
    const c = cosine < 0 ? 0 : cosine > 1 ? 1 : cosine;
    const m = 1 - c;
    const m2 = m * m;
    return BEAM_REFLECTANCE + (MAX_REFLECTANCE - BEAM_REFLECTANCE) * m2 * m2 * m;
}

/**
 * Longest beam the index can cast through a grid of this cell size, metres.
 *
 * Divided by √2 because the worst case is what matters: a beam fired at 45°
 * crosses that many times more cells per metre than one along an axis, and a
 * limit that held only for axis-aligned fire would be no limit at all.
 */
export function castableBeamLength(cellSize: number): number {
    return (MAX_CELLS_PER_RAY * cellSize) / sqrt(2);
}

export interface BeamSpec {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    width: number;
    power: number;
    /**
     * The body *index* that fired it. Passed through entirely unless
     * `fromModule` says which part of it fired, in which case only that part is.
     */
    owner?: number;
    /** The module of `owner` it was fired from, or -1. */
    fromModule?: number;
    /** Fired in the weapons layer, so it meets only weapons-layer modules. */
    weaponsLayer?: boolean;
    /** The layers it is in, as a `HULL_LAYER` / `WEAPONS_LAYER` mask. Overrides `weaponsLayer`. */
    layers?: number;
    /** Caller-defined classification (laser, particle beam, and so on). Uninterpreted here. */
    kind?: number;
}

/**
 * Impacts from one step, in the order the beams were fired. Reused between
 * steps so that reporting hits allocates nothing.
 *
 * Whoever reads it clears it: firing appends, so a caller that forgets reports
 * every earlier step's hits again.
 */
export class BeamHits {
    /** Index of the beam, which is still alive and pending resolution. */
    beam: Int32Array;
    /** Body index struck. */
    body: Int32Array;
    x: Float64Array;
    y: Float64Array;
    /**
     * Outward unit surface normal at the impact point — what decides incidence
     * angle, and therefore whether an oblique hit skids off armour.
     *
     * The face of the module struck when a hull was cast against; the circle's
     * own normal for a body with no hull to cast against.
     */
    nx: Float64Array;
    ny: Float64Array;
    /**
     * Index into the struck ship's `design.modules`, or -1 where the hit was
     * against a bounding circle and no module is known.
     */
    module: Int32Array;
    /** The share of the beam's power that reaches this module: what the modules before it let through and this one stops. */
    share: Float64Array;
    count = 0;

    constructor(capacity = 256) {
        this.beam = new Int32Array(capacity);
        this.body = new Int32Array(capacity);
        this.x = new Float64Array(capacity);
        this.y = new Float64Array(capacity);
        this.nx = new Float64Array(capacity);
        this.ny = new Float64Array(capacity);
        this.module = new Int32Array(capacity);
        this.share = new Float64Array(capacity);
    }

    clear(): void {
        this.count = 0;
    }

    private grow(): void {
        const size = this.beam.length * 2;
        const i32 = (old: Int32Array): Int32Array => {
            const next = new Int32Array(size);
            next.set(old);
            return next;
        };
        const f64 = (old: Float64Array): Float64Array => {
            const next = new Float64Array(size);
            next.set(old);
            return next;
        };
        this.beam = i32(this.beam);
        this.body = i32(this.body);
        this.x = f64(this.x);
        this.y = f64(this.y);
        this.nx = f64(this.nx);
        this.ny = f64(this.ny);
        this.module = i32(this.module);
        this.share = f64(this.share);
    }

    /** Append an impact. Called as each beam is cast. */
    push(beam: number, body: number, x: number, y: number, nx: number, ny: number, module = -1, share = 1): void {
        if (this.count === this.beam.length) this.grow();
        const i = this.count++;
        this.beam[i] = beam;
        this.body[i] = body;
        this.x[i] = x;
        this.y[i] = y;
        this.nx[i] = nx;
        this.ny[i] = ny;
        this.module[i] = module;
        this.share[i] = share;
    }
}

export class Beams {
    startX!: Float64Array;
    startY!: Float64Array;
    endX!: Float64Array;
    endY!: Float64Array;
    /** How high it starts, and how much it climbs a metre: what it meets with `HEIGHTS.on`, and nothing without. */
    startZ!: Float64Array;
    slope!: Float64Array;
    width!: Float64Array;
    power!: Float64Array;
    owner!: Int32Array;
    fromModule!: Int32Array;
    /** The layers it is in, as a `HULL_LAYER` / `WEAPONS_LAYER` mask. */
    layers!: Uint8Array;
    kind!: Int32Array;
    /** How far it was fired, metres, before anything stopped it short: a pulse is drawn clipped to it. */
    reach!: Float64Array;
    /** How many reflections deep it is: 0 for a beam fired from a mount. */
    bounces!: Uint8Array;
    alive!: Uint8Array;
    /**
     * Set on impact. A struck beam is truncated at the point of contact and is
     * left alive, because what a hit *does* belongs to the damage model and it
     * cannot decide that about a beam already thrown away.
     */
    pending!: Uint8Array;

    capacity = 0;
    /** Beams present this step, including those awaiting resolution. */
    count = 0;
    /** Beams stopped at an impact, awaiting resolution. */
    pendingCount = 0;
    /** One past the highest slot ever used; loops may stop here. */
    highWater = 0;

    private free: number[] = [];
    private readonly hit = new RayHit();

    // Reflections waiting to be cast: where from, which way, how strong, the
    // beam they came off, the hull they came off and how many bounces deep.
    private queueX: Float64Array = new Float64Array(16);
    private queueY: Float64Array = new Float64Array(16);
    private queueDx: Float64Array = new Float64Array(16);
    private queueDy: Float64Array = new Float64Array(16);
    private queuePower: Float64Array = new Float64Array(16);
    private queueParent: Int32Array = new Int32Array(16);
    private queueBody: Int32Array = new Int32Array(16);
    private queueDepth: Int32Array = new Int32Array(16);
    private queueZ: Float64Array = new Float64Array(16);
    private queued = 0;

    constructor(initialCapacity = 1024) {
        this.grow(initialCapacity);
    }

    private grow(capacity: number): void {
        const f64 = (old: Float64Array | undefined): Float64Array => {
            const next = new Float64Array(capacity);
            if (old) next.set(old);
            return next;
        };
        const i32 = (old: Int32Array | undefined): Int32Array => {
            const next = new Int32Array(capacity);
            if (old) next.set(old);
            return next;
        };
        this.startX = f64(this.startX);
        this.startY = f64(this.startY);
        this.endX = f64(this.endX);
        this.endY = f64(this.endY);
        this.startZ = f64(this.startZ);
        this.slope = f64(this.slope);
        this.width = f64(this.width);
        this.power = f64(this.power);
        this.owner = i32(this.owner);
        this.fromModule = i32(this.fromModule);
        const layer = new Uint8Array(capacity);
        if (this.layers) layer.set(this.layers);
        this.layers = layer;
        this.kind = i32(this.kind);
        this.reach = f64(this.reach);
        const bounces = new Uint8Array(capacity);
        if (this.bounces) bounces.set(this.bounces);
        this.bounces = bounces;

        const alive = new Uint8Array(capacity);
        if (this.alive) alive.set(this.alive);
        this.alive = alive;

        const pending = new Uint8Array(capacity);
        if (this.pending) pending.set(this.pending);
        this.pending = pending;

        this.capacity = capacity;
    }

    /**
     * Create a beam for the current step, allocating nothing. Returns its index.
     *
     * The long argument list is deliberate: firing is frequent enough that the
     * gunnery code should not have to build an options object per shot.
     */
    private shootRaw(
        startX: number,
        startY: number,
        endX: number,
        endY: number,
        width: number,
        power: number,
        owner: number,
        kind: number,
        bodies: Bodies,
        grid: SpatialGrid,
        hits: BeamHits,
        hulls?: Hulls,
        fromModule = -1,
        layers = HULL_LAYER,
        z = layerHeight(layers),
        slope = 0,
    ): number {
        const i = this.allocate(startX, startY, endX, endY, width, power, owner, kind, fromModule, layers, z, slope);
        this.detectHits(i, bodies, grid, hits, hulls, -1, 0);
        // What it threw off, and what that threw off, each a beam of its own.
        for (let q = 0; q < this.queued; q++) {
            const parent = this.queueParent[q]!;
            const x = this.queueX[q]!;
            const y = this.queueY[q]!;
            const child = this.allocate(
                x,
                y,
                x + this.queueDx[q]! * MAX_BEAM_LENGTH,
                y + this.queueDy[q]! * MAX_BEAM_LENGTH,
                this.width[parent]!,
                this.queuePower[q]!,
                this.owner[parent]!,
                this.kind[parent]!,
                -1,
                this.layers[parent]!,
                this.queueZ[q]!,
                this.slope[parent]!,
            );
            this.bounces[child] = this.queueDepth[q]!;
            this.detectHits(child, bodies, grid, hits, hulls, this.queueBody[q]!, this.queueDepth[q]!);
        }
        this.queued = 0;
        return i;
    }

    private allocate(
        startX: number,
        startY: number,
        endX: number,
        endY: number,
        width: number,
        power: number,
        owner: number,
        kind: number,
        fromModule: number,
        layers: number,
        z: number,
        slope: number,
    ): number {
        let i: number;
        const reused = this.free.pop();
        if (reused !== undefined) {
            i = reused;
        } else {
            if (this.highWater >= this.capacity) this.grow(this.capacity * 2);
            i = this.highWater++;
        }

        this.startX[i] = startX;
        this.startY[i] = startY;
        this.endX[i] = endX;
        this.endY[i] = endY;
        this.startZ[i] = HEIGHTS.on ? z : 0;
        this.slope[i] = HEIGHTS.on ? slope : 0;
        this.width[i] = width;
        this.power[i] = power;
        this.owner[i] = owner;
        this.fromModule[i] = fromModule;
        this.layers[i] = layers;
        this.kind[i] = kind;
        this.reach[i] = sqrt((endX - startX) * (endX - startX) + (endY - startY) * (endY - startY));
        this.bounces[i] = 0;
        this.alive[i] = 1;
        this.pending[i] = 0;
        this.count++;
        return i;
    }

    private queue(
        x: number,
        y: number,
        z: number,
        dx: number,
        dy: number,
        power: number,
        parent: number,
        body: number,
        depth: number,
    ): void {
        if (this.queued >= this.queueX.length) {
            const size = this.queueX.length * 2;
            const f64 = (old: Float64Array): Float64Array => {
                const next = new Float64Array(size);
                next.set(old);
                return next;
            };
            const i32 = (old: Int32Array): Int32Array => {
                const next = new Int32Array(size);
                next.set(old);
                return next;
            };
            this.queueX = f64(this.queueX);
            this.queueY = f64(this.queueY);
            this.queueDx = f64(this.queueDx);
            this.queueDy = f64(this.queueDy);
            this.queuePower = f64(this.queuePower);
            this.queueParent = i32(this.queueParent);
            this.queueBody = i32(this.queueBody);
            this.queueDepth = i32(this.queueDepth);
            this.queueZ = f64(this.queueZ);
        }
        const q = this.queued++;
        this.queueX[q] = x;
        this.queueY[q] = y;
        this.queueZ[q] = z;
        this.queueDx[q] = dx;
        this.queueDy[q] = dy;
        this.queuePower[q] = power;
        this.queueParent[q] = parent;
        this.queueBody[q] = body;
        this.queueDepth[q] = depth;
    }

    /** `shootRaw` with named fields and defaults, for setup code and tests. */
    shoot(spec: BeamSpec, bodies: Bodies, grid: SpatialGrid, hits: BeamHits, hulls?: Hulls): number {
        return this.shootRaw(
            spec.startX,
            spec.startY,
            spec.endX,
            spec.endY,
            spec.width,
            spec.power,
            spec.owner ?? NO_OWNER,
            spec.kind ?? 0,
            bodies,
            grid,
            hits,
            hulls,
            spec.fromModule ?? -1,
            spec.layers ?? (spec.weaponsLayer === true ? WEAPONS_LAYER : HULL_LAYER),
        );
    }

    /** Remove a beam. Safe to call on an already-dead slot. */
    kill(i: number): void {
        if (i < 0 || i >= this.highWater || this.alive[i] === 0) return;
        if (this.pending[i] === 1) {
            this.pending[i] = 0;
            this.pendingCount--;
        }
        this.alive[i] = 0;
        this.free.push(i);
        this.count--;
    }

    /** Remove every beam. */
    clear(): void {
        for (let i = 0; i < this.highWater; i++) {
            this.alive[i] = 0;
            this.pending[i] = 0;
        }
        this.free.length = 0;
        this.count = 0;
        this.pendingCount = 0;
        this.highWater = 0;
    }

    /** How high beam `i` is at a point along it. */
    private heightAt(i: number, x: number, y: number): number {
        const dx = x - this.startX[i]!;
        const dy = y - this.startY[i]!;
        return this.startZ[i]! + this.slope[i]! * sqrt(dx * dx + dy * dy);
    }

    /**
     * Detect hits.
     */
    private detectHits(
        i: number,
        bodies: Bodies,
        grid: SpatialGrid,
        hits: BeamHits,
        hulls: Hulls | undefined,
        /** The hull it comes off, for a reflection, which it does not meet again at once. */
        off: number,
        /** How many reflections deep it is. */
        depth: number,
    ): void {
        const hit = this.hit;
        if (this.alive[i] === 0 || this.pending[i] === 1) return;

        const startX = this.startX[i];
        const startY = this.startY[i];
        const endX = this.endX[i];
        const endY = this.endY[i];
        const plasma = this.kind[i] === BEAM_PLASMA;
        const reach = plasma ? sqrt((endX! - startX!) * (endX! - startX!) + (endY! - startY!) * (endY! - startY!)) : 0;

        // A beam that knows which part fired it may land on the rest of its own
        // ship; one that does not passes through all of it. A reflection may land
        // anywhere, the ship that fired it included.
        const from = this.fromModule[i]!;
        const owner = this.owner[i]!;
        const ignore = from >= 0 || depth > 0 ? -1 : owner;
        // Where this cast starts, the share of the beam still going, and the hull
        // it has just come out of.
        let x0 = startX;
        let y0 = startY;
        let share = 1;
        let passed = off;
        let struck = false;
        let stopX = endX;
        let stopY = endY;
        while (share > MIN_BEAM_SHARE) {
            hulls?.castFrom(this.layers[i]!, owner, from, this.heightAt(i, x0, y0), this.slope[i]!);
            if (!grid.raycast(bodies, x0, y0, endX, endY, hit, ignore, hulls, passed)) {
                hulls?.reset();
                break;
            }
            const bi = hit.bodyIndex;
            const dx = endX - x0;
            const dy = endY - y0;
            let module = -1;
            let nx = 0;
            let ny = 0;
            // The face of the module met, where there was a hull to meet. A body
            // with no design keeps the circle's own normal.
            if (hulls !== undefined && hulls.describe(bodies, bi, x0, y0, dx, dy)) {
                module = hulls.module;
                nx = hulls.nx;
                ny = hulls.ny;
            }
            if (nx === 0 && ny === 0) {
                const ox = hit.x - bodies.x[bi];
                const oy = hit.y - bodies.y[bi];
                const olen = sqrt(ox * ox + oy * oy);
                // A beam starting exactly at a body's centre has no meaningful outward
                // normal; oppose its travel, which is the only defensible answer.
                const oinv = olen > 0 ? 1 / olen : 0;
                const seglen = sqrt(dx * dx + dy * dy);
                const sinv = seglen > 0 ? 1 / seglen : 0;
                nx = olen > 0 ? ox * oinv : -dx * sinv;
                ny = olen > 0 ? oy * oinv : -dy * sinv;
            }

            // The first contact leaves the beam waiting to be resolved, deliberately
            // alive for the damage model to read.
            if (!struck) {
                struck = true;
                this.pending[i] = 1;
                this.pendingCount++;
            }
            const clear = module >= 0 && hulls !== undefined ? hulls.transparency(bi, module) : 0;
            hits.push(i, bi, hit.x, hit.y, nx, ny, module, share * (1 - clear) * powerLeft(reach, startX!, startY!, hit.x, hit.y));
            // The hull's face throws some of what it stops back off it.
            if (module >= 0 && depth < MAX_REFLECTIONS && !plasma) {
                const length = sqrt(dx * dx + dy * dy);
                const ux = length > 0 ? dx / length : 0;
                const uy = length > 0 ? dy / length : 0;
                const along = ux * nx + uy * ny;
                const power = this.power[i]! * share * (1 - clear) * reflectance(-along);
                if (along < 0 && power >= MIN_REFLECTED_POWER) {
                    this.queue(
                        hit.x,
                        hit.y,
                        this.heightAt(i, hit.x, hit.y),
                        ux - 2 * along * nx,
                        uy - 2 * along * ny,
                        power,
                        i,
                        bi,
                        depth + 1,
                    );
                }
            }
            stopX = hit.x;
            stopY = hit.y;

            // A module burnt past breaking lets some of the beam on to the next one
            // along, which takes its share of what is left, and so on in; what gets
            // through the last of them goes on out of the hull to whatever is next.
            if (module < 0 || hulls === undefined) {
                // No hull to see through: it stops here.
                hulls?.reset();
                share = 0;
                break;
            }
            let through = share * clear;
            let out = hulls.exitOf(0);
            for (let k = 1; k < hulls.crossings && through > MIN_BEAM_SHARE; k++) {
                const along = hulls.select(k);
                const next = hulls.transparency(bi, hulls.module);
                stopX = x0 + dx * along;
                stopY = y0 + dy * along;
                hits.push(
                    i,
                    bi,
                    stopX,
                    stopY,
                    hulls.nx,
                    hulls.ny,
                    hulls.module,
                    through * (1 - next) * powerLeft(reach, startX!, startY!, stopX, stopY),
                );
                through *= next;
                out = hulls.exitOf(k);
            }
            hulls.reset();
            share = through;
            x0 += dx * out;
            y0 += dy * out;
            passed = bi;
        }
        // Drawn to where it is spent, or on out to its full length.
        if (struck && !(share > MIN_BEAM_SHARE)) {
            this.endX[i] = stopX;
            this.endY[i] = stopY;
        }

        // A reflection starts on the face it came off, so it ignores that hull at
        // first, or a heading back into it would meet it again at no distance and
        // stick (ROADMAP.md §12). The cost is that it cannot bounce between two
        // faces of the same concave hull.
    }

    /**
     * Fire a beam from a muzzle along a heading, out to `MAX_BEAM_LENGTH`.
     * Returns the index.
     *
     * Unlike a round, a beam inherits nothing from the firing ship's motion:
     * there is no flight time for that motion to act over. Where to *point* is
     * the aiming problem and not this one.
     *
     * `muzzleDirectionX` and `muzzleDirectionY` must be a unit vector.
     */
    fireFrom(
        bodyIndex: number,
        muzzleX: number,
        muzzleY: number,
        muzzleDirectionX: number,
        muzzleDirectionY: number,
        width: number,
        power: number,
        kind: number,
        bodies: Bodies,
        grid: SpatialGrid,
        hits: BeamHits,
        hulls?: Hulls,
        fromModule = -1,
        layers = HULL_LAYER,
        /** How far it reaches, for a plasma pulse; a beam goes on out to `MAX_BEAM_LENGTH`. */
        reach = MAX_BEAM_LENGTH,
        z = layerHeight(layers),
        slope = 0,
    ): number {
        return this.shootRaw(
            muzzleX,
            muzzleY,
            muzzleX + muzzleDirectionX * reach,
            muzzleY + muzzleDirectionY * reach,
            width,
            power,
            bodyIndex,
            kind,
            bodies,
            grid,
            hits,
            hulls,
            fromModule,
            layers,
            z,
            slope,
        );
    }
}

/** What is left of a plasma pulse's power at (`x`, `y`), `reach` long from (`sx`, `sy`); all of a beam's, which has none. */
function powerLeft(reach: number, sx: number, sy: number, x: number, y: number): number {
    if (!(reach > 0)) return 1;
    const d = sqrt((x - sx) * (x - sx) + (y - sy) * (y - sy));
    return d < reach ? 1 - d / reach : 0;
}
