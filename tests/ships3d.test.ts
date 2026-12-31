import { describe, expect, it } from "vitest";
import { bayWall, compileBlueprint, type ShipView, type Snapshot } from "../sim/index.js";
import { TORPEDO_BOAT } from "../scenarios/blueprints.js";
import { previewSnapshot } from "../editor/preview.js";
import { build, keyOf, Ships3D } from "../render/three/ships3d.js";
import { moduleDepth } from "../sim/index.js";

/** A hangar in 3D: a hollow with a floor and a roof, open at its front for its door (SCS-381). */

describe("a hangar's 3D model", () => {
    const design = compileBlueprint(TORPEDO_BOAT);
    const view = previewSnapshot(design).ships[0]!;
    const i = design.modules.findIndex((m) => m.spec.kind === "fighterBay");
    const module = design.modules[i]!;
    const spec = module.spec;
    const half = moduleDepth(design, i) / 2;
    const wall = Math.min(bayWall(spec), half);
    const model = build(view).model;
    const position = model.getAttribute("position");

    /** Each vertex of the model over the hangar's footprint, in its own frame: along its facing, across it, and up. */
    const inside = (): [number, number, number][] => {
        const out: [number, number, number][] = [];
        const c = Math.cos(module.angle);
        const s = Math.sin(module.angle);
        for (let k = 0; k < position.count; k++) {
            const dx = position.getX(k) - module.x;
            const dy = position.getY(k) - module.y;
            const along = dx * c + dy * s;
            const across = -dx * s + dy * c;
            if (Math.abs(along) <= spec.length / 2 + 1e-6 && Math.abs(across) <= spec.width / 2 + 1e-6) {
                out.push([along, across, position.getZ(k)]);
            }
        }
        return out;
    };

    it("is hollow: a floor and a roof as thick as its walls, rather than solid from bottom to top", () => {
        const points = inside();
        const bottom = Math.min(...points.map(([, , z]) => z));
        const top = Math.max(...points.filter(([, , z]) => z <= bottom + 2 * half + 1e-3).map(([, , z]) => z));
        expect(top - bottom).toBeCloseTo(2 * half, 3);
        // The floor's top and the roof's underside, across the doorway's width: a solid block has neither.
        const level = (target: number): number =>
            points.filter(([, across, z]) => Math.abs(z - target) < 0.01 && Math.abs(across) < spec.width / 2 - wall + 1e-6).length;
        expect(level(bottom + wall)).toBeGreaterThan(0);
        expect(level(top - wall)).toBeGreaterThan(0);
        // Between its walls, so none of their faces lies on another and flickers.
        for (const [along, across, z] of points) {
            if (Math.abs(z - (bottom + wall)) > 0.01 && Math.abs(z - (top - wall)) > 0.01) continue;
            expect(Math.abs(across)).toBeLessThanOrEqual(spec.width / 2 - wall + 1e-6);
            expect(along).toBeGreaterThanOrEqual(-spec.length / 2 + wall - 1e-6);
        }
    });
});

describe("ships in 3D", () => {
    it("are each drawn when one has hold of another, though they share a body", () => {
        const one = previewSnapshot(compileBlueprint(TORPEDO_BOAT));
        const ship = one.ships[0]!;
        const pair = { ...one, shipCount: 2, ships: [ship, { ...ship, team: 1 }] } as unknown as Snapshot;
        // Nothing is rendered, so its renderer need only take the shadows' settings.
        const view = new Ships3D({ shadowMap: {} } as ConstructorParameters<typeof Ships3D>[0]);
        view.update(pair, { x: ship.x, y: ship.y, scale: 10 } as Parameters<Ships3D["update"]>[1], {
            minX: -100,
            maxX: 100,
            minY: -100,
            maxY: 100,
        });
        const shown = view.scene.children.filter((child) => child.visible);
        const models = shown.flatMap((child) => child.children).filter((child) => child.type === "Group");
        expect(models.filter((group) => group.visible)).toHaveLength(2);
    });
});

describe("what a ship's 3D model is rebuilt for", () => {
    const view = previewSnapshot(compileBlueprint(TORPEDO_BOAT)).ships[0]!;
    const modules = view.currentStructure.modules;
    const keyed = (change: Partial<ShipView>): number[] => {
        const key: number[] = [];
        keyOf({ ...view, ...change }, key);
        return key;
    };
    /** Every module as it is, but the second. */
    const second = <T>(rest: T, one: T): T[] => modules.map((_, i) => (i === 1 ? one : rest));
    const whole = keyed({ integrity: second(1, 1) });

    it("is damage, a module worn out or gone, and whose it is", () => {
        expect(keyed({ integrity: second(1, 0.4) })).not.toEqual(whole);
        expect(keyed({ integrity: second(1, 0) })).not.toEqual(keyed({ integrity: second(1, 0.01) }));
        expect(keyed({ integrity: second(1, 1), drawn: second(true, false) })).not.toEqual(whole);
        expect(keyed({ integrity: second(1, 1), sides: second(view.team, view.team + 1) })).not.toEqual(whole);
        expect(keyed({ integrity: second(1, 1), team: view.team + 1 })).not.toEqual(whole);
    });

    it("is not where it is, which way it faces or how much it carries", () => {
        expect(keyed({ integrity: second(1, 1), x: 500, y: -20, angle: 2, fuel: second(1, 0.2) })).toEqual(whole);
    });
});
