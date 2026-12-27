import { PROBE_RADIUS, type ProbeView } from "../sim/index.js";
import { ringSegments, type Segments } from "./backdrop.js";
import type { Camera } from "./camera.js";
import type { Light } from "./light.js";

/**
 * How an FTL probe looks: two square pyramids base to base with a sphere
 * between them, one pointing straight up and the other straight down, each of
 * grey bars along its edges with glowing white faces between them, and turning
 * opposite ways. From above that is the top one, with the corners of the
 * other's base out past its sides as they turn, which is what is drawn here;
 * render/three/probe3d.ts models it all. And the circle it takes, and how
 * long until it comes or goes.
 */

/** The faces' colour, their light's, and the circle's. */
export const PROBE_WHITE = "#ffffff";
/** How far the faces' light reaches, m, how bright it is on what is near, and how bright its glow is. */
export const PROBE_LIGHT_REACH = 4 * PROBE_RADIUS;
export const PROBE_LIGHT = 0.6;
export const PROBE_GLOW = 0.35;
export const BAR = "#7d8288";
/** The bars along the two of a pyramid's edges away from the light. */
const BAR_SHADED = "#565b61";
/** The same of the bottom pyramid's, from above: a shade darker, under the other. */
const UNDER_BAR = "#4a4e54";
const UNDER_BAR_SHADED = "#34383d";
/** How wide a bar is, m. */
export const BAR_WIDTH = 0.8;
/** How fast each pyramid turns, rad/s. */
const SPIN = 0.5;
/** The least it is drawn across, canvas pixels, however far off the view is. */
const LEAST_PX = 14;
const CIRCLE_PX = 1.5;
/** Half the size of the cross where it will come, canvas pixels. */
const CROSS_PX = 6;

/** How much bigger than it is to draw it, so it never gets too small to see. */
export function probeScale(metresToPx: number): number {
    return Math.max(1, LEAST_PX / (2 * PROBE_RADIUS * metresToPx));
}

/** How far round its top is at `time`, s; its bottom is as far the other way. */
export function probeTurn(time: number): number {
    return (time * SPIN) % (2 * Math.PI);
}

/** The probe from straight above: its top pyramid, point towards the viewer, over the base of its bottom one. */
export function drawProbe(ctx: CanvasRenderingContext2D, x: number, y: number, time: number, metresToPx: number, light?: Light): void {
    const size = probeScale(metresToPx);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    ctx.lineWidth = BAR_WIDTH;
    ctx.lineCap = "round";
    const turn = probeTurn(time);
    const from = light?.from ?? Math.PI / 2;
    drawPyramid(ctx, -turn, from, false);
    drawPyramid(ctx, turn, from, true);
    ctx.restore();
}

/** One pyramid from above, `turn` round and lit `from` that way: its base, with the edges up to its point if that is `up`. */
function drawPyramid(ctx: CanvasRenderingContext2D, turn: number, from: number, up: boolean): void {
    // To the bars' middles, so their outsides are as far out as the hull reaches.
    const reach = PROBE_RADIUS - BAR_WIDTH / 2;
    const corner = (k: number): [number, number] => [
        reach * Math.cos(turn + (k * Math.PI) / 2),
        reach * Math.sin(turn + (k * Math.PI) / 2),
    ];
    ctx.fillStyle = PROBE_WHITE;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
        if (k === 0) ctx.moveTo(...corner(k));
        else ctx.lineTo(...corner(k));
    }
    ctx.closePath();
    ctx.fill();
    const bar = (a: [number, number], b: [number, number], facing: number): void => {
        const lit = Math.cos(turn + facing - from) >= 0;
        ctx.strokeStyle = up ? (lit ? BAR : BAR_SHADED) : lit ? UNDER_BAR : UNDER_BAR_SHADED;
        ctx.beginPath();
        ctx.moveTo(...a);
        ctx.lineTo(...b);
        ctx.stroke();
    };
    for (let k = 0; k < 4; k++) bar(corner(k), corner(k + 1), ((k + 0.5) * Math.PI) / 2);
    if (up) for (let k = 0; k < 4; k++) bar(corner(k), [0, 0], (k * Math.PI) / 2);
}

/** The circle a probe destroys and carries off, with a cross in the middle until it comes. */
export function drawProbeCircle(ctx: CanvasRenderingContext2D, probe: ProbeView, metresToPx: number): void {
    ctx.strokeStyle = PROBE_WHITE;
    ctx.lineWidth = CIRCLE_PX / metresToPx;
    ctx.beginPath();
    ctx.arc(probe.x, probe.y, probe.radius, 0, 2 * Math.PI);
    ctx.stroke();
    if (!probe.coming) return;
    const arm = CROSS_PX / metresToPx;
    ctx.beginPath();
    ctx.moveTo(probe.x - arm, probe.y);
    ctx.lineTo(probe.x + arm, probe.y);
    ctx.moveTo(probe.x, probe.y - arm);
    ctx.lineTo(probe.x, probe.y + arm);
    ctx.stroke();
}

/** Its circle as lines, metres from the camera's point: a pixel wide however far off, as 3D would draw the far side of a stroke too thin to see. */
export function probeSegments(out: Segments, probe: ProbeView, camera: Camera): void {
    const cx = probe.x - camera.x;
    const cy = probe.y - camera.y;
    const n = ringSegments(probe.radius * camera.scale);
    const at = (k: number): [number, number] => {
        const a = (k / n) * 2 * Math.PI;
        return [cx + probe.radius * Math.cos(a), cy + probe.radius * Math.sin(a)];
    };
    for (let k = 0; k < n; k++) out.add(...at(k), ...at(k + 1));
}

/** How long until it comes or leaves, as "FTL probe arrives in 0:09". */
export function probeCountdown(probe: ProbeView): string {
    // Not a step's rounding over a whole second.
    const seconds = Math.max(0, Math.ceil(probe.seconds - 1e-6));
    const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    return `FTL probe ${probe.coming ? "arrives" : "leaves"} in ${clock}`;
}
