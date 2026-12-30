import { describe, expect, it } from "vitest";
import { Bodies } from "../sim/bodies.js";
import { Rng } from "../sim/rng.js";
import { Allocation, applyAllocation, shortfall, EngineLayout, type EngineSpec } from "../sim/engines.js";

/**
 * A wrong allocator does not crash; it produces ships that fly slightly
 * strangely, which is very hard to notice and very hard to attribute. So the
 * load-bearing tests here are invariants that must hold for *any* layout and
 * *any* demand — throttles inside their bounds, reported wrench equal to what
 * the throttles actually produce, achievable demands met exactly — checked over
 * randomised layouts rather than hand-picked cases.
 */

/** Four engines on the axes, each pushing inward: full authority, no torque. */
function crossLayout(thrust = 1000): EngineLayout {
    return new EngineLayout([
        { x: -10, y: 0, dirX: 1, dirY: 0, maxThrust: thrust },
        { x: 10, y: 0, dirX: -1, dirY: 0, maxThrust: thrust },
        { x: 0, y: -10, dirX: 0, dirY: 1, maxThrust: thrust },
        { x: 0, y: 10, dirX: 0, dirY: -1, maxThrust: thrust },
    ]);
}

/** Two engines forming a couple: pure torque, no net force. */
function coupleLayout(thrust = 500): EngineLayout {
    return new EngineLayout([
        { x: 0, y: 10, dirX: 1, dirY: 0, maxThrust: thrust },
        { x: 0, y: -10, dirX: -1, dirY: 0, maxThrust: thrust },
    ]);
}

function randomLayout(rng: Rng, count: number): EngineLayout {
    const specs: EngineSpec[] = [];
    for (let i = 0; i < count; i++) {
        specs.push({
            x: rng.nextRange(-30, 30),
            y: rng.nextRange(-30, 30),
            dirX: rng.nextRange(-1, 1),
            dirY: rng.nextRange(-1, 1),
            maxThrust: rng.nextRange(100, 5000),
        });
    }
    return new EngineLayout(specs);
}

/**
 * Assert a value to within a *relative* tolerance. Allocation on a layout that
 * cannot span all three axes goes through a ridge-regularised solve, which is
 * accurate to about nine significant figures rather than exactly — irrelevant
 * to the game, but absolute tolerances would make these tests read as though
 * precision mattered more than it does.
 */
function expectRelative(actual: number, expected: number, tolerance = 1e-7): void {
    const scale = Math.abs(expected) > 1 ? Math.abs(expected) : 1;
    expect(Math.abs(actual - expected) / scale).toBeLessThan(tolerance);
}

/** The wrench a throttle vector really produces, summed straight from the columns. */
function producedWrench(layout: EngineLayout, throttles: Float64Array) {
    let fx = 0;
    let fy = 0;
    let torque = 0;
    for (let i = 0; i < layout.count; i++) {
        fx += layout.wfx[i]! * throttles[i]!;
        fy += layout.wfy[i]! * throttles[i]!;
        torque += layout.wt[i]! * throttles[i]!;
    }
    return { fx, fy, torque };
}

describe("layout construction", () => {
    it("knows how hard it pushes, and again once refitted", () => {
        const specs: EngineSpec[] = [
            { x: 0, y: 1, dirX: 1, dirY: 0, maxThrust: 100 },
            { x: 0, y: -1, dirX: 1, dirY: 0, maxThrust: 100 },
            { x: 1, y: 0, dirX: 0, dirY: 1, maxThrust: 50 },
        ];
        const layout = new EngineLayout(specs);
        expect(layout.mostThrust).toBe(200);
        layout.refit(specs, [1, 0, 1]);
        expect(layout.mostThrust).toBe(100);
    });

    it("normalises thrust directions", () => {
        const layout = new EngineLayout([{ x: 0, y: 0, dirX: 3, dirY: 4, maxThrust: 100 }]);
        expect(layout.dirX[0]).toBeCloseTo(0.6, 12);
        expect(layout.dirY[0]).toBeCloseTo(0.8, 12);
        // The column is the full-throttle wrench, so it carries the thrust.
        expect(layout.wfx[0]).toBeCloseTo(60, 12);
        expect(layout.wfy[0]).toBeCloseTo(80, 12);
    });

    it("computes torque as r cross F", () => {
        // Mounted 10 above the centre, pushing along +x: turns the ship clockwise.
        const layout = new EngineLayout([{ x: 0, y: 10, dirX: 1, dirY: 0, maxThrust: 100 }]);
        expect(layout.wt[0]).toBeCloseTo(-1000, 9);
    });

    it("survives an engine with no direction", () => {
        const layout = new EngineLayout([{ x: 1, y: 2, dirX: 0, dirY: 0, maxThrust: 100 }]);
        expect(layout.wfx[0]).toBe(0);
        expect(layout.wfy[0]).toBe(0);
        expect(layout.wt[0]).toBe(0);
    });

    it("survives an empty layout", () => {
        const layout = new EngineLayout([]);
        const out = new Allocation();
        expect(() => layout.allocate(100, 0, 0, new Float64Array(0), out)).not.toThrow();
        expect(out.fx).toBe(0);
        expect(layout.hasFullAuthority()).toBe(false);
    });
});

