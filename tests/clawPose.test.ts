import { describe, expect, it } from "vitest";
import { clawReach, compileBlueprint, TubeFlow, type ModuleSpec, type ShipView } from "../sim/index.js";
import { tubeNozzle, tubeRadius, tubeFlecks } from "../render/clawTube.js";
import { armThickness, clawFront, openArm } from "../render/clawArms.js";
import { type Battle, bendTo, clawPose, hasArms, poseClawsIn, surfaceAhead, tubeTipAt } from "../render/clawPose.js";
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

const battle = (ships: ShipView[]): Battle => ({ shipCount: ships.length, ships, time: 0, dt: 1 / 60 });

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
        out.forEach((ahead, k) => expect(ahead).toBeCloseTo(0.6 - Math.tan(0.3) * ((k - 4) / 4) * 0.98, 6));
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

    it("hang slack once the claw is destroyed, reaching for nothing", () => {
        const grabber = ship(1);
        const target = wall(FRONT + 0.6);
        const scene = battle([grabber, target]);
        poseClawsIn(scene);
        clawPose(grabber, CLAW);
        grabber.integrity![CLAW] = 0;
        expect(hasArms(grabber, CLAW, 100)).toBe(true);
        for (let k = 1; k < 120; k++) {
            scene.time = k / 60;
            clawPose(grabber, CLAW);
        }
        const { plus, minus } = clawPose(grabber, CLAW);
        const hung = [...plus];
        expect(hung).not.toEqual([...minus]);
        target.x += 50;
        scene.time += 1;
        clawPose(grabber, CLAW).plus.forEach((v, k) => expect(v).toBeCloseTo(hung[k]!, 2));
    });

    it.each([
        ["its ship is dead", (view: ShipView): unknown => (view.hasControl = false)],
        ["its fittings are coming out", (view: ShipView): unknown => (view.fitted = [1, 0.9])],
        ["no working core reaches it", (view: ShipView): unknown => (view.outOfReach = [false, true])],
    ])("stay where they were once %s, until it is worked again or destroyed", (_, lose) => {
        const grabber = ship(3);
        const target = wall(FRONT + 6);
        const scene = battle([grabber, target]);
        const after = (steps: number): number[] => {
            for (let k = 0; k < steps; k++) {
                scene.time += 1 / 60;
                clawPose(grabber, CLAW);
            }
            return [...clawPose(grabber, CLAW).plus];
        };
        poseClawsIn(scene);
        const spread = after(1);
        lose(grabber);
        target.x -= 4.5;
        expect(after(60)).toEqual(spread);
        // Nor does winding past it, or back, move them.
        scene.time += 5;
        expect(after(1)).toEqual(spread);
        scene.time -= 3;
        expect(after(1)).toEqual(spread);
        grabber.hasControl = true;
        grabber.outOfReach = [false, false];
        grabber.fitted = [1, 1];
        const reaching = after(1);
        expect(reaching).not.toEqual(spread);
        lose(grabber);
        grabber.integrity![CLAW] = 0;
        expect(after(60)).not.toEqual(reaching);
    });

    it("are drawn open while a new claw is fitted, whatever is ahead of it, and only then reach", () => {
        const grabber = ship(1);
        grabber.fitted = [1, 0];
        const scene = battle([grabber, wall(FRONT + 0.6)]);
        poseClawsIn(scene);
        expect(hasArms(grabber, CLAW, 100)).toBe(true);
        const rest = openArm(grabber.currentStructure.modules[CLAW]!.spec);
        clawPose(grabber, CLAW).plus.forEach((v, k) => expect(v).toBeCloseTo(rest[k]!, 1));
        const open = [...clawPose(grabber, CLAW).plus];
        grabber.fitted = [1, 1];
        scene.time = 1 / 60;
        expect([...clawPose(grabber, CLAW).plus]).not.toEqual(open);
    });

    it("follow a design as it is edited, in the one snapshot an editor keeps", () => {
        const scene = previewSnapshot(ship(1).currentStructure);
        const view = scene.ships[0]!;
        poseClawsIn(scene);
        clawPose(view, CLAW);
        for (const reach of [3, 0.5]) {
            view.currentStructure = ship(reach).currentStructure;
            const rest = openArm(view.currentStructure.modules[CLAW]!.spec);
            const { plus } = clawPose(view, CLAW);
            expect(plus.length).toBe(rest.length);
            plus.forEach((v, k) => expect(v).toBeCloseTo(rest[k]!, 1));
        }
        // And what is moved in front of it, with no time gone by.
        const target = wall(FRONT + 50);
        const placed: Battle = { ships: [ship(1), target], shipCount: 2, time: 0, dt: 0 };
        poseClawsIn(placed);
        const open = [...clawPose(placed.ships[0]!, CLAW).plus];
        target.x -= 49.4;
        expect([...clawPose(placed.ships[0]!, CLAW).plus]).not.toEqual(open);
    });

    it("follow a claw moved in a refit, the battle held", () => {
        const grabber = ship(1);
        const scene = battle([grabber, wall(FRONT + 0.6)]);
        poseClawsIn(scene);
        const met = [...clawPose(grabber, CLAW).plus];
        grabber.currentStructure = compileBlueprint({
            name: "Grabber",
            modules: [
                { kind: "core", x: 0, y: 0, length: 2, width: 2 },
                { kind: "claw", x: -1.5, y: 0, angle: Math.PI, length: 1, width: 2, reach: 1 },
            ],
        });
        const rest = openArm(grabber.currentStructure.modules[CLAW]!.spec);
        const { plus } = clawPose(grabber, CLAW);
        expect([...plus]).not.toEqual(met);
        plus.forEach((v, k) => expect(v).toBeCloseTo(rest[k]!, 1));
    });

    it("reach for a fighter only where the claw stands up to it", () => {
        const out = new Float64Array(9);
        const fighter = previewSnapshot(
            compileBlueprint({ name: "Fly", fighter: true, modules: [{ kind: "core", x: 0, y: 0, length: 4, width: 4 }] }),
        ).ships[0]!;
        fighter.x = FRONT + 2.5;
        for (const thick of [false, true]) {
            const grabber = previewSnapshot(
                compileBlueprint({
                    name: "Grabber",
                    modules: [
                        { kind: "core", x: 0, y: 0, length: 2, width: 2 },
                        { kind: "claw", x: 1.5, y: 0, length: 1, width: 4, reach: 1, ...(thick ? { thick } : {}) },
                    ],
                }),
            ).ships[0]!;
            surfaceAhead(battle([grabber, fighter]), grabber, CLAW, out);
            if (thick) expect(out[4]).toBeCloseTo(0.5, 6);
            else expect(out[4]).toBe(Infinity);
        }
    });

    it("move as smoothly in a view turned with a ship, whose ships are copied afresh each frame", () => {
        const grabber = ship(3);
        const target = wall(FRONT + 6);
        const turned = { x: 3, y: 4, angle: 0.7 };
        const frame = (time: number): number[] => {
            const ships = [grabber, target].map((each) => shipIn(turned, each));
            poseClawsIn({ ships, shipCount: 2, time, dt: 1 / 60 });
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

describe("a claw's fuel tube", () => {
    const REACH = 2;
    const scene = (): { grabber: ShipView; target: ShipView; at: Battle; tip: () => number } => {
        const grabber = ship(REACH);
        const target = wall(FRONT + 1.2);
        const at = battle([grabber, target]);
        poseClawsIn(at);
        const tip = (): number => {
            at.time += 1 / 60;
            return clawPose(grabber, CLAW).tube.tip;
        };
        return { grabber, target, at, tip };
    };
    const spec = ship(REACH).currentStructure.modules[CLAW]!.spec;

    it("is in its nozzle until it goes out to the surface, and sinks in as it cuts", () => {
        const { grabber, tip } = scene();
        expect(tip()).toBe(tubeNozzle(spec));
        grabber.clawTube = [0, 0.5];
        const half = tip();
        expect(half).toBeGreaterThan(tubeNozzle(spec));
        expect(half).toBeLessThan(1.2);
        grabber.clawTube = [0, 1];
        expect(tip()).toBeCloseTo(1.2, 6);
        expect(tubeTipAt(grabber, CLAW).x).toBeCloseTo(FRONT + 1.2, 6);
        grabber.clawTube = [0, 1.5];
        expect(tip()).toBeGreaterThan(1.2);
        expect(clawPose(grabber, CLAW).tube.cutting).toBe(true);
    });

    it("does not stretch after what it lets go of, and is in once destroyed", () => {
        const { grabber, target, tip } = scene();
        grabber.clawTube = [0, 2];
        const out = tip();
        target.x += 10;
        grabber.clawTube = [0, 1];
        expect(tip()).toBeLessThan(out);
        grabber.integrity![CLAW] = 0;
        expect(tip()).toBe(tubeNozzle(spec));
    });

    it("passes between the arms' points", () => {
        const { grabber, tip } = scene();
        grabber.clawTube = [0, 2];
        for (let k = 0; k < 120; k++) tip();
        const { plus } = clawPose(grabber, CLAW);
        expect(plus[plus.length - 1]! - armThickness(spec)).toBeGreaterThan(tubeRadius(spec));
    });

    it("shows flecks only while fuel flows, each moving towards the block", () => {
        const flecks = (time: number, flow: TubeFlow): number[][] => {
            const out: number[][] = [];
            tubeFlecks(spec, { tip: 1.2, cutting: false, flow, time }, (x0, x1, round, thick) => out.push([x0, x1, round, thick]));
            return out;
        };
        expect(flecks(0, TubeFlow.None)).toEqual([]);
        const now = flecks(1, TubeFlow.Fuel);
        expect(now.length).toBeGreaterThan(10);
        for (const [x0, x1] of now) {
            expect(x0).toBeGreaterThanOrEqual(tubeNozzle(spec));
            expect(x1).toBeLessThanOrEqual(1.2);
        }
        // The same fleck a moment on, known by its place round the tube and its thickness.
        const whole = now.find(([x0, x1]) => x0! > 0.6 && x1! < 1.2)!;
        const later = flecks(1.01, TubeFlow.Fuel).find((each) => each[2] === whole[2] && each[3] === whole[3])!;
        expect(later[0]).toBeLessThan(whole[0]!);
        expect(later[1]! - later[0]!).toBeCloseTo(whole[1]! - whole[0]!, 6);
    });
});
