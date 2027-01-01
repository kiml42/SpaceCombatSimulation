import { describe, expect, it } from "vitest";
import { shipMetal, type ShipMetal } from "../editor/battleShip.js";
import { metalWarnings, refitMetal, type RefitMetal } from "../editor/refitMetal.js";
import { makeBattle } from "../scenarios/battle.js";
import { REBUILDER, REFITTED } from "../scenarios/mending.js";
import { CLAWED } from "../scenarios/prologue.js";
import { capture, compileBlueprint, firingPeriod, refitPlan, settleIds, Snapshot, topId, type Blueprint } from "../sim/index.js";

/** What the ship editor says a refit takes in metal, against what one in a battle does take. */

const GUN = { kind: "hullGun", x: -1.25, y: -2.25, angle: Math.PI, length: 1, width: 0.5, id: topId(CLAWED) + 1 } as const;
const ARMED: Blueprint = { ...CLAWED, name: "Armed", modules: [...CLAWED.modules, GUN] };

/** A ship built to `from` and sent to be refitted to `to`, with `spare` kg more than that takes, or as it sets out. */
function refitted(from: Blueprint, to: Blueprint, spare?: number) {
    const run = makeBattle({ seed: 1, pilots: false }, (ships, world) => ({
        a: ships.spawn(world, { design: compileBlueprint(from), x: 0, y: 0 }),
    }));
    const now = (): ShipMetal => shipMetal(capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells).ships[0]!);
    const ask = (): RefitMetal => refitMetal(refitPlan(from, to)!, compileBlueprint(to), now());
    const b = run.world.bodies.indexOf(run.ships.body(run.a));
    if (spare !== undefined) run.ships.metal.drain(b, 0, ask().aboard - ask().needed - spare);
    const said = ask();
    expect(run.ships.refit(run.world, run.a, compileBlueprint(to))).toBeNull();
    for (let s = 0; s < 150 * 60 && run.ships.isRefitting(run.a); s++) run.step();
    return { said, done: !run.ships.isRefitting(run.a), left: now().aboard };
}

describe("the metal a refit takes", () => {
    it("is what a battle takes for it, with a part taken down and one refitted in place", { timeout: 30_000 }, () => {
        const { said, done, left } = refitted(settleIds(REBUILDER), REFITTED);
        expect(done).toBe(true);
        expect(said.salvaged).toBeGreaterThan(0);
        expect(Math.abs(left - said.left)).toBeLessThan(20);
    });

    it.each([
        [-100, false],
        [10, true],
        [500, true],
    ])("with %i kg to spare, says rightly whether it can be finished", { timeout: 30_000 }, (spare, finishes) => {
        const { said, done, left } = refitted(CLAWED, ARMED, spare);
        expect(said.short === 0).toBe(finishes);
        expect(done).toBe(finishes);
        if (finishes) expect(left).toBeCloseTo(said.left, 0);
    });

    it("warns of leaving its main gun little to fire, by how long it could fire for", () => {
        const full = compileBlueprint(ARMED);
        const standing = new Map([["all", compileBlueprint(CLAWED).modules.reduce((kg, { stats }) => kg + stats.structureMass, 0)]]);
        const plan = refitPlan(CLAWED, ARMED)!;
        const { needed } = refitMetal(plan, full, { aboard: 0, standing, robots: 0 });
        const warned = (spare: number) =>
            metalWarnings(refitMetal(plan, full, { aboard: needed + spare, standing, robots: 0 })).map(({ text }) => text);
        const { gun } = full.turrets[0]!;
        const shotsIn = (seconds: number) => seconds / firingPeriod(gun);
        expect(warned(-100)).toEqual([expect.stringMatching(/^Not enough metal to finish this: 100 kg short/)]);
        expect(warned(gun.casing * 0.5)).toEqual(["No metal left to fire its main gun"]);
        expect(warned(gun.casing * 2.5)).toEqual([
            `Only enough metal to fire its main gun 2 times (${(2.5 * firingPeriod(gun)).toFixed(1)} seconds)`,
        ]);
        expect(warned(gun.casing * shotsIn(29))).toHaveLength(1);
        expect(warned(gun.casing * shotsIn(31))).toEqual([]);
    });
});
