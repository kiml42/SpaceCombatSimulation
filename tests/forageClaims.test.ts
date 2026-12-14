import { describe, expect, it } from "vitest";
import { asteroidBlueprint, compileBlueprint, math, NEUTRAL_TEAM } from "../sim/index.js";
import { Rng } from "../sim/rng.js";
import { makeBattle } from "../scenarios/battle.js";
import { REPLICATOR, SCAVENGER } from "../scenarios/blueprints.js";

const rock = (radius: number, seed: number) =>
    compileBlueprint(asteroidBlueprint("Rock", { radius, kernel: false, ore: 0.2, ice: 0.6 }, new Rng(seed)));

/** Two friendly ships either side of a rock, `first` choosing first, and another rock further off. */
function twoOnOne(radius: number, first = compileBlueprint(SCAVENGER), apart = 200, second = first) {
    return makeBattle({ seed: 3 }, (ships, world) => ({
        near: ships.spawn(world, { design: rock(radius, 2), x: 0, y: 0, team: NEUTRAL_TEAM }),
        far: ships.spawn(world, { design: rock(40, 3), x: 0, y: 700, team: NEUTRAL_TEAM }),
        a: ships.spawn(world, { design: first, x: -apart, y: 0, angle: 0, team: 0 }),
        b: ships.spawn(world, { design: second, x: apart, y: 0, angle: math.PI, team: 0 }),
    }));
}

describe("friends' claims on a source", () => {
    it("leaves a rock with room for one to the friend going for it, and takes the other", () => {
        const run = twoOnOne(10);
        for (let t = 0; t < 5 * 60; t++) run.step();
        const targets = [run.ships.salvaging[run.a], run.ships.salvaging[run.b]];
        expect(targets).toContain(run.near);
        expect(targets).toContain(run.far);
    });

    it("keeps two Replicators off one small rock, where one would break the other's hold", () => {
        const run = twoOnOne(20, compileBlueprint(REPLICATOR), 350);
        for (let t = 0; t < 180 * 60; t++) run.step();
        expect(run.totalSevered).toBe(0);
        expect(run.ships.isMoored(run.a)).toBe(true);
        expect(run.ships.isMoored(run.b)).toBe(true);
        expect(run.ships.parkedCarrier(run.a)).not.toBe(run.ships.parkedCarrier(run.b));
    });

    it("leaves a rock a big friend takes all of, though a small ship alone would have room on it", () => {
        // Room round it for four Scavengers, but not for a Scavenger beside a Replicator.
        const run = twoOnOne(30, compileBlueprint(REPLICATOR), 350, compileBlueprint(SCAVENGER));
        for (let t = 0; t < 5 * 60; t++) run.step();
        expect(run.ships.salvaging[run.a]).toBe(run.near);
        expect(run.ships.salvaging[run.b]).toBe(run.far);
    });

    it("shares a rock with room round it for both", () => {
        const run = twoOnOne(40);
        for (let t = 0; t < 5 * 60; t++) run.step();
        expect(run.ships.salvaging[run.a]).toBe(run.near);
        expect(run.ships.salvaging[run.b]).toBe(run.near);
    });
});
