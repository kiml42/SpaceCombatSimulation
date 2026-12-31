/**
 * How a chain of links swings when nothing holds its joints: one that has gone
 * loose from a hull, which it lags behind as that is knocked, pushed or spun.
 * Only drawn: the simulation knows nothing of it. DOM-free, so it is unit-tested.
 *
 * Each link is a uniform rod hung from the end of the one before, and the
 * first from the hull. What a link does back to the one before is left out.
 */

/** What its joints still pull it back to rest with, rad/s, and how fast they take the swing out of it, a second. */
const PULL = 1.4;
const DRAG = 0.9;
/** How far a joint turns either way from rest before it meets its stop, radians, and how much of its speed it comes back with. */
const STOP = 1.3;
const BOUNCE = 0.3;
/** The furthest the first link leans off its axis, radians. */
const LEAN = 1.45;
/** The fastest a link swings, rad/s. */
const FASTEST = 10;
/** The longest step taken at once, seconds. */
const STEP = 1 / 60;

/** How far round each link is from the part's axis, and how fast it turns, in the part's frame. */
export interface LooseChain {
    /** Pairs of an angle, radians, and its rate, rad/s: a link each. */
    readonly links: Float64Array;
    /** How long each is, and how far round it rests, metres and radians. */
    readonly long: Float64Array;
    readonly rest: Float64Array;
}

/** A chain resting, and starting, as the joints of `along, out` pairs in `at` have it. */
export function chainFrom(at: ArrayLike<number>): LooseChain {
    const count = at.length / 2 - 1;
    const chain = { links: new Float64Array(2 * count), long: new Float64Array(count), rest: new Float64Array(count) };
    for (let k = 0; k < count; k++) {
        const dx = at[2 * k + 2]! - at[2 * k]!;
        const dy = at[2 * k + 3]! - at[2 * k + 1]!;
        chain.long[k] = Math.sqrt(dx * dx + dy * dy);
        chain.rest[k] = chain.links[2 * k] = Math.atan2(dy, dx);
    }
    return chain;
}

/** Turn the links as the joints in `at` have them, still. */
export function setChain(chain: LooseChain, at: ArrayLike<number>): void {
    for (let k = 0; k < chain.long.length; k++) {
        chain.links[2 * k] = Math.atan2(at[2 * k + 3]! - at[2 * k + 1]!, at[2 * k + 2]! - at[2 * k]!);
        chain.links[2 * k + 1] = 0;
    }
}

/** The joints of a chain as `along, out` pairs into `out`, whose first is kept. */
export function jointsOf(chain: LooseChain, out: Float64Array): void {
    for (let k = 0; k < chain.long.length; k++) {
        const turn = chain.links[2 * k]!;
        out[2 * k + 2] = out[2 * k]! + chain.long[k]! * Math.cos(turn);
        out[2 * k + 3] = out[2 * k + 1]! + chain.long[k]! * Math.sin(turn);
    }
}

/**
 * Swing a chain for `dt`, what it hangs from accelerating at (`along`, `out`),
 * m/s², less what gravity does to both alike, and its hull turning at `spin`,
 * rad/s, and gaining `gain`, rad/s².
 */
export function swingChain(chain: LooseChain, along: number, out: number, spin: number, gain: number, dt: number): void {
    const { links, long, rest } = chain;
    const steps = Math.ceil(dt / STEP - 1e-6);
    const h = dt / steps;
    for (let n = 0; n < steps; n++) {
        let ax = along;
        let ay = out;
        let before = 0;
        let beforeRate = 0;
        let beforeRest = 0;
        for (let k = 0; k < long.length; k++) {
            const turn = links[2 * k]!;
            const rate = links[2 * k + 1]!;
            const c = Math.cos(turn);
            const s = Math.sin(turn);
            const bent = turn - before - (rest[k]! - beforeRest);
            const gained = (-1.5 * (c * ay - s * ax)) / long[k]! - PULL * PULL * bent - DRAG * (rate - beforeRate);
            // The next hangs from this one's end.
            const whirl = (spin + rate) * (spin + rate);
            ax += long[k]! * (-gained * s - whirl * c);
            ay += long[k]! * (gained * c - whirl * s);
            let speed = Math.min(FASTEST, Math.max(-FASTEST, rate + (gained - gain) * h));
            let to = turn + speed * h;
            let low = before + rest[k]! - beforeRest - STOP;
            let high = low + 2 * STOP;
            if (k === 0) {
                low = Math.max(low, -LEAN);
                high = Math.min(high, LEAN);
            }
            if (to < low || to > high) {
                to = to < low ? low : high;
                speed = beforeRate - BOUNCE * (speed - beforeRate);
            }
            links[2 * k] = to;
            links[2 * k + 1] = speed;
            before = to;
            beforeRate = speed;
            beforeRest = rest[k]!;
        }
    }
}
