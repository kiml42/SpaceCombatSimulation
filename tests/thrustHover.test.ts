import { describe, expect, it } from "vitest";
import { Allocation, compileBlueprint, parseBlueprint } from "../sim/index.js";
import { CORVETTE, RAIL_GUNSHIP } from "../scenarios/blueprints.js";
import {
    burnFigures,
    burnThrottles,
    burnTurn,
    envelopes,
    holdingAt,
    holdingThrottles,
    inUnits,
    pointedThrust,
    pushingThrottles,
    type Envelopes,
} from "../editor/stats.js";
import { envelopeBearingAt, envelopeSnapAt, overEnvelope, snapBearing } from "../editor/overlay.js";

describe("the throttles behind a point on the envelope", () => {
    const corvette = compileBlueprint(CORVETTE);

    /** What the throttles push the ship with: force, and torque about the centre of mass. */
    function wrench(throttles: Float64Array): { fx: number; fy: number; torque: number } {
        let fx = 0;
        let fy = 0;
        let torque = 0;
        corvette.engines.forEach((engine, t) => {
            const f = engine.maxThrust * (throttles[t] ?? 0);
            fx += engine.dirX * f;
            fy += engine.dirY * f;
            torque += engine.x * engine.dirY * f - engine.y * engine.dirX * f;
        });
        return { fx, fy, torque };
    }

    it("pushes the way asked, as hard as the holding curve says, without turning", () => {
        const curve = envelopes(corvette, 8);
        for (let i = 0; i < 8; i++) {
            const angle = (2 * Math.PI * i) / 8;
            const { fx, fy, torque } = wrench(holdingThrottles(corvette, angle));
            const force = Math.hypot(fx, fy);
            expect(force / corvette.mass).toBeCloseTo(curve.holding[i]!, 1);
            if (force > 0) {
                expect(Math.abs(Math.atan2(fy, fx) - Math.atan2(Math.sin(angle), Math.cos(angle))) % (2 * Math.PI)).toBeLessThan(0.05);
                expect(Math.abs(torque) / (force * corvette.radius)).toBeLessThan(0.02);
            }
        }
    });

    it("burns the share of what holds the heading that the point is of the way out", () => {
        const curve = envelopes(corvette, 64);
        // Abeam, where turning would give it no more.
        const angle = Math.PI / 2;
        const holding = holdingAt(curve, angle);
        expect(curve.pushing[16]).toBe(curve.holding[16]);
        // A quarter of the way out asks for a quarter of what that direction has,
        // however weak it is beside the rosette's peak.
        const gentle = pointedThrust(curve, angle, 0.25);
        expect(gentle.share).toBe(0.25);
        expect(gentle.acceleration).toBeCloseTo(0.25 * holding, 9);
        const astern = pointedThrust(curve, Math.PI, 0.5);
        expect(astern.acceleration).toBeCloseTo(0.5 * holdingAt(curve, Math.PI), 9);
        // At or past the rim, as much as holds the heading, and no more.
        expect(pointedThrust(curve, angle, 1).acceleration).toBeCloseTo(holding, 9);
        expect(pointedThrust(curve, angle, 3).share).toBe(1);
        // The throttles burned for it push that much, still without turning.
        const { fx, fy, torque } = wrench(burnThrottles(corvette, angle, gentle.acceleration, gentle.holding));
        const force = Math.hypot(fx, fy);
        expect(force / corvette.mass).toBeCloseTo(gentle.acceleration, 6);
        expect(Math.abs(torque) / (force * corvette.radius)).toBeLessThan(1e-6);
    });

    it("burns below the most that holds the heading as the battle allocates it, not the full burn scaled down", () => {
        // A corvette going sideways: one lateral engine ahead of its centre of mass and one behind.
        const ship = corvette;
        const curve = envelopes(ship, 64);
        const angle = Math.PI / 2;
        const part = pointedThrust(curve, angle, 0.28);
        const burned = burnThrottles(ship, angle, part.acceleration, part.holding);
        const battle = new Float64Array(ship.engines.length);
        const force = part.acceleration * ship.mass;
        ship.engineLayout.allocate(0, force, 0, battle, new Allocation());
        battle.forEach((t, i) => expect(burned[i]).toBeCloseTo(t, 12));
        const scaled = holdingThrottles(ship, angle).map((t) => t * part.share);
        expect(Array.from(burned)).not.toEqual(Array.from(scaled));
        // At the rim it is the full holding burn.
        expect(Array.from(burnThrottles(ship, angle, part.holding, part.holding))).toEqual(Array.from(holdingThrottles(ship, angle)));
    });

    it("costs a burn at its engines' own specific impulse, and lasts twice as long at half throttle", () => {
        const full = holdingThrottles(corvette, 0);
        const flat = burnFigures(corvette, full);
        const half = burnFigures(
            corvette,
            full.map((t) => t / 2),
        );
        expect(flat.isp).toBeGreaterThan(0);
        expect(half.isp).toBeCloseTo(flat.isp, 9);
        expect(half.endurance).toBeCloseTo(flat.endurance * 2, 6);
        expect(burnFigures(corvette, new Float64Array(corvette.engines.length)).endurance).toBe(Infinity);
    });

    it("is read off the widget only where the widget is", () => {
        // The rosette sits in the bottom right, 54 px across its radius.
        const cx = 1000 - 54 - 16;
        const cy = 600 - 54 - 16 - 18;
        expect(envelopeBearingAt(1000, 600, cx + 30, cy)).toBeCloseTo(0, 9);
        expect(envelopeBearingAt(1000, 600, cx, cy - 30)).toBeCloseTo(Math.PI / 2, 9);
        expect(envelopeBearingAt(1000, 600, 100, 100)).toBeNull();
    });

    it("grows while pointed at, from its corner, and stays grown until the pointer leaves the larger one", () => {
        // At rest the rosette's centre is 70 px in from the right; grown to 160 px, 176.
        const small = { x: 1000 - 54 - 16, y: 600 - 54 - 16 - 18 };
        // Grown, it moves in by the extra width its window has either side, 40 px.
        const large = { x: 1000 - 160 - 16 - 40, y: 600 - 160 - 16 - 18 };
        expect(overEnvelope(1000, 600, small.x, small.y)).toBe(true);
        // A point on the large one but off the small one keeps it large, and only then.
        const between = { x: large.x - 100, y: large.y };
        expect(overEnvelope(1000, 600, between.x, between.y, false)).toBe(false);
        expect(overEnvelope(1000, 600, between.x, between.y, true)).toBe(true);
        expect(envelopeBearingAt(1000, 600, large.x + 100, large.y, true)).toBeCloseTo(0, 9);
        // Grown, it is held by its whole window, which covers the small disc it
        // grew from: a pointer on the small one's bottom-right edge keeps it grown.
        expect(overEnvelope(1000, 600, small.x + 38, small.y + 38, true)).toBe(true);
        // On a canvas too small for it, it grows only as far as there is room:
        // here half of 260 less its margins, caption and pointed-at value, 75 px,
        // centred at (169, 151), in a window reaching 8 px beyond that, and 40 more either side.
        expect(overEnvelope(300, 260, 169, 151 + 74, true)).toBe(true);
        expect(overEnvelope(300, 260, 169 - 75 - 40 - 7, 151, true)).toBe(true);
        expect(overEnvelope(300, 260, 169 - 75 - 40 - 9, 151, true)).toBe(false);
    });
});

