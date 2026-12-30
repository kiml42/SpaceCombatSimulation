import type { Camera } from "./camera.js";
import type { InsetRect } from "./inset.js";
import { shapesOf } from "./blocks.js";
import type { ShipDesign } from "../sim/index.js";

/**
 * The fleets down the sides of a battle view: a live tile for every ship, each
 * drawn by a camera of its own, the even sides on the left and the odd on the
 * right. A column with more ships than `MOST_TILES` shares a tile among a
 * side's ships of one design, one of them shown with a count of all. Where
 * wrecks are shown too, they go under the ships of the side across from the
 * player's, heaviest first. DOM-free
 * arithmetic, so it is unit-tested; `canvas2d.ts` draws it.
 */

/** What laying out a tile needs of the ship it shows. */
export interface StripShip {
    readonly body: number;
    readonly team: number;
    readonly x: number;
    readonly y: number;
    readonly vx: number;
    readonly vy: number;
    /** Hull radius, m. */
    readonly radius: number;
    /** The radius it was built with, m, which its scale goes by, so that damage does not change it; `radius` when absent. */
    readonly builtRadius?: number;
    /** The radius of it and all it is joined to, m: a wreck in its claw, say. Absent while it is on its own. */
    readonly joinedRadius?: number;
    /** Which way it points, radians: its tile turns so it faces in from its edge of the view, towards the other side. Never turned when absent. */
    readonly heading?: number;
    /** Its design, the same for every ship of that design; absent for one never grouped. */
    readonly design?: number;
    /** How much of it is left, kg, so a shared tile shows the least damaged. */
    readonly intact?: number;
    /** When it went out of the fight, s; absent while it is in it. Its tile is blacked out, and never shared. */
    readonly out?: number;
    /** Which ship it is, for as long as the battle lasts, as a body is not: a body freed is given to the next. */
    readonly id?: string;
    /** What it was built as, and its mass so built, kg: what its tile shows, faded, once it is out. */
    readonly built?: ShipDesign;
    readonly mass?: number;
    /** Set for a wreck: the column it goes in, whoever's it was, 0 the left. */
    readonly wreckIn?: 0 | 1;
}

export interface StripTile extends InsetRect {
    readonly body: number;
    readonly team: number;
    readonly camera: Camera;
    /** How many ships the tile stands for. */
    readonly count: number;
    /** The bodies of every ship it stands for, `body` among them. */
    readonly bodies: readonly number[];
    /** When its ship went out of the fight, s; absent while it is in it. */
    readonly out?: number;
    /** Its ship's `StripShip.id`, where it has one. */
    readonly id?: string;
    /** What a ship out of the fight was built as, and which way it last headed, to show it faded. */
    readonly built?: ShipDesign;
    readonly heading?: number;
    readonly isWreck?: true;
    /** How far from its middle it shows once settled, m: the same for every tile at one scale. */
    readonly span: number;
}

export interface StripSettings {
    /** Largest and smallest a tile may be, canvas pixels. */
    readonly largest: number;
    readonly smallest: number;
    /** Gap kept from the view's edge, canvas pixels. */
    readonly margin: number;
    /** Gap between tiles, canvas pixels. */
    readonly gap: number;
    /** Tiles a column shows before ships share them; `MOST_TILES` where not given. */
    readonly most?: number;
}

/** One side of the view's tiles, and how many ships did not fit, in a box under the last tile. */
export interface StripColumn {
    readonly tiles: StripTile[];
    readonly hidden: number;
    /** Where the count of ships that did not fit goes; null when they all did. */
    readonly more: InsetRect | null;
    /** How much of the view's width the column takes from its edge, canvas pixels; nothing if it is empty. */
    readonly width: number;
}

export interface Strips {
    readonly left: StripColumn;
    readonly right: StripColumn;
}

/** How much of a tile's half-width the largest ship's radius fills. */
export const FILL = 0.8;
/** How a smaller ship's share of that falls with its size against the largest: 1 would be true to scale, and leave a fighter beside a capital a dot. */
const SIZE_POWER = 1 / 3;
/** The least share of `FILL` the largest ship at a scale is drawn at, however small. */
const LEAST_SHARE = 0.35;
/** The most of a tile's half-width a ship and what it is joined to fill, before the tile is drawn further out for them. */
const JOINED_FILL = 0.95;
/** The most times larger one ship may be than another and still share its scale. */
export const SAME_SCALE = 2.5;

/**
 * How far from its middle a tile shows, m, for a ship of each radius in
 * `radii`. Ships of about a size share a scale, so they can be compared by eye;
 * a smaller lot is drawn closer up, but never so close that one of them looks
 * larger than a ship that is.
 */
