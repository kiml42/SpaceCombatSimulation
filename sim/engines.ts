import type { PlumeSlice } from "./exhaust.js";
import type { Bodies, BodyId } from "./bodies.js";
import { clamp, max, sqrt } from "./math.js";

/**
 * Engine allocation: turning a desired body-frame wrench into throttles.
 *
 * A ship asks for a force and a torque — "push me this way while turning me
 * that way" — and this decides how hard each engine burns to deliver it.
 * Formally, given engines at fixed mount points with fixed directions, find
 * throttles `u` in [0, 1] with
 *
 *     Σ uᵢ Tᵢ dᵢ        = (Fx, Fy)          the force asked for
 *     Σ uᵢ Tᵢ (rᵢ × dᵢ) = τ                 the torque asked for
 *
 * Three constraint equations, because the simulation is planar. In three
 * dimensions it would be six, with an inertia tensor that changes as modules
 * are shot away, and attitude expressed as a quaternion. That difference is one
 * of the reasons the game is planar at all (DESIGN.md §3), and it is why the
 * old Unity prototype stalled here: it drove jointed engines through a
 * physics solver with gains found by a genetic algorithm, and got the huge
 * torques and damping forces that approach guarantees.
 *
 * **The geometry is fixed per blueprint, so the expensive part is precomputed
 * once.** Each engine contributes a fixed column — its full-throttle wrench —
 * and the normal-equations inverse over all of them is built at construction.
 * Recomputing is needed only when the set of *working* engines changes, which
 * is when one is destroyed, not when the ship manoeuvres or takes damage
 * elsewhere (DESIGN.md §4: mass properties and engine geometry have different
 * triggers).
 *
 * **The torque row is preconditioned**, and it matters more than it sounds.
 * Mount arms are metres, so an engine's torque column is tens of times its
 * force column and *hundreds* of times larger once squared into the normal
 * equations. Left alone, the least-squares solve then weights torque error
 * thousands of times more heavily than force error — and while that is harmless
 * when the system is exactly solvable, it is ruinous once engines pin at their
 * bounds and fewer than three remain free. The solve becomes overdetermined and
 * quietly fits torque while ignoring force: measured at a 75% shortfall on
 * demands that were perfectly achievable, with torque *overshooting* its target.
 * Scaling the torque row by a characteristic length of the layout — chosen so
 * the force and torque blocks contribute equally — makes the two commensurable
 * and the residual split sensible.
 *
 * **What is minimised is Σcᵢuᵢ², not propellant.** Least squares spreads demand
 * across the engines that can serve it, giving smooth, predictable control.
 * Each engine's cost cᵢ grows with how far off the force asked for it points
 * (`OFF_AXIS_COST`), so the engines pushing the right way share out the
 * torque between them before one pushing the wrong way is spent on it.
 * Genuinely propellant-optimal allocation is a linear program whose solutions
 * sit on vertices, so it burns fewer engines harder and switches abruptly
 * between them as the demand rotates — cheaper in fuel, worse to fly and to
 * watch. The difference is small next to whether the ship's *layout* is any
 * good, which is the thing the player actually controls. Recorded in §12.
 */

export interface EngineSpec {
    /** Mount point in body frame, metres from the centre of mass. */
    x: number;
    y: number;
    /** Direction the thrust pushes the ship, body frame. Normalised on build. */
    dirX: number;
    dirY: number;
    /**
     * Thrust at full throttle, newtons: what the nozzle throws, which is also
     * what sets the plume's size and what it burns with. What the *ship* gets is
     * this times `escaping`, and `EngineLayout` does that multiplication.
     */
    maxThrust: number;
    /**
     * Index into the design's modules — which engine this is, so that damage to
     * it reaches the layout. Absent on a layout built by hand rather than
     * compiled, which nothing can damage anyway.
     */
    module?: number;
    /**
     * What this engine's exhaust runs into on its own ship: every stretch across
     * its nozzles some module stands in, however far out (`exhaust.ts`).
     *
     * Geometry, and the hull's geometry never changes — damage stops a module
     * working without moving it (DESIGN.md §4) — so this is worked out once when
     * the design is compiled, for the same reason the allocation matrix is.
     */
    slices?: readonly PlumeSlice[];
    /**
     * What fraction of the exhaust actually leaves the ship, 0 to 1.
     *
     * Exhaust that runs into the ship's own hull delivers its momentum back to
     * the hull it was pushing, so that share of the thrust never happens — the push
     * on the blocked module and the thrust off the nozzle are the same
     * newton-seconds with opposite signs. `EngineLayout` therefore flies the
     * engine at this fraction of its rating, which is what makes a buried nozzle
     * cost thrust rather than being free (ROADMAP.md §12).
     *
     * Absent means nothing is in the way, which is what a layout built by hand
     * rather than compiled has to assume.
     */
    escaping?: number;
    /**
     * Whether this engine burns at what it is pointed at, on its own account —
     * `ModuleSpec.weapon`, carried through so that flying a ship needs only its
     * layout.
     */
    weapon?: boolean;
}

