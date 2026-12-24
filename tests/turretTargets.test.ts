import { describe, expect, it } from "vitest";
import {
    blueprintFileProblem,
    blueprintProblem,
    blueprintWarnings,
    compileBlueprint,
    DEFAULT_DOCTRINE,
    defaultTargeting,
    isWeaponMount,
    NO_TARGET,
    parseBlueprint,
    serialiseBlueprint,
    Ships,
    World,
    type ModuleKind,
    type Placement,
    type ShipDesign,
} from "../sim/index.js";
import { BEAM_GUNSHIP, CIWS_GUNSHIP, DINKY, GUNSHIP, KKV, LANCE_GUNSHIP, RAIL_GUNSHIP } from "../scenarios/blueprints.js";
import { TURRET_CORVETTE, TURRET_DINKY, TURRET_GUNSHIP } from "./fixtures.js";

/**
 * A mount picking its own fight.
 *
 * A broadside with an enemy on each beam cannot fight both by pointing the
 * whole ship at one of them, and what a mount can reach is a property of the
 * mount — its own arc and its own gun. So each one chooses for itself, out of
 * the same doctrine the hull uses, and `focusWeight` is what keeps a ship's
 * guns together without tying them together.
 */

const DT = 1 / 60;
const gunship = compileBlueprint(TURRET_GUNSHIP);
/** A placement with any targeting of its own taken off, so a mount is its archetype. */
function archetypal<P extends Placement>(p: P): P {
    if (!("kind" in p) || !isWeaponMount(p.kind)) return p;
    const { targeting: _, ...rest } = p;
    return rest as P;
}

/** The beam gunship with every mount its archetype: its outrigger beams opt out of `focusWeight`. */
const beamGunship = compileBlueprint({
    ...BEAM_GUNSHIP,
    modules: BEAM_GUNSHIP.modules.map(archetypal),
    assemblies: Object.fromEntries(
        Object.entries(BEAM_GUNSHIP.assemblies ?? {}).map(([name, a]) => [name, { ...a, modules: a.modules.map(archetypal) }]),
    ),
});
const corvette = compileBlueprint(TURRET_CORVETTE);
const dinky = compileBlueprint(TURRET_DINKY);

interface Scene {
    world: World;
    ships: Ships;
    mine: number;
    run(steps: number): void;
    aim(turret: number): number;
}

function scene(design: ShipDesign, enemies: { design: ShipDesign; x: number; y: number }[]): Scene {
    const world = new World({ dt: DT, seed: 5 });
    const ships = new Ships();
    world.addForceProvider(ships.forceProvider());
    const mine = ships.spawn(world, { design, x: 0, y: 0, team: 0 });
    for (const e of enemies) ships.spawn(world, { design: e.design, x: e.x, y: e.y, team: 1 });
    return {
        world,
        ships,
        mine,
        run(steps: number): void {
            for (let i = 0; i < steps; i++) {
                ships.command(DT, world);
                world.step();
            }
        },
        aim(turret: number): number {
            return ships.targetOfTurret(world.bodies, mine, turret);
        },
    };
}

/**
 * Shoot every gun and every engine off a ship, leaving a hulk: something
 * that is still there, still in the way, and no longer a threat.
 */
function strip(s: Scene, ship: number): void {
    const bodies = s.world.bodies;
    const b = bodies.indexOf(s.ships.body(ship));
    const design = s.ships.currentStructure(ship);
    for (let k = 0; k < design.modules.length; k++) {
        const kind = design.modules[k]!.spec.kind;
        if (kind === "structure") continue;
        s.ships.damage.absorb(b, k, s.ships.damage.capacityLeft(b, k));
    }
    expect(s.ships.isDisarmed(ship)).toBe(true);
    expect(s.ships.hasNoEngines(ship)).toBe(true);
}

/** Which mount of the gunship is which: nose, port beam, starboard beam. */
const NOSE = 0;
const PORT = 1;
const STARBOARD = 2;

