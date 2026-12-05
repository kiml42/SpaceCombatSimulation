import { describe, expect, it } from "vitest";
import { expandBlueprint, refitPlan, type Blueprint } from "../sim/index.js";
import { refitLayout, refitSchedule } from "../editor/refitPlay.js";

/** A core and a row of plates; the refit takes the last two down and builds two others. */
const FROM: Blueprint = {
    name: "Row",
    modules: [
        { id: 1, kind: "core", x: 0, y: 0, length: 6, width: 6 },
        { id: 2, kind: "structure", x: 6, y: 0, length: 6, width: 6 },
        { id: 3, kind: "structure", x: 12, y: 0, length: 6, width: 6 },
        { id: 4, kind: "structure", x: 18, y: 0, length: 6, width: 6 },
    ],
};
const TO: Blueprint = {
    name: "Row",
    modules: [
        { id: 1, kind: "core", x: 0, y: 0, length: 6, width: 6 },
        { id: 2, kind: "structure", x: 6, y: 0, length: 6, width: 6 },
        { id: 5, kind: "structure", x: 0, y: 6, length: 6, width: 6 },
        { id: 6, kind: "structure", x: 0, y: -6, length: 6, width: 6 },
    ],
};

describe("a refit shown done", () => {
    const plan = refitPlan(FROM, TO)!;
    const now = expandBlueprint(TO);

    it("takes everything down before building, and does as many at once as there are robots", () => {
        const one = refitSchedule(now, plan, 0);
        const two = refitSchedule(now, plan, 2);
        expect(one.jobs.map((job) => job.down)).toEqual([true, true, false, false]);
        const lastDown = Math.max(...two.jobs.filter((job) => job.down).map((job) => job.end));
        for (const job of two.jobs.filter((job) => !job.down)) expect(job.start).toBeGreaterThanOrEqual(lastDown);
        // One robot does them one after another; two, two at a time.
        expect(two.length).toBeCloseTo(one.length / 2);
    });

    it("has modules going as walls and coming as walls then bare metal, never blinking out or in", () => {
        const schedule = refitSchedule(now, plan, 1);
        const start = refitLayout(schedule, 0);
        expect(start.modules.length).toBe(4);
        expect(start.fitted.every((f) => f === 1)).toBe(true);
        const first = schedule.jobs[0]!;
        // Its fittings coming out first, and the module still whole.
        const early = refitLayout(schedule, first.start + 0.1 * (first.end - first.start));
        expect(early.modules).toContain(first.spec);
        expect(early.fitted.some((f) => f > 0 && f < 1)).toBe(true);
        // Then its walls coming down, a strip of it left.
        const late = refitLayout(schedule, first.start + 0.8 * (first.end - first.start));
        expect(late.modules).not.toContain(first.spec);
        expect(late.modules.length).toBe(4);
        const built = schedule.jobs.at(-1)!;
        const rising = refitLayout(schedule, built.start + 0.3 * (built.end - built.start));
        const strip = rising.modules.at(-1)!;
        expect(strip.length * strip.width).toBeLessThan(built.spec.length * built.spec.width);
        // Where the module is going, within its box, not off somewhere else.
        expect(Math.abs(strip.x - built.spec.x)).toBeLessThanOrEqual(built.spec.length / 2);
        expect(Math.abs(strip.y - built.spec.y)).toBeLessThanOrEqual(built.spec.width / 2);
        const done = refitLayout(schedule, schedule.length);
        expect(done.modules.length).toBe(4);
        expect(done.fitted.every((f) => f === 1)).toBe(true);
    });
});
