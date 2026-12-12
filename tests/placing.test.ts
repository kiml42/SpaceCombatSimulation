import { describe, expect, it } from "vitest";
import { expandWithOrigins, math, type Blueprint, type ModuleSpec } from "../sim/index.js";
import { EditorDocument } from "../editor/document.js";
import { arrival, arriveAt, arriveOnHull, sizedLike } from "../editor/placing.js";

const { PI } = math;

const core: ModuleSpec = { kind: "core", x: 0, y: 0, length: 3, width: 3 };
const ship = (modules: ModuleSpec[]): Blueprint => ({ name: "Test", modules }) as Blueprint;
const drawn = (bp: Blueprint) => expandWithOrigins(bp).modules;

describe("putting a new module on the ship", () => {
    it("puts a clicked engine behind the core, flame aft", () => {
        const doc = new EditorDocument(ship([core]));
        const arrived = arrival(doc, { kind: "engine", x: 0, y: 0, angle: 0, length: 1.5, width: 3 })!;
        const engine = drawn(arriveOnHull(arrived, 0.1, 0.5)!).find((m) => m.kind === "engine")!;
        expect(engine.x).toBeCloseTo(-1.5, 9);
        expect(engine.y).toBeCloseTo(0, 9);
        expect(math.normalizeAngle(engine.angle! - PI)).toBeCloseTo(0, 9);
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

    it("takes its size from the last of its kind", () => {
        const engine: ModuleSpec = { kind: "engine", x: -1.5, y: 0, angle: PI, length: 2.5, width: 4 };
        const spec: ModuleSpec = { kind: "engine", x: 0, y: 0, angle: 0, length: 1.5, width: 3 };
        expect(sizedLike(spec, [core, engine])).toMatchObject({ length: 2.5, width: 4 });
        expect(sizedLike({ ...spec, kind: "tank" }, [core, engine])).toBeNull();
    });
});
