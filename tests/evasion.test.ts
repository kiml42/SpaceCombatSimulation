import { describe, expect, it } from "vitest";
import { compileBlueprint, DAMAGE_ENERGY_PER_KG, DEFAULT_DOCTRINE, type Blueprint, type WellSpec } from "../sim/index.js";
import { makeBattle, SIDE_WELL } from "../scenarios/battle.js";
import { GUNSHIP } from "../scenarios/blueprints.js";
import { longRange } from "../scenarios/longRange.js";

/**
 * A Gunship keeping a sideways speed of up to `tangentialMax` m/s, and so evading within it, holding each push
 * `evasionHold` flight times, `range` from another that shoots at it, among `wells`.
 */
function scene(tangentialMax: number, range = 2000, seed = 3, evasionHold = 1, wells: WellSpec[] = []) {
    const evading: Blueprint = {
        ...GUNSHIP,
        doctrine: {
            targeting: { ...DEFAULT_DOCTRINE.targeting, ...GUNSHIP.doctrine?.targeting },
            approach: { ...DEFAULT_DOCTRINE.approach, ...GUNSHIP.doctrine?.approach, tangentialMin: 0, tangentialMax, evasionHold },
        },
    };
    return makeBattle({ seed, wells }, (ships, world) => {
        const c = ships.spawn(world, { design: compileBlueprint(evading), x: 0, y: 0, team: 0 });
        const d = ships.spawn(world, { design: compileBlueprint(GUNSHIP), x: range, y: 0, angle: Math.PI, team: 1 });
        return { c, d };
    });
}

interface Evading {
    evadeSide: readonly number[];
    evadePush: readonly number[];
    evadeAx: readonly number[];
    evadeAy: readonly number[];
    pilotAx: readonly number[];
    pilotAy: readonly number[];
    clearAx: readonly number[];
    clearAy: readonly number[];
    holdAx: readonly number[];
    holdAy: readonly number[];
}

/** All its pilot asks for besides evading: its own aims, keeping clear, and holding against gravity. */
const pilotX = (ships: Evading, i: number): number => ships.pilotAx[i]! + ships.clearAx[i]! + ships.holdAx[i]!;
const pilotY = (ships: Evading, i: number): number => ships.pilotAy[i]! + ships.clearAy[i]! + ships.holdAy[i]!;

