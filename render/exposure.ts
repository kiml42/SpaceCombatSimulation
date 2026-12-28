/**
 * Drawing what moves as a camera would photograph it: exposed for one step of
 * the battle, with a shutter that opens and closes over a share of that time.
 *
 * The exposure ends at the moment drawn, so what is drawn at its leading end is
 * where it is now. A round is drawn along the line it crossed in the last step,
 * relative to the camera, and fades in and out towards either end; a flash is
 * drawn at moments through that step and the moments summed. Presentation only,
 * and DOM-free so it can be tested like the camera.
 */

const length = (x: number, y: number): number => Math.sqrt(x * x + y * y);

/** The share of the exposure the shutter spends opening, and again closing. */
export const SHUTTER_RAMP = 0.25;

/** How open the shutter is a fraction `u` of the way through the exposure. */
export function shutterWeight(u: number): number {
    if (!(u > 0) || !(u < 1)) return 0;
    const edge = u < 0.5 ? u : 1 - u;
    return edge >= SHUTTER_RAMP ? 1 : edge / SHUTTER_RAMP;
}

/**
 * `shutterWeight` for something that began `born` of the way through the
 * exposure: if that was once the shutter had started opening, it is not faded
 * in with it, so a flash is at its brightest at its first moment.
 */
export function shutterWeightSince(u: number, born: number): number {
    if (born >= 0 && u >= born && u < 0.5) return 1;
    return shutterWeight(u);
}

/**
 * Where something at `(x, y)` moving at `(vx, vy)` is at the opening and the
 * closing of an exposure of `dt` ending now, relative to a camera moving at
 * `(cvx, cvy)`. Ending now, so a round's tip is where it is: one about to hit
 * stops short of the hull, rather than lying over it.
 */
export function exposureEnds(
    x: number,
    y: number,
    vx: number,
    vy: number,
    cvx: number,
    cvy: number,
    dt: number,
): { x0: number; y0: number; x1: number; y1: number } {
    return { x0: x - (vx - cvx) * dt, y0: y - (vy - cvy) * dt, x1: x, y1: y };
}

/**
 * A streak's ends with the trailing one held at the point the round left: a
 * round younger than a step has only been in flight for part of the exposure,
 * and the rest of its streak would be drawn back down the barrel that fired it.
 * A burst's fragments, made at the end of a step, have no streak on their first
 * frame and run out from the burst on their second. Along
 * the round's own velocity, so a camera panning across does not move the cut;
 * a round wholly behind it, not yet out of the barrel, is drawn as nothing.
 * One further from it than it goes in the exposure's `dt` is left whole, as it may
 * have been turned back towards it.
 */
export function clipToStart(
    ends: { x0: number; y0: number; x1: number; y1: number },
    startX: number,
    startY: number,
    vx: number,
    vy: number,
    dt: number,
): { x0: number; y0: number; x1: number; y1: number } {
    if (length(ends.x1 - startX, ends.y1 - startY) > (1 + 1e-6) * length(vx, vy) * dt) return ends;
    // Either end: a camera panning faster than the round turns its streak round.
    const first = (ends.x0 - startX) * vx + (ends.y0 - startY) * vy;
    const second = (ends.x1 - startX) * vx + (ends.y1 - startY) * vy;
    if (!(first < 0) && !(second < 0)) return ends;
    return {
        x0: first < 0 ? startX : ends.x0,
        y0: first < 0 ? startY : ends.y0,
        x1: second < 0 ? startX : ends.x1,
        y1: second < 0 ? startY : ends.y1,
    };
}

/** The most moments a flash is drawn at in one exposure. */
export const MAX_FLASH_SAMPLES = 64;

/**
 * How many moments to draw a flash at: close enough that a hard-edged core
 * does not band, given how far it travels and how much it grows or shrinks on
 * screen.
 */
export function flashSamples(travelPx: number, growthPx: number, radiusPx: number): number {
    const spread = Math.max(Math.abs(travelPx), 2 * Math.abs(growthPx));
    const n = Math.ceil(spread / Math.max(radiusPx * 0.25, 1));
    return Math.min(MAX_FLASH_SAMPLES, Math.max(1, n));
}
