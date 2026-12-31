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
 * there is fuel to be had and comes back in once there is not, and nothing is
 * pumped until it is through. A body with no claw has no record.
 */
export class ClawTubes {
    /** Seconds each has been going out, `THROUGH` at most. */
    private readonly out: (Float64Array | null)[] = [];
    /** Whether each was asked for since the last `step`. */
    private readonly wanted: (Uint8Array | null)[] = [];
    private readonly flows: (Uint8Array | null)[] = [];

    /** Give a body a record. `carried` is how far out each module's already is, for a body made from another. */
    register(body: number, design: ShipDesign, carried?: (module: number) => number): void {
        this.forget(body);
        const n = design.modules.length;
        if (!design.modules.some((m) => m.spec.kind === "claw")) return;
        const out = new Float64Array(n);
        if (carried !== undefined) for (let m = 0; m < n; m++) out[m] = carried(m);
        this.out[body] = out;
        this.wanted[body] = new Uint8Array(n);
        this.flows[body] = new Uint8Array(n);
    }

    forget(body: number): void {
        this.out[body] = null;
        this.wanted[body] = null;
        this.flows[body] = null;
    }

    /** Move every tube on by `dt`: out if it was asked for since the last step, and in if not. */
    step(dt: number): void {
        for (let b = 0; b < this.out.length; b++) {
            const out = this.out[b];
            if (out === null || out === undefined) continue;
            const wanted = this.wanted[b]!;
            for (let m = 0; m < out.length; m++) {
                const next = wanted[m] === 1 ? out[m]! + dt : out[m]! - dt;
                out[m] = next < 0 ? 0 : next > THROUGH ? THROUGH : next;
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