describe("a mount choosing its own target", () => {
    it("fights an enemy on each beam at once", () => {
        // The whole point: one hull, two fights, and no amount of manoeuvring
        // would have let a single ship-wide target cover both.
        const s = scene(gunship, [
            { design: corvette, x: 0, y: 900 },
            { design: corvette, x: 0, y: -900 },
        ]);
        const toPort = 1;
        const toStarboard = 2;
        s.run(60);

        expect(gunship.turrets[PORT]!.mount.restBearing).toBeGreaterThan(0);
        expect(gunship.turrets[STARBOARD]!.mount.restBearing).toBeLessThan(0);
        expect(s.aim(PORT)).toBe(toPort);
        expect(s.aim(STARBOARD)).toBe(toStarboard);
        expect(s.aim(PORT)).not.toBe(s.aim(STARBOARD));
    });

    it("never picks what it cannot train on, however good it would be", () => {
        // An arc is a discard rather than a penalty: a target behind the
        // superstructure is not one this gun gets an opinion about.
        const s = scene(gunship, [
            { design: corvette, x: 0, y: 1500 },
            // Much nearer, much more appealing, and squarely behind the port
            // mount's obstruction.
            { design: corvette, x: 0, y: -300 },
        ]);
        s.run(60);
        expect(s.aim(PORT)).toBe(1);
    });

    it("tracks what its own ship is in front of, holding its fire", () => {
        // The port mount can train round onto an enemy off the starboard beam, but
        // the hull is downrange: it follows the target so it is on it the moment
        // the ship turns, and never fires into its own side.
        const s = scene(gunship, [{ design: corvette, x: 0, y: -900 }]);
        // Engines out, so the hull cannot turn the port mount clear.
        const hull = s.world.bodies.indexOf(s.ships.body(s.mine));
        gunship.engines.forEach((e) => s.ships.damage.absorb(hull, e.module!, s.ships.damage.capacityLeft(hull, e.module!)));
        const port = s.ships.turretIndexOf(s.mine, PORT);
        const rest = s.ships.turrets.bearing[port]!;
        let masked = 0;
        // Ten seconds: a heavy mount swings slowly, and has to come right round.
        for (let step = 0; step < 600; step++) {
            s.run(1);
            if (!s.ships.turrets.fouled(port)) continue;
            masked++;
            expect(s.ships.turrets.readyToFire(port)).toBe(false);
        }
        expect(masked).toBeGreaterThan(0);
        expect(s.aim(STARBOARD)).toBe(1);
        expect(s.aim(PORT)).toBe(1);
        // Swung round towards it, rather than waiting at rest.
        expect(Math.abs(s.ships.turrets.bearing[port]! - rest)).toBeGreaterThan(0.5);
    });

    it("prefers a target it can fire at to one it can only track", () => {
        const s = scene(gunship, [
            { design: corvette, x: 0, y: -900 },
            { design: corvette, x: 0, y: 1400 },
        ]);
        s.run(60);
        expect(s.aim(PORT)).toBe(2);
    });

    it("is drawn to what its ship is fighting when it can reach both", () => {
        // `focusWeight`: the nose gun can bear on either, and concentrating on
        // what the hull chose is worth more than the difference between them.
        const s = scene(beamGunship, [
            { design: corvette, x: 2000, y: 200 },
            { design: corvette, x: 2000, y: -200 },
        ]);
        s.run(120);
        expect(s.ships.getCurrentOrder(s.mine)).toBeUndefined(); // doctrine, not orders
        // Every mount here is its archetype, and every one of them can see both,
        // so the focus bonus is what decides — and they all agree.
        for (let t = 0; t < beamGunship.turrets.length; t++) {
            expect(beamGunship.turrets[t]!.targeting.focusWeight).toBeGreaterThan(0);
            expect(s.aim(t)).toBe(s.aim(0));
        }
    });

    it("takes the ordered target, and is not left idle when it cannot", () => {
        // An order given is an order obeyed by every mount that can train on it.
        // One that cannot is no use to the order and every use somewhere else.
        const s = scene(gunship, [
            { design: corvette, x: 0, y: 900 },
            { design: corvette, x: 0, y: -900 },
        ]);
        s.ships.pushOrder(s.mine, 1, 800, 1000, 10);
        // Briefly, before a sluggish hull has turned far enough to change which
        // mount can see what.
        s.run(30);
        expect(s.aim(NOSE)).toBe(1);
        expect(s.aim(PORT)).toBe(1);
        // The starboard mount cannot reach the ordered target from where it sits,
        // so it fights what it can.
        expect(s.aim(STARBOARD)).toBe(2);
    });

    it("drops a target the moment it stops being one", () => {
        // Inside the nose gun's 1,490 m reach against a corvette: past that it
        // ignores the mark, and this is about a target that has *gone* rather than
        // one out of range.
        const s = scene(gunship, [{ design: corvette, x: 1000, y: 0 }]);
        s.run(60);
        expect(s.aim(NOSE)).toBe(1);
        s.ships.remove(1);
        s.run(1);
        expect(s.aim(NOSE)).toBe(NO_TARGET);
    });

    it("reconsiders as often as it could act on the answer", () => {
        // Derived from the mount rather than configured: half a circle of
        // traverse plus a firing cycle is what it costs to swing onto something
        // new and get a shot away, so a close-in mount thinks several times a
        // second and an artillery piece thinks about as often as it can move.
        const switchSteps = (design: ShipDesign, turret: number): number => {
            // Close in, because these are marks a gun's reach is measured against
            // and a Dinky is two metres across: the gunship's bow gun is good for
            // 789 m against one, and its own single mount for 770 m.
            const s = scene(design, [
                { design: dinky, x: 280, y: 0 },
                { design: dinky, x: 330, y: 0 },
            ]);
            s.run(300);
            const held = s.aim(turret);
            expect(held).not.toBe(NO_TARGET);
            s.ships.remove(held);
            for (let i = 0; i < 600; i++) {
                s.run(1);
                if (s.aim(turret) !== NO_TARGET) return i;
            }
            return Infinity;
        };
        // The Dinky's single mount against the gunship's main battery: one swings
        // round in a moment and reloads in a moment, the other does neither.
        expect(switchSteps(dinky, 0)).toBeLessThan(switchSteps(gunship, NOSE));
    });
});

