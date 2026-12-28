import { describe, expect, it } from "vitest";
import { Bodies } from "../sim/bodies.js";
import {
    DAMAGE_ENERGY_PER_KG,
    Damage,
    DamageEffect,
    HullPath,
    Terminal,
    BeamHits,
    Beams,
    Impacts,
    ProjectileHits,
    Snapshot,
    capture,
    Projectiles,
    Ships,
    SpatialGrid,
    World,
    compileBlueprint,
    resolveRound,
    type ShipDesign,
    IMPACT_EXIT,
    IMPACT_ROUND,
} from "../sim/index.js";
import { BARE_CORE } from "../scenarios/blueprints.js";
import { TURRET_CORVETTE } from "./fixtures.js";
import { joints } from "../sim/connectivity.js";
import { DEBRIS_BREAK_SPEED, DEBRIS_CONE, DEBRIS_LEAST, DEBRIS_PIECES, debrisCone, debrisPieces } from "../sim/damage.js";

/**
 * What a hit does to the ship it landed on.
 *
 * Terminal ballistics decides what happens at each plate and is tested on its
 * own; what is here is the ship's half — which modules a round spends itself
 * on, what that costs them, and what a module with nothing left stops doing.
 */

const corvette: ShipDesign = compileBlueprint(TURRET_CORVETTE);

/** One ship at the origin, facing +x, with a damage record. */
function ship(angle = 0): { bodies: Bodies; damage: Damage; path: HullPath } {
    const bodies = new Bodies();
    bodies.create({ x: 0, y: 0, angle, mass: corvette.mass, inertia: corvette.inertia, radius: corvette.radius });
    const damage = new Damage();
    damage.register(0, corvette);
    return { bodies, damage, path: new HullPath() };
}

/** Fire one round along +x into the ship's nose, from the impact point. */
function shoot(r: ReturnType<typeof ship>, mass = 90, calibre = 0.16, speed = 560, y = 0) {
    // Where a round travelling +x meets the hull: the narrow phase would find
    // this, and starting outside the ship gets the same answer.
    return resolveRound(corvette, r.damage, r.bodies, 0, r.path, -corvette.radius * 2, y, 1, 0, mass, calibre, speed);
}

describe("spending a round on a ship", () => {
    it("puts energy into every module it crosses", () => {
        const r = ship();
        const outcome = shoot(r);
        expect(outcome.crossed).toBeGreaterThan(0);
        expect(outcome.energy).toBeGreaterThan(0);

        let damaged = 0;
        for (let m = 0; m < corvette.modules.length; m++) {
            if (r.damage.integrity(0, m) < 1) damaged++;
        }
        expect(damaged).toBe(outcome.crossed);
    });

    it("overpenetrates a light hull, leaving most of what it had", () => {
        // The honest answer, and the reason a shell has a fuse: a heavy round
        // through thin armour spends a little at each plate and carries the rest
        // out the far side.
        const r = ship();
        const arrived = 0.5 * 90 * 560 * 560;
        const outcome = shoot(r);
        expect(outcome.outcome).toBe(Terminal.Perforate);
        expect(outcome.speed).toBeGreaterThan(0);
        expect(outcome.energy).toBeLessThan(arrived * 0.5);
    });

    it("stops where it runs out, and gives that module everything left", () => {
        // A slow round against the same armour: it gets into the first module and
        // no further, and what it had goes there.
        const r = ship();
        const outcome = shoot(r, 90, 0.16, 120);
        expect(outcome.outcome).toBe(Terminal.Embed);
        expect(outcome.speed).toBe(0);
        expect(outcome.crossed).toBe(1);
        expect(outcome.energy).toBeCloseTo(0.5 * 90 * 120 * 120, 6);
    });

    it("wrecks a module once it has taken all it can", () => {
        const r = ship();
        const first = shoot(r, 90, 0.16, 120);
        const module = corvette.modules.findIndex((_, m) => r.damage.integrity(0, m) < 1);
        expect(module).toBeGreaterThanOrEqual(0);

        const capacity = corvette.modules[module]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG;
        expect(first.energy).toBeLessThan(capacity);

        // Keep shooting it until there is nothing left to hurt.
        for (let i = 0; i < 200 && !r.damage.spent(0, module); i++) shoot(r, 90, 0.16, 120);
        expect(r.damage.spent(0, module)).toBe(true);
        expect(r.damage.integrity(0, module)).toBe(0);
        // Matter is conserved: it is still in the layout, still in the way.
        expect(corvette.modules[module]).toBeDefined();
    });

    it("is turned with the ship, so a beam hit is a hit wherever it is pointing", () => {
        // The same shot against a ship turned a quarter turn meets the same hull,
        // because the cast is taken in the ship's own frame.
        const straight = ship();
        const turned = ship(Math.PI / 2);
        const a = shoot(straight);
        const b = resolveRound(corvette, turned.damage, turned.bodies, 0, turned.path, 0, -corvette.radius * 2, 0, 1, 90, 0.16, 560);
        expect(b.crossed).toBe(a.crossed);
        expect(b.energy).toBeCloseTo(a.energy, 6);
    });
});

