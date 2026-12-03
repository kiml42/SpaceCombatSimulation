/**
 * The view shaken by a big blast on the selected ship, as though seen from it:
 * as much as the blast is big beside the ship. Off where the browser asks for
 * less motion, and switchable in the pause menu. Only drawn: the battle is the same.
 */

/** The least energy a blast shakes the view for, J: about a heavy shell's hit. */
const BIG_BLAST = 20e6;
/** A blast's reach, m, per cube root of its energy in J: 20 MJ reaches about 5 m, a gigajoule 20 m. */
const BLAST_REACH = 0.02;
/** The most the view shakes, CSS pixels, and how fast a shake dies away, ms. */
const MOST_SHAKE_PX = 10;
const SHAKE_FADE_MS = 250;

export class Drama {
    /** Whether the player wants it; `active` also asks the browser. */
    on = true;
    private shake = 0;
    private shookAt = 0;

    /** Whether it is on and the browser has not asked for less motion. */
    get active(): boolean {
        return this.on && !reducedMotion();
    }

    /** A blast of `energy` J on the selected ship, `radius` m, at `now` ms, on a screen of `ratio` device pixels per CSS pixel. */
    blast(energy: number, radius: number, ratio: number, now: number): void {
        if (!this.active || energy < BIG_BLAST || !(radius > 0)) return;
        const px = MOST_SHAKE_PX * ratio * Math.min(1, (BLAST_REACH * Math.cbrt(energy)) / radius);
        if (px > this.shakeAt(now)) {
            this.shake = px;
            this.shookAt = now;
        }
    }

    /** How far to shift the view at `now` ms, canvas pixels: a jitter dying away. */
    offset(now: number): { x: number; y: number } {
        const size = this.shakeAt(now);
        if (!(size > 0.25)) return { x: 0, y: 0 };
        return { x: size * Math.sin(now * 0.071), y: size * Math.cos(now * 0.053) };
    }

    private shakeAt(now: number): number {
        return this.shake * Math.exp(-(now - this.shookAt) / SHAKE_FADE_MS);
    }
}

export function reducedMotion(): boolean {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}
