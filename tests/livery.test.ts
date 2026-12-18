import { describe, expect, it } from "vitest";
import {
    blueprintWarnings,
    fleetFileProblem,
    fleetWarnings,
    parseBlueprint,
    parseFleet,
    serialiseBlueprint,
    serialiseFleet,
    shipFleet,
    compileBlueprint,
    LEGACY_RADIUS,
    type Livery,
} from "../sim/index.js";
import { CORVETTE, DINKY, GUNSHIP } from "../scenarios/blueprints.js";
import { withLivery } from "../editor/livery.js";
import { moduleFills, type Fill } from "../render/moduleFills.js";
import { patternColour, patternTransform, TILE, tileKey } from "../render/livery.js";
import { fleetBattle } from "../scenarios/fleetBattle.js";
import { FLEETS, LINE_OF_BATTLE } from "../scenarios/fleets.js";
import {
    colourDistance,
    colourName,
    liveryMarker,
    liveryPalette,
    markerOf,
    sidesOf,
    STOCK,
    TOO_ALIKE,
    teamColour,
    teamName,
} from "../render/teams.js";

const LIVERY = {
    base: "#d4a017",
    highlight: "#202020",
    pattern: "stripes",
    width: 4,
    spacing: 2.5,
    offset: 0.25,
    along: -8,
    angle: 30,
    chevron: 45,
    points: 0,
};

function livery(base: string): Livery {
    return { base, highlight: "#ffffff", pattern: "none", width: 2, spacing: 3, offset: 0, along: 0, angle: 0, chevron: 0.5, points: 0 };
}

const fleetFile = (extra: Record<string, unknown>): Record<string, unknown> => ({
    formatVersion: 1,
    name: "Test",
    designs: { Dinky: serialiseBlueprint(DINKY) },
    ships: [{ design: "Dinky", x: 0, y: 0 }],
    ...extra,
});

