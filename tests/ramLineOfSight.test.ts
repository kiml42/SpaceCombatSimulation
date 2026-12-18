import { expect, it } from "vitest";
import { asteroidBlueprint, compileBlueprint, DEFAULT_DOCTRINE, NEUTRAL_TEAM, type Blueprint, type ShipDesign } from "../sim/index.js";
import { Rng } from "../sim/rng.js";
import { makeBattle } from "../scenarios/battle.js";
import { GUNSHIP, KKV } from "../scenarios/blueprints.js";
import { WHOLE_SHIP } from "../sim/ships.js";

function rock(): ShipDesign {
    return compileBlueprint(asteroidBlueprint("Rock", { radius: 250, kernel: false, ore: 0.35, ice: 0.25 }, new Rng(5)));
}

/** A torpedo launched at `vx` with `between` on the line to a gunship. */
function charge(between: ShipDesign, vx: number) {
    return makeBattle({ seed: 1 }, (ships, world) => {
        const obstacle = ships.spawn(world, { design: between, x: 0, y: 0, team: NEUTRAL_TEAM });
        const target = ships.spawn(world, { design: compileBlueprint(GUNSHIP), x: 1500, y: 0, team: 1 });
        const torpedo = ships.spawn(world, { design: compileBlueprint(KKV), x: -3000, y: 0, angle: 0, vx, team: 0 });
        return { obstacle, target, torpedo };
    });
}

it.each([0, 300])("rams round a rock dead ahead rather than into it, launched at %i m/s", (vx) => {
    const run = charge(rock(), vx);
    const b = run.world.bodies;
    let closest = Infinity;
    for (let t = 0; t < 40 * 60; t++) {
        run.step();
        const tb = b.indexOf(run.ships.body(run.torpedo));
        // Spent on the gunship, round the rock.
        if (tb < 0) break;
        const rb = b.indexOf(run.ships.body(run.obstacle));
        closest = Math.min(closest, Math.hypot(b.x[tb]! - b.x[rb]!, b.y[tb]! - b.y[rb]!) - b.radius[rb]!);
    }
    // It used to fly into it from here, and graze it by a few metres from further out.
    expect(closest).toBeGreaterThan(50);
});

it("goes round a friend's hull in the way at speed rather than into it, fighter or not", () => {
    const run = (fighter: boolean): { speed: number; touches: number; closest: number } => {
        const battle = makeBattle({ seed: 1 }, (ships, world) => {
            const friend = ships.spawn(world, { design: compileBlueprint(GUNSHIP), x: 0, y: 0, team: 0 });
            ships.spawn(world, { design: compileBlueprint(GUNSHIP), x: 3000, y: 0, team: 1 });
            const torpedo = ships.spawn(world, {
                design: compileBlueprint({ ...KKV, fighter }),
                x: -3000,
                y: 0,
                angle: 0,
                vx: 100,
                team: 0,
            });
            return { friend, torpedo };
        });
        const b = battle.world.bodies;
        let speed = 0;
        let touches = 0;
        let closest = Infinity;
        for (let t = 0; t < 30 * 60; t++) {
            battle.step();
            const tb = b.indexOf(battle.ships.body(battle.torpedo));
            const fb = b.indexOf(battle.ships.body(battle.friend));
            if (tb < 0) break;
            if (t === 5 * 60) speed = b.vx[tb]!;
            closest = Math.min(closest, Math.hypot(b.x[tb]! - b.x[fb]!, b.y[tb]! - b.y[fb]!) - b.radius[fb]!);
            const c = battle.collisions.contacts;
            for (let k = 0; k < c.count; k++) if ((c.a[k] === tb && c.b[k] === fb) || (c.b[k] === tb && c.a[k] === fb)) touches++;
        }
        return { speed, touches, closest };
    };
    for (const fighter of [false, true]) {
        const torpedo = run(fighter);
        expect(torpedo.speed).toBeGreaterThan(150);
        expect(torpedo.touches).toBe(0);
        // Clear of it, though by how much is the pilot's: it swerves as late as its sideways thrust lets it.
        expect(torpedo.closest).toBeGreaterThan(5);
    }
});

/** The KKV, its doctrine's aim weights set to `weights` (core, engine, gun, structure), and its tanks to `fill`. */
function torpedoWith(weights: readonly [number, number, number, number], fill = 1): Blueprint {
    const [coreWeight, engineWeight, gunWeight, structureWeight] = weights;
    return {
        ...KKV,
        doctrine: {
            approach: { ...DEFAULT_DOCTRINE.approach, ...KKV.doctrine?.approach },
            targeting: {
                ...DEFAULT_DOCTRINE.targeting,
                ...KKV.doctrine?.targeting,
                coreWeight,
                engineWeight,
                gunWeight,
                structureWeight,
            },
        },
        modules: KKV.modules.map((m) => ("kind" in m && m.kind === "tank" ? { ...m, fill } : m)),
    };
}

/** A KKV built to `torpedo` 1500 m off `target`, a Gunship unless said, closing on it. */
function rammingGunship(torpedo: Blueprint, gunship: Blueprint = GUNSHIP) {
    return makeBattle({ seed: 1 }, (ships, world) => {
        const target = ships.spawn(world, { design: compileBlueprint(gunship), x: 1500, y: 0, team: 1 });
        return { target, torpedo: ships.spawn(world, { design: compileBlueprint(torpedo), x: -1500, y: 0, angle: 0, team: 0 }) };
    });
}

it("rams the middle of a ship, with no opinion about parts", () => {
    const run = rammingGunship(torpedoWith([0, 0, 0, 0]));
    for (let t = 0; t < 10 * 60; t++) run.step();
    expect(run.ships.isRamming(run.torpedo)).toBe(true);
    expect(run.ships.ramPart[run.torpedo]).toBe(WHOLE_SHIP);
});

it("rams the part its aim weights pick", () => {
    const run = rammingGunship(torpedoWith([0, 0, 100, 0]));
    let aimed = false;
    for (let t = 0; t < 60 * 60 && run.ships.isAlive(run.torpedo) && !aimed; t++) {
        run.step();
        aimed = run.ships.ramPart[run.torpedo]! >= 0;
    }
    expect(aimed).toBe(true);
});

it("goes for the whole ship instead once too low on fuel to come round for a miss", () => {
    const part = (fill: number): number => {
        const run = rammingGunship(torpedoWith([0, 0, 100, 50], fill));
        for (let t = 0; t < 120; t++) run.step();
        return run.ships.ramPart[run.torpedo]!;
    };
    expect(part(1)).toBeGreaterThanOrEqual(0);
    expect(part(0.1)).toBe(WHOLE_SHIP);
});
