import { describe, expect, it } from "vitest";
import {
    hullReach,
    FILL,
    MOST_TILES,
    outFor,
    SAME_SCALE,
    spansOf,
    StripLosses,
    stripsFor,
    StripZoom,
    stripTileAt,
    type StripShip,
} from "../render/fleetStrip.js";
import { GUNSHIP, STAR_DESTROYER } from "../scenarios/blueprints.js";
import { compileBlueprint, Snapshot, type ShipDesign, type ShipView } from "../sim/index.js";
import { comparedWith, fleetStrips } from "../render/canvas2d.js";
import { salvageRun } from "../scenarios/salvage.js";
import { prologue } from "../scenarios/prologue.js";
import { capture } from "../sim/snapshot.js";
import { beamCarrier } from "../scenarios/beamCarrier.js";

const W = 1000;
const H = 600;
const SETTINGS = { largest: 80, smallest: 30, margin: 6, gap: 4 };

function ship(body: number, team: number, radius = 20): StripShip {
    return { body, team, x: body * 100, y: 0, vx: 0, vy: 0, radius };
}

describe("the fleets down the edges", () => {
    it("puts even sides on the left and odd on the right, in the order given", () => {
        const strips = stripsFor([ship(1, 0), ship(2, 1), ship(3, 0), ship(4, 3)], W, H, SETTINGS);
        expect(strips.left.tiles.map((tile) => tile.body)).toEqual([1, 3]);
        expect(strips.right.tiles.map((tile) => tile.body)).toEqual([2, 4]);
        expect(strips.left.tiles[0]!.x).toBe(SETTINGS.margin);
        expect(strips.right.tiles[0]!.x + strips.right.tiles[0]!.size).toBe(W - SETTINGS.margin);
    });

    it("turns each tile so its ship faces in from its edge: right on the left, left on the right", () => {
        const strips = stripsFor([{ ...ship(1, 0), heading: 0.3 }, ship(2, 0), { ...ship(3, 1), heading: 0.3 }], W, H, SETTINGS);
        const [turned, still] = strips.left.tiles;
        expect(0.3 + turned!.camera.turn!).toBeCloseTo(0, 12);
        expect(still!.camera.turn).toBe(0);
        expect(0.3 + strips.right.tiles[0]!.camera.turn!).toBeCloseTo(Math.PI, 12);
    });

    it("stacks a column down from the top, at its largest when few", () => {
        const [a, b] = stripsFor([ship(1, 0), ship(2, 0)], W, H, SETTINGS).left.tiles;
        expect(a!.size).toBe(SETTINGS.largest);
        expect(a!.y).toBe(SETTINGS.margin);
        expect(b!.y).toBe(SETTINGS.margin + SETTINGS.largest + SETTINGS.gap);
    });

    it("shrinks tiles to fit a column, and says how many more there are past the smallest", () => {
        const many = Array.from({ length: 40 }, (_, k) => ship(k, 0));
        const column = stripsFor(many, W, H, SETTINGS).left;
        expect(column.tiles[0]!.size).toBe(SETTINGS.smallest);
        expect(column.tiles.length + column.hidden).toBe(40);
        expect(column.more).not.toBeNull();
        // Everything, the count included, inside the view.
        expect(column.more!.y + column.more!.size).toBeLessThanOrEqual(H);
        const twelve = stripsFor(many.slice(0, 12), W, H, SETTINGS).left;
        expect(twelve.hidden).toBe(0);
        expect(twelve.tiles.at(-1)!.y + twelve.tiles.at(-1)!.size).toBeLessThanOrEqual(H - SETTINGS.margin + 0.001);
    });

    it("takes no width for a side with no ships", () => {
        const strips = stripsFor([ship(1, 0)], W, H, SETTINGS);
        expect(strips.right.width).toBe(0);
        expect(strips.left.width).toBe(SETTINGS.largest + SETTINGS.margin);
    });

    it("frames each ship in its own tile, zoomed to it", () => {
        const tile = stripsFor([ship(3, 0, 40)], W, H, SETTINGS).left.tiles[0]!;
        expect(tile.camera).toMatchObject({ x: 300, y: 0 });
        expect(2 * 40 * tile.camera.scale).toBeLessThan(tile.size);
    });

    it("finds the tile under a point", () => {
        const strips = stripsFor([ship(1, 0), ship(2, 1)], W, H, SETTINGS);
        expect(stripTileAt(strips, SETTINGS.margin + 5, SETTINGS.margin + 5)).toBe(1);
        expect(stripTileAt(strips, W - SETTINGS.margin - 5, SETTINGS.margin + 5)).toBe(2);
        expect(stripTileAt(strips, W / 2, H / 2)).toBe(-1);
    });

    const kind = (body: number, team: number, design: number, intact = 1): StripShip => ({ ...ship(body, team), design, intact });

    it(`gives every ship a tile of its own while there are no more than ${MOST_TILES}`, () => {
        const few = Array.from({ length: MOST_TILES }, (_, k) => kind(k, 0, 0));
        expect(stripsFor(few, W, H, SETTINGS).left.tiles.map((tile) => tile.count)).toEqual(Array(MOST_TILES).fill(1));
    });

    it("gives more than that a tile each where told to", () => {
        const eight = Array.from({ length: 8 }, (_, k) => kind(k, 0, 0));
        const wrecks = eight.map((each) => ({ ...each, body: each.body + 8, team: 1, wreckIn: 1 as const }));
        const { left, right } = stripsFor([...eight, ...wrecks], W, H, { ...SETTINGS, most: 8 });
        expect([left, right].map(({ tiles }) => tiles.length)).toEqual([8, 8]);
        expect(stripsFor(eight, W, H, SETTINGS).left.tiles).toHaveLength(1);
    });

    it("past that, shares a tile among the commonest design first, fighter or not, until few enough", () => {
        // Six of design 0, three of 1, two of 2: grouping 0 leaves 1 + 3 + 2 = 6, so 1 goes too.
        const fleet = [
            kind(1, 0, 1),
            kind(2, 0, 0),
            kind(3, 0, 2),
            kind(4, 0, 0, 2),
            kind(5, 0, 1),
            kind(6, 0, 0),
            kind(7, 0, 2),
            kind(8, 0, 0),
            kind(9, 0, 1),
            kind(10, 0, 0),
            kind(11, 0, 0, 2),
        ];
        const tiles = stripsFor(fleet, W, H, SETTINGS).left.tiles;
        // Each shared tile where its first ship was, showing the least damaged, the lowest body of equals.
        expect(tiles.map((tile) => [tile.body, tile.count])).toEqual([
            [1, 3],
            [4, 6],
            [3, 1],
            [7, 1],
        ]);
        expect(tiles[1]!.bodies).toEqual([2, 4, 6, 8, 10, 11]);
    });

    it("stops when every tile is a design of its own, however many there are", () => {
        const fleet = [...Array.from({ length: 8 }, (_, k) => kind(k, 0, k)), kind(8, 0, 0), ship(9, 0), ship(10, 0)];
        const tiles = stripsFor(fleet, W, H, SETTINGS).left.tiles;
        expect(tiles.map((tile) => tile.count)).toEqual([2, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    });

    it("never shares a tile between sides on the same edge", () => {
        const fleet = [...Array.from({ length: 3 }, (_, k) => kind(k, 0, 0)), ...Array.from({ length: 3 }, (_, k) => kind(10 + k, 2, 0))];
        expect(stripsFor(fleet, W, H, SETTINGS).left.tiles.map((tile) => [tile.team, tile.count])).toEqual([
            [0, 3],
            [2, 1],
            [2, 1],
            [2, 1],
        ]);
    });

    it("counts the ships in a tile that did not fit among those left out", () => {
        const many = Array.from({ length: 40 }, (_, k) => ship(k, 0));
        const fighters = Array.from({ length: 5 }, (_, k): StripShip => ({ ...ship(100 + k, 0, 5), design: 0, intact: 1 }));
        const column = stripsFor([...many, ...fighters], W, H, SETTINGS).left;
        expect(column.tiles.length + column.hidden).toBe(45);
    });
});

describe("wrecks in the strips", () => {
    const wreck = (body: number, mass: number, design = body): StripShip => ({ ...ship(body, 1), mass, design, wreckIn: 1 });
    const bodies = (ships: StripShip[]): number[] => stripsFor(ships, W, H, SETTINGS).right.tiles.map((tile) => tile.body);

    it("go under the ships across from the player's, heaviest first, whoever's they were", () => {
        const strips = stripsFor([wreck(5, 10), { ...wreck(6, 30), team: 0 }, ship(1, 0), ship(2, 1)], W, H, SETTINGS);
        expect(strips.left.tiles.map((tile) => tile.body)).toEqual([1]);
        expect(strips.right.tiles.map((tile) => [tile.body, tile.isWreck])).toEqual([
            [2, undefined],
            [6, true],
            [5, true],
        ]);
    });

    it("share tiles by design, and none is left out however many", () => {
        const fleet = [ship(1, 1), ship(2, 1), ship(3, 1)];
        expect(bodies([...fleet, wreck(4, 10), wreck(5, 20, 9), wreck(6, 20, 9)])).toEqual([1, 2, 3, 5, 4]);
        expect(bodies([...fleet, wreck(4, 10), wreck(5, 20), wreck(6, 30)])).toEqual([1, 2, 3, 6, 5, 4]);
    });

    it("are those adrift with something left to take apart, and only where asked for", () => {
        const run = prologue(1);
        run.step();
        const picture = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams);
        const listed = (salvager: number | null): (number | undefined)[] =>
            fleetStrips(picture, 1000, 600, 1, undefined, salvager).right.tiles.map((tile) => tile.body);
        const wrecks = picture.ships.slice(0, picture.shipCount).filter((each) => !each.hasControl);
        expect(wrecks).toHaveLength(2);
        expect(listed(null)).toEqual([]);
        // The gun derelict is the heavier.
        expect(listed(0)).toEqual([wrecks[1]!.body, wrecks[0]!.body]);
        wrecks[1]!.isDerelict = true;
        expect(listed(0)).toEqual([wrecks[0]!.body]);
    });

    it("leave no gap before them: a ship out of the fight but still under control stays listed", () => {
        const run = salvageRun();
        run.step();
        const picture = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams);
        const ships = picture.ships.slice(0, picture.shipCount);
        const disarmed = ships.find((each) => each.hasControl && each.team >= 0)!;
        disarmed.isMissionKilled = true;
        const listed = (salvager: number | null): number[] => {
            const { left, right } = fleetStrips(picture, 1000, 600, 1, new StripLosses(), salvager);
            return [...left.tiles, ...right.tiles].flatMap((tile) => tile.bodies);
        };
        expect(listed(null)).not.toContain(disarmed.body);
        expect(listed(0)).toContain(disarmed.body);
        disarmed.hasControl = false;
        expect(listed(0)).toContain(disarmed.body);
    });
});

