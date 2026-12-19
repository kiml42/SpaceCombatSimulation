import { describe, expect, it } from "vitest";
import { bayDoor, comesBack, compileBlueprint, type Blueprint, type ModuleSpec, type ShipDesign } from "../sim/index.js";
import { BARE_CORE, DINKY } from "../scenarios/blueprints.js";
import { GHOST, previewSnapshot } from "../editor/preview.js";
import { craftPose, hangarAt, hangarFigures, HangarShow, type HangarState } from "../editor/hangarShow.js";

/** A selected hangar shown at work in the editor, and its craft ghosted in front of it when not. */

/** A core and a hangar facing forward on its bow, holding `craft`. */
function carrier(craft: Blueprint, bay: Partial<ModuleSpec> = {}): ShipDesign {
    return compileBlueprint({
        name: "Carrier",
        modules: [
            { kind: "core", x: 0, y: 0, length: 6, width: 6 },
            { kind: "fighterBay", x: 10, y: 0, angle: 0, length: 14, width: 6, craft: craft.name, ...bay },
        ],
        hangar: { [craft.name]: craft },
    });
}

/** The show at `t` s into a round. */
function at(design: ShipDesign, t: number): HangarState {
    return hangarAt(hangarFigures(design, design.bays![0]!), t, { open: 0, along: 0, out: false, load: 0, moving: 0 });
}

/** The show sampled every `step` s through one round. */
function round(design: ShipDesign, step = 0.01): HangarState[] {
    const cycle = hangarFigures(design, design.bays![0]!).cycle;
    const states: HangarState[] = [];
    for (let t = 0; t < cycle; t += step) states.push({ ...at(design, t) });
    return states;
}

describe("a hangar in the editor", () => {
    it("lights a berth for each slot, lit for each craft it sets out with", () => {
        const design = carrier(DINKY, { docked: 1 });
        const view = previewSnapshot(design).ships[0]!;
        const order = design.bays![0]!;
        expect(view.bayHolds?.[order.bay]).toBe(order.holds);
        expect(view.bayStowed?.[order.bay]).toBe(1);
        expect(view.bayDoor?.[order.bay]).toBe(0);
    });

    it("ghosts its craft in front of its door, only where asked", () => {
        const design = carrier(DINKY);
        expect(previewSnapshot(design).shipCount).toBe(1);
        const shot = previewSnapshot(design, undefined, true);
        expect(shot.shipCount).toBe(2);
        const ghost = shot.ships[1]!;
        expect(ghost.currentStructure).toBe(design.bays![0]!.design);
        expect(ghost.ghost).toBe(GHOST);
        // Wholly out past the front of the hangar, and in the picture's bounds.
        const bay = design.modules[design.bays![0]!.bay]!;
        const front = design.centreOfMassX + bay.x + bay.spec.length / 2;
        const box = ghost.currentStructure;
        expect(ghost.x - front).toBeGreaterThan(0);
        expect(ghost.x + box.radius).toBeLessThanOrEqual(shot.maxX);
    });

    it("lays the craft along the hangar's facing, at the runway's back to start", () => {
        const design = carrier(DINKY);
        const order = design.bays![0]!;
        const figures = hangarFigures(design, order);
        const start = craftPose(design, order, figures.start);
        const rest = craftPose(design, order, figures.rest);
        expect(rest.x).toBeGreaterThan(start.x);
        expect(rest.y).toBeCloseTo(start.y, 9);
        expect(figures.start).toBeLessThan(figures.door);
        expect(figures.rest).toBeGreaterThan(figures.door + bayDoor(design.modules[order.bay]!.spec));
    });

    it("lets a craft that does not come back out through an open door, and shuts it behind it", () => {
        const design = carrier(BARE_CORE);
        expect(comesBack(design.bays![0]!.design)).toBe(false);
        const figures = hangarFigures(design, design.bays![0]!);
        const states = round(design);
        const door = figures.door;
        // Through the doorway, until clear of the leaves, only while the door is wide open.
        for (const s of states) if (s.along > figures.start && s.along < figures.clear) expect(s.open).toBe(1);
        expect(Math.max(...states.map((s) => s.along))).toBeGreaterThan(figures.standoff);
        // It never comes back in through the door: once past it, it is gone.
        const out = states.findIndex((s) => s.along > door);
        const back = states.findIndex((s, i) => i > out && s.along <= door);
        expect(states[back]!.out).toBe(false);
        // Shut at the end, as at the start.
        expect(states[0]!.open).toBe(0);
        expect(states.at(-1)!.open).toBe(0);
    });

    it("takes a craft that comes back in again, through the door opened anew", () => {
        const design = carrier(DINKY);
        expect(comesBack(design.bays![0]!.design)).toBe(true);
        const figures = hangarFigures(design, design.bays![0]!);
        const states = round(design);
        // Out to where it waits, with the door shut behind it while it waits.
        const waiting = states.filter((s) => Math.abs(s.along - figures.standoff) < 1e-9);
        expect(waiting.length).toBeGreaterThan(0);
        expect(waiting.some((s) => s.open === 0)).toBe(true);
        // Off the runway's back and short of clear of the leaves, out or in, only while the door is wide open.
        for (const s of states) if (s.along > figures.start + 1e-9 && s.along < figures.clear) expect(s.open).toBe(1);
        // Held by the field as it is pulled in: what the view glows round.
        expect(states.some((s) => s.moving < 0)).toBe(true);
        // Back at the runway's back, and shut, at the end.
        expect(states.at(-1)!.along).toBeCloseTo(figures.start, 9);
        expect(states.at(-1)!.open).toBe(0);
    });

    it("runs only for a selected hangar, and puts a hangar back at rest once let go", () => {
        const design = carrier(DINKY, { docked: 1 });
        const index = design.modules[design.bays![0]!.bay]!.index;
        const show = new HangarShow();
        const shot = previewSnapshot(design, undefined, true);
        show.step(design, [], 1);
        expect(show.running).toBe(false);
        show.step(design, [index], 0);
        expect(show.running).toBe(true);
        // Well into the round: the door open and the craft on its way.
        const figures = hangarFigures(design, design.bays![0]!);
        show.step(design, [index], figures.doorTime + figures.throwTime + 0.1);
        show.writeInto(shot);
        expect(shot.ships[0]!.bayDoor?.[design.bays![0]!.bay]).toBe(1);
        expect(shot.ships[0]!.bayStowed?.[design.bays![0]!.bay]).toBe(0);
        expect(shot.ships[1]!.ghost).toBe(1);
        show.step(design, [], 0.1);
        expect(show.running).toBe(false);
    });
});
