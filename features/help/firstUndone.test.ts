import { describe, expect, it } from "vitest";
import { firstUndone, type TourStep } from "./Tour";

const step = (id: string, ...done: boolean[]): TourStep => ({
    id,
    title: id,
    body: null,
    ...(done.length === 1 ? { goal: { label: id, done: done[0]! } } : { goals: done.map((d, k) => ({ label: `${id}${k}`, done: d })) }),
});

describe("where a tour carries on from", () => {
    it("is the first step with a goal not yet met", () => {
        expect(firstUndone([step("a", true), step("b", true, false), step("c", false)])).toBe(1);
        expect(firstUndone([step("a", false), step("b", true)])).toBe(0);
    });

    it("is the last step where every goal is met, and a step with none counts as met", () => {
        expect(firstUndone([step("a", true), { id: "b", title: "b", body: null }, step("c", true)])).toBe(2);
        expect(firstUndone([])).toBe(0);
    });
});