describe("the fleet strips of a battle", () => {
    it("give a side one tile for its ships of a design, however damaged each is", () => {
        const tie = {
            radius: 5,
            name: "TIE",
            fighter: true,
            modules: [],
            turrets: [],
            engines: [],
            weaponEngines: [],
            mainWeaponEngines: [],
        } as unknown as ShipView["currentStructure"];
        const knocked = { ...tie } as ShipView["currentStructure"];
        const fighter = (body: number, design: ShipView["currentStructure"]): ShipView =>
            ({
                currentStructure: design,
                blueprint: tie,
                body,
                ship: body,
                team: 0,
                serial: body,
                x: body * 20,
                y: 0,
                angle: 0,
                vx: 0,
                vy: 0,
                hasControl: true,
                integrity: [],
                turretBearings: [],
                turretReady: [],
            }) as unknown as ShipView;
        const picture = new Snapshot();
        picture.ships = Array.from({ length: MOST_TILES + 1 }, (_, k) => fighter(k, k === 0 ? tie : knocked));
        picture.shipCount = MOST_TILES + 1;
        const strips = fleetStrips(picture, 1000, 600);
        expect(strips.left.tiles.map((tile) => tile.count)).toEqual([MOST_TILES + 1]);
    });

    it("show the least damaged of a shared tile's ships, by the mass of what is left of each", () => {
        const design = { radius: 5, name: "Corvette", mass: 100, modules: [{}, {}] } as unknown as ShipView["currentStructure"];
        const lost = { ...design, mass: 60, modules: [{}] } as unknown as ShipView["currentStructure"];
        const corvette = (body: number, structure: ShipView["currentStructure"], integrity: number[]): ShipView =>
            ({
                currentStructure: structure,
                body,
                ship: body,
                team: 0,
                x: 0,
                y: 0,
                vx: 0,
                vy: 0,
                hasControl: true,
                integrity,
            }) as unknown as ShipView;
        const picture = new Snapshot();
        picture.ships = [
            ...Array.from({ length: MOST_TILES }, (_, k) => corvette(k, design, [0.5, 1])),
            corvette(MOST_TILES, lost, [1]),
            corvette(MOST_TILES + 1, design, [1, 0.9]),
        ];
        picture.shipCount = MOST_TILES + 2;
        expect(fleetStrips(picture, 1000, 600).left.tiles.map((tile) => tile.body)).toEqual([MOST_TILES + 1]);
    });

    it("puts a carrier's fighters from every pad on one tile, though each pad compiled its own copy of the design", () => {
        const run = beamCarrier();
        run.step();
        const picture = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams);
        const strips = fleetStrips(picture, 1000, 2000);
        const tiles = [...strips.left.tiles, ...strips.right.tiles];
        const dinkies = picture.ships.slice(0, picture.shipCount).filter((v) => v.blueprint?.name === "Dinky Beam" && v.hasControl);
        expect(dinkies.length).toBeGreaterThan(1);
        const bodies = new Set(dinkies.map((v) => v.body));
        expect(tiles.filter((tile) => bodies.has(tile.body))).toHaveLength(1);
        expect(tiles.find((tile) => bodies.has(tile.body))!.count).toBe(dinkies.length);
        expect(tiles.find((tile) => bodies.has(tile.body))!.bodies.length).toBe(dinkies.length);
    });
});

