import type { JumpView, Snapshot } from "../sim/index.js";
import { gridStep, type Camera } from "./camera.js";
import { fromFrame, turned, type Frame } from "./frame.js";

/**
 * What a battle is drawn over — the field, the grid and the wells — as line
 * segments, so that a renderer of either kind draws the same lines. DOM-free,
 * so it is unit-tested.
 */

export const BACKGROUND = "#0b0f16";
export const GRID = "#161d29";
export const WELL = "#3a4e7a";

/** The pulls, m/s², a well's rings are drawn at. */
export const WELL_PULLS = [1, 0.1] as const;
/** Half a well's centre cross, canvas pixels: sized on screen so it stays visible at any zoom. */
export const WELL_ARM_PX = 8;

/** Screen pixels a ring's chord spans at most. */
const RING_CHORD_PX = 4;
const MIN_RING_SEGMENTS = 24;
const MAX_RING_SEGMENTS = 720;

/**
 * Line segments as `x0, y0, x1, y1` in metres from the camera: relative to it
 * rather than to the world's origin, so a 32-bit float on the GPU keeps a
 * battle fought far out as steady as one fought at home.
 */
export class Segments {
    data = new Float32Array(4096);
    count = 0;

    clear(): void {
        this.count = 0;
    }

    add(x0: number, y0: number, x1: number, y1: number): void {
        if ((this.count + 1) * 4 > this.data.length) {
            const grown = new Float32Array(this.data.length * 2);
            grown.set(this.data);
            this.data = grown;
        }
        const k = this.count * 4;
        this.data[k] = x0;
        this.data[k + 1] = y0;
        this.data[k + 2] = x1;
        this.data[k + 3] = y1;
        this.count++;
    }
}

/** The grid lines over a `widthPx` by `heightPx` view, as `drawGrid` in canvas2d.ts lays them. */
export function gridSegments(out: Segments, camera: Camera, widthPx: number, heightPx: number): void {
    if (camera.frame !== undefined && camera.worldGrid !== undefined) {
        worldGridSegments(out, camera, camera.frame, Math.hypot(widthPx, heightPx));
        return;
    }
    const step = gridStep(camera.scale);
    const halfW = widthPx / 2 / camera.scale;
    const halfH = heightPx / 2 / camera.scale;
    const x0 = Math.floor((camera.x - halfW) / step) * step;
    const x1 = camera.x + halfW;
    const y0 = Math.floor((camera.y - halfH) / step) * step;
    const y1 = camera.y + halfH;
    for (let x = x0; x <= x1; x += step) out.add(x - camera.x, y0 - camera.y, x - camera.x, y1 - camera.y);
    for (let y = y0; y <= y1; y += step) out.add(x0 - camera.x, y - camera.y, x1 - camera.x, y - camera.y);
}

/** The world's own grid, over a picture in `frame`: the square of it that takes in a view `acrossPx` corner to corner. */
function worldGridSegments(out: Segments, camera: Camera, frame: Frame, acrossPx: number): void {
    const { x, y } = fromFrame(frame, camera.x, camera.y);
    const from = out.count;
    gridSegments(out, { x, y, scale: camera.scale }, acrossPx, acrossPx);
    for (let k = from * 4; k < out.count * 4; k += 2) {
        const at = turned(frame, out.data[k]!, out.data[k + 1]!);
        out.data[k] = at.x;
        out.data[k + 1] = at.y;
    }
}

