import { describe, expect, it } from "vitest";
import { EditorDocument } from "~/editor/document";
import { envelopes } from "~/editor/stats";
import { inReachDesign, math, parseBlueprint } from "~/sim/index";
import { firstUndone, goalsOf } from "~/features/help/Tour";
import { outOfReach, shipTutorial, type ShipTutorialOptions } from "./ShipHelp";

const engine = (x: number, y: number, angle: number) => ({ kind: "engine", x, y, angle: (angle * 180) / math.PI, length: 1.5, width: 1.5 });
const CORE = { kind: "core", x: 0, y: 0, length: 3, width: 3 };
// Placed by the face that mounts on the hull, flame outwards.
const AFT = [engine(-1.5, 0.75, math.PI), engine(-1.5, -0.75, math.PI)];
// A pair fore and a pair aft, flames outwards, at the core's corners.
const FORE_AND_AFT = [...AFT, engine(1.5, 0.75, 0), engine(1.5, -0.75, 0)];
// Each side's pair, flames outwards, either end of the core.
const PAIRS = [
    ...FORE_AND_AFT,
    engine(0.75, 1.5, math.PI / 2),
    engine(-0.75, 1.5, math.PI / 2),
    engine(0.75, -1.5, -math.PI / 2),
    engine(-0.75, -1.5, -math.PI / 2),
];
// One on each side, through the centre: cannot turn.
const CENTRED = [engine(-1.5, 0, math.PI), engine(1.5, 0, 0), engine(0, 1.5, math.PI / 2), engine(0, -1.5, -math.PI / 2)];

function goals(modules: readonly object[], options: ShipTutorialOptions = {}): Record<string, boolean | undefined> {
    const doc = new EditorDocument(parseBlueprint({ formatVersion: 2, name: "Tutorial", modules }));
    const design = doc.view.design;
    const envelope = design === null ? null : envelopes(inReachDesign(design));
    return Object.fromEntries(
        shipTutorial(doc, envelope, options).map((step) => [
            step.id,
            step.goals === undefined ? step.goal?.done : goalsOf(step).every((goal) => goal.done),
        ]),
    );
}

describe("the ship tutorial", () => {
    it("asks for a second engine behind, either side of the middle", () => {
        const one = goals([CORE, AFT[0]!]);
        expect(one.engine).toBe(true);
        expect(one.secondAft).toBe(false);
        const two = goals([CORE, ...AFT]);
        expect(two.secondAft).toBe(true);
        expect(two.balanceAft).toBe(true);
        expect(two.fore).toBe(false);
    });

    it("carries on with a ship from the first step it does not meet yet", () => {
        const doc = new EditorDocument(parseBlueprint({ formatVersion: 2, name: "Tutorial", modules: [CORE, ...AFT] }));
        const design = doc.view.design;
        const steps = shipTutorial(doc, design === null ? null : envelopes(inReachDesign(design)));
        expect(steps[firstUndone(steps)]!.id).toBe("fore");
    });

    it("counts only engines behind the core with their flame aft", () => {
        // On the side of the first engine's mount, flame out sideways: behind the core, but no push ahead.
        expect(goals([CORE, AFT[0]!, engine(-2.25, 1.5, math.PI / 2)]).secondAft).toBe(false);
    });

    it("places two behind before balancing them", () => {
        // Both to port of the middle: in place, but they turn it as they push.
        const narrow = (y: number) => ({ ...engine(-1.5, y, math.PI), width: 0.75 });
        const done = goals([CORE, narrow(0.375), narrow(1.125)]);
        expect(done.secondAft).toBe(true);
        expect(done.balanceAft).toBe(false);
    });

    it("does not balance one engine on the centre line and one off it, which turns one way far harder", () => {
        const done = goals([CORE, engine(-1.5, 0, math.PI), { ...engine(-1.5, -1.125, math.PI), width: 0.75 }]);
        expect(done.secondAft).toBe(true);
        expect(done.balanceAft).toBe(false);
        // Either side of the middle, if not evenly: balanced enough.
        expect(goals([CORE, engine(-1.5, 0.75, math.PI), { ...engine(-1.5, -1.125, math.PI), width: 0.75 }]).balanceAft).toBe(true);
    });

    it("does not pass one engine on each side, which cannot turn", () => {
        expect(goals([CORE, ...CENTRED]).fore).toBe(false);
    });

    it("passes pairs at the corners fore and aft, with or without any on the sides", () => {
        expect(goals([CORE, ...FORE_AND_AFT]).fore).toBe(true);
        expect(goals([CORE, ...PAIRS]).fore).toBe(true);
    });

    it("asks for weapons a fifth of the ship's area", () => {
        const turret = (size: number) => ({
            kind: "turret",
            x: 1.5 + size / 2,
            y: 1.5 + size / 2,
            angle: 0,
            length: size,
            width: size,
            barrels: 1,
        });
        const small = goals([CORE, ...PAIRS, turret(1)]);
        expect(small.weapon).toBe(true);
        expect(small.bigGun).toBe(false);
        expect(goals([CORE, ...PAIRS, turret(3)]).bigGun).toBe(true);
    });
});

describe("the tutorial in a skirmish", () => {
    const ARMED = [CORE, ...PAIRS, { kind: "turret", x: 3, y: 3, angle: 0, length: 3, width: 3, barrels: 1 }];

    it("adds the budget steps only in a skirmish", () => {
        expect(goals(ARMED)).not.toHaveProperty("spend");
        expect(Object.keys(goals(ARMED, { budget: { metal: 0, fuel: 0, build: 0 } }))).toEqual(
            expect.arrayContaining(["metal", "fuel", "buildTime", "spend"]),
        );
    });

    it("asks for enough of all three, and no more than the budget", () => {
        const spend = (metal: number, fuel: number, build: number) => goals(ARMED, { budget: { metal, fuel, build } }).spend;
        expect(spend(0.7, 0.5, 0.6)).toBe(true);
        expect(spend(0.69, 0.5, 0.6)).toBe(false);
        expect(spend(0.7, 0.49, 0.6)).toBe(false);
        expect(spend(0.7, 0.5, 0.59)).toBe(false);
        expect(spend(1.01, 0.5, 0.6)).toBe(false);
    });

    it("ticks each part of the budget on its own", () => {
        const doc = new EditorDocument(parseBlueprint({ formatVersion: 2, name: "Tutorial", modules: ARMED }));
        const step = shipTutorial(doc, null, { budget: { metal: 0.8, fuel: 0.1, build: 1.2 } }).find((each) => each.id === "spend")!;
        expect(goalsOf(step).map((goal) => goal.done)).toEqual([true, false, false]);
    });
});

describe("the reach tip", () => {
    const doc = (modules: readonly object[]) => new EditorDocument(parseBlueprint({ formatVersion: 2, name: "Reach", modules }));
    const boom = { kind: "structure", x: -21.5, y: 0, length: 40, width: 2 };

    it("comes up for a sound ship with an engine out of the core's reach", () => {
        expect(outOfReach(doc([CORE, boom, engine(-41.5, 0, math.PI)]))).toBe(true);
    });

    it("waits while anything is wrong, and never comes up for a ship in reach", () => {
        // Adrift: a problem, which is told first.
        expect(outOfReach(doc([CORE, engine(-41.5, 0, math.PI)]))).toBe(false);
        expect(outOfReach(doc([CORE, ...PAIRS]))).toBe(false);
    });
});
