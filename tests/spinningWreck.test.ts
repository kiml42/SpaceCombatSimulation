import { describe, expect, it } from "vitest";
import { SCENE_SEED } from "../scenarios/scenes.js";
import { workingClaw } from "../sim/shipClaw.js";
import { SPINNING_WRECKS, spinningWreck } from "../scenarios/spinningWreck.js";

/**
 * The Spinning Wreck scene, every variant as the battle page shows it: when each of its ships takes hold of
 * its wreck, from 0 (east of its wreck) round anticlockwise, how fast the two then turn, and what they weigh without
 * fuel of what they did when they set out, the rest having been knocked off on the way in; or when it was welded to it
 * by some other part catching on a torn edge, which is no catch; or when it could go on no longer, and why: its core or
 * its wreck destroyed, its claw lost, or its order ended for some other reason; or that it had not by `LIMIT`; and how
 * hard any of them met its wreck. Recorded in `__snapshots__` as the goldens are, describing what happens rather than
 * judging it, so a change either way shows. After a deliberate change, re-record with
 * `pnpm exec vitest run tests/spinningWreck.test.ts -u` and read the diff. Open the scene to see one go.
 */

/** How long each variant runs for at most, seconds. */
const LIMIT = 120;

describe("Spinning Wreck", () => {
    it.each(SPINNING_WRECKS.map((trial) => [trial.name, trial] as const))(
        "%s",
        (_, trial) => {
            const run = spinningWreck(SCENE_SEED, trial);
            const { bodies } = run.world;
            const { contacts } = run.collisions;
            const bodyOf = (ship: number): number => bodies.indexOf(run.ships.body(ship));
            /** What body `b` weighs without its fuel, t. */
            const dry = (b: number): number => (bodies.mass[b]! - run.ships.fuel.left(b)) / 1000;
            const setOut = run.catchers.map((ship, k) => dry(bodyOf(ship)) + dry(bodyOf(run.wrecks[k]!)));
            const ended: Record<number, string> = {};
            let hardest = 0;
            for (let t = 1; t <= LIMIT * 60 && Object.keys(ended).length < run.catchers.length; t++) {
                run.step();
                const at = `${(t / 60).toFixed(2)} s`;
                run.catchers.forEach((ship, k) => {
                    if (ended[k] !== undefined) return;
                    const b = bodyOf(ship);
                    const w = bodyOf(run.wrecks[k]!);
                    if (b >= 0 && b === w) {
                        const turning = Math.abs(bodies.angularVel[b]!).toFixed(2);
                        const held = run.ships.hullDesign[b]!.seams!.some((seam) => seam.dock === "claw");
                        ended[k] =
                            `${held ? "held" : "welded"} at ${at}, turning at ${turning} rad/s, dry ${dry(b).toFixed(1)} t of ${setOut[k]!.toFixed(1)} t`;
                    } else if (b < 0 || !run.ships.hasControl(ship)) ended[k] = `core destroyed at ${at}`;
                    else if (w < 0) ended[k] = `target destroyed at ${at}`;
                    else if (run.ships.orders[ship]!.length === 0) {
                        ended[k] = `${workingClaw(run.ships, ship, b) < 0 ? "claw lost" : "order ended"} at ${at}`;
                    }
                    for (let n = 0; n < contacts.count; n++) {
                        const pair = [contacts.a[n], contacts.b[n]];
                        if (pair.includes(b) && pair.includes(w)) hardest = Math.max(hardest, contacts.closing[n]!);
                    }
                });
            }
            const each = run.catchers.map((_, k) => ended[k] ?? `not by ${LIMIT} s`);
            expect({
                caught: `${each.filter((end) => end.startsWith("held")).length} of ${each.length}`,
                welded: `${each.filter((end) => end.startsWith("welded")).length} of ${each.length}`,
                each: Object.fromEntries(each.entries()),
                hardest: `${hardest.toFixed(1)} m/s`,
            }).toMatchSnapshot();
        },
        300_000,
    );
});