/** Filled in place by `allocate`, so allocation allocates nothing. */
export class Allocation {
    /** Body-frame wrench actually produced, which may fall short of the demand. */
    fx = 0;
    fy = 0;
    torque = 0;
    /**
     * True if any engine ended at *full* throttle — the layout ran out of
     * thrust for what was asked. Deliberately not set for an engine at zero:
     * most engines are off in most allocations, so a flag covering both bounds
     * would be true almost always and mean nothing.
     */
    saturated = false;
    /** Redistribution passes used; diagnostic. */
    passes = 0;
}

/**
 * Ridge added only when the normal equations are singular — when the layout
 * cannot span all three axes, as one with no torque authority cannot. Costs
 * roughly this much relative error in the affected directions, which is
 * nine significant figures of thrust and therefore irrelevant to anything the
 * game does with the answer.
 */
const RIDGE = 1e-9;

/**
 * How much more a push across the way asked for costs, in the allocation's
 * least squares, than the same push short along it or the same error in
 * torque. Only where the demand cannot all be met: then a ship pushes nearer
 * the way it was asked, less hard or turning, rather than somewhere else. The
 * default for doctrine's `approach.acrossCost`: higher misses the way less but
 * holds the heading worse, which aiming relies on. 0, minding every error
 * alike, since minding this one more won no more battles.
 */
export const ACROSS_COST = 0;

/**
 * The root-mean-square lever arm, as a fraction of the layout's reach, below
 * which its engines' torques are rounding rather than leverage: engines drawn on
 * the centre line come out with arms of 1e-16 m from the centre of mass's sums
 * and a sine of π. Preconditioning would scale those up to match the force,
 * and the push asked for would fall short (by half, from a lone engine) to
 * cancel a torque that is not there (SCS-336).
 */
const NO_ARM = 1e-9;

/** How much further than nothing at all an answer must leave the wrench from the demand to be searched for again. */
const WORSE_THAN_NOTHING = 1e-9;

/** How near zero a determinant must be, relative to the matrix scale, to count as singular. */
const DET_EPSILON = 1e-12;

/**
 * Hard ceiling on solver passes. Each pass pins exactly one engine, so a
 * layout needs no more passes than it has engines; this only guards against a
 * pathological layout on a very large ship.
 */
const MAX_PASSES = 64;

/**
 * How nearly two engines must undo each other before firing both is called
 * waste, as one minus the cosine between their columns.
 *
 * A pair is not judged on which way it pushes but on its whole wrench, so a
 * genuine couple — bow and stern pushing opposite ways to turn a ship on the
 * spot — is nowhere near this and is left alone. What the tolerance is for is
 * that a mirrored pair is only *nearly* mirrored: a ship's centre of mass does
 * not sit exactly on its axis, so two engines drawn symmetrically about the
 * hull come out with moment arms differing in the fourth figure. A pair that
 * close can do nothing together that one of them could not do alone.
 */
const OPPOSED_TOLERANCE = 1e-3;

/**
 * How far off the centre of mass a thrust line must pass before the pilot will
 * ask that engine for torque, as a fraction of the layout's own reach. The
 * default for doctrine's `approach.usefulArm`.
 *
 * **A lever arm is torque bought per newton of unwanted force.** An engine
 * whose line passes almost through the centre of mass is a dreadful way to
 * turn: it delivers a sliver of torque and a whole engine's worth of thrust
 * the rest of the layout then has to cancel. Worth nothing in fuel, and worth
 * less than nothing once a plume is burning whatever stands behind it.
 *
 * The scale is the layout's own reach — the furthest any of its engines
 * sits from the centre of mass — because what counts as a useful arm is a
 * question about the size of the ship and nothing else. Measured on the ships
 * as drawn, every deliberate arm is at least 11% of reach and the largest
 * accidental one is 0.05%, so anything between leaves both sets alone; a
 * hundredth sits in the middle of that gap and is a figure a person can say.
 * On every hull but the Star Destroyer it also comes out below the half-metre
 * grid the editor snaps to, so it cannot discard an arm a designer drew — or
 * one the search found, which moves on the same grid.
 *
 * It bounds only what is *asked for*. What an engine does when it fires is
 * untouched: the torque is real, the ship feels it, the allocator still
 * accounts for it and trims it with the engines that turn the ship properly,
 * and the envelope the editor draws is the same envelope as before.
 */
export const USEFUL_ARM_FRACTION = 0.01;

/** Each layout's `mostThrust`, kept beside it rather than in it so that a battle's file does not hold it. */
const MOST_THRUST = new WeakMap<EngineLayout, number>();

/**
 * How much a throttle on an engine pushing at right angles to the force asked
 * for costs, in the allocation's Σcᵢuᵢ², over one pushing along it: 1 more
 * than this, and one pushing straight against it 1 more than twice this.
 * Large enough that an engine pointing the wrong way is spent only where the
 * ones pointing the right way cannot hold the heading by themselves, so those
 * share out the torque between them first (#989). The default for doctrine's
 * `approach.offAxisCost`.
 */
export const OFF_AXIS_COST = 100;

export class EngineLayout {
    readonly count: number;

    /** Mount points and directions, body frame. */
    readonly px: Float64Array;
    readonly py: Float64Array;
    readonly dirX: Float64Array;
    readonly dirY: Float64Array;
    readonly maxThrust: Float64Array;

