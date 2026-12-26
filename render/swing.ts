import type { Camera } from "./camera.js";
import { toFrame, fromFrame, type Frame } from "./frame.js";

/**
 * Swinging a view of a battle round, so a ship at any angle is brought square
 * on where something else is to show it, and back. DOM-free, so it is
 * unit-tested.
 */

/** A point of the world, where on the page it is to be, CSS pixels, at what scale, and the bearing that points right there. */
export interface Seat {
    readonly x: number;
    readonly y: number;
    readonly angle: number;
    /** CSS pixels a metre. */
    readonly scale: number;
    readonly left: number;
    readonly top: number;
}

/** How long a swing takes, seconds. */
export const SWING_S = 0.9;

/** What a camera turned part of the way to a seat draws: the battle in a frame of its own, through a camera in that frame. */
export interface Swung {
    readonly frame: Frame;
    readonly camera: Camera;
}

/** Slow to start and to stop, 0 to 1. */
export function eased(share: number): number {
    const u = Math.min(1, Math.max(0, share));
    return u * u * (3 - 2 * u);
}

/**
 * `camera` taken `share` of the way to `seat`, on a view `middle` of which is
 * the point its camera is on, `ratio` canvas pixels to a CSS one. The seat's
 * point goes straight across the page, as the view zooms and turns about it.
 */
export function swungTo(camera: Camera, seat: Seat, middle: { left: number; top: number }, ratio: number, share: number): Swung {
    // The shorter way round.
    const angle = Math.atan2(Math.sin(seat.angle), Math.cos(seat.angle)) * share;
    const scale = camera.scale * ((seat.scale * ratio) / camera.scale) ** share;
    const mix = (from: number, to: number): number => from + (to - from) * share;
    // Canvas pixels right and up from the middle of the view.
    const right = mix((seat.x - camera.x) * camera.scale, (seat.left - middle.left) * ratio);
    const up = mix((seat.y - camera.y) * camera.scale, (middle.top - seat.top) * ratio);
    const centre = fromFrame({ x: seat.x, y: seat.y, angle }, -right / scale, -up / scale);
    const frame = { ...centre, angle };
    const moving = toFrame({ x: 0, y: 0, angle }, camera.vx ?? 0, camera.vy ?? 0);
    // The world's grid is gone before the frame's own is drawn in its place.
    return { frame, camera: { x: 0, y: 0, scale, vx: moving.x, vy: moving.y, frame, worldGrid: 1 - share } };
}
