import type { Bodies } from "./bodies.js";
import type { PushField, WellSpec } from "./gravity.js";
import { wellPull } from "./gravity.js";
import { cos, max, sin, sqrt, TAU } from "./math.js";
import type { Rng } from "./rng.js";
import { RayHit, type SpatialGrid } from "./spatialGrid.js";
import { HEIGHTS, layerHeight } from "./heights.js";
import { BOTH_LAYERS, HULL_LAYER, WEAPONS_LAYER, type Hulls } from "./hull.js";

/**
 * Projectiles: shells, slugs and other ballistic rounds in flight.
 *
 * **A torpedo is not a projectile.** DESIGN.md §2 settles that a torpedo is a
 * strike craft carrying a warhead in place of a gun — so it thrusts, steers,
 * picks its own targets, obeys doctrine and collides, none of which a swept
 * segment can do. It is a *body*, and it belongs with the fighters.
 *
 * The discriminator is **propulsion and guidance, not lethality or size**. What
 * belongs here is anything launched that thereafter merely *falls*, with nothing
 * but physics acting on it. A one-tonne kinetic penetrator is a projectile; a
 * tiny guided munition is not.
 *
 * Beams are neither. A laser is an instantaneous cast against the index with no
 * store and no flight time at all.
 *
 * A projectile is **not a rigid body**. It is a position, a velocity and a
 * payload in a flat array, and a step of its flight is a *swept segment* tested
 * against the spatial index. Two consequences follow, and both are the reason
 * for the design:
 *
 *  - **Tunnelling is impossible.** A body moved forward and then tested where it
 *    landed can pass clean through a hull between one step and the next, and the
 *    usual patch is to raycast afterwards and teleport it back. Casting the
 *    whole step as one segment is that algorithm done in the right place.
 *  - **It is far cheaper.** No rigid body, no mass properties, no integration
 *    into the collision graph. Thousands of rounds in the air are an array walk.
 *
 * Unlike bodies, projectiles get plain integer indices rather than generational
 * handles. Nothing holds a reference to a round across steps: it is spawned,
 * flies, and is consumed on impact or expiry, all inside the system that owns
 * it. Handles exist to catch stale references, and there are none to catch.
 *
 * Impacts are *reported*, not applied — and that includes not deciding whether
 * the round survives. On impact a round is parked at the point of contact and
 * marked **pending**: it stops moving and stops being cast, and waits for
 * something else to say what became of it.
 *
 * That is what lets terminal ballistics live outside this file. A round that
 * penetrates is taken `inside` the hull and walked through it; one that
 * embeds is consumed after its mass and momentum are transferred; one that
 * deflects has its velocity rewritten and is returned to flight with `resume`. Ballistics does
 * not need to know which, and consuming a round unilaterally would already be
 * applying an outcome.
 *
 * Because the round is still alive when its hit is reported, the hit record
 * carries only what the *cast* discovered — which body, where, when in the step
 * and the surface normal. Mass, velocity, remaining flight time and payload are
 * read straight from the store by index, so there is no second copy to diverge.
 */

/** `kind` of a piece of a shattered module flying on (`wreckage.ts`): cold metal, drawn as wreckage, not as a tracer. */
export const ROUND_WRECKAGE = 1;
/** `kind` of a piece broken off too small to keep, flying on (`throwShrapnel`): drawn as wreckage too. */
export const ROUND_SHRAPNEL = 2;

/** A projectile with no firing ship to pass through. */
export const NO_OWNER = -1;
/** A projectile in open flight rather than passing through a hull. */
export const NOT_INSIDE = -1;

/**
 * A `fromModule` that names no module, so a round with an owner spares none
 * of it: a piece broken off a hull, which is no part of it any more.
 */
export const SPARES_NONE = 0x7fffffff;

/** How far a fragment's life strays either side of its burst's, as a share of it, so a burst's fragments do not all vanish at once. */
export const FRAGMENT_LIFE_SPREAD = 0.25;

/** The share of a fragment's life it spends fading out, at its end, so it is at its brightest while it is likely to strike. Presentation only. */
export const FRAGMENT_FADE = 0.5;

/** One fragment's life, drawn about a burst's `life` by `FRAGMENT_LIFE_SPREAD`. */
export function fragmentLifeOf(life: number, rng: Rng): number {
    return life * (1 + FRAGMENT_LIFE_SPREAD * (2 * rng.nextFloat() - 1));
}

/** How opaque round `i` is drawn: 1, but for a fragment in the last `FRAGMENT_FADE` of its life, fading slowly at first and fast at the end. */
export function roundFade(projectiles: Projectiles, i: number): number {
    if (projectiles.fragment[i] !== 1) return 1;
    const fading = FRAGMENT_FADE * projectiles.life[i]!;
    const left = projectiles.ttl[i]!;
    if (left >= fading) return 1;
    if (!(left > 0)) return 0;
    const s = left / fading;
    return s * (2 - s);
}

