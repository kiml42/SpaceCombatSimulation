import { describe, expect, it } from "vitest";
import { expandWithOrigins, type Blueprint, type ModuleSpec } from "../sim/index.js";
import { parseBlueprint, serialiseBlueprint } from "../sim/blueprintFile.js";
import { EditorDocument } from "../editor/document.js";
import { movePlacement, positionHandle, removeCopy, takeOutOfAssembly } from "../editor/edit.js";
import { addMirrored, centred, joinMirror, mirrorGroup } from "../editor/mirrorMode.js";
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

    it("joins a loose module to the group where it is", () => {
        const joined = joinMirror(ship([core, block(1, 3)]), [{ index: 1, copy: 0 }])!;
        expect(ys(joined.blueprint)).toEqual([0, 3, -3]);
        expect(drawn(joined.blueprint)[1]!.x).toBe(1);
    });
});