describe("what damage takes away", () => {
    it("leaves a module alone until something hits it", () => {
        const r = ship();
        for (let m = 0; m < corvette.modules.length; m++) {
            expect(r.damage.integrity(0, m)).toBe(1);
            expect(r.damage.remaining(0, m, DamageEffect.Thrust)).toBe(1);
            expect(r.damage.remaining(0, m, DamageEffect.FireRate)).toBe(1);
        }
    });

    it("stops an engine before the module is spent, and a gun later still", () => {
        // An engine's plumbing gives out with a third of the engine left; a gun is
        // a simpler thing and keeps going longer. Neither stops absorbing damage
        // when it stops working.
        const r = ship();
        const engine = corvette.modules.findIndex((m) => m.spec.kind === "engine");
        const turret = corvette.modules.findIndex((m) => m.spec.kind === "turret");
        const capacity = (m: number) => corvette.modules[m]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG;

        r.damage.absorb(0, engine, capacity(engine) * 0.5);
        r.damage.absorb(0, turret, capacity(turret) * 0.5);
        expect(r.damage.remaining(0, engine, DamageEffect.Thrust)).toBeLessThan(1);
        expect(r.damage.remaining(0, engine, DamageEffect.Thrust)).toBeGreaterThan(0);

        r.damage.absorb(0, engine, capacity(engine) * 0.25);
        expect(r.damage.remaining(0, engine, DamageEffect.Thrust)).toBe(0);
        expect(r.damage.spent(0, engine)).toBe(false);

        // A gun with a fifth of itself left still fires, where an engine gave out
        // at a third: 0.3 against 0.15.
        r.damage.absorb(0, turret, capacity(turret) * 0.3);
        expect(r.damage.remaining(0, turret, DamageEffect.FireRate)).toBeGreaterThan(0);
        r.damage.absorb(0, turret, capacity(turret) * 0.1);
        expect(r.damage.remaining(0, turret, DamageEffect.FireRate)).toBe(0);
    });

    it("gives structure nothing to lose but its matter", () => {
        const r = ship();
        const hull = corvette.modules.findIndex((m) => m.spec.kind === "structure");
        r.damage.absorb(0, hull, corvette.modules[hull]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG * 2);
        expect(r.damage.spent(0, hull)).toBe(true);
        // No response of its own: a wrecked girder is a girder.
        expect(r.damage.remaining(0, hull, DamageEffect.Thrust)).toBe(1);
    });

    it("counts a version up, so what is derived from damage knows to rebuild", () => {
        const r = ship();
        const before = r.damage.version(0);
        r.damage.absorb(0, 0, 1);
        expect(r.damage.version(0)).toBeGreaterThan(before);
        // Nothing absorbed, nothing changed.
        const after = r.damage.version(0);
        r.damage.absorb(0, 0, 0);
        expect(r.damage.version(0)).toBe(after);
    });
});