/** A fragment's `life`, but no longer than the `left` of the round it burst from. */
function lifeLeft(life: number, left: number): number {
    return life < left ? life : left;
}

/** The chance a fragment lands in the layer its round was in, rather than the other. */
export const FRAGMENT_STAYS = 0.75;

/**
 * The one layer a fragment of a round in `home` flies in: its round's three
 * times in four, else the other. A round in both picks either evenly, and a
 * `lone` fragment, the whole of its round, stays in its round's layer.
 */
export function fragmentLayer(home: number, rng: Rng, lone = false): number {
    if (home === BOTH_LAYERS) return rng.nextFloat() < 0.5 ? HULL_LAYER : WEAPONS_LAYER;
    if (lone || rng.nextFloat() < FRAGMENT_STAYS) return home;
    return home ^ BOTH_LAYERS;
}

export interface ProjectileSpec {
    x: number;
    y: number;
    vx: number;
    vy: number;
    width: number;
    /** Seconds of flight before the round expires. */
    ttl: number;
    /** Used for imparted momentum, and for the mass gained if the round embeds. */
    mass?: number;
    damage?: number;
    /** How deeply the round reaches into a hull's internals. */
    penetration?: number;
    /**
     * The body *index* that fired it. Passed through entirely unless
     * `fromModule` says which part of it fired, in which case only that part is.
     */
    owner?: number;
    /** The module of `owner` it was fired from, or -1. */
    fromModule?: number;
    /**
     * Fired in the weapons layer (DESIGN.md §3), so it meets only weapons-layer
     * modules. Off by default: a round meets everything.
     */
    weaponsLayer?: boolean;
    /** The layers it is in, as a `HULL_LAYER` / `WEAPONS_LAYER` mask. Overrides `weaponsLayer`. */
    layers?: number;
    /** Caller-defined classification (AP, HE, and so on). Uninterpreted here. */
    kind?: number;
    /** The ship to credit what it does to, whatever becomes of `owner`'s body. */
    ship?: number;
    /** Seconds until it bursts into `fragments`. Never when absent. */
    fuse?: number;
    /** How many fragments it bursts into. */
    fragments?: number;
    /** The mass the fragments share, kg: the casing, with the charge gone to gas. The whole round when absent. */
    casing?: number;
    /** The share of its bore that is metal rather than charge. All of it when absent. */
    metal?: number;
    /** The most a fragment's speed differs from the round's, m/s. */
    spread?: number;
    /** Seconds a fragment flies before it expires. */
    fragmentLife?: number;
}

/**
 * Impacts from one step, in projectile order. Reused between steps so that
 * reporting hits allocates nothing.
 */
export class ProjectileHits {
    /** Index of the round, which is still alive and pending resolution. */
    projectile: Int32Array;
    /** Body index struck. */
    body: Int32Array;
    /**
     * Where in the step the impact happened, 0 to 1. A deflected round has
     * `(1 - t) * dt` of its step left, and the remainder is what a substep would
     * carry forward.
     */
    t: Float64Array;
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
    count = 0;

    constructor(capacity = 256) {
        this.projectile = new Int32Array(capacity);
        this.body = new Int32Array(capacity);
        this.t = new Float64Array(capacity);
        this.x = new Float64Array(capacity);
        this.y = new Float64Array(capacity);
        this.nx = new Float64Array(capacity);
        this.ny = new Float64Array(capacity);
        this.module = new Int32Array(capacity);
    }

    clear(): void {
        this.count = 0;
    }

    private grow(): void {
        const size = this.projectile.length * 2;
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
        this.projectile = i32(this.projectile);
        this.body = i32(this.body);
        this.t = f64(this.t);
        this.x = f64(this.x);
        this.y = f64(this.y);
        this.nx = f64(this.nx);
        this.ny = f64(this.ny);
        this.module = i32(this.module);
    }

    /** Append an impact. Called by `Projectiles.step`. */
    push(projectile: number, body: number, t: number, x: number, y: number, nx: number, ny: number, module = -1): void {
        if (this.count === this.projectile.length) this.grow();
        const i = this.count++;
        this.projectile[i] = projectile;
        this.body[i] = body;
        this.t[i] = t;
        this.x[i] = x;
        this.y[i] = y;
        this.nx[i] = nx;
        this.ny[i] = ny;
        this.module[i] = module;
    }
}

