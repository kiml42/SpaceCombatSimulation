import { describe, expect, it } from "vitest";
import {
    BOTH_LAYERS,
    compileBlueprint,
    DEFAULT_DOCTRINE,
    fighterBarred,
    fighterProblem,
    HULL_LAYER,
    parseBlueprint,
    ProjectileHits,
    Projectiles,
    Rng,
    serialiseBlueprint,
    Ships,
    SpatialGrid,
    World,
    WEAPONS_LAYER,
    type Blueprint,
} from "../sim/index.js";
import { findContacts, Contacts } from "../sim/collision.js";
import { OrderCancelCondition } from "../sim/ships.js";
import { effectiveOrder } from "../sim/shipOrders.js";
import { mutate } from "../evolution/mutate.js";
import { DINKY } from "../scenarios/blueprints.js";
import { customBattle, DEFAULT_SETUP } from "../scenarios/customBattle.js";

/**
 * Fighters (ROADMAP.md §8 step 7, DESIGN.md §3): strike craft that fly in the
 * weapons layer and drop into the hull layer as well when their doctrine
 * commits them.
 */

const DT = 1 / 60;

/** The Dinky as a strike craft, ramming within `radii` of its target once it has `armed` of its guns or fewer. */
function fighter(radii = 0, armed = 0): Blueprint {
    return {
        ...DINKY,
        fighter: true,
        doctrine: { ...DEFAULT_DOCTRINE, approach: { ...DEFAULT_DOCTRINE.approach, ramRadii: radii, ramArmed: armed } },
    };
}

/** A Dinky not asked to fly as a fighter, though nothing on it rules that out. */
const UNFLAGGED: Blueprint = { ...DINKY, fighter: false };

const HULK: Blueprint = {
    name: "Hulk",
    modules: [
        { kind: "core", x: 0, y: 0, length: 4, width: 4 },
        { kind: "structure", x: 6, y: 0, length: 8, width: 8 },
    ],
};

describe("a fighter flag", () => {
    it("flies a ship with no turret and nothing thick as a fighter", () => {
        expect(compileBlueprint(fighter()).fighter).toBe(true);
        expect(compileBlueprint(UNFLAGGED).fighter).toBe(false);
    });

    it("is ignored on a ship that carries a turret or anything thick", () => {
        const turret: Blueprint = {
            ...HULK,
            fighter: true,
            modules: [...HULK.modules, { kind: "turret", x: -3.5, y: 0, length: 3, width: 3 }],
        };
        expect(compileBlueprint(turret).fighter).toBe(false);
        expect(fighterProblem(compileBlueprint(turret).modules.map((m) => m.spec))).toBe("a fighter cannot carry a turret");
        const thick: Blueprint = {
            ...HULK,
            fighter: true,
            modules: [HULK.modules[0]!, { kind: "structure", x: 6, y: 0, length: 8, width: 8, thick: true }],
        };
        expect(compileBlueprint(thick).fighter).toBe(false);
    });

    it("is ignored on a ship that carries a mothership's module", () => {
        for (const kind of ["robotBay", "claw", "pad", "port", "slipway"] as const) {
            expect(fighterBarred(kind)).not.toBeNull();
            const carrying: Blueprint = {
                ...HULK,
                fighter: true,
                // Facing away from the hull, as a slipway attaches by its back.
                modules: [...HULK.modules, { kind, x: -3.5, y: 0, angle: Math.PI, length: 3, width: 3 }],
            };
            expect(fighterProblem(compileBlueprint(carrying).modules.map((m) => m.spec))).toBe(fighterBarred(kind));
            expect(compileBlueprint(carrying).fighter).toBe(false);
        }
        expect(fighterBarred("engine")).toBeNull();
    });

    it("is kept in a file", () => {
        const back = parseBlueprint(serialiseBlueprint(fighter(2)));
        expect(back.fighter).toBe(true);
        expect(back.doctrine!.approach.ramRadii).toBe(2);
    });

    it("can evolve", () => {
        const rng = new Rng(7);
        let flipped = false;
        for (let i = 0; i < 400 && !flipped; i++) flipped = mutate(UNFLAGGED, rng).blueprint.fighter === true;
        expect(flipped).toBe(true);
    });
});

