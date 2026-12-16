import { describe, expect, it } from "vitest";
import {
    BeamHits,
    Beams,
    CORE_COMPUTING_VOLUME,
    GAS_RECOIL,
    METAL_DENSITY,
    Metal,
    Projectiles,
    Ships,
    SpatialGrid,
    World,
    blueprintProblem,
    compileBlueprint,
    moduleStats,
    shotFuel,
    shotMetal,
    type Blueprint,
    type ShipDesign,
    Unarmed,
} from "../sim/index.js";
import { WIDE_CORVETTE } from "./fixtures.js";

const DT = 1 / 60;
const corvette = compileBlueprint(WIDE_CORVETTE);

/** Every core in a blueprint, wherever it is written, set out with nothing in it. */
function emptied(blueprint: Blueprint): Blueprint {
    const empty = (v: unknown): unknown => {
        if (Array.isArray(v)) return v.map(empty);
        if (v === null || typeof v !== "object") return v;
        const out: Record<string, unknown> = {};
        for (const [k, x] of Object.entries(v)) out[k] = empty(x);
        if (out["kind"] === "core") out["fill"] = 0;
        return out;
    };
    return empty(blueprint) as Blueprint;
}

/** A ship moving at `vx` firing on a corvette ahead of it for `seconds`, the world never stepped. */
function firing(design: ShipDesign, seconds: number, vx = 0, dry = false, unarmed = false) {
    const world = new World({ dt: DT, seed: 6 });
    const ships = new Ships();
    world.addForceProvider(ships.forceProvider());
    const projectiles = new Projectiles(256);
    const beams = new Beams(16);
    const beamHits = new BeamHits();
    const grid = new SpatialGrid(64);
    const mine = ships.spawn(world, { design, x: 0, y: 0, vx, team: 0 });
    const enemy = ships.spawn(world, { design: corvette, x: 850, y: 0, team: 1 });
    ships.pushOrder(mine, enemy, 750, 950, 10);
    const body = world.bodies.indexOf(ships.body(mine));
    if (dry) ships.fuel.drain(body, design.cores[0]!, ships.fuel.left(body));
    if (unarmed) for (let m = 0; m < design.modules.length; m++) ships.metal.drain(body, m, ships.metal.held(body, m));
    const gun = design.turrets.find((t) => t.gun.roundMass > 0)?.gun;
    const gas = gun === undefined ? 0 : GAS_RECOIL * gun.propellant * gun.muzzleSpeed;
    let rounds = 0;
    // What the propellant's gas carried off, which no projectile records.
    let gasX = 0;
    let gasY = 0;
    for (let i = 0; i < seconds / DT; i++) {
        ships.command(DT, world);
        grid.rebuild(world.bodies);
        const { highWater } = projectiles;
        const hullVx = world.bodies.vx[body]!;
        const hullVy = world.bodies.vy[body]!;
        rounds += ships.fire(world, projectiles, beams, grid, beamHits).projectilesFired;
        for (let r = highWater; r < projectiles.highWater; r++) {
            const dx = projectiles.vx[r]! - hullVx;
            const dy = projectiles.vy[r]! - hullVy;
            gasX += (gas * dx) / Math.hypot(dx, dy);
            gasY += (gas * dy) / Math.hypot(dx, dy);
        }
    }
    return { world, ships, projectiles, body, mine, rounds, gasX, gasY };
}

describe("a hold", () => {
    it("holds its interior full of metal, and weighs it", () => {
        const hold = moduleStats({ kind: "hold", x: 0, y: 0, length: 4, width: 3 });
        const plate = moduleStats({ kind: "structure", x: 0, y: 0, length: 4, width: 3 });
        expect(hold.metal).toBeCloseTo(hold.interior * METAL_DENSITY, 6);
        expect(hold.mass).toBeCloseTo(plate.mass + hold.metal, 6);
        expect(hold.fuel).toBe(0);
    });

    it("is a layout like any other, and may be shaped", () => {
        const layout: Blueprint = {
            name: "Collier",
            modules: [
                { kind: "core", x: 0, y: 0, length: 4, width: 4 },
                { kind: "hold", x: 4, y: 0, length: 4, width: 3, fill: 0.5 },
                { kind: "hold", x: -2.5, y: 0, length: 1.5, width: 2, vertices: [0.5, -1, 0.5, 1, -1, 0] },
            ],
        };
        expect(blueprintProblem(layout)).toBeNull();
        const design = compileBlueprint(layout);
        const half = design.modules[1]!.stats.metal * 0.5;
        expect(design.launchMass).toBeCloseTo(design.mass - half, 6);
    });

    it("gives a core a little, past its computing", () => {
        const core = moduleStats({ kind: "core", x: 0, y: 0, length: 4, width: 4 });
        expect(core.metal).toBeGreaterThan(0);
        const small = moduleStats({ kind: "core", x: 0, y: 0, length: 0.6, width: 0.6 });
        expect(small.interior).toBeLessThan(CORE_COMPUTING_VOLUME);
        expect(small.metal).toBe(0);
    });
});

