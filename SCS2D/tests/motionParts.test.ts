import { describe, expect, it } from "vitest";
import { compileBlueprint } from "../sim/index.js";
import { makeBattle } from "../scenarios/battle.js";
import { duel } from "../scenarios/duel.js";
import { SIDE_WELL } from "../scenarios/battle.js";
import { DINKY } from "../scenarios/blueprints.js";
import { parseView } from "../host/viewSettings.js";
import { QUARRY } from "./fixtures/quarry.js";
import { ALL_PARTS, motionRows } from "../render/canvas2d.js";
import { capture, Snapshot } from "../sim/snapshot.js";

/** The parts of what a pilot asks for, as the view is given them. */
interface Parts {
    clearAx: readonly number[];
    clearAy: readonly number[];
    holdAx: readonly number[];
    holdAy: readonly number[];
}

describe("the parts of what a pilot asks for", () => {
    it("holds a ship up against a well's pull, away from the well", () => {
        const run = duel();
        const ships = run.ships as typeof run.ships & Parts;
        const bodies = run.world.bodies;
        let seen = 0;
        for (let s = 0; s < 10 * 60; s++) {
            run.step();
            for (let i = 0; i < ships.count; i++) {
                const hx = ships.holdAx[i]!;
                const hy = ships.holdAy[i]!;
                if (!Number.isFinite(hx) || !(Math.hypot(hx, hy) > 0)) continue;
                const b = bodies.indexOf(ships.body(i));
                expect(hx * (bodies.x[b]! - SIDE_WELL.x) + hy * (bodies.y[b]! - SIDE_WELL.y)).toBeGreaterThan(0);
                seen++;
            }
        }
        expect(seen).toBeGreaterThan(100);
    });

    it("asks nothing against the pull of a well it is falling round in orbit", () => {
        const design = compileBlueprint(DINKY);
        // Alone, with no orders: it settles into orbit round the well rather than holding still under it.
        const run = makeBattle({ seed: 1, wells: [SIDE_WELL] }, (ships, world) => ({
            ship: ships.spawn(world, { design, x: 0, y: 0, team: 0 }),
        }));
        const ships = run.ships as typeof run.ships & Parts;
        run.step();
        expect(Math.hypot(ships.holdAx[run.ship]!, ships.holdAy[run.ship]!)).toBeLessThan(1e-9);
    });

    it("keeps two ships closing on each other apart, each away from the other", () => {
        const design = compileBlueprint(DINKY);
        const run = makeBattle({ seed: 1 }, (ships, world) => {
            const a = ships.spawn(world, { design, x: -40, y: 0, vx: 15, team: 0 });
            const b = ships.spawn(world, { design, x: 40, y: 0, vx: -15, team: 0 });
            // Something to fly at, far off, so each is flown rather than left to drift.
            ships.spawn(world, { design: QUARRY, x: 0, y: 5000, team: 1 });
            return { a, b };
        });
        const ships = run.ships as typeof run.ships & Parts;
        // A second in, as they draw near enough for keeping clear to be most of what each wants.
        for (let s = 0; s < 60; s++) run.step();
        // Each pushed back the way it came: the first towards -x, the second towards +x.
        expect(ships.clearAx[run.a]!).toBeLessThan(0);
        expect(ships.clearAx[run.b]!).toBeGreaterThan(0);
        // And nothing to hold against out here.
        expect(ships.holdAx[run.a]!).toBe(-0);
    });
});

describe("which parts a view shows apart", () => {
    const defaults = { arcs: "none" as const, teamShots: false, strips: true, speed: 1 };

    it("shows them all where nothing was kept", () => {
        // Left out, which is all of them.
        expect(parseView(null, defaults).parts ?? ALL_PARTS).toEqual(ALL_PARTS);
        expect(parseView(JSON.stringify({ speed: 2 }), defaults).parts).toEqual(ALL_PARTS);
    });

    it("keeps each as it was set, and any it cannot read as it was by default", () => {
        const kept = parseView(JSON.stringify({ parts: { clear: false, hold: "yes" } }), defaults).parts;
        expect(kept).toEqual({ clear: false, hold: true, evade: true });
    });
});

describe("the key to a selected ship's arrows", () => {
    /** Each flown ship's rows, a few seconds into a battle. */
    function rowsIn(run: ReturnType<typeof duel>): ReturnType<typeof motionRows>[] {
        for (let s = 0; s < 5 * 60; s++) run.step();
        const shown = new Snapshot();
        capture(shown, run.world, run.ships, run.projectiles, run.beams);
        return shown.ships.slice(0, shown.shipCount).map((ship) => motionRows(ship, ALL_PARTS));
    }

    it("ends on the whole of what is asked for", () => {
        for (const rows of rowsIn(duel())) {
            if (rows.length === 0) continue;
            expect(rows.at(-1)!.label).toBe("Total");
        }
    });

    it("leaves out holding against gravity where there is none to hold against", () => {
        const design = compileBlueprint(DINKY);
        const run = makeBattle({ seed: 1 }, (ships, world) => {
            ships.spawn(world, { design, x: 0, y: 0, team: 0 });
            ships.spawn(world, { design: QUARRY, x: 0, y: 3000, team: 1 });
        }) as unknown as ReturnType<typeof duel>;
        const rows = rowsIn(run).flat();
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.some((row) => row.label === "Holding against gravity")).toBe(false);
    });

    it("shows holding against gravity under a well", () => {
        expect(rowsIn(duel()).some((rows) => rows.some((row) => row.label === "Holding against gravity"))).toBe(true);
    });
});