describe("a livery in a file", () => {
    it("round-trips on a fleet and on a blueprint", () => {
        const fleet = fleetFile({ livery: LIVERY });
        expect(serialiseFleet(parseFleet(fleet))).toEqual(fleet);
        const blueprint = { ...serialiseBlueprint(GUNSHIP), livery: LIVERY };
        expect(serialiseBlueprint(parseBlueprint(blueprint))).toEqual(blueprint);
    });

    it("fills in a pattern left out, and keeps a key it does not read", () => {
        const fleet = parseFleet(fleetFile({ livery: { base: "#D4A017", highlight: "#202020", shine: 1 } }));
        expect(fleet.livery).toMatchObject({ base: "#d4a017", pattern: "none", angle: 0 });
        expect(serialiseFleet(fleet)["livery"]).toMatchObject({ shine: 1 });
        expect(fleetWarnings(fleet)).toEqual(["livery has a key the game does not read, kept as written: shine"]);
    });

    it("reads every part it can, warning of each it cannot and wearing its default instead", () => {
        const raw = fleetFile({ livery: { ...LIVERY, spacing: 0.12, pattern: "plaid" } });
        expect(fleetFileProblem(raw)).toBeNull();
        const fleet = parseFleet(raw);
        expect(fleet.livery).toMatchObject({ base: "#d4a017", highlight: "#202020", width: 4, spacing: 3, pattern: "none" });
        const warnings = fleetWarnings(fleet);
        expect(warnings).toHaveLength(2);
        expect(warnings.join()).toMatch(/pattern must be one of .*"plaid"/);
        expect(warnings.join()).toMatch(/spacing must be at least one stripe width, got 0.12; 3 is worn instead/);
        const ship = parseBlueprint({ ...serialiseBlueprint(GUNSHIP), livery: { base: "red", highlight: "#000000", width: 0 } });
        expect(ship.livery).toMatchObject({ base: "#5b8dd6", highlight: "#000000", width: 2 });
        expect(blueprintWarnings(ship).join()).toMatch(/base must be a colour.*width must be above zero/);
    });

    it("reads chevrons, warning of an arm bent past lying along the stripes", () => {
        const fleet = parseFleet(fleetFile({ livery: { ...LIVERY, pattern: "chevrons", chevron: 30, points: 8 } }));
        expect(fleet.livery).toMatchObject({ pattern: "chevrons", points: 8 });
        expect(fleet.livery!.chevron).toBeCloseTo(Math.PI / 6, 12);
        const bent = parseFleet(fleetFile({ livery: { ...LIVERY, pattern: "chevrons", chevron: 80 } }));
        expect(fleetWarnings(bent).join()).toMatch(/chevron must be from 0 to 75 degrees, got 80; 45 is worn instead/);
        // Older files, written before chevrons, read with a chevron's defaults.
        const { chevron: _c, points: _p, ...older } = LIVERY;
        expect(parseFleet(fleetFile({ livery: older })).livery).toMatchObject({ points: 0 });
        const { along: _l, ...unmoved } = LIVERY;
        expect(parseFleet(fleetFile({ livery: unmoved })).livery).toMatchObject({ along: 0 });
    });

    it("reads a file sized in shares of a ship's radius as metres on a ship of the legacy radius, and writes it in metres", () => {
        const { width: _w, along: _a, ...rest } = LIVERY;
        const fleet = parseFleet(fleetFile({ livery: { ...rest, size: 0.1, lateral: -0.5 } }));
        expect(fleet.livery).toMatchObject({ width: 0.1 * LEGACY_RADIUS, along: -0.5 * LEGACY_RADIUS });
        expect(fleetWarnings(fleet)).toEqual([]);
        expect(serialiseFleet(fleet)["livery"]).toEqual({ ...rest, width: 0.1 * LEGACY_RADIUS, along: -0.5 * LEGACY_RADIUS });
        // Metres win where a file has both.
        expect(parseFleet(fleetFile({ livery: { ...LIVERY, size: 0.1 } })).livery).toMatchObject({ width: 4 });
        expect(fleetWarnings(parseFleet(fleetFile({ livery: { ...rest, size: -1 } }))).join()).toMatch(/size must be above zero/);
    });

    it("tiles a zigzag one period of its points tall, and a single chevron 400 m either side of its point", () => {
        const zigzag = { ...livery("#d4a017"), pattern: "chevrons" as const, width: 2, spacing: 3, points: 8, chevron: Math.PI / 4 };
        expect(tileKey(zigzag, "#fff")).toBe("chevrons 48x128 90 #fff");
        expect(tileKey({ ...zigzag, points: 0 }, "#fff")).toBe("chevrons 48x6400 90 #fff");
        // In half degrees of bend; thinner stripes reach further, up to a limit.
        expect(tileKey({ ...zigzag, points: 0, width: 0.01 }, "#fff")).toBe("chevrons 48x16384 90 #fff");
    });

    it("lets spots touch, but keeps stripes apart", () => {
        expect(parseFleet(fleetFile({ livery: { ...LIVERY, pattern: "spots", spacing: 1 } })).livery?.problems).toBeUndefined();
        expect(tileKey({ ...livery("#d4a017"), pattern: "spots", spacing: 1 }, "#fff")).toBe(`spots ${TILE} #fff`);
        expect(tileKey({ ...livery("#d4a017"), pattern: "stripes", spacing: 1 }, "#fff")).toBe(`stripes ${TILE - 1} #fff`);
    });

    it("keeps one that is not even an object as written, warning of it", () => {
        const raw = fleetFile({ livery: "gold" });
        const fleet = parseFleet(raw);
        expect(fleet.livery).toBeUndefined();
        expect(fleetWarnings(fleet).join()).toMatch(/livery must be an object/);
        expect(serialiseFleet(fleet)).toEqual(raw);
    });

    it("replaces one it could not read once another is set, or side colours chosen", () => {
        const fleet = parseFleet(fleetFile({ livery: "gold" }));
        expect(serialiseFleet(withLivery(fleet, livery("#d4a017")))["livery"]).toMatchObject({ base: "#d4a017" });
        expect(serialiseFleet(withLivery(fleet, undefined))["livery"]).toBeUndefined();
    });

    it("is worn by a ship flying alone, through the fleet it is put in", () => {
        expect(shipFleet({ ...GUNSHIP, livery: livery("#d4a017") }).livery?.base).toBe("#d4a017");
        expect(shipFleet(GUNSHIP).livery).toBeUndefined();
    });

    it("is carried by a battle, one per side", () => {
        const fleet = { ...shipFleet(DINKY), livery: livery("#d4a017") };
        const battle = fleetBattle([fleet, shipFleet(DINKY)], { seed: 1, range: 500 });
        expect(battle.liveries).toEqual([fleet.livery, undefined]);
    });
});