describe("the ships a battle has lost", () => {
    it("keeps each after those in the fight, with when it went, in the order they went", () => {
        const losses = new StripLosses();
        // Heavy enough to be shown the whole time.
        const heavy = (body: number): StripShip => ({ ...ship(body, 0), mass: 1e9 });
        losses.with([heavy(1), heavy(2), heavy(3)], 0);
        losses.with([heavy(1), heavy(3)], 10);
        const now = losses.with([heavy(1)], 20);
        expect(now.map((s) => [s.body, s.out])).toEqual([
            [1, undefined],
            [2, 10],
            [3, 20],
        ]);
        // Blacked out, never shared with its design's ships in the fight.
        const tiles = stripsFor(now, 1000, 600, { largest: 80, smallest: 30, margin: 6, gap: 4 }).left.tiles;
        expect(tiles.map((tile) => tile.out)).toEqual([undefined, 10, 20]);
    });

    it("says which ships are listed, a loss until its tile goes", () => {
        const losses = new StripLosses();
        const light = (body: number): StripShip => ({ ...ship(body, 0), mass: 0 });
        losses.with([light(1), light(2)], 0);
        losses.with([light(1)], 10);
        expect([losses.listed(1), losses.listed(2)]).toEqual([true, true]);
        losses.with([light(1)], 10 + outFor(0) + 1);
        expect([losses.listed(1), losses.listed(2)]).toEqual([true, false]);
    });

    it("keeps a loss when its body goes to another ship, and keeps a ship that changes body", () => {
        const losses = new StripLosses();
        const named = (body: number, id: string): StripShip => ({ ...ship(body, 0), id });
        losses.with([named(1, "0:1"), named(2, "0:2")], 0);
        // "0:2" is destroyed and its body given to a newly launched "0:3"; "0:1" welds onto body 5.
        const now = losses.with([named(5, "0:1"), named(2, "0:3")], 10);
        expect(now.map((s) => [s.id, s.out])).toEqual([
            ["0:1", undefined],
            ["0:3", undefined],
            ["0:2", 10],
        ]);
    });

    it("shows a side's losses only in the tiles its ships in the fight leave, the newest kept", () => {
        const losses = new StripLosses();
        const heavy = (body: number): StripShip => ({ ...ship(body, 0), mass: 1e9 });
        losses.with([1, 2, 3, 4, 5, 6].map(heavy), 0);
        losses.with([1, 2, 3, 4, 5].map(heavy), 1);
        losses.with([1, 2, 3].map(heavy), 2);
        const settings = { largest: 80, smallest: 30, margin: 6, gap: 4 };
        // Three in the fight leave two tiles: the two lost last, not the first.
        const tiles = stripsFor(losses.with([1, 2, 3].map(heavy), 3), 1000, 600, settings).left.tiles;
        expect(tiles.map((tile) => [tile.body, tile.out])).toEqual([
            [1, undefined],
            [2, undefined],
            [3, undefined],
            [4, 2],
            [5, 2],
        ]);
    });

    it("lets a loss go after a while, longer the heavier the ship", () => {
        expect(outFor(5e3)).toBeLessThan(outFor(1e6));
        expect(outFor(0)).toBeGreaterThan(0);
        const losses = new StripLosses();
        const of = (body: number, mass: number): StripShip => ({ ...ship(body, 0), mass });
        losses.with([of(1, 1e3), of(2, 1e7), of(3, 1e3)], 0);
        losses.with([of(3, 1e3)], 1);
        const soon = losses.with([of(3, 1e3)], 1 + outFor(1e3) + 1);
        expect(soon.map((s) => s.body)).toEqual([3, 2]);
    });

    it("forgets what came after a time it is wound back to", () => {
        const losses = new StripLosses();
        losses.with([ship(1, 0), ship(2, 0)], 0);
        losses.with([ship(1, 0)], 10);
        losses.with([ship(1, 0), ship(4, 0)], 15);
        const back = losses.with([ship(1, 0), ship(2, 0)], 5);
        expect(back.map((s) => [s.body, s.out])).toEqual([
            [1, undefined],
            [2, undefined],
        ]);
    });
});

