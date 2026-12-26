import { describe, expect, it } from "vitest";
import { type Blueprint, type ModuleSpec } from "../sim/index.js";
import { EditorDocument } from "../editor/document.js";
import { sayFault } from "../editor/problems.js";

const core: ModuleSpec = { kind: "core", x: 0, y: 0, length: 3, width: 3 };
const turret: ModuleSpec = { kind: "turret", x: 0, y: 2.5, length: 2, width: 2 };
const engine = (x: number, y: number): ModuleSpec => ({ kind: "engine", x, y, angle: Math.PI, length: 0.8, width: 1.6 });

describe("a layout's problems, as the editor says them", () => {
    it("names modules by kind: the one of its kind, a or an one of several, another a second of those", () => {
        const modules = [core, engine(-1.9, 0), engine(-2.3, 1.2), turret];
        expect(sayFault({ message: "New ship: modules 1 and 3 overlap", modules: [1, 3] }, "New ship", modules).text).toBe(
            "an engine and the turret overlap",
        );
        expect(sayFault({ message: "New ship: modules 1 and 2 overlap", modules: [1, 2] }, "New ship", modules)).toEqual({
            text: "an engine and another engine overlap",
            modules: [1, 2],
        });
        expect(
            sayFault({ message: "New ship: module 0 touches nothing — every module must be attached", modules: [0] }, "New ship", modules)
                .text,
        ).toBe("the core touches nothing — every module must be attached");
    });

    it("rewords only the reference it opens with, not the module numbers of a craft's fault it quotes", () => {
        const slipway: ModuleSpec = { kind: "slipway", x: 6, y: 0, length: 4, width: 4 };
        const modules = [core, engine(-1.9, 0), slipway, { ...slipway, y: 5 }];
        const said = sayFault(
            {
                message: "Ship, module 3 — slipway: Tug cannot be built: Tug, module 3 — engine: length and width must be positive",
                modules: [3],
            },
            "Ship",
            modules,
        );
        expect(said.text).toBe("a slipway — slipway: Tug cannot be built: Tug, module 3 — engine: length and width must be positive");
    });

    it("leaves a number it cannot tie to the fault's modules, and a fault about the whole layout, as they were", () => {
        const said = sayFault({ message: "Ship: no core — a ship needs at least one core module", modules: [] }, "Ship", [core]);
        expect(said.text).toBe("no core — a ship needs at least one core module");
        expect(sayFault({ message: "Ship: modules 4 and 5 overlap", modules: [4, 5] }, "Ship", [core]).text).toBe(
            "modules 4 and 5 overlap",
        );
    });

    it("are worded so in the document, each with the modules it is about", () => {
        const blueprint = { name: "Test", modules: [core, engine(-1.9, 0), engine(-1.9, 0.4)] } as Blueprint;
        const doc = new EditorDocument(blueprint);
        const i = doc.view.problems.findIndex((p) => /overlap/.test(p));
        expect(doc.view.problems[i]).toBe("an engine and another engine overlap");
        expect(doc.view.problemModules[i]).toEqual([1, 2]);
    });
});
