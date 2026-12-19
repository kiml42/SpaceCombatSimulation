import { describe, expect, it } from "vitest";
import {
    BARREL_CALIBRES,
    BARREL_OUTER_CALIBRES,
    BRACE_CALIBRES,
    braceMass,
    MAX_BARREL_CALIBRES,
    BASE_WALL_THICKNESS,
    BEAM_APERTURE_FRACTION,
    BEAM_DUTY_CYCLE,
    BEAM_EMITTER_APERTURES,
    BEAM_MASS_PER_WATT,
    BEAM_RECHARGE_TIME,
    BEAM_COOLING_BURN,
    BEAM_STORED_ENERGY_PER_VOLUME,
    CALIBRE_FRACTION,
    CORE_MASS_PER_AREA,
    coreComputing,
    CORE_GENERATOR_SHARE,
    CORE_GENERATOR_MAX_VOLUME,
    CORE_BATTERY_SHARE,
    GENERATOR_MASS_PER_VOLUME,
    BATTERY_MASS_PER_VOLUME,
    CYCLE_TIME_PER_CALIBRE,
    CORE_MINIMUM_FITTING_MASS,
    DECK_HEIGHT,
    ENGINE_MASS_PER_NEWTON,
    HULL_BARREL_WIDTH_CAP,
    HULL_GEAR_BASE,
    HULL_GEAR_PER_RADIAN,
    hullMountStep,
    legacyHullTraverse,
    PILLBOX_CAP_LEAST,
    PILLBOX_CAP_SHARE,
    PLATFORM_TRAVERSE,
    PLATFORM_WALL_SHARE,
    hullMountGeometry,
    mountTraverse,
    FULL_TRAVERSE,
    TRAVERSE_GEAR_FRACTION,
    LOADING_BLOCK_CALIBRES,
    LOADING_FLOOR,
    gunStats,
    beamGunStats,
    GunType,
    HULL_DENSITY,
    OPTIC_AREAL_DENSITY,
    OPTIC_INTENSITY_LIMIT,
    MECHANISM_MASS_PER_CALIBRE,
    blockCentre,
    bodySpec,
    BEAM_STALK_SHARE,
    moduleProblem,
    moduleStats,
    MAX_BORE,
    mountAccel,
    refitModule,
    traverseAccel,
    slewTime,
    TRAVERSE_POWER_PER_KG,
    TRAVERSE_TOP_RATE,
    TRAVERSE_TORQUE_PER_KG,
    MAX_TURNING,
    type GunStats,
    type ModuleSpec,
    bellWallArea,
    engineGeometry,
    isPressureFed,
    BELL_MASS_PER_AREA,
    PRESSURE_FED_BELL,
} from "../sim/modules.js";

/**
 * The scaling laws are the game's balance, so what is worth testing is their
 * *shape* — which way each figure moves when a module is made bigger, and
 * where the counter-pressures are — rather than the constants, which are
 * expected to move.
 *
 * The exception is mass, which is checked against the geometry it claims to
 * come from: if wall volume is wrong then every ship's mass, inertia and
 * toughness are wrong together, and nothing downstream would look obviously
 * broken.
 */

function box(kind: ModuleSpec["kind"], length: number, width: number, reinforcement?: number): ModuleSpec {
    const spec: ModuleSpec = { kind, x: 0, y: 0, length, width };
    if (reinforcement !== undefined) spec.reinforcement = reinforcement;
    return spec;
}

describe("module geometry", () => {
    it("takes its structure mass from the volume of its walls", () => {
        const length = 10;
        const width = 4;
        const t = BASE_WALL_THICKNESS;
        const stats = moduleStats(box("structure", length, width));

        const outer = length * width * DECK_HEIGHT;
        const inner = (length - 2 * t) * (width - 2 * t) * (DECK_HEIGHT - 2 * t);

        expect(stats.wallVolume).toBeCloseTo(outer - inner, 10);
        expect(stats.structureMass).toBeCloseTo((outer - inner) * HULL_DENSITY, 6);
        expect(stats.mass).toBe(stats.structureMass);
    });

    it("leaves the interior area as capacity", () => {
        const stats = moduleStats(box("structure", 10, 4));
        const t = BASE_WALL_THICKNESS;
        expect(stats.capacity).toBeCloseTo((10 - 2 * t) * (4 - 2 * t), 10);
    });

    it("makes a bigger module proportionally lighter for the space it encloses", () => {
        // The degenerate optimum to watch for (DESIGN.md §4): capacity grows faster
        // than the wall that encloses it, so scale is rewarded and something else
        // has to push back.
        const small = moduleStats(box("structure", 5, 5));
        const large = moduleStats(box("structure", 10, 10));
        expect(large.capacity / small.capacity).toBeGreaterThan(large.mass / small.mass);
    });

    it("punishes a long thin module against a square one of the same area", () => {
        // One of the counter-pressures: perimeter, and therefore wall, grows as a
        // module is stretched, so splinters are not free.
        const square = moduleStats(box("structure", 8, 8));
        const sliver = moduleStats(box("structure", 32, 2));
        expect(sliver.capacity).toBeLessThan(square.capacity);
        expect(sliver.mass).toBeGreaterThan(square.mass);
    });

    it("buys thickness and toughness with reinforcement, and pays in mass", () => {
        const plain = moduleStats(box("structure", 10, 4));
        const armoured = moduleStats(box("structure", 10, 4, 4));

        expect(armoured.wallThickness).toBeCloseTo(4 * plain.wallThickness, 12);
        expect(armoured.hitPoints).toBeGreaterThan(plain.hitPoints);
        expect(armoured.mass).toBeGreaterThan(plain.mass);
        expect(armoured.capacity).toBeLessThan(plain.capacity);
    });

    it("rejects a module whose walls would meet in the middle", () => {
        expect(moduleProblem(box("structure", 10, 4, 200))).toMatch(/no interior/);
        expect(() => moduleStats(box("structure", 10, 4, 200))).toThrow(/no interior/);
    });

    it("rejects nonsensical dimensions and reinforcement", () => {
        expect(moduleProblem(box("structure", 0, 4))).toMatch(/positive/);
        expect(moduleProblem(box("structure", 10, -1))).toMatch(/positive/);
        expect(moduleProblem(box("structure", 10, 4, 0.5))).toMatch(/at least 1/);
        expect(moduleProblem(box("structure", 10, 4))).toBeNull();
    });
});