describe("a side's colours from its livery", () => {
    it("are the stock sides' with no liveries", () => {
        expect(sidesOf(undefined)).toBe(STOCK);
        expect(sidesOf([undefined, undefined])).toEqual(STOCK.slice(0, 2));
    });

    it("take hull from the base, a lighter trim and a darker pivot", () => {
        const palette = liveryPalette(livery("#d4a017"));
        expect(palette.hull).toBe("#d4a017");
        const luma = (hex: string): number => [1, 3, 5].reduce((sum, k) => sum + parseInt(hex.slice(k, k + 2), 16), 0);
        expect(luma(palette.trim)).toBeGreaterThan(luma(palette.hull));
        expect(luma(palette.pivot)).toBeLessThan(luma(palette.hull));
    });

    it("are named by the nearest named colour", () => {
        const sides = sidesOf([livery("#e0c040")]);
        expect(teamName(0, sides)).toBe("Yellow");
        expect(teamColour(0, sides)).toBe("#e0c040");
        expect(colourName("#5b8dd6")).toBe("Blue");
    });

    it("give way to an earlier side too like them, never the other way", () => {
        // A red livery first: the second side, with none, would be stock red, so takes the next stock colour.
        const sides = sidesOf([livery("#d65b5b"), undefined]);
        expect(sides[0]!.ship.hull).toBe("#d65b5b");
        expect(sides[1]).toBe(STOCK[2]);
        // Two near the same: the later wears stock colours unlike the first.
        const alike = sidesOf([livery("#d4a017"), livery("#d8a41b")]);
        expect(alike[0]!.ship.hull).toBe("#d4a017");
        expect(alike[1]).toBe(STOCK[1]);
    });

    it("tells two grey hulls apart by their markers, and never draws a live side's arrows grey", () => {
        // The Imperial and Rebel fleets: a cool grey with a slate highlight, and a warm grey with a red one.
        const imperial = { ...livery("#a6b1bf"), highlight: "#5c6076" };
        const rebel = { ...livery("#9d948e"), highlight: "#c96d63" };
        expect(colourDistance(imperial.base, rebel.base)).toBeLessThan(TOO_ALIKE);
        const sides = sidesOf([imperial, rebel]);
        expect(sides[0]!.livery).toBe(imperial);
        expect(sides[1]!.livery).toBe(rebel);
        // The imperial grey has a blue to it, made vivid; the rebel grey has none, so its red highlight is used.
        expect(teamName(0, sides)).toBe("Blue");
        expect(teamName(1, sides)).toBe("Red");
        for (const side of sides) {
            for (const colours of [side.ship, side.fighter]) {
                const [r, g, b] = [1, 3, 5].map((k) => parseInt(markerOf(colours).hull.slice(k, k + 2), 16));
                expect(Math.max(r!, g!, b!) - Math.min(r!, g!, b!)).toBeGreaterThan(60);
            }
        }
        // Hulls still wear the base.
        expect(sides[0]!.ship.hull).toBe("#a6b1bf");
        expect(teamColour(0, sides)).toBe(liveryMarker(imperial));
        // Both greys, highlight and all: the base itself.
        expect(liveryMarker({ ...livery("#808080"), highlight: "#c0c0c0" })).toBe("#808080");
    });

    it("keeps the stock sides further apart than too alike", () => {
        for (const a of STOCK)
            for (const b of STOCK) if (a !== b) expect(colourDistance(a.ship.hull, b.ship.hull)).toBeGreaterThan(TOO_ALIKE);
    });
});

describe("a side's name from its colour", () => {
    it("is the stock sides' own", () => {
        expect(STOCK.map((side) => colourName(side.ship.hull))).toEqual(STOCK.map((side) => side.name));
    });

    it("is Blue for the Line of Battle, whose deep blue CIELAB put nearer purple", () => {
        expect(teamName(0, sidesOf([LINE_OF_BATTLE.livery]))).toBe("Blue");
        expect(colourName(LINE_OF_BATTLE.livery!.base)).toBe("Blue");
    });

    it("is what each stock fleet looks like", () => {
        const names = Object.fromEntries(
            Object.entries(FLEETS)
                .filter(([, fleet]) => fleet.livery !== undefined)
                .map(([key, fleet]) => [key, teamName(0, sidesOf([fleet.livery]))]),
        );
        expect(names).toEqual({ "Line of Battle": "Blue", "Imperial Fleet": "Blue", "Rebel Fleet": "Red" });
    });

    it.each([
        ["#0000ff", "Blue"],
        ["#2040c0", "Blue"],
        ["#1f2f6b", "Navy"],
        ["#7a4ac8", "Purple"],
        ["#d65bd6", "Magenta"],
        ["#e68a3a", "Orange"],
        ["#7a4a2a", "Brown"],
        ["#e6d24a", "Yellow"],
        ["#4fd0e0", "Cyan"],
        ["#2a8a85", "Teal"],
        ["#f0a0c0", "Pink"],
        ["#6b1f2a", "Maroon"],
        ["#8a8a8a", "Grey"],
        ["#9d948e", "Grey"],
        ["#f2f2f2", "White"],
        ["#1a1a1a", "Black"],
    ])("calls %s %s", (hex, name) => {
        expect(colourName(hex)).toBe(name);
    });
});

