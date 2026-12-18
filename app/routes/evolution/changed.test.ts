import { describe, expect, it } from "vitest";
import { changedSentence } from "./changed";

describe("changedSentence", () => {
    it("names modules by kind, and the shared part they are in, not by their place in the file", () => {
        expect(changedSentence(["layout[3] engine: slid 2.4 m across itself"])).toBe("an engine moved");
        expect(changedSentence(["Side[4] engine: slid 2.4 m across itself, stopping against a neighbour"])).toBe("an engine in Side moved");
        expect(changedSentence(["layout[2] hullGun: reseated on a tank, turned 0° → 90°"])).toBe("a hull gun moved onto a tank");
        expect(changedSentence(["wingBox[0] structure: length 4 → 5, moving 2 alongside"])).toBe("armour in wingBox lengthened");
    });

    it("says which way a doctrine number went, by the doctrine panel's label", () => {
        expect(changedSentence(["doctrine.targeting.preferredMass 2.967 → 3.014"])).toBe("size wanted raised");
        expect(changedSentence(["doctrine.approach.standoff 0.8 → 0.7"])).toBe("range cap lowered");
        expect(changedSentence(["layout[1] hullGun: engineWeight 0 → 5"])).toBe("a hull gun's aim: engines raised");
    });

    it("strips a number's values and units to its name", () => {
        expect(changedSentence(["layout[1] hullGun: barrels 2 → 3"])).toBe("a hull gun's barrels raised");
        expect(changedSentence(["layout[1] hullGun: barrel 20 → 18 calibres"])).toBe("a hull gun's barrel length lowered");
        expect(changedSentence(["layout[0] core: fuel share default → 0.3"])).toBe("a core's fuel share set");
    });

    it("reads structural changes", () => {
        expect(changedSentence(["layout[1]: hullGun refitted as hullBeam"])).toBe("a hull gun refitted as a hull beam");
        expect(changedSentence(["layout[5] tank: removed"])).toBe("a tank removed");
        expect(changedSentence(["layout[5] tank: a battery added to its fore face"])).toBe("a battery added");
        expect(changedSentence(["layout[5] tank: copied onto the aft face of an engine"])).toBe("a tank copied onto an engine");
        expect(changedSentence(["layout[2] Side: a reflected instance placed"])).toBe("a reflected copy of Side placed");
        expect(changedSentence(["whole ship scaled by 1.05"])).toBe("made bigger");
        expect(changedSentence(["layout[1] hullGun: now main"])).toBe("a hull gun now main");
        expect(changedSentence(["layout[4] warhead: made thick"])).toBe("a warhead made thick");
        expect(changedSentence(["layout[0] core: landing gear taken off"])).toBe("a core's landing gear taken off");
        expect(changedSentence(["Corvette scaled by 0.981"])).toBe("Corvette made smaller");
    });

    it("names a fleet's design once before what was done to it, and says a repeated change once", () => {
        expect(
            changedSentence([
                "Corvette: Side[4] engine: slid 2.4 m across itself",
                "Corvette: layout[2] hullGun: reseated on a tank, turned 0° → 90°",
                "Corvette: Side[1] engine: slid 1 m along itself",
                "Corvette: doctrine.targeting.preferredMass 2.967 → 2.5",
                "a Corvette moved 3.2 m and turned 5°",
            ]),
        ).toBe("Corvette: an engine in Side moved (×2); a hull gun moved onto a tank; size wanted lowered; a Corvette moved and turned");
    });

    it("counts a design's drifted numbers, after what else was done to it, once there are more than a few", () => {
        expect(
            changedSentence([
                "doctrine.targeting.proximityWeight 10 → 12",
                "doctrine.targeting.preferredMass 1 → 0.9",
                "doctrine.approach.standoff 0.8 → 0.7",
                "layout[1] hullGun: engineWeight 0 → 5",
                "layout[2] engine: nozzle 1.1 → 1.3",
                "layout[3] engine: slid 1 m along itself",
            ]),
        ).toBe("an engine moved; 4 doctrine numbers and 1 module number drifted");
        expect(changedSentence(["Side[2] engine: nozzle 1.1 → 1.3"])).toBe("nozzle of an engine in Side raised");
    });

    it("keeps an edit it cannot read as it was written", () => {
        expect(changedSentence(["something new happened"])).toBe("something new happened");
        expect(changedSentence(["layout[1] hullGun: rewired somehow"])).toBe("a hull gun: rewired somehow");
    });
});