describe("allocation", () => {
    it("delivers a pure force from a symmetric layout", () => {
        const layout = crossLayout();
        const throttles = new Float64Array(4);
        const out = new Allocation();

        layout.allocate(400, 0, 0, throttles, out);

        expectRelative(out.fx, 400);
        expectRelative(out.fy, 0);
        expectRelative(out.torque, 0);
        // Only the +x engine should be burning.
        expectRelative(throttles[0]!, 0.4);
        expectRelative(throttles[1]!, 0);
        expect(out.saturated).toBe(false);
    });

    it("delivers a pure torque from a couple", () => {
        const layout = coupleLayout();
        const throttles = new Float64Array(2);
        const out = new Allocation();

        // Each engine at full throttle gives -5000; together -10000.
        layout.allocate(0, 0, -5000, throttles, out);

        expectRelative(out.torque, -5000);
        expectRelative(out.fx, 0);
        expectRelative(out.fy, 0);
        // Both burn equally — that is what a couple means.
        expectRelative(throttles[0]!, 0.5);
        expectRelative(throttles[1]!, 0.5);
    });

    it("takes what force it can from a couple, at the cost of unwanted torque", () => {
        const layout = coupleLayout();
        const throttles = new Float64Array(2);
        const out = new Allocation();

        layout.allocate(1000, 0, 0, throttles, out);

        // A couple is only force-free when *both* engines burn equally, because
        // throttles cannot go negative. Firing one alone is the most +x force the
        // layout has, and it necessarily comes with torque — which is precisely the
        // trap the envelope exists to show a player before they fly the thing.
        expectRelative(out.fx, layout.maxThrustAlong(1, 0));
        expectRelative(out.fx, 500);
        expect(out.saturated).toBe(true);
        expect(Math.abs(out.torque)).toBeGreaterThan(1);
        // So most of what was asked for goes unmet.
        expect(shortfall(1000, 0, 0, out)).toBeGreaterThan(0.5);
    });

    it("meets a push ahead or astern from engines on the centre line, whose arms are rounding", () => {
        // Arms of 1e-16 m, as a compiled design's centre of mass and a sine of π leave
        // them: not leverage, so not scaled up into a torque the push must cancel (SCS-336).
        const layout = new EngineLayout([
            { x: 2.5, y: -6e-17, dirX: -1, dirY: -1.2246467991473532e-16, maxThrust: 1000 },
            { x: -2.5, y: 8e-19, dirX: 1, dirY: 0, maxThrust: 1000 },
        ]);
        const throttles = new Float64Array(2);
        const out = new Allocation();
        for (const fx of [500, -500]) {
            layout.allocate(fx, 0, 0, throttles, out);
            expect(shortfall(fx, 0, 0, out)).toBeLessThan(1e-12);
        }
    });

    it("never leaves a throttle outside its bounds, for any layout or demand", () => {
        const rng = new Rng(20260903);
        const out = new Allocation();

        for (let trial = 0; trial < 500; trial++) {
            const n = 1 + (trial % 10);
            const layout = randomLayout(rng, n);
            const throttles = new Float64Array(n);

            // Demands ranging from trivial to far beyond anything achievable.
            const scale = trial % 3 === 0 ? 1e6 : 1e4;
            layout.allocate(
                rng.nextRange(-scale, scale),
                rng.nextRange(-scale, scale),
                rng.nextRange(-scale * 10, scale * 10),
                throttles,
                out,
            );

            for (let i = 0; i < n; i++) {
                expect(throttles[i]!).toBeGreaterThanOrEqual(0);
                expect(throttles[i]!).toBeLessThanOrEqual(1);
                expect(Number.isFinite(throttles[i]!)).toBe(true);
            }
        }
    });

    it("reports the wrench the throttles really produce", () => {
        const rng = new Rng(4242);
        const out = new Allocation();

        for (let trial = 0; trial < 300; trial++) {
            const n = 2 + (trial % 8);
            const layout = randomLayout(rng, n);
            const throttles = new Float64Array(n);

            layout.allocate(rng.nextRange(-5000, 5000), rng.nextRange(-5000, 5000), rng.nextRange(-50000, 50000), throttles, out);

            const actual = producedWrench(layout, throttles);
            expect(out.fx).toBeCloseTo(actual.fx, 9);
            expect(out.fy).toBeCloseTo(actual.fy, 9);
            expect(out.torque).toBeCloseTo(actual.torque, 9);
        }
    });

    it("gets very close to any demand that lies inside the layout capability", () => {
        const rng = new Rng(31337);
        const out = new Allocation();

        let checked = 0;
        let worst = 0;
        let total = 0;
        for (let trial = 0; trial < 400; trial++) {
            const n = 4 + (trial % 8);
            const layout = randomLayout(rng, n);
            const throttles = new Float64Array(n);
            if (!layout.hasFullAuthority()) continue;

            // Construct a demand that is achievable by construction: pick throttles,
            // see what they produce, then ask for exactly that.
            const chosen = new Float64Array(n);
            for (let i = 0; i < n; i++) chosen[i] = rng.nextRange(0, 1);
            const target = producedWrench(layout, chosen);

            layout.allocate(target.fx, target.fy, target.torque, throttles, out);

            // The throttles may differ from the ones chosen — many combinations give
            // the same wrench, and least squares picks the smallest. The *wrench* is
            // what has to match.
            const missed = shortfall(target.fx, target.fy, target.torque, out);
            total += missed;
            if (missed > worst) worst = missed;
            checked++;
        }
        expect(checked).toBeGreaterThan(100);
        // Redistribution is a heuristic, so it can fall short of a demand that is
        // strictly achievable. What matters is that it is close nearly always and
        // never wild: measured at a mean of 0.016% and a worst case of 5.4% over
        // randomised — near-adversarial — geometry. Thresholds sit above those with
        // headroom, so this catches a regression rather than tracking noise.
        expect(total / checked).toBeLessThan(0.002);
        expect(worst).toBeLessThan(0.1);
    });

    it("lights neither of two engines that both turn it the wrong way", () => {
        const pair = new EngineLayout([
            { x: -2.25, y: -1.75, dirX: 1, dirY: 0, maxThrust: 1000 },
            { x: -2.25, y: -1.25, dirX: 1, dirY: 0, maxThrust: 1000 },
        ]);
        const throttles = new Float64Array(2);
        const out = new Allocation();
        for (const torque of [-10, -1000, -1e6]) {
            pair.allocate(0, 0, torque, throttles, out);
            expect([...throttles]).toEqual([0, 0]);
        }
    });

    it("saturates gracefully rather than exploding", () => {
        const layout = crossLayout(1000);
        const throttles = new Float64Array(4);
        const out = new Allocation();

        layout.allocate(1e9, 0, 0, throttles, out);

        expect(out.saturated).toBe(true);
        // At most the one engine that points that way, at full throttle.
        expectRelative(out.fx, 1000);
        expect(throttles[0]).toBe(1);
    });

    it("terminates within the pass budget", () => {
        const rng = new Rng(11);
        const out = new Allocation();
        for (let trial = 0; trial < 200; trial++) {
            const n = 3 + (trial % 9);
            const layout = randomLayout(rng, n);
            layout.allocate(rng.nextRange(-1e5, 1e5), rng.nextRange(-1e5, 1e5), rng.nextRange(-1e6, 1e6), new Float64Array(n), out);
            expect(out.passes).toBeLessThanOrEqual(n + 1);
        }
    });

    it("is repeatable, and unaffected by reusing the layout", () => {
        const layout = crossLayout();
        const a = new Float64Array(4);
        const b = new Float64Array(4);
        const outA = new Allocation();
        const outB = new Allocation();

        layout.allocate(300, -200, 1500, a, outA);
        // A different demand in between must not leave anything behind.
        layout.allocate(-999, 5000, -20000, new Float64Array(4), new Allocation());
        layout.allocate(300, -200, 1500, b, outB);

        expect(Array.from(b)).toEqual(Array.from(a));
        expect(outB.fx).toBe(outA.fx);
        expect(outB.torque).toBe(outA.torque);
    });

    it("asks for nothing and gets nothing", () => {
        const layout = crossLayout();
        const throttles = new Float64Array(4);
        const out = new Allocation();
        layout.allocate(0, 0, 0, throttles, out);
        for (let i = 0; i < 4; i++) expect(throttles[i]).toBeCloseTo(0, 12);
        expect(out.fx).toBeCloseTo(0, 12);
    });
});

