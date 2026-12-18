import type { Livery } from "../sim/index.js";

/**
 * The colours each side is drawn in. DOM-free, so it is unit-tested.
 *
 * **A side differs from the others by hue alone.** Every palette here is the
 * same three tones — a mid hull, a pale trim, a dark pivot — turned round the
 * wheel, so the value ordering that makes a turret legible holds for every
 * side rather than being got right once for blue and approximated afterwards.
 * The hues are spread as far apart as four will go without colliding with
 * something that already means a thing: a gun's firing wedge goes amber when
 * it is on target, and a beam is a bright green, so the sides take blue, red,
 * green and magenta and leave the yellows alone.
 *
 * Four because that is a free-for-all of a size worth watching — an evolution
 * match puts every entrant on its own side (DESIGN.md §7). Past four they come
 * round again, so a fifth side is blue like the first: a colour shared with a
 * side far off beats one grey shared with every neutral and every wreck.
 */
const TEAM_COLOURS: readonly Palette[] = [
    {
        hull: "#5b8dd6",
        trim: "#a8c8f0",
        pivot: "#2c4a72",
    },
    {
        hull: "#d65b5b",
        trim: "#f0a8a8",
        pivot: "#722c2c",
    },
    {
        hull: "#5bd66f",
        trim: "#a8f0b4",
        pivot: "#2c7238",
    },
    {
        hull: "#d65bd6",
        trim: "#f0a8f0",
        pivot: "#722c72",
    },
];
export const NEUTRAL = {
    hull: "#8a8a8a",
    trim: "#c4c4c4",
    pivot: "#4a4a4a",
};

/**
 * Bare metal: a module whose fittings are not all in, before its paint goes on
 * (`paintedSide`). Greys close together, so its parts are still told apart and
 * none reads as dark as soot.
 */
export const BARE_TEAM = -2;
const BARE = {
    hull: "#a3a7ab",
    trim: "#bcc0c4",
    pivot: "#878b90",
};
const BARE_FIGHTER = { hull: "#959a9f", trim: "#aeb2b6", pivot: "#7b8085" };

export interface Palette {
    readonly hull: string;
    readonly trim: string;
    readonly pivot: string;
    /**
     * A livery's second colour: its pattern, and the parts picked out in it
     * (engine bands, turret domes, pads' and ports' markings). Side colours
     * have none, and those parts keep their usual tones.
     */
    readonly highlight?: string;
    /**
     * What tells the side apart off its hull — its icons, labels, strips,
     * shots and swatches — where that is not its hull and trim: a livery's
     * base made vivid, so a grey hull's arrows still read as alive.
     */
    readonly marker?: { readonly hull: string; readonly trim: string };
}

/** A palette's colours for telling its side apart: its marker, or its hull and trim. */
export function markerOf(palette: Palette): { readonly hull: string; readonly trim: string } {
    return palette.marker ?? palette;
}

/**
 * How far a fighter's hull and trim are drawn towards its side's dark pivot
 * tone, and how much darker its pivot is: enough to stand out on a carrier's
 * pad and hull, which are drawn in the side's own tones. Towards the pivot
 * rather than towards black, so a fighter keeps the saturation that tells it
 * from a grey hulk.
 */
const FIGHTER_SHADE = 0.5;
const FIGHTER_PIVOT = 0.7;

function channel(hex: string, k: number): number {
    return parseInt(hex.slice(k, k + 2), 16);
}