export function spansOf(radii: readonly number[]): Map<number, number> {
    const spans = new Map<number, number>();
    const sizes = [...new Set(radii)].sort((a, b) => b - a);
    const largest = sizes[0] ?? 0;
    let top = 0;
    let span = 0;
    let smallestFill = FILL;
    for (const radius of sizes) {
        if (radius * SAME_SCALE < top || top === 0) {
            top = radius;
            const fill = Math.min(smallestFill, FILL * Math.max(LEAST_SHARE, (radius / largest) ** SIZE_POWER));
            span = radius / fill;
        }
        smallestFill = radius / span;
        spans.set(radius, span);
    }
    return spans;
}

/** How long the tiles take to settle to a new scale, s: the time constant. */
const ZOOM_SECONDS = 0.35;

/** Each ship's scale, eased as ships come and go, so the others are seen to shrink beside a big one arriving. */
export class StripZoom {
    private shown = new Map<string | number, number>();
    private at = 0;

    /** The span to draw each ship at, by its `StripShip.id` or its body, at `now`, ms on the wall clock, on its way to `spans`. */
    toward(spans: ReadonlyMap<string | number, number>, now: number): ReadonlyMap<string | number, number> {
        const left = Math.exp(-Math.max(0, now - this.at) / (1000 * ZOOM_SECONDS));
        this.at = now;
        const next = new Map<string | number, number>();
        for (const [key, span] of spans) next.set(key, span * ((this.shown.get(key) ?? span) / span) ** left);
        this.shown = next;
        return next;
    }
}

/** How far behind its foremost corner another still counts as part of the bow, as a share of the radius. */
const BOW_DEPTH = 0.02;

/** A design's hull without its barrels, m: the middle of its bow, along and across from its centre, and how far any of it is from there. */
export interface HullReach {
    readonly bowX: number;
    readonly bowY: number;
    readonly reach: number;
}

const reaches = new WeakMap<ShipDesign, HullReach>();

export function hullReach(design: ShipDesign): HullReach {
    let found = reaches.get(design);
    if (found === undefined) reaches.set(design, (found = measureHull(design)));
    return found;
}

function measureHull(design: ShipDesign): HullReach {
    // From what is drawn: a hull gun's length takes in its barrels, and a wedge reaches past its box.
    const corners = design.modules.flatMap(({ x, y, angle, spec }) => {
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        return shapesOf(spec).flatMap((points) =>
            Array.from({ length: points.length / 2 }, (_, v) => {
                const [along, across] = [points[2 * v]!, points[2 * v + 1]!];
                return { x: x + along * cos - across * sin, y: y + along * sin + across * cos };
            }),
        );
    });
    const x = corners.reduce((most, corner) => Math.max(most, corner.x), -Infinity);
    const ys = corners.filter((corner) => corner.x >= x - BOW_DEPTH * design.radius).map(({ y }) => y);
    if (ys.length === 0) return { bowX: 0, bowY: 0, reach: 0 };
    const reach = corners.reduce((most, corner) => Math.max(most, Math.hypot(corner.x, corner.y)), 0);
    return { bowX: x, bowY: (Math.min(...ys) + Math.max(...ys)) / 2, reach };
}

/** Tiles a column shows before it starts sharing them among ships of one design. */
export const MOST_TILES = 5;

const isWreck = (ship: StripShip): boolean => ship.wreckIn !== undefined;

interface Entry {
    ship: StripShip;
    bodies: number[];
}

/**
 * One entry a tile, in the order given, a shared tile where the first of its
 * ships was. Past `most`, a side's most numerous design shares one, then
 * the next, until the column is down to `most` or every tile is a design
 * of its own. A shared tile shows the least damaged ship (the lowest
 * body of equals, so it holds steady). Of more wrecks than fit even so, the lightest go.
 */
