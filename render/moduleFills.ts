import { armKnuckles, armLinks, clawFront } from "./clawArms.js";
import {
    bayDoor,
    bayWall,
    engineGeometry,
    hullMountGeometry,
    isHullMount,
    isMagnetic,
    LANCE_BASE_SHARE,
    LANCE_PRONG_SHARE,
    shapeOf,
    type ModuleSpec,
    type ModuleStats,
    type ShipDesign,
    type ShipView,
    WARHEAD_BACKBLAST_FRAGMENTS,
    WARHEAD_BACKBLAST_SPREAD,
    WARHEAD_SIDE_FRAGMENTS,
    warheadBurst,
    warheadFragments,
    warheadSideBearing,
    warheadSideGrade,
    warheadSpread,
} from "../sim/index.js";
import { engineLayout } from "./engineLayout.js";
import { hullBlockPolygon, hullFrontPolygon, hullMountOutline } from "./hullMountShape.js";
import { BARE_TEAM, type Palette } from "./teams.js";

/**
 * The solid shape of each module, as polygons in its own frame, and the
 * colour and strength it is filled with: what both renderers fill, so a hull
 * drawn by Canvas2D and by Pixi (render/hullLayer.ts) is the same hull. What is
 * drawn over the fill — gauges, berths, a pad's landing square — stays with
 * the renderer that draws it. DOM-free, so it is unit-tested.
 */

/** A claw's arms' links, bare steel, and the knuckles they turn on. */
export const CLAW_ARM = "#8b919a";
export const CLAW_KNUCKLE = "#565b63";
/** Corners round a knuckle. */
const KNUCKLE_CORNERS = 10;
/**
 * How far a nub reaches into the gap, as a share of half of it, and how wide
 * it is at its root and its tip, as shares of the space between nubs.
 */
const LANCE_NUB_REACH = 0.3;
const LANCE_NUB_ROOT = 0.6;
const LANCE_NUB_TIP = 0.25;
/** Nubs along each prong. */
const LANCE_NUBS = 6;
/** A gun's barrels, and a lance's nubs, the same bronze across the weapons. */
export const BARREL = "#8f6f25";

/**
 * How wide a warhead's fragment lines are at reinforcement 1, as a share of its
 * shorter side. They thicken with its walls, which are its casing, so how much
 * of it is fragments and how much charge shows; never past `WARHEAD_LINE_MOST`.
 */
const WARHEAD_LINE_SHARE = 0.06;
const WARHEAD_LINE_MOST = 0.15;
/** The most lines each arc is drawn as, and an all-round burst: fewer where they would not fit. */
const WARHEAD_FAN_LINES = 10;
const WARHEAD_RING_LINES = 12;
/** Lines down each side, outside the arcs. */
const WARHEAD_SIDE_LINES = 4;
/** How far short of the middle the lines start at least, as a share of the shorter half side. */
const WARHEAD_LINE_HUB = 0.2;
/** The hull left between a line's end and the module's edge, as a share of the line's width. */
const WARHEAD_LINE_GAP = 0.5;
/** How much further in from the edge the longest stops, as a share of the shorter half side. */
const WARHEAD_LINES_INSET = 0.12;
/** The hull left between neighbouring lines where they come closest, as a share of their width. */
const WARHEAD_LINES_APART = 0.4;
/** How far towards the edge the lines may stop to keep apart before they narrow instead, as a share of the shorter half side. */
const WARHEAD_LINES_HUB_MOST = 0.6;
/** The narrowest an arc's lines may be drawn to keep apart, as a share of their width, before there are fewer of them. */
const WARHEAD_LINES_THINNEST = 0.6;

/** A warhead's lines (`warheadLines`): x0, y0 (outer), x1, y1 (inner) for each in `ends`, and each one's width. */
export interface WarheadLines {
    ends: number[];
    widths: number[];
}

/** Stand-in stats for `warheadBurst`, whose shares and ratios are all the lines need. */
const UNIT_STATS = { structureMass: 1, fuel: 1 } as ModuleStats;

/**
 * A warhead's bronze lines, in its own frame, out from near its middle along a
 * few of the bearings its fragments fly at, as it throws them (`warheadBurst`):
 * a spray's arc ahead and its mirror behind, their outer lines at the arcs'
 * edges; a slug's slug down its centre line, its jet in front of it, and its back plate's arc behind; and down
 * each side, outside the arcs (`warheadSideGrade`). A spray whose arcs meet is
 * drawn as spokes all round. Each is as long as its fragments are fast and as
 * thick as their calibre, the cube root of their mass, the thickest as thick as
 * its casing, so the lines show how hard it throws each way.
 */