describe("engine scaling", () => {
    /** The same engine, with its bell forced so only the exit area differs. */
    const engine = (length: number, width: number, nozzle = 0.5, barrels?: number): ModuleSpec => ({
        ...box("engine", length, width),
        nozzle,
        ...(barrels === undefined ? {} : { barrels }),
    });
    /** Its machinery's mass alone, priced on its throughput: its fittings less its bell's sheet. */
    const machinery = (spec: ModuleSpec): number => {
        const g = engineGeometry(spec);
        return moduleStats(spec).fittingMass - bellWallArea(g) * BELL_MASS_PER_AREA * (isPressureFed(g) ? PRESSURE_FED_BELL : 1);
    };

    it("takes the gas it has to throw from the exit area, so width is what buys it", () => {
        // Doubling the width doubles the exit area and so doubles what the engine
        // has to work with. What comes out of it is that times the bell's own
        // efficiency, which is why this is stated against the machinery mass —
        // the one figure priced on the throughput alone.
        // Twice the width in twice the bells, each a deck square.
        const narrow = moduleStats(engine(12, 3));
        const wide = moduleStats(engine(12, 6, 0.5, 2));
        const long = moduleStats(engine(24, 3));

        expect(wide.fittingMass).toBeCloseTo(2 * narrow.fittingMass, 6);
        expect(long.fittingMass).toBeCloseTo(narrow.fittingMass, 6);
    });

    it("has a square bell, no more than a deck across unless thick", () => {
        // Halving the width quarters the exit, and past a deck a single bell
        // grows no more.
        const small = moduleStats(engine(3, 1));
        const half = moduleStats(engine(3, 0.5));
        expect(half.fittingMass).toBeCloseTo(small.fittingMass / 4, 6);
        const wide = moduleStats(engine(24, 6));
        const deck = moduleStats(engine(24, 3));
        expect(wide.fittingMass).toBeCloseTo(deck.fittingMass, 6);
        expect(moduleStats({ ...engine(24, 6), thick: true }).fittingMass).toBeCloseTo(4 * deck.fittingMass, 6);
    });

    it("keeps a share of it set by the bell, from half at no bell to nearly all", () => {
        // The divergence correction, which is the whole of what a nozzle's length
        // is for: gas leaving a flared bell goes sideways. A bare throat throws
        // half of everything away; length recovers it, steeply at first.
        const none = moduleStats(engine(6, 2, 0));
        const some = moduleStats(engine(6, 2, 0.25));
        const most = moduleStats(engine(6, 2, 0.75));

        expect(none.thrust).toBeCloseTo(machinery(engine(6, 2, 0)) / ENGINE_MASS_PER_NEWTON / 2, 6);
        expect(some.thrust).toBeGreaterThan(none.thrust);
        expect(most.thrust).toBeGreaterThan(some.thrust);
        // Diminishing: the first quarter of bell is worth far more than the third.
        expect(some.thrust - none.thrust).toBeGreaterThan((most.thrust - some.thrust) * 2);
        expect(most.thrust).toBeLessThan(machinery(engine(6, 2, 0.75)) / ENGINE_MASS_PER_NEWTON);
    });

    it("lets a cluster of small bells do in a stub what one wide bell cannot", () => {
        // A narrow nozzle collimates in a fraction of the length, so dividing the
        // face is how a short engine gets a good bell. The same exit area either
        // way, and the same 1.2 m of bell, so this is expansion and not extra power.
        const one = moduleStats({ ...engine(4.8, 8, 0.15), thick: true });
        const four = moduleStats(engine(4.8, 8, 0.6, 4));
        const area = (8 / 4) ** 2 * 4;
        expect(machinery(engine(4.8, 8, 0.6, 4))).toBeCloseTo((machinery({ ...engine(4.8, 8, 0.15), thick: true }) * area) / 64, 6);
        expect(four.thrust / area).toBeGreaterThan((one.thrust / 64) * 1.2);
    });

    it("makes a long-belled engine the lighter and the more fragile one", () => {
        // A bell is sheet in the exhaust rather than a walled box, so trading
        // machinery for nozzle in the same 6 m takes mass off — and takes the hit
        // points with it.
        const stubby = moduleStats(engine(5.4, 2, 0.3));
        const belled = moduleStats(engine(1.2, 2, 2.4));
        expect(belled.mass).toBeLessThan(stubby.mass);
        expect(belled.hitPoints).toBeLessThan(stubby.hitPoints);
        expect(belled.capacity).toBeLessThan(stubby.capacity);
    });

    it("charges machinery mass for the thrust it produces", () => {
        const narrow = moduleStats(engine(6, 2));
        expect(narrow.fittingMass).toBeGreaterThan(0);
        expect(narrow.mass).toBeGreaterThan(narrow.structureMass);
    });

    it("refuses an engine with no block to burn in, and one whose nozzle is out of range", () => {
        expect(moduleProblem(engine(0.001, 2))).toMatch(/no interior/);
        expect(moduleProblem(engine(6, 2, 40))).toBeNull();
        expect(moduleProblem({ ...box("engine", 6, 2), nozzle: -0.1 })).toMatch(/at least 0 exit widths/);
        expect(moduleProblem({ ...box("engine", 6, 2), nozzle: Infinity })).toMatch(/at least 0 exit widths/);
        // On a kind that does not read it the value is dormant rather than wrong:
        // mutation keeps it against a refit back, and only the range applies.
        expect(moduleProblem({ ...box("structure", 6, 2), nozzle: 0.5 })).toBeNull();
        expect(moduleProblem({ ...box("structure", 6, 2), nozzle: -1 })).toMatch(/at least 0 exit widths/);
    });

    it("gives a structure module no thrust and no gun", () => {
        const stats = moduleStats(box("structure", 6, 2));
        expect(stats.thrust).toBe(0);
        expect(stats.gun).toBeNull();
        expect(stats.fittingMass).toBe(0);
    });
});

