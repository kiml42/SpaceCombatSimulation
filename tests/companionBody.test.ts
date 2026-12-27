import { describe, expect, it } from "vitest";
import { leap, LEAPING } from "../scenarios/leap.js";
import { cloneBattle } from "../scenarios/clone.js";
import { give } from "../scenarios/commands.js";
import { COMPANION_LEGS, compileBlueprint, type ShipDesign } from "../sim/index.js";
import { newBody, STANDING_HEIGHT, companionHeight, walkTo } from "../sim/companionBody.js";
import type { Battle } from "../scenarios/types.js";

const DT = 1 / 60;
/** A deck 20 m by 1 m along x: narrower than its feet stand. */
const PLANK: ShipDesign = compileBlueprint({ name: "Plank", modules: [{ kind: "core", x: 0, y: 0, length: 20, width: 1 }] });
const DECK: ShipDesign = compileBlueprint({ name: "Deck", modules: [{ kind: "core", x: 0, y: 0, length: 20, width: 20 }] });

/** Walk along +x at `speed` for `seconds`, telling `each` step. */
function walk(design: ShipDesign, speed: number, seconds: number, each: (body: ReturnType<typeof newBody>) => void): void {
    const body = newBody();
    body.folded = 0;
    for (let i = 0; i < seconds / DT; i++) {
        walkTo(body, design, -5 + i * DT * speed, 0, 0, DT);
        each(body);
    }
}

describe("the companion's feet", () => {
    it("stay where they are planted, half of them always down", () => {
        let was: { feet: Float64Array; doing: Uint8Array } | null = null;
        const stepped = new Set<number>();
        walk(DECK, 2, 4, ({ feet, doing }) => {
            let down = 0;
            for (let k = 0; k < COMPANION_LEGS; k++) {
                if (doing[k] === 0) down++;
                else stepped.add(k);
                if (was === null || doing[k] !== 0 || was.doing[k] !== 0) continue;
                expect([feet[3 * k], feet[3 * k + 1]]).toEqual([was.feet[3 * k], was.feet[3 * k + 1]]);
            }
            expect(down).toBeGreaterThanOrEqual(COMPANION_LEGS / 2);
            was = { feet: feet.slice(), doing: doing.slice() };
        });
        expect(stepped.size).toBe(COMPANION_LEGS);
    });

    it("pull in to the nearest hull where it is narrow", () => {
        walk(PLANK, 2, 4, ({ feet, doing }) => {
            for (let k = 0; k < COMPANION_LEGS; k++) if (doing[k] === 0) expect(Math.abs(feet[3 * k + 1]!)).toBeLessThanOrEqual(0.5);
        });
    });

    it("lie still once it stands still", () => {
        const body = newBody();
        body.folded = 0;
        for (let i = 0; i < 60; i++) walkTo(body, DECK, Math.min(1, i / 30), 0, 0, DT);
        const { feet } = body;
        const before = feet.slice();
        for (let i = 0; i < 60; i++) walkTo(body, DECK, 1, 0, 0, DT);
        expect(feet).toEqual(before);
    });
});

describe("the companion's body in a battle", () => {
    const bodyOf = (run: Battle) => {
        const robot = [0, 1].flatMap((b) => run.ships.robots.on(b) ?? []).find((r) => r.companion) ?? run.ships.leapers[0]!.robot;
        return robot.body!;
    };

    it("is nestled at home, and up off its pad before it sets out", () => {
        const run = leap();
        for (let i = 0; i < 60; i++) run.step();
        expect(bodyOf(run).folded).toBe(1);
        const at = { x: bodyOf(run).x, y: bodyOf(run).y };
        for (let i = 0; i < 60 * 60 && bodyOf(run).folded === 1; i++) run.step();
        while (bodyOf(run).folded > 0.05) {
            expect(Math.hypot(bodyOf(run).x - at.x, bodyOf(run).y - at.y)).toBeLessThan(0.3);
            run.step();
        }
        expect(companionHeight(0)).toBe(STANDING_HEIGHT);
    });

    it("is copied with a battle, so a rewind shows it as it was", () => {
        const run = leap();
        give(run, { kind: "job", ships: [LEAPING], on: true });
        for (let i = 0; i < 60 * 31; i++) run.step();
        const copy = cloneBattle(run);
        for (let i = 0; i < 300; i++) {
            run.step();
            copy.step();
        }
        expect(bodyOf(copy)).toEqual(bodyOf(run));
        expect(bodyOf(copy)).not.toBe(bodyOf(run));
    });
});