describe("engines pointing off the force asked for", () => {
    /**
     * A Y-Wing's sideways push in miniature: two engines pushing +y, one ahead of
     * the centre of mass and one behind at different arms, and a pair pushing ±x
     * off the axis that can also trim the turn.
     */
    const sideways = new EngineLayout([
        { x: 6, y: 0, dirX: 0, dirY: 1, maxThrust: 1000 },
        { x: -3, y: 0, dirX: 0, dirY: 1, maxThrust: 1000 },
        { x: -5, y: 4, dirX: 1, dirY: 0, maxThrust: 400 },
        { x: -5, y: -4, dirX: -1, dirY: 0, maxThrust: 400 },
    ]);

    it("hold the heading with the engines pushing the right way while they can, barely touching the rest", () => {
        const throttles = new Float64Array(4);
        const out = new Allocation();
        sideways.allocate(0, 600, 0, throttles, out);
        expect(shortfall(0, 600, 0, out)).toBeLessThan(1e-9);
        // Alone, the pair splits 600 N as 200 ahead and 400 behind.
        expect(throttles[0]).toBeCloseTo(0.2, 2);
        expect(throttles[1]).toBeCloseTo(0.4, 2);
        expect(throttles[2]! + throttles[3]!).toBeLessThan(0.01);
    });

    it("bring them in where the right way alone cannot hold the heading", () => {
        const throttles = new Float64Array(4);
        const out = new Allocation();
        // Alone the pair tops out at 1500 N, with the engine ahead at 500 and the one
        // behind at its full 1000. Past that the off pair takes the turn: 600 N·m
        // at 4 m each is 150 N between them.
        sideways.allocate(0, 1600, 0, throttles, out);
        expect(shortfall(0, 1600, 0, out)).toBeLessThan(1e-6);
        expect(throttles[2]! + throttles[3]!).toBeCloseTo(0.375, 3);
    });

    it("scale with the demand, as the plain minimum did", () => {
        const a = new Float64Array(4);
        const b = new Float64Array(4);
        sideways.allocate(0, 300, 0, a, new Allocation());
        sideways.allocate(0, 600, 0, b, new Allocation());
        a.forEach((u, i) => expect(b[i]).toBeCloseTo(2 * u, 9));
    });
});