describe("hull mount scaling", () => {
    // The barrel hull guns had before they defaulted to fifty calibres.
    const short: Partial<ModuleSpec> = { barrelCalibres: 10 };
    const gun = (length: number, width: number, over: Partial<ModuleSpec> = {}): ModuleSpec => ({
        kind: "hullGun",
        x: 0,
        y: 0,
        angle: 0,
        length,
        width,
        ...over,
    });

    it("carries a far bigger bore than a turret of the same width", () => {
        // The whole of why the archetype exists. A turret's bore is small because
        // everything around it has to fit in a circle and then swing; a hull mount
        // swings nothing but the tube.
        const hull = moduleStats(gun(8, 4));
        const turret = moduleStats({ kind: "turret", x: 0, y: 0, length: 5, width: 4 });
        expect(hull.gun!.calibre).toBeGreaterThan(turret.gun!.calibre * 2);
        expect(hull.gun!.muzzleEnergy).toBeGreaterThan(turret.gun!.muzzleEnergy * 2);
    });

    it("takes its barrel length from the calibres it was given, out of the block", () => {
        // An 8x4 mount carries a 0.4 m bore.
        expect(moduleStats(gun(8, 4, { barrelCalibres: 5 })).gun!.barrelLength).toBeCloseTo(2, 9);
        expect(moduleStats(gun(8, 4, { barrelCalibres: 15 })).gun!.barrelLength).toBeCloseTo(6, 9);
        expect(hullMountGeometry(gun(8, 4, { barrelCalibres: 15 })).blockLength).toBeCloseTo(8, 9);
        // And length is muzzle energy, since that is what the charge works over.
        expect(moduleStats(gun(8, 4, { barrelCalibres: 15 })).gun!.muzzleEnergy).toBeCloseTo(
            moduleStats(gun(8, 4, { barrelCalibres: 5 })).gun!.muzzleEnergy * 3,
            6,
        );
    });

    it("takes a barrel longer than its block", () => {
        expect(moduleProblem(gun(2, 4, { barrelCalibres: 50 }))).toBeNull();
    });

    it("loads faster the deeper the block behind the barrel", () => {
        // The block is the loading gear, so giving length to it buys rounds per
        // minute the same way giving length to the barrel buys muzzle velocity.
        const deep = moduleStats(gun(8, 4)).gun!;
        const middling = moduleStats(gun(4, 4)).gun!;
        const stubby = moduleStats(gun(1, 4)).gun!;
        expect(deep.cycleTime).toBeLessThan(middling.cycleTime);
        expect(middling.cycleTime).toBeLessThan(stubby.cycleTime);
        // The bore and the barrel are unchanged throughout, so this is the block
        // and nothing else.
        expect(stubby.calibre).toBeCloseTo(deep.calibre, 9);
        expect(stubby.barrelLength).toBeCloseTo(deep.barrelLength, 9);
    });

    it("will not let a very large block fire faster than the floor allows", () => {
        // Rate of fire is the figure a search would run away with, so the part of
        // a cycle that machinery cannot shorten is the ceiling on what the knob is
        // worth: a block two hundred times as deep as the round asks for is still
        // under four times a turret's rate, not four hundred.
        const deep = moduleStats(gun(800, 4, { barrelCalibres: 2 })).gun!;
        const floor = CYCLE_TIME_PER_CALIBRE * deep.calibre * LOADING_FLOOR;
        expect(deep.cycleTime).toBeGreaterThan(floor);
        expect(deep.cycleTime).toBeLessThan(floor * 1.05);
    });

    it("loads faster when thick, since the block holds more loading gear", () => {
        const thin = moduleStats(gun(8, 6)).gun!;
        const thick = moduleStats(gun(8, 6, { thick: true })).gun!;
        expect(thick.cycleTime).toBeLessThan(thin.cycleTime * 0.7);
        expect(thick.calibre).toBeCloseTo(thin.calibre, 9);
        expect(thick.muzzleEnergy).toBeCloseTo(thin.muzzleEnergy, 3);
    });

    it("loads at a turret's rate for its bore when the block is what it expects", () => {
        // The reference depth: a square block, which is what the editor starts
        // one with. So the knob moves the rate either way from the turret law
        // rather than up or down from it.
        const mount = hullMountGeometry(gun(4, 4));
        const stats = moduleStats(gun(4, 4)).gun!;
        expect(mount.blockLength / stats.calibre).toBeCloseTo(LOADING_BLOCK_CALIBRES, 9);
        expect(stats.cycleTime).toBeCloseTo(CYCLE_TIME_PER_CALIBRE * stats.calibre, 9);
    });

    it("splits one bore between its tubes rather than adding tubes", () => {
        // A turret's rule: n tubes share the width one would have had, so asking
        // for more trades weight of shell for rate of fire rather than buying guns.
        const one = hullMountGeometry(gun(8, 4, short));
        const four = hullMountGeometry(gun(8, 4, { barrels: 4 }));
        expect(four.outletWidth).toBeCloseTo(one.outletWidth / 4, 9);

        // Barrels as long in metres, so the block is the same.
        const single = moduleStats(gun(8, 4, short)).gun!;
        const quad = moduleStats(gun(8, 4, { barrels: 4, barrelCalibres: 40 })).gun!;
        expect(quad.calibre).toBeCloseTo(single.calibre / 4, 9);
        expect(quad.barrelLength).toBeCloseTo(single.barrelLength, 9);
        expect(quad.cycleTime).toBeLessThan(single.cycleTime);
        // Less metal downrange per second for the same mount: splitting is a discount.
        const weightOfFire = (g: GunStats) => g.roundMass / g.cycleTime;
        expect(weightOfFire(quad)).toBeLessThan(weightOfFire(single));
        // The block loads all four, so thin tubes do not buy energy for free.
        const power = (g: GunStats) => g.muzzleEnergy / g.cycleTime;
        expect(power(quad)).toBeCloseTo(power(single), 6);
    });

    it("splits one optic's area between its lenses, so total power is unchanged", () => {
        const beam = (barrels: number) => ({ kind: "hullBeam", x: 0, y: 0, length: 8, width: 4, barrels }) as ModuleSpec;
        const one = hullMountGeometry(beam(1));
        const four = hullMountGeometry(beam(4));
        expect(four.outletWidth).toBeCloseTo(one.outletWidth / 2, 9);
        expect(moduleStats(beam(4)).gun!.beamPower * 4).toBeCloseTo(moduleStats(beam(1)).gun!.beamPower, 6);
    });

    it("spreads its outlets across the face as a turret spreads barrels", () => {
        // The face in `n + 1` gaps, one outboard of each end, so neighbours stand
        // apart; the row that swings in the opening is the spread plus a barrel.
        const one = hullMountGeometry(gun(8, 4, short));
        const three = hullMountGeometry(gun(8, 4, { barrels: 3, barrelCalibres: 30 }));
        expect(three.barrelLength).toBeCloseTo(one.barrelLength, 9);
        expect(one.outletSpacing).toBe(0);
        expect(three.outletSpacing).toBeCloseTo(1, 9);
        expect(moduleStats(gun(8, 4, { barrels: 3 })).gun!.barrelSpacing).toBeCloseTo(1, 9);
        expect(three.barrelWidth).toBeCloseTo(2 * three.outletSpacing + three.outletWidth, 9);
        expect(legacyHullTraverse(gun(8, 4, { barrels: 3, barrelCalibres: 30 }))).toBeLessThan(legacyHullTraverse(gun(8, 4, short)));
    });

    it("never lets neighbouring outlets touch, nor the row overhang the face", () => {
        for (const barrels of [1, 2, 4, 8, 20]) {
            for (const kind of ["hullGun", "hullBeam"] as const) {
                const geometry = hullMountGeometry(gun(8, 4, { barrels, kind }));
                expect(geometry.outletWidth).toBeGreaterThan(0);
                expect(geometry.barrelWidth).toBeLessThan(4);
                if (barrels > 1) {
                    expect(geometry.outletWidth).toBeLessThanOrEqual(HULL_BARREL_WIDTH_CAP * geometry.outletSpacing + 1e-9);
                }
            }
        }
    });

    it("reads an older file's arc as what its barrel left it in its own opening", () => {
        // Formats 1 to 3 derived the arc rather than setting it, and the three
        // things that moved it still do: a longer barrel sweeps further for the
        // same angle, a fatter one starts closer to the edge, and a wider mount is
        // a wider opening.
        const shortBarrel = legacyHullTraverse(gun(8, 4, { barrelCalibres: 5 }));
        const longBarrel = legacyHullTraverse(gun(8, 4, { barrelCalibres: 15 }));
        const row = legacyHullTraverse(gun(8, 4, { barrels: 3, barrelCalibres: 30 }));
        const wideMount = legacyHullTraverse(gun(8, 8, { barrelCalibres: 5 }));

        expect(longBarrel).toBeLessThan(shortBarrel);
        expect(row).toBeLessThan(legacyHullTraverse(gun(8, 4, short)));
        expect(wideMount).toBeGreaterThan(legacyHullTraverse(gun(8, 4, short)));

        // The corner of the swung barrel lands exactly on the edge of the opening.
        const geometry = hullMountGeometry(gun(8, 4, short));
        const arc = legacyHullTraverse(gun(8, 4, short));
        const reached = geometry.barrelLength * Math.sin(arc) + geometry.barrelWidth * 0.5 * Math.cos(arc);
        expect(reached).toBeCloseTo(2, 9);
    });

    it("swings the barrels alone, about the root they are trunnioned at", () => {
        // The block is welded into the ship and does not move, so what the drive
        // has to turn is a fraction of what a turret of the same mass turns.
        const stats = moduleStats(gun(8, 4, short));
        expect(stats.swingInertia).toBeGreaterThan(0);
        expect(stats.swingInertia).toBeLessThan(stats.inertia);
    });

    it("gives a beam a housing as deep as a turret's, out of a bank its length sizes", () => {
        // A shallower housing is better in every way, so there is no knob for it.
        const mount = hullMountGeometry({ kind: "hullBeam", x: 0, y: 0, length: 6, width: 4 });
        expect(mount.barrelLength).toBeCloseTo(mount.outletWidth * BEAM_EMITTER_APERTURES, 9);
        expect(mount.blockLength).toBeCloseTo(6, 9);
        // An old file's share is dormant on one, and changes nothing.
        expect(hullMountGeometry({ kind: "hullBeam", x: 0, y: 0, length: 6, width: 4, nozzle: 0.9 })).toEqual(mount);
    });

    it("stands each lens out on a stalk, and trains them about their middle", () => {
        const spec: ModuleSpec = { kind: "hullBeam", x: 0, y: 0, length: 6, width: 4, barrels: 3, traverse: 0.5 };
        const mount = hullMountGeometry(spec);
        const stalk = mount.barrelLength * BEAM_STALK_SHARE;
        expect(mount.reach).toBeCloseTo(mount.barrelLength + stalk, 9);
        expect(bodySpec(spec).length).toBeCloseTo(6 + mount.reach, 9);
        // From the block's face, out along the stalk to the lens's centre.
        expect(mount.trains - mount.pivot).toBeCloseTo(stalk + mount.barrelLength / 2, 9);
        expect(mount.muzzle).toBeCloseTo(mount.barrelLength / 2, 9);
        // A gun trains at the root of its barrels.
        const gun = hullMountGeometry({ kind: "hullGun", x: 0, y: 0, length: 4, width: 4 });
        expect(gun.trains).toBe(gun.pivot);
        expect(gun.reach).toBe(gun.barrelLength);
    });

    it("mounts a fixed beam's emitter straight onto its block, with no stalk", () => {
        const spec: ModuleSpec = { kind: "hullBeam", x: 0, y: 0, length: 6, width: 4 };
        const mount = hullMountGeometry(spec);
        expect(hullMountStep(spec)).toBe("fixed");
        expect(mount.reach).toBeCloseTo(mount.barrelLength, 9);
        expect(mount.trains - mount.pivot).toBeCloseTo(mount.barrelLength / 2, 9);
    });

    it("gives a deeper beam a better duty cycle, not only a longer burst", () => {
        // The point of the law: the bank grows with the block and the recovery
        // does not, so depth is average power on target rather than a longer shot
        // paid for by an exactly proportionally longer wait.
        const beam = (length: number) => moduleStats({ kind: "hullBeam", x: 0, y: 0, length, width: 4 }).gun!;
        const deep = beam(16);
        const shallow = beam(2);
        const duty = (g: GunStats) => g.beamOnTime / g.cycleTime;
        expect(duty(deep)).toBeGreaterThan(duty(shallow));
        // The optic is unchanged, so this is the block and nothing else.
        expect(deep.beamPower).toBeCloseTo(shallow.beamPower, 6);
        expect(deep.beamPower * duty(deep)).toBeGreaterThan(shallow.beamPower * duty(shallow));
    });

    it("holds a thick beam on longer, in proportion to its depth", () => {
        const thin = moduleStats({ kind: "hullBeam", x: 0, y: 0, length: 14, width: 6 }).gun!;
        const thick = moduleStats({ kind: "hullBeam", x: 0, y: 0, length: 14, width: 6, thick: true }).gun!;
        expect(thick.beamOnTime).toBeCloseTo(thin.beamOnTime * (6 / DECK_HEIGHT), 6);
        expect(thick.beamOnTime / thick.cycleTime).toBeGreaterThan(thin.beamOnTime / thin.cycleTime);
        expect(thick.beamPower).toBeCloseTo(thin.beamPower, 6);
    });

    it("takes the same time to recover however big the mount is, once its block is big enough", () => {
        // A time rather than a rate, because the bank and the plant that refills
        // it are the same machinery: the volume cancels and what is left is the
        // technology. It is what stops depth being free.
        const beam = (length: number, width: number) => moduleStats({ kind: "hullBeam", x: 0, y: 0, length, width }).gun!;
        const mid = beam(24, 8);
        const large = beam(48, 16);
        expect(mid.beamOnTime).toBeGreaterThanOrEqual(BEAM_COOLING_BURN);
        expect(large.beamPower).toBeGreaterThan(mid.beamPower * 3);
        expect(large.cycleTime - large.beamOnTime).toBeCloseTo(BEAM_RECHARGE_TIME, 9);
        expect(mid.cycleTime - mid.beamOnTime).toBeCloseTo(BEAM_RECHARGE_TIME, 9);
    });

    it("recovers slower from a block too small for its emitter", () => {
        // The same emitter on a shorter block: a smaller bank, burning for less,
        // with less to shed its heat into.
        const beam = (length: number) => moduleStats({ kind: "hullBeam", x: 0, y: 0, length, width: 6 }).gun!;
        const long = beam(12);
        const short = beam(3);
        expect(short.beamPower).toBeCloseTo(long.beamPower, 6);
        expect(short.beamOnTime).toBeLessThan(BEAM_COOLING_BURN);
        const recovery = short.cycleTime - short.beamOnTime;
        expect(recovery).toBeCloseTo((BEAM_RECHARGE_TIME * BEAM_COOLING_BURN) / short.beamOnTime, 9);
        expect(short.beamOnTime / short.cycleTime).toBeLessThan(long.beamOnTime / long.cycleTime);
    });

    it("held an older file's mount to 30° however small its barrel", () => {
        for (const spec of [
            { kind: "hullGun", x: 0, y: 0, length: 8, width: 20, barrelCalibres: 10 },
            { kind: "hullBeam", x: 0, y: 0, length: 2, width: 12 },
            { kind: "hullBeam", x: 0, y: 0, length: 6, width: 4 },
        ] as ModuleSpec[]) {
            expect(legacyHullTraverse(spec)).toBeCloseTo(Math.PI / 6, 9);
        }
    });

    it("refuses a barrel of no length or past the cap, even where it is dormant", () => {
        expect(moduleProblem(gun(8, 4, { barrelCalibres: 0 }))).toMatch(/more than 0/);
        expect(moduleProblem({ kind: "turret", x: 0, y: 0, length: 5, width: 4, barrelCalibres: MAX_BARREL_CALIBRES })).toBeNull();
        expect(moduleProblem({ kind: "turret", x: 0, y: 0, length: 5, width: 4, barrelCalibres: MAX_BARREL_CALIBRES + 1 })).toMatch(
            /at most/,
        );
        // A hull gun's share is dormant, kept against a refit to an engine.
        expect(moduleProblem(gun(8, 4, { nozzle: 0 }))).toBeNull();
        expect(moduleProblem({ kind: "beamTurret", x: 0, y: 0, length: 5, width: 4, barrelCalibres: 30 })).toBeNull();
    });
});