describe("the push past what holds the heading", () => {
    // A core with an engine on each side, both ahead of its centre of mass, and one each fore and aft:
    // it holds its heading only going straight ahead or astern.
    const engine = (id: number, x: number, y: number, angle: number) => ({ id, kind: "engine", x, y, angle, length: 0.6, width: 1.1 });
    const lopsided = compileBlueprint(
        parseBlueprint({
            formatVersion: 2,
            name: "Lopsided",
            modules: [
                { id: 1, kind: "core", x: 0, y: 0, length: 3, width: 3 },
                engine(2, 0.9, 1.5, 90),
                engine(3, 0.9, -1.5, -90),
                engine(4, 1.5, 0, 0),
                engine(5, -1.5, 0, 180),
            ],
        }),
    );
    const curve = envelopes(lopsided, 16);

    it("is drawn where the battle pushes harder by letting the ship turn, with the turn it makes", () => {
        // Ahead it holds its heading, and that is all there is.
        expect(curve.holding[0]).toBeGreaterThan(0);
        expect(curve.pushing[0]).toBe(curve.holding[0]);
        expect(curve.turn[0]).toBe(0);
        // Abeam it cannot hold its heading at all, but pushes with the engine that side, turning as hard as it can.
        expect(curve.holding[4]).toBe(0);
        expect(curve.pushing[4]).toBeCloseTo(curve.free[4]!, 6);
        expect(curve.turn[4]).toBeCloseTo(1, 6);
        expect(curve.turn[12]).toBeCloseTo(-1, 6);
        // A balanced ship has nothing past its holding curve to speak of.
        const corvette = envelopes(compileBlueprint(CORVETTE), 16);
        expect(corvette.pushing[0]).toBe(corvette.holding[0]);
        expect(corvette.turn[0]).toBe(0);
    });

    it("reaches all the ship can push each way, on course, whatever it turns", () => {
        const throttles = new Float64Array(lopsided.engines.length);
        for (let i = 0; i < 16; i++) {
            const angle = (Math.PI * i) / 8;
            const most = pushingThrottles(lopsided, angle, throttles);
            expect(most).toBeCloseTo(curve.free[i]!, 9);
            const fx = lopsided.engines.reduce((sum, e, t) => sum + e.dirX * e.maxThrust * throttles[t]!, 0) / lopsided.mass;
            const fy = lopsided.engines.reduce((sum, e, t) => sum + e.dirY * e.maxThrust * throttles[t]!, 0) / lopsided.mass;
            expect(fx * Math.cos(angle) + fy * Math.sin(angle)).toBeCloseTo(most, 9);
            expect(fy * Math.cos(angle) - fx * Math.sin(angle)).toBeCloseTo(0, 9);
            if (curve.turn[i] !== 0) expect(curve.pushing[i]).toBeCloseTo(curve.free[i]!, 9);
        }
        // Between the axes, where the allocator would push off course, it pushes on it.
        expect(curve.turn[3]).not.toBe(0);
    });

    it("burns harder and turns harder the further out the pointer is", () => {
        const abeam = Math.PI / 2;
        const full = pointedThrust(curve, abeam, 1);
        expect(full.holding).toBe(0);
        expect(full.most).toBeCloseTo(curve.pushing[4]!, 6);
        const push = (throttles: Float64Array): number =>
            lopsided.engines.reduce((sum, e, t) => sum + e.dirY * e.maxThrust * throttles[t]!, 0) / lopsided.mass;
        const flat = burnThrottles(lopsided, abeam, full.acceleration, full.holding);
        expect(push(flat)).toBeCloseTo(full.most, 6);
        expect(burnTurn(lopsided, flat)).toBeCloseTo(1, 6);
        // Half way out, half the push and half the turn.
        const half = pointedThrust(curve, abeam, 0.5);
        const halfway = burnThrottles(lopsided, abeam, half.acceleration, half.holding);
        expect(push(halfway)).toBeCloseTo(full.most / 2, 6);
        expect(burnTurn(lopsided, halfway)).toBeCloseTo(0.5, 6);
        // Straight ahead it turns not at all.
        const ahead = pointedThrust(curve, 0, 1);
        expect(burnTurn(lopsided, burnThrottles(lopsided, 0, ahead.acceleration, ahead.holding))).toBe(0);
    });
});