describe("engines that undo each other", () => {
    /**
     * A bow pair as a real ship carries one: two engines abreast at the nose,
     * thrusting across the hull in opposite directions, with the rest of the
     * layout aft. Mirrored *nearly* rather than exactly, as a drawn ship is —
     * the centre of mass does not sit on the axis to the last decimal — so the
     * pair's moment arms differ in the fourth figure, which is the case this has
     * to handle rather than the tidy one.
     */
    function bowPairLayout(): EngineLayout {
        return new EngineLayout([
            { x: 1049.8, y: 35, dirX: 0, dirY: -1, maxThrust: 6.4e6 },
            { x: 1050.3, y: -35, dirX: 0, dirY: 1, maxThrust: 6.4e6 },
            { x: -512.7, y: 181.5, dirX: 1, dirY: 0, maxThrust: 1.5e7 },
            { x: -512.2, y: -181.5, dirX: 1, dirY: 0, maxThrust: 1.5e7 },
            { x: -248.7, y: 495.5, dirX: -1, dirY: 0, maxThrust: 6.4e6 },
            { x: -248.2, y: -495.5, dirX: -1, dirY: 0, maxThrust: 6.4e6 },
        ]);
    }

    it("never lights both of a pair that cancels, however hard it is pushed", () => {
        // Where this was found: a demand past what the layout can do saturates the
        // search, and an engine pinned at full is never reconsidered — so a later
        // pass would open its opposite number to claw back what the pinned one was
        // overproducing. Both alight, the ship no better off, and on a hull whose
        // exhaust burns what it is pointed at, something behind them paying for it.
        const layout = bowPairLayout();
        const throttles = new Float64Array(layout.count);
        const out = new Allocation();
        const rng = new Rng(7);
        const force = layout.maxThrustAlong(1, 0) * 1.5;
        const torque = layout.maxTorque(1) * 1.5;

        let worst = 0;
        for (let i = 0; i < 4000; i++) {
            layout.allocate(rng.nextRange(-force, force), rng.nextRange(-force, force), rng.nextRange(-torque, torque), throttles, out);
            // The bow pair. Whichever is doing less is doing nothing but cancel.
            worst = Math.max(worst, Math.min(throttles[0]!, throttles[1]!));
        }
        expect(worst).toBeCloseTo(0, 9);
    });

    it("leaves a couple burning, which is how a ship turns on the spot", () => {
        // The thing this must not break, and the reason the pairing is judged on
        // the whole wrench rather than on which way an engine pushes: these two
        // push opposite ways and are *meant* to, because together they are torque
        // and nothing else.
        const layout = coupleLayout();
        const throttles = new Float64Array(2);
        const out = new Allocation();

        layout.allocate(0, 0, -6000, throttles, out);

        expectRelative(throttles[0]!, 0.6);
        expectRelative(throttles[1]!, 0.6);
        expectRelative(out.torque, -6000);
        expectRelative(out.fx, 0);
    });

    it("takes nothing off a layout that has no pair to trim", () => {
        // A guard against the trim reaching past the case it is for: the same
        // sweep over a layout with no opposite pair in it must come out exactly as
        // it did before there was a trim at all, which is what the invariants
        // elsewhere in this file already pin.
        const layout = new EngineLayout([
            { x: -10, y: 0, dirX: 1, dirY: 0, maxThrust: 1000 },
            { x: 0, y: 10, dirX: 1, dirY: 0, maxThrust: 1000 },
            { x: 0, y: -10, dirX: 0, dirY: 1, maxThrust: 1000 },
        ]);
        const throttles = new Float64Array(3);
        const out = new Allocation();
        layout.allocate(1500, 400, 0, throttles, out);
        let fx = 0;
        for (let i = 0; i < 3; i++) fx += layout.wfx[i]! * throttles[i]!;
        expectRelative(out.fx, fx);
        expect(throttles.some((u) => u > 0)).toBe(true);
    });
});