export function warheadLines(spec: ModuleSpec): WarheadLines {
    const fragments = warheadFragments(spec);
    const spread = warheadSpread(spec);
    const burst = warheadBurst(spec, UNIT_STATS, 1, 1);
    const l = spec.length / 2;
    const w = spec.width / 2;
    const short = Math.min(l, w);
    const share = WARHEAD_LINE_SHARE * (spec.reinforcement ?? 1);
    const full = 2 * short * (share < WARHEAD_LINE_MOST ? share : WARHEAD_LINE_MOST);
    const far = short * WARHEAD_LINES_HUB_MOST;
    const slug = fragments === 1;
    // Bearing, calibre and speed of each.
    const lines: [number, number, number][] = [];
    if (!slug && spread >= Math.PI) {
        const count = Math.min(fragments * 2, WARHEAD_RING_LINES);
        for (let k = 0; k < count; k++) lines.push([(k / count) * 2 * Math.PI, Math.cbrt(burst.each), burst.speed]);
    } else {
        // The arcs: a spray's both ways, or a slug's back plate behind it and its slug ahead.
        const arc = slug ? WARHEAD_BACKBLAST_SPREAD : spread;
        const behind = slug ? WARHEAD_BACKBLAST_FRAGMENTS : fragments;
        const calibre = Math.cbrt(burst.backEach);
        const most = Math.max(calibre, Math.cbrt(slug ? burst.slugEach : burst.each));
        let count = Math.max(1, Math.min(behind, WARHEAD_FAN_LINES));
        // Fewer where they would crowd at `far` so much they would narrow past `WARHEAD_LINES_THINNEST`.
        for (; count > 2; count--) {
            const chord = 2 * Math.sin(arc / (count - 1) / 2);
            const width = (full * calibre) / most;
            if ((far * chord) / (1 + WARHEAD_LINES_APART) >= width * WARHEAD_LINES_THINNEST) break;
        }
        for (let k = 0; k < count; k++) {
            const off = count === 1 ? 0 : (k / (count - 1) - 0.5) * arc;
            lines.push([Math.PI + off, calibre, burst.backSpeed]);
            if (!slug) lines.push([off, calibre, burst.speed]);
        }
        if (slug) lines.push([0, Math.cbrt(burst.slugEach), burst.slugSpeed]);
        // The sides, each as heavy and as fast as an arc's edge fragment times its grade.
        const slots = WARHEAD_SIDE_FRAGMENTS / 2;
        for (let j = 0; j < WARHEAD_SIDE_LINES && burst.sideEach > 0; j++) {
            // Evenly along the run, not at whole slots, so the lines mirror as the blast does.
            const k = ((j + 0.5) / WARHEAD_SIDE_LINES) * slots - 0.5;
            const bearing = warheadSideBearing(fragments, spread, k);
            const grade = warheadSideGrade(fragments, k);
            const side: [number, number] = [Math.cbrt(burst.sideEach * grade), burst.sideSpeed * grade];
            // A spray's twin is opposite it; a slug's, mirrored across its axis.
            lines.push([bearing, ...side], [slug ? -bearing : bearing + Math.PI, ...side]);
        }
    }
    // A slug's jet, in front of its slug.
    let jet = slug ? Math.cbrt(burst.each) : 0;
    let thickest = jet;
    for (const [, calibre] of lines) thickest = Math.max(thickest, calibre);
    for (const line of lines) line[1] = thickest > 0 ? (full * line[1]) / thickest : full;
    jet = thickest > 0 ? (full * jet) / thickest : full;
    // Stopping far enough out that neighbours' round ends keep apart, or all narrower where that is too far.
    lines.sort((p, q) => norm(p[0]) - norm(q[0]));
    let hub = short * WARHEAD_LINE_HUB;
    for (const [, width] of lines) hub = Math.max(hub, width / 2);
    for (let i = 0; lines.length > 1 && i < lines.length; i++) {
        const [b0, w0] = lines[i]!;
        const [b1, w1] = lines[(i + 1) % lines.length]!;
        const gap = norm(b1 - b0) || 2 * Math.PI;
        const chord = 2 * Math.sin(Math.min(gap, Math.PI) / 2);
        hub = Math.max(hub, (((w0 + w1) / 2) * (1 + WARHEAD_LINES_APART)) / chord);
    }
    const narrow = hub > far ? far / hub : 1;
    if (narrow < 1) hub = far;
    const inset = short * WARHEAD_LINES_INSET;
    // One scale of speed to length for them all, as long as the tightest fits.
    let scale = Infinity;
    for (const [bearing, wide, speed] of lines) {
        if (!(speed > 0)) continue;
        const width = wide * narrow;
        const room = edgeAlong(bearing, l, w) - width / 2 - width * WARHEAD_LINE_GAP - inset - hub;
        scale = Math.min(scale, Math.max(0, room) / speed);
    }
    // A slug's slug and its jet end to end, a gap between their round ends.
    const lead = slug ? lines.find(([bearing]) => bearing === 0)! : null;
    const between = lead === null ? 0 : (lead[1] * narrow) / 2 + jet * narrow * (0.5 + WARHEAD_LINES_APART);
    if (lead !== null) {
        const room = l - jet * narrow * (0.5 + WARHEAD_LINE_GAP) - inset - hub - between;
        scale = Math.min(scale, Math.max(0, room) / (lead[2] + burst.speed));
    }
    if (!Number.isFinite(scale)) scale = 0;
    const ends: number[] = [];
    const widths: number[] = [];
    for (const [bearing, wide, speed] of lines) {
        const ux = Math.cos(bearing);
        const uy = Math.sin(bearing);
        const outer = hub + speed * scale;
        ends.push(ux * outer, uy * outer, ux * hub, uy * hub);
        widths.push(wide * narrow);
    }
    if (lead !== null) {
        const from = hub + lead[2] * scale + between;
        ends.push(from + burst.speed * scale, 0, from, 0);
        widths.push(jet * narrow);
    }
    return { ends, widths };
}

