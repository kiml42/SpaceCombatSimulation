import { describe, expect, it } from "vitest";
import { expandWithOrigins, math, type Blueprint, type ModuleSpec } from "../sim/index.js";
import { EditorDocument } from "../editor/document.js";
import { arrival, arriveAt, arriveOnHull } from "../editor/placing.js";
import { exhaustLeaving } from "../editor/stats.js";
import { GUNSHIP } from "../scenarios/blueprints.js";

const { PI } = math;

const core: ModuleSpec = { kind: "core", x: 0, y: 0, length: 3, width: 3 };
const ship = (modules: ModuleSpec[]): Blueprint => ({ name: "Test", modules }) as Blueprint;
const drawn = (bp: Blueprint) => expandWithOrigins(bp).modules;

describe("putting a new module on the ship", () => {
    it("puts a clicked engine behind the core, flame aft", () => {
        const doc = new EditorDocument(ship([core]));
        const arrived = arrival(doc, { kind: "engine", x: 0.75, y: 0, angle: 0, length: 1.5, width: 3 })!;
        const engine = drawn(arriveOnHull(arrived, 0.1, 0.5)!).find((m) => m.kind === "engine")!;
        // Its mounting face against the core's back at -1.5, its block's middle 0.75 further aft.
        expect(engine.x).toBeCloseTo(-2.25, 9);
        expect(engine.y).toBeCloseTo(0, 9);
        expect(math.normalizeAngle(engine.angle! - PI)).toBeCloseTo(0, 9);
    });

    it("puts a second clicked engine beside the first, flame aft, hanging past the core's corner where its back is full", () => {
        const engine = { kind: "engine", x: 0, y: 0, angle: 0, length: 0.8, width: 1.6 } as const;
        let doc = new EditorDocument(ship([core]));
        doc = new EditorDocument(arriveOnHull(arrival(doc, engine)!, 0.1, 0.1)!);
        const placed = drawn(arriveOnHull(arrival(doc, engine)!, 0.1, 0.1)!).filter((m) => m.kind === "engine");
        expect(placed).toHaveLength(2);
        for (const m of placed) expect(math.normalizeAngle(m.angle! - PI)).toBeCloseTo(0, 9);
        expect(placed[1]!.x).toBeCloseTo(placed[0]!.x, 9);
        expect(Math.abs(placed[1]!.y - placed[0]!.y)).toBeCloseTo(1.6, 9);
    });

    it("puts a third clicked engine flame aft on the other side, not sideways", () => {
        const engine = { kind: "engine", x: 0, y: 0, angle: 0, length: 0.8, width: 1.6 } as const;
        let doc = new EditorDocument(ship([core]));
        for (let i = 0; i < 3; i++) doc = new EditorDocument(arriveOnHull(arrival(doc, engine)!, 0.1, 0.1)!);
        const placed = drawn(doc.blueprint).filter((m) => m.kind === "engine");
        expect(placed).toHaveLength(3);
        for (const m of placed) {
            expect(math.normalizeAngle(m.angle! - PI)).toBeCloseTo(0, 9);
            expect(m.x).toBeCloseTo(-1.9, 9);
        }
        expect(placed.map((m) => m.y).sort((a, b) => a - b)).toEqual([
            expect.closeTo(-1.6, 9),
            expect.closeTo(0, 9),
            expect.closeTo(1.6, 9),
        ]);
    });

    it("puts no clicked engine where its flame meets its own ship, on a real one", () => {
        for (const [length, width] of [
            [0.8, 1.6],
            [1.5, 3],
        ] as const) {
            let doc = new EditorDocument(GUNSHIP);
            for (let i = 0; i < 6; i++) {
                doc = new EditorDocument(arriveOnHull(arrival(doc, { kind: "engine", x: 0, y: 0, angle: 0, length, width })!, 0.1, 0.1)!);
                const modules = drawn(doc.blueprint);
                expect(exhaustLeaving(modules, modules.length - 1)).toBeGreaterThan(0.999);
            }
        }
    });

    it("puts engines wider than the core flame aft", () => {
        for (const [width, coreSide] of [
            [3, 2],
            [1.6, 1.5],
        ] as const) {
            const engine = { kind: "engine", x: 0, y: 0, angle: 0, length: 0.8, width } as const;
            let doc = new EditorDocument(ship([{ ...core, length: coreSide, width: coreSide }]));
            for (let i = 0; i < 2; i++) doc = new EditorDocument(arriveOnHull(arrival(doc, engine)!, 0.1, 0.1)!);
            const placed = drawn(doc.blueprint).filter((m) => m.kind === "engine");
            expect(placed).toHaveLength(2);
            for (const m of placed) expect(math.normalizeAngle(m.angle! - PI)).toBeCloseTo(0, 9);
        }
    });

    it("puts a clicked gun at the bow, barrel forward", () => {
        const doc = new EditorDocument(ship([core]));
        const arrived = arrival(doc, { kind: "hullGun", x: 0, y: 0, angle: PI, length: 2, width: 2, barrels: 1 })!;
        const gun = drawn(arriveOnHull(arrived, 0.1, 0.5)!).find((m) => m.kind === "hullGun")!;
        expect(gun.x).toBeCloseTo(2.5, 9);
        expect(math.normalizeAngle(gun.angle ?? 0)).toBeCloseTo(0, 9);
    });

    it("drops one dragged in on the hull near the pointer, or just there when the hull is out of reach", () => {
        const doc = new EditorDocument(ship([core]));
        const arrived = arrival(doc, { kind: "structure", x: 0, y: 0, length: 2, width: 2 })!;
        const near = drawn(arriveAt(arrived, 0.2, 3, 2, 0.1, 0.5)).at(-1)!;
        expect([near.x, near.y]).toEqual([0, 2.5]);
        const far = drawn(arriveAt(arrived, 20.2, 3.1, 2, 0.1, 0.5)).at(-1)!;
        expect([far.x, far.y]).toEqual([20, 3]);
        // Alt leaves the hull out.
        const free = drawn(arriveAt(arrived, 0.2, 3, 2, 0.1, 0.5, true)).at(-1)!;
        expect([free.x, free.y]).toEqual([0, 3]);
    });
});