describe("evasive manoeuvres", () => {
    it("does not evade with no room in its band of sideways speeds", () => {
        const run = scene(0);
        const ships = run.ships as unknown as Evading;
        for (let s = 0; s < 10 * 60; s++) {
            run.step();
            expect(ships.evadePush[run.c]).toBe(0);
            // Zero, or nothing at all on a step nothing flew it.
            expect(ships.evadeAx[run.c] || 0).toBe(0);
            expect(ships.evadeAy[run.c] || 0).toBe(0);
        }
    });

    it("does not evade with its pushes held for no time, whatever room its band has", () => {
        const run = scene(60, 2000, 3, 0);
        const ships = run.ships as unknown as Evading;
        for (let s = 0; s < 10 * 60; s++) {
            run.step();
            expect(ships.evadePush[run.c]).toBe(0);
        }
    });

    it("pushes sideways either way, holding each push a while", () => {
        // A band narrow enough for a Gunship's push to cross its middle often, which it leans towards.
        const run = scene(2, 2000, 1);
        const ships = run.ships as unknown as Evading;
        // Neither hurt, so the gun it evades is there the whole time.
        for (const ship of [run.c, run.d]) run.ships.damage.protect(run.world.bodies.indexOf(run.ships.body(ship)));
        const sides: number[] = [];
        for (let s = 0; s < 60 * 60; s++) {
            run.step();
            if (ships.evadePush[run.c] === 0) continue;
            const side = ships.evadeSide[run.c]!;
            expect(Math.sign(ships.evadePush[run.c]!)).toBe(side);
            if (sides[sides.length - 1] !== side) sides.push(side);
        }
        expect(sides).toContain(1);
        expect(sides).toContain(-1);
        // Held: a few changes a minute, not one a step.
        expect(sides.length).toBeLessThan(60);
    });

    it("asks for its evasion square across the line of fire, on top of what else it asks for", () => {
        const run = scene(30, 2000, 1);
        const ships = run.ships as unknown as Evading;
        const bodies = run.world.bodies;
        // Neither hurt, so its pilot flies it the whole time.
        for (const ship of [run.c, run.d]) run.ships.damage.protect(bodies.indexOf(run.ships.body(ship)));
        let seen = 0;
        for (let s = 0; s < 30 * 60; s++) {
            run.step();
            const ax = ships.evadeAx[run.c]!;
            const ay = ships.evadeAy[run.c]!;
            if (!(ax !== 0 || ay !== 0)) continue;
            expect(Number.isNaN(ships.pilotAx[run.c]!)).toBe(false);
            seen++;
            const b = bodies.indexOf(run.ships.body(run.c));
            const e = bodies.indexOf(run.ships.body(run.d));
            const lineX = bodies.x[b]! - bodies.x[e]!;
            const lineY = bodies.y[b]! - bodies.y[e]!;
            // Square to the line of fire, as asked before the step moved them.
            expect(Math.abs(ax * lineX + ay * lineY) / (Math.hypot(ax, ay) * Math.hypot(lineX, lineY))).toBeLessThan(0.05);
        }
        expect(seen).toBeGreaterThan(0);
    });

    it("never asks for less push across the line of fire than its evasion, whatever its pilot asks", () => {
        const run = scene(30, 2000, 1);
        const ships = run.ships as unknown as Evading;
        const bodies = run.world.bodies;
        // Neither hurt, so its pilot flies it the whole time.
        for (const ship of [run.c, run.d]) run.ships.damage.protect(bodies.indexOf(run.ships.body(ship)));
        let opposed = 0;
        for (let s = 0; s < 30 * 60; s++) {
            run.step();
            const push = ships.evadePush[run.c]!;
            if (push === 0) continue;
            const b = bodies.indexOf(run.ships.body(run.c));
            const e = bodies.indexOf(run.ships.body(run.d));
            const d = Math.hypot(bodies.x[b]! - bodies.x[e]!, bodies.y[b]! - bodies.y[e]!);
            const ux = -(bodies.y[b]! - bodies.y[e]!) / d;
            const uy = (bodies.x[b]! - bodies.x[e]!) / d;
            const pilot = pilotX(ships, run.c) * ux + pilotY(ships, run.c) * uy;
            const net = pilot + ships.evadeAx[run.c]! * ux + ships.evadeAy[run.c]! * uy;
            if (pilot * push < 0) opposed++;
            // In the way chosen, at least its push: a step's movement leaves the line a hair off.
            expect(net * Math.sign(push)).toBeGreaterThan(Math.abs(push) * 0.99);
        }
        // Its pilot asked the other way at times, and was overruled.
        expect(opposed).toBeGreaterThan(0);
    });

    it("takes the way its pilot is already asking for across the line of fire, when it chooses one", () => {
        // A well to one side, which its pilot holds it against across the line of fire.
        const run = scene(30, 2000, 1, 1, [SIDE_WELL]);
        const ships = run.ships as unknown as Evading;
        const bodies = run.world.bodies;
        let was = 0;
        let chosen = 0;
        for (let s = 0; s < 60 * 60; s++) {
            run.step();
            const push = ships.evadePush[run.c]!;
            const side = Math.sign(push);
            if (side === 0 || side === was) {
                was = side;
                continue;
            }
            was = side;
            const b = bodies.indexOf(run.ships.body(run.c));
            const e = bodies.indexOf(run.ships.body(run.d));
            const d = Math.hypot(bodies.x[b]! - bodies.x[e]!, bodies.y[b]! - bodies.y[e]!);
            const pilot =
                (pilotX(ships, run.c) * -(bodies.y[b]! - bodies.y[e]!) + pilotY(ships, run.c) * (bodies.x[b]! - bodies.x[e]!)) / d;
            // Never against its pilot, unless its band's edge turns it back.
            const across = Math.abs(
                ((bodies.vx[b]! - bodies.vx[e]!) * -(bodies.y[b]! - bodies.y[e]!) +
                    (bodies.vy[b]! - bodies.vy[e]!) * (bodies.x[b]! - bodies.x[e]!)) /
                    d,
            );
            if (across < 30) expect(pilot * side).toBeGreaterThan(-1e-6);
            chosen++;
        }
        expect(chosen).toBeGreaterThan(0);
    });

    it("stops evading a gun whose ship has lost control", () => {
        const run = scene(30, 2000, 1);
        const ships = run.ships as unknown as Evading;
        const shooter = run.ships.currentStructure(run.d);
        let evaded = false;
        for (let s = 0; s < 20 * 60; s++) {
            if (s === 4 * 60) {
                expect(evaded).toBe(true);
                // Its cores out: its guns will not fire again.
                const body = run.world.bodies.indexOf(run.ships.body(run.d));
                shooter.modules.forEach((m, k) => {
                    if (m.spec.kind === "core") run.ships.damage.absorb(body, k, m.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
                });
            }
            run.step();
            if (s < 4 * 60) evaded ||= ships.evadePush[run.c] !== 0;
            // A step late at most: the gunner's control is looked at after the evader is flown.
            else if (s > 4 * 60) expect(ships.evadePush[run.c]).toBe(0);
        }
    });

    it("carries a Rail Corvette clear of rounds from ten kilometres that hit one not evading", () => {
        const run = longRange(20260905, 0);
        // No round strays: that is chance, and this is what evading is worth.
        run.world.rng.nextRange = () => 0;
        const bodies = run.world.bodies;
        const hit = [false, false];
        for (let s = 0; s < 200 * 60; s++) {
            run.step();
            for (let k = 0; k < run.credit.count; k++)
                for (const i of [0, 1]) if (run.credit.victim[k] === bodies.indexOf(run.ships.body(i))) hit[i] = true;
        }
        // Blue evading, Red not.
        expect(hit).toEqual([false, true]);
    });
});