    /**
     * Full-throttle wrench per engine — the columns of the allocation matrix.
     * Precomputed because the geometry cannot change without rebuilding.
     */
    readonly wfx: Float64Array;
    readonly wfy: Float64Array;
    readonly wt: Float64Array;

    /**
     * The torque column divided by the layout's characteristic length, so that
     * the force and torque blocks of the normal equations carry equal weight.
     * The solve runs on these; the wrench reported to the caller is computed from
     * the unscaled columns, so preconditioning never leaks into the answer.
     */
    readonly wts: Float64Array;
    /** Reciprocal of that characteristic length. */
    get torqueScale(): number {
        return this.scale;
    }
    private scale = 1;

    /** Inverse normal equations over every engine, for the unsaturated case with no force asked for. */
    private readonly inv = new Float64Array(6);
    /**
     * This call's columns, as the solve sees them: force along the force asked
     * for, force across it scaled by √(1 + `acrossCost`), and torque as `wts`. Scratch.
     */
    private readonly cx: Float64Array;
    private readonly cy: Float64Array;
    private readonly ct: Float64Array;
    /**
     * One over each engine's cost in this call's Σcᵢuᵢ²: 1 for one pushing along
     * the force asked for, less the further off it it points (`OFF_AXIS_COST`).
     * Scratch, like `pinned`.
     */
    private readonly weight: Float64Array;

    /**
     * Scratch for `allocate`. Held here rather than allocated per call: this is
     * the most frequent computation in the ship update, and it is written and
     * read inside a single synchronous call, so there is nothing to interleave
     * with. Ships sharing a blueprint share a layout and therefore this scratch,
     * which is safe for the same reason.
     */
    private readonly pinned: Uint8Array;
    /** Indices still free this pass; refilled each pass, never allocated. */
    private readonly freeIdx: Int32Array;

    /**
     * For each engine, one whose wrench is the exact opposite of its own, or
     * -1. A property of the geometry, so it is found once when the layout is
     * built — see `trim`, which is the whole reason it is wanted.
     */
    private readonly opposite: Int32Array;
    /** Column magnitudes, in the preconditioned units the pairing is judged in. */
    private readonly size: Float64Array;

    /**
     * Whether each engine's lever arm is long enough to be worth turning the
     * ship with — see `USEFUL_ARM_FRACTION`: each engine's lever arm, unsigned,
     * and the layout's reach. Read only by `maxTorque`, which is the ceiling
     * the pilot holds its demand under.
     */
    private readonly arm: Float64Array;
    private reach = 0;

    /** `left`, when given, scales each engine's thrust: what damage has left of it. */
    constructor(specs: readonly EngineSpec[], left?: ArrayLike<number>) {
        const n = specs.length;
        this.count = n;
        this.px = new Float64Array(n);
        this.py = new Float64Array(n);
        this.dirX = new Float64Array(n);
        this.dirY = new Float64Array(n);
        this.maxThrust = new Float64Array(n);
        this.wfx = new Float64Array(n);
        this.wfy = new Float64Array(n);
        this.wt = new Float64Array(n);
        this.wts = new Float64Array(n);
        this.cx = new Float64Array(n);
        this.cy = new Float64Array(n);
        this.ct = new Float64Array(n);
        this.pinned = new Uint8Array(n);
        this.weight = new Float64Array(n);
        this.freeIdx = new Int32Array(n);
        this.opposite = new Int32Array(n);
        this.size = new Float64Array(n);
        this.arm = new Float64Array(n);
        this.refit(specs, left);
    }