describe("how big the ships in the fleet strips are drawn", () => {
    it("fills a tile with the largest ship of either side, and draws the rest smaller", () => {
        const strips = stripsFor([ship(1, 0, 3.4), ship(3, 1, 39)], W, H, SETTINGS);
        const [player, gunship] = [strips.left.tiles[0]!, strips.right.tiles[0]!];
        expect(39 / gunship.span).toBeCloseTo(FILL, 9);
        expect(3.4 / player.span).toBeLessThan(FILL / 2);
        expect(player.camera.scale * player.span).toBeCloseTo(player.size / 2, 9);
    });

    it("draws ships of about a size at one scale, however damaged", () => {
        const spans = spansOf([40, 40 / SAME_SCALE, 39 / SAME_SCALE]);
        expect(spans.get(40 / SAME_SCALE)).toBe(spans.get(40));
        expect(spans.get(39 / SAME_SCALE)).toBeLessThan(spans.get(40)!);
        const [fresh, wrecked] = stripsFor([ship(1, 0, 20), { ...ship(2, 0, 3), builtRadius: 20 }], W, H, SETTINGS).left.tiles;
        expect(wrecked!.span).toBe(fresh!.span);
    });

    it("draws one holding something far enough out to show both, and the rest as they were", () => {
        const alone = stripsFor([ship(1, 0, 20), ship(2, 0, 18)], W, H, SETTINGS).left.tiles;
        const holding = (joinedRadius: number) =>
            stripsFor([ship(1, 0, 20), { ...ship(2, 0, 18), joinedRadius }], W, H, SETTINGS).left.tiles;
        expect(holding(200)[0]!.camera.scale).toBe(alone[0]!.camera.scale);
        const { camera, size } = holding(200)[1]!;
        expect(200 * camera.scale).toBeLessThan(size / 2);
        expect(200 * camera.scale).toBeGreaterThan(0.9 * (size / 2));
        // What fits as it is changes nothing.
        expect(holding(22)[1]!.camera.scale).toBe(alone[1]!.camera.scale);
    });

    it("fits a wreck in the tile of the ship whose claw takes hold of it", () => {
        const run = salvageRun();
        const seen = new Snapshot();
        const look = (): ShipView => capture(seen, run.world, run.ships, run.projectiles, run.beams).ships[0]!;
        const alone = look().currentStructure.radius;
        for (let step = 0; step < 4000 && !((look().currentStructure.seams?.length ?? 0) > 0); step++) run.step();
        const both = look().currentStructure.radius;
        expect(both).toBeGreaterThan(2 * alone);
        const tile = fleetStrips(seen, W, H).left.tiles[0]!;
        expect(tile.body).toBe(seen.ships[0]!.body);
        expect(both * tile.camera.scale).toBeLessThan(tile.size / 2);
    });

    it("never draws a ship larger than one that is, nor too small to make out", () => {
        const radii = Array.from({ length: 200 }, (_, k) => 1000 * 0.96 ** k);
        for (let from = 0; from < 30; from++) {
            const some = radii.filter((_, k) => k >= from && (k * 7 + from) % 5 < 3);
            const spans = spansOf(some);
            const fills = some.map((radius) => radius / spans.get(radius)!);
            for (let k = 1; k < fills.length; k++) expect(fills[k]!).toBeLessThanOrEqual(fills[k - 1]! + 1e-9);
        }
        expect(1 / spansOf([1, 1e6]).get(1)!).toBeGreaterThan(FILL / 4);
    });

    it("eases to a new scale, however often it is drawn, and starts a new ship at its own", () => {
        const [often, seldom] = [new StripZoom(), new StripZoom()];
        const [small, large] = [new Map([[1, 4]]), new Map([[1, 40]])];
        expect(often.toward(small, 0).get(1)).toBe(4);
        seldom.toward(small, 0);
        let span = 4;
        for (let ms = 10; ms <= 500; ms += 10) {
            const next = often.toward(large, ms).get(1)!;
            expect(next).toBeGreaterThan(span);
            span = next;
        }
        expect(seldom.toward(large, 500).get(1)).toBeCloseTo(span, 9);
        expect(
            often
                .toward(
                    new Map([
                        [1, 40],
                        [2, 9],
                    ]),
                    510,
                )
                .get(2),
        ).toBe(9);
    });
});