describe("doctrine's allocation settings", () => {
    /** Two mains either side of the axis, which can turn the ship by pushing unevenly, and a couple of thrusters pushing across it. */
    function mainsAndBowThruster(): EngineLayout {
        return new EngineLayout([
            { x: -20, y: 5, dirX: 1, dirY: 0, maxThrust: 1000 },
            { x: -20, y: -5, dirX: 1, dirY: 0, maxThrust: 1000 },
            { x: 20, y: 0, dirX: 0, dirY: 1, maxThrust: 1000 },
            { x: -20, y: 0, dirX: 0, dirY: -1, maxThrust: 1000 },
        ]);
    }

    it("spends an engine pointing away from the push more readily the lower its off-axis cost", () => {
        const layout = mainsAndBowThruster();
        const bow = (cost: number): number => {
            const throttles = new Float64Array(4);
            layout.allocate(1000, 0, 2000, throttles, new Allocation(), cost);
            return throttles[2]!;
        };
        expect(bow(0)).toBeGreaterThan(bow(10));
        expect(bow(10)).toBeGreaterThan(bow(1000));
    });

    it("keeps a push on course, at the cost of turning, the higher its across cost", () => {
        // Its only push across the axis is ahead of the centre, so it cannot push that way without turning.
        const layout = new EngineLayout([
            { x: -20, y: 0, dirX: 1, dirY: 0, maxThrust: 1000 },
            { x: 20, y: 0, dirX: -1, dirY: 0, maxThrust: 1000 },
            { x: 15, y: 0, dirX: 0, dirY: 1, maxThrust: 1000 },
        ]);
        const asked = (67.5 * Math.PI) / 180;
        const heading = (cost: number): number => {
            const out = new Allocation();
            layout.allocate(500 * Math.cos(asked), 500 * Math.sin(asked), 0, new Float64Array(3), out, undefined, cost);
            return Math.atan2(out.fy, out.fx);
        };
        expect(asked - heading(0)).toBeGreaterThan(0.5);
        expect(asked - heading(10)).toBeLessThan(0.1);
    });

    it("asks for turning from fewer engines the longer the lever it wants", () => {
        // Arms of 40 m and a twentieth of a metre, against a reach of 100 m.
        const layout = new EngineLayout([
            { x: -100, y: 0.05, dirX: 1, dirY: 0, maxThrust: 1e7 },
            { x: 0, y: 40, dirX: 1, dirY: 0, maxThrust: 1e5 },
            { x: 0, y: -40, dirX: 1, dirY: 0, maxThrust: 1e5 },
        ]);
        expect(layout.maxTorque(-1, 0)).toBeGreaterThan(layout.maxTorque(-1, 0.01));
        expect(layout.maxTorque(-1, 0.01)).toBeGreaterThan(layout.maxTorque(-1, 0.5));
        expect(layout.maxTorque(-1, 0.5)).toBe(0);
    });
});