describe("a mount with a doctrine of its own", () => {
    it("says only what it wants differently, and its archetype covers the rest", () => {
        // The whole reason a mount's block is a partial — and what it is a
        // partial *over*: the kind of weapon it is, not the hull it is bolted to.
        const design = compileBlueprint(TURRET_GUNSHIP);
        const archetype = defaultTargeting("turret");
        const close = design.turrets[PORT]!.targeting;
        expect(close.preferredMass).toBeLessThan(archetype.preferredMass);
        expect(close.proximityWeight).toBeGreaterThan(archetype.proximityWeight);
        // Its archetype's, not its ship's: the gunship's hull keeps to its group.
        expect(close.escortWeight).toBe(archetype.escortWeight);
        expect(design.doctrine.targeting.escortWeight).not.toBe(archetype.escortWeight);
        // And where it does have an opinion, it overrides: a close-in gun takes
        // no interest in what the ship as a whole is fighting.
        expect(close.focusWeight).toBe(0);
        expect(archetype.focusWeight).toBeGreaterThan(0);
        // A mount with nothing to say is its archetype exactly — and that is not
        // its ship, which is the change: the gunship's nose gun holds the fleet
        // together through `focusWeight` rather than by inheriting the hull.
        expect(design.turrets[NOSE]!.targeting).toEqual(defaultTargeting("turret"));
        expect(design.turrets[NOSE]!.targeting.focusWeight).toBeGreaterThan(design.doctrine.targeting.focusWeight);
    });

    it("reaches every copy of a shared mount", () => {
        // The gunship's beam guns are two placements of one assembly, so this is
        // the check that a block written once is not lost on the way through.
        const design = compileBlueprint(TURRET_GUNSHIP);
        expect(design.turrets[PORT]!.targeting).toEqual(design.turrets[STARBOARD]!.targeting);
    });

    it("survives a trip through a blueprint file", () => {
        const file = serialiseBlueprint(GUNSHIP);
        expect(blueprintFileProblem(file)).toBeNull();
        expect(compileBlueprint(parseBlueprint(file)).turrets[PORT]!.targeting).toEqual(
            compileBlueprint(TURRET_GUNSHIP).turrets[PORT]!.targeting,
        );
    });

    it("is read whatever its values, warned of a key it does not know, and faulted for a value out of range", () => {
        const file = serialiseBlueprint(DINKY) as Record<string, unknown>;
        const modules = file["modules"] as Record<string, unknown>[];
        // Whatever the Dinky's gun is mounted on: a mount's own targeting is a
        // property of the weapon rather than of the kind of mounting.
        const mount = modules.find((m) => isWeaponMount(m["kind"] as ModuleKind))!;
        mount["targeting"] = { aggression: 4 };
        expect(blueprintFileProblem(file)).toBeNull();
        expect(blueprintWarnings(parseBlueprint(file)).join("\n")).toMatch(/targeting has a key[^\n]*aggression/);
        mount["targeting"] = { preferredMass: 0 };
        expect(blueprintFileProblem(file)).toBeNull();
        expect(blueprintProblem(parseBlueprint(file))).toMatch(/greater than zero/);
        mount["targeting"] = { preferredMass: "big" };
        expect(blueprintFileProblem(file)).toMatch(/must be a number/);
    });

    it("splits a pair of beam mounts between two targets either could take", () => {
        // Both mounts can train on both fighters, so what separates them is where
        // they are: everything a mount asks is measured from the gun rather than
        // from the hull, and metres of it is enough to order two targets
        // differently. Without that, a broadside piles onto whichever one the
        // hull happened to prefer.
        const s = scene(compileBlueprint(TURRET_GUNSHIP), [
            { design: dinky, x: 450, y: 270 },
            { design: dinky, x: 450, y: -270 },
        ]);
        s.run(60);
        expect(s.aim(PORT)).not.toBe(s.aim(STARBOARD));
        expect(s.aim(PORT)).not.toBe(NO_TARGET);
        expect(s.aim(STARBOARD)).not.toBe(NO_TARGET);
    });

    it("passes over a hulk for something that can still do something", () => {
        // A close-in gun exists for what is still dangerous. Caring about that is
        // worth more to it than the whole of its proximity preference, so a
        // drifting wreck alongside loses to a live fighter further out — which is
        // the mission kill of §3 read from the other end.
        const s = scene(compileBlueprint(TURRET_GUNSHIP), [
            { design: dinky, x: 250, y: 250 },
            { design: dinky, x: 520, y: 290 },
        ]);
        strip(s, 1);
        s.run(120);
        expect(s.aim(PORT)).toBe(2);
    });

    it("sends the close-in guns after the fighter and the main gun after the capital", () => {
        // What a doctrine per mount is *for*: one hull fighting two fights at
        // once because its guns are for different things. A shell from a
        // four-barrelled pom-pom is wasted on a capital, and the bow gun has
        // nothing better to do with a fighter than miss it. A corvette for the
        // fighter rather than a Dinky: the pom-poms want something a fraction of
        // the gunship's mass, and a Dinky is too small even for them.
        const capital = compileBlueprint(TURRET_GUNSHIP);
        // Both marks inside the reach of both kinds of mount, so what decides is
        // the doctrine rather than the range: the bow gun could take the fighter
        // and the pom-poms could take the capital, and neither does.
        const s = scene(capital, [
            { design: compileBlueprint(GUNSHIP), x: 1000, y: 0 },
            { design: corvette, x: 300, y: 100 },
        ]);
        s.run(60);
        expect(s.aim(NOSE)).toBe(1);
        expect(s.aim(PORT)).toBe(2);
        expect(DEFAULT_DOCTRINE.targeting.preferredMass).toBe(1);
    });
});

describe("the Gunships' side turrets", () => {
    // `preferredMass` is a share of the ship's own mass, so a change to a hull moves it.
    it("prefer what weighs about what a torpedo does", () => {
        const torpedo = compileBlueprint(KKV).mass;
        for (const blueprint of [GUNSHIP, CIWS_GUNSHIP, BEAM_GUNSHIP, LANCE_GUNSHIP, RAIL_GUNSHIP]) {
            const design = compileBlueprint(blueprint);
            // One at each beam; the bow gun is on the centre line.
            const sides = design.turrets.filter((mount) => Math.abs(mount.mount.y) > 1);
            expect(sides.length).toBe(2);
            for (const mount of sides) {
                const wanted = mount.targeting.preferredMass * design.mass;
                expect(wanted / torpedo, blueprint.name).toBeGreaterThan(0.8);
                expect(wanted / torpedo, blueprint.name).toBeLessThan(1.2);
            }
        }
    });
});