function toHex(r: number, g: number, b: number): string {
    return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

function towards(hex: string, dark: string, share: number): string {
    const mix = (k: number): number => channel(hex, k) + (channel(dark, k) - channel(hex, k)) * share;
    return toHex(mix(1), mix(3), mix(5));
}

/** How much darker a fighter's marker is than its side's. */
const MARKER_SHADE = 0.3;

function shaded(palette: Palette): Palette {
    const out = {
        hull: towards(palette.hull, palette.pivot, FIGHTER_SHADE),
        trim: towards(palette.trim, palette.pivot, FIGHTER_SHADE),
        pivot: towards(palette.pivot, "#000000", 1 - FIGHTER_PIVOT),
    };
    return {
        ...out,
        ...(palette.highlight === undefined ? {} : { highlight: towards(palette.highlight, palette.pivot, FIGHTER_SHADE) }),
        // Darker towards black rather than the pivot, which for a grey hull would grey it again.
        ...(palette.marker === undefined
            ? {}
            : {
                  marker: {
                      hull: towards(palette.marker.hull, "#000000", MARKER_SHADE),
                      trim: towards(palette.marker.trim, "#000000", MARKER_SHADE),
                  },
              }),
    };
}

const FIGHTER_COLOURS = TEAM_COLOURS.map(shaded);
const NEUTRAL_FIGHTER = shaded(NEUTRAL);

const TEAM_NAMES = ["Blue", "Red", "Green", "Magenta"];

/** What a side is drawn in, and what it is called by its colour. */
export interface Side {
    readonly ship: Palette;
    readonly fighter: Palette;
    readonly name: string;
    /** What it was resolved from, where it wears one: its pattern. */
    readonly livery?: Livery;
}

/**
 * Each team's colours, by team: what a battle's liveries resolve to
 * (`sidesOf`). Past its end, and with none given, the stock sides come round.
 */
export type Sides = readonly Side[];

/** The side colours, worn where no livery is. */
export const STOCK: Sides = TEAM_COLOURS.map((ship, k) => ({ ship, fighter: FIGHTER_COLOURS[k]!, name: TEAM_NAMES[k]! }));

/** The sides drawn in, set round a drawing by `withSides`. */
let shown: Sides = STOCK;

/**
 * Draw with `sides` as the teams' colours, the stock ones again once done, so
 * nothing drawn afterwards wears a battle's liveries by accident.
 */
export function withSides<T>(sides: Sides, draw: () => T): T {
    const before = shown;
    shown = sides;
    try {
        return draw();
    } finally {
        shown = before;
    }
}

function sideOf(team: number, sides: Sides): Side {
    return sides[team] ?? STOCK[team % STOCK.length]!;
}

export function shipColours(team: number): Palette {
    // Below zero is nobody's side (`NEUTRAL_TEAM`, the editor's `NO_TEAM`).
    if (team === BARE_TEAM) return BARE;
    return team < 0 ? NEUTRAL : sideOf(team, shown).ship;
}

/** A side's colours for a fighter: its ships', a shade darker. */
export function fighterColours(team: number): Palette {
    if (team === BARE_TEAM) return BARE_FIGHTER;
    return team < 0 ? NEUTRAL_FIGHTER : sideOf(team, shown).fighter;
}

/** A side's livery, where it wears one, for its pattern. */
export function teamLivery(team: number): Livery | undefined {
    return team < 0 ? undefined : sideOf(team, shown).livery;
}

/** A side's name, which is its colour's; empty for nobody's side. */
export function teamName(team: number, sides: Sides = shown): string {
    return team < 0 ? "" : sideOf(team, sides).name;
}

/** A side's hull colour, for anything that names the side outside the picture. */
export function teamColour(team: number, sides: Sides = shown): string {
    return team < 0 ? NEUTRAL.hull : markerOf(sideOf(team, sides).ship).hull;
}

/** How far a livery's trim is drawn towards white, and its pivot towards black, from its base: as the stock sides' are. */
const TRIM_LIGHTER = 0.45;
const PIVOT_DARKER = 0.5;

/** A side's palette from its livery's base colour. */
export function liveryPalette(livery: Livery): Palette {
    const marker = liveryMarker(livery);
    return {
        hull: livery.base,
        trim: towards(livery.base, "#ffffff", TRIM_LIGHTER),
        pivot: towards(livery.base, "#000000", PIVOT_DARKER),
        highlight: livery.highlight,
        marker: { hull: marker, trim: towards(marker, "#ffffff", TRIM_LIGHTER) },
    };
}

/** HSL saturation under which a colour has too little hue to make vivid. */
const GREY = 0.1;
/** At least this saturated, and this light, a marker reads as a side's at any size. */
const MARKER_SATURATION = 0.65;
const MARKER_LIGHTNESS: readonly [number, number] = [0.45, 0.6];

/**
 * The colour a livery's side is told apart by: its base made vivid, its hue
 * kept; or, where the base is too grey to have one, its highlight made vivid;
 * or, where both are, the base itself.
 */
export function liveryMarker(livery: Livery): string {
    return vivid(livery.base) ?? vivid(livery.highlight) ?? livery.base;
}

function vivid(hex: string): string | null {
    const [h, s, l] = hsl(hex);
    if (s < GREY) return null;
    const [least, most] = MARKER_LIGHTNESS;
    return fromHsl(h, Math.max(s, MARKER_SATURATION), Math.min(most, Math.max(least, l)));
}

function hsl(hex: string): [number, number, number] {
    const r = channel(hex, 1) / 255;
    const g = channel(hex, 3) / 255;
    const b = channel(hex, 5) / 255;
    const high = Math.max(r, g, b);
    const low = Math.min(r, g, b);
    const l = (high + low) / 2;
    const d = high - low;
    if (d === 0) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = high === r ? ((g - b) / d + 6) % 6 : high === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number): string {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h * 6) % 2) - 1));
    const m = l - c / 2;
    const rgb = [
        [c, x, 0],
        [x, c, 0],
        [0, c, x],
        [0, x, c],
        [x, 0, c],
        [c, 0, x],
    ][Math.floor(h * 6) % 6]!;
    return toHex((rgb[0]! + m) * 255, (rgb[1]! + m) * 255, (rgb[2]! + m) * 255);
}

