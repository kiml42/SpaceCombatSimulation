import { describe, expect, it } from "vitest";
import { ROBOT_HEAD } from "../render/robot.js";
import { ROBOT_WORKS_AT, robotFlicker, robotSparks } from "../render/robotWork.js";
import { CompanionTask } from "../sim/index.js";

const times = Array.from({ length: 300 }, (_, k) => 10 + k / 60);
const sparks = (tag: number, task: CompanionTask, time: number): number[][] => {
    const all: number[][] = [];
    robotSparks(0, 0, tag, task, time, (...spark) => all.push(spark));
    return all;
};

describe("a repair robot's light and sparks", () => {
    it("are out unless its tools are at work", () => {
        for (const time of times) {
            expect(robotFlicker(3, CompanionTask.None, time)).toBe(0);
            expect(sparks(3, CompanionTask.None, time)).toEqual([]);
        }
    });

    it("flicker, going out now and then, in only a few levels", () => {
        const seen = times.map((time) => robotFlicker(3, CompanionTask.Weld, time));
        const out = seen.filter((bright) => bright === 0).length / seen.length;
        expect(out).toBeGreaterThan(0.05);
        expect(out).toBeLessThan(0.35);
        expect(Math.max(...seen)).toBe(1);
        expect(new Set(seen).size).toBeLessThanOrEqual(5);
    });

    it("are each robot's own, and the same whenever the same moment is drawn", () => {
        const of = (tag: number): number[] => times.map((time) => robotFlicker(tag, CompanionTask.Weld, time));
        expect(of(3)).toEqual(of(3));
        expect(of(3)).not.toEqual(of(4));
        expect(sparks(3, CompanionTask.Cut, 12.3)).toEqual(sparks(3, CompanionTask.Cut, 12.3));
        expect(sparks(3, CompanionTask.Cut, 12.3)).not.toEqual(sparks(4, CompanionTask.Cut, 12.3));
    });

    it("throw a few sparks at a time, more in cutting", () => {
        const mean = (task: CompanionTask): number => times.reduce((sum, time) => sum + sparks(3, task, time).length, 0) / times.length;
        expect(mean(CompanionTask.Weld)).toBeGreaterThan(1);
        expect(mean(CompanionTask.Weld)).toBeLessThan(6);
        expect(mean(CompanionTask.Cut)).toBeGreaterThan(mean(CompanionTask.Weld));
    });

    it("are at its tools' points, ahead of its head", () => {
        expect(ROBOT_WORKS_AT).toBeGreaterThan(ROBOT_HEAD.x + ROBOT_HEAD.a);
        expect(ROBOT_WORKS_AT).toBeLessThan(ROBOT_HEAD.x + ROBOT_HEAD.a + 0.2);
    });
});