export class Projectiles {
    x!: Float64Array;
    y!: Float64Array;
    /** Where it was fired or burst from, for drawing; nothing in the simulation reads it. */
    startX!: Float64Array;
    startY!: Float64Array;
    vx!: Float64Array;
    vy!: Float64Array;
    /** How high it is, how fast it climbs, and where it started: what it meets with `HEIGHTS.on`, and nothing without. */
    z!: Float64Array;
    vz!: Float64Array;
    startZ!: Float64Array;
    width!: Float64Array;
    ttl!: Float64Array;
    /** The `ttl` it started with, for drawing; nothing in the simulation reads it. */
    life!: Float64Array;
    mass!: Float64Array;
    damage!: Float64Array;
    penetration!: Float64Array;
    owner!: Int32Array;
    fromModule!: Int32Array;
    /** The layers it is in, as a `HULL_LAYER` / `WEAPONS_LAYER` mask. */
    layers!: Uint8Array;
    kind!: Int32Array;
    /** The ship it is credited to whatever becomes of `owner`'s body, or -1 to credit whoever flies that (`Credit.attackerShip`). */
    ship!: Int32Array;
    /** Seconds until it bursts; `Infinity` for a round that never does. */
    fuse!: Float64Array;
    /** The most a fragment's speed differs from the round's, m/s. */
    spread!: Float64Array;
    /** Seconds a fragment flies before it expires: long enough to cross what it was fused for. */
    fragmentLife!: Float64Array;
    /** How many fragments it bursts into. */
    fragments!: Int32Array;
    /** The mass its fragments share, kg. */
    casing!: Float64Array;
    /** The share of its bore that is metal rather than charge. */
    metal!: Float64Array;
    /** 1 for a fragment of a burst, rather than a round a gun fired. */
    fragment!: Uint8Array;
    /** Energy per kilogram the round left its gun with, J/kg; a fragment keeps its round's. For drawing how hot it is: nothing in the simulation reads it. */
    launch!: Float64Array;
    /** 1 for a rail gun's round, or a fragment of one. For drawing, as `launch` is. */
    rail!: Uint8Array;
    /** How hard the burst that threw a fragment threw it, m/s; 0 for anything else. For drawing, as `launch` is. */
    burstSpeed!: Float64Array;
    /** 1 for debris of a round that broke up going through a module: it wears away at each module it goes through. */
    broken!: Uint8Array;
    /** A module of the hull it is in that its line starts inside and must not strike again, or -1. */
    spare!: Int32Array;
    /**
     * The body debris has come out of, which it does not strike again, or
     * `NOT_INSIDE`. Moving with that hull and cast against where it has got
     * to, it would seem to sweep back into it from behind.
     */
    cleared!: Int32Array;
    /**
     * The velocity of the muzzle a round left this step, taken off its first
     * step's travel and then zeroed: guns fire after the hull has moved, so a
     * round flown its full velocity would lead its own gun by that move.
     */
    carryX!: Float64Array;
    carryY!: Float64Array;
    alive!: Uint8Array;
    /**
     * Set on impact. A pending round is stopped at the point of contact and is
     * not cast again until something resolves it — see the note at the top of
     * this file.
     */
    pending!: Uint8Array;
    /**
     * The body a round is passing through, or `NOT_INSIDE` for one in open
     * flight. A round inside a hull is not cast: the damage model carries it
     * through, a step's travel at a time, so a long hull takes time to cross.
     */
    inside!: Int32Array;
    /**
     * The line a round is walking through that hull, in the hull's own frame:
     * where it went in, and which way.
     */
    lineX!: Float64Array;
    lineY!: Float64Array;
    lineUx!: Float64Array;
    lineUy!: Float64Array;
    /** How high that line starts, and how much it climbs a metre. */
    lineZ!: Float64Array;
    lineSlope!: Float64Array;
    /** How far along that line it has got, metres. */
    along!: Float64Array;
    /** The next crossing on the line it has yet to strike, or -1 to find it. */
    crossing!: Int32Array;

    capacity = 0;
    /** Rounds currently in flight, including those awaiting resolution. */
    count = 0;
    /** Rounds stopped at an impact, awaiting resolution. */
    pendingCount = 0;
    /** Rounds passing through a hull. */
    insideCount = 0;
    /** One past the highest slot ever used; loops may stop here. */
    highWater = 0;
    /** The momentum rounds took with them by running out of time, kg·m/s, so it can be counted back in. */
    expiredPx = 0;
    expiredPy = 0;

