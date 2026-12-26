import { describe, expect, it } from "vitest";
import { comingDown, heldBattle, shipIntegrity, stillToBuild, wear } from "../editor/battleShip.js";
import { EditorDocument } from "../editor/document.js";
import { previewSnapshot } from "../editor/preview.js";
import { duel } from "../scenarios/duel.js";
import { hooked } from "../scenarios/hooked.js";
import { Flashes } from "../render/flashes.js";
import { sidesOf } from "../render/teams.js";
import { REFITTED, refitting } from "../scenarios/mending.js";
import type { Battle } from "../scenarios/types.js";
import { DINKY } from "../scenarios/blueprints.js";
import { blueprintOf, capture, compileBlueprint, moduleCentre, refitPlan, Snapshot, type ShipView } from "../sim/index.js";
import { twinOf } from "../sim/blueprint.js";

const view = (over: Partial<ShipView> = {}): ShipView => {
    const seen = previewSnapshot(compileBlueprint(DINKY), new Snapshot()).ships[0]!;
    return { ...seen, integrity: [...seen.integrity], ...over };
};

/** The one ship of `battle` as it stands, and how many of its parts work. */
const seen = (battle: Battle): { ship: ShipView; working: number } => {
    const { world, ships, projectiles, beams, wells } = battle;
    const ship = capture(new Snapshot(), world, ships, projectiles, beams, wells).ships[0]!;
    return { ship, working: ship.integrity.filter((left) => left > 0).length };
};
const shownWorking = (ship: ShipView): number => [...shipIntegrity(ship).values()].filter((left) => left > 0).length;

