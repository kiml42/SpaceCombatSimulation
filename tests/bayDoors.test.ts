import { describe, expect, it } from "vitest";
import { bayDoor, bayDoorLeaves, bayDoorTime, bayWall, compileBlueprint, type ModuleSpec } from "../sim/index.js";
import { makeBattle } from "../scenarios/battle.js";
import { DINKY } from "../scenarios/blueprints.js";
import { doorOpen, inBay } from "../sim/shipBay.js";
import { capture, Snapshot } from "../sim/snapshot.js";
import { hullsOverlap } from "../sim/collision.js";
import { ANY_RANGE, QUARRY } from "./fixtures/quarry.js";

/** Fighter bay doors: shut but for a fighter coming or going, folding open in two leaves a side (SCS-375). */

const BAY = 1;
const SPEC: ModuleSpec = { kind: "fighterBay", x: 0, y: 0, angle: 0, length: 14, width: 8 };

/** A core and a bay facing forward on its bow, setting out with `docked` Dinkies that sortie for anything. */
function carrier(docked = 1) {
    const doctrine = compileBlueprint(DINKY).doctrine;
    const dinky = { ...DINKY, doctrine: { ...doctrine, approach: { ...doctrine.approach, sortieRange: ANY_RANGE } } };
    return compileBlueprint({
        name: "Carrier",
        modules: [
            { kind: "core", x: 0, y: 0, length: 6, width: 6 },
            { kind: "fighterBay", x: 10, y: 0, angle: 0, length: 14, width: 6, craft: DINKY.name, docked },
        ],
        hangar: { [DINKY.name]: dinky },
    });
}