describe("a livery's pattern", () => {
    it("falls on every module in the frame of the design it was built in, from the blueprint's origin", () => {
        const design = compileBlueprint(CORVETTE);
        expect(Math.abs(design.centreOfMassX) + Math.abs(design.centreOfMassY)).toBeGreaterThan(0.01);
        const livery: Livery = {
            base: "#2a6a8a",
            highlight: "#f0c040",
            pattern: "stripes",
            width: 2,
            spacing: 3,
            offset: 0.25,
            along: 6,
            angle: 0.5,
            chevron: 0,
            points: 0,
        };
        const period = livery.spacing * livery.width;
        // A tile pixel's place in the design, worked out directly.
        const u = 13;
        const v = 41;
        const s = period / TILE;
        const along = s * u + livery.offset * period;
        const across = s * v + livery.along;
        const expected = [
            along * Math.cos(0.5) - across * Math.sin(0.5) - design.centreOfMassX,
            along * Math.sin(0.5) + across * Math.cos(0.5) - design.centreOfMassY,
        ];
        for (let m = 0; m < design.modules.length; m++) {
            const t = patternTransform(livery, design, m);
            const lx = t.a * u + t.c * v + t.e;
            const ly = t.b * u + t.d * v + t.f;
            const module = design.modules[m]!;
            const x = module.x + lx * Math.cos(module.angle) - ly * Math.sin(module.angle);
            const y = module.y + lx * Math.sin(module.angle) + ly * Math.cos(module.angle);
            expect(x).toBeCloseTo(expected[0]!, 9);
            expect(y).toBeCloseTo(expected[1]!, 9);
        }
    });

    it("is as wide on a small ship as on a large one", () => {
        const stripes: Livery = { ...livery("#2a6a8a"), pattern: "stripes" };
        const scale = (t: { a: number; b: number }): number => Math.hypot(t.a, t.b);
        expect(scale(patternTransform(stripes, compileBlueprint(DINKY), 0))).toBeCloseTo(
            scale(patternTransform(stripes, compileBlueprint(GUNSHIP), 0)),
            12,
        );
    });

    it("is drawn in the highlight, which picks out an engine's band only where a livery gives one", () => {
        const engine = compileBlueprint(CORVETTE).modules.find((m) => m.spec.kind === "engine")!.spec;
        const out: Fill[] = [];
        moduleFills(engine, "#000000", liveryPalette(livery("#2a6a8a")), 1, out);
        expect(out.some((fill) => fill.colour === "#ffffff")).toBe(true);
        moduleFills(engine, "#000000", STOCK[0]!.ship, 1, out);
        // The block and its bells only, the bells grey whatever the side.
        expect(new Set(out.map((fill) => fill.colour))).toEqual(new Set(["#000000", "#4a4a4a"]));
        expect(sidesOf([livery("#2a6a8a")])[0]!.fighter.highlight).toBeDefined();
    });

    it("is the highlight on every tone of the hull, but never on engines or hull mounts", () => {
        const palette = { ...liveryPalette(livery("#2a6a8a")), highlight: "#f0c040" };
        for (const tone of [palette.hull, palette.trim, palette.pivot]) {
            expect(patternColour("structure", tone, palette)).toBe("#f0c040");
            expect(patternColour("core", tone, palette)).toBe("#f0c040");
            expect(patternColour("engine", tone, palette)).toBeNull();
            expect(patternColour("hullGun", tone, palette)).toBeNull();
        }
        expect(patternColour("structure", "#123456", palette)).toBeNull();
        expect(patternColour("structure", STOCK[0]!.ship.hull, STOCK[0]!.ship)).toBeNull();
    });
});