describe("the gear that trains a weapon", () => {
    const DEG = Math.PI / 180;
    const turret = (over: Partial<ModuleSpec> = {}): ModuleSpec => ({
        kind: "turret",
        x: 0,
        y: 0,
        length: 5,
        width: 4,
        barrels: 1,
        ...over,
    });
    const hullGun = (over: Partial<ModuleSpec> = {}): ModuleSpec => ({
        kind: "hullGun",
        x: 0,
        y: 0,
        length: 8,
        width: 4,
        barrels: 1,
        ...over,
    });

    it("is carried by every weapon, and by nothing else", () => {
        // A mount used to weigh its barrels and the machinery that loads them, as
        // though it were pointed by hand.
        expect(moduleStats(turret()).traverseMass).toBeGreaterThan(0);
        expect(moduleStats(hullGun({ traverse: 0.3 })).traverseMass).toBeGreaterThan(0);
        expect(moduleStats(box("structure", 6, 4)).traverseMass).toBe(0);
        expect(moduleStats(box("engine", 6, 4)).traverseMass).toBe(0);
    });

    it("weighs the same on a turret however far it is allowed to train", () => {
        // A ring goes all the way round whatever it is told to do with it, so a
        // limit on a turret is programming rather than a simpler machine.
        const free = moduleStats(turret());
        const held = moduleStats(turret({ traverse: 20 * DEG }));
        const fixed = moduleStats(turret({ traverse: 0 }));
        expect(held.mass).toBeCloseTo(free.mass, 9);
        expect(fixed.mass).toBeCloseTo(free.mass, 9);
        // Sized by what it has to move, which is the rest of the mount: the gear
        // does not pay for itself.
        expect(free.traverseMass).toBeCloseTo((free.mass - free.traverseMass) * TRAVERSE_GEAR_FRACTION, 6);
    });

    it("grows with the arc on a hull mount, from nothing at all when fixed", () => {
        // The bed is built for the arc it sweeps, so a hull weapon pays for having
        // one and for each radian of it, and a fixed gun is how a light hull carries
        // a heavy bore.
        const narrow = moduleStats(hullGun({ traverse: 0.2 }));
        const wide = moduleStats(hullGun({ traverse: 0.4 }));
        const fixed = moduleStats(hullGun());
        const share = (stats: typeof narrow): number => stats.traverseMass / (stats.fittingMass - stats.traverseMass);
        expect(share(narrow)).toBeCloseTo(HULL_GEAR_BASE + HULL_GEAR_PER_RADIAN * 0.2, 9);
        expect(share(wide) - share(narrow)).toBeCloseTo(HULL_GEAR_PER_RADIAN * 0.2, 9);
        expect(fixed.traverseMass).toBe(0);
        expect(fixed.mass).toBeLessThan(narrow.mass);
    });

    it("is the arc it is set to, none when unsaid, up to all the way round", () => {
        expect(mountTraverse(hullGun())).toBe(0);
        expect(mountTraverse(hullGun({ traverse: 1.2 }))).toBe(1.2);
        expect(mountTraverse(turret({ traverse: 4 * Math.PI }))).toBe(FULL_TRAVERSE);
        // A rail gun and a lance never train, whatever they say.
        expect(mountTraverse(hullGun({ kind: "railGun", traverse: 1 }))).toBe(0);
        // A beam on its stalks goes all the way round.
        expect(mountTraverse(hullGun({ kind: "hullBeam", traverse: 4 * Math.PI }))).toBe(FULL_TRAVERSE);
    });

    it("builds a hull weapon fixed, as a pillbox, on a platform or on stalks by its arc", () => {
        expect(hullMountStep(hullGun())).toBe("fixed");
        expect(hullMountStep(hullGun({ traverse: 0.1 }))).toBe("pillbox");
        expect(hullMountStep(hullGun({ traverse: PLATFORM_TRAVERSE - 0.01 }))).toBe("pillbox");
        expect(hullMountStep(hullGun({ traverse: PLATFORM_TRAVERSE }))).toBe("platform");
        // A beam's lenses are on stalks already, so it has no platform.
        expect(hullMountStep(hullGun({ kind: "hullBeam", traverse: Math.PI }))).toBe("stalk");
    });

    it("stands a pillbox's cap out of its block's face as far as its arc shows, with its barrels' roots inside", () => {
        const half = (traverse: number, over: Partial<ModuleSpec> = {}) =>
            hullMountGeometry(hullGun({ traverse, barrelCalibres: 60, ...over }));
        const a = 2; // half the width
        // As the arc shows, `sin` of it: a half circle at a right angle either way, flat at a few degrees.
        expect(half(0.5).cap).toBeCloseTo(a * Math.sin(0.5), 9);
        expect(half(PLATFORM_TRAVERSE - 1e-6).cap).toBeCloseTo(a, 5);
        // Never less than the least, so a pillbox is a step from fixed.
        expect(half(0.05).cap).toBeCloseTo(a * PILLBOX_CAP_LEAST, 9);
        // Squashed for a short barrel.
        const stub = half(1.2, { barrelCalibres: 5 });
        expect(stub.cap).toBeCloseTo(Math.max(stub.barrelLength * PILLBOX_CAP_SHARE, a * PILLBOX_CAP_LEAST), 9);
        // A row's outer root, swung all the way, still inside it.
        const row = half(0.5, { barrels: 3, barrelCalibres: 180 });
        const r = row.barrelWidth / 2;
        expect((r * Math.sin(0.5)) ** 2 / row.cap ** 2 + (r * Math.cos(0.5)) ** 2 / (a * a)).toBeLessThanOrEqual(1 + 1e-9);
        // Collides as a half ellipse: corners on it, from one side of the face to the other.
        const corners = row.capCorners;
        expect(corners.slice(0, 2)).toEqual([expect.closeTo(0, 9), -a]);
        for (let i = 0; i < corners.length; i += 2) expect((corners[i]! / row.cap) ** 2 + (corners[i + 1]! / a) ** 2).toBeCloseTo(1, 9);
        const spec = hullGun({ traverse: 0.5 });
        const mount = hullMountGeometry(spec);
        // Its barrels still train from the block's face, which is where the cap is centred.
        expect(mount.trains).toBe(mount.pivot);
        expect(mount.reach).toBeCloseTo(mount.barrelLength, 9);
    });

    it("stands a platform's turret just ahead of its block, and lets it round only until its barrels meet the block", () => {
        const spec = hullGun({ traverse: Math.PI });
        const mount = hullMountGeometry(spec);
        expect(mount.standoff).toBeCloseTo(spec.width / 2, 9);
        expect(mount.trains).toBeCloseTo(mount.pivot + mount.standoff, 9);
        expect(mount.reach).toBeCloseTo(mount.standoff + Math.max(mount.barrelLength, spec.width / 2), 9);
        // Its front as wide as the block, however short its barrels.
        expect(mount.platform).toBeCloseTo(spec.width / 2, 9);
        expect(mount.dome).toBeLessThan(mount.platform + 1e-9);
        // Its barrel reaches the block's front corner, 135° back, less what its width needs.
        expect(mount.barrelLength).toBeGreaterThan(Math.hypot(mount.standoff, spec.width / 2));
        const corner = Math.PI - Math.atan2(spec.width / 2, mount.standoff);
        expect(mount.blockArc).toBeLessThan(corner);
        expect(mount.blockArc).toBeGreaterThan(Math.PI / 2);
        expect(mountTraverse(spec)).toBe(mount.blockArc);
        // Asked for less, it trains less, and a wider row is stopped sooner.
        expect(mountTraverse(hullGun({ traverse: 1.7 }))).toBe(1.7);
        const one = hullMountGeometry(hullGun({ traverse: Math.PI, barrelCalibres: 20 }));
        const row = hullMountGeometry(hullGun({ traverse: Math.PI, barrels: 3, barrelCalibres: 60 }));
        expect(row.barrelLength).toBeCloseTo(one.barrelLength, 9);
        expect(row.blockArc).toBeLessThan(one.blockArc);
        // A barrel too short to reach back to the block goes all the way round.
        const stub = hullMountGeometry(hullGun({ traverse: Math.PI, barrelCalibres: 3 }));
        expect(stub.barrelLength).toBeLessThan(stub.standoff);
        expect(stub.blockArc).toBe(FULL_TRAVERSE);
        // And its platform is still as wide as the block, the module reaching out to take it in.
        expect(stub.platform).toBeCloseTo(stub.standoff, 9);
        expect(stub.reach).toBeCloseTo(stub.standoff * 2, 9);
    });

    it("gives a platform thinner walls than a pillbox", () => {
        const pillbox = moduleStats(hullGun({ traverse: PLATFORM_TRAVERSE - 0.01 }));
        const platform = moduleStats(hullGun({ traverse: PLATFORM_TRAVERSE }));
        expect(platform.wallThickness).toBeCloseTo(pillbox.wallThickness * PLATFORM_WALL_SHARE, 12);
        expect(platform.hitPoints).toBeLessThan(pillbox.hitPoints);
    });

    it("refuses a traverse below zero, and lets one lie dormant on what does not train", () => {
        expect(moduleProblem(box("structure", 6, 4, undefined))).toBeNull();
        // Dormant on a girder as a bell is on a gun mount: kept against a refit
        // back, read by nothing, and left out of what a save writes.
        expect(moduleProblem({ ...box("structure", 6, 4), traverse: 0.5 })).toBeNull();
        expect(moduleProblem(turret({ traverse: -0.1 }))).toMatch(/at least 0/);
    });
});