describe("a fighter bay's door", () => {
    it("lies shut across the front of the bay, its four leaves end to end from hinge to hinge", () => {
        const leaves = bayDoorLeaves(SPEC, 0, new Float64Array(17));
        // Hinged in the side walls, the outer leaves' faces flush with the module's sides.
        const hinge = SPEC.width / 2 - bayDoor(SPEC) / 2;
        expect(leaves[16]).toBeCloseTo(hinge / 2, 9);
        const ends: number[] = [];
        for (let leaf = 0; leaf < 4; leaf++) {
            expect(leaves[leaf * 4]).toBeCloseTo(SPEC.length / 2 - bayDoor(SPEC) / 2, 9);
            expect(Math.abs(leaves[leaf * 4 + 3]!)).toBeCloseTo(1, 9);
            ends.push(leaves[leaf * 4 + 1]!);
        }
        // Their middles a leaf apart, from a half-leaf in from one hinge to a half-leaf in from the other.
        ends.sort((a, b) => a - b);
        expect(ends[0]).toBeCloseTo(-hinge + hinge / 4, 9);
        expect(ends[3]).toBeCloseTo(hinge - hinge / 4, 9);
    });

    it("folds open into leaves standing out in a shallow V from either side of the doorway, clear of it", () => {
        const leaves = bayDoorLeaves(SPEC, 1, new Float64Array(17));
        const half = SPEC.width / 2 - bayWall(SPEC);
        const leaf = leaves[16]!;
        for (let side = 0; side < 2; side++) {
            const outer = side * 8;
            const inner = outer + 4;
            for (const k of [outer, inner]) {
                // Mostly out along the facing, and past the door.
                expect(Math.abs(leaves[k + 2]!)).toBeGreaterThan(0.95);
                expect(leaves[k]).toBeGreaterThan(SPEC.length / 2 - bayDoor(SPEC));
                // Neither reaches into the doorway: its inner face is at or beyond the side wall's.
                const nearest = Math.abs(leaves[k + 1]!) - (Math.abs(leaves[k + 3]!) * leaf) / 2 - bayDoor(SPEC) / 2;
                expect(nearest).toBeGreaterThanOrEqual(half - 1e-9);
            }
            // At an angle to each other, so the two are seen apart.
            const cross = leaves[outer + 2]! * leaves[inner + 3]! - leaves[outer + 3]! * leaves[inner + 2]!;
            expect(Math.abs(Math.asin(cross))).toBeGreaterThan(0.1);
        }
    });

    it("takes longer to swing the wider it is, but less than in proportion", () => {
        const wide = { ...SPEC, width: 16, length: 28 };
        expect(bayDoorTime(wide)).toBeGreaterThan(bayDoorTime(SPEC));
        expect(bayDoorTime(wide) / bayDoorTime(SPEC)).toBeLessThan(2);
    });

    it("carries a craft out until it is clear of the module, so it does not light its engines against its carrier", () => {
        const run = makeBattle({ seed: 5 }, (ships, world) => {
            const c = ships.spawn(world, { design: carrier(), x: 0, y: 0 });
            ships.spawn(world, { design: QUARRY, x: 0, y: 5000, team: 1 });
            return { c };
        });
        const { ships, world } = run;
        let f = -1;
        for (let s = 0; s < 60 * 60 && f < 0; s++) {
            run.step();
            for (let k = run.c + 1; k < ships.alive.length; k++) if (ships.alive[k] === 1 && ships.home[k] === run.c) f = k;
        }
        expect(f).toBeGreaterThanOrEqual(0);
        // Once it is no longer being carried, it does not overlap its carrier, which would let it light its engines.
        for (let s = 0; s < 30 * 60 && ships.leavingBay[f]! >= 0; s++) run.step();
        expect(ships.leavingBay[f]).toBe(-1);
        const b = world.bodies.indexOf(ships.body(f));
        const cb = world.bodies.indexOf(ships.body(run.c));
        expect(hullsOverlap(world.bodies, b, ships.hullDesign[b]!, cb, ships.hullDesign[cb]!)).toBe(false);
        // Still drifting clear, engines off, until they would no longer burn it.
        expect(ships.clearing[f]).toBe(run.c);
    });

    it("stays open between launches while the next is ready to go, and shuts once none is", () => {
        const run = makeBattle({ seed: 5 }, (ships, world) => {
            const c = ships.spawn(world, { design: carrier(2), x: 0, y: 0 });
            ships.spawn(world, { design: QUARRY, x: 0, y: 5000, team: 1 });
            return { c };
        });
        const { ships } = run;
        const out = (): number => {
            let n = 0;
            for (let f = run.c + 1; f < ships.alive.length; f++) if (ships.alive[f] === 1 && ships.home[f] === run.c) n++;
            return n;
        };
        for (let s = 0; s < 60 * 60 && out() === 0; s++) run.step();
        expect(out()).toBe(1);
        // From the first out to the second, wide open throughout.
        for (let s = 0; s < 120 * 60 && out() < 2; s++) {
            expect(doorOpen(ships, run.c, BAY)).toBe(1);
            run.step();
        }
        expect(out()).toBe(2);
        // Nothing left to go, so it shuts once the second is clear.
        let shut = false;
        for (let s = 0; s < 60 * 60 && !shut; s++) {
            run.step();
            shut = doorOpen(ships, run.c, BAY) === 0;
        }
        expect(shut).toBe(true);
    });

    it("opens before a fighter is let out, which leaves only once it is open, and shuts after it", () => {
        const run = makeBattle({ seed: 5 }, (ships, world) => {
            const c = ships.spawn(world, { design: carrier(), x: 0, y: 0 });
            ships.spawn(world, { design: QUARRY, x: 0, y: 5000, team: 1 });
            return { c };
        });
        const { ships, world } = run;
        expect(doorOpen(ships, run.c, BAY)).toBe(0);
        let opened = false;
        let launched = -1;
        for (let s = 0; s < 60 * 60 && launched < 0; s++) {
            run.step();
            if (doorOpen(ships, run.c, BAY) > 0) opened = true;
            for (let f = run.c + 1; f < ships.alive.length; f++) {
                if (ships.alive[f] === 1 && ships.home[f] === run.c) {
                    launched = f;
                    expect(doorOpen(ships, run.c, BAY)).toBe(1);
                }
            }
        }
        expect(opened).toBe(true);
        expect(launched).toBeGreaterThanOrEqual(0);
        // Open while it is inside, and shut once it is clear.
        for (let s = 0; s < 60 * 60 && doorOpen(ships, run.c, BAY) > 0; s++) {
            const b = world.bodies.indexOf(ships.body(launched));
            if (b >= 0 && inBay(ships, world.bodies, launched, b)) expect(doorOpen(ships, run.c, BAY)).toBe(1);
            run.step();
        }
        expect(doorOpen(ships, run.c, BAY)).toBe(0);
    });

    it("opens for a fighter coming in to land, which waits outside until it is open", () => {
        const doctrine = compileBlueprint(DINKY).doctrine;
        const fighter = compileBlueprint({ ...DINKY, doctrine: { ...doctrine, approach: { ...doctrine.approach, refuelBelow: 0.5 } } });
        const run = makeBattle({ seed: 3 }, (ships, world) => {
            const c = ships.spawn(world, { design: carrier(), x: 0, y: 0, angle: 0.3 });
            const f = ships.spawn(world, { design: fighter, x: 250, y: -150, angle: 0 });
            const b = world.bodies.indexOf(ships.body(f));
            for (let m = 0; m < fighter.modules.length; m++) ships.fuel.vent(b, m, ships.fuel.held(b, m) * 0.8);
            return { c, f };
        });
        const { ships, world } = run;
        // Set out with none stowed, so the bay has room for it.
        ships.stowed[run.c] = [];
        let wasShut = false;
        for (let s = 0; s < 120 * 60 && (ships.stowed[run.c]?.length ?? 0) === 0; s++) {
            run.step();
            const b = world.bodies.indexOf(ships.body(run.f));
            if (doorOpen(ships, run.c, BAY) === 0) wasShut = true;
            if (b >= 0 && ships.alive[run.f] === 1 && inBay(ships, world.bodies, run.f, b)) expect(doorOpen(ships, run.c, BAY)).toBe(1);
        }
        expect(wasShut).toBe(true);
        expect(ships.stowed[run.c]?.length).toBe(1);
    });

    it("shows open in the view on a bay that names no craft, for a fighter landing in it", () => {
        const doctrine = compileBlueprint(DINKY).doctrine;
        const fighter = compileBlueprint({ ...DINKY, doctrine: { ...doctrine, approach: { ...doctrine.approach, refuelBelow: 0.5 } } });
        const carrier = compileBlueprint({
            name: "Carrier",
            modules: [
                { kind: "core", x: 0, y: 0, length: 6, width: 6 },
                { kind: "fighterBay", x: 10, y: 0, angle: 0, length: 14, width: 6 },
            ],
        });
        const run = makeBattle({ seed: 3 }, (ships, world) => {
            const c = ships.spawn(world, { design: carrier, x: 0, y: 0, angle: 0.3 });
            const f = ships.spawn(world, { design: fighter, x: 250, y: -150, angle: 0 });
            const b = world.bodies.indexOf(ships.body(f));
            for (let m = 0; m < fighter.modules.length; m++) ships.fuel.vent(b, m, ships.fuel.held(b, m) * 0.8);
            return { c, f };
        });
        let shown = 0;
        for (let s = 0; s < 120 * 60 && shown < 1 && (run.ships.stowed[run.c]?.length ?? 0) === 0; s++) {
            run.step();
            if (s % 30 !== 0) continue;
            const view = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams).ships.find((v) => v.ship === run.c);
            shown = Math.max(shown, view?.bayDoor?.[BAY] ?? 0);
        }
        expect(shown).toBe(1);
    });
});
