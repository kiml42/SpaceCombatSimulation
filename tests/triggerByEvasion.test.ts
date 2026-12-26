import { describe, expect, it } from "vitest";
import { compileBlueprint, DAMAGE_ENERGY_PER_KG, DEFAULT_DOCTRINE, math, Ships } from "../sim/index.js";
import { ASPECT_STEPS, aspectAlong, chanceWanted, EVASION_ACCEL, reachAgainst } from "../sim/blueprint.js";
import { fireCone, leadPush, type AimPoint } from "../sim/shipAim.js";
import { WHOLE_SHIP } from "../sim/ships.js";
import { makeBattle } from "../scenarios/battle.js";
import { CIWS_GUNSHIP, CORVETTE, RAIL_GUNSHIP } from "../scenarios/blueprints.js";

/**
 * A Rail Gunship firing at a corvette lying dead in space well off its bow, at `share` of
 * its rail gun's reach: how far each round's line passes from the corvette's
 * middle, as a share of its radius.
 */
function misses(share: number): number[] {
    const sniper = compileBlueprint(RAIL_GUNSHIP);
    const target = compileBlueprint(CORVETTE);
    const rail = sniper.turrets.find((t) => sniper.modules[t.module]!.spec.kind === "railGun")!;
    const range = share * reachAgainst(rail.gun, target.radius);
    const run = makeBattle({ seed: 1 }, (ships, world) => {
        const sniperShip = ships.spawn(world, { design: sniper, x: 0, y: 0, angle: 0, team: 0 });
        // Well off its bow, so the gun swings on to it and the edge comes under it first.
        const targetShip = ships.spawn(world, {
            design: target,
            x: range * math.cos(OFF_BOW),
            y: range * math.sin(OFF_BOW),
            angle: 0,
            team: 1,
        });
        // Its engines out, so it lies still and every miss is the trigger's.
        const body = world.bodies.indexOf(ships.body(targetShip));
        target.modules.forEach((m, k) => {
            if (m.spec.kind === "engine") ships.damage.absorb(body, k, m.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        });
        return { sniper: sniperShip, target: targetShip };
    });
    const bodies = run.world.bodies;
    const p = run.projectiles;
    const seen = new Set<string>();
    const out: number[] = [];
    for (let t = 0; t < 60 * 60; t++) {
        run.step();
        const own = bodies.indexOf(run.ships.body(run.sniper));
        const tb = bodies.indexOf(run.ships.body(run.target));
        if (tb < 0) break;
        for (let q = 0; q < p.alive.length; q++) {
            if (p.alive[q] !== 1 || p.fragment[q] === 1 || p.owner[q] !== own) continue;
            // The rail gun's own rounds, not its secondaries'.
            if (Math.abs(p.mass[q]! - rail.gun.roundMass) > 1e-6 * rail.gun.roundMass) continue;
            const key = `${q} ${p.startX[q]} ${p.startY[q]}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const vx = p.vx[q]! - bodies.vx[tb]!;
            const vy = p.vy[q]! - bodies.vy[tb]!;
            const dx = bodies.x[tb]! - p.startX[q]!;
            const dy = bodies.y[tb]! - p.startY[q]!;
            out.push(Math.abs(vx * dy - vy * dx) / Math.hypot(vx, vy) / target.radius);
        }
    }
    return out;
}

const OFF_BOW = 1;

describe("a gun's trigger at long range", () => {
    it("waits for the middle of a target near its reach, rather than firing once the edge is under it", () => {
        const far = misses(0.85);
        expect(far.length).toBeGreaterThan(0);
        // At 85% of reach the target may jink 72% of its radius in the flight, so only the middle 28% will do.
        // Its gun is fixed to the hull, which settles a few degrees past the target, so a little wider than that.
        for (const miss of far) expect(miss).toBeLessThan(0.55);
    });

    it("still fires anywhere on the target close in", () => {
        expect(misses(0.2).length).toBeGreaterThan(0);
    });
});

describe("a gun content with less than a sure hit", () => {
    const ciws = compileBlueprint(CIWS_GUNSHIP).turrets.find((t) => t.gun.barrelCount === 12)!.gun;
    const slow = compileBlueprint(CORVETTE).turrets[0]!.gun;

    it("wants a hit a second, and one firing slower than that wants every round to hit", () => {
        expect(chanceWanted(slow)).toBe(1);
        expect(chanceWanted(ciws)).toBeCloseTo(0.097, 3);
    });

    it("reaches as far as the target can dodge all but that share of its rounds", () => {
        const radius = 10;
        const flight = reachAgainst(ciws, radius) / ciws.muzzleSpeed;
        expect(radius / (0.5 * EVASION_ACCEL * flight * flight)).toBeCloseTo(chanceWanted(ciws), 9);
    });

    /** How far either side of a target 10 m in radius, seen to push at `swerve`, it may fire, metres, after a flight in which that could dodge `dodge`. */
    function either(dodge: number, chance: number, swerve: number): number {
        const range = 2000;
        const middle = { rx: 0, ry: 0, middleX: 0, middleY: 0 };
        const point: AimPoint = { x: range, y: 0, sweepVx: 0, sweepVy: 0, ...middle, near: -10, far: 10, size: 10 };
        const flight = Math.sqrt((2 * dodge) / EVASION_ACCEL);
        const ground = 0.25 * swerve * flight * flight;
        const cone = fireCone(new Ships(), DEFAULT_DOCTRINE.targeting, 0, WHOLE_SHIP, point, range, 0, flight, 0, 0, false, chance, ground);
        return range * Math.tan(cone);
    }

    it("fires past the edge of a target by no more than half what its push could carry it, and only on the hull of one flying straight", () => {
        expect(either(40, 0.1, EVASION_ACCEL)).toBeCloseTo(30, 6);
        // Pushing a quarter as hard, a quarter as far: 5 m past its edge.
        expect(either(40, 0.1, EVASION_ACCEL / 4)).toBeCloseTo(15, 6);
        expect(either(40, 0.1, 0)).toBeCloseTo(10, 6);
        // Further than that chance reaches, it does not.
        expect(either(101, 0.1, EVASION_ACCEL)).toBe(0);
    });

    it("narrows to the middle as before where only a sure hit will do, swerving or not", () => {
        for (const swerve of [EVASION_ACCEL, 0]) {
            expect(either(4, 1, swerve)).toBeCloseTo(6, 6);
            expect(either(40, 1, swerve)).toBe(0);
        }
    });
});

describe("a gun's lead on a ship that is pushing", () => {
    it("moves the ship and the point on it together, across the line of fire", () => {
        const point: AimPoint = {
            x: 0,
            y: 2000,
            sweepVx: 0,
            sweepVy: 0,
            rx: 3,
            ry: 0,
            middleX: 0,
            middleY: 0,
            near: -10,
            far: 10,
            size: 10,
        };
        leadPush(new Ships(), point, 12);
        expect(point.x).toBeCloseTo(-12, 6);
        expect(point.y).toBeCloseTo(2000, 6);
        expect(point.rx).toBe(3);
    });

    /** How far to the left of a corvette 1.5 km ahead a CIWS Gunship's turrets aim, metres, having watched it push sideways at `push` for a second. */
    function ahead(push: number): number {
        const run = makeBattle({ seed: 1, wells: [] }, (ships, world) => ({
            gunship: ships.spawn(world, { design: compileBlueprint(CIWS_GUNSHIP), x: 0, y: 0, angle: 0, team: 0 }),
            corvette: ships.spawn(world, { design: compileBlueprint(CORVETTE), x: 1500, y: 0, angle: 0, team: 1 }),
        }));
        const bodies = run.world.bodies;
        const at = bodies.indexOf(run.ships.body(run.corvette));
        const own = bodies.indexOf(run.ships.body(run.gunship));
        for (let s = 0; s < 60; s++) {
            run.step();
            bodies.x[own] = bodies.y[own] = bodies.vx[own] = bodies.vy[own] = bodies.angle[own] = bodies.angularVel[own] = 0;
            bodies.x[at] = 1500;
            bodies.y[at] = bodies.vx[at] = bodies.angle[at] = bodies.angularVel[at] = 0;
            bodies.vy[at] = (push * (s + 1)) / 60;
        }
        const turrets = run.ships.turrets;
        const t = run.ships.designs[run.gunship]!.turrets.findIndex((m) => m.gun.barrelCount === 12);
        const ti = run.ships.turretIndex[run.gunship]![t]!;
        const flight = turrets.aimTime[ti]!;
        expect(flight).toBeGreaterThan(1);
        // Beyond what its speed alone accounts for, as a share of what its push would add.
        return (turrets.aimDy[ti]! - bodies.vy[at]! * flight) / (0.5 * flight * flight);
    }

    it("counts on three quarters of the push, either way", () => {
        const still = ahead(0);
        expect((ahead(4) - still) / 4).toBeCloseTo(0.75, 1);
        expect((ahead(-4) - still) / -4).toBeCloseTo(0.75, 1);
    });
});

describe("a ship's presented aspect", () => {
    // A long thin ship along its bow: 40 m by 4 m, the core aft so its centre of mass is off the middle.
    const design = compileBlueprint({
        name: "Needle",
        modules: [
            { kind: "core", x: -18, y: 0, length: 4, width: 4 },
            { kind: "structure", x: 2, y: 0, length: 36, width: 4 },
        ],
    });
    const out = { near: 0, far: 0 };

    it("is its width seen end on, and its length seen broadside", () => {
        aspectAlong(design, 0, out);
        expect(out.far - out.near).toBeCloseTo(4, 6);
        aspectAlong(design, math.PI / 2, out);
        expect(out.far - out.near).toBeCloseTo(40, 6);
    });

    it("measures each edge from the centre of mass, so a lopsided ship is lopsided", () => {
        aspectAlong(design, math.PI / 2, out);
        // Seen broadside, "across" points aft; the core pulls the centre of mass aft, so the bow is further from it.
        expect(-out.near).toBeGreaterThan(out.far);
        expect(out.far - out.near).toBeCloseTo(40, 6);
    });

    it("interpolates between the bearings it was tabulated at", () => {
        const step = (2 * math.PI) / ASPECT_STEPS;
        aspectAlong(design, step * 0.5, out);
        const half = out.far - out.near;
        aspectAlong(design, 0, out);
        const at0 = out.far - out.near;
        aspectAlong(design, step, out);
        expect(half).toBeCloseTo((at0 + out.far - out.near) / 2, 9);
    });
});
