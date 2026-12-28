import { describe, expect, it } from "vitest";
import { legOf, newPose, place, HEAD, stand, toolsOf, workOf } from "../render/companion.js";
import { scrapeSparks, workLight, workSparks } from "../render/companionWork.js";
import { CompanionTask } from "../sim/index.js";

const working = () => {
    const pose = stand(newPose(), 0, 0, 0);
    pose.height = 0.57;
    pose.tilt = 0.52;
    pose.leaning = 1;
    pose.task = CompanionTask.Weld;
    return pose;
};

describe("the companion's tools", () => {
    it("meet at the work, and tuck in under its chin otherwise", () => {
        const tools = new Float64Array(18);
        const pose = working();
        toolsOf(pose, tools);
        const work = workOf(pose);
        for (const tip of [6, 15]) expect(Math.hypot(tools[tip]! - work.x, tools[tip + 1]! - work.y)).toBeLessThan(0.05);
        const idle = stand(newPose(), 0, 0, 0);
        toolsOf(idle, tools);
        const head = [0, 0, 0];
        place(idle, HEAD.x, 0, 0, head);
        for (const tip of [6, 15]) {
            expect(tools[tip]! - head[0]!).toBeLessThan(0.35);
            expect(tools[tip + 2]!).toBeLessThan(head[2]!);
        }
    });

    it("have its elbows out either side of them", () => {
        const pose = working();
        const leg = new Float64Array(9);
        for (const [hand, side] of [
            [0, 1],
            [4, -1],
        ] as const) {
            pose.feet.set([0.7, 0.14 * side, 0.05], 3 * hand);
            legOf(pose, hand, leg);
            expect(leg[4]! * side).toBeGreaterThan(0.4);
        }
    });

    it("light up and spark the same whenever the same moment is drawn", () => {
        const pose = working();
        const sparks = (time: number): number[] => {
            const all: number[] = [];
            workSparks(pose, time, (...spark) => all.push(...spark));
            return all;
        };
        expect(sparks(12.3).length).toBeGreaterThan(0);
        expect(sparks(12.3)).toEqual(sparks(12.3));
        expect(sparks(12.3)).not.toEqual(sparks(12.35));
        expect(workLight(pose, 5)).toEqual(workLight(pose, 5));
        pose.task = CompanionTask.None;
        expect(sparks(12.3)).toEqual([]);
        expect(workLight(pose, 5)).toBeNull();
    });

    it("strikes most sparks where a foot is torn loose, flying the way it was dragged", () => {
        const struck = (torn: number, age: number): number => {
            let count = 0;
            for (let n = 0; n < 40; n++)
                scrapeSparks({ x0: 0, y0: 0, x1: 0.1, y1: 0, age, torn, n }, (x, _y, z, vx) => {
                    expect(vx).toBeGreaterThan(0);
                    expect(x).toBeGreaterThanOrEqual(0.1);
                    expect(z).toBeGreaterThan(0);
                    count++;
                });
            return count;
        };
        expect(struck(0, 0)).toBeGreaterThan(0);
        expect(struck(1, 0)).toBeGreaterThan(4 * struck(0, 0));
        expect(struck(1, 1)).toBe(0);
    });
});
