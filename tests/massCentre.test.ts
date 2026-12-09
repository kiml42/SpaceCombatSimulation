import { describe, expect, it } from "vitest";
import { compileBlueprint, layoutStats, massCentre, moduleCentre, shellOf, type ModuleSpec } from "../sim/index.js";

const hull: ModuleSpec = { kind: "core", x: 0, y: 0, length: 10, width: 10 };

/** A design of `hull` and `module`, and where the module's mass and middle are. */
function withHull(module: ModuleSpec) {
    const design = compileBlueprint({ name: "Test", modules: [hull, module] });
    const stats = layoutStats([hull, module]);
    return { design, stats, centre: moduleCentre(module), mass: massCentre(module, stats[1]!) };
}

describe("where a module's mass acts", () => {
    it("is in a rail gun's heavy block, aft of the middle of block and barrel", () => {
        const { design, stats, centre, mass } = withHull({ kind: "railGun", x: 8, y: 0, angle: 0, length: 6, width: 4 });
        expect(stats[1]!.massAlong).toBeLessThan(0);
        expect(mass.x).toBeLessThan(centre.x);
        // The ship's centre of mass is the two modules' masses where each acts.
        const total = stats[0]!.mass + stats[1]!.mass;
        expect(design.centreOfMassX).toBeCloseTo((stats[1]!.mass * mass.x) / total, 9);
        expect(design.centreOfMassX).toBeLessThan((stats[1]!.mass * centre.x) / total);
    });

    it("is a partly built shell's middle, whatever the module it becomes", () => {
        const { stats } = withHull({ kind: "railGun", x: 8, y: 0, angle: 0, length: 6, width: 4 });
        expect(shellOf({ kind: "railGun", x: 8, y: 0, angle: 0, length: 6, width: 4 }, stats[1]!, 0, 0.5).stats.massAlong).toBe(0);
    });

    it("turns with the module", () => {
        const { centre, mass, stats } = withHull({ kind: "hullGun", x: 0, y: 8, angle: Math.PI / 2, length: 6, width: 4 });
        expect(mass.x).toBeCloseTo(centre.x, 9);
        expect(mass.y - centre.y).toBeCloseTo(stats[1]!.massAlong, 9);
    });

    it("is off an engine's middle, between its block and its bells", () => {
        const engine: ModuleSpec = { kind: "engine", x: -5, y: 0, angle: Math.PI, length: 4, width: 3 };
        const { stats, centre, mass } = withHull(engine);
        expect(stats[1]!.massAlong).not.toBe(0);
        expect(Math.hypot(mass.x - centre.x, mass.y - centre.y)).toBeCloseTo(Math.abs(stats[1]!.massAlong), 9);
    });

    it("is the middle of anything whose mass is spread evenly, and of a turret, whose barrels go round", () => {
        const stats = layoutStats([hull, { kind: "turret", x: 0, y: 0, angle: 0, length: 4, width: 4 }]);
        expect(stats[0]!.massAlong).toBe(0);
        expect(stats[1]!.massAlong).toBe(0);
    });

    it("leaves the inertia about the module's own centre of mass no more than about its middle", () => {
        const gun: ModuleSpec = { kind: "railGun", x: 0, y: 0, angle: 0, length: 6, width: 4 };
        const [s] = layoutStats([gun]);
        const own = s!.inertia - s!.mass * s!.massAlong * s!.massAlong;
        expect(own).toBeGreaterThan(0);
        expect(own).toBeLessThan(s!.inertia);
    });
});