    /**
     * Fit this layout to `specs` afresh, in place: the same numbers a new layout
     * of them would hold. `specs` must have the engines this was built with.
     */
    refit(specs: readonly EngineSpec[], left?: ArrayLike<number>): void {
        MOST_THRUST.delete(this);
        const n = this.count;
        for (let i = 0; i < n; i++) {
            const s = specs[i]!;
            const len = sqrt(s.dirX * s.dirX + s.dirY * s.dirY);
            // An engine with no direction produces nothing rather than a NaN.
            const ux = len > 0 ? s.dirX / len : 0;
            const uy = len > 0 ? s.dirY / len : 0;
            // What the ship actually gets: an engine firing part of its exhaust into
            // its own hull delivers that part's momentum straight back, so it is not
            // thrust at all. Everything built on this layout — the allocator, the
            // manoeuvring envelope, what the editor claims a ship can do — therefore
            // reads the honest figure without knowing why.
            const t = (left === undefined ? s.maxThrust : s.maxThrust * left[i]!) * (s.escaping ?? 1);

            this.px[i] = s.x;
            this.py[i] = s.y;
            this.dirX[i] = ux;
            this.dirY[i] = uy;
            this.maxThrust[i] = t;

            this.wfx[i] = t * ux;
            this.wfy[i] = t * uy;
            // Torque about the centre of mass: r × F.
            this.wt[i] = t * (s.x * uy - s.y * ux);
        }

        let reach = 0;
        for (let i = 0; i < n; i++) {
            const r = sqrt(this.px[i]! * this.px[i]! + this.py[i]! * this.py[i]!);
            if (r > reach) reach = r;
        }
        this.reach = reach;

        // Characteristic length: the value of L for which Σ(wt/L)² equals
        // Σ(wfx² + wfy²), so neither block dominates the other.
        let forceSq = 0;
        let torqueSq = 0;
        for (let i = 0; i < n; i++) {
            forceSq += this.wfx[i] * this.wfx[i] + this.wfy[i] * this.wfy[i];
            torqueSq += this.wt[i] * this.wt[i];
        }
        // A layout with no torque authority, or none at all, needs no scaling: its
        // torque column is zero, so any factor gives the same zeros. One whose arms
        // are all rounding (`NO_ARM`) is the same layout, and its columns are zeroed
        // so the scaling cannot blow that rounding up into a lever as long as a push.
        const levered = forceSq > 0 && torqueSq > NO_ARM * NO_ARM * reach * reach * forceSq;
        this.scale = levered ? sqrt(forceSq / torqueSq) : 1;
        for (let i = 0; i < n; i++) this.wts[i] = levered ? this.wt[i] * this.scale : 0;

        // Which engines are each other's opposites, which is what `trim` needs.
        // Judged on the preconditioned columns, so that "opposite" means the whole
        // wrench and not merely the direction of push: a bow engine and a stern
        // one pushing opposite ways are *not* opposites, they are a couple, which
        // is how a ship turns without going anywhere.
        for (let i = 0; i < n; i++) {
            this.size[i] = sqrt(this.wfx[i]! * this.wfx[i]! + this.wfy[i]! * this.wfy[i]! + this.wts[i]! * this.wts[i]!);
        }
        for (let i = 0; i < n; i++) {
            this.opposite[i] = -1;
            if (this.size[i]! <= 0) continue;
            let best = -1;
            let closest = -1 + OPPOSED_TOLERANCE;
            for (let k = 0; k < n; k++) {
                if (k === i || this.size[k]! <= 0) continue;
                const dot =
                    (this.wfx[i]! * this.wfx[k]! + this.wfy[i]! * this.wfy[k]! + this.wts[i]! * this.wts[k]!) /
                    (this.size[i]! * this.size[k]!);
                if (dot < closest) {
                    closest = dot;
                    best = k;
                }
            }
            this.opposite[i] = best;
        }

        // Which engines are worth asking for torque. Taken from the geometry
        // alone, so damage — which only ever takes thrust off a mount, never moves
        // one — cannot change the answer mid-battle.
        for (let i = 0; i < n; i++) {
            const arm = this.px[i]! * this.dirY[i]! - this.py[i]! * this.dirX[i]!;
            this.arm[i] = arm < 0 ? -arm : arm;
        }

        for (let i = 0; i < n; i++) {
            this.cx[i] = this.wfx[i]!;
            this.cy[i] = this.wfy[i]!;
            this.ct[i] = this.wts[i]!;
            this.weight[i] = 1;
        }
        this.buildInverse(this.inv, -1);
    }

    /**
     * Invert the normal equations `A W Aᵀ + λI` over the engines not pinned this
     * pass, `W` being `weight`. `pass < 0` means "every engine".
     */
    private buildInverse(out: Float64Array, pass: number): void {
        let a = 0;
        let b = 0;
        let c = 0;
        let d = 0;
        let e = 0;
        let f = 0;
        for (let i = 0; i < this.count; i++) {
            if (pass >= 0 && this.pinned[i] === 1) continue;
            const w = this.weight[i]!;
            const x = this.cx[i]!;
            const y = this.cy[i]!;
            const t = this.ct[i]!;
            a += w * x * x;
            b += w * x * y;
            c += w * x * t;
            d += w * y * y;
            e += w * y * t;
            f += w * t * t;
        }

        // The ridge is applied only if the matrix is actually singular, and it is
        // scaled to the matrix so it behaves the same at any ship size. Applying it
        // unconditionally would bias every layout, including the well-behaved ones:
        // the error is roughly the ridge over the diagonal, which is small but not
        // small enough to be free.
        const scale = (a + d + f) / 3;
        const singularityThreshold = DET_EPSILON * scale * scale * scale;

        for (let attempt = 0; attempt < 2; attempt++) {
            const lambda = attempt === 0 ? 0 : RIDGE * scale + Number.MIN_VALUE;
            const A = a + lambda;
            const D = d + lambda;
            const F = f + lambda;

            const c00 = D * F - e * e;
            const c01 = c * e - b * F;
            const c02 = b * e - c * D;
            const det = A * c00 + b * c01 + c * c02;

            // A layout that cannot span all three axes gives a singular matrix — no
            // torque authority makes the torque row vanish entirely. One more attempt
            // with a ridge turns that into a graceful least-squares answer.
            if (attempt === 0 && (det < 0 ? -det : det) <= singularityThreshold) continue;

            const invDet = det !== 0 ? 1 / det : 0;
            out[0] = c00 * invDet;
            out[1] = c01 * invDet;
            out[2] = c02 * invDet;
            out[3] = (A * F - c * c) * invDet;
            out[4] = (b * c - A * e) * invDet;
            out[5] = (A * D - b * b) * invDet;
            return;
        }
    }

    private readonly passInv = new Float64Array(6);

