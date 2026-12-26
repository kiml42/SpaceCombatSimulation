import { describe, expect, it } from "vitest";
import { clawReach, compileBlueprint, type ModuleSpec, type ShipView } from "../sim/index.js";
import { armThickness, clawFront, openArm } from "../render/clawArms.js";
import { type Battle, bendTo, clawPose, poseClawsIn, surfaceAhead } from "../render/clawPose.js";
import { shipIn } from "../render/frame.js";
import { previewSnapshot } from "../editor/preview.js";

const CLAW = 1;

function ship(reach: number): ShipView {
    return previewSnapshot(
        compileBlueprint({
            name: "Grabber",
            modules: [
                { kind: "core", x: 0, y: 0, length: 2, width: 2 },
                { kind: "claw", x: 1.5, y: 0, length: 1, width: 2, reach },
            ],
        }),
    ).ships[0]!;
}

function wall(x: number, angle = 0): ShipView {
    const view = previewSnapshot(compileBlueprint({ name: "Wall", modules: [{ kind: "core", x: 0, y: 0, length: 10, width: 30 }] }))
        .ships[0]!;
    view.x = x + 5 * Math.cos(angle);
    view.y = 5 * Math.sin(angle);
    view.angle = angle;
    view.body = 2;
    return view;
}

const battle = (ships: ShipView[]): Battle => ({ shipCount: ships.length, ships, time: 0 });

/** Where the claw's block ends in the world, its ship at the middle facing +x. */
const FRONT = 2;

const links = (arm: ArrayLike<number>): number[] => {
    const out: number[] = [];
    for (let k = 0; k + 3 < arm.length; k += 2) out.push(Math.hypot(arm[k + 2]! - arm[k]!, arm[k + 3]! - arm[k + 1]!));
    return out;
};

describe("a claw's arms in a battle", () => {
    it("bend without stretching, wherever their points are sent", () => {
        for (const reach of [0.5, 1, 3]) {
            const spec: ModuleSpec = { kind: "claw", x: 0, y: 0, length: 1, width: 2, reach };
            const arm = new Float64Array(openArm(spec).length);
            for (const along of [0, 0.3, 0.7, 1, 2]) {
                for (const out of [-0.5, 0, 0.5, 1, 2]) {
                    bendTo(spec, along * reach, out, arm);
                    links(arm).forEach((long, k) => expect(long).toBeCloseTo(links(openArm(spec))[k]!, 1));
                    expect(arm[1]).toBe(openArm(spec)[1]);
                }
            }
        }
    });

    it("stay open with nothing ahead, and in no battle at all", () => {
        for (const reach of [0.5, 1, 3]) {
            const alone = ship(reach);
            const rest = openArm(alone.currentStructure.modules[CLAW]!.spec);
            expect([...clawPose(alone, CLAW).plus]).toEqual([...rest]);
            poseClawsIn(battle([alone]));
            clawPose(alone, CLAW).plus.forEach((v, k) => expect(v).toBeCloseTo(rest[k]!, 1));
        }
    });

    it("measure what is ahead across the claw, however it is turned", () => {
        const grabber = ship(1);
        const out = new Float64Array(9);
        surfaceAhead(battle([grabber, wall(FRONT + 0.6)]), grabber, CLAW, out);
        for (const ahead of out) expect(ahead).toBeCloseTo(0.6, 6);
        surfaceAhead(battle([grabber, wall(FRONT + 0.6, 0.3)]), grabber, CLAW, out);
        out.forEach((ahead, k) => expect(ahead).toBeCloseTo(0.6 - Math.tan(0.3) * ((k - 4) / 4) * 0.8, 6));
        // One flown over is under the claw as well as ahead of it.
        surfaceAhead(battle([grabber, wall(FRONT - 4)]), grabber, CLAW, out);
        for (const ahead of out) expect(ahead).toBe(Infinity);
    });

    it("rest their points on the surface, each side where it is there", () => {
        for (const reach of [0.5, 1, 3]) {
            for (const angle of [0, 0.25]) {
                const grabber = ship(reach);
                poseClawsIn(battle([grabber, wall(FRONT + 0.6 * reach, angle)]));
                const pose = clawPose(grabber, CLAW);
                const spec = grabber.currentStructure.modules[CLAW]!.spec;
                expect(clawFront(spec) + spec.x).toBeCloseTo(FRONT, 9);
                for (const [arm, side] of [
                    [pose.plus, 1],
                    [pose.minus, -1],
                ] as const) {
                    const along = arm[arm.length - 2]!;
                    const y = side * arm[arm.length - 1]!;
                    const surface = 0.6 * reach - Math.tan(angle) * y;
                    // Dug in a little, and no deeper than an arm is thick or so.
                    expect(Math.abs(along - surface)).toBeLessThan(0.16 * clawReach(spec) + armThickness(spec));
                }
            }
        }
    });

    it("spread for what is coming and draw together as it comes in, a little at a time", () => {
        const grabber = ship(3);
        const target = wall(FRONT + 6);
        const scene = battle([grabber, target]);
        poseClawsIn(scene);
        const spread = [...clawPose(grabber, CLAW).plus];
        target.x -= 4.5;
        scene.time = 1 / 60;
        const before = spread[spread.length - 1]!;
        const moved = clawPose(grabber, CLAW).plus[spread.length - 1]!;
        expect(moved).toBeLessThan(before);
        // The same frame drawn again has them where they were.
        expect(clawPose(grabber, CLAW).plus[spread.length - 1]).toBe(moved);
        for (let k = 2; k < 60; k++) {
            scene.time = k / 60;
            clawPose(grabber, CLAW);
        }
        expect(clawPose(grabber, CLAW).plus[spread.length - 1]).toBeLessThan(moved);
    });

    it("move as smoothly in a view turned with a ship, whose ships are copied afresh each frame", () => {
        const grabber = ship(3);
        const target = wall(FRONT + 6);
        const turned = { x: 3, y: 4, angle: 0.7 };
        const frame = (time: number): number[] => {
            const ships = [grabber, target].map((each) => shipIn(turned, each));
            poseClawsIn({ ships, shipCount: 2, time });
            return [...clawPose(ships[0]!, CLAW).plus];
        };
        const spread = frame(0);
        target.x -= 4.5;
        const moved = frame(1 / 60);
        const settled = frame(5);
        const last = spread.length - 1;
        expect(moved[last]).toBeLessThan(spread[last]!);
        expect(moved[last]).toBeGreaterThan(settled[last]!);
    });
});
