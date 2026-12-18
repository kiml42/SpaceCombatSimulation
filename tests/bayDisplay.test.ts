import { describe, expect, it } from "vitest";
import { BAY_CRAFT_BUILDING, BAY_CRAFT_READY, compileBlueprint, type Blueprint, type ShipDesign, type ShipView } from "../sim/index.js";
import { makeBattle } from "../scenarios/battle.js";
import { DINKY } from "../scenarios/blueprints.js";
import { capture, Snapshot } from "../sim/snapshot.js";
import { ANY_RANGE, QUARRY } from "./fixtures/quarry.js";

/** What a hangar's view says of its craft, its next launch and what it is moving (SCS-381). */

const BAY = 3;

/** A core, a big tank and hold, and a hangar on its bow with two slots for Dinkies that go for anything. */
function carrierOf(docked: number, keep: number): ShipDesign {
    const doctrine = compileBlueprint(DINKY).doctrine;
    const dinky: Blueprint = { ...DINKY, doctrine: { ...doctrine, approach: { ...doctrine.approach, sortieRange: ANY_RANGE } } };
    return compileBlueprint({
        name: "Carrier",
        modules: [
            { kind: "core", x: 0, y: 0, length: 6, width: 6 },
            { kind: "tank", x: -13, y: 0, length: 20, width: 10 },
            { kind: "hold", x: -13, y: 8, length: 20, width: 6 },
            { kind: "fighterBay", x: 3 + 7, y: 0, angle: 0, length: 14, width: 6, craft: DINKY.name, docked, keep, slots: 2 },
        ],
        hangar: { [DINKY.name]: dinky },
    });
}

function scene(docked: number, keep: number, alone = false) {
    return makeBattle({ seed: 5 }, (ships, world) => {
        const c = ships.spawn(world, { design: carrierOf(docked, keep), x: 0, y: 0, angle: 0.3 });
        if (!alone) ships.spawn(world, { design: QUARRY, x: 0, y: 5000, team: 1 });
        return { c };
    });
}
type Run = ReturnType<typeof scene>;

function view(run: Run): ShipView {
    return capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams).ships.find((v) => v.ship === run.c)!;
}

/** Each craft in the hangar as [state, progress]. */
function craftOf(v: ShipView): [number, number][] {
    const craft = v.bayCraft ?? [];
    const out: [number, number][] = [];
    for (let k = 0; k < craft.length; k += 4) if (craft[k] === BAY) out.push([craft[k + 1]!, craft[k + 2]!]);
    return out;
}

describe("a hangar's view", () => {
    it("shows the craft it sets out with ready, and its track full, with nothing near to go for", () => {
        const run = scene(2, 0, true);
        run.step();
        const v = view(run);
        expect(craftOf(v)).toEqual([
            [BAY_CRAFT_READY, 1],
            [BAY_CRAFT_READY, 1],
        ]);
        expect(v.bayLoad?.[BAY]).toBe(1);
        expect(v.bayPulse).toEqual([]);
        // Its runway from the design it set out with, so a rebuilt hull still draws its track.
        const layout = run.ships.designs[run.c]!.bays![0]!.layout;
        expect(v.bayRunway?.[BAY]).toBe(layout.runway);
        expect(v.bayCraftLong?.[BAY]).toBe(layout.long);
    });

    it("shows a craft it is building, further on as the work goes", () => {
        const run = scene(0, 1, true);
        let first = -1;
        let later = -1;
        for (let s = 0; s < 120 * 60 && later < 0; s++) {
            run.step();
            const building = craftOf(view(run)).find(([state]) => state === BAY_CRAFT_BUILDING);
            if (building === undefined) continue;
            if (first < 0) first = building[1];
            else if (building[1] > first + 0.05) later = building[1];
        }
        expect(first).toBeGreaterThanOrEqual(0);
        expect(later).toBeGreaterThan(first);
    });

    it("pulses along its track the length of a craft it throws out, empties it until that is clear, then fills it again for the next", () => {
        const run = scene(2, 0);
        let pulse: number[] | null = null;
        for (let s = 0; s < 30 * 60 && pulse === null; s++) {
            run.step();
            const p = view(run).bayPulse ?? [];
            if (p.length > 0) pulse = p.slice(0, 5);
        }
        expect(pulse).not.toBeNull();
        const [m, back, front, way, strength] = pulse!;
        expect(m).toBe(BAY);
        expect(way).toBe(1);
        expect(strength).toBe(1);
        // As long as the Dinky, nose to the door.
        const long = run.ships.designs[run.c]!.bays![0]!.layout.long;
        expect(front! - back!).toBeCloseTo(long, 1);
        // Empty while that one is carried out; then filling as the wait for the next runs, until it too goes.
        let most = 0;
        let second = false;
        let carrying = true;
        for (let s = 0; s < 120 * 60 && !second; s++) {
            run.step();
            const v = view(run);
            const moving = (v.bayPulse ?? []).length > 0;
            const load = v.bayLoad![BAY]!;
            if (carrying) {
                if (moving) expect(load).toBe(0);
                else carrying = false;
                continue;
            }
            if (moving) second = true;
            else most = Math.max(most, load);
        }
        expect(most).toBeGreaterThan(0.9);
        expect(second).toBe(true);
    });
});
