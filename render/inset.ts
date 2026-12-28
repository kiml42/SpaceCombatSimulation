import type { Camera } from "./camera.js";

/**
 * Where to show a ship close up, in a small window over the battle view, when
 * the view itself does not: the ship is off screen, or too small on it to
 * read. DOM-free arithmetic, so it is unit-tested; `canvas2d.ts` draws it.
 *
 * A window goes as near its ship as it can: over it, if the ship is on screen
 * but small, and against the edge it is beyond, if it is off screen — so
 * where the window is says where the ship is. Where a line is drawn to an off
 * screen ship, that is where the line leaves the view.
 */

/** A window, canvas pixels from the top left. */
export interface InsetRect {
    x: number;
    y: number;
    size: number;
}

export interface Inset extends InsetRect {
    /** The body it shows. */
    readonly body: number;
    /** The camera it is drawn with, centred on its ship. */
    readonly camera: Camera;
    /** Screen bearing from the window's centre to its ship, radians, y down; null when it covers the ship. */
    readonly toward: number | null;
    /** Whether it is of the FTL probe, or where that will come, when `body` is -1. */
    readonly probe?: boolean;
}

/** The part of the view windows are kept to, canvas pixels: all of it unless something covers its edges. */
export interface InsetArea {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/** What placing a window needs of the ship it shows. */
export interface InsetShip {
    readonly body: number;
    readonly x: number;
    readonly y: number;
    readonly vx: number;
    readonly vy: number;
    /** Hull radius, m. */
    readonly radius: number;
    /** Where it is on the view, canvas pixels from the top left, where that is not simply where `camera` puts it. */
    readonly at?: ViewPoint;
    /** The line drawn between it and the other ship shown, if there is one, from this ship's end; canvas pixels. */
    readonly line?: readonly ViewPoint[];
}

/** A point on the view, canvas pixels from the top left. */
export interface ViewPoint {
    readonly x: number;
    readonly y: number;
}

export interface InsetSettings {
    /**
     * Canvas pixels a metre in every window between `least` and `most`, so two
     * ships shown close up are shown to scale. A window is as big as that makes
     * its ship, within those bounds; one held to a bound is zoomed to fit it.
     */
    readonly zoom: number;
    /** Smallest and largest side of a window, canvas pixels. */
    readonly least: number;
    readonly most: number;
    /** Gap kept from the view's edge and between windows, canvas pixels. */
    readonly margin: number;
    /** A ship drawn smaller across than this, canvas pixels, is too small to read. */
    readonly smallest: number;
    /** How many times bigger a window must show a ship on screen than the view does, to be worth showing. */
    readonly gain: number;
}

/** How much of a window's half-width the ship's radius fills. */
const FILL = 0.7;

/** Where a world point lands on a view, canvas pixels from the top left. */
export function onScreen(camera: Camera, widthPx: number, heightPx: number, x: number, y: number): ViewPoint {
    return { x: widthPx / 2 + (x - camera.x) * camera.scale, y: heightPx / 2 - (y - camera.y) * camera.scale };
}

function clamp(value: number, low: number, high: number): number {
    return high < low ? (low + high) / 2 : Math.min(high, Math.max(low, value));
}

/** The first point along `line` that is in `area`, or null if none of it is. */
function firstIn(line: readonly ViewPoint[], area: InsetArea): ViewPoint | null {
    for (let i = 1; i < line.length; i++) {
        const { x, y } = line[i - 1]!;
        const dx = line[i]!.x - x;
        const dy = line[i]!.y - y;
        let from = 0;
        let to = 1;
        // Cut to between each pair of the area's edges in turn.
        for (const [start, along, low, high] of [
            [x, dx, area.left, area.right],
            [y, dy, area.top, area.bottom],
        ] as const) {
            if (along === 0) {
                if (start < low || start > high) to = -1;
                continue;
            }
            const a = (low - start) / along;
            const b = (high - start) / along;
            from = Math.max(from, Math.min(a, b));
            to = Math.min(to, Math.max(a, b));
        }
        if (from <= to) return { x: x + dx * from, y: y + dy * from };
    }
    return null;
}

/**
 * The window for one ship, or null if the view shows it well enough: within
 * `area`, and at least `smallest` across.
 */
export function insetFor(
    ship: InsetShip,
    camera: Camera,
    widthPx: number,
    heightPx: number,
    settings: InsetSettings,
    area: InsetArea = { left: 0, top: 0, right: widthPx, bottom: heightPx },
): Inset | null {
    const { zoom, least, most, margin, smallest, gain } = settings;
    const at = ship.at ?? onScreen(camera, widthPx, heightPx, ship.x, ship.y);
    const off = at.x < area.left || at.x > area.right || at.y < area.top || at.y > area.bottom;
    const drawn = 2 * ship.radius * camera.scale;
    if (!off && drawn >= smallest) return null;
    const radius = Math.max(ship.radius, 0.1);
    const size = clamp((2 * radius * zoom) / FILL, least, most);
    if (!off && size * FILL < gain * drawn) return null;
    const half = size / 2;
    // Where the window's centre may be.
    const room = {
        left: area.left + margin + half,
        top: area.top + margin + half,
        right: area.right - margin - half,
        bottom: area.bottom - margin - half,
    };
    // On the line to it, if any of that is in view: else as near it as fits.
    const line = off ? (ship.line ?? []) : [];
    const near = firstIn(line, room) ?? firstIn(line, area) ?? at;
    const cx = clamp(near.x, room.left, room.right);
    const cy = clamp(near.y, room.top, room.bottom);
    return {
        body: ship.body,
        x: cx - half,
        y: cy - half,
        size,
        camera: { x: ship.x, y: ship.y, scale: (half * FILL) / radius, vx: ship.vx, vy: ship.vy },
        toward: off ? Math.atan2(at.y - cy, at.x - cx) : null,
    };
}

/** Whether two windows, each with `margin` round it, overlap. */
function overlap(a: InsetRect, b: InsetRect, margin: number): boolean {
    return a.x < b.x + b.size + margin && b.x < a.x + a.size + margin && a.y < b.y + b.size + margin && b.y < a.y + a.size + margin;
}

/**
 * Move `moving` off `fixed`, the shorter way along whichever axis is
 * shorter, staying inside the view; the other way along that axis if the
 * shorter way would leave it. With `toward`, a screen bearing, not back
 * against it unless there is no other way.
 */
export function separate(
    fixed: InsetRect,
    moving: InsetRect,
    widthPx: number,
    heightPx: number,
    margin: number,
    area: InsetArea = { left: 0, top: 0, right: widthPx, bottom: heightPx },
    toward: number | null = null,
): void {
    if (!overlap(fixed, moving, margin)) return;
    const gap = moving.size + margin;
    const back = (option: { axis: "x" | "y"; to: number }): number => {
        if (toward === null) return 0;
        const along = option.axis === "x" ? Math.cos(toward) : Math.sin(toward);
        return Math.sign(option.to - moving[option.axis]) * along < -0.5 ? 1 : 0;
    };
    const options = [
        { axis: "x" as const, to: fixed.x - gap, low: area.left, high: area.right },
        { axis: "x" as const, to: fixed.x + fixed.size + margin, low: area.left, high: area.right },
        { axis: "y" as const, to: fixed.y - gap, low: area.top, high: area.bottom },
        { axis: "y" as const, to: fixed.y + fixed.size + margin, low: area.top, high: area.bottom },
    ]
        .filter((option) => option.to >= option.low + margin && option.to + moving.size <= option.high - margin)
        .sort((a, b) => back(a) - back(b) || Math.abs(a.to - moving[a.axis]) - Math.abs(b.to - moving[b.axis]));
    const best = options[0];
    if (best !== undefined) moving[best.axis] = best.to;
}

/**
 * The windows for the selected ship and what it is fighting, each only where
 * it is needed, each moved off those before it, and off `placed`, where they would overlap.
 * One for a ship off screen is moved off any of `ships` the view shows well enough, too.
 */
export function insetsFor(
    ships: readonly InsetShip[],
    camera: Camera,
    widthPx: number,
    heightPx: number,
    settings: InsetSettings,
    area: InsetArea = { left: 0, top: 0, right: widthPx, bottom: heightPx },
    placed: readonly Inset[] = [],
): Inset[] {
    const insets: Inset[] = [...placed];
    const wanted = ships.map((ship) => ({
        ship,
        at: ship.at ?? onScreen(camera, widthPx, heightPx, ship.x, ship.y),
        inset: insetFor(ship, camera, widthPx, heightPx, settings, area),
    }));
    for (const { at, inset } of wanted) {
        if (inset === null) continue;
        const { toward } = inset;
        if (toward !== null)
            for (const { ship: other, at: middle, inset: its } of wanted) {
                if (its !== null) continue;
                // No more than its middle, for a big one: clear of the whole of it could be a long way off the line.
                const size = Math.min(2 * other.radius * camera.scale, inset.size);
                const shown = { x: middle.x - size / 2, y: middle.y - size / 2, size };
                separate(shown, inset, widthPx, heightPx, settings.margin, area, toward);
            }
        for (const before of insets) separate(before, inset, widthPx, heightPx, settings.margin, area);
        const half = inset.size / 2;
        insets.push(toward === null ? inset : { ...inset, toward: Math.atan2(at.y - inset.y - half, at.x - inset.x - half) });
    }
    return insets;
}

/** What `insetAt` finds at the close-up of where the FTL probe will come, which has no body yet. */
export const PROBE_COMING = -2;

/** The body whose window holds a canvas point, `PROBE_COMING`, or -1 for no window; the window placed last is on top. */
export function insetAt(insets: readonly Inset[], x: number, y: number): number {
    for (let i = insets.length - 1; i >= 0; i--) {
        const inset = insets[i]!;
        if (x >= inset.x && x <= inset.x + inset.size && y >= inset.y && y <= inset.y + inset.size)
            return inset.body < 0 ? PROBE_COMING : inset.body;
    }
    return -1;
}

/** A range for a window's label: metres to a kilometre, then kilometres to three figures. */
export function describeRange(metres: number): string {
    if (metres < 1000) return `${Math.round(metres)} m`;
    return `${Number((metres / 1000).toPrecision(3))} km`;
}

/** A label's centre, canvas pixels. */
export interface LabelAt {
    x: number;
    y: number;
}

/** How far a `w` by `h` box reaches from its centre along the unit direction `ux`, `uy`. */
function reach(ux: number, uy: number, w: number, h: number): number {
    return (Math.abs(ux) * w) / 2 + (Math.abs(uy) * h) / 2;
}

/**
 * A `w` by `h` label on the line from a ship towards its target, just past
 * the ship: `start` canvas pixels out from the ship's centre and `gap` more,
 * but never past the middle of a line `length` long, so it stays with the
 * ship it belongs to. `ux`, `uy` is the line's direction on screen.
 */
export function labelAlong(
    x: number,
    y: number,
    ux: number,
    uy: number,
    start: number,
    length: number,
    w: number,
    h: number,
    gap: number,
): LabelAt {
    const out = Math.min(start + gap + reach(ux, uy, w, h), length / 2);
    return { x: x + ux * out, y: y + uy * out };
}

/**
 * A `w` by `h` label just outside a window, on the side facing `toward` (a
 * screen bearing, y down), `gap` clear of it — where a line from the window
 * to what it points at would leave it. Kept in the view, or `area` of it; where that would
 * cover the window or one of `others`, the next side round towards `toward`.
 */
export function labelBeside(
    box: InsetRect,
    toward: number,
    w: number,
    h: number,
    gap: number,
    widthPx: number,
    heightPx: number,
    others: readonly InsetRect[] = [],
    area: InsetArea = { left: 0, top: 0, right: widthPx, bottom: heightPx },
): LabelAt {
    const half = box.size / 2;
    const cx = box.x + half;
    const cy = box.y + half;
    const keep = (at: LabelAt): LabelAt => ({
        x: clamp(at.x, area.left + w / 2, area.right - w / 2),
        y: clamp(at.y, area.top + h / 2, area.bottom - h / 2),
    });
    const covers = (at: LabelAt, r: InsetRect): boolean =>
        at.x + w / 2 > r.x && at.x - w / 2 < r.x + r.size && at.y + h / 2 > r.y && at.y - h / 2 < r.y + r.size;
    const clear = (at: LabelAt): boolean => !covers(at, box) && others.every((other) => !covers(at, other));
    const beside = (bearing: number): LabelAt => {
        const ux = Math.cos(bearing);
        const uy = Math.sin(bearing);
        const out = half / Math.max(Math.abs(ux), Math.abs(uy)) + gap + reach(ux, uy, w, h);
        return keep({ x: cx + ux * out, y: cy + uy * out });
    };
    const facing = beside(toward);
    if (clear(facing)) return facing;
    // The four sides, nearest to facing first.
    const turn = (a: number): number => Math.abs(Math.atan2(Math.sin(a - toward), Math.cos(a - toward)));
    const sides = [0, Math.PI / 2, Math.PI, -Math.PI / 2].sort((a, b) => turn(a) - turn(b));
    for (const side of sides) {
        const at = beside(side);
        if (clear(at)) return at;
    }
    return facing;
}