/** The grid's colour through `camera`, faded into the background as the world's gives way to a frame's own. */
export function gridColour(camera: Camera): string {
    const share = camera.worldGrid ?? 1;
    const channel = (k: number): string => {
        const [from, to] = [BACKGROUND, GRID].map((hex) => Number.parseInt(hex.slice(k, k + 2), 16)) as [number, number];
        return Math.round(from + (to - from) * share)
            .toString(16)
            .padStart(2, "0");
    };
    return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/** Beyond the circle of the FTL probe a battle left with, where there is no space at all. */
export const BEYOND = "#ffffff";

/** The circle of the FTL probe this battle left with, which is all the space there is, or null in ordinary space. */
export function bubbleOf({ jump }: Pick<Snapshot, "jump">): JumpView | null {
    return jump !== null && jump.along ? jump : null;
}

/** Corners round the edge of a bubble, enough that it looks round. */
export function bubbleCorners(bubble: JumpView, camera: Camera): number {
    return ringSegments(bubble.radius * camera.scale);
}

/** Spokes at the middle of a bubble's grid; they double wherever they get twice as far apart as its rings are. */
const SPOKES = 8;

/** The grid in a bubble, in place of the square one: rings about the probe, and spokes, over a view `acrossPx` corner to corner. */
export function bubbleSegments(out: Segments, bubble: JumpView, camera: Camera, acrossPx: number): void {
    const cx = bubble.x - camera.x;
    const cy = bubble.y - camera.y;
    const step = gridStep(camera.scale);
    const reach = acrossPx / 2 / camera.scale;
    const away = Math.hypot(cx, cy);
    const nearest = Math.max(0, away - reach);
    if (nearest >= bubble.radius) return;
    const furthest = Math.min(bubble.radius, away + reach);
    for (let r = Math.max(1, Math.ceil(nearest / step)) * step; r < furthest; r += step) {
        const n = ringSegments(r * camera.scale);
        const seen = reach + (2 * Math.PI * r) / n;
        let px = cx + r;
        let py = cy;
        for (let k = 1; k <= n; k++) {
            const a = (k / n) * 2 * Math.PI;
            const qx = cx + r * Math.cos(a);
            const qy = cy + r * Math.sin(a);
            if (Math.hypot(qx, qy) <= seen) out.add(px, py, qx, qy);
            px = qx;
            py = qy;
        }
    }
    // Turned with the world, where the picture is in a ship's frame.
    const turn = -(camera.frame?.angle ?? 0);
    for (let n = SPOKES, from = 0; from < furthest; n *= 2) {
        for (let k = 0; k < n; k++) {
            // Those it had half as many of are already there.
            if (n > SPOKES && k % 2 === 0) continue;
            const a = turn + (k / n) * 2 * Math.PI;
            const c = Math.cos(a);
            const s = Math.sin(a);
            // How far the line it is on passes from the middle of the view.
            if (Math.abs(cx * s - cy * c) > reach) continue;
            out.add(cx + from * c, cy + from * s, cx + bubble.radius * c, cy + bubble.radius * s);
        }
        from = Math.ceil(n / Math.PI) * step;
    }
}

/** Each well's rings and centre cross, as `drawWells` in canvas2d.ts draws them. */
export function wellSegments(out: Segments, snapshot: Snapshot, camera: Camera): void {
    for (let i = 0; i < snapshot.wells.length; i++) {
        const well = snapshot.wells[i]!;
        const cx = well.x - camera.x;
        const cy = well.y - camera.y;
        for (const pull of WELL_PULLS) {
            // r where gm/r² is `pull`.
            const r = Math.sqrt(well.gm / pull);
            const n = ringSegments(r * camera.scale);
            let px = cx + r;
            let py = cy;
            for (let k = 1; k <= n; k++) {
                const a = (k / n) * 2 * Math.PI;
                const qx = cx + r * Math.cos(a);
                const qy = cy + r * Math.sin(a);
                out.add(px, py, qx, qy);
                px = qx;
                py = qy;
            }
        }
        const arm = WELL_ARM_PX / camera.scale;
        out.add(cx - arm, cy, cx + arm, cy);
        out.add(cx, cy - arm, cx, cy + arm);
    }
}

/** Chords for a ring `radiusPx` across on screen, enough that none is seen as straight. */
export function ringSegments(radiusPx: number): number {
    const n = Math.ceil((2 * Math.PI * radiusPx) / RING_CHORD_PX);
    return Math.min(MAX_RING_SEGMENTS, Math.max(MIN_RING_SEGMENTS, n));
}