function grouped(ships: readonly StripShip[], most: number): Entry[] {
    const designs = new Map<string, StripShip[]>();
    const kindOf = (ship: StripShip): string => `${isWreck(ship) ? "wreck" : ship.team}:${ship.design}`;
    for (const ship of ships) {
        if (ship.design === undefined || ship.out !== undefined) continue;
        const key = kindOf(ship);
        const same = designs.get(key);
        if (same === undefined) designs.set(key, [ship]);
        else same.push(ship);
    }
    // A stable sort, so of equal numbers the design met first goes first.
    const commonest = [...designs].filter(([, same]) => same.length > 1).sort(([, a], [, b]) => b.length - a.length);
    const shared = new Set<string>();
    let tiles = ships.filter((ship) => ship.out === undefined).length;
    for (const [key, same] of commonest) {
        if (tiles <= most) break;
        shared.add(key);
        tiles -= same.length - 1;
    }
    const out: Entry[] = [];
    const placed = new Map<string, Entry>();
    for (const ship of ships) {
        if (ship.out !== undefined) continue;
        const key = ship.design === undefined ? "" : kindOf(ship);
        if (!shared.has(key)) {
            out.push({ ship, bodies: [ship.body] });
            continue;
        }
        const entry = placed.get(key);
        if (entry === undefined) {
            const first = { ship, bodies: [ship.body] };
            placed.set(key, first);
            out.push(first);
            continue;
        }
        entry.bodies.push(ship.body);
        const [mine, theirs] = [ship.intact ?? 0, entry.ship.intact ?? 0];
        if (mine > theirs || (mine === theirs && ship.body < entry.ship.body)) entry.ship = ship;
    }
    const fighting = out.filter(({ ship }) => !isWreck(ship));
    const wrecks = out.filter(({ ship }) => isWreck(ship)).sort((a, b) => (b.ship.mass ?? 0) - (a.ship.mass ?? 0));
    wrecks.length = Math.min(wrecks.length, Math.max(0, most - fighting.length));
    // A side's losses only in the tiles the rest leave, the newest kept.
    const lost = ships.filter((ship) => ship.out !== undefined);
    const room = Math.max(0, most - fighting.length - wrecks.length);
    const losses = (room > 0 ? lost.slice(-room) : []).map((ship) => ({ ship, bodies: [ship.body] }));
    return [...fighting, ...losses, ...wrecks];
}

/** One column of tiles down one edge, `fromLeft` the left edge. */
function column(
    entries: readonly StripShip[],
    widthPx: number,
    heightPx: number,
    settings: StripSettings,
    scales: Scales,
    fromLeft: boolean,
): StripColumn {
    const { largest, smallest, margin, gap } = settings;
    const ships = grouped(entries, settings.most ?? MOST_TILES);
    if (ships.length === 0) return { tiles: [], hidden: 0, more: null, width: 0 };
    const room = heightPx - 2 * margin;
    const size = Math.max(smallest, Math.min(largest, (room - (ships.length - 1) * gap) / ships.length));
    const fit = Math.max(1, Math.floor((room + gap) / (size + gap)));
    // One slot kept for saying how many more there are, when they do not all fit.
    const shown = ships.length <= fit ? ships.length : Math.max(0, fit - 1);
    const x = fromLeft ? margin : widthPx - margin - size;
    const tiles = ships.slice(0, shown).map(({ ship, bodies }, k): StripTile => {
        const half = size / 2;
        const span = spanOf(ship, scales.spans);
        return {
            body: ship.body,
            count: bodies.length,
            bodies,
            team: ship.team,
            ...(ship.out === undefined ? {} : { out: ship.out }),
            ...(ship.id === undefined ? {} : { id: ship.id }),
            ...(ship.built === undefined ? {} : { built: ship.built }),
            ...(ship.heading === undefined ? {} : { heading: ship.heading }),
            ...(isWreck(ship) ? { isWreck: true as const } : {}),
            x,
            y: margin + k * (size + gap),
            size,
            span,
            camera: {
                x: ship.x,
                y: ship.y,
                scale: half / (scales.shown.get(keyOf(ship)) ?? span),
                vx: ship.vx,
                vy: ship.vy,
                // Facing right down the left edge and left down the right, towards the fight.
                turn: ship.heading === undefined ? 0 : (fromLeft ? 0 : Math.PI) - ship.heading,
            },
        };
    });
    const hidden = ships.slice(shown).reduce((sum, entry) => sum + entry.bodies.length, 0);
    return {
        tiles,
        hidden,
        more: shown < ships.length ? { x, y: margin + shown * (size + gap), size } : null,
        width: size + margin,
    };
}

/** Least a ship's radius is taken as, m. */
const LEAST_RADIUS = 0.1;
const sizeOf = (ship: StripShip): number => Math.max(ship.builtRadius ?? ship.radius, LEAST_RADIUS);
/** Its size's scale, or further out where that would cut off what it is joined to. That is no larger a ship, so no other's scale changes. */
const spanOf = (ship: StripShip, spans: ReadonlyMap<number, number>): number =>
    Math.max(spans.get(sizeOf(ship))!, ship.out === undefined ? (ship.joinedRadius ?? 0) / JOINED_FILL : 0);