describe("torque worth asking for", () => {
    /**
     * A big engine almost in line with the centre of mass, and a small one well
     * off it. The big one makes torque — a ship's centre of mass does not sit
     * exactly where a designer drew the engine — but making it is a dreadful
     * bargain: a sliver of turn for a whole engine's worth of thrust the rest of
     * the layout has to cancel.
     */
    function nearCentrelineLayout(scale = 1): EngineLayout {
        return new EngineLayout([
            { x: -100 * scale, y: 0.05 * scale, dirX: 1, dirY: 0, maxThrust: 1e7 },
            { x: 0, y: 40 * scale, dirX: 1, dirY: 0, maxThrust: 1e5 },
            { x: 0, y: -40 * scale, dirX: 1, dirY: 0, maxThrust: 1e5 },
        ]);
    }

    it("leaves an engine almost in line with the centre of mass out of the ceiling", () => {
        const layout = nearCentrelineLayout();
        // The main engine's arm is a twentieth of a metre against a reach of a
        // hundred, so what it could add is not torque worth turning a ship with.
        const fromTheSmallOnes = 40 * 1e5;
        expectRelative(layout.maxTorque(1), fromTheSmallOnes);
        expectRelative(layout.maxTorque(-1), fromTheSmallOnes);
    });

    it("still makes that torque when it fires, because the arm is real", () => {
        // What is bounded is the demand, not the geometry. The engine is off the
        // centreline, so firing it turns the ship, and every figure taken from the
        // layout — what the body is pushed by, what the editor draws — is worked
        // out from the same unchanged column.
        const layout = nearCentrelineLayout();
        // Its line passes 5 cm to port of the centre of mass, so it turns the ship
        // the other way, gently, whenever it fires.
        expectRelative(layout.wt[0]!, -1e7 * 0.05);
        // The envelope the editor draws is the achievable set, and it still has
        // the big engine's arm in it — that is the sense its line twists the ship
        // in, and the set is larger than the ceiling by exactly its contribution.
        expectRelative(layout.support(0, 0, -1), layout.maxTorque(-1) + 1e7 * 0.05);
    });

    it("is still trimmed out by the engines that do turn the ship", () => {
        // The reason for leaving the column alone rather than deleting it. Asked
        // to drive forward and not turn, the layout fires the big engine and pays
        // the small ones to cancel the twist it comes with — which it could only
        // do by knowing the twist was there.
        const layout = nearCentrelineLayout();
        const throttles = new Float64Array(3);
        const out = new Allocation();

        layout.allocate(1e7, 0, 0, throttles, out);

        expect(throttles[0]!).toBeGreaterThan(0.9);
        expect(Math.abs(out.torque)).toBeLessThan(1e-6 * Math.abs(layout.wt[0]!));
        // And what is reported is what the throttles make, as ever.
        let torque = 0;
        for (let i = 0; i < 3; i++) torque += layout.wt[i]! * throttles[i]!;
        expectRelative(out.torque, torque);
    });

    it("scales with the ship rather than with any fixed distance", () => {
        // The same layout drawn a hundred times bigger has to reach the same
        // verdict: a twentieth of a metre off a hundred-metre ship and five metres
        // off a ten-kilometre one are the same ship, and the same bad bargain.
        const small = nearCentrelineLayout(1);
        const large = nearCentrelineLayout(100);
        expectRelative(small.maxTorque(1) * 100, large.maxTorque(1));
    });

    it("asks for nothing from a layout whose only torque is rounding", () => {
        // Two engines either side of the centre of mass and nothing else: a hull
        // that genuinely cannot turn. Its arms are floating-point dust, and a
        // ceiling taken from them had the pilot demanding half a nanonewton-metre
        // and the layout running both engines flat out to make it.
        const layout = new EngineLayout([
            { x: -6, y: 0, dirX: 1, dirY: 0, maxThrust: 6e5 },
            { x: 6, y: -0, dirX: -1, dirY: -0, maxThrust: 6e5 },
        ]);
        expect(layout.maxTorque(1)).toBe(0);
        expect(layout.maxTorque(-1)).toBe(0);
        expect(layout.hasFullAuthority()).toBe(false);
    });

    it("keeps a deliberately offset engine, however small the offset looks", () => {
        // A metre off the centreline of a ten-metre boat is a real bargain, and
        // the rule must not take it away just because a metre is a small number.
        const layout = new EngineLayout([
            { x: -5, y: 1, dirX: 1, dirY: 0, maxThrust: 1000 },
            { x: -5, y: -1, dirX: 1, dirY: 0, maxThrust: 1000 },
        ]);
        expectRelative(layout.maxTorque(1), 1000);
        expectRelative(layout.maxTorque(-1), 1000);
    });
});