describe("a fighter in battle", () => {
    /** A fighter `gap` off a hulk and closing on it at `closing`, ordered to ram it or to stand off. */
    function scene(
        ram: boolean,
        gap: number,
        blueprint = fighter(),
        closing = 100,
    ): { world: World; ships: Ships; craft: number; hulk: number } {
        const world = new World({ dt: DT, seed: 2 });
        const ships = new Ships();
        world.addForceProvider(ships.forceProvider());
        const hulk = ships.spawn(world, { design: compileBlueprint(HULK), x: 0, y: 0, team: 1 });
        const craft = ships.spawn(world, { design: compileBlueprint(blueprint), x: gap, y: 0, vx: -closing, team: 0 });
        if (ram) ships.pushRam(craft, hulk, 10, OrderCancelCondition.None);
        else ships.pushOrder(craft, hulk, 50, 100, 10, OrderCancelCondition.None);
        return { world, ships, craft, hulk };
    }

    function layersOf(s: ReturnType<typeof scene>, ship: number): number {
        return s.ships.layersOf(s.world.bodies.indexOf(s.ships.body(ship)));
    }

    it("flies in the weapons layer while it is not ramming", () => {
        const s = scene(false, 80);
        s.ships.command(DT, s.world);
        expect(s.ships.isCommitted(s.craft)).toBe(false);
        expect(layersOf(s, s.craft)).toBe(WEAPONS_LAYER);
    });

    it("commits once it is ramming and due to strike within `ramCommit`, clear of every hull", () => {
        const s = scene(true, 80);
        s.ships.command(DT, s.world);
        expect(s.ships.isCommitted(s.craft)).toBe(true);
        expect(layersOf(s, s.craft)).toBe(BOTH_LAYERS);
    });

    it("rams in the weapons layer while the strike is further off than `ramCommit`", () => {
        const s = scene(true, 80, fighter(), 20);
        s.ships.command(DT, s.world);
        expect(s.ships.isCommitted(s.craft)).toBe(false);
    });

    it("does not commit on an ordinary order to close to nothing", () => {
        const s = scene(false, 80);
        s.ships.clearOrder(s.craft);
        s.ships.pushOrder(s.craft, s.hulk, 0, 0, 10, OrderCancelCondition.None);
        s.ships.command(DT, s.world);
        expect(s.ships.isCommitted(s.craft)).toBe(false);
    });

    it("commits alongside a long hull, inside its bounding circle but clear of its modules", () => {
        const world = new World({ dt: DT, seed: 2 });
        const ships = new Ships();
        world.addForceProvider(ships.forceProvider());
        const long: Blueprint = {
            name: "Long",
            modules: [
                { kind: "core", x: 0, y: 0, length: 4, width: 4 },
                { kind: "structure", x: 32, y: 0, length: 60, width: 4 },
            ],
        };
        const hulk = ships.spawn(world, { design: compileBlueprint(long), x: 0, y: 0, team: 1 });
        const craft = ships.spawn(world, { design: compileBlueprint(fighter()), x: 30, y: 14, team: 0 });
        const bodies = world.bodies;
        const [h, c] = [bodies.indexOf(ships.body(hulk)), bodies.indexOf(ships.body(craft))];
        const apart = Math.hypot(bodies.x[h]! - bodies.x[c]!, bodies.y[h]! - bodies.y[c]!);
        expect(apart).toBeLessThan(bodies.radius[h]! + bodies.radius[c]!);
        ships.pushRam(craft, hulk, 10, OrderCancelCondition.None);
        ships.command(DT, world);
        expect(ships.isCommitted(craft)).toBe(true);
    });

    it("does not commit while it overlaps a hull", () => {
        const s = scene(true, 4);
        s.ships.command(DT, s.world);
        expect(s.ships.isCommitted(s.craft)).toBe(false);
    });

    it("rams by its own doctrine only close in and with its guns gone", () => {
        // No order: the doctrine picks the hulk, and decides whether to ram it.
        const decide = (radii: number, disarm: boolean): boolean => {
            const world = new World({ dt: DT, seed: 2 });
            const ships = new Ships();
            world.addForceProvider(ships.forceProvider());
            ships.spawn(world, { design: compileBlueprint(HULK), x: 0, y: 0, team: 1 });
            const design = compileBlueprint(fighter(radii));
            const craft = ships.spawn(world, { design, x: 80, y: 0, vx: -100, team: 0 });
            if (disarm) {
                const b = world.bodies.indexOf(ships.body(craft));
                for (const t of design.turrets) ships.damage.absorb(b, t.module, 1e12);
            }
            for (let i = 0; i < 30; i++) {
                ships.command(DT, world);
                world.step();
            }
            return ships.isCommitted(craft);
        };
        expect(decide(20, true)).toBe(true);
        expect(decide(20, false)).toBe(false);
        expect(decide(0, true)).toBe(false);
    });

    it("sees a ram through once its doctrine has decided on one", () => {
        const world = new World({ dt: DT, seed: 2 });
        const ships = new Ships();
        world.addForceProvider(ships.forceProvider());
        const hulk = ships.spawn(world, { design: compileBlueprint(HULK), x: 0, y: 0, team: 1 });
        const craft = ships.spawn(world, { design: compileBlueprint(fighter(20, 1)), x: 80, y: 0, team: 0 });
        for (let i = 0; i < 30; i++) {
            ships.command(DT, world);
            world.step();
        }
        const order = () => effectiveOrder(ships, craft)!;
        expect(order().ram).toBe(true);
        // Carried far out of `ramRadii`, with a nearer enemy put beside it: still the same ram.
        const h = world.bodies.indexOf(ships.body(hulk));
        world.bodies.x[h] = 5000;
        const nearer = ships.spawn(world, { design: compileBlueprint(HULK), x: 120, y: 0, team: 1 });
        for (let i = 0; i < 120; i++) {
            ships.command(DT, world);
            world.step();
        }
        expect(order().ram).toBe(true);
        expect(order().target).toBe(hulk);
        expect(order().target).not.toBe(nearer);
    });

    it("rams as any ship may", () => {
        const world = new World({ dt: DT, seed: 2 });
        const ships = new Ships();
        world.addForceProvider(ships.forceProvider());
        ships.spawn(world, { design: compileBlueprint(HULK), x: 0, y: 0, team: 1 });
        const design = compileBlueprint({ ...fighter(20, 1), fighter: false });
        const craft = ships.spawn(world, { design, x: 80, y: 0, team: 0 });
        for (let i = 0; i < 30; i++) {
            ships.command(DT, world);
            world.step();
        }
        // `ramArmed` of one rams with every gun still working.
        const station = effectiveOrder(ships, craft)!;
        expect(station.ram).toBe(true);
        expect(ships.isCommitted(craft)).toBe(false);
    });

    /** Whether a round in `layers` flying at the fighter meets it. */
    function struck(committed: boolean, layers: number): boolean {
        const s = scene(committed, 80);
        s.ships.command(DT, s.world);
        const grid = new SpatialGrid(64);
        grid.rebuild(s.world.bodies);
        const projectiles = new Projectiles(4);
        const hits = new ProjectileHits();
        projectiles.spawn({ x: 80, y: -40, vx: 0, vy: 1200, width: 0.1, ttl: 1, layers });
        for (let i = 0; i < 10 && hits.count === 0; i++) {
            projectiles.step(DT, s.world.bodies, grid, hits, undefined, s.ships.hulls);
        }
        return hits.count > 0;
    }

    it("is hit by turret fire, and hull fire only once committed", () => {
        expect(struck(false, WEAPONS_LAYER)).toBe(true);
        expect(struck(false, HULL_LAYER)).toBe(false);
        expect(struck(false, BOTH_LAYERS)).toBe(true);
        expect(struck(true, HULL_LAYER)).toBe(true);
    });

    it("fights a ship flying in the other layer, with shells that burst into both", () => {
        // A fighter's guns are in the weapons layer and a hull gun's in the hull
        // layer, so neither could reach the other with a solid shot. Each fires
        // shells, whose fragments fly in both, so each still takes the other on.
        const fleet = (blueprint: Blueprint) => ({
            name: blueprint.name,
            designs: { Dinky: blueprint },
            ships: [{ design: "Dinky", x: 0, y: 0 }],
        });
        const battle = customBattle({ ...DEFAULT_SETUP, range: 600, fleets: [fleet(fighter()), fleet(UNFLAGGED)] });
        const firstShot = [-1, -1];
        for (let step = 0; step < 60 * 30 && firstShot.includes(-1); step++) {
            // Mended as they go, so neither is shot out of it before it fires: this is
            // about whether each can reach the other's layer, not who wins.
            for (let i = 0; i < 2; i++) {
                const body = battle.world.bodies.indexOf(battle.ships.body(i));
                for (let m = 0; m < battle.ships.currentStructure(i).modules.length; m++) battle.ships.damage.repair(body, m, 1e12);
            }
            battle.step();
            const rounds = battle.projectiles;
            for (let i = 0; i < 2; i++) {
                const body = battle.world.bodies.indexOf(battle.ships.body(i));
                for (let k = 0; k < rounds.highWater; k++) {
                    if (firstShot[i] === -1 && rounds.alive[k] === 1 && rounds.owner[k] === body) firstShot[i] = step;
                }
            }
        }
        expect(firstShot[0]).toBeGreaterThanOrEqual(0);
        expect(firstShot[1]).toBeGreaterThanOrEqual(0);
    });

    it("overflies a hull until committed", () => {
        const touching = (ram: boolean): number => {
            const s = scene(ram, 80);
            s.ships.command(DT, s.world);
            // Parked on the hulk's structure, after the decision was made clear of it.
            const b = s.world.bodies.indexOf(s.ships.body(s.craft));
            s.world.bodies.x[b] = 6;
            const contacts = new Contacts();
            findContacts(s.world.bodies, s.ships, contacts);
            return contacts.count;
        };
        expect(touching(false)).toBe(0);
        expect(touching(true)).toBeGreaterThan(0);
    });

    it("meets what stands above a deck, committed or not", () => {
        const thick: Blueprint = { ...HULK, modules: [HULK.modules[0]!, { ...HULK.modules[1]!, thick: true }] };
        const world = new World({ dt: DT, seed: 2 });
        const ships = new Ships();
        ships.spawn(world, { design: compileBlueprint(thick), x: 0, y: 0, team: 1 });
        ships.spawn(world, { design: compileBlueprint(fighter()), x: 6, y: 0, team: 0 });
        const contacts = new Contacts();
        findContacts(world.bodies, ships, contacts);
        expect(contacts.count).toBe(1);
        expect(contacts.moduleA[0]).toBe(1);
    });
});
