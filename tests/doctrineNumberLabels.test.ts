import { describe, expect, it } from "vitest";
import { doctrineNumberLabel, doctrineNumberSections } from "../editor/doctrine.js";
import { DOCTRINE_NUMBERS } from "../evolution/run.js";

describe("the run's doctrine charts", () => {
    it("give every chartable doctrine number a player label, under one of the panel's sections", () => {
        const sections = doctrineNumberSections(DOCTRINE_NUMBERS);
        const placed = sections.flatMap((section) => section.numbers);
        expect(placed.map((number) => number.key).sort()).toEqual([...DOCTRINE_NUMBERS].sort());
        // A key with no label of the panel's falls to "Other" under its code name: a new knob needs a row in editor/doctrine.ts.
        expect(sections.map((section) => section.title)).not.toContain("Other");
        for (const number of placed) {
            expect(number.label, number.key).not.toBe(number.key);
            expect(number.hint, number.key).not.toBe("");
            expect(doctrineNumberLabel(number.key)).toBe(number.label);
        }
    });
});

describe("a doctrine number in a run's changes", () => {
    it("is named as a thing where its label is said as a doing", () => {
        expect(doctrineNumberLabel("approach.burnWeight")).toBe("turning to burn");
        expect(doctrineNumberLabel("approach.ramRadii")).toBe("ramming range");
        expect(doctrineNumberLabel("targeting.proximityWeight")).toBe("near");
    });
});