    /**
     * Choose throttles delivering as much of the demanded body-frame wrench as
     * the layout can, writing them into `throttles` and the result into `out`.
     *
     * Least squares first, then **redistribution**: any engine whose throttle
     * came out below 0 or above 1 is pinned at that bound, its contribution is
     * taken off the demand, and the rest are solved again. Each pass pins at
     * least one engine, so this terminates.
     *
     * When the demand is beyond the layout, the result is whatever the clamped
     * solve produced — which is *not* the same as the demand scaled down, and may
     * point somewhere slightly different. `out.fx/fy/torque` report what was
     * actually produced, so a pilot that cares can compare and reduce its ask.
     *
     * Redistribution is a **heuristic, not an exact solver**, and it can fall
     * short of a demand that is strictly achievable. An engine pinned at a bound
     * is never released, so an early guess is never revisited. Measured across
     * randomised layouts with full authority: **mean shortfall 0.016%, worst
     * 5.4%** of the demand (at `acrossCost` 0; at 10, 0.056% and 13.6%). Randomised geometry is close to adversarial — real
     * layouts, where engines are placed on purpose, sit far better than that.
     *
     * Making it exact means bounded-variable least squares: releasing pinned
     * engines when the gradient says they would help, with a line search to
     * guarantee progress. Releasing *without* the line search was tried and is
     * worse than not releasing at all — the active set oscillates, pinning and
     * unpinning the same engine until the pass budget runs out, which took the
     * worst case from 5% to 234%. Recorded in §12.
     */
    allocate(
        demandFx: number,
        demandFy: number,
        demandTorque: number,
        throttles: Float64Array,
        out: Allocation,
        offAxisCost = OFF_AXIS_COST,
        acrossCost = ACROSS_COST,
    ): void {
        const n = this.count;
        out.saturated = false;
        out.passes = 0;
        for (let i = 0; i < n; i++) {
            throttles[i] = 0;
            this.pinned[i] = 0;
        }
        if (n === 0) {
            out.fx = 0;
            out.fy = 0;
            out.torque = 0;
            return;
        }

        const uniform = this.weigh(demandFx, demandFy, demandTorque * this.scale, offAxisCost);
        // The solve's frame: x along the force asked for, y across it and dearer.
        // With no across cost the world's, which rounds the same as it always has.
        const force = sqrt(demandFx * demandFx + demandFy * demandFy);
        const turned = acrossCost !== 0 && force > 0;
        const ux = turned ? demandFx / force : 1;
        const uy = turned ? demandFy / force : 0;
        const across = turned ? sqrt(1 + acrossCost) : 1;
        const fx0 = turned ? force : demandFx;
        const fy0 = turned ? 0 : demandFy;
        for (let i = 0; i < n; i++) {
            this.cx[i] = turned ? this.wfx[i]! * ux + this.wfy[i]! * uy : this.wfx[i]!;
            this.cy[i] = turned ? (this.wfy[i]! * ux - this.wfx[i]! * uy) * across : this.wfy[i]!;
            this.ct[i] = this.wts[i]!;
        }

        const ft0 = demandTorque * this.scale;
        this.search(fx0, fy0, ft0, uniform, throttles, out, false);
        // The search can leave engines lit that only take the ship further from what was asked, to spin it up without end.
        if (this.miss(fx0, fy0, ft0, throttles) > (fx0 * fx0 + fy0 * fy0 + ft0 * ft0) * (1 + WORSE_THAN_NOTHING))
            this.search(fx0, fy0, ft0, uniform, throttles, out, true);

        this.trim(throttles);

        // Report what the throttles actually produce, rather than what was asked
        // for or what the solve believed: the two part company under saturation.
        let fx = 0;
        let fy = 0;
        let torque = 0;
        for (let i = 0; i < n; i++) {
            const u = throttles[i]!;
            // Read from the answer rather than from the pinning decisions: a throttle
            // that lands exactly on 1 is at the limit just as much as one that had to
            // be pulled back to it.
            if (u >= 1) out.saturated = true;
            fx += this.wfx[i] * u;
            fy += this.wfy[i] * u;
            torque += this.wt[i] * u;
        }
        out.fx = fx;
        out.fy = fy;
        out.torque = torque;
    }