/** How far from the middle of an `l` by `w` half-sided box its edge is along `bearing`. */
function edgeAlong(bearing: number, l: number, w: number): number {
    const ux = Math.abs(Math.cos(bearing));
    const uy = Math.abs(Math.sin(bearing));
    return Math.min(ux > 1e-9 ? l / ux : Infinity, uy > 1e-9 ? w / uy : Infinity);
}

/** An angle brought into [0, 2π). */
function norm(angle: number): number {
    const turn = 2 * Math.PI;
    return ((angle % turn) + turn) % turn;
}

/** How much of a slipway's width each side rail takes, and of its length the feed block aft. */
const SLIPWAY_RAIL_SHARE = 0.12;
const SLIPWAY_FEED_SHARE = 0.25;

/** How big each arrow out of a hangar's door is, as a share of its smaller side, and how far either is from the middle, clear of the launch track. */
const BAY_ARROW_SHARE = 0.2;
const BAY_ARROW_GAP = 0.06;

/** How much of a port's length its collar is drawn as. */
export const PORT_COLLAR_SHARE = 0.3;
/** A port's collar's width as a share of its block's. */
export const PORT_COLLAR_WIDTH = 0.7;

/** An asteroid's kernel: darker than any rock, so what will be left once the rock is mined is plain. */
const KERNEL = "#3a3530";

/** What rock is drawn as by what it holds: white for ice, grey for ore, brown for the worthless rest. */
const ICE_RGB = [235, 240, 245] as const;
const ORE_RGB = [130, 132, 138] as const;
const WASTE_RGB = [110, 80, 55] as const;
const rockColours = new Map<string, string>();