describe("core scaling", () => {
    it("charges its machinery by the floor it fills", () => {
        // Control machinery fills the compartment rather than lining its walls,
        // so twice the floor is twice the equipment.
        const small = moduleStats(box("core", 4, 4));
        const large = moduleStats(box("core", 8, 4));
        // Plus the generator and battery in its spare room, by volume.
        const plant = (interior: number): number => {
            const spare = interior - coreComputing(box("core", 4, 4), interior);
            const generator = Math.min(spare * CORE_GENERATOR_SHARE, CORE_GENERATOR_MAX_VOLUME);
            return generator * GENERATOR_MASS_PER_VOLUME + spare * CORE_BATTERY_SHARE * BATTERY_MASS_PER_VOLUME;
        };
        expect(small.fittingMass).toBeCloseTo(CORE_MASS_PER_AREA * small.capacity + plant(small.interior), 6);
        expect(large.fittingMass).toBeCloseTo(CORE_MASS_PER_AREA * large.capacity + plant(large.interior), 6);
        expect(large.fittingMass - plant(large.interior)).toBeGreaterThan((small.fittingMass - plant(small.interior)) * 1.9);
    });

    it("costs more than the same box of structure, and buys nothing else", () => {
        // What stops a ship carrying five of them is that each one is dead mass:
        // no thrust, no gun, and heavier than the hull it replaces.
        const hull = moduleStats(box("structure", 4, 4));
        const flown = moduleStats(box("core", 4, 4));
        expect(flown.mass).toBeGreaterThan(hull.mass);
        expect(flown.structureMass).toBeCloseTo(hull.structureMass, 9);
        expect(flown.thrust).toBe(0);
        expect(flown.gun).toBeNull();
    });

    it("cannot be shrunk to nothing: half a metre square is a working core", () => {
        // Every ship here is computer-flown, so the floor is a processor, its
        // power supply and an aerial — low enough that a fighter can carry one.
        const tiny = moduleStats(box("core", 0.2, 0.2));
        expect(tiny.fittingMass).toBe(CORE_MINIMUM_FITTING_MASS);
        // And it binds only below that: half a metre square is past it.
        const half = moduleStats(box("core", 0.5, 0.5));
        expect(half.fittingMass).toBeGreaterThan(CORE_MINIMUM_FITTING_MASS);
    });
});