    /**
     * The passes of `allocate`, in the solve's frame. `exact` ends on the best the last one or two
     * engines can do, rather than pinning each where it falls: always nearer to what was asked, but
     * by whatever it takes, so asked for more turn than there is it may push the ship hard sideways for a little more.
     */
    private search(
        fx0: number,
        fy0: number,
        ft0: number,
        uniform: boolean,
        throttles: Float64Array,
        out: Allocation,
        exact: boolean,
    ): void {
        const n = this.count;
        for (let i = 0; i < n; i++) {
            throttles[i] = 0;
            this.pinned[i] = 0;
        }
        // Demand still to be met, after the contribution of anything pinned at 1,
        // in that frame. Torque is carried in preconditioned units throughout the solve.
        let rx = fx0;
        let ry = fy0;
        let rt = ft0;

        const passLimit = n + 1 < MAX_PASSES ? n + 1 : MAX_PASSES;
        for (let pass = 0; pass < passLimit; pass++) {
            out.passes = pass + 1;

            let k = 0;
            for (let i = 0; i < n; i++) if (this.pinned[i] === 0) this.freeIdx[k++] = i;
            if (k === 0) break;

            // Which normal equations apply depends on how many engines are left.
            //
            //   k >= 3  the system is underdetermined: many throttle combinations
            //           give the demanded wrench, and the minimum-norm one is wanted.
            //           That is the 3x3 `A Aᵀ` form.
            //   k < 3   the system is overdetermined: the demand generally cannot be
            //           met at all, and the closest approach is wanted. That is the
            //           k x k `Aᵀ A` form. Using the 3x3 form here was a real bug —
            //           it is singular with fewer than three columns, so the ridge
            //           took over and returned something numerically arbitrary.
            let violated: boolean;

            if (k < 3) {
                violated = this.solveOverdetermined(k, rx, ry, rt, throttles, exact);
                if (violated) {
                    // Recompute the residual from scratch: solveOverdetermined pins as it
                    // goes, and anything pinned at full throttle has taken its share.
                    rx = fx0;
                    ry = fy0;
                    rt = ft0;
                    for (let i = 0; i < n; i++) {
                        if (this.pinned[i] === 1 && throttles[i]! === 1) {
                            rx -= this.cx[i]!;
                            ry -= this.cy[i]!;
                            rt -= this.ct[i]!;
                        }
                    }
                    continue;
                }
                break;
            }

            const usePrecomputed = uniform && pass === 0 && k === n;
            const m = usePrecomputed ? this.inv : this.passInv;
            if (!usePrecomputed) this.buildInverse(this.passInv, pass);

            // y = (A Aᵀ + λI)⁻¹ r, then u = Aᵀ y is the minimum-norm solution.
            const y0 = m[0]! * rx + m[1]! * ry + m[2]! * rt;
            const y1 = m[1]! * rx + m[3]! * ry + m[4]! * rt;
            const y2 = m[2]! * rx + m[4]! * ry + m[5]! * rt;

            // Pin only the *worst* violator, then solve again. Pinning every
            // violator at once collapses a nine-engine layout to two in a single
            // pass and never reconsiders them, which is how an easily achievable
            // demand ended up missed by more than 100%. One at a time is what makes
            // this an active-set method rather than a guess.
            let worstIndex = -1;
            let worstAmount = 0;
            let worstAtFull = false;

            for (let i = 0; i < n; i++) {
                if (this.pinned[i] === 1) continue;
                const u = this.weight[i]! * (this.cx[i]! * y0 + this.cy[i]! * y1 + this.ct[i]! * y2);
                throttles[i] = u;
                if (u < 0) {
                    if (-u > worstAmount) {
                        worstAmount = -u;
                        worstIndex = i;
                        worstAtFull = false;
                    }
                } else if (u > 1) {
                    if (u - 1 > worstAmount) {
                        worstAmount = u - 1;
                        worstIndex = i;
                        worstAtFull = true;
                    }
                }
            }

            if (worstIndex < 0) {
                violated = false;
            } else {
                violated = true;
                this.pinned[worstIndex] = 1;
                if (worstAtFull) {
                    throttles[worstIndex] = 1;
                    rx -= this.cx[worstIndex]!;
                    ry -= this.cy[worstIndex]!;
                    rt -= this.ct[worstIndex]!;
                } else {
                    throttles[worstIndex] = 0;
                }
            }

            if (!violated) break;
        }

        // Exhausting the pass budget would otherwise leave the last pass's
        // provisional values in place, so guarantee the bound here rather than
        // relying on the loop having converged.
        for (let i = 0; i < n; i++) {
            const u = throttles[i]!;
            if (u < 0) throttles[i] = 0;
            else if (u > 1) throttles[i] = 1;
        }
    }

    /** How far `throttles` leave the wrench from the one asked for, squared, in the solve's frame. */
    private miss(fx0: number, fy0: number, ft0: number, throttles: Float64Array): number {
        let x = -fx0;
        let y = -fy0;
        let t = -ft0;
        for (let i = 0; i < this.count; i++) {
            const u = throttles[i]!;
            x += this.cx[i]! * u;
            y += this.cy[i]! * u;
            t += this.ct[i]! * u;
        }
        return x * x + y * y + t * t;
    }

    /**
     * Set each engine's `weight` for a demand, preconditioned, and say whether
     * they are all 1.
     *
     * An engine's cost grows with how far off the force asked for it points,
     * by `offAxisCost` (doctrine's, defaulting to `OFF_AXIS_COST`), and as a
     * share of the demand that force is: a demand that is all torque has no direction to be off, so every engine costs the
     * same and the answer is the plain minimum Σuᵢ² it always was. Depends on
     * the direction of the demand alone, so the answer still scales with it.
     */
    private weigh(fx: number, fy: number, torque: number, offAxisCost: number): boolean {
        const n = this.count;
        const force = sqrt(fx * fx + fy * fy);
        const whole = force + (torque < 0 ? -torque : torque);
        if (!(force > 0) || !(whole > 0)) {
            for (let i = 0; i < n; i++) this.weight[i] = 1;
            return true;
        }
        const share = force / whole;
        const ux = fx / force;
        const uy = fy / force;
        for (let i = 0; i < n; i++) {
            // 0 along the force, 1 at right angles, 2 against it.
            const off = 1 - (this.dirX[i]! * ux + this.dirY[i]! * uy);
            this.weight[i] = 1 / (1 + offAxisCost * share * off);
        }
        return false;
    }