    private free: number[] = [];
    private readonly hit = new RayHit();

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
        this.x = f64(this.x);
        this.y = f64(this.y);
        this.startX = f64(this.startX);
        this.startY = f64(this.startY);
        this.vx = f64(this.vx);
        this.vy = f64(this.vy);
        this.z = f64(this.z);
        this.vz = f64(this.vz);
        this.startZ = f64(this.startZ);
        this.width = f64(this.width);
        this.ttl = f64(this.ttl);
        this.life = f64(this.life);
        this.mass = f64(this.mass);
        this.damage = f64(this.damage);
        this.penetration = f64(this.penetration);
        this.owner = i32(this.owner);
        this.fromModule = i32(this.fromModule);
        const layer = new Uint8Array(capacity);
        if (this.layers) layer.set(this.layers);
        this.layers = layer;
        this.kind = i32(this.kind);
        this.ship = i32(this.ship);
        this.fuse = f64(this.fuse);
        this.spread = f64(this.spread);
        this.fragmentLife = f64(this.fragmentLife);
        this.fragments = i32(this.fragments);
        this.casing = f64(this.casing);
        this.metal = f64(this.metal);
        const fragment = new Uint8Array(capacity);
        if (this.fragment) fragment.set(this.fragment);
        this.launch = f64(this.launch);
        const rail = new Uint8Array(capacity);
        if (this.rail) rail.set(this.rail);
        this.rail = rail;
        this.burstSpeed = f64(this.burstSpeed);
        this.fragment = fragment;
        const broken = new Uint8Array(capacity);
        if (this.broken) broken.set(this.broken);
        this.broken = broken;
        this.spare = i32(this.spare);
        this.cleared = i32(this.cleared);
        this.carryX = f64(this.carryX);
        this.carryY = f64(this.carryY);

        const alive = new Uint8Array(capacity);
        if (this.alive) alive.set(this.alive);
        this.alive = alive;

        const pending = new Uint8Array(capacity);
        if (this.pending) pending.set(this.pending);
        this.pending = pending;

        this.inside = i32(this.inside);
        this.lineX = f64(this.lineX);
        this.lineY = f64(this.lineY);
        this.lineUx = f64(this.lineUx);
        this.lineUy = f64(this.lineUy);
        this.lineZ = f64(this.lineZ);
        this.lineSlope = f64(this.lineSlope);
        this.along = f64(this.along);
        this.crossing = i32(this.crossing);