describe("a ship in a battle, for the editor", () => {
    it("says what blueprint a design was compiled from, and its twin", () => {
        const design = compileBlueprint(DINKY);
        expect(blueprintOf(design)).toBe(DINKY);
        expect(blueprintOf(twinOf(design))).toBe(DINKY);
    });

    it("gives its parts' damage by key, with what is gone at 0", () => {
        const ship = view();
        const whole = ship.currentStructure;
        ship.integrity[0] = 0.25;
        const lost = { ...ship.currentStructure, modules: ship.currentStructure.modules.slice(0, -1) };
        const left = shipIntegrity({ ...ship, blueprint: whole, currentStructure: lost });
        expect(left.size).toBe(whole.keys!.length);
        expect(left.get(whole.keys![whole.modules[0]!.index]!)).toBe(0.25);
        expect(left.get(whole.keys![whole.modules.at(-1)!.index]!)).toBe(0);
    });

    it("still knows its parts once it has been refitted, and leaves out one coming down", () => {
        const battle = refitting();
        const start = seen(battle);
        expect(start.ship.currentStructure.keys).toBeUndefined();
        // The old engine, and the old fin, whose key the tank taking its place has.
        expect(shownWorking(start.ship)).toBe(start.working - 2);
        while (seen(battle).ship.refitting === true && battle.world.tick < 60 * 240) for (let i = 0; i < 60; i++) battle.step();
        const { ship, working } = seen(battle);
        expect(ship.refitting).not.toBe(true);
        expect(working).toBe(ship.blueprint!.modules.length);
        expect(shownWorking(ship)).toBe(working);
    });

    it("knows what a refit part way through has still to take down, which it can keep after all", () => {
        const battle = refitting();
        const { ship } = seen(battle);
        const left = comingDown(ship);
        expect(left.map(({ part }) => part.kind).sort()).toEqual(["engine", "structure"]);
        const doc = new EditorDocument(
            REFITTED,
            left.map(({ part }) => part),
        );
        expect(doc.refit!.built).toEqual([]);
        expect(doc.refit!.takenDown.map((part) => part.kind).sort()).toEqual(["engine", "structure"]);
        const at = moduleCentre(doc.refit!.takenDown.find((part) => part.kind === "engine")!);
        doc.keep(doc.takenDownAt(at.x, at.y));
        expect(doc.refit!.takenDown.map((part) => part.kind)).toEqual(["structure"]);
        expect(doc.selectedModules()).toEqual([doc.view.modules.length - 1]);
        // Its robots then leave the engine where it is.
        expect(battle.ships.refit(battle.world, 0, compileBlueprint(doc.blueprint))).toBeNull();
        expect(comingDown(seen(battle).ship).map(({ part }) => part.kind)).toEqual(["structure"]);
        doc.undo();
        expect(doc.refit!.takenDown).toHaveLength(2);
    });

    it("shows what is missing of a ship as to be built, and as nothing to take down if left out", () => {
        const battle = refitting();
        const opened = (): EditorDocument => {
            const { ship } = seen(battle);
            return new EditorDocument(
                REFITTED,
                comingDown(ship).map(({ part }) => part),
                stillToBuild(ship),
            );
        };
        const kinds = (doc: EditorDocument): string[] => doc.refit!.built.map((k) => doc.view.modules[k]!.kind).sort();
        const doc = opened();
        // The tank taking the old fin's place, and the new fin.
        expect(kinds(doc)).toEqual(["structure", "tank"]);
        const down = doc.refit!.takenDown;
        doc.apply({ ...doc.blueprint, modules: doc.blueprint.modules.filter((_, k) => doc.view.modules[k]!.kind !== "tank") });
        expect(kinds(doc)).toEqual(["structure"]);
        expect(doc.refit!.takenDown).toEqual(down);
        // Part built is still to be built, until it is whole.
        while (seen(battle).ship.refitting === true && battle.world.tick < 60 * 240) for (let i = 0; i < 60; i++) battle.step();
        expect(opened().refit).toBeNull();
    });

    it("takes down a part only part built, if it is left out", () => {
        const battle = refitting();
        const opened = (): EditorDocument => {
            const { ship } = seen(battle);
            return new EditorDocument(
                REFITTED,
                comingDown(ship).map(({ part }) => part),
                stillToBuild(ship),
            );
        };
        const shell = (): string | undefined => [...stillToBuild(seen(battle).ship)].find(([, state]) => state === "part built")?.[0];
        while (shell() === undefined && battle.world.tick < 60 * 60) battle.step();
        const doc = opened();
        const at = doc.view.design!.keys!.indexOf(shell()!);
        const before = doc.refit!;
        expect(before.built).toContain(at);
        doc.apply({ ...doc.blueprint, modules: doc.blueprint.modules.filter((_, m) => m !== at) });
        expect(doc.refit!.built).toHaveLength(before.built.length - 1);
        expect(doc.refit!.takenDown).toHaveLength(before.takenDown.length + 1);
        // As its robots would have it.
        expect(battle.ships.refit(battle.world, 0, compileBlueprint(doc.blueprint))).toBeNull();
        expect(comingDown(seen(battle).ship)).toHaveLength(doc.refit!.takenDown.length);
    });

    it("gives a part added no id that one still to come down has", () => {
        const doc = new EditorDocument(
            REFITTED,
            comingDown(seen(refitting()).ship).map(({ part }) => part),
        );
        doc.apply({ ...doc.blueprint, modules: [...doc.blueprint.modules, { kind: "tank", x: 60, y: 0, length: 3, width: 3 }] });
        expect(doc.leftOnKeys).not.toContain(String(doc.blueprint.modules.at(-1)!.id));
        expect(refitPlan(REFITTED, REFITTED)!.takenDownFrom).toEqual([]);
    });

    it("shows a part still to come down, but for one its replacement is drawn in place of", () => {
        const { world, ships, projectiles, beams, wells } = refitting();
        const all = capture(new Snapshot(), world, ships, projectiles, beams, wells);
        const ship = all.ships[0]!;
        const { drawn } = heldBattle(all, ship, { flashes: new Flashes(), light: undefined, sides: sidesOf([]), moving: { x: 0, y: 0 } })
            .seen.ships[0]!;
        expect(ship.currentStructure.modules.filter((_, m) => drawn![m]).map((module) => module.spec.kind)).toEqual(["engine"]);
    });

    it("knows which are left of a ship that has lost some", () => {
        const battle = duel();
        const { ships, world } = battle;
        const body = world.bodies.indexOf(ships.body(0));
        const design = ships.currentStructure(0);
        ships.damage.absorb(body, design.modules.length - 1, 1e15);
        for (let i = 0; i < 60; i++) battle.step();
        const { ship, working } = seen(battle);
        expect(ship.currentStructure).not.toBe(design);
        expect(working).toBeGreaterThan(0);
        expect(shownWorking(ship)).toBe(working);
    });

    it("counts only its own parts while hooked to another of its design", () => {
        const battle = hooked();
        const both = (): ShipView[] => {
            const { world, ships, projectiles, beams, wells } = battle;
            return capture(new Snapshot(), world, ships, projectiles, beams, wells).ships.slice(0, 2);
        };
        while (both()[0]!.body !== both()[1]!.body && battle.world.tick < 60 * 120) battle.step();
        const [a, b] = both() as [ShipView, ShipView];
        expect(a.body).toBe(b.body);
        expect(a.flownCore).not.toBe(b.flownCore);
        expect(shownWorking(a) + shownWorking(b)).toBe(a.integrity.filter((left) => left > 0).length);
        // A part lost by one is not made up for by the other's.
        const lost = a.currentStructure.modules.findIndex(
            (_, m) => a.currentStructure.pieces![m] === a.currentStructure.pieces![a.flownCore!] && m !== a.flownCore,
        );
        a.integrity[lost] = 0;
        expect(shownWorking(a)).toBe(a.integrity.filter((left) => left > 0).length - shownWorking(b));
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