    /**
     * Take off any throttle a pair of opposite engines is spending on each
     * other.
     *
     * **Two engines that undo each other are burning for nothing**, and the
     * search can leave them that way: redistribution pins an engine at full and
     * never reconsiders it, so a later pass is free to open its opposite number
     * to claw back what the pinned one is overproducing. Both end up alight, the
     * ship goes exactly where it was going anyway, and the fuel — and, since a
     * plume burns what it is pointed at, whatever is standing behind them — pays
     * for it. Measured on the Star Destroyer, whose bow pair is the case this was
     * found in: a quarter of all demands lit both, up to a whole engine's 6.45 MN
     * cancelled.
     *
     * Taking it off is exact rather than a guess. The pair's columns are
     * opposite, so there is a reduction of both that leaves the wrench where it
     * is: back each off in proportion to the *other's* strength, as far as the
     * weaker one allows. What is left is strictly less throttle for the same
     * push, so this can only improve the answer — which is why it is done here,
     * after the search, rather than by teaching the search not to get here.
     *
     * It is a pairwise rule and makes no claim beyond that. Three or more
     * engines can in principle be wasteful together without any two of them
     * being opposites; no layout drawn by hand or bred so far does it, and
     * finding the general case is a linear program rather than a loop.
     */
    private trim(throttles: Float64Array): void {
        const n = this.count;
        for (let i = 0; i < n; i++) {
            const k = this.opposite[i]!;
            // Each pair is met twice; take it the first time and leave the second.
            if (k <= i) continue;
            const ui = throttles[i]!;
            const uk = throttles[k]!;
            if (ui <= 0 || uk <= 0) continue;
            // Both back off along the one direction that changes nothing: `i` by the
            // strength of `k` and `k` by the strength of `i`, so the two reductions
            // cancel in the wrench exactly as the columns do.
            const si = this.size[i]!;
            const sk = this.size[k]!;
            const step = ui / sk < uk / si ? ui / sk : uk / si;
            throttles[i] = ui - step * sk;
            throttles[k] = uk - step * si;
        }
    }

    /**
     * Least squares over one or two free engines: minimise ‖A u − r‖² rather
     * than ‖u‖². Returns true if any throttle had to be pinned at a bound;
     * `exact`, none is, and they are the best there are within their bounds.
     */
    private solveOverdetermined(k: number, rx: number, ry: number, rt: number, throttles: Float64Array, exact: boolean): boolean {
        const i0 = this.freeIdx[0]!;
        const a0x = this.cx[i0]!;
        const a0y = this.cy[i0]!;
        const a0t = this.ct[i0]!;

        if (k === 1) {
            const denominator = a0x * a0x + a0y * a0y + a0t * a0t;
            const u = denominator > 0 ? (a0x * rx + a0y * ry + a0t * rt) / denominator : 0;
            if (!exact) return this.place(i0, u, throttles);
            throttles[i0] = clamp(u, 0, 1);
            return false;
        }

        const i1 = this.freeIdx[1]!;
        const a1x = this.cx[i1]!;
        const a1y = this.cy[i1]!;
        const a1t = this.ct[i1]!;

        const g00 = a0x * a0x + a0y * a0y + a0t * a0t;
        const g01 = a0x * a1x + a0y * a1y + a0t * a1t;
        const g11 = a1x * a1x + a1y * a1y + a1t * a1t;
        const b0 = a0x * rx + a0y * ry + a0t * rt;
        const b1 = a1x * rx + a1y * ry + a1t * rt;

        const det = g00 * g11 - g01 * g01;
        // Two parallel columns leave the split between them undetermined; give the
        // whole job to the first, which the redistribution pass can then correct.
        let u0: number;
        let u1: number;
        if (det > DET_EPSILON * (g00 * g11 + Number.MIN_VALUE)) {
            u0 = (g11 * b0 - g01 * b1) / det;
            u1 = (g00 * b1 - g01 * b0) / det;
        } else {
            u0 = g00 > 0 ? b0 / g00 : 0;
            u1 = 0;
        }

        if (exact) {
            if (!(u0 >= 0 && u0 <= 1 && u1 >= 0 && u1 <= 1)) {
                // Out of bounds, the best is with one of them at a bound and the other the best it can be with it there.
                let least = Infinity;
                let best0 = 0;
                let best1 = 0;
                for (let edge = 0; edge < 4; edge++) {
                    const at = edge & 1;
                    const first = edge < 2;
                    const v0 = first ? at : g00 > 0 ? clamp((b0 - g01 * at) / g00, 0, 1) : 0;
                    const v1 = first ? (g11 > 0 ? clamp((b1 - g01 * at) / g11, 0, 1) : 0) : at;
                    const off = v0 * v0 * g00 + 2 * v0 * v1 * g01 + v1 * v1 * g11 - 2 * (v0 * b0 + v1 * b1);
                    if (off < least) {
                        least = off;
                        best0 = v0;
                        best1 = v1;
                    }
                }
                u0 = best0;
                u1 = best1;
            }
            throttles[i0] = u0;
            throttles[i1] = u1;
            return false;
        }

        // Both are placed before returning, so a single pass can pin either or both.
        const violated0 = this.place(i0, u0, throttles);
        const violated1 = this.place(i1, u1, throttles);
        return violated0 || violated1;
    }

