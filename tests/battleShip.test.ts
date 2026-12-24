import { describe, expect, it } from "vitest";
import { shipIntegrity, wear } from "../editor/battleShip.js";
import { EditorDocument } from "../editor/document.js";
import { previewSnapshot } from "../editor/preview.js";
import { DINKY } from "../scenarios/blueprints.js";
import { blueprintOf, compileBlueprint, Snapshot, type ShipView } from "../sim/index.js";
import { twinOf } from "../sim/blueprint.js";

const view = (over: Partial<ShipView> = {}): ShipView => {
    const seen = previewSnapshot(compileBlueprint(DINKY), new Snapshot()).ships[0]!;
    return { ...seen, integrity: [...seen.integrity], ...over };
};

describe("a ship in a battle, for the editor", () => {
    it("says what blueprint a design was compiled from, and its twin", () => {
        const design = compileBlueprint(DINKY);
        expect(blueprintOf(design)).toBe(DINKY);
        expect(blueprintOf(twinOf(design))).toBe(DINKY);
    });

    it("gives its parts' damage by key, with what is gone at 0", () => {
        const whole = compileBlueprint(DINKY);
        const ship = view({ blueprint: whole });
        ship.integrity[0] = 0.25;
        const lost = { ...ship.currentStructure, modules: ship.currentStructure.modules.slice(0, -1) };
        const left = shipIntegrity({ ...ship, currentStructure: lost });
        expect(left.size).toBe(whole.keys!.length);
        expect(left.get(whole.keys![whole.modules[0]!.index]!)).toBe(0.25);
        expect(left.get(whole.keys![whole.modules.at(-1)!.index]!)).toBe(0);
    });

    it("keeps that damage on the design in the editor, but for what is to be built", () => {
        const ship = view();
        ship.integrity[0] = 0.25;
        ship.integrity[1] = 0.5;
        const left = shipIntegrity(ship);
        // The document gives every module an id, which must not lose them.
        const design = new EditorDocument(DINKY).view.design!;
        const drawn = previewSnapshot(design, new Snapshot()).ships[0]!;
        wear(drawn, left, [1]);
        expect(drawn.integrity[0]).toBe(0.25);
        expect(drawn.integrity[1]).toBe(1);
    });
});