describe("the ship the others are compared with", () => {
    const seen = new Snapshot();
    [
        [10, 0, 5],
        [11, 0, 30],
        [12, 1, 90],
    ].forEach(([body, team, radius], k) => {
        seen.ships[k] = { body, team, ship: k, hasControl: true, currentStructure: { radius } } as unknown as ShipView;
    });
    seen.shipCount = 3;

    it("is the player's own before the one selected, and that before the largest on their side", () => {
        expect(comparedWith(seen, 0, 12, 0)?.body).toBe(10);
        expect(comparedWith(seen, null, 12, 0)?.body).toBe(12);
        expect(comparedWith(seen, null, -1, 0)?.body).toBe(11);
        expect(comparedWith(seen, 7, -1, 0)?.body).toBe(11);
        expect(comparedWith(seen, null, -1, 5)).toBeNull();
    });

    it("goes by the ship without what it holds, and is the one flying a hull, not the wreck in its claw", () => {
        const holding = new Snapshot();
        const joined = { radius: 200, seams: [{ a: 0, b: 1, width: 1, dock: "claw" }] };
        holding.ships.push(
            { ...seen.ships[0]!, hasControl: false, ship: 5, currentStructure: joined } as unknown as ShipView,
            { ...seen.ships[0]!, currentStructure: joined, blueprint: { radius: 5 } } as unknown as ShipView,
            seen.ships[1]!,
        );
        holding.shipCount = 3;
        expect(comparedWith(holding, null, -1, 0)?.body).toBe(11);
        expect(comparedWith(holding, null, 10, 0)?.ship).toBe(0);
    });
});