    /** Write a throttle, pinning it if it fell outside its bounds. */
    private place(i: number, u: number, throttles: Float64Array): boolean {
        if (u < 0) {
            this.pinned[i] = 1;
            throttles[i] = 0;
            return true;
        }
        if (u > 1) {
            this.pinned[i] = 1;
            throttles[i] = 1;
            return true;
        }
        throttles[i] = u;
        return false;
    }

    /**
     * The furthest this layout can push in a direction through wrench space —
     * the support function of the achievable set.
     *
     * The achievable wrenches form a **zonotope**: the set of `A u` for `u` in
     * the unit cube, which is the Minkowski sum of one segment per engine. Its
     * support function is therefore just `Σ max(0, aᵢ · d)`, exact and linear in
     * the engine count, with no vertices to enumerate.
     *
     * This is what draws the manoeuvring envelope for the player (DESIGN.md §4):
     * sample directions, and each answer is a supporting plane of the true shape.
     * Pass a unit direction to read the answer in newtons or newton-metres.
     */
    support(dirFx: number, dirFy: number, dirTorque: number): number {
        let total = 0;
        for (let i = 0; i < this.count; i++) {
            const projection = this.wfx[i] * dirFx + this.wfy[i] * dirFy + this.wt[i] * dirTorque;
            if (projection > 0) total += projection;
        }
        return total;
    }

    /** Greatest force available along a body-frame direction, ignoring torque. */
    maxThrustAlong(dirX: number, dirY: number): number {
        const len = sqrt(dirX * dirX + dirY * dirY);
        if (len === 0) return 0;
        return this.support(dirX / len, dirY / len, 0);
    }

    /** The hardest it pushes along any of its engines, worked out once a fit. */
    get mostThrust(): number {
        let most = MOST_THRUST.get(this);
        if (most === undefined) {
            most = 0;
            for (let t = 0; t < this.count; t++) most = max(most, this.maxThrustAlong(this.dirX[t]!, this.dirY[t]!));
            MOST_THRUST.set(this, most);
        }
        return most;
    }

    /**
     * Greatest torque worth asking this layout for in the given sense (+1 or
     * −1), ignoring force.
     *
     * Counts only the engines whose lever arms make them worth turning a ship
     * with: an arm of at least `usefulArm` of the layout's reach (doctrine's,
     * defaulting to `USEFUL_ARM_FRACTION`). It is a ceiling on the *demand* rather than a
     * statement about what the hull can physically be made to do: an engine
     * almost in line with the centre of mass still makes its sliver of torque
     * when it fires, and the allocator still sees it and trims it. What this
     * stops is a pilot asking for that sliver and the layout spending an engine
     * to produce it.
     */
    maxTorque(sense: number, usefulArm = USEFUL_ARM_FRACTION): number {
        const dir = sense >= 0 ? 1 : -1;
        const useful = usefulArm * this.reach;
        let total = 0;
        for (let i = 0; i < this.count; i++) {
            if (this.arm[i]! < useful) continue;
            const projection = this.wt[i]! * dir;
            if (projection > 0) total += projection;
        }
        return total;
    }

    /**
     * Whether the layout can produce force on both axes and torque in both
     * senses. A layout failing this cannot hold an arbitrary heading while
     * translating, which is a design error worth surfacing in the editor rather
     * than leaving the player to discover in battle.
     */
    hasFullAuthority(): boolean {
        return (
            this.support(1, 0, 0) > 0 &&
            this.support(-1, 0, 0) > 0 &&
            this.support(0, 1, 0) > 0 &&
            this.support(0, -1, 0) > 0 &&
            this.support(0, 0, 1) > 0 &&
            this.support(0, 0, -1) > 0
        );
    }
}

/**
 * Apply an allocated body-frame wrench to a body.
 *
 * One rotation for the whole ship rather than one per engine: the allocation
 * has already summed them, and `Bodies.applyLocalForceAtLocalPoint` would take
 * a sine and cosine of the same angle for every engine in the layout.
 */
export function applyAllocation(bodies: Bodies, id: BodyId, allocation: Allocation): void {
    bodies.applyLocalWrench(id, allocation.fx, allocation.fy, allocation.torque);
}

/**
 * How far the produced wrench falls short of the demand, as a fraction of the
 * demand's size. Zero when the demand was met. Useful to a pilot deciding
 * whether to ask for less, and to the editor when reporting a weak layout.
 */
export function shortfall(demandFx: number, demandFy: number, demandTorque: number, out: Allocation): number {
    const dx = demandFx - out.fx;
    const dy = demandFy - out.fy;
    const dt = demandTorque - out.torque;
    const errorSize = sqrt(dx * dx + dy * dy + dt * dt);
    const demandSize = sqrt(demandFx * demandFx + demandFy * demandFy + demandTorque * demandTorque);
    if (demandSize === 0) return errorSize > 0 ? 1 : 0;
    return errorSize / demandSize;
}
