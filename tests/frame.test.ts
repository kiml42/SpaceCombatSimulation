import { describe, expect, it } from "vitest";
import { amidBattle, designFrame, heldBattle } from "../editor/battleShip.js";
import { previewSnapshot } from "../editor/preview.js";
import { gridColour, gridSegments, GRID, BACKGROUND, Segments } from "../render/backdrop.js";
import type { Camera } from "../render/camera.js";
import { Flashes } from "../render/flashes.js";
import { flashesIn, fromFrame, snapshotIn, toFrame } from "../render/frame.js";
import { swungTo } from "../render/swing.js";
import { sidesOf } from "../render/teams.js";
import { duel } from "../scenarios/duel.js";
import { hooked } from "../scenarios/hooked.js";
import type { Battle } from "../scenarios/types.js";
import { capture, IMPACT_BURST, originOf, Snapshot } from "../sim/index.js";

const picture = ({ world, ships, projectiles, beams, wells }: Battle): Snapshot =>
    capture(new Snapshot(), world, ships, projectiles, beams, wells);
/** A battle with rounds in the air. */
const fighting = (): Snapshot => {
    const battle = duel();
    for (let i = 0; i < 60 * 60; i++) {
        battle.step();
        if (battle.projectiles.count > 3) break;
    }
    return picture(battle);
};
/** Two ships hooked into one hull. */
const joined = (): Snapshot => {
    const battle = hooked();
    for (let i = 0; i < 60 * 120; i++) {
        battle.step();
        if (battle.ships.body(0) === battle.ships.body(1)) break;
    }
    return picture(battle);
};
const frame = { x: 300, y: -40, angle: 2 };

describe("a battle seen from a frame of its own", () => {
    it("takes a point in and out again", () => {
        const at = toFrame(frame, 310, -40);
        expect(at.x).toBeCloseTo(10 * Math.cos(2));
        expect(at.y).toBeCloseTo(-10 * Math.sin(2));
        const back = fromFrame(frame, at.x, at.y);
        expect(back.x).toBeCloseTo(310);
        expect(back.y).toBeCloseTo(-40);
    });

    it("keeps everything as far from everything else, and leaves what it was given alone", () => {
        const seen = fighting();
        expect(seen.projectileCount).toBeGreaterThan(3);
        const { x, angle } = seen.ships[0]!;
        const out = snapshotIn(frame, seen);
        const apart = (s: Snapshot, i: number): number => Math.hypot(s.projectileX[i]! - s.ships[1]!.x, s.projectileY[i]! - s.ships[1]!.y);
        for (let i = 0; i < seen.projectileCount; i++) {
            expect(apart(out, i)).toBeCloseTo(apart(seen, i), 5);
            const speed = (s: Snapshot): number => Math.hypot(s.projectileVx[i]!, s.projectileVy[i]!);
            expect(speed(out)).toBeCloseTo(speed(seen), 5);
        }
        expect(out.ships[0]!.angle).toBeCloseTo(angle - 2);
        const bearing = (s: Snapshot): number => s.ships[0]!.turretBearings[0]! - s.ships[0]!.angle;
        expect(bearing(out)).toBeCloseTo(bearing(seen));
        expect(seen.ships[0]!.x).toBe(x);
    });

    it("throws the same sparks from a flash however it is turned", () => {
        const flashes = new Flashes();
        flashes.add(12, 34, 1e6, IMPACT_BURST);
        const out = flashesIn(frame, flashes);
        expect(out.x[0]).not.toBe(flashes.x[0]);
        expect([out.seedX[0], out.seedY[0]]).toEqual([12, 34]);
        out.append(flashes);
        expect(out.count).toBe(2);
        expect(out.x[1]).toBe(12);
    });
});

