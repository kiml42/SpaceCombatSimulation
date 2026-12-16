import { describe, expect, it } from "vitest";
import {
    AttackArcs,
    AttackRegion,
    attackBearing as choose,
    attackCoverage,
    bears,
    bestAttackBearings,
    compileBlueprint,
    designArcs,
} from "../sim/index.js";
import { broadside } from "../scenarios/broadside.js";
import { BARE_CORE, BROADSIDE, CATAMARAN, GUNSHIP, TORCH } from "../scenarios/blueprints.js";
import { makeBattle } from "../scenarios/battle.js";
import { OrderCancelCondition } from "../sim/ships.js";

const deg = (d: number): number => (d * Math.PI) / 180;

/** Arcs from `[rest, half-width]` pairs, in degrees, of guns firing at `speed` m/s or `[rest, half, speed]`. */
function arcs(...mounts: ([number, number] | [number, number, number])[]): AttackArcs {
    const out = new AttackArcs();
    for (const [rest, half, speed] of mounts) out.addMount(deg(rest), deg(half), deg(half), speed ?? 1000);
    return out;
}

/** One stretch as arcs, to ask whether it covers a bearing. */
function oneArc(c: { from: number; width: number }): AttackArcs {
    const out = new AttackArcs();
    out.add(c.from, c.width, 1000);
    return out;
}

/** Where in the chosen region to hold the target. */
function attackBearing(a: AttackArcs, current: number, bias: number, rest: number): number {
    return choose(a, current, bias, rest, new AttackRegion()).aim;
}