describe("an acceleration as it is read out", () => {
    it("takes the metric prefix that puts the largest figure between 1 and 1000", () => {
        expect(inUnits([11.94], "m/s²")).toBe("11.9 m/s²");
        expect(inUnits([2.6], "m/s²")).toBe("2.60 m/s²");
        expect(inUnits([0.0031, 0.012], "m/s²")).toBe("3.1/12.0 mm/s²");
        expect(inUnits([0.00042], "m/s²")).toBe("420 µm/s²");
        expect(inUnits([1500], "m/s²")).toBe("1.50 km/s²");
        expect(inUnits([0], "m/s²")).toBe("0 m/s²");
    });

    it("reads the rail gunship's push astern in a fraction of a metre, not as nought", () => {
        const curve = envelopes(compileBlueprint(RAIL_GUNSHIP), 64);
        const astern = curve.holding[32]!;
        expect(astern).toBeGreaterThan(0);
        expect(astern).toBeLessThan(1);
        expect(inUnits([astern], "m/s²")).toMatch(new RegExp("^[1-9][0-9.]* (m|µ)m/s²$"));
    });
});

describe("pointing at a direction the ship can push", () => {
    const SAMPLES = 48;
    const degrees = Math.PI / 180;
    /** An envelope whose holding and pushing curves are `holding(i)` at each sample. */
    function curve(holding: (i: number) => number, pushing = holding): Envelopes {
        const of = (f: (i: number) => number) => Float64Array.from({ length: SAMPLES }, (_, i) => f(i));
        const zero = of(() => 0);
        return { samples: SAMPLES, free: of(pushing), holding: of(holding), pushing: of(pushing), turn: zero, efficiency: zero };
    }
    // Only fore and aft, as hard ahead and a hundredth of that astern: a thin line on the rosette.
    const spikes = curve((i) => (i === 0 ? 1 : i === SAMPLES / 2 ? 0.01 : 0));
    // The grown rosette on a 1000 × 600 canvas, and on one too small for it to grow far.
    const large = { width: 1000, height: 600, x: 1000 - 160 - 16 - 40, y: 600 - 160 - 16 - 18, radius: 160 };
    const small = { width: 300, height: 260, x: 169, y: 151, radius: 75 };
    const at = (disc: typeof large, bearing: number, out: number) =>
        envelopeSnapAt(spikes, disc.width, disc.height, disc.x + Math.cos(bearing) * out, disc.y - Math.sin(bearing) * out);

    it("snaps beside a thin spike to the spike, ahead and astern, on either size", () => {
        for (const disc of [large, small]) {
            const out = disc.radius * 0.9;
            expect(at(disc, 5 * degrees, out)).toBeCloseTo(0, 9);
            expect(at(disc, -4 * degrees, out)).toBeCloseTo(0, 9);
            expect(at(disc, 176 * degrees, out)).toBeCloseTo(Math.PI, 9);
            expect(at(disc, -177 * degrees, out)).toBeCloseTo(Math.PI, 9);
        }
        // And the snapped bearing is one with thrust to show.
        expect(pointedThrust(spikes, at(large, 5 * degrees, 144)!, 1).acceleration).toBe(1);
    });

    it("snaps within a distance on screen, so further round on the smaller rosette", () => {
        expect(at(small, 9 * degrees, 70)).toBeCloseTo(0, 9);
        expect(at(large, 9 * degrees, 144)).toBeCloseTo(9 * degrees, 9);
        expect(at(large, 20 * degrees, 144)).toBeCloseTo(20 * degrees, 9);
        // Near the centre, never more than a twelfth of a turn round.
        expect(at(large, 40 * degrees, 10)).toBeCloseTo(40 * degrees, 9);
        expect(at(large, 5 * degrees, 400)).toBeNull();
    });

    it("snaps off the end of a wide shape to its edge, and not within it", () => {
        // Holding its heading anywhere within 45° of the bow.
        const wide = curve((i) => (i <= 6 || i >= SAMPLES - 6 ? 1 : 0));
        expect(snapBearing(wide, 50 * degrees, 144)).toBeCloseTo(45 * degrees, 9);
        expect(snapBearing(wide, -50 * degrees, 144)).toBeCloseTo(-45 * degrees, 9);
        expect(snapBearing(wide, 30 * degrees, 144)).toBeCloseTo(30 * degrees, 9);
    });

    it("leaves a bearing that pushes as hard by turning the ship where it is", () => {
        const turning = curve(
            (i) => (i === 0 ? 1 : 0),
            () => 1,
        );
        expect(snapBearing(turning, 5 * degrees, 144)).toBeCloseTo(5 * degrees, 9);
    });
});
