import { describe, expect, it } from "vitest";
import { type Blueprint, type ModuleSpec } from "../sim/index.js";
import { EditorDocument } from "../editor/document.js";
import { sayFault } from "../editor/problems.js";

const core: ModuleSpec = { kind: "core", x: 0, y: 0, length: 3, width: 3 };
const engine = (x: number, y: number): ModuleSpec => ({ kind: "engine", x, y, angle: Math.PI, length: 0.8, width: 1.6 });

describe("a layout's problems, as the editor says them", () => {
    it("names modules by their kind, and by where they are where the ship has more than one of that kind", () => {
        const modules = [core, engine(-1.9, 0), engine(-2.34, 1.2)];
        const said = sayFault({ message: "New ship: modules 1 and 2 overlap", modules: [1, 2] }, "New ship", modules);
        expect(said).toEqual({ text: "the engine at position (-1.9, 0) and the engine at position (-2.3, 1.2) overlap", modules: [1, 2] });
        const alone = sayFault(
            { message: "New ship: module 0 touches nothing — every module must be attached", modules: [0] },
            "New ship",
            modules,
        );
        expect(alone.text).toBe("the core touches nothing — every module must be attached");
    });

    it("leaves a number it cannot tie to the fault's modules, and a fault about the whole layout, as they were", () => {
        const said = sayFault({ message: "Ship: no core — a ship needs at least one core module", modules: [] }, "Ship", [core]);
        expect(said.text).toBe("no core — a ship needs at least one core module");
        expect(sayFault({ message: "Ship: modules 4 and 5 overlap", modules: [4, 5] }, "Ship", [core]).text).toBe(
            "modules 4 and 5 overlap",
        );
    });

    it("are worded so in the document, each with the modules it is about, which can be selected together", () => {
        const blueprint = { name: "Test", modules: [core, engine(-1.9, 0), engine(-1.9, 0.4)] } as Blueprint;
        const doc = new EditorDocument(blueprint);
        const i = doc.view.problems.findIndex((p) => /overlap/.test(p));
        expect(doc.view.problems[i]).toMatch(/^the engine at position \(.+\) and the engine at position \(.+\) overlap$/);
        expect(doc.view.problemModules[i]).toEqual([1, 2]);
        doc.selectModules(doc.view.problemModules[i]!);
        expect(doc.selections).toHaveLength(2);
        doc.selectModules([1, 1]);
        expect(doc.selections).toHaveLength(1);
    });
});