        this.capacity = capacity;
    }

    /**
     * Put a round in the air, allocating nothing. Returns its index.
     *
     * The long argument list is deliberate: firing is frequent enough that the
     * gunnery code should not have to build an options object per shot.
     */
    spawnRaw(
        x: number,
        y: number,
        vx: number,
        vy: number,
        width: number,
        ttl: number,
        mass: number,
        damage: number,
        penetration: number,
        owner: number,
        kind: number,
        fromModule = -1,
        layers = HULL_LAYER,
        fuse = Infinity,
        spread = 0,
        fragmentLife = 0,
        fragments = 0,
        casing = mass,
        metal = 1,
    ): number {
        let i: number;
        const reused = this.free.pop();
        if (reused !== undefined) {
            i = reused;
        } else {
            if (this.highWater >= this.capacity) this.grow(this.capacity * 2);
            i = this.highWater++;
        }

        this.x[i] = x;
        this.y[i] = y;
        this.startX[i] = x;
        this.startY[i] = y;
        this.vx[i] = vx;
        this.vy[i] = vy;
        this.vz[i] = 0;
        this.z[i] = this.startZ[i] = HEIGHTS.on ? layerHeight(layers) : 0;
        this.width[i] = width;
        this.ttl[i] = ttl;
        this.life[i] = ttl;
        this.mass[i] = mass;
        this.damage[i] = damage;
        this.penetration[i] = penetration;
        this.owner[i] = owner;
        this.fromModule[i] = fromModule;
        this.layers[i] = layers;
        this.kind[i] = kind;
        this.ship[i] = -1;
        this.fuse[i] = fuse;
        this.spread[i] = spread;
        this.fragmentLife[i] = fragmentLife;
        this.fragments[i] = fragments;
        this.casing[i] = casing;
        this.metal[i] = metal;
        this.fragment[i] = 0;
        this.launch[i] = 0;
        this.rail[i] = 0;
        this.burstSpeed[i] = 0;
        this.broken[i] = 0;
        this.spare[i] = -1;
        this.cleared[i] = NOT_INSIDE;
        this.carryX[i] = 0;
        this.carryY[i] = 0;
        this.alive[i] = 1;
        this.pending[i] = 0;
        this.inside[i] = NOT_INSIDE;
        this.count++;
        return i;
    }

    /** `spawnRaw` with named fields and defaults, for setup code and tests. */
    spawn(spec: ProjectileSpec): number {
        const i = this.spawnRaw(
            spec.x,
            spec.y,
            spec.vx,
            spec.vy,
            spec.width,
            spec.ttl,
            spec.mass ?? 1,
            spec.damage ?? 0,
            spec.penetration ?? 0,
            spec.owner ?? NO_OWNER,
            spec.kind ?? 0,
            spec.fromModule ?? -1,
            spec.layers ?? (spec.weaponsLayer === true ? WEAPONS_LAYER : HULL_LAYER),
            spec.fuse ?? Infinity,
            spec.spread ?? 0,
            spec.fragmentLife ?? 0,
            spec.fragments ?? 0,
            spec.casing ?? spec.mass ?? 1,
            spec.metal ?? 1,
        );
        this.ship[i] = spec.ship ?? -1;
        return i;
    }

    /**
     * Remove a round from flight — it penetrated, embedded, detonated or expired.
     * Safe to call on an already-dead slot.
     */
    kill(i: number): void {
        if (i < 0 || i >= this.highWater || this.alive[i] === 0) return;
        if (this.pending[i] === 1) {
            this.pending[i] = 0;
            this.pendingCount--;
        }
        if (this.inside[i] !== NOT_INSIDE) {
            this.inside[i] = NOT_INSIDE;
            this.insideCount--;
        }
        this.alive[i] = 0;
        this.free.push(i);
        this.count--;
    }

    /**
     * Return a pending round to flight, after a deflection has rewritten its
     * velocity. The round resumes from the impact point on the next step.
     *
     * A caller that neither kills nor resumes a pending round leaves it stopped
     * in space indefinitely — visible in `pendingCount`, rather than silently
     * re-reporting the same impact every step.
     */
    resume(i: number): void {
        if (i < 0 || i >= this.highWater || this.alive[i] === 0) return;
        if (this.pending[i] === 0) return;
        this.pending[i] = 0;
        this.pendingCount--;
    }

    /**
     * Take a pending round into the hull it hit, to be walked through it along
     * `(ux, uy)` from `(x, y)`, both in that hull's frame, climbing `slope` a metre.
     */
    enter(i: number, body: number, x: number, y: number, ux: number, uy: number, slope = 0): void {
        if (i < 0 || i >= this.highWater || this.alive[i] === 0) return;
        this.resume(i);
        if (this.inside[i] === NOT_INSIDE) this.insideCount++;
        this.inside[i] = body;
        this.lineX[i] = x;
        this.lineY[i] = y;
        this.lineUx[i] = ux;
        this.lineUy[i] = uy;
        this.lineZ[i] = this.z[i]!;
        this.lineSlope[i] = slope;
        this.along[i] = 0;
        this.crossing[i] = -1;
    }

    /** Send round `i` off from `z` high, climbing at `vz` m/s. */
    climb(i: number, z: number, vz: number): void {
        this.z[i] = this.startZ[i] = z;
        this.vz[i] = vz;
    }

    /** Return a round that has come out of a hull to open flight. */
    leave(i: number): void {
        if (i < 0 || i >= this.highWater || this.inside[i] === NOT_INSIDE) return;
        this.inside[i] = NOT_INSIDE;
        this.insideCount--;
    }

    /** Remove every round. */
    clear(): void {
        for (let i = 0; i < this.highWater; i++) {
            this.alive[i] = 0;
            this.pending[i] = 0;
            this.inside[i] = NOT_INSIDE;
        }
        this.free.length = 0;
        this.count = 0;
        this.pendingCount = 0;
        this.insideCount = 0;
        this.highWater = 0;
        this.spentCount = 0;
    }

    /** Speed up every round in open space as `field` pushes it, over `dt`. */
    push(field: PushField, dt: number): void {
        for (let i = 0; i < this.highWater; i++) {
            if (this.alive[i] === 0 || this.pending[i] === 1 || this.inside[i] !== NOT_INSIDE) continue;
            field.pushAt(this.x[i]!, this.y[i]!);
            this.vx[i]! += field.pushX * dt;
            this.vy[i]! += field.pushY * dt;
        }
    }

    /**
     * Advance every round by one step, reporting impacts into `hits`.
     *
     * **`grid` must have been rebuilt from `bodies` at their current positions.**
     * Casting against a stale index is the one way to get this wrong, and it
     * fails quietly — rounds pass through hulls that have moved. The step order
     * is: advance bodies, rebuild the index, then advance projectiles.
     *
     * `wells` curves the rounds under gravity. Velocity is updated before the
     * segment is cast, so the path within a step is treated as straight — an
     * approximation whose error is dominated by the step length, and rounds live
     * for seconds rather than orbits, so a first-order scheme is ample here. The
     * scheme that has to behave over thousands of steps is the one in `world.ts`.
     */
    step(dt: number, bodies: Bodies, grid: SpatialGrid, hits: ProjectileHits, wells?: readonly WellSpec[], hulls?: Hulls, rng?: Rng): void {
        hits.clear();
        const bursting = this.bursting;
        bursting.length = 0;
        this.burstCount = 0;
        this.spentCount = 0;
        this.pathCount = 0;

        for (let i = 0; i < this.highWater; i++) {
            if (this.alive[i] === 0 || this.pending[i] === 1 || this.inside[i] !== NOT_INSIDE) continue;

            if (wells !== undefined) {
                let ax = 0;
                let ay = 0;
                for (let w = 0; w < wells.length; w++) {
                    const well = wells[w]!;
                    const pull = wellPull(well, this.x[i], this.y[i]);
                    ax += (well.x - this.x[i]) * pull;
                    ay += (well.y - this.y[i]) * pull;
                }
                this.vx[i] += ax * dt;
                this.vy[i] += ay * dt;
            }

            const dx = (this.vx[i] - this.carryX[i]) * dt;
            const dy = (this.vy[i] - this.carryY[i]) * dt;
            this.carryX[i] = 0;
            this.carryY[i] = 0;
            if (this.cast(i, dx, dy, 0, 1, bodies, grid, hits, hulls, this.cleared[i]!, dt)) continue;
            this.ttl[i] -= dt;
            if (this.ttl[i] <= 0) {
                this.expiredPx += this.mass[i] * this.vx[i];
                this.expiredPy += this.mass[i] * this.vy[i];
                this.spend(i);
                this.kill(i);
            } else if ((this.fuse[i] -= dt) <= 0 && rng !== undefined && this.fragments[i] > 1) bursting.push(i);
        }
        // After the walk, so no fragment is flown in the step it was made.
        for (let k = 0; k < bursting.length; k++) this.burst(bursting[k]!, rng!);
    }

    private readonly bursting: number[] = [];

    /** Whether to keep the `path`s flown each step, for what is in open space but is no body to be cast against. */
    tracing = false;
    /** Each stretch of open space a round flew this step, up to what it met, as x0, y0, x1, y1. */
    path: number[] = [];
    pathCount = 0;

    private trace(x0: number, y0: number, x1: number, y1: number): void {
        const at = 4 * this.pathCount++;
        this.path[at] = x0;
        this.path[at + 1] = y0;
        this.path[at + 2] = x1;
        this.path[at + 3] = y1;
    }

    /**
     * Rounds that flew this step and then expired or burst, as they were at the
     * end of it. Presentation only: the step's picture still shows their streak.
     */
    spentX: number[] = [];
    spentY: number[] = [];
    spentStartX: number[] = [];
    spentStartY: number[] = [];
    spentVx: number[] = [];
    spentVy: number[] = [];
    spentZ: number[] = [];
    spentVz: number[] = [];
    spentWidth: number[] = [];
    spentOwner: number[] = [];
    spentKind: number[] = [];
    spentLayers: number[] = [];
    spentFade: number[] = [];
    spentLaunch: number[] = [];
    spentRail: number[] = [];
    spentBurst: number[] = [];
    spentCount = 0;

    private spend(i: number): void {
        const fade = roundFade(this, i);
        if (!(fade > 0)) return;
        const k = this.spentCount++;
        this.spentX[k] = this.x[i]!;
        this.spentY[k] = this.y[i]!;
        this.spentStartX[k] = this.startX[i]!;
        this.spentStartY[k] = this.startY[i]!;
        this.spentVx[k] = this.vx[i]!;
        this.spentVy[k] = this.vy[i]!;
        this.spentZ[k] = this.z[i]!;
        this.spentVz[k] = this.vz[i]!;
        this.spentWidth[k] = this.width[i]!;
        this.spentOwner[k] = this.owner[i]!;
        this.spentKind[k] = this.kind[i]!;
        this.spentLayers[k] = this.layers[i]!;
        this.spentFade[k] = fade;
        this.spentLaunch[k] = this.launch[i]!;
        this.spentRail[k] = this.rail[i]!;
        this.spentBurst[k] = this.burstSpeed[i]!;
    }

    /** Where rounds burst this step, how fast they were going, and the charge each spent, kg. Presentation only. */
    burstX: number[] = [];
    burstY: number[] = [];
    burstVx: number[] = [];
    burstVy: number[] = [];
    /** The most a burst's fragments' speed differs from the shell's, m/s. */
    burstSpread: number[] = [];
    burstCharge: number[] = [];
    burstCount = 0;

    /** Mark round `i` a fragment thrown at `speed` from a round that left its gun with `launch` J/kg, at `z` high and climbing at `vz`. */
    asFragment(i: number, launch: number, rail: number, speed: number, z = this.z[i]!, vz = this.vz[i]!): void {
        this.climb(i, z, vz);
        this.fragment[i] = 1;
        this.launch[i] = launch;
        this.rail[i] = rail;
        this.burstSpeed[i] = speed;
    }

    /**
     * Replace a round with its `fragments`, sharing its casing, energy and the
     * metal of its bore: their widths sum in area to what was not charge.
     *
     * Each leaves with the round's velocity plus a kick in a random direction,
     * spread evenly over a disc, and its twin with the opposite kick, so the
     * casing carries on with its own momentum; an odd one out takes none. The
     * charge is gone to gas. Each fragment lands in one layer (`fragmentLayer`),
     * and does not burst again. With `HEIGHTS.on` they are thrown over a ball instead.
     */
    private burst(i: number, rng: Rng): void {
        const n = this.fragments[i]!;
        const x = this.x[i]!;
        const y = this.y[i]!;
        const k = this.burstCount++;
        this.burstX[k] = x;
        this.burstY[k] = y;
        this.burstVx[k] = this.vx[i]!;
        this.burstVy[k] = this.vy[i]!;
        this.burstSpread[k] = this.spread[i]!;
        this.burstCharge[k] = this.mass[i]! - this.casing[i]!;
        const vx = this.vx[i]!;
        const vy = this.vy[i]!;
        const width = this.width[i]! * sqrt(this.metal[i]! / n);
        const life = this.fragmentLife[i]!;
        const left = this.ttl[i]!;
        const mass = this.casing[i]! / n;
        const damage = this.damage[i]! / n;
        const penetration = this.penetration[i]!;
        const owner = this.owner[i]!;
        const kind = this.kind[i]!;
        const from = this.fromModule[i]!;
        const spread = this.spread[i]!;
        const home = this.layers[i]!;
        const lone = n === 1;
        const z = this.z[i]!;
        const vz = this.vz[i]!;
        const launch = this.launch[i]!;
        const rail = this.rail[i]!;
        this.spend(i);
        this.kill(i);
        for (let k = 0; k + 1 < n; k += 2) {
            const angle = rng.nextFloat() * TAU;
            let speed = spread * sqrt(rng.nextFloat());
            let kz = 0;
            if (HEIGHTS.on) {
                // Evenly over a ball: the furthest of three evenly spread is as far out as one in it.
                const out = spread * max(rng.nextFloat(), max(rng.nextFloat(), rng.nextFloat()));
                const up = rng.nextRange(-1, 1);
                speed = out * sqrt(1 - up * up);
                kz = out * up;
            }
            const kx = cos(angle) * speed;
            const ky = sin(angle) * speed;
            this.asFragment(
                this.spawnRaw(
                    x,
                    y,
                    vx + kx,
                    vy + ky,
                    width,
                    lifeLeft(fragmentLifeOf(life, rng), left),
                    mass,
                    damage,
                    penetration,
                    owner,
                    kind,
                    from,
                    HEIGHTS.on ? home : fragmentLayer(home, rng, lone),
                ),
                launch,
                rail,
                spread,
                z,
                vz + kz,
            );
            this.asFragment(
                this.spawnRaw(
                    x,
                    y,
                    vx - kx,
                    vy - ky,
                    width,
                    lifeLeft(fragmentLifeOf(life, rng), left),
                    mass,
                    damage,
                    penetration,
                    owner,
                    kind,
                    from,
                    HEIGHTS.on ? home : fragmentLayer(home, rng, lone),
                ),
                launch,
                rail,
                spread,
                z,
                vz - kz,
            );
        }
        if (n % 2 === 1) {
            this.asFragment(
                this.spawnRaw(
                    x,
                    y,
                    vx,
                    vy,
                    width,
                    lifeLeft(fragmentLifeOf(life, rng), left),
                    mass,
                    damage,
                    penetration,
                    owner,
                    kind,
                    from,
                    HEIGHTS.on ? home : fragmentLayer(home, rng, lone),
                ),
                launch,
                rail,
                spread,
                z,
                vz,
            );
        }
    }

    /**
     * Fly a round that came out of a hull partway through a step on for the rest
     * of it, from fraction `t` of the step, reporting what it runs into.
     *
     * Cast rather than moved, because what is just beyond a hull is as often as
     * not another piece of the same ship. `left` is the hull it came out of,
     * which nothing further along its line belongs to. Returns whether it hit
     * something.
     */
    flyOn(i: number, left: number, t: number, dt: number, bodies: Bodies, grid: SpatialGrid, hits: ProjectileHits, hulls?: Hulls): boolean {
        const time = (1 - t) * dt;
        return this.cast(i, this.vx[i]! * time, this.vy[i]! * time, t, 1 - t, bodies, grid, hits, hulls, left, time);
    }

    /**
     * Cast one round along `(dx, dy)`, parking it on what it meets or moving it
     * to the end. `t0` and `span` place the segment within the step, so the hit
     * reports where in the *step* it happened.
     */
    private cast(
        i: number,
        dx: number,
        dy: number,
        t0: number,
        span: number,
        bodies: Bodies,
        grid: SpatialGrid,
        hits: ProjectileHits,
        hulls?: Hulls,
        skip = NOT_INSIDE,
        /** How long the segment takes to fly, seconds. */
        climbing = 0,
    ): boolean {
        const hit = this.hit;
        const x0 = this.x[i]!;
        const y0 = this.y[i]!;
        // A round that knows which part fired it may come back to the rest of its
        // own ship; one that does not passes through all of it.
        const from = this.fromModule[i]!;
        const owner = this.owner[i]!;
        const run = HEIGHTS.on ? sqrt(dx * dx + dy * dy) : 0;
        const slope = run > 0 ? (this.vz[i]! * climbing) / run : 0;
        hulls?.castFrom(this.layers[i]!, owner, from, this.z[i]!, slope);
        const found = grid.raycast(bodies, x0, y0, x0 + dx, y0 + dy, hit, from >= 0 ? -1 : owner, hulls, skip);
        if (!found) {
            hulls?.reset();
            this.x[i] = x0 + dx;
            this.y[i] = y0 + dy;
            this.z[i]! += this.vz[i]! * climbing;
            if (this.tracing) this.trace(x0, y0, x0 + dx, y0 + dy);
            return false;
        }

        const bi = hit.bodyIndex;
        let module = -1;
        let nx = 0;
        let ny = 0;
        // The face of the module met, where there was a hull to meet. A body
        // with no design keeps the circle's own normal, which is exact for a
        // circle and is all there ever was before hulls.
        if (hulls !== undefined && hulls.describe(bodies, bi, x0, y0, dx, dy)) {
            module = hulls.module;
            nx = hulls.nx;
            ny = hulls.ny;
        }
        hulls?.reset();
        if (nx === 0 && ny === 0) {
            const ox = hit.x - bodies.x[bi]!;
            const oy = hit.y - bodies.y[bi]!;
            const olen = sqrt(ox * ox + oy * oy);
            // A round starting exactly at the centre has no meaningful normal;
            // oppose its travel, which is the only defensible answer.
            const oinv = olen > 0 ? 1 / olen : 0;
            const seglen = sqrt(dx * dx + dy * dy);
            const sinv = seglen > 0 ? 1 / seglen : 0;
            nx = olen > 0 ? ox * oinv : -dx * sinv;
            ny = olen > 0 ? oy * oinv : -dy * sinv;
        }

        // Stop at the point of contact and wait to be resolved. The round is
        // deliberately left alive: see the note at the top of this file.
        this.x[i] = hit.x;
        this.y[i] = hit.y;
        this.z[i]! += this.vz[i]! * climbing * hit.t;
        if (this.tracing) this.trace(x0, y0, hit.x, hit.y);
        this.pending[i] = 1;
        this.pendingCount++;
        hits.push(i, bi, t0 + hit.t * span, hit.x, hit.y, nx, ny, module);
        return true;
    }

    /**
     * Muzzle velocity is added to the firing body's own velocity, so a round
     * fired from a ship under way inherits its motion. Returns the index.
     *
     * The lead a turret needs in order to *hit* something is the aiming problem,
     * not this one; this only makes the round leave the barrel correctly.
     *
     * Guns fire after the hull has moved for the step, so the round's first
     * step flies only what it moves relative to the muzzle (`carryX`): seen from
     * the hull, it leaves along the barrel rather than a step's motion to one side.
     */
    fireFrom(
        bodies: Bodies,
        bodyIndex: number,
        muzzleX: number,
        muzzleY: number,
        muzzleVx: number,
        muzzleVy: number,
        width: number,
        ttl: number,
        mass: number,
        damage: number,
        penetration: number,
        kind: number,
        fromModule = -1,
        layers = HULL_LAYER,
        fuse = Infinity,
        spread = 0,
        fragmentLife = 0,
        fragments = 0,
        casing = mass,
        metal = 1,
    ): number {
        const i = this.spawnRaw(
            muzzleX,
            muzzleY,
            bodies.vx[bodyIndex] + muzzleVx,
            bodies.vy[bodyIndex] + muzzleVy,
            width,
            ttl,
            mass,
            damage,
            penetration,
            bodyIndex,
            kind,
            fromModule,
            layers,
            fuse,
            spread,
            fragmentLife,
            fragments,
            casing,
            metal,
        );
        // The muzzle's own velocity: the hull's, and `ω × r` about its centre of mass.
        const w = bodies.angularVel[bodyIndex]!;
        this.carryX[i] = bodies.vx[bodyIndex]! - w * (muzzleY - bodies.y[bodyIndex]!);
        this.carryY[i] = bodies.vy[bodyIndex]! + w * (muzzleX - bodies.x[bodyIndex]!);
        return i;
    }
}
