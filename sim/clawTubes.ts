import { max, min } from "./math.js";
import type { ShipDesign } from "./blueprint.js";

/** Seconds a claw's fuel tube takes to reach what the claw holds, and then to cut through to its fuel. */
export const CLAW_TUBE_REACH_TIME = 1;
export const CLAW_TUBE_CUT_TIME = 1;
const THROUGH = CLAW_TUBE_REACH_TIME + CLAW_TUBE_CUT_TIME;

/** What a claw's tube is carrying: nothing, fuel out of tanks, or fuel melted out of ice. */
export const TubeFlow = { None: 0, Fuel: 1, Ice: 2 } as const;
export type TubeFlow = (typeof TubeFlow)[keyof typeof TubeFlow];

/**
 * How far out every claw's fuel tube is, by body and module. It goes out while
 * there is fuel to be had and comes back in once there is not, nothing is
 * pumped until it is through, and a claw lets go only once it is in. A body
 * with no claw has no record.
 */
export class ClawTubes {
    /** Seconds each has been going out, `THROUGH` at most. */
    private readonly out: (Float64Array | null)[] = [];
    /** Whether each was asked for since the last `step`. */
    private readonly wanted: (Uint8Array | null)[] = [];
    /** Whether each claw is only waiting for its tube to come in before it lets go. */
    private readonly leaving: (Uint8Array | null)[] = [];
    private readonly flows: (Uint8Array | null)[] = [];

    /** Give a body a record. `was` is which body each module was on, and which of its modules it was, for a body made from others. */
    register(body: number, design: ShipDesign, was?: (module: number) => { body: number; module: number }): void {
        const n = design.modules.length;
        const has = design.modules.some((m) => m.spec.kind === "claw");
        const out = new Float64Array(n);
        const leaving = new Uint8Array(n);
        // Read before anything is written, as it may be made from itself.
        for (let m = 0; has && was !== undefined && m < n; m++) {
            const from = was(m);
            out[m] = this.outFor(from.body, from.module);
            leaving[m] = this.isLeaving(from.body, from.module) ? 1 : 0;
        }
        this.forget(body);
        if (!has) return;
        this.out[body] = out;
        this.leaving[body] = leaving;
        this.wanted[body] = new Uint8Array(n);
        this.flows[body] = new Uint8Array(n);
    }

    forget(body: number): void {
        this.out[body] = null;
        this.wanted[body] = null;
        this.leaving[body] = null;
        this.flows[body] = null;
    }

    /** Move every tube on by `dt`: out if it was asked for since the last step, and in if not. */
    step(dt: number): void {
        for (let b = 0; b < this.out.length; b++) {
            const out = this.out[b];
            if (out === null || out === undefined) continue;
            const wanted = this.wanted[b]!;
            for (let m = 0; m < out.length; m++) {
                if (wanted[m] === 1) out[m] = min(THROUGH, out[m]! + dt);
                // What it cut takes no time to come back out of.
                else out[m] = max(0, min(CLAW_TUBE_REACH_TIME, out[m]!) - dt);
            }
            wanted.fill(0);
            this.flows[b]!.fill(TubeFlow.None);
        }
    }

    /** Ask for a claw's tube to go out, or stay out, and say whether it is through. */
    ready(body: number, claw: number): boolean {
        const wanted = this.wanted[body];
        if (wanted === null || wanted === undefined) return false;
        wanted[claw] = 1;
        return this.out[body]![claw]! >= THROUGH;
    }

    /** A claw has taken hold afresh. */
    hold(body: number, claw: number): void {
        const leaving = this.leaving[body];
        if (leaving !== null && leaving !== undefined) leaving[claw] = 0;
    }

    /** Have a claw that means to let go draw its tube in first, and say whether it is still out. It then lets go, whatever fuel turns up. */
    drawIn(body: number, claw: number): boolean {
        if (!(this.outFor(body, claw) > 0)) return false;
        this.leaving[body]![claw] = 1;
        return true;
    }

    isLeaving(body: number, claw: number): boolean {
        return (this.leaving[body]?.[claw] ?? 0) === 1;
    }

    /** Record what a claw's tube carries this step. */
    carry(body: number, claw: number, flow: TubeFlow): void {
        const flows = this.flows[body];
        if (flows !== null && flows !== undefined) flows[claw] = flow;
    }

    has(body: number): boolean {
        return (this.out[body] ?? null) !== null;
    }

    /** Seconds a claw's tube has been going out. */
    outFor(body: number, claw: number): number {
        return this.out[body]?.[claw] ?? 0;
    }

    /** How far on it is: 0 in to 1 touching, and on to 2 as it cuts through. */
    stage(body: number, claw: number): number {
        const out = this.outFor(body, claw);
        return out <= CLAW_TUBE_REACH_TIME ? out / CLAW_TUBE_REACH_TIME : 1 + (out - CLAW_TUBE_REACH_TIME) / CLAW_TUBE_CUT_TIME;
    }

    flow(body: number, claw: number): TubeFlow {
        return (this.flows[body]?.[claw] ?? TubeFlow.None) as TubeFlow;
    }
}