function rockColour(ore: number, ice: number): string {
    // Quantised, so a field of wedges shares a handful of strings.
    const key = `${Math.round(ore * 20)},${Math.round(ice * 20)}`;
    let colour = rockColours.get(key);
    if (colour === undefined) {
        const o = Math.round(ore * 20) / 20;
        const i = Math.round(ice * 20) / 20;
        const w = Math.max(0, 1 - o - i);
        const mix = (k: 0 | 1 | 2): number => Math.round(ICE_RGB[k] * i + ORE_RGB[k] * o + WASTE_RGB[k] * w);
        colour = `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
        rockColours.set(key, colour);
    }
    return colour;
}

/** How faint a module no working core reaches is drawn, so a ship that lost one shows what went dark. */
const OUT_OF_REACH_ALPHA = 0.35;

/** One polygon to fill, its corners as x, y pairs in the module's frame. */
export interface Fill {
    colour: string;
    readonly points: number[];
}

/**
 * The colour a module is filled with, before what its kind fills in a colour
 * of its own: a core in the darkest of the team's colours, since shooting it
 * out is what leaves a hulk; rock by what it holds. A destroyed module keeps
 * its colours, sooted over (`render/wear.ts`).
 */
export function fillColour(spec: ModuleSpec, colours: Palette): string {
    if (spec.kind === "kernel") return KERNEL;
    if (spec.kind === "rock") return rockColour(spec.ore ?? 0, spec.ice ?? 0);
    // Structure is drawn in the hull's colour, thick or thin: its bevels and its
    // shadow say which it is.
    if (spec.kind === "structure" || spec.kind === "tank" || spec.kind === "hold" || spec.kind === "battery" || spec.kind === "warhead")
        return colours.hull;
    if (spec.kind === "core") return colours.pivot;
    // A deck, as a pad is, for its berth pads to stand out on.
    if (spec.kind === "robotBay") return colours.hull;
    return colours.trim;
}

/** Whether module `i` of a ship is whole and has all its fittings in: until then it is bare metal, and does nothing. */
export function isFitted(ship: ShipView, i: number): boolean {
    return (ship.fitted?.[i] ?? 1) >= 1 && ship.currentStructure.modules[i]?.shell === undefined;
}

/** The side module `i` is painted as: its own once fitted, bare metal until then, as its base and pattern are paint. */
export function paintedSide(ship: ShipView, i: number): number {
    return isFitted(ship, i) ? (ship.sides?.[i] ?? ship.team) : BARE_TEAM;
}

/** How strongly module `i` of a ship is filled: faint out of its cores' reach. */
export function fillAlpha(ship: ShipView, i: number): number {
    return ship.outOfReach?.[i] === true ? OUT_OF_REACH_ALPHA : 1;
}

/**
 * The polygons a module is filled as, into `out`, which is emptied first:
 * the box for most, its bells, chambers and pump for an engine, the block
 * alone for a hull gun (its barrel is drawn with the turrets), and so on.
 * `mounts`, from what stands beside it in its design (`drawnMounts`), are
 * filled after it in its colour.
 */
export function moduleFills(
    spec: ModuleSpec,
    colour: string,
    colours: Palette,
    integrity: number,
    out: Fill[],
    mounts: readonly (readonly number[])[] = NO_MOUNTS,
): void {
    out.length = 0;
    const l = spec.length / 2;
    const w = spec.width / 2;
    const box = (x0: number, y0: number, x1: number, y1: number, fill = colour): void => {
        out.push({ colour: fill, points: [x0, y0, x1, y0, x1, y1, x0, y1] });
    };
    const deck = colours.hull;
    if (spec.kind === "engine") {
        // Each bell flaring from its throat to the exit at -x: the throat is the
        // number the thrust is worked out from, so what the bell looks like is
        // what it does. A chamber on each, and the pump that feeds them.
        const engine = engineGeometry(spec);
        const layout = engineLayout(spec);
        const mouth = layout.mouth;
        const throat = engine.throatWidth / 2;
        const exit = drawnExit(engine, isMagnetic(spec));
        // A magnetic nozzle's bell stops short.
        const end = mouth - engine.bellLength;
        for (const across of layout.centres) {
            out.push({ colour: BELL, points: [mouth, across - throat, mouth, across + throat, end, across + exit, end, across - exit] });
        }
        if (isMagnetic(spec)) {
            // Bars either side of each nozzle carry the ring across the engine's aft
            // end, run behind the chamber from the machinery block, or from the
            // engine's front where it has none. In the hull's colour, as the ring is.
            const root = layout.pumpAft < l ? layout.pumpAft : l;
            for (const across of layout.centres) {
                for (const [from, to] of ringBars(engine, across)) box(-l + ringThickness(engine), from, root, to, deck);
            }
        }
        for (const across of layout.centres) out.push({ colour, points: layout.chamber.map((v, k) => (k % 2 === 1 ? v + across : v)) });
        if (isMagnetic(spec)) box(-l, -w, -l + ringThickness(engine), w, deck);
        if (layout.pumpAft < l) {
            box(layout.pumpAft, -w, l, w);
            // A livery's band round the pump, as far from its aft face as it is wide.
            if (colours.highlight !== undefined && integrity > 0) {
                const band = (l - layout.pumpAft) * ENGINE_BAND_SHARE;
                box(layout.pumpAft + band, -w, layout.pumpAft + 2 * band, w, colours.highlight);
            }
        }
    } else if (spec.kind === "plasmaLance") {
        // A base aft, two prongs out of it along the sides, and nubs reaching into the gap between them.
        const base = spec.length * LANCE_BASE_SHARE;
        const prong = spec.width * LANCE_PRONG_SHARE;
        const reach = (w - prong) * LANCE_NUB_REACH;
        box(-l, -w, -l + base, w);
        box(-l + base, -w, l, -w + prong);
        box(-l + base, w - prong, l, w);
        const pitch = (2 * l - base) / LANCE_NUBS;
        const root = pitch * LANCE_NUB_ROOT * 0.5;
        const tip = pitch * LANCE_NUB_TIP * 0.5;
        const inner = w - prong;
        for (let k = 0; k < LANCE_NUBS; k++) {
            const x = -l + base + pitch * (k + 0.5);
            for (const side of [-1, 1]) {
                const from = side * inner;
                const to = side * (inner - reach);
                out.push({ colour: BARREL, points: [x - root, from, x + root, from, x + tip, to, x - tip, to] });
            }
        }
    } else if (isHullMount(spec.kind)) {
        // Its block and a pillbox's cap as one, which is bevelled as one; a
        // platform out of its face apart, which is not.
        if (hullMountGeometry(spec).cap > 0) {
            out.push({ colour, points: hullMountOutline(spec) });
        } else {
            out.push({ colour, points: hullBlockPolygon(spec) });
            const front = hullFrontPolygon(spec);
            if (front !== null) out.push({ colour, points: front });
        }
    } else if (spec.kind === "pad") {
        box(-l, -w, l, w, deck);
    } else if (spec.kind === "port") {
        // A coupling block with a collar standing proud of its outward face.
        const collar = spec.length * PORT_COLLAR_SHARE;
        box(-l, -w, l - collar, w);
        box(l - collar, -w * PORT_COLLAR_WIDTH, l, w * PORT_COLLAR_WIDTH, integrity > 0 ? (colours.highlight ?? colour) : colour);
    } else if (spec.kind === "slipway") {
        // A cradle in the hull's colour, open at the face a ship comes out of,
        // between rails along its sides and the feed block aft.
        const rail = spec.width * SLIPWAY_RAIL_SHARE;
        const feed = spec.length * SLIPWAY_FEED_SHARE;
        const trim = colours.trim;
        box(-l, -w, l, w, deck);
        box(-l, -w, -l + feed, w, trim);
        box(-l, -w, l, -w + rail, trim);
        box(-l, w - rail, l, w, trim);
    } else if (spec.kind === "fighterBay") {
        // A deck walled in on three sides, stopping short of the front for its door,
        // drawn over it as it stands (`drawBayDoor`), with an arrow on the deck either
        // side of its launch track pointing out through it.
        const wall = bayWall(spec);
        box(-l, -w, l - bayDoor(spec), w, deck);
        box(-l, -w, -l + wall, w);
        box(-l, -w, l, -w + wall);
        box(-l, w - wall, l, w);
        const side = Math.min(spec.length, spec.width);
        // Clear of the track down the middle, and inside the side walls.
        const gap = side * BAY_ARROW_GAP;
        const half = Math.min(side * BAY_ARROW_SHARE * 0.8, (w - wall - gap) / 2);
        const arrow = half / 0.8;
        const tip = l - bayDoor(spec) - wall;
        const back = tip - arrow;
        const bar = arrow * 0.35;
        const colour = integrity > 0 ? (colours.highlight ?? colours.trim) : colours.trim;
        for (const middle of [gap + half, -gap - half]) {
            out.push({
                colour,
                points: [
                    tip,
                    middle,
                    back,
                    middle + half,
                    back,
                    middle + half - bar * 1.2,
                    tip - bar * 1.2,
                    middle,
                    back,
                    middle - half + bar * 1.2,
                    back,
                    middle - half,
                ],
            });
        }
    } else if (spec.kind === "claw") {
        // Its block: its arms move, so are drawn over it each frame (`armFills`).
        box(-l, -w, clawFront(spec), w);
    } else {
        // A shaped module's corners as authored, which is what the simulation
        // weighs, shoots at and welds.
        const triangle = shapeOf(spec);
        if (triangle !== null) out.push({ colour, points: [...triangle] });
        else box(-l, -w, l, w);
    }
    for (const points of mounts) out.push({ colour, points: points as number[] });
}

/** Add to `out` a claw's arm posed as `arm` on the `side` of it at +y or -y, 1 or -1, as convex polygons: its links, then its knuckles over them unless not `knuckled`, its shoulder cut off at its block. */
export function armFills(spec: ModuleSpec, arm: ArrayLike<number>, side: number, out: Fill[], knuckled = true): void {
    const front = clawFront(spec);
    let shoulder = true;
    armLinks(spec, arm, (x0, r0, x1, r1, thick0, thick1) => {
        const dx = x1 - x0;
        const dy = side * (r1 - r0);
        const long = Math.hypot(dx, dy) || 1;
        const nx = -dy / long;
        const ny = dx / long;
        const [ax, ay, bx, by] = [front + x0, side * r0, front + x1, side * r1];
        const points = [ax - nx * thick0, ay - ny * thick0, bx - nx * thick1, by - ny * thick1];
        if (thick1 > 0) points.push(bx + nx * thick1, by + ny * thick1);
        points.push(ax + nx * thick0, ay + ny * thick0);
        out.push({ colour: CLAW_ARM, points: shoulder ? aheadOf(front, points) : points });
        shoulder = false;
    });
    if (!knuckled) return;
    shoulder = true;
    armKnuckles(spec, arm, (x, r, radius) => {
        const points: number[] = [];
        for (let k = 0; k < KNUCKLE_CORNERS; k++) {
            const a = (k * 2 * Math.PI) / KNUCKLE_CORNERS;
            points.push(front + x + radius * Math.cos(a), side * r + radius * Math.sin(a));
        }
        out.push({ colour: CLAW_KNUCKLE, points: shoulder ? aheadOf(front, points) : points });
        shoulder = false;
    });
}

/** An outline cut off at `front`, x and y in turn: what is behind it drawn in to it. */
function aheadOf(front: number, points: number[]): number[] {
    for (let k = 0; k < points.length; k += 2) points[k] = Math.max(front, points[k]!);
    return points;
}

const NO_MOUNTS: readonly (readonly number[])[] = [];

/** Engine bells, whatever side they are on. */
const BELL = "#4a4a4a";
/** How much of the space past a magnetic nozzle's bell its ring fills along the axis. */
const RING_THICKNESS = 0.15;
/** How wide each bar carrying a magnetic nozzle's ring is drawn, as a share of its exit. */
const RING_BAR_SHARE = 0.06;

type NozzleShape = { exitWidth: number; exitHeight: number; pitch: number };

/**
 * Half the width a bell is drawn at its exit, metres. A magnetic nozzle's
 * field aims its jet, so its bell is drawn only as wide as leaves its bars
 * room beside it: the same throat and flow, aimed another way.
 */
export function drawnExit(engine: NozzleShape, magnetic: boolean): number {
    const exit = engine.exitWidth / 2;
    if (!magnetic) return exit;
    const room = engine.pitch / 2 - engine.exitHeight * RING_BAR_SHARE;
    return room < exit ? room : exit;
}

/** Where the two bars beside a magnetic nozzle's bell run, metres from the engine's middle: just outside it. */
export function ringBars(engine: NozzleShape, across: number): [number, number][] {
    const bar = engine.exitHeight * RING_BAR_SHARE;
    const exit = drawnExit(engine, true);
    return [
        [across - exit - bar, across - exit],
        [across + exit, across + exit + bar],
    ];
}

/** How thick a magnetic nozzle's ring is drawn along its engine's axis, metres. */
export function ringThickness(engine: { nozzleLength: number; bellLength: number }): number {
    return (engine.nozzleLength - engine.bellLength) * RING_THICKNESS;
}

/** How much of an engine's pump a livery's band covers. */
const ENGINE_BAND_SHARE = 0.25;

/** How far in from a pad's edge its landing square is drawn, as a share of its smaller side. */
const PAD_MARK_INSET = 0.1;

/** A pad's landing square, in its own frame: the rectangle to stroke, and how wide. */
export function padMark(spec: ModuleSpec): { x: number; y: number; width: number; height: number; line: number } {
    const inset = Math.min(spec.length, spec.width) * PAD_MARK_INSET;
    return {
        x: -spec.length / 2 + inset,
        y: -spec.width / 2 + inset,
        width: spec.length - 2 * inset,
        height: spec.width - 2 * inset,
        line: inset * 0.5,
    };
}

/** Whether module `m` is a fighter's, flying or aboard a carrier. */
export function isFighterModule(design: ShipDesign, m: number): boolean {
    if (design.fighter) return true;
    const fighters = design.fighterPieces;
    return fighters !== undefined && fighters.includes(design.pieces?.[m] ?? 0);
}