describe("a damaged ship flies and shoots worse", () => {
    /** One ship in a world, with an order to hold station on a mark. */
    function fleet() {
        const world = new World({ dt: 1 / 60, seed: 7 });
        const ships = new Ships();
        world.addForceProvider(ships.forceProvider());
        const ship = ships.spawn(world, { design: corvette, x: 0, y: 0, team: 0 });
        // Inside the corvette's 1,120 m reach from the start: a mount ignores what
        // lies beyond its range, and these tests are about what a battering does
        // to a gun rather than about how long a ship takes to close.
        const mark = ships.spawn(world, { design: corvette, x: 1000, y: 0, team: 1 });
        ships.pushOrder(ship, mark, 300, 500, 120);
        return { world, ships, ship, mark, body: world.bodies.indexOf(ships.body(ship)) };
    }

    /** Wreck every module of one kind, as a battering would. */
    function wreck(f: ReturnType<typeof fleet>, kind: string): void {
        for (let m = 0; m < corvette.modules.length; m++) {
            if (corvette.modules[m]!.spec.kind !== kind) continue;
            f.ships.damage.absorb(f.body, m, corvette.modules[m]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        }
    }

    it("pushes less hard with its engines wrecked", () => {
        const healthy = fleet();
        const hurt = fleet();
        wreck(hurt, "engine");

        for (let i = 0; i < 120; i++) {
            healthy.ships.command(1 / 60, healthy.world);
            healthy.world.step();
            hurt.ships.command(1 / 60, hurt.world);
            hurt.world.step();
        }

        const moved = (f: ReturnType<typeof fleet>): number => Math.hypot(f.world.bodies.vx[f.body]!, f.world.bodies.vy[f.body]!);
        expect(moved(healthy)).toBeGreaterThan(0);
        // Not merely slower: with every engine gone it has nothing to push with.
        expect(moved(hurt)).toBe(0);
    });

    it("is a hulk once it can neither move nor shoot", () => {
        const f = fleet();
        expect(f.ships.isDisabled(f.ship)).toBe(false);
        wreck(f, "engine");
        expect(f.ships.isDisabled(f.ship)).toBe(false);
        wreck(f, "turret");
        expect(f.ships.isDisabled(f.ship)).toBe(true);
        // Still in the world, still a ship, still in the way (§4).
        expect(f.ships.isAlive(f.ship)).toBe(true);
        expect(f.world.bodies.indexOf(f.ships.body(f.ship))).toBeGreaterThanOrEqual(0);
    });

    it("fires slower with a battered mount than with a fresh one", () => {
        const healthy = fleet();
        const hurt = fleet();
        const turret = corvette.modules.findIndex((m) => m.spec.kind === "turret");
        // Half spent: past the point where the response starts biting.
        hurt.ships.damage.absorb(hurt.body, turret, corvette.modules[turret]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG * 0.5);

        const salvo = (f: ReturnType<typeof fleet>): number => {
            const projectiles = new Projectiles(64);
            const beams = new Beams(8);
            const beamHits = new BeamHits();
            const grid = new SpatialGrid(64);
            let fired = 0;
            for (let i = 0; i < 600; i++) {
                f.ships.command(1 / 60, f.world);
                f.world.step();
                grid.rebuild(f.world.bodies);
                fired += f.ships.fire(f.world, projectiles, beams, grid, beamHits).projectilesFired;
            }
            return fired;
        };

        const fresh = salvo(healthy);
        const battered = salvo(hurt);
        expect(fresh).toBeGreaterThan(0);
        expect(battered).toBeLessThan(fresh);
    });
});

describe("what a hit logs to be drawn", () => {
    it("records where it landed on the hull, not only where that was in the world", () => {
        // A flash belongs to the ship it went off against: a hull doing two
        // hundred metres a second would otherwise leave its own hits behind.
        const world = new World({ dt: 1 / 60, seed: 3 });
        const ships = new Ships();
        world.addForceProvider(ships.forceProvider());
        const ship = ships.spawn(world, { design: corvette, x: 500, y: -200, angle: Math.PI / 2, team: 0 });
        const bodies = world.bodies;
        const body = bodies.indexOf(ships.body(ship));

        const impacts = new Impacts();
        const projectiles = new Projectiles(8);
        const hits = new ProjectileHits();
        const grid = new SpatialGrid(64);
        grid.rebuild(bodies);
        projectiles.spawn({ x: 500 - corvette.radius * 2, y: -200, vx: 900, vy: 0, width: 0.16, ttl: 5, mass: 90 });
        for (let i = 0; i < 60 && hits.count === 0; i++) {
            projectiles.step(1 / 60, bodies, grid, hits, undefined, ships.hulls);
            if (hits.count > 0) impacts.rounds(ships, ships.damage, bodies, projectiles, hits);
        }

        // Where it went in, and where it came out of the far side.
        expect(impacts.log.count).toBeGreaterThanOrEqual(1);
        expect(impacts.log.kind[0]).toBe(IMPACT_ROUND);
        expect(impacts.log.body[0]).toBe(body);
        // The offset is in the ship's frame, so putting it back through the ship's
        // pose returns the world point the hit happened at.
        const angle = bodies.angle[body]!;
        const x = bodies.x[body]! + impacts.log.localX[0]! * Math.cos(angle) - impacts.log.localY[0]! * Math.sin(angle);
        const y = bodies.y[body]! + impacts.log.localX[0]! * Math.sin(angle) + impacts.log.localY[0]! * Math.cos(angle);
        expect(x).toBeCloseTo(impacts.log.x[0]!, 9);
        expect(y).toBeCloseTo(impacts.log.y[0]!, 9);
    });

    it("says which way it was going and which way the face it met looks, going in and coming out", () => {
        const world = new World({ dt: 1 / 60, seed: 3 });
        const ships = new Ships();
        world.addForceProvider(ships.forceProvider());
        ships.spawn(world, { design: corvette, x: 0, y: 0, angle: 0, team: 0 });
        const bodies = world.bodies;
        const impacts = new Impacts();
        // Whole, to follow one round out of the far side.
        impacts.fragmenting = false;
        const projectiles = new Projectiles(8);
        const hits = new ProjectileHits();
        const grid = new SpatialGrid(64);
        grid.rebuild(bodies);
        // Across the ship, heavy enough to go through.
        projectiles.spawn({ x: 0, y: -corvette.radius * 2, vx: 0, vy: 1500, width: 0.3, ttl: 5, mass: 400 });
        for (let i = 0; i < 60 && hits.count === 0; i++) {
            projectiles.step(1 / 60, bodies, grid, hits, undefined, ships.hulls);
            if (hits.count > 0) impacts.rounds(ships, ships.damage, bodies, projectiles, hits);
        }
        const log = impacts.log;
        expect(log.kind[0]).toBe(IMPACT_ROUND);
        // Going in: up the screen, against a face looking back down it.
        expect(log.dirY[0]).toBeCloseTo(1, 9);
        expect(log.normalX[0]! * log.dirX[0]! + log.normalY[0]! * log.dirY[0]!).toBeLessThan(0);
        // Coming out of the far side, the way it was going.
        const out = Array.from(log.kind.slice(0, log.count)).lastIndexOf(IMPACT_EXIT);
        expect(out).toBeGreaterThan(0);
        expect(log.y[out]).toBeGreaterThan(log.y[0]!);
        expect(log.dirY[out]).toBeCloseTo(1, 9);
    });

    it("takes a bite out of every weld it goes through, and none it does not", () => {
        // A round that crosses from one module into the next has gone through the
        // weld between them. One that stops in the first module has gone through
        // nothing, however much it hurt.
        const through = ship();
        shoot(through, 90, 0.16, 1400);
        const design = corvette;
        let bitten = 0;
        joints(design).forEach((_joint, k) => {
            if (through.damage.cutAt(0, k) > 0) bitten++;
        });
        expect(bitten).toBeGreaterThan(0);

        const stopped = ship();
        // A pebble: it embeds in the first plate it meets.
        shoot(stopped, 0.1, 0.01, 90);
        joints(design).forEach((_joint, k) => {
            expect(stopped.damage.cutAt(0, k)).toBe(0);
        });
    });

    it("cuts no more of a weld than its energy could, however wide it is", () => {
        const world = new World({ dt: 1 / 60, seed: 3 });
        const ships = new Ships();
        world.addForceProvider(ships.forceProvider());
        ships.spawn(world, { design: corvette, x: 0, y: 0, angle: 0, team: 0 });
        const impacts = new Impacts();
        const projectiles = new Projectiles(8);
        const hits = new ProjectileHits();
        const grid = new SpatialGrid(64);
        grid.rebuild(world.bodies);
        // An engine's worth of wreckage, drifting out of one module into the next.
        const joint = joints(corvette)[0]!;
        const a = corvette.modules[joint.a]!;
        const b = corvette.modules[joint.b]!;
        const apart = Math.hypot(b.x - a.x, b.y - a.y);
        const ux = (b.x - a.x) / apart;
        const uy = (b.y - a.y) / apart;
        const piece = { width: 0.6, ttl: 0.5, mass: 320 };
        projectiles.spawn({ ...piece, x: joint.x - ux * 0.2, y: joint.y - uy * 0.2, vx: ux * 2, vy: uy * 2 });
        for (let i = 0; i < 30; i++) {
            projectiles.step(1 / 60, world.bodies, grid, hits, undefined, ships.hulls);
            impacts.rounds(ships, ships.damage, world.bodies, projectiles, hits);
        }
        const cut = ships.damage.cutAt(0, 0);
        expect(cut).toBeGreaterThan(0);
        expect(cut).toBeLessThan(0.01);
    });

    it("shoves the ship by the momentum the round left in it", () => {
        // A round is a lump of metal arriving at speed, so what it gives up it
        // gives to the hull. It is also what can tear a piece off, and a blow
        // that moved nothing could not.
        const world = new World({ dt: 1 / 60, seed: 4 });
        const ships = new Ships();
        const ship = ships.spawn(world, { design: corvette, x: 0, y: 0, team: 0 });
        const bodies = world.bodies;
        const body = bodies.indexOf(ships.body(ship));

        const impacts = new Impacts();
        const projectiles = new Projectiles(8);
        const hits = new ProjectileHits();
        const grid = new SpatialGrid(64);
        grid.rebuild(bodies);
        const weight = bodies.mass[body]!;
        const mass = 90;
        const speed = 900;
        projectiles.spawn({ x: -corvette.radius * 2, y: 0, vx: speed, vy: 0, width: 0.16, ttl: 5, mass });
        for (let i = 0; i < 60 && hits.count === 0; i++) {
            projectiles.step(1 / 60, bodies, grid, hits, undefined, ships.hulls);
            if (hits.count > 0) impacts.rounds(ships, ships.damage, bodies, projectiles, hits, ships);
        }
        expect(hits.count).toBe(1);

        // Whatever the round and what it broke into kept, the ship took the rest.
        let px = 0;
        let py = 0;
        for (let i = 0; i < projectiles.highWater; i++) {
            if (projectiles.alive[i] === 0) continue;
            px += projectiles.mass[i]! * projectiles.vx[i]!;
            py += projectiles.mass[i]! * projectiles.vy[i]!;
        }
        expect(bodies.vx[body]! * weight + px).toBeCloseTo(mass * speed, 6);
        expect(bodies.vy[body]! * weight + py).toBeCloseTo(0, 6);
        expect(bodies.vx[body]!).toBeGreaterThan(0);
    });
});

describe("a round taking time to cross a hull", () => {
    /** A long hull: a core between two rows of ten 75 m frames, 1600 m bow to stern. */
    const FRAME = 75;
    const longHull = compileBlueprint({
        name: "Long hull",
        modules: [
            { kind: "core", x: 0, y: 0, length: 100, width: 60 },
            ...Array.from({ length: 10 }, (_, k) =>
                [-1, 1].map((side) => ({ kind: "structure" as const, x: side * (50 + (k + 0.5) * FRAME), y: 0, length: FRAME, width: 60 })),
            ).flat(),
        ],
    });

    /** The hull at rest at the origin, and a heavy round fired down its length. */
    function lengthwise(vx = 0) {
        const world = new World({ dt: 1 / 60, seed: 5 });
        const ships = new Ships();
        const ship = ships.spawn(world, { design: longHull, x: 0, y: 0, vx, team: 0 });
        const bodies = world.bodies;
        const body = bodies.indexOf(ships.body(ship));
        const grid = new SpatialGrid(256);
        grid.rebuild(bodies);
        const projectiles = new Projectiles(8);
        projectiles.spawn({ x: -longHull.radius - 10, y: 0, vx: 3000, vy: 0, width: 0.5, ttl: 10, mass: 20000 });
        // Whole, to follow one round the length of the hull.
        const impacts = new Impacts();
        impacts.fragmenting = false;
        return { world, ships, bodies, body, grid, projectiles, hits: new ProjectileHits(), impacts };
    }

    /** What the same round does walked through the hull all at once, through the same fuel, at `speed` against it. */
    function walkedOnce(speed = 3000): Damage {
        const world = new World({ dt: 1 / 60, seed: 5 });
        const ships = new Ships();
        ships.spawn(world, { design: longHull, x: 0, y: 0, team: 0 });
        resolveRound(
            longHull,
            ships.damage,
            world.bodies,
            0,
            new HullPath(),
            -longHull.radius - 10,
            0,
            1,
            0,
            20000,
            0.5,
            speed,
            undefined,
            ships,
        );
        return ships.damage;
    }

    it("is still inside a long hull after the step it went in, and reaches the far end later", () => {
        const r = lengthwise();
        const damaged = () => longHull.modules.filter((_, m) => r.ships.damage.integrity(r.body, m) < 1).length;
        let entered = -1;
        let left = -1;
        const counts: number[] = [];
        for (let step = 0; step < 120 && left < 0; step++) {
            r.projectiles.step(1 / 60, r.bodies, r.grid, r.hits, undefined, r.ships.hulls);
            r.impacts.rounds(r.ships, r.ships.damage, r.bodies, r.projectiles, r.hits, undefined, undefined, 1 / 60, r.grid, r.ships.hulls);
            if (entered < 0 && r.hits.count > 0) entered = step;
            if (entered >= 0) counts.push(damaged());
            if (entered >= 0 && r.projectiles.inside[0] !== r.body) left = step;
            // The picture is told, so a round inside can be drawn as one.
            const view = capture(new Snapshot(), r.world, r.ships, r.projectiles, new Beams(4));
            expect(view.projectileInside[0]).toBe(entered >= 0 && left < 0 ? 1 : 0);
        }
        expect(entered).toBeGreaterThanOrEqual(0);
        expect(r.projectiles.alive[0]).toBe(1);
        // Some sixteen hundred metres at a few kilometres a second: a good part
        // of a second, not the instant it went in.
        expect(left - entered).toBeGreaterThan(10);
        // Hurting the hull as it goes rather than all at once.
        expect(counts[0]!).toBeLessThan(counts[counts.length - 1]!);

        // And the same hurt, in the end, as the whole walk taken at once, but for the hull
        // it shoves on its way moving off from under it a little.
        const once = walkedOnce();
        for (let m = 0; m < longHull.modules.length; m++) {
            expect(Math.abs(r.ships.damage.absorbedAt(r.body, m) - once.absorbedAt(0, m))).toBeLessThanOrEqual(
                1e-5 * once.absorbedAt(0, m) + 1e-3,
            );
        }
    });

    it("goes on into a hull just behind the one it came out of", () => {
        // The core of a broken-up ship, drifting against a piece that came off
        // it: a round out of one must hit the other, not skip it for lying within
        // the same step.
        const core = compileBlueprint(BARE_CORE);
        const world = new World({ dt: 1 / 60, seed: 6 });
        const ships = new Ships();
        const bodies = world.bodies;
        let minX = Infinity;
        let maxX = -Infinity;
        for (const m of corvette.modules) {
            minX = Math.min(minX, m.x - m.spec.length / 2);
            maxX = Math.max(maxX, m.x + m.spec.length / 2);
        }
        const front = bodies.indexOf(ships.body(ships.spawn(world, { design: corvette, x: 0, y: 0, team: 0 })));
        const behind = bodies.indexOf(ships.body(ships.spawn(world, { design: core, x: maxX + core.radius + 0.5, y: 0, team: 0 })));
        const grid = new SpatialGrid(64);
        grid.rebuild(bodies);
        const projectiles = new Projectiles(8);
        const hits = new ProjectileHits();
        const impacts = new Impacts();
        // Whole, to follow one round out of one hull and into the next.
        impacts.fragmenting = false;
        projectiles.spawn({ x: minX - 5, y: 0, vx: 3000, vy: 0, width: 0.3, ttl: 5, mass: 2000 });

        const struck = new Set<number>();
        for (let step = 0; step < 30; step++) {
            projectiles.step(1 / 60, bodies, grid, hits, undefined, ships.hulls);
            impacts.rounds(ships, ships.damage, bodies, projectiles, hits, undefined, undefined, 1 / 60, grid, ships.hulls);
            for (let h = 0; h < hits.count; h++) struck.add(hits.body[h]!);
        }
        expect(struck.has(front)).toBe(true);
        expect(struck.has(behind)).toBe(true);
        expect(ships.damage.integrity(behind, 0)).toBeLessThan(1);
    });

    it("strikes with the speed it moves against the hull, not the speed it moves in the world", () => {
        // The same round into the same hull, the two at rest and the two moving together at 1 km/s.
        const hurt = (drift: number): number => {
            const world = new World({ dt: 1 / 60, seed: 5 });
            const ships = new Ships();
            const body = world.bodies.indexOf(ships.body(ships.spawn(world, { design: longHull, x: 0, y: 0, vx: 0, vy: drift, team: 0 })));
            const grid = new SpatialGrid(256);
            grid.rebuild(world.bodies);
            const projectiles = new Projectiles(8);
            projectiles.spawn({ x: -longHull.radius - 10, y: 0, vx: 3000, vy: drift, width: 0.5, ttl: 10, mass: 20000 });
            const hits = new ProjectileHits();
            const impacts = new Impacts();
            for (let step = 0; step < 120; step++) {
                world.step();
                grid.rebuild(world.bodies);
                projectiles.step(1 / 60, world.bodies, grid, hits, undefined, ships.hulls);
                impacts.rounds(ships, ships.damage, world.bodies, projectiles, hits, undefined, undefined, 1 / 60, grid, ships.hulls);
            }
            let total = 0;
            for (let m = 0; m < longHull.modules.length; m++) total += ships.damage.absorbedAt(body, m);
            return total;
        };
        const still = hurt(0);
        expect(still).toBeGreaterThan(0);
        // Within a hundredth: debris leaving a hull flies cast against where hulls have got to by the end
        // of the step, which moves a little with how fast they go.
        expect(Math.abs(hurt(1000) - still)).toBeLessThan(1e-2 * still);
    });

    it("is not caught again by a hull moving the way it is going", () => {
        // A round out of the far side is where the hull was; the hull, moving
        // after it, must not sweep it up and walk it through a second time.
        const r = lengthwise(400);
        let hits = 0;
        for (let step = 0; step < 120; step++) {
            r.world.step();
            r.grid.rebuild(r.bodies);
            r.projectiles.step(1 / 60, r.bodies, r.grid, r.hits, undefined, r.ships.hulls);
            hits += r.hits.count;
            r.impacts.rounds(r.ships, r.ships.damage, r.bodies, r.projectiles, r.hits, undefined, undefined, 1 / 60, r.grid, r.ships.hulls);
        }
        expect(r.projectiles.alive[0]).toBe(1);
        expect(r.projectiles.inside[0]).toBe(-1);
        expect(r.projectiles.x[0]!).toBeGreaterThan(r.bodies.x[r.body]! + longHull.radius);
        expect(hits).toBeGreaterThanOrEqual(1);
        // Walked through once, at the speed it overtakes the hull: a second time would be more hurt than one walk.
        const once = walkedOnce(3000 - 400);
        for (let m = 0; m < longHull.modules.length; m++) {
            expect(Math.abs(r.ships.damage.absorbedAt(r.body, m) - once.absorbedAt(0, m))).toBeLessThanOrEqual(
                1e-5 * once.absorbedAt(0, m) + 1e-3,
            );
        }
    });
});

describe("a round breaking up going through what it hits", () => {
    /** The corvette, and a round of `mass` kg fired across it from below at `speed`, breaking up or whole. */
    function across(fragmenting: boolean, mass = 400, speed = 1500) {
        const world = new World({ dt: 1 / 60, seed: 3 });
        const ships = new Ships();
        const body = world.bodies.indexOf(ships.body(ships.spawn(world, { design: corvette, x: 0, y: 0, angle: 0, team: 0 })));
        const grid = new SpatialGrid(64);
        grid.rebuild(world.bodies);
        const projectiles = new Projectiles(8);
        projectiles.spawn({ x: 0, y: -corvette.radius * 2, vx: 0, vy: speed, width: 0.3, ttl: 5, mass });
        const impacts = new Impacts();
        impacts.fragmenting = fragmenting;
        return { world, ships, body, grid, projectiles, hits: new ProjectileHits(), impacts };
    }

    function step(r: ReturnType<typeof across>): void {
        r.projectiles.step(1 / 60, r.world.bodies, r.grid, r.hits, undefined, r.ships.hulls);
        r.impacts.rounds(r.ships, r.ships.damage, r.world.bodies, r.projectiles, r.hits, r.ships, undefined, 1 / 60, r.grid, r.ships.hulls);
    }

    it("breaks up going into the first module, into a cone of debris that carries its mass and momentum on", () => {
        const r = across(true);
        for (let i = 0; i < 60 && r.hits.count === 0; i++) step(r);
        expect(r.hits.count).toBe(1);
        expect(r.projectiles.alive[0]).toBe(0);
        const weight = r.world.bodies.mass[r.body]!;
        let pieces = 0;
        let mass = 0;
        let px = r.world.bodies.vx[r.body]! * weight;
        let py = r.world.bodies.vy[r.body]! * weight;
        for (let i = 1; i < r.projectiles.highWater; i++) {
            if (r.projectiles.alive[i] === 0) continue;
            pieces++;
            mass += r.projectiles.mass[i]!;
            px += r.projectiles.mass[i]! * r.projectiles.vx[i]!;
            py += r.projectiles.mass[i]! * r.projectiles.vy[i]!;
            expect(r.projectiles.broken[i]).toBe(1);
            // Starting inside the module it broke on, spared striking it again.
            expect(r.projectiles.spare[i]).toBeGreaterThanOrEqual(0);
            const off = Math.atan2(r.projectiles.vx[i]!, r.projectiles.vy[i]!);
            expect(Math.abs(off)).toBeLessThanOrEqual(DEBRIS_CONE + 1e-9);
        }
        expect(pieces).toBeGreaterThanOrEqual(2);
        expect(pieces).toBeLessThanOrEqual(DEBRIS_PIECES);
        expect(mass).toBeCloseTo(400, 9);
        expect(px).toBeCloseTo(0, 6);
        expect(py).toBeCloseTo(400 * 1500, 6);
    });

    it("breaks up by its size and speed: a heavy, fast round into more pieces again, a small or slow one never", () => {
        // Too light to make two pieces, or too slow to shatter.
        expect(debrisPieces(DEBRIS_LEAST * 1.9, 2000, 100)).toBeLessThan(2);
        expect(debrisPieces(1000, DEBRIS_BREAK_SPEED * 0.9, 10)).toBe(0);
        // The more of it the plate took, and the faster it struck, the more pieces.
        expect(debrisPieces(1000, 1000, 900)).toBeLessThan(debrisPieces(1000, 1000, 300));
        expect(debrisPieces(1000, 600, 500)).toBeLessThanOrEqual(debrisPieces(1000, 2500, 2080));
        // A big, fast round breaks up again and again as it goes, into more pieces than it first made.
        const r = across(true, 4000, 2500);
        let most = 0;
        for (let i = 0; i < 120; i++) {
            step(r);
            let alive = 0;
            for (let q = 0; q < r.projectiles.highWater; q++) if (r.projectiles.alive[q] === 1) alive++;
            most = Math.max(most, alive);
        }
        expect(most).toBeGreaterThan(DEBRIS_PIECES);
    });

    it("spreads narrower the less a plate took out of it", () => {
        expect(debrisCone(1000, 950)).toBeLessThan(debrisCone(1000, 500));
        expect(debrisCone(1000, 1000)).toBe(0);
        expect(debrisCone(1000, 1)).toBeLessThanOrEqual(DEBRIS_CONE);
    });

    it("leaves more of what it carried in the ship than a round going straight through", () => {
        const hurt = (fragmenting: boolean): number => {
            const r = across(fragmenting);
            for (let i = 0; i < 120; i++) step(r);
            let total = 0;
            for (let m = 0; m < corvette.modules.length; m++) total += r.ships.damage.absorbedAt(r.body, m);
            return total;
        };
        expect(hurt(true)).toBeGreaterThan(hurt(false));
    });
});

describe("what the picture is told about damage", () => {
    it("frames a hull with a sound core and nothing else", () => {
        // **A ship is a ship because it is under control, not because it can
        // fight.** A bare core cannot move or shoot, and is exactly what the first
        // generation of a run bred from one is made of — framed by whether it can
        // fight, a whole match of them is drawn as wreckage and left out of shot,
        // so a replay looks like one ship flickering past on its own.
        const bare = compileBlueprint({
            name: "Bare",
            modules: [{ kind: "core", x: 0, y: 0, length: 2, width: 2 }],
        });
        const world = new World({ dt: 1 / 60, seed: 3 });
        const ships = new Ships();
        world.addForceProvider(ships.forceProvider());
        const hull = ships.spawn(world, { design: bare, x: 500, y: 0, team: 0 });

        const view = capture(new Snapshot(), world, ships, new Projectiles(4), new Beams(4));
        expect(view.ships[0]!.hasControl).toBe(true);
        // It cannot fight, and that is still true and still worth scoring.
        expect(ships.isDisabled(hull)).toBe(true);
        // Framed all the same: the bounds reach it rather than collapsing to
        // nothing and falling back on the all-wreckage case.
        expect(view.maxX).toBeGreaterThanOrEqual(500);

        // Once the core is gone nothing controls it, and the camera lets it go.
        const body = world.bodies.indexOf(ships.body(hull));
        const core = bare.cores[0]!;
        ships.damage.absorb(body, core, bare.modules[core]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        expect(capture(new Snapshot(), world, ships, new Projectiles(4), new Beams(4)).ships[0]!.hasControl).toBe(false);
    });

    it("reports a core past its cutout as out, and leaves the name painted on it", () => {
        // The light on a core goes out where it stops flying the ship, which is
        // well before it is wreckage; the renderer cannot know where that is.
        const bare = compileBlueprint({ name: "Bare", modules: [{ kind: "core", x: 0, y: 0, length: 2, width: 2 }] });
        const world = new World({ dt: 1 / 60, seed: 3 });
        const ships = new Ships();
        world.addForceProvider(ships.forceProvider());
        const hull = ships.spawn(world, { design: bare, x: 0, y: 0, team: 0 });
        const view = (): ReturnType<typeof capture>["ships"][number] =>
            capture(new Snapshot(), world, ships, new Projectiles(4), new Beams(4)).ships[0]!;
        expect(view().coresWorking).toEqual([true]);
        expect(view().coreNames).toEqual(["1"]);

        const body = world.bodies.indexOf(ships.body(hull));
        const core = bare.cores[0]!;
        ships.damage.absorb(body, core, 0.7 * bare.modules[core]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        expect(ships.damage.integrity(body, core)).toBeGreaterThan(0);
        expect(view().coresWorking).toEqual([false]);
        expect(view().coreNames).toEqual(["1"]);
    });

    it("reports a wrecked mount as one that cannot shoot", () => {
        // The renderer draws a firing arc as a promise that a gun may shoot there,
        // and has no business guessing at the cutout that decides it. So the
        // snapshot carries the same answer the gunnery acts on.
        const world = new World({ dt: 1 / 60, seed: 11 });
        const ships = new Ships();
        world.addForceProvider(ships.forceProvider());
        const ship = ships.spawn(world, { design: corvette, x: 0, y: 0, team: 0 });
        const body = world.bodies.indexOf(ships.body(ship));

        const projectiles = new Projectiles(4);
        const beams = new Beams(4);
        const before = capture(new Snapshot(), world, ships, projectiles, beams);
        expect(before.ships[0]!.turretDisabled).toEqual(corvette.turrets.map(() => false));
        expect(before.ships[0]!.hasControl).toBe(true);

        // Wreck the mount the first turret is built on.
        const module = corvette.turrets[0]!.module;
        ships.damage.absorb(body, module, corvette.modules[module]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);

        const after = capture(new Snapshot(), world, ships, projectiles, beams);
        expect(after.ships[0]!.turretDisabled[0]).toBe(true);
        expect(ships.isTurretDisabled(ship, 0)).toBe(true);
        // The module is still drawn, and still stops shells: it is wreckage, not
        // an absence (§4).
        expect(after.ships[0]!.integrity[module]).toBe(0);
        expect(after.ships[0]!.currentStructure.modules[module]).toBeDefined();
    });
});