/**
 * How far apart two colours look, in CIELAB (ΔE*76). Under about 2 the eye
 * cannot tell them apart; the stock sides are over 50 from each other.
 */
export function colourDistance(a: string, b: string): number {
    const [l1, a1, b1] = lab(a);
    const [l2, a2, b2] = lab(b);
    return Math.sqrt((l1 - l2) ** 2 + (a1 - a2) ** 2 + (b1 - b2) ** 2);
}

/** Two sides' hulls closer than this are too alike to tell apart at a glance. */
export const TOO_ALIKE = 30;

/**
 * Each team's colours from its livery, in team order. An earlier side keeps
 * its own, so the player, listed first, never gives way; a later side whose
 * marker is too like one before it wears its stock colours, or the first stock
 * colours unlike all of them, as does a side with no livery. Markers are what
 * is compared, being what the sides are told apart by: two grey hulls whose
 * vivid colours differ are two sides.
 */
export function sidesOf(liveries: readonly (Livery | undefined)[] | undefined): Sides {
    if (liveries === undefined) return STOCK;
    const out: Side[] = [];
    const unlike = (colour: string): boolean => out.every((side) => colourDistance(markerOf(side.ship).hull, colour) >= TOO_ALIKE);
    liveries.forEach((livery, team) => {
        if (livery !== undefined && unlike(liveryMarker(livery))) {
            const ship = liveryPalette(livery);
            out.push({ ship, fighter: shaded(ship), name: colourName(liveryMarker(livery)), livery });
            return;
        }
        const n = STOCK.length;
        let pick = sideOf(team, STOCK);
        for (let k = 0; k < n; k++) {
            const stock = STOCK[(team + k) % n]!;
            if (unlike(stock.ship.hull)) {
                pick = stock;
                break;
            }
        }
        out.push(pick);
    });
    return out;
}

/**
 * The words a side may be called by, round the wheel: each hue's name, by the
 * HSL hue (turns) its wedge ends at, with the word for it dark or pale where
 * there is one.
 */
const HUES: readonly { readonly until: number; readonly name: string; readonly dark?: string; readonly pale?: string }[] = [
    { until: 15 / 360, name: "Red", dark: "Maroon", pale: "Pink" },
    { until: 40 / 360, name: "Orange", dark: "Brown" },
    { until: 70 / 360, name: "Yellow", dark: "Olive" },
    { until: 165 / 360, name: "Green" },
    { until: 195 / 360, name: "Cyan", dark: "Teal" },
    { until: 250 / 360, name: "Blue", dark: "Navy" },
    { until: 285 / 360, name: "Purple" },
    { until: 330 / 360, name: "Magenta", pale: "Pink" },
    { until: 345 / 360, name: "Pink", dark: "Maroon" },
    { until: 1, name: "Red", dark: "Maroon", pale: "Pink" },
];
/** Under this chroma (0–1) a colour is a grey, named by its lightness alone. */
const GREY_CHROMA = 0.1;
/** HSL lightness under which a colour is dark, and over which pale; past the outer two, black or white whatever its hue. */
const DARK = 0.36;
const PALE = 0.75;
const BLACK = 0.12;
const WHITE = 0.92;

/**
 * What a colour is called: by its hue first, as people name colours, then dark
 * or pale where that changes the word. Not the nearest of a few named colours
 * in CIELAB, whose blues bend towards purple: a deep blue fleet was called
 * Purple there.
 */
export function colourName(hex: string): string {
    const [h, s, l] = hsl(hex);
    const chroma = s * (1 - Math.abs(2 * l - 1));
    if (l < BLACK) return "Black";
    if (l > WHITE) return "White";
    if (chroma < GREY_CHROMA) return l < 0.25 ? "Black" : l > 0.8 ? "White" : "Grey";
    const hue = HUES.find((wedge) => h < wedge.until) ?? HUES[0]!;
    if (l < DARK) return hue.dark ?? hue.name;
    if (l > PALE) return hue.pale ?? hue.name;
    return hue.name;
}

/** sRGB `#rrggbb` to CIELAB under D65. */
function lab(hex: string): [number, number, number] {
    const linear = (k: number): number => {
        const c = channel(hex, k) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const r = linear(1);
    const g = linear(3);
    const b = linear(5);
    const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
    const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
    return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
