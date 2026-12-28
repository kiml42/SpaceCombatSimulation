import { describe, expect, it } from "vitest";
import { leap, LEAPING } from "../scenarios/leap.js";
import { prologue } from "../scenarios/prologue.js";
import { RobotMode } from "../sim/robots.js";
import { cloneBattle } from "../scenarios/clone.js";
import { give } from "../scenarios/commands.js";
import { capture, COMPANION_LEGS, COMPANION_VIEW_STRIDE, compileBlueprint, type ShipDesign, Snapshot } from "../sim/index.js";
import { companionHeight, CompanionTask, newBody, STANDING_HEIGHT, walkTo, WORKS_AHEAD } from "../sim/companionBody.js";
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

describe("the companion at work", () => {
    /** On its first job of the prologue: an engine off one corner of its core. */
    const run = prologue();
    const robot = run.ships.robots.on(0)!.find((r) => r.companion)!;
    for (let i = 0; i < 60 * 4; i++) run.step();

    it("stands on the hull with its tools at the job", () => {
        const { body } = robot;
        expect(robot.mode).toBe(RobotMode.Working);
        const job = run.ships.hullDesign[0]!.modules[robot.at]!;
        const x = body!.x + WORKS_AHEAD * Math.cos(body!.heading);
        const y = body!.y + WORKS_AHEAD * Math.sin(body!.heading);
        expect(Math.abs(x - job.x)).toBeLessThan(job.spec.length / 2 + 0.1);
        expect(Math.abs(y - job.y)).toBeLessThan(job.spec.width / 2 + 0.1);
        // Its middle over the core, not out past it.
        expect(Math.max(Math.abs(body!.x), Math.abs(body!.y))).toBeLessThan(2);
    });

    it("leans in nose down, its hands busy and its other feet down, and lights its tools in bursts", () => {
        const tasks = new Set<number>();
        for (let i = 0; i < 150; i++) {
            run.step();
            tasks.add(robot.body!.task);
        }
        expect(tasks).toEqual(new Set([CompanionTask.None, CompanionTask.Weld]));
        expect(robot.body!.tilt).toBeGreaterThan(0.05);
    });

    it("starts a part where it goes on with it, its first strip up", { timeout: 60_000 }, () => {
        const battle = prologue();
        const hull = (): ShipDesign => battle.ships.hullDesign[battle.world.bodies.indexOf(battle.ships.body(0))]!;
        const kinds = new Set<string>();
        let started: { x: number; y: number; kind: string } | null = null;
        while (!kinds.has("hullGun") && battle.ran < 60 * 420) {
            battle.step();
            const on = battle.ships.robots.on(battle.world.bodies.indexOf(battle.ships.body(0))) ?? [];
            const companion = on.find((r) => r.companion);
            if (companion === undefined || companion.mode !== RobotMode.Working) {
                started = null;
                continue;
            }
            // From the core's middle, as the hull's own moves as it grows.
            const { centreOfMassX, centreOfMassY } = hull();
            const at = { x: companion.body!.x + centreOfMassX, y: companion.body!.y + centreOfMassY };
            if (companion.build >= 0) started = { ...at, kind: battle.ships.launched[0]!.modules[companion.build]!.spec.kind };
            else if (started !== null) {
                for (let i = 0; i < 30; i++) battle.step();
                const now = { x: companion.body!.x + hull().centreOfMassX, y: companion.body!.y + hull().centreOfMassY };
                expect(Math.hypot(now.x - started.x, now.y - started.y), started.kind).toBeLessThan(0.1);
                kinds.add(started.kind);
                started = null;
            }
        }
        expect([...kinds]).toEqual(["engine", "claw", "hullGun"]);
    });

    it("keeps at a job as each stage of it comes off, moving no faster than it can", () => {
        const battle = leap();
        while (!((battle.ships.leapers[0]?.on ?? -1) >= 0)) battle.step();
        const at = battle.ships.leapers[0]!.robot.body!;
        let longest = 0;
        let was = { height: at.height, working: 0 };
        for (let i = 0; i < 60 * 20 && battle.ships.leapers[0]!.on >= 0; i++) {
            battle.step();
            longest = Math.max(longest, at.working);
            if (at.working > 0 && was.working > 0) expect(Math.abs(at.height - was.height)).toBeLessThan(0.05);
            was = { height: at.height, working: at.working };
        }
        // Long enough to have shuffled round to another side of it.
        expect(longest).toBeGreaterThan(2.6);
    });
});

it("is given to a view as many numbers as it is read by", () => {
    const run = leap();
    run.step();
    const shot = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells);
    expect(shot.ships[LEAPING]!.companions).toHaveLength(COMPANION_VIEW_STRIDE);
});