describe("gun scaling", () => {
    it("widens or narrows its bore by what the mount says, slowing its load as it does", () => {
        const turret = (bore?: number) =>
            moduleStats({ kind: "turret", x: 0, y: 0, length: 5, width: 4, ...(bore === undefined ? {} : { bore }) }).gun!;
        expect(turret(2).calibre).toBeCloseTo(turret().calibre * 2, 12);
        expect(turret(2).roundMass).toBeGreaterThan(turret().roundMass * 7);
        expect(turret(2).cycleTime).toBeGreaterThan(turret().cycleTime);
        expect(turret(0.5).calibre).toBeCloseTo(turret().calibre * 0.5, 12);
        const hull = (bore?: number) =>
            moduleStats({ kind: "hullGun", x: 0, y: 0, angle: 0, length: 8, width: 4, ...(bore === undefined ? {} : { bore }) }).gun!;
        expect(hull(1.5).calibre).toBeCloseTo(hull().calibre * 1.5, 12);
        // Only so far, and not at all on a kind without a bore.
        expect(moduleProblem({ kind: "turret", x: 0, y: 0, length: 5, width: 4, bore: MAX_BORE + 1 })).toMatch(/bore/);
        expect(moduleProblem({ kind: "turret", x: 0, y: 0, length: 5, width: 4, bore: 0 })).toMatch(/bore/);
        expect(moduleStats({ kind: "beamTurret", x: 0, y: 0, length: 5, width: 4, bore: 2 }).gun!.calibre).toBe(
            moduleStats({ kind: "beamTurret", x: 0, y: 0, length: 5, width: 4 }).gun!.calibre,
        );
    });

    it("takes its bore from the mount width and its barrel from the bore", () => {
        const gun = gunStats(40, 8);
        expect(gun.calibre).toBeCloseTo(8 * CALIBRE_FRACTION, 12);
        expect(gun.barrelLength).toBeCloseTo(gun.calibre * BARREL_CALIBRES, 12);
    });

    it("runs its barrel out over the ship rather than holding it to the mount", () => {
        const cramped = gunStats(6, 8);
        expect(cramped.barrelLength).toBeCloseTo(cramped.calibre * BARREL_CALIBRES, 12);
        expect(cramped.barrelLength).toBeGreaterThan(6);
        expect(gunStats(6, 8, 1, 20).barrelLength).toBeCloseTo(cramped.calibre * 20, 12);
    });

    it("buys velocity with barrel length, less of it past fifty calibres", () => {
        const at = (calibres: number) => gunStats(12, 8, 1, calibres);
        expect(at(50).muzzleEnergy).toBeCloseTo(at(25).muzzleEnergy * 2, 3);
        expect(at(100).muzzleEnergy).toBeCloseTo(at(50).muzzleEnergy * (2 * Math.SQRT2 - 1), 3);
        expect(at(100).muzzleSpeed).toBeGreaterThan(at(75).muzzleSpeed);
        expect(at(100).muzzleEnergy - at(75).muzzleEnergy).toBeLessThan(at(75).muzzleEnergy - at(50).muzzleEnergy);
        // No kink where the two meet.
        const slope = (c: number) => (at(c + 0.01).muzzleEnergy - at(c - 0.01).muzzleEnergy) / 0.02;
        expect(slope(BARREL_CALIBRES) / slope(BARREL_CALIBRES - 1)).toBeCloseTo(1, 2);
        expect(at(100).roundMass).toBeCloseTo(at(25).roundMass, 12);
    });

    it("braces a barrel only past the length that holds itself up", () => {
        expect(gunStats(12, 8, 1, BARREL_CALIBRES).braceLength).toBe(0);
        const long = gunStats(12, 8, 1, 70);
        expect(long.braceLength).toBeCloseTo(20 * long.calibre, 12);
        expect(long.braceWidth).toBeCloseTo(BRACE_CALIBRES * long.calibre, 12);
    });

    it("makes each calibre past the brace point cost more steel than one before it", () => {
        const mass = (calibres: number) =>
            moduleStats({ kind: "turret", x: 0, y: 0, length: 12, width: 8, barrelCalibres: calibres }).fittingMass;
        const below = mass(50) - mass(40);
        const above = mass(70) - mass(60);
        expect(above).toBeGreaterThan(below * 1.5);
    });

    it("shares bracing between neighbouring barrels, so a row pays less a barrel", () => {
        const perBarrel = (n: number) => {
            const gun = gunStats(12, 8 * n, n, 80);
            return braceMass(gun) / n / (gun.braceLength * gun.braceWidth * gun.calibre);
        };
        expect(perBarrel(2)).toBeLessThan(perBarrel(1));
        expect(perBarrel(4)).toBeLessThan(perBarrel(2));
        expect(perBarrel(2) / perBarrel(1)).toBeCloseTo(0.75, 9);
    });

    it("holds muzzle velocity roughly constant once the barrel fits", () => {
        // Charge energy scales with bore volume and shell mass with the cube of
        // calibre, so a gun of any size built to the same calibre ratio arrives at
        // the same muzzle velocity — which is what real naval guns do, and it is
        // the reason a bigger gun is bought for weight of shell rather than speed.
        const small = gunStats(100, 4);
        const large = gunStats(100, 16);
        expect(large.muzzleSpeed).toBeCloseTo(small.muzzleSpeed, 6);
        expect(large.roundMass / small.roundMass).toBeCloseTo(64, 6);
    });

    it("trades rate of fire and handiness for weight of shell", () => {
        const light = gunStats(100, 4);
        const heavy = gunStats(100, 16);
        expect(heavy.muzzleEnergy).toBeGreaterThan(light.muzzleEnergy);
        expect(heavy.cycleTime).toBeGreaterThan(light.cycleTime);
    });

    it("more barrels fire quicker but are smaller", () => {
        const single = gunStats(100, 4, 1);
        const barrelCount = 8;
        const multi = gunStats(100, 4, barrelCount);
        expect(multi.calibre).toBeLessThan(single.calibre);
        expect(multi.cycleTime).toBeLessThan(single.cycleTime);
        expect(multi.cycleTime).toBeCloseTo(single.cycleTime / (barrelCount * barrelCount), 6);
        expect(multi.barrelLength).toBeLessThan(single.barrelLength);
        expect(multi.roundMass).toBeLessThan(single.roundMass);
        // As many calibres long, so as fast.
        expect(multi.muzzleSpeed).toBeCloseTo(single.muzzleSpeed, 6);
        expect(multi.muzzleEnergy).toBeLessThan(single.muzzleEnergy);
        expect(single.barrelSpacing).toBe(0);
        expect(multi.barrelSpacing).toBeGreaterThan(0);
    });

    it("spreads the barrels right across the mount face, with a gap at each end", () => {
        // n barrels make n + 1 equal gaps, so the outermost barrel sits one whole
        // gap in from the edge and the row is as wide as the mount can make it.
        for (const n of [2, 3, 8, 17]) {
            const gun = gunStats(12, 8, n);
            const span = (n - 1) * gun.barrelSpacing;
            const margin = (8 - span) / 2;
            expect(margin).toBeCloseTo(gun.barrelSpacing, 12);
            expect(span).toBeLessThan(8);
        }
    });

    it("cannot overhang the mount, however many barrels are asked for", () => {
        // The whole point of deriving the spacing from the face rather than from
        // the calibre: the row spans (n-1)/(n+1) of the face, which is under one
        // for every n, so no barrel count can push a barrel past the edge.
        for (const n of [2, 8, 50, 1000]) {
            const gun = gunStats(12, 8, n);
            const outerEdge = ((n - 1) * gun.barrelSpacing) / 2 + gun.calibre / 2;
            expect(outerEdge).toBeLessThan(8 / 2);
        }
    });

    it("measures the face across the smaller dimension, because a turret traverses", () => {
        // A mount wider than it is long presents its length to the row once it has
        // traversed ninety degrees, so the lesser of the two is what the row has to
        // fit inside.
        const wide = gunStats(3, 10, 8);
        expect((wide.barrelCount - 1) * wide.barrelSpacing).toBeLessThan(3);
        const normal = gunStats(12, 8, 8);
        expect(normal.barrelSpacing).toBeCloseTo(8 / 9, 12);
    });

    it("takes the bore from the dome, so a box is the same gun either way round", () => {
        const across = gunStats(4, 10, 2, 60);
        const along = gunStats(10, 4, 2, 60);
        expect(across.calibre).toBeCloseTo((4 * CALIBRE_FRACTION) / 2, 12);
        expect(across).toEqual(along);
    });

    it("fits its row of barrels, bracing and all, on its dome", () => {
        for (const barrels of [1, 2, 3, 4, 8]) {
            const gun = gunStats(3, 40, barrels, MAX_BARREL_CALIBRES);
            const row = (barrels - 1) * gun.barrelSpacing + BARREL_OUTER_CALIBRES * gun.calibre + 2 * gun.braceWidth;
            expect(row, `${barrels} barrels`).toBeLessThan(3);
        }
    });

    it("loads from the rest of its box, a square one at the turret law's rate", () => {
        const square = gunStats(4, 4);
        expect(square.cycleTime).toBe(CYCLE_TIME_PER_CALIBRE * square.calibre);
        const long = gunStats(8, 4);
        expect(long.calibre).toBe(square.calibre);
        expect(long.cycleTime).toBeCloseTo(square.cycleTime * (LOADING_FLOOR + (1 - LOADING_FLOOR) / 2), 12);
        // Twice as deep through the ship is as much gear as twice as long.
        expect(gunStats(4, 4, 1, BARREL_CALIBRES, 2).cycleTime).toBeCloseTo(long.cycleTime, 12);
    });

    it("leaves a single barrel unspaced", () => {
        // There is nothing to be spaced from, and reporting half a mount face as
        // the gap would be a lie the renderer could act on.
        expect(gunStats(12, 8, 1).barrelSpacing).toBe(0);
    });

    it("carries loading machinery for every barrel, sized by the round it moves", () => {
        const light = moduleStats(box("turret", 16, 4));
        const heavy = moduleStats(box("turret", 16, 16));
        // The training gear is neither, so it comes off before the split.
        const barrelSteel = (s: ReturnType<typeof moduleStats>) =>
            s.fittingMass - s.traverseMass - MECHANISM_MASS_PER_CALIBRE * s.gun!.calibre * s.gun!.barrelCount;

        expect(barrelSteel(light)).toBeGreaterThan(0);
        expect(barrelSteel(heavy)).toBeGreaterThan(0);
        // Linear in calibre, so a mount of four times the bore carries four times
        // the machinery — where its barrel steel, being a volume, is up sixty-four
        // fold. Machinery is what a light mount's mass is mostly made of.
        const machinery = (s: ReturnType<typeof moduleStats>) => s.fittingMass - s.traverseMass - barrelSteel(s);
        expect(machinery(heavy)).toBeCloseTo(4 * machinery(light), 6);
        expect(barrelSteel(light)).toBeLessThan(machinery(light));
    });

    it("sizes the loading machinery by the mount bore budget, not the barrel count", () => {
        // The consequence of a law linear in calibre, and exact rather than
        // approximate: splitting the bore across n barrels divides the calibre by
        // n, so n mechanisms come to the same total. It puts a floor under a
        // multi-barrel mount without making barrels cost anything — ROADMAP.md §12
        // records that as an open balance question, so pin it rather than let it
        // drift unnoticed.
        const mechanism = (barrels: number) => {
            const gun = gunStats(12, 8, barrels);
            return MECHANISM_MASS_PER_CALIBRE * gun.calibre * gun.barrelCount;
        };
        expect(mechanism(8)).toBeCloseTo(mechanism(1), 6);
        expect(mechanism(1)).toBeCloseTo(MECHANISM_MASS_PER_CALIBRE * 8 * CALIBRE_FRACTION, 6);

        // And the whole mount is still lighter for having more barrels, because
        // the tubes' steel falls away and nothing yet pushes back.
        const single = moduleStats({ kind: "turret", x: 0, y: 0, length: 12, width: 8, barrels: 1 });
        const multi = moduleStats({ kind: "turret", x: 0, y: 0, length: 12, width: 8, barrels: 8 });
        expect(multi.mass).toBeLessThan(single.mass);
        expect(multi.fittingMass).toBeGreaterThan(mechanism(8));
    });

    it("rejects a barrel count that is not a whole number of barrels", () => {
        const turret = (barrels: number): ModuleSpec => ({ kind: "turret", x: 0, y: 0, length: 12, width: 8, barrels });
        expect(moduleProblem(turret(0))).toMatch(/whole number/);
        expect(moduleProblem(turret(-2))).toMatch(/whole number/);
        expect(moduleProblem(turret(2.5))).toMatch(/whole number/);
        expect(moduleProblem(turret(3))).toBeNull();
    });

    it("carries the mass of the barrel on the mount", () => {
        const stats = moduleStats(box("turret", 12, 8));
        expect(stats.gun).not.toBeNull();
        expect(stats.fittingMass).toBeGreaterThan(0);
        expect(stats.mass).toBeGreaterThan(stats.structureMass);
    });
});