describe("loading a round", () => {
    it("takes the whole round or none of it", () => {
        const metal = new Metal();
        metal.register(0, corvette);
        const left = metal.left(0);
        expect(metal.load(0, 0, left * 2)).toBe(false);
        expect(metal.left(0)).toBe(left);
        expect(metal.load(0, 0, left / 4)).toBe(true);
        expect(metal.left(0)).toBeCloseTo(left * 0.75, 6);
    });
});

describe("a ship out of metal", () => {
    it("is disarmed, as if its guns were shot out", () => {
        const world = new World({ dt: DT, seed: 6 });
        const ships = new Ships();
        const ship = ships.spawn(world, { design: corvette, x: 0, y: 0, team: 0 });
        const body = world.bodies.indexOf(ships.body(ship));
        const mount = corvette.turrets[0]!;
        expect(ships.isDisarmed(ship)).toBe(false);
        // Not quite a round left in the holds, and none loaded.
        const held = ships.metal.pieceHeld(body, mount.module);
        ships.metal.drain(body, mount.module, held - mount.gun.roundMass / 2);
        expect(ships.isDisarmed(ship)).toBe(false);
        for (const t of corvette.turrets) ships.metal.unload(body, t.module);
        expect(ships.isDisarmed(ship)).toBe(true);
        expect(ships.isDisabled(ship)).toBe(ships.hasNoEngines(ship));
    });
});