describe("a view swung to where an editor has a ship", () => {
    const camera: Camera = { x: 1000, y: 500, scale: 0.5 };
    const seat = { x: 1200, y: 450, angle: 2.5, scale: 8, left: 300, top: 200 };
    const middle = { left: 400, top: 250 };
    const placed = (share: number, x: number, y: number): { left: number; top: number } => {
        const swung = swungTo(camera, seat, middle, 2, share);
        const at = toFrame(swung.frame, x, y);
        return { left: middle.left + (at.x * swung.camera.scale) / 2, top: middle.top - (at.y * swung.camera.scale) / 2 };
    };

    it("starts as the battle was, and ends with the ship where the editor has it, square on", () => {
        const from = placed(0, 1200, 450);
        expect(from.left).toBeCloseTo(400 + 50);
        expect(from.top).toBeCloseTo(250 + 12.5);
        const to = placed(1, 1200, 450);
        expect(to.left).toBeCloseTo(300);
        expect(to.top).toBeCloseTo(200);
        const ahead = placed(1, 1200 + 10 * Math.cos(2.5), 450 + 10 * Math.sin(2.5));
        expect(ahead.left).toBeCloseTo(380);
        expect(ahead.top).toBeCloseTo(200);
    });

    it("takes the ship straight there", () => {
        const half = placed(0.5, 1200, 450);
        expect(half.left).toBeCloseTo(375);
        expect(half.top).toBeCloseTo((262.5 + 200) / 2);
    });

    it("turns the world's grid with it, until it has faded away", () => {
        const { frame: now, camera: through } = swungTo(camera, seat, middle, 2, 0.5);
        const lines = new Segments();
        gridSegments(lines, through, 800, 500);
        expect(lines.count).toBeGreaterThan(2);
        const [x0, y0, x1, y1] = lines.data;
        // Along one of the world's axes.
        const a = fromFrame(now, x0!, y0!);
        const b = fromFrame(now, x1!, y1!);
        expect(Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeLessThan(1e-2);
        expect(gridColour(camera)).toBe(GRID);
        expect(gridColour(swungTo(camera, seat, middle, 2, 1).camera)).toBe(BACKGROUND);
    });
});

describe("a battle held round a ship being redesigned", () => {
    const hold = (seen: Snapshot, i: number) =>
        heldBattle(seen, seen.ships[i]!, { flashes: new Flashes(), light: undefined, sides: sidesOf([]), moving: { x: 0, y: 0 } });

    it("keeps a wreck with no core in view, though it shares the ship's hull", () => {
        const seen = joined();
        const ship = seen.ships[0]!;
        const { pieces, cores } = ship.currentStructure;
        const own = pieces![ship.flownCore!];
        // As a ship alone aboard has it: every part of the hull its to draw.
        const alone = { ...ship.currentStructure, cores: cores.filter((core) => pieces![core] === own) };
        seen.ships[0] = { ...ship, currentStructure: alone, drawn: pieces!.map(() => true) };
        expect(hold(seen, 0).seen.ships[0]!.drawn).toEqual(pieces!.map((piece) => piece !== own));
    });

    it("has every part of the ship where its design has it, joined to another or not", () => {
        for (const seen of [fighting(), joined()]) {
            for (const ship of seen.ships.slice(0, seen.shipCount)) {
                const at = designFrame(ship);
                const hull = ship.currentStructure;
                const c = Math.cos(ship.angle);
                const s = Math.sin(ship.angle);
                let placed = 0;
                hull.modules.forEach((part, m) => {
                    const { design, module } = originOf(hull, m);
                    if (hull.pieces !== undefined && hull.pieces[m] !== hull.pieces[ship.flownCore!]) return;
                    const laid = toFrame(at, ship.x + part.x * c - part.y * s, ship.y + part.x * s + part.y * c);
                    expect(laid.x).toBeCloseTo(design.centreOfMassX + design.modules[module]!.x, 4);
                    expect(laid.y).toBeCloseTo(design.centreOfMassY + design.modules[module]!.y, 4);
                    placed++;
                });
                expect(placed).toBeGreaterThan(0);
            }
        }
    });

    it("draws the design in place of its hull, with the rest of the battle round it", () => {
        const seen = fighting();
        const held = hold(seen, 0);
        const ship = seen.ships[0]!;
        const drawn = previewSnapshot(ship.blueprint!);
        const scene = amidBattle(drawn, held);
        expect(scene.shipCount).toBe(seen.shipCount + 1);
        expect(scene.ships[0]).toMatchObject({ team: ship.team, serial: ship.serial });
        expect(scene.ships[1]!.drawn!.every((shown) => !shown)).toBe(true);
        expect(scene.ships[2]!.drawn!.every((shown) => shown)).toBe(true);
        expect(scene.projectileCount).toBe(seen.projectileCount);
    });

    it("adds the shots the editor fires to the battle's", () => {
        const seen = fighting();
        const drawn = previewSnapshot(seen.ships[0]!.blueprint!);
        for (const field of ["projectileX", "projectileY", "projectileVx", "projectileVy", "projectileWidth"] as const)
            drawn[field] = new Float64Array([7]);
        drawn.projectileCount = 1;
        const scene = amidBattle(drawn, hold(seen, 0));
        const flown = seen.projectileCount + seen.spentProjectileCount;
        expect(scene.projectileCount + scene.spentProjectileCount).toBe(flown + 1);
        expect(scene.projectileX[flown]).toBe(7);
        // As the demonstration alone, it was fired from nowhere in particular.
        expect(scene.projectileStartX[flown]).toBeUndefined();
    });

    it("still draws a ship it is joined to", () => {
        const seen = joined();
        const [mine, other] = hold(seen, 0).seen.ships;
        expect(mine!.drawn).not.toContain(true);
        expect(other!.drawn).toEqual(seen.ships[1]!.drawn);
        expect(other!.drawn).toContain(true);
    });
});