describe("beam mount scaling", () => {
    /**
     * A laser is not a gun with the shell removed. What it has instead is an
     * aperture, a power limit set by that aperture, and a bank of stored energy
     * that decides how long it can hold the trigger down — so these check a
     * different set of things from the projectile laws above, and deliberately
     * do not check the ones that no longer mean anything.
     */

    it("takes its aperture from the mount face, and its housing from the aperture", () => {
        const gun = beamGunStats(40, 8);
        expect(gun.calibre).toBeCloseTo(8 * BEAM_APERTURE_FRACTION, 12);
        // No barrel: a housing as deep as the optic is wide, rather than fifty
        // times. This is most of why a beam mount trains faster than a gun.
        expect(gun.barrelLength).toBeCloseTo(gun.calibre * BEAM_EMITTER_APERTURES, 12);
        expect(gun.barrelLength).toBeLessThan(gun.calibre * 2);
    });

    it("measures the aperture across the smaller face, because a turret traverses", () => {
        // A single disc has to fit the inscribed circle, the same argument that
        // sizes a gun's row of barrels.
        expect(beamGunStats(3, 10).calibre).toBeCloseTo(3 * BEAM_APERTURE_FRACTION, 12);
        expect(beamGunStats(10, 3).calibre).toBeCloseTo(3 * BEAM_APERTURE_FRACTION, 12);
    });

    it("never claims to fire a round", () => {
        const gun = beamGunStats(100, 4);
        expect(gun.type).toBe(GunType.Beam);
        expect(gun.roundMass).toBe(0);
        expect(gun.muzzleEnergy).toBe(0);
        // Negative muzzle speed is how a weapon says it arrives the instant it is
        // fired; `aimAt` reads it to know there is no lead to solve.
        expect(gun.muzzleSpeed).toBe(-1);
    });

    it("limits its power by what the optic can pass, so power goes as the area", () => {
        const gun = beamGunStats(40, 8);
        const area = Math.PI * 0.25 * gun.calibre * gun.calibre;
        expect(gun.beamPower).toBeCloseTo(OPTIC_INTENSITY_LIMIT * area, 6);
        // Twice the face is twice the aperture and therefore four times the power.
        expect(beamGunStats(40, 16).beamPower).toBeCloseTo(4 * gun.beamPower, 6);
    });

    it("holds the beam on for as long as the bank lasts", () => {
        const gun = beamGunStats(12, 6);
        const stored = BEAM_STORED_ENERGY_PER_VOLUME * 12 * 6 * DECK_HEIGHT;
        expect(gun.beamOnTime).toBeCloseTo(stored / gun.beamPower, 6);
        expect(gun.cycleTime).toBeCloseTo(gun.beamOnTime / BEAM_DUTY_CYCLE, 6);
    });

    it("buys power with the smaller face and endurance with the larger", () => {
        // The trade that makes a beam mount want a different shape from a gun,
        // where width buys weight of shell and length buys muzzle velocity. The
        // optic is sized by whichever dimension is smaller, so it is that one that
        // sets power, and the other only adds volume for the bank.
        const square = beamGunStats(6, 6);
        const stretched = beamGunStats(18, 6);
        const thickened = beamGunStats(18, 18);

        // Stretching the mount adds bank without touching the optic.
        expect(stretched.beamPower).toBe(square.beamPower);
        expect(stretched.beamOnTime).toBeCloseTo(3 * square.beamOnTime, 6);

        // Growing the smaller face adds optic, and the extra volume cannot keep
        // pace: power is up ninefold against three times the bank, so a third of
        // the dwell. A mount can be strong or persistent, not both.
        expect(thickened.beamPower).toBeCloseTo(9 * stretched.beamPower, 6);
        expect(thickened.beamOnTime).toBeCloseTo(stretched.beamOnTime / 3, 6);
    });

    it("makes dwell an aspect ratio rather than a size", () => {
        // So a mount cannot buy endurance by being huge — doubling both dimensions
        // doubles the optic's diameter, quadrupling power, against four times the
        // bank. Without this, the largest mount would simply be the best one.
        const small = beamGunStats(8, 4);
        const doubled = beamGunStats(16, 8);
        expect(doubled.beamOnTime).toBeCloseTo(small.beamOnTime, 9);
        expect(doubled.beamPower).toBeCloseTo(4 * small.beamPower, 6);
    });

    it("divides the optic between emitters rather than multiplying it", () => {
        // `n` emitters split the optic's *area*, so the mount's total output is
        // unchanged however it is divided — the same budget rule a gun's bore
        // follows. What splitting costs is focus, which nothing consumes yet.
        const single = beamGunStats(40, 8, 1);
        const n = 4;
        const multi = beamGunStats(40, 8, n);

        expect(multi.calibre).toBeCloseTo(single.calibre / Math.sqrt(n), 12);
        expect(multi.beamPower).toBeCloseTo(single.beamPower / n, 6);
        expect(n * multi.beamPower).toBeCloseTo(single.beamPower, 6);
        // Each sub-beam spreads faster, by the ratio of the apertures.
        expect(multi.calibre).toBeLessThan(single.calibre);
    });

    it("spreads the emitters right across the mount face, with a gap at each end", () => {
        for (const n of [2, 3, 8, 17]) {
            const gun = beamGunStats(12, 8, n);
            const span = (n - 1) * gun.barrelSpacing;
            const margin = (8 - span) / 2;
            expect(margin).toBeCloseTo(gun.barrelSpacing, 12);
            expect(span).toBeLessThan(8);
        }
    });

    it("leaves a single emitter unspaced", () => {
        expect(beamGunStats(12, 8, 1).barrelSpacing).toBe(0);
    });

    it("weighs its optic and its plant, and no barrel steel at all", () => {
        const stats = moduleStats(box("beamTurret", 12, 8));
        const gun = stats.gun!;
        const optic = OPTIC_AREAL_DENSITY * Math.PI * 0.25 * gun.calibre * gun.calibre;
        const head = BEAM_MASS_PER_WATT * gun.beamPower;
        // Less the ring that trains it, which every weapon carries and which is
        // about the mount rather than about what the mount fires.
        expect(stats.fittingMass - stats.traverseMass).toBeCloseTo(optic + head, 6);
        // The plant dominates: an optic is a disc, and the thing behind it is a
        // power station.
        expect(head).toBeGreaterThan(optic);
    });

    it("comes out lighter and quicker than the gun on the same footprint", () => {
        // The point of the archetype, and the one claim here that the simulation
        // acts on today. Nothing long is held out in front of the pivot, so the
        // rod term that makes a big gun sluggish is nearly absent.
        for (const [length, width] of [
            [6, 4],
            [12, 8],
            [20, 14],
        ] as const) {
            const beam = moduleStats(box("beamTurret", length, width));
            const gun = moduleStats(box("turret", length, width));
            const rate = (s: ReturnType<typeof moduleStats>) => traverseAccel(s.mass, s.inertia);

            expect(beam.mass, `${length}x${width}`).toBeLessThan(gun.mass);
            expect(rate(beam), `${length}x${width}`).toBeGreaterThan(rate(gun));
        }
    });
});

