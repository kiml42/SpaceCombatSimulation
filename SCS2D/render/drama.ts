import type { Snapshot } from "../sim/index.js";
import type { Camera } from "./camera.js";

/**
 * What makes a big moment land on the battle view, without overdoing it: the
 * battle held for a moment when a core goes out, and the view shaken by a big
 * blast near its middle, as much as the blast is big on screen, so one far off
 * or zoomed out from barely registers. Off where the browser asks for less
 * motion, and switchable in the pause menu. Only drawn: the battle is the same.
 */

/** How long a core going out holds the battle, ms of the wall clock. */
const HOLD_MS = 120;
/** The least time between holds, ms, so a battle losing cores every frame still runs at its speed. */
const HOLD_GAP_MS = 2000;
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
    private holdUntil = -Infinity;
    private shake = 0;
    private shookAt = 0;
    private time = -1;
    private readonly cores = new Map<number, number>();

    /** Whether it is on and the browser has not asked for less motion. */
    get active(): boolean {
        return this.on && !reducedMotion();
    }

    /** A blast at world (`x`, `y`) of `energy` J, seen through `camera` on a canvas this size, at `now` ms. */
    blast(x: number, y: number, energy: number, camera: Camera, widthPx: number, heightPx: number, ratio: number, now: number): void {
        if (!this.active || energy < BIG_BLAST) return;
        const dx = (x - camera.x) * camera.scale;
        const dy = (y - camera.y) * camera.scale;
        // All of it at the middle of the view, none at its edge.
        const near = Math.max(0, 1 - Math.hypot(dx, dy) / (0.5 * Math.hypot(widthPx, heightPx)));
        const looks = BLAST_REACH * Math.cbrt(energy) * camera.scale;
        const px = Math.min(MOST_SHAKE_PX * ratio, 0.5 * looks) * near;
        const left = this.shakeAt(now);
        if (px > left) {
            this.shake = px;
            this.shookAt = now;
        }
    }

    /** Look at what is shown at `now` ms: a core gone out since the last look holds the battle. */
    watch(snapshot: Snapshot, now: number): void {
        // Wound back or started again: what was out may be working, and nothing has just gone.
        const fresh = snapshot.time > this.time;
        if (snapshot.time < this.time) this.cores.clear();
        this.time = snapshot.time;
        for (let i = 0; i < snapshot.shipCount; i++) {
            const ship = snapshot.ships[i]!;
            const working = ship.coresWorking === undefined ? ship.currentStructure.cores.length : ship.coresWorking.filter(Boolean).length;
            const was = this.cores.get(ship.body);
            if (fresh && was !== undefined && working < was && this.active && now >= this.holdUntil + HOLD_GAP_MS)
                this.holdUntil = now + HOLD_MS;
            this.cores.set(ship.body, working);
        }
    }

    /** Whether the battle is held at `now` ms. */
    holding(now: number): boolean {
        return now < this.holdUntil;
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