const keyOf = (ship: StripShip): string | number => ship.id ?? ship.body;

/** What each tile is drawn at: the span for each size of ship, and what each ship is shown at on its way there. */
interface Scales {
    readonly spans: ReadonlyMap<number, number>;
    readonly shown: ReadonlyMap<string | number, number>;
}

const columnOf = (ship: StripShip): number => ship.wreckIn ?? ship.team % 2;

/** The two columns: even sides on the left, odd on the right, each in the order given, and wrecks last. Eased by `zoom` at `now`, where given. */
export function stripsFor(
    ships: readonly StripShip[],
    widthPx: number,
    heightPx: number,
    settings: StripSettings,
    zoom?: StripZoom,
    now = 0,
): Strips {
    const spans = spansOf(ships.map(sizeOf));
    const wanted = new Map(ships.map((ship) => [keyOf(ship), spanOf(ship, spans)]));
    const scales = { spans, shown: zoom === undefined ? wanted : zoom.toward(wanted, now) };
    return {
        left: column(
            ships.filter((ship) => columnOf(ship) === 0),
            widthPx,
            heightPx,
            settings,
            scales,
            true,
        ),
        right: column(
            ships.filter((ship) => columnOf(ship) === 1),
            widthPx,
            heightPx,
            settings,
            scales,
            false,
        ),
    };
}

/** The body whose tile holds a canvas point, or -1. */
export function stripTileAt(strips: Strips, x: number, y: number): number {
    return stripTileUnder(strips, x, y)?.body ?? -1;
}

/** The tile under canvas pixel (x, y), or null. */
export function stripTileUnder(strips: Strips, x: number, y: number): StripTile | null {
    for (const tile of [...strips.left.tiles, ...strips.right.tiles]) {
        if (x >= tile.x && x <= tile.x + tile.size && y >= tile.y && y <= tile.y + tile.size) return tile;
    }
    return null;
}

/** How long a loss stays in the strips, s of battle, per square root of the lost ship's tonnes: a fighter's briefly, a capital's for minutes. */
const OUT_SECONDS_PER_ROOT_TONNE = 3;
/** The least time a loss stays, s, however small the ship. */
const OUT_LEAST_SECONDS = 5;

/** How long a ship of `mass` kg stays in the strips once out, s: with no most, so a big enough one stays the battle through. */
export function outFor(mass: number): number {
    return Math.max(OUT_LEAST_SECONDS, OUT_SECONDS_PER_ROOT_TONNE * Math.sqrt(Math.max(0, mass) / 1000));
}

/**
 * The ships a battle has lost, remembered so their tiles stay after them for a
 * while (`outFor`): each ship seen in the fight, and when it was last. Wound
 * back, it forgets what came after.
 */
export class StripLosses {
    /** By `StripShip.id`, or its body where it has none. */
    private readonly seen = new Map<string | number, { ship: StripShip; first: number; out: number | null }>();
    private time = -Infinity;
    /** The bodies of the ships the last `with` gave. */
    private readonly listedBodies = new Set<number>();

    /** Whether a ship was in the strips as last given, in the fight or lost and not yet let go. */
    listed(body: number): boolean {
        return this.listedBodies.has(body);
    }

    /** The ships in the fight at `time`, then those it has lost, in the order lost. */
    with(live: readonly StripShip[], time: number): StripShip[] {
        if (time < this.time) {
            for (const [key, entry] of this.seen) {
                if (entry.first > time) this.seen.delete(key);
                else if (entry.out !== null && entry.out > time) entry.out = null;
            }
        }
        this.time = time;
        const now = new Set<string | number>();
        for (const ship of live) {
            const key = ship.id ?? ship.body;
            now.add(key);
            const entry = this.seen.get(key);
            if (entry === undefined) this.seen.set(key, { ship, first: time, out: null });
            else {
                entry.ship = ship;
                entry.out = null;
            }
        }
        const lost: { ship: StripShip; out: number }[] = [];
        for (const [key, entry] of this.seen) {
            if (now.has(key)) continue;
            entry.out ??= time;
            if (time - entry.out <= outFor(entry.ship.mass ?? 0)) lost.push({ ship: entry.ship, out: entry.out });
        }
        lost.sort((a, b) => a.out - b.out || a.ship.body - b.ship.body);
        this.listedBodies.clear();
        for (const ship of live) this.listedBodies.add(ship.body);
        for (const { ship } of lost) this.listedBodies.add(ship.body);
        return [...live, ...lost.map(({ ship, out }) => ({ ...ship, out }))];
    }
}