describe("capability envelope", () => {
    it("support agrees with the best throttle combination found by search", () => {
        const rng = new Rng(777);

        for (let trial = 0; trial < 60; trial++) {
            const n = 2 + (trial % 6);
            const layout = randomLayout(rng, n);

            // A direction to probe.
            let dx = rng.nextRange(-1, 1);
            let dy = rng.nextRange(-1, 1);
            let dt = rng.nextRange(-1, 1);
            const len = Math.sqrt(dx * dx + dy * dy + dt * dt);
            dx /= len;
            dy /= len;
            dt /= len;

            const supported = layout.support(dx, dy, dt);

            // The maximum over the unit cube is attained at a vertex: each engine
            // is either off or full, depending on the sign of its projection. Search
            // random vertices and interior points; none may beat the support value.
            const throttles = new Float64Array(n);
            let best = 0;
            for (let sample = 0; sample < 200; sample++) {
                for (let i = 0; i < n; i++) {
                    throttles[i] = sample === 0 ? 1 : rng.nextFloat() < 0.5 ? 0 : 1;
                }
                const w = producedWrench(layout, throttles);
                const projection = w.fx * dx + w.fy * dy + w.torque * dt;
                if (projection > best) best = projection;
            }

            expect(supported).toBeGreaterThanOrEqual(best - 1e-9);
        }
    });

    it("reports the axis capabilities of a symmetric layout", () => {
        const layout = crossLayout(1000);
        expectRelative(layout.maxThrustAlong(1, 0), 1000);
        expectRelative(layout.maxThrustAlong(-1, 0), 1000);
        expectRelative(layout.maxThrustAlong(0, 1), 1000);
        // Diagonal: two engines contribute their components.
        expect(layout.maxThrustAlong(1, 1)).toBeCloseTo(2000 / Math.SQRT2, 6);
        // Every engine points at the centre, so none of them can turn the ship.
        expect(layout.maxTorque(1)).toBeCloseTo(0, 9);
        expect(layout.maxTorque(-1)).toBeCloseTo(0, 9);
    });

    it("recognises a layout that cannot turn", () => {
        expect(crossLayout().hasFullAuthority()).toBe(false);
        expect(coupleLayout().hasFullAuthority()).toBe(false);
        // Two opposed couples are needed, not one. Throttles cannot go negative, so
        // a single pair of engines spins the ship one way only — which is exactly
        // the design trap the envelope is there to expose.
        const oneCouple = new EngineLayout([
            { x: -10, y: 0, dirX: 1, dirY: 0, maxThrust: 1000 },
            { x: 10, y: 0, dirX: -1, dirY: 0, maxThrust: 1000 },
            { x: 0, y: -10, dirX: 0, dirY: 1, maxThrust: 1000 },
            { x: 0, y: 10, dirX: 0, dirY: -1, maxThrust: 1000 },
            { x: 0, y: 10, dirX: 1, dirY: 0, maxThrust: 500 },
            { x: 0, y: -10, dirX: -1, dirY: 0, maxThrust: 500 },
        ]);
        expect(oneCouple.maxTorque(-1)).toBeGreaterThan(0);
        expect(oneCouple.maxTorque(1)).toBe(0);
        expect(oneCouple.hasFullAuthority()).toBe(false);

        const full = new EngineLayout([
            { x: -10, y: 0, dirX: 1, dirY: 0, maxThrust: 1000 },
            { x: 10, y: 0, dirX: -1, dirY: 0, maxThrust: 1000 },
            { x: 0, y: -10, dirX: 0, dirY: 1, maxThrust: 1000 },
            { x: 0, y: 10, dirX: 0, dirY: -1, maxThrust: 1000 },
            { x: 0, y: 10, dirX: 1, dirY: 0, maxThrust: 500 },
            { x: 0, y: -10, dirX: -1, dirY: 0, maxThrust: 500 },
            { x: 0, y: 10, dirX: -1, dirY: 0, maxThrust: 500 },
            { x: 0, y: -10, dirX: 1, dirY: 0, maxThrust: 500 },
        ]);
        expect(full.hasFullAuthority()).toBe(true);
    });

    it("support is zero in a direction nothing can serve", () => {
        // One engine pushing +x only.
        const layout = new EngineLayout([{ x: 0, y: 0, dirX: 1, dirY: 0, maxThrust: 100 }]);
        expect(layout.support(1, 0, 0)).toBeCloseTo(100, 9);
        expect(layout.support(-1, 0, 0)).toBe(0);
    });
});

