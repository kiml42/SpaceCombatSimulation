import { describe, expect, it } from "vitest";
import { blueprintFaults, expandWithOrigins, type Blueprint, type ModuleSpec } from "../sim/index.js";
import { parseBlueprint, serialiseBlueprint } from "../sim/blueprintFile.js";
import { EditorDocument } from "../editor/document.js";
import { movePlacement, positionHandle, removeCopy, takeOutOfAssembly } from "../editor/edit.js";
import {
    addMirrored,
    centred,
    isTwin,
    joinMirror,
    mirrorGroup,
    mirrorSelection,
    mirrorSide,
    sortPlaced,
    sortSelection,
} from "../editor/mirrorMode.js";
import { arrival, arriveAt, settled } from "../editor/placing.js";

const core: ModuleSpec = { kind: "core", x: 0, y: 0, length: 3, width: 3 };
const block = (x: number, y: number): ModuleSpec => ({ kind: "structure", x, y, length: 2, width: 2 });
const ship = (modules: ModuleSpec[]): Blueprint => ({ name: "Test", modules }) as Blueprint;
const drawn = (bp: Blueprint) => expandWithOrigins(bp).modules;
const ys = (bp: Blueprint) => drawn(bp).map((m) => m.y);

describe("mirror mode", () => {
    it("adds a module with a reflected copy across the centreline", () => {
        const added = addMirrored(ship([core]), block(0, 3))!;
        expect(ys(added.blueprint)).toEqual([0, 3, -3]);
        const again = addMirrored(added.blueprint, block(2, 5))!;
        expect(ys(again.blueprint)).toEqual([0, 3, 5, -3, -5]);
        // One group, placed twice at the origin.
        expect(Object.keys(again.blueprint.assemblies!)).toEqual(["mirrored"]);
        expect(again.blueprint.modules.slice(1)).toEqual([
            { use: "mirrored", x: 0, y: 0 },
            { use: "mirrored", x: 0, y: 0, mirror: true },
        ]);
    });

    it("keeps its flag through a file", () => {
        const added = addMirrored(ship([core]), block(0, 3))!.blueprint;
        const back = parseBlueprint(JSON.parse(JSON.stringify(serialiseBlueprint(added))));
        expect(mirrorGroup(back)).toBe("mirrored");
    });

    it("counts a module as centred when it overlaps its reflection by more than half", () => {
        expect(centred(block(0, 0))).toBe(true);
        expect(centred(block(0, 0.4))).toBe(true);
        expect(centred(block(0, 0.6))).toBe(false);
        expect(centred(block(0, 1))).toBe(false);
    });

    it("adds a centred module single, and a module off the centreline mirrored", () => {
        const doc = new EditorDocument(ship([core]));
        doc.setMirrorMode(true);
        const arrived = arrival(doc, block(0, 0))!;
        expect(arrived.mirrored).toBe(true);

        const middle = settled(arrived, arriveAt(arrived, 3.2, 0.2, 0, 0.1, 0.5, true));
        expect(drawn(middle.blueprint)).toHaveLength(2);
        expect(middle.blueprint.assemblies).toBeUndefined();
        expect(middle.path).toEqual([{ index: 1, copy: 0 }]);
        expect(drawn(middle.blueprint)[middle.drawn]!.x).toBe(3);

        const side = settled(arrived, arriveAt(arrived, 0.2, 3, 0, 0.1, 0.5, true));
        expect(ys(side.blueprint)).toEqual([0, 3, -3]);
    });

    it("adds into a selected assembly rather than the mirror group", () => {
        const wing = {
            ...ship([core]),
            modules: [core, { use: "wing", x: 0, y: 4 }],
            assemblies: { wing: { modules: [block(0, 0)] } },
        } as Blueprint;
        const doc = new EditorDocument(wing);
        doc.setMirrorMode(true);
        doc.select([{ index: 1, copy: 0 }]);
        const arrived = arrival(doc, block(0, 0))!;
        expect(arrived.mirrored).toBe(false);
        expect(arrived.blueprint.assemblies!["wing"]!.modules).toHaveLength(2);
        expect(mirrorGroup(arrived.blueprint)).toBeNull();
    });

    it("picks a part of the group as a part, never the group", () => {
        const added = addMirrored(ship([core]), block(0, 3))!;
        const doc = new EditorDocument(added.blueprint);
        const picked = doc.resolveClick(2);
        expect(picked).toEqual(expandWithOrigins(added.blueprint).origins[2]!.path);
    });

    it("moves a lone part of the group as a part, so both sides move", () => {
        const added = addMirrored(ship([core]), block(0, 3))!;
        const origin = expandWithOrigins(added.blueprint).origins[1]!;
        expect(positionHandle(added.blueprint, origin).perCopy).toBe(false);
        expect(ys(movePlacement(added.blueprint, origin, 0, 1)!)).toEqual([0, 4, -4]);
    });

    it("deletes both sides, and taking out leaves both sides loose", () => {
        const added = addMirrored(ship([core]), block(0, 3))!;
        const origin = expandWithOrigins(added.blueprint).origins[2]!;
        expect(ys(removeCopy(added.blueprint, origin)!)).toEqual([0]);
        const taken = takeOutOfAssembly(added.blueprint, origin.path)!.blueprint;
        expect(ys(taken).sort()).toEqual([-3, 0, 3]);
        expect(taken.assemblies?.["mirrored"]).toBeUndefined();
    });

    it("finds no problem with a group left empty, and adds to it again", () => {
        const added = addMirrored(ship([core]), block(0, 3))!.blueprint;
        const emptied = removeCopy(added, expandWithOrigins(added).origins[2]!)!;
        expect(emptied.assemblies!["mirrored"]!.modules).toEqual([]);
        expect(blueprintFaults(emptied)).toEqual(blueprintFaults(ship([core])));
        const again = addMirrored(emptied, block(0, 3))!.blueprint;
        expect(ys(again)).toEqual([0, 3, -3]);
        expect(Object.keys(again.assemblies!)).toEqual(["mirrored"]);
    });

    it("joins a loose module to the group where it is", () => {
        const joined = joinMirror(ship([core, block(1, 3)]), [{ index: 1, copy: 0 }])!;
        expect(ys(joined.blueprint)).toEqual([0, 3, -3]);
        expect(drawn(joined.blueprint)[1]!.x).toBe(1);
    });

    it("writes a module put on the right as its left-hand twin, picked on the right", () => {
        const turned: ModuleSpec = { ...block(1, -3), angle: 0.5, vertices: [1, 1, -1, 1, -1, -1] };
        const added = addMirrored(ship([core]), turned)!;
        const written = added.blueprint.assemblies!["mirrored"]!.modules[0] as ModuleSpec;
        expect([written.y, written.angle, written.vertices]).toEqual([3, -0.5, [1, -1, -1, 1, -1, -1]]);
        expect(mirrorSide(added.blueprint, added.path)).toBe("right");
        // Drawn on the right exactly as it was put there.
        const there = drawn(added.blueprint)[
            expandWithOrigins(added.blueprint).origins.findIndex((o) => o.path[0]!.index === added.path[0]!.index)
        ]!;
        expect([there.y, there.angle, there.vertices]).toEqual([-3, 0.5, [1, 1, -1, 1, -1, -1]]);
    });

    it("moves a module dragged across the centreline onto the other side", () => {
        const added = addMirrored(ship([core]), block(0, 3))!;
        const origin = expandWithOrigins(added.blueprint).origins[1]!;
        const crossed = movePlacement(added.blueprint, origin, 0, -6)!;
        const sorted = sortPlaced(crossed, added.path, false);
        expect((sorted.blueprint.assemblies!["mirrored"]!.modules[0] as ModuleSpec).y).toBe(3);
        expect(mirrorSide(sorted.blueprint, sorted.path)).toBe("right");
        expect(ys(sorted.blueprint).sort()).toEqual([-3, 0, 3]);
    });

    it("in mirror mode, makes a module dragged onto the centreline single, and joins a loose one dragged off it", () => {
        const added = addMirrored(ship([core]), block(4, 3))!;
        const origin = expandWithOrigins(added.blueprint).origins[2]!;
        const onLine = movePlacement(added.blueprint, origin, 0, 3)!;
        const single = sortPlaced(onLine, origin.path, true);
        expect(single.blueprint.assemblies).toBeUndefined();
        expect(ys(single.blueprint)).toEqual([0, 0]);
        // Left alone with mirror mode off.
        expect(sortPlaced(onLine, origin.path, false).blueprint).toBe(onLine);

        const loose = ship([core, block(4, -3)]);
        const joined = sortPlaced(loose, [{ index: 1, copy: 0 }], true);
        expect(ys(joined.blueprint)).toEqual([0, 3, -3]);
        expect(mirrorSide(joined.blueprint, joined.path)).toBe("right");
        expect(sortPlaced(loose, [{ index: 1, copy: 0 }], false).blueprint).toBe(loose);
    });

    it("mirrors what is selected as one undo step, keeping it selected, where nothing is in the way", () => {
        const doc = new EditorDocument(ship([core, block(4, -3), block(0, 6), { ...core, y: -6 }, block(4, 0.8), block(8, 0)]));
        doc.select([{ index: 1, copy: 0 }]);
        expect(mirrorSelection(doc)).toBe(true);
        expect(ys(doc.blueprint).sort((a, b) => a - b)).toEqual([-6, -3, 0, 0, 0.8, 3, 6]);
        expect(mirrorSide(doc.blueprint, doc.selection!)).toBe("right");
        doc.undo();
        expect(ys(doc.blueprint)).toEqual([0, -3, 6, -6, 0.8, 0]);
        // One has a module where its reflection would go, one runs into its own reflection, and one is on the centreline.
        for (const index of [2, 4, 5]) {
            doc.select([{ index, copy: 0 }]);
            expect(mirrorSelection(doc)).toBe(false);
        }
    });

    const engine = (y: number, more: Partial<ModuleSpec> = {}): ModuleSpec => ({
        kind: "engine",
        x: -2.25,
        y,
        angle: Math.PI,
        length: 0.5,
        width: 0.5,
        nozzle: 0.5,
        ...more,
    });
    const engines = (bp: Blueprint) => drawn(bp).filter((m) => m.kind === "engine");

    it("replaces a loose twin with the reflection of an engine dragged opposite it, as part of the drag", () => {
        const doc = new EditorDocument(ship([core, engine(-1.75, { priority: 2 }), engine(-1.25, { priority: 4 })]));
        doc.setMirrorMode(true);
        const origin = doc.view.origins[2]!;
        doc.select(origin.path);
        doc.apply(movePlacement(doc.blueprint, origin, 0, 3)!);
        expect(sortSelection(doc)).toBe(true);
        expect(engines(doc.blueprint).map((m) => [m.y, m.priority])).toEqual([
            [1.75, 4],
            [-1.75, 4],
        ]);
        // Still the one dragged, though the list it is on is shorter.
        expect(mirrorSide(doc.blueprint, doc.selection!)).toBe("left");
        expect(doc.view.modules[doc.selectedModules()[0]!]!.y).toBe(1.75);
        doc.undo();
        expect(engines(doc.blueprint).map((m) => m.y)).toEqual([-1.75, -1.25]);
    });

    it("replaces a loose twin of a module added, or of a mirrored one dragged, in mirror mode only", () => {
        const doc = new EditorDocument(ship([core, engine(-1.75)]));
        doc.setMirrorMode(true);
        const arrived = arrival(doc, engine(0))!;
        const placed = settled(arrived, arriveAt(arrived, -2.25, 1.75, 0, 0.1, 0.25, true));
        expect(engines(placed.blueprint).map((m) => m.y)).toEqual([1.8, -1.8]);
        expect(drawn(placed.blueprint)[placed.drawn]!.y).toBe(1.8);

        const beside = addMirrored(ship([core, engine(-1.75)]), engine(-1.75))!;
        // Put on the right, on top of the loose one: only the reflection replaces.
        expect(engines(sortPlaced(beside.blueprint, beside.path, true).blueprint)).toHaveLength(3);
        const opposite = addMirrored(ship([core, engine(-1.75)]), engine(1.75))!;
        expect(engines(sortPlaced(opposite.blueprint, opposite.path, true).blueprint)).toHaveLength(2);
        expect(sortPlaced(opposite.blueprint, opposite.path, false).blueprint).toBe(opposite.blueprint);
    });

    it("counts as a twin one a little off in place, size and settings, but not another kind, facing or place", () => {
        const at = engine(-1.75);
        expect(isTwin(at, engine(-1.75, { priority: 3, nozzle: 0.3 }))).toBe(true);
        expect(isTwin(at, engine(-1.65, { length: 0.6, width: 0.6 }))).toBe(true);
        expect(isTwin(at, engine(-1.75, { angle: -Math.PI + 0.1 }))).toBe(true);
        expect(isTwin(at, engine(-1.75, { angle: 0 }))).toBe(false);
        expect(isTwin(at, engine(-1.75, { length: 1, width: 1 }))).toBe(false);
        expect(isTwin(at, engine(-1.25))).toBe(false);
        expect(isTwin(at, { kind: "structure", x: -2.25, y: -1.75, length: 0.5, width: 0.5 })).toBe(false);
        expect(isTwin(block(0, 3), { ...block(0, 3), angle: Math.PI })).toBe(true);
    });

    it("mirrors a hand-made pair, picked alone or together, into one mirrored module", () => {
        for (const picked of [[1], [1, 2], [2, 1]]) {
            const doc = new EditorDocument(ship([core, block(4, 3), block(4, -3)]));
            doc.select(null);
            for (const index of picked) doc.togglePath([{ index, copy: 0 }]);
            expect(mirrorSelection(doc)).toBe(true);
            expect(ys(doc.blueprint)).toEqual([0, 3, -3]);
            expect(doc.selections).toHaveLength(1);
        }
    });

    it("sorts the selection after a drag, in the same undo step, keeping it selected", () => {
        const doc = new EditorDocument(ship([core, block(4, 0)]));
        doc.apply(ship([core, block(4, -3)]));
        doc.setMirrorMode(true);
        doc.select([{ index: 1, copy: 0 }]);
        expect(sortSelection(doc)).toBe(true);
        expect(ys(doc.blueprint)).toEqual([0, 3, -3]);
        expect(mirrorSide(doc.blueprint, doc.selection!)).toBe("right");
        expect(doc.view.modules[doc.selectedModules()[0]!]!.y).toBe(-3);
        // One undo takes back the drag and the sorting together.
        doc.undo();
        expect(ys(doc.blueprint)).toEqual([0, 0]);
    });
});