describe("a gun firing", () => {
    it("fires only the rounds the budget loaded it with, with nothing in its holds", () => {
        const empty = compileBlueprint(emptied(WIDE_CORVETTE));
        const s = firing(empty, 20);
        expect(s.rounds).toBeGreaterThan(0);
        expect(s.rounds).toBeLessThanOrEqual(empty.turrets.length);
        expect(firing(corvette, 20).rounds).toBeGreaterThan(s.rounds);
    });

    it("fires the round it set out loaded with, and no more, with no fuel to reload", () => {
        const s = firing(corvette, 20, 0, true);
        expect(s.rounds).toBeGreaterThan(0);
        expect(s.rounds).toBeLessThanOrEqual(corvette.turrets.length);
        expect(s.ships.isDisarmed(s.mine)).toBe(true);
    });

    it("waits empty, its reload not begun, with no metal to load its next round", () => {
        const s = firing(corvette, 20, 0, false, true);
        expect(s.rounds).toBeGreaterThan(0);
        expect(s.rounds).toBeLessThanOrEqual(corvette.turrets.length);
        let waiting = 0;
        for (let t = 0; t < corvette.turrets.length; t++) {
            if (s.ships.isLoaded(s.body, corvette.turrets[t]!)) continue;
            waiting++;
            expect(s.ships.isReloading(s.mine, t)).toBe(true);
            expect(s.ships.loadOf(s.mine, t)).toBe(0);
        }
        expect(waiting).toBe(s.rounds);
        expect(s.ships.isDisarmed(s.mine)).toBe(true);

        // Given metal, it loads and begins to reload.
        const gun = corvette.turrets[0]!;
        s.ships.metal.add(s.body, gun.module, gun.gun.casing * corvette.turrets.length);
        const before = s.ships.cooldownOf(s.mine, 0);
        s.ships.command(DT, s.world);
        expect(s.ships.isLoaded(s.body, gun)).toBe(true);
        if (before > 0) expect(s.ships.cooldownOf(s.mine, 0)).toBeLessThan(before);
    });

    it("says why it can shoot no more: out of fuel to reload, with casings aboard and its engines dry", () => {
        const s = firing(corvette, 20, 0, true);
        expect(s.ships.whyUnarmed(s.mine)).toBe(Unarmed.NoFuel);
        expect(s.ships.whyImmobile(s.mine)).toBe(Unarmed.NoFuel);
        expect(s.ships.roundsAboard(s.mine)).toBeGreaterThan(0);
        expect(s.ships.canShoot(s.mine)).toBe(false);
    });

    it("says it is out of ammunition with no casing to load", () => {
        const s = firing(corvette, 20, 0, false, true);
        expect(s.ships.whyUnarmed(s.mine)).toBe(Unarmed.NoAmmunition);
        expect(s.ships.roundsAboard(s.mine)).toBe(0);
    });

    it("counts a secondary gun as armed for the battle, though the ship itself fights as disarmed", () => {
        const secondary = (v: unknown): unknown => {
            if (Array.isArray(v)) return v.map(secondary);
            if (v === null || typeof v !== "object") return v;
            const out: Record<string, unknown> = {};
            for (const [k, x] of Object.entries(v)) out[k] = secondary(x);
            if (out["kind"] === "hullGun") out["main"] = false;
            return out;
        };
        const design = compileBlueprint(secondary(WIDE_CORVETTE) as Blueprint);
        expect(design.turrets.some((t) => t.main)).toBe(false);
        const s = firing(design, 0);
        expect(s.ships.isDisarmed(s.mine)).toBe(true);
        expect(s.ships.canShoot(s.mine)).toBe(true);
    });

    it("claims a round's fuel as its reload begins, so it finishes the reload with the tanks then drained", () => {
        // Early in a reload, past the round fired on the twentieth second.
        const s = firing(corvette, 21);
        const t = corvette.turrets.findIndex((_, k) => s.ships.isReloading(s.mine, k) && s.ships.loadOf(s.mine, k) < 0.5);
        expect(t).toBeGreaterThanOrEqual(0);
        s.ships.fuel.drain(s.body, corvette.cores[0]!, s.ships.fuel.left(s.body));
        for (let i = 0; i < corvette.turrets[t]!.gun.cycleTime / DT + 2; i++) s.ships.command(DT, s.world);
        expect(s.ships.loadOf(s.mine, t)).toBe(1);
    });

    it("never begins a reload it has not the fuel for", () => {
        const s = firing(corvette, 20, 0, true);
        for (let t = 0; t < corvette.turrets.length; t++) {
            if (s.ships.isReloading(s.mine, t)) expect(s.ships.loadOf(s.mine, t)).toBe(0);
        }
    });

    it("burns a round's propellant and bursting charge of fuel for each round it reloads", () => {
        const s = firing(corvette, 20);
        const gun = corvette.turrets.find((t) => t.gun.roundMass > 0)!.gun;
        expect(shotFuel(gun)).toBeCloseTo(gun.propellant + gun.roundMass - gun.casing, 9);
        // Each gun starts loaded, and the last reloads may be part done; the pilot burns the rest.
        const reloads = s.rounds - corvette.turrets.length;
        expect(s.ships.fuel.spentMass(s.body)).toBeGreaterThan(reloads * shotFuel(gun));
    });

    it("spends a round's casing of metal for every round fired, and the hull is lighter by it", () => {
        const s = firing(corvette, 20);
        const casing = corvette.turrets.find((t) => t.gun.casing > 0)!.gun.casing;
        expect(s.rounds).toBeGreaterThan(0);
        // Every gun on the corvette is the same bore, so every round weighs the same.
        for (const t of corvette.turrets) if (t.gun.casing > 0) expect(t.gun.casing).toBe(casing);
        // Its first rounds were loaded on top of full holds.
        expect(s.ships.metal.spentMass(s.body)).toBeCloseTo((s.rounds - corvette.turrets.length) * casing, 6);
        expect(s.world.bodies.mass[s.body]).toBeCloseTo(
            corvette.mass - s.ships.fuel.spentMass(s.body) - s.ships.metal.spentMass(s.body),
            6,
        );
    });

    it("keeps the momentum of the hull and its rounds", () => {
        const vx = 40;
        const s = firing(corvette, 20, vx);
        expect(s.rounds).toBeGreaterThan(0);
        const { bodies } = s.world;
        let px = bodies.mass[s.body]! * bodies.vx[s.body]! + s.gasX;
        let py = bodies.mass[s.body]! * bodies.vy[s.body]! + s.gasY;
        for (let r = 0; r < s.projectiles.highWater; r++) {
            px += s.projectiles.mass[r]! * s.projectiles.vx[r]!;
            py += s.projectiles.mass[r]! * s.projectiles.vy[r]!;
        }
        // Fuel the pilot burned left without a world step to push anything. What
        // is left over is the hull's spin, which a round leaves with and a centre
        // of mass held still does not answer for: far less than the rounds carried,
        // and less again than what the gas carried off.
        const gun = corvette.turrets.find((t) => t.gun.roundMass > 0)!.gun;
        const carried = s.rounds * gun.roundMass * vx;
        expect(Math.hypot(s.gasX, s.gasY)).toBeGreaterThan(carried);
        // A shell's bursting charge left the tanks as fuel and the muzzle as part of the round.
        const charges = s.rounds * (gun.roundMass - gun.casing);
        const first = corvette.turrets.reduce((sum, t) => sum + shotMetal(t.gun), 0);
        expect(Math.abs(px - (corvette.mass + first - s.ships.fuel.spentMass(s.body) + charges) * vx)).toBeLessThan(carried / 10);
        expect(Math.abs(py)).toBeLessThan(carried / 10);
    });
});
