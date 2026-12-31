import { describe, expect, it } from "vitest";
import { capture, NESTLED_HEIGHT, Snapshot, STANDING_HEIGHT } from "../sim/index.js";
import { leap, LEAPING } from "../scenarios/leap.js";
import { companionsOf } from "../render/companionPoses.js";
import { DECK_TOP } from "../sim/index.js";
import { surfaceAt } from "../render/three/ships3d.js";

describe("a companion in a battle", () => {
    const battle = leap();
    const seen = (steps: number): { shot: Snapshot; poses: { x: number; y: number; height: number }[] } => {
        for (let k = 0; k < steps; k++) battle.step();
        const shot = capture(new Snapshot(), battle.world, battle.ships, battle.projectiles, battle.beams, battle.wells);
        const poses: { x: number; y: number; height: number }[] = [];
        companionsOf(shot.ships[LEAPING]!, ({ x, y, height }) => poses.push({ x, y, height }));
        return { shot, poses };
    };

    it("is nestled on its pad at home, on its core's deck", () => {
        const { shot, poses } = seen(60);
        expect(poses).toHaveLength(1);
        expect(poses[0]!.height).toBe(NESTLED_HEIGHT);
        expect(surfaceAt(shot, poses[0]!.x, poses[0]!.y)).toBeCloseTo(DECK_TOP, 9);
    });

    it("stands clear of any hull on its way across", () => {
        while (!((battle.ships.leapers[0]?.aloft ?? 0) > 2)) battle.step();
        const { shot, poses } = seen(0);
        expect(shot.ships[LEAPING]!.leap?.at).toBe("flying");
        expect(poses).toHaveLength(1);
        expect(poses[0]!.height).toBeCloseTo(STANDING_HEIGHT, 2);
        expect(surfaceAt(shot, poses[0]!.x, poses[0]!.y)).toBeNull();
    });
});