describe("traverse limits", () => {
    it("gives every mount the same top rate, from the drive's power over its torque", () => {
        expect(TRAVERSE_TOP_RATE).toBeCloseTo(TRAVERSE_POWER_PER_KG / TRAVERSE_TORQUE_PER_KG, 12);
    });

    it("times a swing as accelerating, perhaps cruising, then braking", () => {
        // Too short to reach the top rate: half the angle each way.
        expect(slewTime(1, 10, 2)).toBeCloseTo(2 * Math.sqrt(1 / 2), 12);
        // Long enough to cruise: the time at the top rate, plus a ramp at each end.
        expect(slewTime(10, 1, 2)).toBeCloseTo(10 / 1 + 1 / 2, 12);
        expect(slewTime(0, 1, 1)).toBe(0);
        expect(slewTime(1, 0, 1)).toBe(Infinity);
    });

    it("gives a heavier mount more torque but no more agility for its inertia", () => {
        const mass = 50_000;
        const inertia = 1e6;
        expect(traverseAccel(mass, inertia)).toBeGreaterThan(0);
        expect(traverseAccel(2 * mass, inertia)).toBeCloseTo(2 * traverseAccel(mass, inertia), 12);
        expect(traverseAccel(mass, 2 * inertia)).toBeCloseTo(traverseAccel(mass, inertia) / 2, 12);
    });

    it("counts a barrel as a rod from the pivot, not as part of the box", () => {
        // The box formula is blind to barrel length, and mass cancels out of
        // `traverseAccel` exactly — so under it alone a mount's agility depended
        // on nothing but its footprint, and lengthening the gun on a mount was
        // free. Two mounts of the same footprint, one with a barrel it can only
        // just fit and one with a barrel cut short by the mount being stubby:
        const long = moduleStats(box("turret", 12, 8));
        const boxOnly = ((long.mass - barrelMass(long)) * (12 * 12 + 8 * 8)) / 12;
        expect(long.inertia).toBeGreaterThan(boxOnly);

        // And a barrel sitting off the centreline adds its offset on top, so a row
        // of barrels is harder to swing than the same steel stacked at the centre.
        const row = moduleStats({ kind: "turret", x: 0, y: 0, length: 8, width: 6, barrels: 8 });
        const spacing = row.gun!.barrelSpacing;
        const each = barrelMass(row) / 8;
        const offsets = [];
        for (let i = 0; i < 8; i++) offsets.push((i - 3.5) * spacing);
        const lateral = offsets.reduce((sum, d) => sum + each * d * d, 0);
        expect(lateral).toBeGreaterThan(0);
        const rodSpin = (barrelMass(row) * row.gun!.barrelLength ** 2) / 3;
        expect(row.inertia).toBeCloseTo(((row.mass - barrelMass(row)) * (8 * 8 + 6 * 6)) / 12 + rodSpin + lateral, 6);
    });

    it("swings a turret's dome and barrels, not its base", () => {
        // The dome is the square the barrels sit across; the rest of a wide box,
        // and the traverse gear, stay put.
        const square = moduleStats({ kind: "turret", x: 0, y: 0, length: 6, width: 6 });
        const wide = moduleStats({ kind: "turret", x: 0, y: 0, length: 6, width: 18 });
        // A square one deck deep is all dome, so only the gear drops out.
        expect(square.swingInertia).toBeCloseTo(square.inertia - (square.traverseMass * (6 * 6 + 6 * 6)) / 12, 6);
        expect(wide.swingInertia / wide.inertia).toBeLessThan(0.5);
        const accel = (length: number, width: number) => {
            const spec: ModuleSpec = { kind: "turret", x: 0, y: 0, length, width };
            return mountAccel(spec, moduleStats(spec));
        };
        expect(accel(6, 18)).toBeGreaterThan(accel(6, 6));
    });

    it("trades a turret's rate of fire for its swing through its turning gear", () => {
        const at = (kind: "turret" | "beamTurret", turning?: number) => {
            const spec: ModuleSpec = { kind, x: 0, y: 0, length: 10, width: 10, ...(turning === undefined ? {} : { turning }) };
            const stats = moduleStats(spec);
            return { stats, accel: mountAccel(spec, stats) };
        };
        // The default is the drive a turret had before it could choose.
        const plain = at("turret");
        expect(plain.accel).toBeCloseTo(traverseAccel(plain.stats.mass, plain.stats.swingInertia), 9);
        expect(at("turret", TRAVERSE_GEAR_FRACTION).stats).toEqual(plain.stats);

        const geared = at("turret", 0.3);
        expect(geared.accel).toBeGreaterThan(2 * plain.accel);
        expect(geared.stats.mass).toBeGreaterThan(plain.stats.mass);
        expect(geared.stats.gun!.cycleTime).toBeGreaterThan(plain.stats.gun!.cycleTime);

        const beam = at("beamTurret");
        const gearedBeam = at("beamTurret", 0.3);
        expect(gearedBeam.accel).toBeGreaterThan(2 * beam.accel);
        expect(gearedBeam.stats.gun!.beamOnTime).toBeLessThan(beam.stats.gun!.beamOnTime);

        expect(moduleProblem({ kind: "turret", x: 0, y: 0, length: 4, width: 4, turning: 0 })).toMatch(/turning/);
        expect(moduleProblem({ kind: "turret", x: 0, y: 0, length: 4, width: 4, turning: MAX_TURNING + 0.1 })).toMatch(/turning/);
    });

    it("swings bracing as a rod out from the barrel's root, where it is", () => {
        const stats = moduleStats({ kind: "turret", x: 0, y: 0, length: 12, width: 8, barrelCalibres: 80 });
        const gun = stats.gun!;
        const brace = braceMass(gun);
        expect(brace).toBeGreaterThan(0);
        const tube = barrelMass(stats) - brace;
        const box = ((stats.mass - tube - brace) * (12 * 12 + 8 * 8)) / 12;
        expect(stats.inertia).toBeCloseTo(box + (tube * gun.barrelLength ** 2) / 3 + (brace * gun.braceLength ** 2) / 3, 6);
    });

    it("trains a hull gun's barrels no differently for a deeper block behind them", () => {
        const rate = (length: number) => {
            const spec: ModuleSpec = { kind: "hullGun", x: 0, y: 0, length, width: 4, barrelCalibres: 10 };
            return mountAccel(spec, moduleStats(spec));
        };
        expect(rate(16)).toBeCloseTo(rate(6), 9);
    });

    it("makes a small mount quicker than a capital one, without squaring the gap", () => {
        // A point-defence mount has to hold a bearing against its own ship's
        // manoeuvring; a capital turret may need a steady platform, but not
        // minutes to come round.
        const halfTurn = (size: number) => {
            const spec: ModuleSpec = { kind: "turret", x: 0, y: 0, length: size, width: size };
            return slewTime(Math.PI, TRAVERSE_TOP_RATE, mountAccel(spec, moduleStats(spec)));
        };
        expect(halfTurn(5)).toBeLessThan(10);
        expect(halfTurn(20) / halfTurn(5)).toBeGreaterThan(3);
        // Four times the size, about four times the time: not sixteen.
        expect(halfTurn(20) / halfTurn(5)).toBeLessThan(8);
    });
});

/** The barrel steel on a mount, kg: fittings less the loading machinery and the training gear. */
function barrelMass(stats: ReturnType<typeof moduleStats>): number {
    const gun = stats.gun!;
    return stats.fittingMass - stats.traverseMass - MECHANISM_MASS_PER_CALIBRE * gun.calibre * gun.barrelCount;
}

describe("refitModule", () => {
    const turret: ModuleSpec = { kind: "turret", x: 6, y: 2, angle: 0, length: 4, width: 3, barrels: 2 };

    it("keeps the box where it was", () => {
        for (const to of ["engine", "hullGun", "structure", "core"] as const) {
            const refitted = refitModule(turret, to);
            expect(refitted.kind).toBe(to);
            // The block, which a bell or barrel then reaches out of.
            expect(blockCentre(refitted).x).toBeCloseTo(6, 9);
            expect(blockCentre(refitted).y).toBeCloseTo(2, 9);
            expect([refitted.length, refitted.width]).toEqual([4, 3]);
        }
    });

    it("keeps the facing, so an engine made from a gun has its bell where the barrels were", () => {
        const engine = refitModule(turret, "engine");
        expect(engine.angle).toBe(0);
        // At the middle of its block, as the gun was.
        expect(engine.x).toBe(6);
        expect(refitModule(engine, "hullBeam")).toMatchObject({ x: 6, y: 2, angle: 0 });
    });

    it("comes back to where it started, with the fields the other kind ignored", () => {
        const engine: ModuleSpec = { kind: "engine", x: -5, y: 1, angle: 0.5, length: 4, width: 4, nozzle: 0.37 };
        const trip = refitModule(refitModule(refitModule(engine, "turret"), "structure"), "engine");
        expect(trip.angle).toBe(0.5);
        expect(trip.nozzle).toBe(0.37);
        expect(trip.x).toBeCloseTo(-5, 9);
        expect(trip.y).toBeCloseTo(1, 9);
    });

    it("adds a turn when asked, folded into a half turn either way", () => {
        const turned = refitModule({ ...turret, angle: Math.PI * 0.75 }, "engine", Math.PI / 2);
        expect(turned.angle).toBeCloseTo(-Math.PI * 0.75, 12);
    });
});
