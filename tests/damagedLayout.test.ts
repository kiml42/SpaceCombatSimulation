import { afterEach, describe, expect, it, vi } from "vitest";
import { compileBlueprint, DamageEffect, Ships, World } from "../sim/index.js";
import { EngineLayout } from "../sim/engines.js";
import { DINKY } from "../scenarios/blueprints.js";

/** A Dinky, and the indices of one engine and one module that is neither an engine nor a core. */
function dinky() {
    const design = compileBlueprint(DINKY);
    const world = new World({ dt: 1 / 60, seed: 1 });
    const ships = new Ships();
    const f = ships.spawn(world, { design, x: 0, y: 0, team: 0 });
    const b = world.bodies.indexOf(ships.body(f));
    const engine = design.engines[0]!.module!;
    const other = design.modules.findIndex((m) => m.spec.kind !== "engine" && m.spec.kind !== "core");
    expect(other).toBeGreaterThanOrEqual(0);
    const hit = (m: number, share: number) => ships.damage.absorb(b, m, ships.damage.capacityLeft(b, m) * share);
    return { design, ships, f, b, engine, other, hit };
}

afterEach(() => vi.restoreAllMocks());

describe("a damaged ship's engine layout", () => {
    it("is not refitted when something other than an engine is hit", () => {
        const { ships, f, b, engine, other, hit } = dinky();
        hit(engine, 0.5);
        const layout = ships.layoutOf(f);
        const refit = vi.spyOn(EngineLayout.prototype, "refit");

        const version = ships.damage.version(b);
        hit(other, 0.5);
        expect(ships.damage.version(b)).toBeGreaterThan(version);
        expect(ships.layoutOf(f)).toBe(layout);
        expect(refit).not.toHaveBeenCalled();
    });

    it("is refitted in place when an engine is hit again, to what a new one would hold", () => {
        const { design, ships, f, b, engine, hit } = dinky();
        hit(engine, 0.5);
        const layout = ships.layoutOf(f);
        expect(layout).not.toBe(design.engineLayout);
        const before = Float64Array.from(layout.maxThrust);

        hit(engine, 0.5);
        expect(ships.layoutOf(f)).toBe(layout);
        const left = design.engines.map((e) => ships.left(f, b, e.module ?? -1, DamageEffect.Thrust));
        const fresh = new EngineLayout(design.engines, left);
        expect(layout.maxThrust).toEqual(fresh.maxThrust);
        expect(layout.maxThrust).not.toEqual(before);
        expect(layout.wts).toEqual(fresh.wts);
        expect(layout.torqueScale).toBe(fresh.torqueScale);
        expect(layout.maxTorque(1)).toBe(fresh.maxTorque(1));
    });
});