describe("the bow of a ship too large for a tile", () => {
    const box = (x: number, y: number, length: number, width: number, angle = 0): object => ({
        x,
        y,
        angle,
        spec: { kind: "structure", length, width },
    });
    const bow = (...modules: object[]): { x: number; y: number } => {
        const { bowX: x, bowY: y } = hullReach({ radius: 10, modules } as unknown as ShipDesign);
        return { x, y };
    };

    it("is the middle of whatever is foremost", () => {
        expect(bow(box(0, 0, 4, 4), box(5, 3, 2, 1))).toEqual({ x: 6, y: 3 });
        expect(bow(box(5, 3, 2, 1), box(5, -3, 2, 1))).toEqual({ x: 6, y: 0 });
        expect(bow(box(0, 0, 4, 2, Math.PI / 2)).x).toBeCloseTo(1, 9);
    });

    it("is where the hull is drawn to: a wedge's point, not its box's end, and not a gun's barrels", () => {
        const destroyer = compileBlueprint(STAR_DESTROYER);
        expect(hullReach(destroyer).bowX / destroyer.radius).toBeCloseTo(1, 3);
        const gunship = compileBlueprint(GUNSHIP);
        expect(hullReach(gunship).bowX).toBeLessThan(0.9 * gunship.radius);
        expect(hullReach(gunship).reach).toBeLessThan(0.9 * gunship.radius);
    });
});
