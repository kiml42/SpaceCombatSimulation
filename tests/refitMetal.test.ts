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

/** The Rebuilder with its hold changed, and its fin, which hangs off it, left off or changed. */
const REBUILT = settleIds(REBUILDER);
const withHold = (hold: object, fin: object | null): Blueprint => ({
    ...REBUILT,
    modules: REBUILT.modules.flatMap((m): Blueprint["modules"][number][] => {
        if (!("kind" in m)) return [m];
        if (m.kind === "hold") return [{ ...m, ...hold }];
        return m.y !== 6.5 ? [m] : fin === null ? [] : [{ ...m, ...fin }];
    }),
});
const TANKED = withHold({ kind: "tank" }, {});

/** A ship built to `from` and sent to be refitted to `to`, with `spare` kg more than that takes, or as it sets out. */
function refitted(from: Blueprint, to: Blueprint, spare?: number) {
    const run = makeBattle({ seed: 1, pilots: false }, (ships, world) => ({
        a: ships.spawn(world, { design: compileBlueprint(from), x: 0, y: 0 }),
    }));
    const now = (): ShipMetal => shipMetal(capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells).ships[0]!);
    const ask = (): RefitMetal => refitMetal(refitPlan(from, to)!, compileBlueprint(to), now());
    const b = run.world.bodies.indexOf(run.ships.body(run.a));
    if (spare !== undefined) run.ships.metal.drain(b, 0, ask().aboard - ask().used - spare);
    const said = ask();
    expect(run.ships.refit(run.world, run.a, compileBlueprint(to))).toBeNull();
    for (let s = 0; s < 220 * 60 && run.ships.isRefitting(run.a); s++) run.step();
    return { said, done: !run.ships.isRefitting(run.a), left: now().aboard };
}

describe("the metal a refit takes", () => {
    it("is what a battle takes for it, with a part taken down and one refitted in place", { timeout: 30_000 }, () => {
        const { said, done, left } = refitted(settleIds(REBUILDER), REFITTED);
        expect(done).toBe(true);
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

    it.each([
        ["its hold lengthened", REBUILT, withHold({ length: 5, x: 24 }, null), true],
        ["its hold shortened", REBUILT, withHold({ length: 2, x: 22.5 }, null), true],
        ["a fin changed with no hold to put the old one in", TANKED, withHold({ kind: "tank" }, { length: 3.5 }), false],
    ])("counts on no metal there is no room to keep, with %s", { timeout: 30_000 }, (_, from, to, loses) => {
        const { said, done } = refitted(from, to);
        expect(done).toBe(false);
        expect(said.short).toBeGreaterThan(0);
        expect(said.lost > 0).toBe(loses);
        expect(metalWarnings(said).some(({ text }) => text.startsWith("Its holds come down"))).toBe(loses);
    });

    const MOVED_FIN = { id: topId(REBUILT) + 1, kind: "structure", x: 23.5, y: -6.5, length: 4, width: 3 } as const;
    it.each([["fin"], ["fin and engine"]])(
        "counts the metal of a %s used as it comes off, with no room to keep it",
        { timeout: 30_000 },
        (gone) => {
            const bare = withHold({ kind: "tank" }, null);
            const kept = bare.modules.filter((m) => gone === "fin" || !("kind" in m) || m.kind !== "engine");
            const { said, done, left } = refitted(TANKED, { ...bare, modules: [...kept, MOVED_FIN] });
            expect(done).toBe(true);
            expect(said.short).toBe(0);
            expect(left).toBeGreaterThan(said.left - 20);
        },
    );

    it("warns of leaving its main gun little to fire, by how long it could fire for", () => {
        const full = compileBlueprint(ARMED);
        const standing = new Map([["all", compileBlueprint(CLAWED).modules.reduce((kg, { stats }) => kg + stats.structureMass, 0)]]);
        const plan = refitPlan(CLAWED, ARMED)!;
        const ship = { standing, holds: new Map([["all", 1e6]]), carried: 0, robots: 0 };
        const { short: needed } = refitMetal(plan, full, { ...ship, aboard: 0 });
        const warned = (spare: number) =>
            metalWarnings(refitMetal(plan, full, { ...ship, aboard: needed + spare })).map(({ text }) => text);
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