describe("applying thrust to a body", () => {
    it("rotates the body-frame wrench into the world", () => {
        const bodies = new Bodies();
        // Facing +y, so body-frame +x thrust pushes the ship along world +y.
        const ship = bodies.create({ angle: Math.PI / 2, mass: 100, inertia: 1000 });
        const out = new Allocation();
        out.fx = 500;
        out.fy = 0;
        out.torque = 250;

        applyAllocation(bodies, ship, out);

        const i = bodies.indexOf(ship);
        expect(Math.abs(bodies.fx[i]!)).toBeLessThan(1e-9);
        expectRelative(bodies.fy[i]!, 500);
        // Torque is frame independent.
        expect(bodies.torque[i]).toBe(250);
    });

    it("accelerates a ship along its own axis", () => {
        const bodies = new Bodies();
        const ship = bodies.create({ angle: 0, mass: 250, inertia: 5000 });
        const layout = crossLayout(1000);
        const throttles = new Float64Array(4);
        const out = new Allocation();

        layout.allocate(1000, 0, 0, throttles, out);
        applyAllocation(bodies, ship, out);

        const i = bodies.indexOf(ship);
        // F = ma, so 1000 N on 250 kg is 4 m/s².
        expectRelative(bodies.fx[i]! * bodies.invMass[i]!, 4);
    });
});

describe("shortfall", () => {
    it("is zero when the demand is met", () => {
        const out = new Allocation();
        out.fx = 100;
        out.fy = -50;
        out.torque = 20;
        expect(shortfall(100, -50, 20, out)).toBeCloseTo(0, 12);
    });

    it("is one when nothing was produced", () => {
        const out = new Allocation();
        expect(shortfall(100, 0, 0, out)).toBeCloseTo(1, 12);
    });

    it("treats a zero demand as met when nothing was produced", () => {
        const out = new Allocation();
        expect(shortfall(0, 0, 0, out)).toBe(0);
    });
});