describe("the attack bearing", () => {
    it("is where the most main guns bear", () => {
        // Two on the port beam, one on the bow: port wins.
        const a = arcs([90, 30], [90, 30], [0, 5]);
        expect(attackBearing(a, 0, 0.5, 0)).toBeCloseTo(deg(90), 9);
    });

    it("is the thrust axis when the guns bear there anyway, or bear everywhere", () => {
        expect(attackBearing(arcs([0, 60], [10, 60]), deg(40), 0.5, 0)).toBe(0);
        expect(attackBearing(arcs([0, 180]), deg(40), 0.5, deg(180))).toBeCloseTo(deg(180), 9);
        expect(attackBearing(new AttackArcs(), deg(40), 0.5, 0)).toBe(0);
    });

    it("counts a gun only where its own ship is not downrange", () => {
        // Three turrets in a row, fore to aft, on the port beam, each able to
        // train right round to the bow: the two behind the first have it in the
        // way from 60° ahead of their beam onwards, so only the first fires there.
        const a = new AttackArcs();
        const ahead = [deg(-95), deg(-60)];
        a.addMount(deg(90), deg(95), deg(95), 1000);
        a.addMount(deg(90), deg(95), deg(95), 1000, ahead);
        a.addMount(deg(90), deg(95), deg(95), 1000, ahead);
        expect(a.total).toBe(3);
        const best = bestAttackBearings(a, 0);
        expect(best.every((b) => b.guns === 3)).toBe(true);
        expect(best.every((b) => b.bearing > deg(30))).toBe(true);
        // Where turning is too dear to leave the bow, the one in front is all that bears.
        expect(choose(a, deg(10), 10, 0, new AttackRegion()).guns).toBe(1);
    });

    it("keeps a mount that does not train, masked elsewhere, bearing along its rest with its shot's speed", () => {
        // A rail gun on the bow, its own ship downrange well off to one side.
        const a = new AttackArcs();
        a.addMount(0, 0, 0, 1000, [deg(100), deg(140)]);
        expect(a.total).toBe(1);
        expect(a.count).toBe(1);
        const region = choose(a, deg(5), 0.5, 0, new AttackRegion());
        expect(region.guns).toBe(1);
        expect(region.aim).toBe(0);
        // What the pilot leads the target by.
        expect(region.speed).toBe(1000);
        // Masked dead ahead, it bears nowhere, though it is still a gun.
        const masked = new AttackArcs();
        masked.addMount(0, 0, 0, 1000, [deg(-5), deg(5)]);
        expect(masked.total).toBe(1);
        expect(masked.count).toBe(0);
    });

    it("splits an arc right round only where its mask is, and counts it once", () => {
        const a = new AttackArcs();
        a.addMount(0, Math.PI, Math.PI, 1000, [deg(-20), deg(20), deg(170), deg(200)]);
        expect(a.total).toBe(1);
        expect(a.everywhere).toBe(0);
        expect(a.count).toBe(2);
        // Nothing bears dead ahead or astern, and the beams do.
        const at = (bearing: number) => {
            for (let k = 0; k < a.count; k++) {
                const into = (((bearing - a.start[k]!) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
                if (into <= a.width[k]!) return true;
            }
            return false;
        };
        expect(at(0)).toBe(false);
        expect(at(Math.PI)).toBe(false);
        expect(at(deg(90))).toBe(true);
        expect(at(deg(-90))).toBe(true);
    });

    it("takes the nearer of two even batteries", () => {
        const a = arcs([90, 30], [-90, 30]);
        expect(attackBearing(a, deg(60), 0.5, 0)).toBeCloseTo(deg(90), 9);
        expect(attackBearing(a, deg(-60), 0.5, 0)).toBeCloseTo(deg(-90), 9);
    });

    it("turns away from the nearer battery only for more guns than the turn costs", () => {
        // Three to port and one to starboard, with the target on the starboard beam.
        const a = arcs([90, 30], [90, 30], [90, 30], [-90, 30]);
        // Half a turn's worth of difference at 0.5 is half the battery; the gain is too.
        expect(attackBearing(a, deg(-90), 0.4, 0)).toBeCloseTo(deg(90), 9);
        expect(attackBearing(a, deg(-90), 2, 0)).toBeCloseTo(deg(-90), 9);
    });

    it("leads by the harmonic mean of its shot guns' speeds, and not at all for beams", () => {
        // Two guns at 500 and 1000 m/s fly a metre in 1.5 ms between them, as 667 m/s does.
        expect(choose(arcs([90, 30, 500], [90, 30, 1000]), deg(90), 0.5, 0, new AttackRegion()).speed).toBeCloseTo(2000 / 3, 9);
        expect(choose(arcs([90, 30, 500], [90, 30, -1]), deg(90), 0.5, 0, new AttackRegion()).speed).toBe(500);
        expect(choose(arcs([90, 30, -1]), deg(90), 0.5, 0, new AttackRegion()).speed).toBe(0);
    });

    it("offers the Catamaran the bearings both its bow guns cover, either beam alike", () => {
        const design = compileBlueprint(CATAMARAN);
        const best = bestAttackBearings(designArcs(design, new AttackArcs()), design.thrustBearing);
        // Each gun stands on its hull's bow and trains to either beam, so together they bear forward.
        expect(best.length).toBe(1);
        expect(best[0]!.guns).toBe(2);
        expect(best[0]!.bearing).toBeCloseTo(0, 9);
        expect(best[0]!.width).toBeGreaterThan(deg(90));
        expect(best[0]!.from + best[0]!.width / 2).toBeCloseTo(0, 9);
    });

    it("leaves the gunship fighting bow on", () => {
        const design = compileBlueprint(GUNSHIP);
        const best = bestAttackBearings(designArcs(design, new AttackArcs()), design.thrustBearing);
        expect(best.length).toBe(1);
        expect(best[0]!.bearing).toBeCloseTo(0, 9);
        expect(best[0]!.guns).toBe(1);
    });

    it("fights the Torch stern first, on its flame", () => {
        const design = compileBlueprint(TORCH);
        const best = bestAttackBearings(designArcs(design, new AttackArcs()), design.thrustBearing);
        expect(best.length).toBe(1);
        expect(Math.abs(best[0]!.bearing)).toBeCloseTo(Math.PI, 9);
        expect(best[0]!.guns).toBe(1);
    });

    it("gives each sector's width, its bearing inside it", () => {
        // Two guns overlapping from 20° to 40°.
        const best = bestAttackBearings(arcs([0, 40], [60, 40]), 0);
        expect(best.length).toBe(1);
        expect(best[0]!.from).toBeCloseTo(deg(20), 9);
        expect(best[0]!.width).toBeCloseTo(deg(20), 9);
        expect(best[0]!.bearing).toBeCloseTo(deg(30), 9);
    });

    it("covers every bearing any gun does, counting them", () => {
        // 0° ± 40° and 60° ± 40°: one gun, then both from 20° to 40°, then one.
        const cover = attackCoverage(arcs([0, 40], [60, 40]));
        const at = (d: number): number => cover.find((c) => bears(oneArc(c), deg(d)))?.guns ?? 0;
        expect([at(-30), at(30), at(80), at(180)]).toEqual([1, 2, 1, 0]);
        expect(cover.reduce((w, c) => w + c.width, 0)).toBeCloseTo(deg(140), 9);
    });

    it("says which bearings an arc covers, across the wrap", () => {
        const a = arcs([180, 20]);
        expect(bears(a, deg(170))).toBe(true);
        expect(bears(a, deg(-170))).toBe(true);
        expect(bears(a, 0)).toBe(false);
        expect(bears(arcs([0, 180]), deg(123))).toBe(true);
    });

    it("is beside the thrust axis on the Broadside", () => {
        const design = compileBlueprint(BROADSIDE);
        expect(design.thrustBearing).toBe(0);
        const best = bestAttackBearings(designArcs(design, new AttackArcs()), design.thrustBearing);
        expect(best.map((b) => b.bearing)).toEqual([expect.closeTo(deg(90), 9)]);
    });
});

describe("the Broadside", () => {
    it("leads a crossing target with its broadside", () => {
        // An engineless core drifting across its port beam 2 km off: the hull is
        // held ahead of the target's centre, the way it is going.
        // Never turning to burn, so its heading is the attack bearing's alone.
        const doctrine = BROADSIDE.doctrine!;
        const holding = { ...BROADSIDE, doctrine: { ...doctrine, approach: { ...doctrine.approach, burnWeight: 0 } } };
        const off = (vy: number): number => {
            const run = makeBattle({ seed: 4 }, (ships, world) => {
                const mine = ships.spawn(world, { design: compileBlueprint(holding), x: 0, y: 0, angle: -Math.PI / 2, team: 0 });
                const them = ships.spawn(world, { design: compileBlueprint(BARE_CORE), x: 2000, y: 0, vy, team: 1 });
                ships.clearOrder(mine);
                ships.pushOrder(mine, them, 1500, 2500, 0, OrderCancelCondition.None);
                return { mine, them };
            });
            // Two seconds in: long enough to turn, and before it has matched the target's velocity.
            for (let s = 0; s < 120; s++) run.step();
            const bodies = run.world.bodies;
            const i = bodies.indexOf(run.ships.body(run.mine));
            const j = bodies.indexOf(run.ships.body(run.them));
            const towards = Math.atan2(bodies.y[j]! - bodies.y[i]!, bodies.x[j]! - bodies.x[i]!);
            const d = towards - bodies.angle[i]!;
            return Math.atan2(Math.sin(d), Math.cos(d));
        };
        expect(off(0)).toBeCloseTo(Math.PI / 2, 2);
        expect(off(60)).toBeLessThan(Math.PI / 2 - deg(2));
        expect(off(-60)).toBeGreaterThan(Math.PI / 2 + deg(2));
    });

    it("turns its port beam to the enemy it started bow to bow with", () => {
        const run = broadside();
        for (let s = 0; s < 1200; s++) run.step();
        const bodies = run.world.bodies;
        const i = bodies.indexOf(run.ships.body(run.broadside));
        const j = bodies.indexOf(run.ships.body(run.enemy));
        const towards = Math.atan2(bodies.y[j]! - bodies.y[i]!, bodies.x[j]! - bodies.x[i]!);
        let off = towards - bodies.angle[i]!;
        off = Math.atan2(Math.sin(off), Math.cos(off));
        expect(Math.abs(off - Math.PI / 2)).toBeLessThan(deg(10));
    });
});
