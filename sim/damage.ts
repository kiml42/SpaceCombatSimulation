import type { Bodies } from "./bodies.js";
import type { ShipDesign } from "./blueprint.js";
import { Terminal, deflected, incidenceAngle, strike, type Strike } from "./ballistics.js";
import { HEIGHTS } from "./heights.js";
import { BOTH_LAYERS, HullPath, modulesAlong, OWN_LAYERS, type HullDesigns, type Hulls } from "./hull.js";
import type { SpatialGrid } from "./spatialGrid.js";
import { jointBetween, joints } from "./connectivity.js";
import { fixed } from "./fixed.js";
import { NOT_INSIDE, type ProjectileHits, type Projectiles } from "./projectiles.js";
import type { BeamHits, Beams } from "./beams.js";
import type { Rng } from "./rng.js";
import { RESTITUTION, type Contacts } from "./collision.js";
import { abs, atan2, cos, exp, floor, HALF_PI, max, min, PI, round as nearest, sin, sqrt } from "./math.js";
import { SCAR_BURN, SCAR_GOUGE, SCAR_PEPPER, SCAR_ROUND, SCAR_SHARE, Scars } from "./scars.js";
import { COMPLEXITY_WORK, EXPLOSIVE_YIELD, FUEL_DENSITY, FUEL_DRAG_COEFFICIENT, type ModuleSpec, type ModuleStats } from "./modules.js";

/** What a round did to the module it met, and where it skidded off to: filled in afresh for each, so walking a round allocates nothing. */
const STRIKE: Strike = { outcome: Terminal.Embed, residualSpeed: 0, energy: 0 };
const AWAY = { x: 0, y: 0 };

/**
 * What a hit does to the ship it landed on.
 *
 * Terminal ballistics decides what happens at each plate; this decides what
 * the ship makes of it. A round walks the modules along its path, each one
 * taking the energy its armour stopped, until the round embeds, skids off, or
 * comes out the far side. A beam pours its power into what it is burning
 * through.
 *
 * **Matter is conserved** (DESIGN.md §4). A module that has taken all it can
 * stops *working*, not existing: it keeps its mass, its place in the layout
 * and its ability to stop a shell, so wrecked structure is free armour and a
 * mission-killed ship is a drifting hulk rather than an easier target.
 */

/**
 * How much energy a module absorbs, per kilogram of its structure, before it
 * stops working — the energy of its own mass at about 45 m/s.
 *
 * The one number here that is a balance decision rather than a derivation, in
 * the same sense as `DE_MARRE_K`: the law decides how much energy gets *in*,
 * and this decides how much a module can take. ROADMAP.md §12 keeps it open.
 */
export const DAMAGE_ENERGY_PER_KG = 1000;

/**
 * How many times what breaks it a module takes in a single step to shatter:
 * blown apart, gone from its hull, its mass discarded and broken into debris
 * rather than kept as wreckage (`Ships.sever`). Any module, whatever its kind
 * or size.
 */
export const SHATTER = 3;

/** The most a module carries on inward from a crush, as a share of what it can take itself. */
const CRUSH_PASS = 1;

/**
 * The share of a module's dry mass damage has boiled or shredded off by the
 * time it stops working. It goes on shedding at the same rate past that.
 */
export const SHED_AT_BREAK = 0.1;

/**
 * The most of its dry mass a module can shed, however hard it is hit: a
 * module is never drawn any smaller, so it never loses more than half.
 */
export const SHED_FLOOR = 0.5;

/**
 * How much of a beam or a plume a module lets through once it has shed down to
 * its floor: from none when it breaks, rising as it sheds, to this. The rest it
 * goes on stopping until its welds are cut and it is gone.
 */
export const FLOOR_TRANSPARENCY = 0.5;

/**
 * The share more metal than it puts back that repairing a module takes: lost
 * as filings, spatter and offcuts, so nothing is ever rebuilt from exactly the
 * mass it was taken apart for.
 */
export const REPAIR_WASTE = 0.1;

/**
 * The share of a module's metal lost taking it apart: what disassembly yields
 * is its mass less this, the rest gone as filings and slag.
 */
export const DISASSEMBLY_WASTE = 0.1;

/** Charge repairing a joule of damage takes, J. */
export const REPAIR_ENERGY_PER_JOULE = 10;

/**
 * The work undoing a joule of a module's damage takes, J: one, and its share
 * of the module's complexity, spread over the damage that breaks it.
 */
export function repairWork(stats: ModuleStats): number {
    const capacity = stats.hitPoints * DAMAGE_ENERGY_PER_KG;
    return capacity > 0 ? 1 + (stats.complexity * COMPLEXITY_WORK) / capacity : 1;
}

/** The share of its dry mass a module has shed, having absorbed `absorbed` of the `capacity` that breaks it. */
export function shedShare(absorbed: number, capacity: number): number {
    if (!(capacity > 0) || !(absorbed > 0)) return 0;
    return min(SHED_FLOOR, (SHED_AT_BREAK * absorbed) / capacity);
}

/**
 * How wide a hole a round makes, in calibres.
 *
 * A perforation is not a neat bore: the plate petals and spalls, and what is
 * left is a ragged hole rather larger than the round that made it. It matters
 * here because it is what decides how many rounds through the same seam it
 * takes to cut a weld — at one calibre apiece a gun would have to put thirty
 * shells through the same joint.
 */
const HOLE_CALIBRES = 3;

/**
 * What it takes to cut a square metre of weld with heat, joules: a beam or a
 * plume.
 *
 * Neither has the momentum to tear anything, so this is the whole of how a
 * beam can take a piece off a ship, and how a plume frees what it plays on: it
 * boils its way along a seam until there is no seam left. The figure is what
 * decides whether that is a few seconds of held fire or half a minute — a
 * dial, in §12 with the rest.
 */
export const SEAM_CUT_ENERGY_PER_AREA = 6.0e7;

/** What damage takes away from a module, beyond eventually stopping it. */
export enum DamageEffect {
    /** An engine's push. */
    Thrust = 0,
    /** How often a gun can fire. */
    FireRate = 1,
    /** Whether a core can still fly the ship and lay its guns. */
    Control = 2,
    /** Whether a claw, a pad or a port can still hold and pump. */
    Grip = 3,
    /** What a generator makes. */
    Generation = 4,
    /** How much a battery can hold. Charge past what is left is lost. */
    Storage = 5,
    /** How fast a battery can take charge in or give it out. */
    Discharge = 6,
    /** How well a robot bay refills its robots and sends them out. */
    Tending = 7,
    /** Whether a warhead's fuze can still set it off. */
    Fuze = 8,
    /** How straight a gun shoots: what is gone widens its scatter (`scatter.ts`). */
    Accuracy = 9,
}

/**
 * One thing damage does to a module.
 *
 * A module declares the list of these it is subject to, and each says how much
 * of that capability survives at a given integrity. Keeping them as a list
 * rather than as branches in the damage code is what lets a module grow more
 * failure modes — a jammed traverse, a broken barrel —
 * without the code that applies damage learning about any of them.
 */
export interface DamageResponse {
    readonly effect: DamageEffect;
    /** What fraction of the capability is left, given integrity 0 to 1. */
    readonly remaining: (integrity: number) => number;
}

/**
 * A capability that fails outright somewhat before its module is spent.
 *
 * An engine does not dwindle smoothly to nothing: its plumbing gives out while
 * there is still a good deal of engine left, and what remains is mass that
 * still stops shells. So the response fades to zero at `cutout` rather than at
 * zero integrity, and the module goes on absorbing damage below that.
 */
function fadesOutAt(cutout: number): (integrity: number) => number {
    return (integrity) => (integrity <= cutout ? 0 : (integrity - cutout) / (1 - cutout));
}

/** Integrity at which an engine quits, with a third of itself left. */
const THRUST_CUTOUT = 0.3;
/** Guns keep working longer: a gun is simpler than a rocket engine. */
const FIRE_RATE_CUTOUT = 0.15;
/**
 * Integrity at which a core stops flying the ship.
 *
 * The earliest of the three, because a control centre is the most delicate
 * thing aboard: computing, consoles and the aerials that join them are out
 * long before the compartment holding them has stopped being a compartment.
 */
const CONTROL_CUTOUT = 0.4;

/** A gun that throws rounds: it loads slower, and shoots less straight from the first dent. */
const GUN_RESPONSES: readonly DamageResponse[] = [
    { effect: DamageEffect.FireRate, remaining: fadesOutAt(FIRE_RATE_CUTOUT) },
    { effect: DamageEffect.Accuracy, remaining: fadesOutAt(0) },
];

/** Integrity at or below which a warhead's fuze is dead: a dud, though it can still cook off. */
export const DUD_INTEGRITY = 0.5;

/**
 * Integrity at or below which a module is **ragged**: torn open enough to
 * hook on whatever it is pushed against slowly (`Ships.weld`), and too broken
 * to carry command through. A ship commands a module only by a path from a
 * working core through modules that are not ragged, so a spine shot through
 * cuts off whatever lies beyond it, and a wreck hooked onto a ship brings
 * nothing it carries under that ship's command.
 */
export const RAGGED_INTEGRITY = 0.25;

export const DAMAGE_RESPONSES: Readonly<Record<ModuleSpec["kind"], readonly DamageResponse[]>> = {
    structure: [],
    // Takes no damage at all (`Damage.absorb`).
    kernel: [],
    rock: [],
    // Its fuel lines are held by the fuel store, which knows what it holds (`FEED_CUTOUT`).
    tank: [],
    // Its plant and cells go as a generator's and a battery's do.
    core: [
        { effect: DamageEffect.Control, remaining: fadesOutAt(CONTROL_CUTOUT) },
        { effect: DamageEffect.Generation, remaining: fadesOutAt(THRUST_CUTOUT) },
        { effect: DamageEffect.Storage, remaining: (integrity) => (integrity > 0 ? integrity : 0) },
        { effect: DamageEffect.Discharge, remaining: fadesOutAt(THRUST_CUTOUT) },
        // The companion's berth, where it has one.
        { effect: DamageEffect.Tending, remaining: fadesOutAt(THRUST_CUTOUT) },
    ],
    engine: [{ effect: DamageEffect.Thrust, remaining: fadesOutAt(THRUST_CUTOUT) }],
    turret: GUN_RESPONSES,
    beamTurret: [{ effect: DamageEffect.FireRate, remaining: fadesOutAt(FIRE_RATE_CUTOUT) }],
    // A hull mount is a gun by another route, so it stops shooting the same way.
    hullGun: GUN_RESPONSES,
    railGun: GUN_RESPONSES,
    hullBeam: [{ effect: DamageEffect.FireRate, remaining: fadesOutAt(FIRE_RATE_CUTOUT) }],
    plasmaLance: [{ effect: DamageEffect.FireRate, remaining: fadesOutAt(FIRE_RATE_CUTOUT) }],
    // Jaws and a pump are plumbing and machinery, and give out as an engine's do.
    claw: [{ effect: DamageEffect.Grip, remaining: fadesOutAt(THRUST_CUTOUT) }],
    // A pad's clamps and fuel line, the same.
    pad: [{ effect: DamageEffect.Grip, remaining: fadesOutAt(THRUST_CUTOUT) }],
    port: [{ effect: DamageEffect.Grip, remaining: fadesOutAt(THRUST_CUTOUT) }],
    // A slipway's cradle and feed lines, the same.
    slipway: [{ effect: DamageEffect.Grip, remaining: fadesOutAt(THRUST_CUTOUT) }],
    // A fighter bay's handling gear and fuel lines, the same.
    fighterBay: [{ effect: DamageEffect.Grip, remaining: fadesOutAt(THRUST_CUTOUT) }],
    hold: [],
    // Its fuze is what goes first; the charge goes off however broken it is (`cookOff`).
    warhead: [{ effect: DamageEffect.Fuze, remaining: fadesOutAt(DUD_INTEGRITY) }],
    // Racks and chargers are machinery too.
    robotBay: [{ effect: DamageEffect.Tending, remaining: fadesOutAt(THRUST_CUTOUT) }],
    // A plant gives out as an engine does.
    generator: [{ effect: DamageEffect.Generation, remaining: fadesOutAt(THRUST_CUTOUT) }],
    // Every cell broken is charge it no longer holds, and the wiring goes as the
    // plumbing does.
    battery: [
        { effect: DamageEffect.Storage, remaining: (integrity) => (integrity > 0 ? integrity : 0) },
        { effect: DamageEffect.Discharge, remaining: fadesOutAt(THRUST_CUTOUT) },
    ],
};

/** Each module's neighbours by built weld, seams left out, kept per design. */
const linkCache = new WeakMap<ShipDesign, readonly (readonly number[])[]>();

function commandLinks(design: ShipDesign): readonly (readonly number[])[] {
    const known = linkCache.get(design);
    if (known !== undefined) return known;
    const links: number[][] = design.modules.map(() => []);
    for (const joint of joints(design)) {
        if (joint.seam === true) continue;
        links[joint.a]!.push(joint.b);
        links[joint.b]!.push(joint.a);
    }
    linkCache.set(design, links);
    return links;
}

/** What settles a hull's shed mass. An object, not a callback, so a copied battle's calls reach its own copy. */
export interface ShedVisitor {
    settleShedOf(bodyIndex: number, kg: number): void;
}

/**
 * What every ship in the world has taken, by body index and module.
 *
 * Keyed by body rather than by ship because that is what a hit knows, and it
 * is what lets a wreck go on taking damage after its ship has been removed.
 *
 * `version` counts the edits to a body's damage, so that anything derived from
 * it — an engine layout, most of all — can be rebuilt when it changes and
 * left alone when it has not, without a callback or a dirty flag per consumer.
 */
export class Damage {
    private readonly absorbed: (Float64Array | null)[] = [];
    /**
     * Metres of weld cut away, by body and joint — what a round took out of a
     * weld by passing through it.
     *
     * Separate from what its modules have absorbed because it is a different
     * injury: damage to the metal at a weld's ends *weakens* it, and a hole
     * punched through the weld itself *removes* it.
     */
    private readonly cut: (Float64Array | null)[] = [];
    private readonly cutVersions: number[] = [];
    /** How many times each body's welds have been set up afresh, each cut in them starting over. */
    private readonly cutSetUps: number[] = [];
    /** Joules each module can take before it stops working. */
    private readonly capacity: (Float64Array | null)[] = [];
    private readonly kinds: (ModuleSpec["kind"][] | null)[] = [];
    private readonly versions: number[] = [];
    /** Each body's design, for working out what its cores still command. */
    private readonly designs: (ShipDesign | null)[] = [];
    /** Which modules a working core reaches, and the damage version that was worked out at. */
    private readonly commanded: (Uint8Array | null)[] = [];
    private readonly commandedAt: number[] = [];
    private readonly frontier: number[] = [];
    /** Bodies nothing can hurt, by body index. */
    private readonly protectedBody: boolean[] = [];
    /** Each module's structure and fittings, kg: what damage sheds a share of. */
    private readonly dry: (Float64Array | null)[] = [];
    /** Moment about the centre of mass per kilogram of each module, m². */
    private readonly spin: (Float64Array | null)[] = [];
    /** What damage has shed from each body, kg, and its moment of inertia, kg·m². */
    private readonly shed: number[] = [];
    private readonly shedSpin: number[] = [];
    /** Fittings each rebuilt module still lacks, kg (`Ships.tend`), and each body's total and its moment. */
    private readonly unbuilt: (Float64Array | null)[] = [];
    private readonly unbuiltTotal: number[] = [];
    private readonly unbuiltSpin: number[] = [];
    /** Shed since the body's mass was last settled, kg, and the bodies with any. */
    private readonly unsettled: number[] = [];
    private readonly unsettledBodies: number[] = [];
    /** Where the hits that mattered landed, for drawing only: no checksum reads it. */
    readonly scars = new Scars();
    /**
     * What each module hit this step has taken in it, by body and module, for
     * shattering one that took far more than breaks it (`Ships.sever`).
     */
    readonly stepBody: number[] = [];
    readonly stepModule: number[] = [];
    readonly stepJoules: number[] = [];
    /**
     * Where the blows on it landed and which way they drove, in the hull's frame
     * from its centre of mass: sums weighted by each blow's joules, and that
     * weight. Only blows that come from somewhere are counted: a round, a crush.
     */
    readonly stepX: number[] = [];
    readonly stepY: number[] = [];
    readonly stepDx: number[] = [];
    readonly stepDy: number[] = [];
    readonly stepStruck: number[] = [];
    stepCount = 0;

    /**
     * Give a body a damage record, sized from its design.
     *
     * `carried` is what each module has already taken, which is how a hull that
     * has come apart keeps its scars: a severed chunk is a new body with a
     * design of its own, and the modules on it are the same battered modules
     * they were a moment earlier.
     */
    register(
        bodyIndex: number,
        design: ShipDesign,
        carried?: readonly number[],
        welds?: readonly number[],
        unfitted?: readonly number[],
        scars?: readonly (Float64Array | null)[],
    ): void {
        const n = design.modules.length;
        const capacity = new Float64Array(n);
        const dry = new Float64Array(n);
        const spin = new Float64Array(n);
        const kinds: ModuleSpec["kind"][] = [];
        for (let i = 0; i < n; i++) {
            const module = design.modules[i]!;
            capacity[i] = module.stats.hitPoints * DAMAGE_ENERGY_PER_KG;
            dry[i] = module.stats.structureMass + module.stats.fittingMass;
            const { length, width } = module.spec;
            spin[i] = (length * length + width * width) / 12 + module.x * module.x + module.y * module.y;
            kinds.push(module.spec.kind);
        }
        const absorbed = new Float64Array(n);
        if (carried !== undefined) {
            for (let i = 0; i < n; i++) absorbed[i] = carried[i] ?? 0;
        }
        // What its scars had already shed was counted when they were made.
        let shed = 0;
        let shedSpin = 0;
        for (let i = 0; i < n; i++) {
            const kg = shedShare(absorbed[i]!, capacity[i]!) * dry[i]!;
            shed += kg;
            shedSpin += kg * spin[i]!;
        }
        const unbuilt = new Float64Array(n);
        let unbuiltTotal = 0;
        let unbuiltSpin = 0;
        if (unfitted !== undefined) {
            for (let i = 0; i < n; i++) {
                unbuilt[i] = unfitted[i] ?? 0;
                unbuiltTotal += unbuilt[i]!;
                unbuiltSpin += unbuilt[i]! * spin[i]!;
            }
        }
        this.unbuilt[bodyIndex] = unbuilt;
        this.unbuiltTotal[bodyIndex] = unbuiltTotal;
        this.unbuiltSpin[bodyIndex] = unbuiltSpin;
        this.dry[bodyIndex] = fixed(dry);
        this.spin[bodyIndex] = fixed(spin);
        this.shed[bodyIndex] = shed;
        this.shedSpin[bodyIndex] = shedSpin;
        this.unsettled[bodyIndex] = 0;
        this.absorbed[bodyIndex] = absorbed;
        const cut = new Float64Array(joints(design).length);
        if (welds !== undefined) {
            for (let i = 0; i < cut.length; i++) cut[i] = welds[i] ?? 0;
        }
        this.cut[bodyIndex] = cut;
        this.cutVersions[bodyIndex] = (this.cutVersions[bodyIndex] ?? 0) + 1;
        this.cutSetUps[bodyIndex] = (this.cutSetUps[bodyIndex] ?? 0) + 1;
        this.capacity[bodyIndex] = fixed(capacity);
        this.kinds[bodyIndex] = kinds;
        this.versions[bodyIndex] = (this.versions[bodyIndex] ?? 0) + 1;
        this.designs[bodyIndex] = design;
        this.commanded[bodyIndex] = null;
        this.scars.register(bodyIndex, design, scars);
    }

    /** Put energy into a module. Energy past what it can take is simply gone. */
    /**
     * Make a body one that nothing can hurt: no damage, and no weld cut.
     *
     * What it is for is an object a battle is *about* rather than one fighting
     * in it — a waypoint a race is run round, a station a mission is to defend.
     * The alternative, giving it enough armour to be impractical to destroy, is
     * the same thing said less honestly and with a number that will one day be
     * beaten.
     */
    protect(bodyIndex: number): void {
        this.protectedBody[bodyIndex] = true;
    }

    /** The kind of a body's module, or null if it has no such module. */
    kindAt(bodyIndex: number, module: number): ModuleSpec["kind"] | null {
        return this.kinds[bodyIndex]?.[module] ?? null;
    }

    isProtected(bodyIndex: number): boolean {
        return this.protectedBody[bodyIndex] === true;
    }

    absorb(bodyIndex: number, module: number, joules: number): void {
        if (this.protectedBody[bodyIndex] === true) return;
        // An asteroid's kernel outlasts everything thrown at it.
        if (this.kinds[bodyIndex]?.[module] === "kernel") return;
        const absorbed = this.absorbed[bodyIndex];
        if (absorbed === null || absorbed === undefined) return;
        if (module < 0 || module >= absorbed.length) return;
        if (!(joules > 0)) return;
        const capacity = this.capacity[bodyIndex]![module]!;
        const before = shedShare(absorbed[module]!, capacity);
        absorbed[module] += joules;
        this.takenThisStep(bodyIndex, module, joules);
        this.versions[bodyIndex] = (this.versions[bodyIndex] ?? 0) + 1;
        const kg = (shedShare(absorbed[module]!, capacity) - before) * this.dry[bodyIndex]![module]!;
        if (!(kg > 0)) return;
        this.shed[bodyIndex] = this.shed[bodyIndex]! + kg;
        this.shedSpin[bodyIndex] = this.shedSpin[bodyIndex]! + kg * this.spin[bodyIndex]![module]!;
        if (!(this.unsettled[bodyIndex]! > 0)) this.unsettledBodies.push(bodyIndex);
        this.unsettled[bodyIndex] = this.unsettled[bodyIndex]! + kg;
    }

    /** Add `joules` to what module `module` of body `bodyIndex` has taken this step. */
    private takenThisStep(bodyIndex: number, module: number, joules: number): void {
        const k = this.stepEntry(bodyIndex, module);
        this.stepJoules[k] = this.stepJoules[k]! + joules;
    }

    /** The step's account of module `module` of body `bodyIndex`, opened if it has none. */
    private stepEntry(bodyIndex: number, module: number): number {
        for (let k = 0; k < this.stepCount; k++) if (this.stepBody[k] === bodyIndex && this.stepModule[k] === module) return k;
        const k = this.stepCount++;
        this.stepBody[k] = bodyIndex;
        this.stepModule[k] = module;
        this.stepJoules[k] = 0;
        this.stepX[k] = 0;
        this.stepY[k] = 0;
        this.stepDx[k] = 0;
        this.stepDy[k] = 0;
        this.stepStruck[k] = 0;
        return k;
    }

    /**
     * Note that a blow of `joules` struck module `module` of body `bodyIndex`
     * at `(x, y)` driving along `(dx, dy)`, both in the hull's frame: for which
     * way a module it shatters is thrown.
     */
    struck(bodyIndex: number, module: number, x: number, y: number, dx: number, dy: number, joules: number): void {
        if (!(joules > 0)) return;
        const k = this.stepEntry(bodyIndex, module);
        this.stepX[k] = this.stepX[k]! + x * joules;
        this.stepY[k] = this.stepY[k]! + y * joules;
        this.stepDx[k] = this.stepDx[k]! + dx * joules;
        this.stepDy[k] = this.stepDy[k]! + dy * joules;
        this.stepStruck[k] = this.stepStruck[k]! + joules;
    }

    /** Start a new step's account of what each module has taken. */
    clearStep(): void {
        this.stepCount = 0;
    }

    /** Joules a module can take before it stops working, or 0 for one with no record. */
    capacityOf(bodyIndex: number, module: number): number {
        return this.capacity[bodyIndex]?.[module] ?? 0;
    }

    /** What damage has shed from a body, kg. */
    shedMass(bodyIndex: number): number {
        return this.shed[bodyIndex] ?? 0;
    }

    /** What that took off the body's moment of inertia, kg·m². */
    shedInertia(bodyIndex: number): number {
        return this.shedSpin[bodyIndex] ?? 0;
    }

    /**
     * The metal undoing `joules` of module `module`'s damage puts back, kg,
     * before waste: none for damage beyond what took it to its floor.
     */
    repairMetal(bodyIndex: number, module: number, joules: number): number {
        const absorbed = this.absorbed[bodyIndex];
        const capacity = this.capacity[bodyIndex];
        const dry = this.dry[bodyIndex];
        if (!absorbed || !capacity || !dry || !(joules > 0)) return 0;
        const a = absorbed[module] ?? 0;
        const cap = capacity[module] ?? 0;
        return (shedShare(a, cap) - shedShare(max(0, a - joules), cap)) * (dry[module] ?? 0);
    }

    /**
     * Undo up to `joules` of a module's damage, and say how much: what it had
     * shed comes back with it. Settling the hull's mass is the caller's, having
     * settled what was shed before.
     */
    repair(bodyIndex: number, module: number, joules: number): number {
        const absorbed = this.absorbed[bodyIndex];
        if (!absorbed || !(joules > 0)) return 0;
        const a = absorbed[module] ?? 0;
        const undone = joules < a ? joules : a;
        if (!(undone > 0)) return 0;
        const kg = this.repairMetal(bodyIndex, module, undone);
        absorbed[module] = a - undone;
        this.scars.mend(bodyIndex, module, a - undone);
        this.versions[bodyIndex] = (this.versions[bodyIndex] ?? 0) + 1;
        this.shed[bodyIndex] = this.shed[bodyIndex]! - kg;
        this.shedSpin[bodyIndex] = this.shedSpin[bodyIndex]! - kg * this.spin[bodyIndex]![module]!;
        return undone;
    }

    /** Fittings a rebuilt module still lacks, kg: until they are in, it does nothing. */
    unbuiltAt(bodyIndex: number, module: number): number {
        return this.unbuilt[bodyIndex]?.[module] ?? 0;
    }

    /** What every module of a body still lacks, kg, and its moment of inertia, kg·m². */
    unbuiltMass(bodyIndex: number): number {
        return this.unbuiltTotal[bodyIndex] ?? 0;
    }

    unbuiltInertia(bodyIndex: number): number {
        return this.unbuiltSpin[bodyIndex] ?? 0;
    }

    /** Take `kg` out of a module: fittings not yet put in, or what robots are taking apart. */
    unfit(bodyIndex: number, module: number, kg: number): void {
        const unbuilt = this.unbuilt[bodyIndex];
        if (!unbuilt || !(kg > 0)) return;
        // Out of work now, if it was working: a change to what the hull can do.
        if (unbuilt[module] === 0) this.versions[bodyIndex] = (this.versions[bodyIndex] ?? 0) + 1;
        unbuilt[module] = unbuilt[module]! + kg;
        this.unbuiltTotal[bodyIndex] = this.unbuiltTotal[bodyIndex]! + kg;
        this.unbuiltSpin[bodyIndex] = this.unbuiltSpin[bodyIndex]! + kg * this.spin[bodyIndex]![module]!;
    }

    /** Put up to `kg` of a module's fittings in, and say how much went. Settling the hull's mass is the caller's. */
    fit(bodyIndex: number, module: number, kg: number): number {
        const unbuilt = this.unbuilt[bodyIndex];
        if (!unbuilt || !(kg > 0)) return 0;
        const left = unbuilt[module] ?? 0;
        const put = kg < left ? kg : left;
        if (!(put > 0)) return 0;
        // To the last gram, so a module is finished rather than a rounding error short.
        unbuilt[module] = put < left ? left - put : 0;
        this.unbuiltTotal[bodyIndex] = this.unbuiltTotal[bodyIndex]! - put;
        this.unbuiltSpin[bodyIndex] = this.unbuiltSpin[bodyIndex]! - put * this.spin[bodyIndex]![module]!;
        // Working now, which is a change to what the hull can do.
        if (unbuilt[module] === 0) this.versions[bodyIndex] = (this.versions[bodyIndex] ?? 0) + 1;
        return put;
    }

    /** What damage has shed from one module, kg: the metal repairing it has to put back. */
    shedAt(bodyIndex: number, module: number): number {
        const absorbed = this.absorbed[bodyIndex];
        const capacity = this.capacity[bodyIndex];
        const dry = this.dry[bodyIndex];
        if (!absorbed || !capacity || !dry) return 0;
        return shedShare(absorbed[module] ?? 0, capacity[module] ?? 0) * (dry[module] ?? 0);
    }

    /** The same for one body alone, if it has shed anything since. */
    takeUnsettledAt(bodyIndex: number, visit: ShedVisitor): void {
        const kg = this.unsettled[bodyIndex] ?? 0;
        if (!(kg > 0)) return;
        this.unsettled[bodyIndex] = 0;
        visit.settleShedOf(bodyIndex, kg);
    }

    /**
     * Every body that has shed mass since this was last asked, with how much,
     * for its mass to be settled and what it lost counted; each is then settled.
     */
    takeUnsettled(visit: ShedVisitor): void {
        const bodies = this.unsettledBodies;
        for (let k = 0; k < bodies.length; k++) {
            const b = bodies[k]!;
            const kg = this.unsettled[b]!;
            this.unsettled[b] = 0;
            if (kg > 0) visit.settleShedOf(b, kg);
        }
        bodies.length = 0;
    }

    /** How much of a module is left, 1 untouched and 0 spent. */
    integrity(bodyIndex: number, module: number): number {
        const absorbed = this.absorbed[bodyIndex];
        const capacity = this.capacity[bodyIndex];
        if (!absorbed || !capacity) return 1;
        const limit = capacity[module];
        if (limit === undefined || !(limit > 0)) return 1;
        return max(0, 1 - absorbed[module]! / limit);
    }

    /**
     * Take a strip out of a weld: what a round removes by going through it.
     *
     * A weld with nothing left is not a weld, so this is how a gun can cut a
     * piece off a ship rather than merely loosening it — and it is a
     * width rather than an energy, because what matters is how much of the
     * section is still there. A round's is the width of its hole, or as much as
     * its energy could cut if that is less.
     */
    cutWeld(bodyIndex: number, joint: number, metres: number): void {
        if (this.protectedBody[bodyIndex] === true) return;
        const cut = this.cut[bodyIndex];
        if (!cut) return;
        if (joint < 0 || joint >= cut.length) return;
        if (!(metres > 0)) return;
        cut[joint] += metres;
        this.cutVersions[bodyIndex] = (this.cutVersions[bodyIndex] ?? 0) + 1;
    }

    /** How much of a weld's section is still there, 1 whole and 0 cut through. */
    weldIntegrity(bodyIndex: number, joint: number, width: number): number {
        const cut = this.cut[bodyIndex];
        if (!cut || !(width > 0)) return 1;
        const gone = cut[joint];
        if (gone === undefined) return 1;
        return max(0, 1 - gone / width);
    }

    /** Metres already cut out of a weld, for carrying scars across a sever. */
    cutAt(bodyIndex: number, joint: number): number {
        return this.cut[bodyIndex]?.[joint] ?? 0;
    }

    /** How many times this body's welds have been set up afresh: between two, a weld's cut only deepens. */
    cutSetUp(bodyIndex: number): number {
        return this.cutSetUps[bodyIndex] ?? 0;
    }

    /** How many times this body's welds have been cut into. */
    cutVersion(bodyIndex: number): number {
        return this.cutVersions[bodyIndex] ?? 0;
    }

    /** Joules one module has taken, which is what a weld holding it is up against. */
    absorbedAt(bodyIndex: number, module: number): number {
        const absorbed = this.absorbed[bodyIndex];
        if (!absorbed) return 0;
        return absorbed[module] ?? 0;
    }

    /** How much more a module can absorb before it is spent, joules. */
    capacityLeft(bodyIndex: number, module: number): number {
        const absorbed = this.absorbed[bodyIndex];
        const capacity = this.capacity[bodyIndex];
        if (!absorbed || !capacity) return 0;
        const limit = capacity[module];
        if (limit === undefined) return 0;
        return max(0, limit - absorbed[module]!);
    }

    /**
     * How much of a beam or a plume a module lets through, 0 to
     * `FLOOR_TRANSPARENCY`: none until it breaks, then more the more it has
     * shed, as it is holed.
     */
    transparency(bodyIndex: number, module: number): number {
        const absorbed = this.absorbed[bodyIndex];
        const capacity = this.capacity[bodyIndex];
        if (!absorbed || !capacity) return 0;
        const limit = capacity[module];
        if (limit === undefined || !(limit > 0)) return 0;
        const past = absorbed[module]! / limit - 1;
        if (!(past > 0)) return 0;
        // Shedding goes on past breaking at the same rate, until the floor.
        const toFloor = SHED_FLOOR / SHED_AT_BREAK - 1;
        return FLOOR_TRANSPARENCY * min(1, past / toFloor);
    }

    /** Whether a module has taken everything it can. */
    spent(bodyIndex: number, module: number): boolean {
        return this.integrity(bodyIndex, module) <= 0;
    }

    /**
     * How much of one capability a module still has, from its own responses.
     *
     * A module with no response for an effect keeps all of it: structure has
     * nothing to lose this way, and neither has a kind that has not been given a
     * failure mode yet.
     */
    remaining(bodyIndex: number, module: number, effect: DamageEffect): number {
        const kinds = this.kinds[bodyIndex];
        if (!kinds) return 1;
        const kind = kinds[module];
        if (kind === undefined) return 1;
        if (this.unbuilt[bodyIndex]![module]! > 0) return 0;
        const integrity = this.integrity(bodyIndex, module);
        let left = 1;
        for (const response of DAMAGE_RESPONSES[kind]) {
            if (response.effect === effect) left = min(left, response.remaining(integrity));
        }
        // A core is where command comes from, so it answers for itself.
        if (left > 0 && effect !== DamageEffect.Control && this.commandOf(bodyIndex)?.[module] === 0) return 0;
        return left;
    }

    /** Whether a module is torn open enough to hook, and to stop carrying command. */
    ragged(bodyIndex: number, module: number): boolean {
        return this.integrity(bodyIndex, module) <= RAGGED_INTEGRITY;
    }

    /**
     * Which modules a working core commands: those it reaches through built
     * welds without passing through a ragged module. Never across a seam.
     * Worked out again only when the body's damage has changed.
     */
    private commandOf(bodyIndex: number): Uint8Array | null {
        const version = this.versions[bodyIndex] ?? 0;
        const known = this.commanded[bodyIndex];
        if (known && this.commandedAt[bodyIndex] === version) return known;
        const design = this.designs[bodyIndex];
        if (!design) return null;
        const n = design.modules.length;
        const mask = known && known.length === n ? known.fill(0) : new Uint8Array(n);
        const frontier = this.frontier;
        frontier.length = 0;
        for (const core of design.cores) {
            if (this.integrity(bodyIndex, core) <= CONTROL_CUTOUT) continue;
            mask[core] = 1;
            frontier.push(core);
        }
        const links = commandLinks(design);
        while (frontier.length > 0) {
            const at = frontier.pop()!;
            if (design.modules[at]!.spec.kind !== "core" && this.ragged(bodyIndex, at)) continue;
            for (const next of links[at]!) {
                if (mask[next] === 1) continue;
                mask[next] = 1;
                frontier.push(next);
            }
        }
        this.commanded[bodyIndex] = mask;
        this.commandedAt[bodyIndex] = version;
        return mask;
    }

    /** How many times this body's damage has changed. */
    version(bodyIndex: number): number {
        return this.versions[bodyIndex] ?? 0;
    }

    /** What a body's modules have absorbed, for a checksum. Null if it has none. */
    absorbedOf(bodyIndex: number): Float64Array | null {
        return this.absorbed[bodyIndex] ?? null;
    }

    /** How many bodies have ever had a record, so a checksum knows where to stop. */
    get highWater(): number {
        return this.absorbed.length;
    }

    /** Whether a body has a damage record at all. */
    knows(bodyIndex: number): boolean {
        return this.absorbed[bodyIndex] !== undefined && this.absorbed[bodyIndex] !== null;
    }

    forget(bodyIndex: number): void {
        this.designs[bodyIndex] = null;
        this.commanded[bodyIndex] = null;
        this.protectedBody[bodyIndex] = false;
        this.cut[bodyIndex] = null;
        this.absorbed[bodyIndex] = null;
        this.capacity[bodyIndex] = null;
        this.kinds[bodyIndex] = null;
        this.dry[bodyIndex] = null;
        this.spin[bodyIndex] = null;
        this.shed[bodyIndex] = 0;
        this.shedSpin[bodyIndex] = 0;
        this.unsettled[bodyIndex] = 0;
        this.unbuilt[bodyIndex] = null;
        this.unbuiltTotal[bodyIndex] = 0;
        this.unbuiltSpin[bodyIndex] = 0;
        this.scars.forget(bodyIndex);
    }

    /**
     * Scar a module with a hit it has already absorbed `energy` of, from
     * `(ax, ay)` to `(bx, by)` along `(dx, dy)`, in the hull's frame.
     */
    scar(
        bodyIndex: number,
        module: number,
        kind: number,
        ax: number,
        ay: number,
        bx: number,
        by: number,
        dx: number,
        dy: number,
        energy: number,
        through = false,
    ): void {
        if (this.protectedBody[bodyIndex] === true || this.kinds[bodyIndex]?.[module] === "kernel") return;
        const absorbed = this.absorbed[bodyIndex]?.[module];
        const capacity = this.capacity[bodyIndex]?.[module];
        if (absorbed === undefined || capacity === undefined) return;
        this.scars.add(bodyIndex, module, kind, ax, ay, bx, by, dx, dy, energy, absorbed - energy, SCAR_SHARE * capacity, through);
    }

    /** Scratch a module it has already absorbed `energy` by, from (`x0`, `y0`) to (`x1`, `y1`) in the hull's frame, `torn` where it was torn at. */
    scratch(bodyIndex: number, module: number, x0: number, y0: number, x1: number, y1: number, torn: number, energy: number): void {
        const absorbed = this.absorbed[bodyIndex]?.[module];
        if (this.protectedBody[bodyIndex] === true || this.kinds[bodyIndex]?.[module] === "kernel" || absorbed === undefined) return;
        this.scars.scratch(bodyIndex, module, x0, y0, x1, y1, torn, energy, absorbed - energy);
    }

    /** The same as `scar`, for a hit at a point and along a direction in the world. */
    scarInWorld(
        bodies: Bodies,
        bodyIndex: number,
        module: number,
        kind: number,
        x: number,
        y: number,
        dx: number,
        dy: number,
        energy: number,
    ): void {
        const angle = bodies.angle[bodyIndex]!;
        const c = cos(angle);
        const s = sin(angle);
        const rx = x - bodies.x[bodyIndex]!;
        const ry = y - bodies.y[bodyIndex]!;
        const px = rx * c + ry * s;
        const py = -rx * s + ry * c;
        this.scar(bodyIndex, module, kind, px, py, px, py, dx * c + dy * s, -dx * s + dy * c, energy);
    }
}

/**
 * Something that can be hit hard enough to come apart: a hull, told about a
 * blow it has to answer structurally.
 *
 * Declared here rather than taken as a `Ships` so that spending a hit stays
 * ignorant of what a ship is — this pass knows bodies and modules, and what
 * the hull does about the shock is the hull's business.
 */
export interface Shocked {
    blow(bodyIndex: number, module: number, jx: number, jy: number, px: number, py: number): void;
}

/** Put an impulse through a body at a world-frame point. */
function shove(bodies: Bodies, body: number, jx: number, jy: number, px: number, py: number): void {
    const mass = bodies.mass[body]!;
    if (!(mass > 0)) return;
    bodies.vx[body] = bodies.vx[body]! + jx / mass;
    bodies.vy[body] = bodies.vy[body]! + jy / mass;
    const inertia = bodies.inertia[body]!;
    if (!(inertia > 0)) return;
    const rx = px - bodies.x[body]!;
    const ry = py - bodies.y[body]!;
    bodies.angularVel[body] = bodies.angularVel[body]! + (rx * jy - ry * jx) / inertia;
}

/**
 * Crush a hull inward from where something hit it, spending the energy the
 * collision lost.
 *
 * A collision is not a perforation and has no ballistics in it: nothing
 * arrives, nothing penetrates, and there is no residual to carry on with. Two
 * hulls meet and the energy that does not come back out as bounce goes into
 * folding metal, starting at the faces that met and working inward until it
 * runs out — which is why a ram crushes a nose in rather than putting a neat
 * hole through a ship.
 *
 * Each module takes what it can still absorb and passes the rest on to what
 * is behind it, but never more than it could take itself: past that it
 * crumples, as far as being shattered, and what it cannot pass on is spent
 * folding it. So a blow the front can hold reaches a little deeper, and one
 * far past it takes the front away and spares the rest of the ship.
 *
 * `(nx, ny)` points **into** the hull being crushed, world frame. Returns the
 * joules spent, short of `energy` by what no module could take or pass on.
 */
export function resolveCollision(
    design: ShipDesign,
    damage: Damage,
    bodies: Bodies,
    bodyIndex: number,
    path: HullPath,
    x: number,
    y: number,
    nx: number,
    ny: number,
    energy: number,
    /** The other hull's velocity across this one at the contact, world frame: the way a gouge runs. */
    slideX = 0,
    slideY = 0,
    /** A module the crush passes through untouched: a warhead whose blast this is. */
    skip = -1,
    /** Given, told what the crush still had as it left the hull: nothing if it ran out or met a kernel. */
    exit?: { left: number },
): number {
    if (!(energy > 0)) return 0;

    const angle = bodies.angle[bodyIndex]!;
    const c = cos(angle);
    const s = sin(angle);
    const rx = x - bodies.x[bodyIndex]!;
    const ry = y - bodies.y[bodyIndex]!;
    // The contact and the direction it drives in, in the ship's own frame.
    const px = rx * c + ry * s;
    const py = -rx * s + ry * c;
    const ux = nx * c + ny * s;
    const uy = -nx * s + ny * c;
    let gx = slideX * c + slideY * s;
    let gy = -slideX * s + slideY * c;
    const slide = sqrt(gx * gx + gy * gy);
    if (slide > 0) {
        gx /= slide;
        gy /= slide;
    } else {
        gx = -uy;
        gy = ux;
    }

    // From outside the hull, through the contact, and out the far side, so that
    // a module is entered by a face rather than from nowhere.
    const reach = design.radius * 2 + 1;
    modulesAlong(design, px - ux * reach, py - uy * reach, px + ux * reach, py + uy * reach, path);

    let left = energy;
    let spent = 0;
    let stopped = false;
    for (let k = 0; k < path.count && left > 0; k++) {
        // Only what lies at or beyond the contact: the crush goes inward, and the
        // metal the cast crossed on its way in is on the other side of the ship.
        if (path.exit[k]! <= reach) continue;
        const module = path.module[k]!;
        if (module === skip) continue;
        // A kernel takes nothing and is not crumpled: the crush stops at it.
        if (damage.kindAt(bodyIndex, module) === "kernel") {
            stopped = true;
            break;
        }
        const whole = damage.capacityOf(bodyIndex, module);
        // What it can still absorb, then what it cannot pass on, crumpling it, as
        // far as shattering it: no module carries more on inward than it could
        // take itself, so the front gives way and what is behind it is spared.
        let take = min(damage.capacityLeft(bodyIndex, module), left);
        const through = min(left - take, CRUSH_PASS * whole);
        take += min(left - take - through, max(0, SHATTER * whole - take));
        if (take > 0) {
            damage.absorb(bodyIndex, module, take);
            // Where the crush reached it: the contact, or its face if deeper in.
            const at = max(path.entry[k]!, reach) - reach;
            damage.scar(bodyIndex, module, SCAR_GOUGE, px + ux * at, py + uy * at, px + ux * at, py + uy * at, gx, gy, take);
            damage.struck(bodyIndex, module, px + ux * at, py + uy * at, ux, uy, take);
            spent += take;
        }
        left = through;
    }
    if (exit !== undefined) exit.left = stopped ? 0 : left;
    return spent;
}

/**
 * Where a round got to on a walk through a hull, and what it left with.
 *
 * Everything positional is in the hull's frame, along the line the round is
 * now on: the one it went in on, or a new one from the face it last skidded
 * off.
 */
export interface RoundOutcome {
    /** What the last plate it met did to it. */
    outcome: Terminal;
    /** The line it is now on: where it starts, and which way it runs. */
    ox: number;
    oy: number;
    ux: number;
    uy: number;
    /** How high that line starts, and how much it climbs a metre. */
    z: number;
    slope: number;
    /** Whether it skidded off a plate, and so is on a line of its own. */
    skidded: boolean;
    /** How far along the line it has got, metres. */
    along: number;
    /** The next crossing on the line it has yet to strike. */
    crossing: number;
    /** Speed it carries on at: zero when it embeds, its residual otherwise. */
    speed: number;
    /** Total energy the ship absorbed, which is what the walk was worth. */
    energy: number;
    /** How many modules it struck, the one it stopped in included. */
    crossed: number;
    /** The first module it struck, and where, or -1 for none. */
    first: number;
    firstX: number;
    firstY: number;
    /** Still inside the hull, having run out of time to get further. */
    inside: boolean;
    /** Seconds left over after it came out of the far side, or after it broke up. */
    time: number;
    /** Whether it broke up going into the module it went through (`fragmenting`), at `along`. */
    broke: boolean;
    /** When it broke up: how many pieces, how wide their cone either side, radians, and the module they start in. */
    pieces: number;
    cone: number;
    spare: number;
    /** What is left of it, kg: less than it struck with where it wore away (`erodes`). */
    mass: number;
    /**
     * Where it met a surface that can be seen, in the hull's frame: going into
     * the hull or up a step from thin to thick, or out of it or down a step.
     * A crossing from one module into another as thick is inside, and its
     * energy goes to the surface before it. For drawing only.
     */
    faces: number;
    faceX: Float64Array;
    faceY: Float64Array;
    /** The face's outward normal, going in; the way the round goes, coming out. */
    faceNx: Float64Array;
    faceNy: Float64Array;
    /** The way the round was going when it got there. */
    faceUx: Float64Array;
    faceUy: Float64Array;
    faceEnergy: Float64Array;
    /** 1 where it came out, 0 where it went in. */
    faceOut: Uint8Array;
}

/** Most surfaces one walk records: more than a round meets crossing any hull in a step. */
const MAX_FACES = 16;

export function roundOutcome(): RoundOutcome {
    return {
        outcome: Terminal.Perforate,
        ox: 0,
        oy: 0,
        ux: 0,
        uy: 0,
        z: NaN,
        slope: 0,
        skidded: false,
        along: 0,
        crossing: -1,
        speed: 0,
        energy: 0,
        crossed: 0,
        first: -1,
        firstX: 0,
        firstY: 0,
        inside: false,
        time: 0,
        broke: false,
        pieces: 0,
        cone: 0,
        spare: -1,
        mass: 0,
        faces: 0,
        faceX: new Float64Array(MAX_FACES),
        faceY: new Float64Array(MAX_FACES),
        faceNx: new Float64Array(MAX_FACES),
        faceNy: new Float64Array(MAX_FACES),
        faceUx: new Float64Array(MAX_FACES),
        faceUy: new Float64Array(MAX_FACES),
        faceEnergy: new Float64Array(MAX_FACES),
        faceOut: new Uint8Array(MAX_FACES),
    };
}

/** Record a surface the round met, or add `energy` to the last one where there is no room. */
function face(
    out: RoundOutcome,
    x: number,
    y: number,
    nx: number,
    ny: number,
    ux: number,
    uy: number,
    energy: number,
    outward: boolean,
): void {
    if (out.faces === MAX_FACES) {
        out.faceEnergy[MAX_FACES - 1] = out.faceEnergy[MAX_FACES - 1]! + energy;
        return;
    }
    const k = out.faces++;
    out.faceX[k] = x;
    out.faceY[k] = y;
    out.faceNx[k] = nx;
    out.faceNy[k] = ny;
    out.faceUx[k] = ux;
    out.faceUy[k] = uy;
    out.faceEnergy[k] = energy;
    out.faceOut[k] = outward ? 1 : 0;
}

/**
 * How far behind the start of a line a crossing may begin and still be the
 * one the round is arriving at, metres: float error on the impact point, and
 * nothing like the depth of a module.
 */
const ARRIVAL_SLACK = 1e-6;

/**
 * How many plates a round may skid off inside a hull in one walk before it is
 * let out where it is. A bound on a corner that would otherwise bat it back
 * and forth for no time at all.
 */
const MAX_SKIDS = 8;

/** Hulls a round may go on into within one step after coming out of one. */
const MAX_HULLS_PER_STEP = 4;

/**
 * Walk a round along a line through a hull for `time` seconds, spending it
 * plate by plate as it reaches each one.
 *
 * The line runs from `(ox, oy)` along `(ux, uy)`, in the hull's frame, and the
 * walk picks up `along` metres down it at `crossing`, or at the first crossing
 * that starts there when `crossing` is -1. It is cast from well outside the
 * ship rather than from its start: a segment beginning exactly on a face is
 * *inside* the module by no distance at all, which would report it entered by
 * no face and so met it square on, when the whole question is how oblique the
 * meeting was. A crossing that began behind the start is one the round is
 * already inside, and is not struck again.
 *
 * Each module takes the energy its armour stopped, which for a perforation is
 * the energy of a round arriving at the limit velocity and for an embedding is
 * everything the round had left. **Overpenetration is therefore cheap**: a
 * heavy round through a light hull leaves most of its energy on the far side,
 * which is the honest answer and the reason a shell has a fuse.
 */
function walkRound(
    design: ShipDesign,
    damage: Damage,
    bodyIndex: number,
    path: HullPath,
    ox: number,
    oy: number,
    ux: number,
    uy: number,
    along: number,
    crossing: number,
    mass: number,
    calibre: number,
    speed: number,
    time: number,
    out: RoundOutcome,
    layers = BOTH_LAYERS,
    skip = -1,
    bodyLayers = OWN_LAYERS,
    fuel?: HullDesigns,
    rng?: Rng,
    /** What scar it leaves (`SCAR_ROUND` or `SCAR_PEPPER`), or 0 for none: a walk only asked about leaves none. */
    scarKind = 0,
    /** Whether it breaks up going into a module it goes through, when big and fast enough, stopping there for the caller to throw on. */
    fragmenting = false,
    /** Whether, going through a module without breaking up, it wears a share away (`DEBRIS_ERODE`), as debris does. */
    erodes = false,
    /** A module its line starts inside and must not strike again: the one it broke up going into. */
    spare = -1,
    /** How high its line starts, or NaN where heights are not told (`HEIGHTS`), and how much it climbs a metre. */
    z = NaN,
    slope = 0,
): RoundOutcome {
    out.outcome = Terminal.Perforate;
    out.broke = false;
    out.mass = mass;
    out.skidded = false;
    out.energy = 0;
    out.crossed = 0;
    out.first = -1;
    out.inside = false;
    out.time = 0;
    out.faces = 0;

    const reach = design.radius * 2 + 1;
    let at = along;
    let carried = speed;
    let left = time;
    // The module a skid, or a break-up, left the round inside, which the new
    // line starts on a face of and must not strike again.
    let within = spare;
    let m = mass;
    for (let skid = 0; ; skid++) {
        out.ox = ox;
        out.oy = oy;
        out.ux = ux;
        out.uy = uy;
        out.speed = carried;
        out.z = z;
        out.slope = slope;
        modulesAlong(
            design,
            ox - ux * reach,
            oy - uy * reach,
            ox + ux * reach,
            oy + uy * reach,
            path,
            layers,
            skip,
            bodyLayers,
            fuel,
            bodyIndex,
            z - slope * reach,
            slope,
        );

        let k = crossing;
        if (k < 0) {
            k = 0;
            while (k < path.count && (path.entry[k]! - reach < -ARRIVAL_SLACK || path.module[k] === within)) {
                k++;
            }
        }
        let far = 0;
        for (let j = 0; j < path.count; j++) far = max(far, path.exit[j]! - reach);

        let skidded = false;
        for (; k < path.count; k++) {
            const entry = path.entry[k]! - reach;
            const gap = max(0, entry - at);
            if (gap > carried * left) {
                out.along = at + carried * left;
                out.crossing = k;
                out.inside = true;
                return out;
            }
            left -= gap / carried;
            at = max(at, entry);

            const module = path.module[k]!;
            // Through its top or bottom, it all but skims it; what is thrown off there goes back the way the round came.
            const skims = path.nz[k] !== 0;
            const nx = skims ? -ux : path.nx[k]!;
            const ny = skims ? -uy : path.ny[k]!;
            const incidence = skims ? HALF_PI - atan2(abs(slope), 1) : nx === 0 && ny === 0 ? 0 : incidenceAngle(ux, uy, nx, ny);
            const before = rng === undefined ? 1 : damage.integrity(bodyIndex, module);
            const arrived = carried;
            const hit = strike(m, calibre, carried, design.modules[module]!.stats.wallThickness, incidence, STRIKE);

            damage.absorb(bodyIndex, module, hit.energy);
            {
                // Coming straight from a module it was already in: a surface only where
                // the two stand at different heights, out of the thick one's side when
                // it steps down and into it when it steps up.
                const from = k > 0 && path.exit[k - 1]! - reach >= at - ARRIVAL_SLACK ? path.module[k - 1]! : -1;
                const thick = design.modules[module]!.weaponsLayer;
                if (from < 0 || design.modules[from]!.weaponsLayer !== thick) {
                    if (from >= 0 && !thick) face(out, ox + ux * at, oy + uy * at, ux, uy, ux, uy, hit.energy, true);
                    else face(out, ox + ux * at, oy + uy * at, nx, ny, ux, uy, hit.energy, false);
                } else if (out.faces > 0) {
                    out.faceEnergy[out.faces - 1] = out.faceEnergy[out.faces - 1]! + hit.energy;
                }
                // Out of the far side into open space, through the last module or a gap after it.
                if (hit.outcome === Terminal.Perforate) {
                    const end = path.exit[k]! - reach;
                    const next = k + 1 < path.count ? path.entry[k + 1]! - reach : Infinity;
                    if (next > end + ARRIVAL_SLACK) face(out, ox + ux * end, oy + uy * end, ux, uy, ux, uy, hit.energy, true);
                }
            }
            if (scarKind !== 0) {
                damage.struck(bodyIndex, module, ox + ux * at, oy + uy * at, ux, uy, hit.energy);
                const through = hit.outcome === Terminal.Perforate;
                const end = through ? path.exit[k]! - reach : at;
                damage.scar(
                    bodyIndex,
                    module,
                    scarKind,
                    ox + ux * at,
                    oy + uy * at,
                    ox + ux * end,
                    oy + uy * end,
                    ux,
                    uy,
                    hit.energy,
                    through,
                );
            }
            // A round that goes on from one module into the next has gone *through*
            // the weld between them, and taken its own width out of it. Enough
            // rounds along the same seam cut the piece free — a gun shearing a wing
            // off at the root rather than knocking it off.
            // No more than the energy it arrived with could cut, so a piece only drifting shears nothing.
            if (k > 0) {
                const joint = jointBetween(design, path.module[k - 1]!, module);
                const thickness = min(
                    design.modules[path.module[k - 1]!]!.stats.wallThickness,
                    design.modules[module]!.stats.wallThickness,
                );
                const most = thickness > 0 ? (0.5 * m * arrived * arrived) / (thickness * SEAM_CUT_ENERGY_PER_AREA) : Infinity;
                damage.cutWeld(bodyIndex, joint, min(calibre * HOLE_CALIBRES, most));
            }
            if (out.first < 0) {
                out.first = module;
                out.firstX = ox + ux * at;
                out.firstY = oy + uy * at;
            }
            out.energy += hit.energy;
            out.crossed++;
            out.outcome = hit.outcome;
            carried = hit.residualSpeed;
            // Through a face open to space: nothing already crossed ends where it begins.
            if (hit.outcome === Terminal.Perforate && rng !== undefined && fuel?.holed !== undefined) {
                let behind = -Infinity;
                for (let j = 0; j < k; j++) behind = max(behind, path.exit[j]!);
                if (behind < path.entry[k]! - ARRIVAL_SLACK) {
                    fuel.holed(bodyIndex, module, before, ox + ux * at, oy + uy * at, nx, ny, calibre, rng);
                }
            }
            if (hit.outcome === Terminal.Perforate)
                carried = throughFuel(fuel, damage, bodyIndex, module, path.exit[k]! - path.entry[k]!, m, calibre, carried, out);
            out.speed = carried;
            if (hit.outcome === Terminal.Perforate && carried > 0) {
                // Struck hard enough, it breaks up going in: the more of itself the plate took, and the faster
                // it struck, the more pieces, so long as each is big enough to count.
                const pieces = fragmenting ? debrisPieces(m, arrived, carried) : 0;
                if (pieces >= 2) {
                    out.broke = true;
                    out.pieces = pieces;
                    out.cone = debrisCone(arrived, carried);
                    out.spare = module;
                    out.mass = m;
                    out.along = at;
                    out.crossing = k + 1;
                    out.time = left;
                    return out;
                }
                // Too small or slow to break up, debris wears a share away instead, into what it went through.
                if (erodes) {
                    const worn = m * DEBRIS_ERODE;
                    const energy = 0.5 * worn * carried * carried;
                    damage.absorb(bodyIndex, module, energy);
                    out.energy += energy;
                    m -= worn;
                    out.mass = m;
                }
            }

            if (hit.outcome === Terminal.Embed) {
                out.along = at;
                out.speed = 0;
                return out;
            }
            if (hit.outcome === Terminal.Deflect) {
                out.along = at;
                if (skid === MAX_SKIDS) return out;
                // On along a new line from the face, the way the skid sent it.
                within = k > 0 && path.exit[k - 1]! - reach >= at - ARRIVAL_SLACK ? path.module[k - 1]! : -1;
                ox += ux * at;
                oy += uy * at;
                z += slope * at;
                // Off a top or a bottom it goes on the way it was, but climbing where it fell.
                if (skims) slope = -slope;
                else {
                    const away = deflected(ux, uy, nx, ny, AWAY);
                    ux = away.x;
                    uy = away.y;
                }
                at = 0;
                crossing = -1;
                out.skidded = true;
                skidded = true;
                break;
            }
        }
        if (skidded) continue;

        // Through whatever is left of the last module and out the far side.
        out.crossing = path.count;
        const gap = far - at;
        if (gap > carried * left) {
            out.along = at + carried * left;
            out.inside = true;
            return out;
        }
        out.along = max(at, far);
        out.time = gap > 0 ? left - gap / carried : left;
        return out;
    }
}

/**
 * What is left of a round's speed once it has driven through the fuel in a
 * module it has holed, `length` metres across.
 *
 * Drag in a liquid, `dv/dx = -k v²` with `k = ρ Cd A / 2m`, over the share of
 * the crossing that is fuel: a light, wide fragment is stopped short where a
 * heavy shell barely notices. What it loses goes into the tank, which is the
 * hammer a round in a full tank strikes it with.
 */
function throughFuel(
    fuel: HullDesigns | undefined,
    damage: Damage,
    bodyIndex: number,
    module: number,
    length: number,
    mass: number,
    calibre: number,
    speed: number,
    out: RoundOutcome,
): number {
    const depth = fuel?.fuelDepth?.(bodyIndex, module) ?? 0;
    if (!(depth > 0) || !(speed > 0) || !(mass > 0)) return speed;
    const k = (FUEL_DENSITY * FUEL_DRAG_COEFFICIENT * PI * 0.25 * calibre * calibre) / (2 * mass);
    const left = speed * exp(-k * length * depth);
    const lost = 0.5 * mass * (speed * speed - left * left);
    damage.absorb(bodyIndex, module, lost);
    out.energy += lost;
    return left;
}

/**
 * Walk a round all the way through the ship it just hit, as though it took no
 * time to cross.
 *
 * The round arrives at `(x, y)` travelling along `(dirX, dirY)`, both in world
 * coordinates, having been stopped at the face of the first module it met.
 * `Impacts.rounds` walks the same way a step at a time; this is the whole walk
 * at once, for asking what a round does to a hull.
 */
export function resolveRound(
    design: ShipDesign,
    damage: Damage,
    bodies: Bodies,
    bodyIndex: number,
    path: HullPath,
    x: number,
    y: number,
    dirX: number,
    dirY: number,
    mass: number,
    calibre: number,
    speed: number,
    out: RoundOutcome = roundOutcome(),
    fuel?: HullDesigns,
    rng?: Rng,
): RoundOutcome {
    const angle = bodies.angle[bodyIndex]!;
    const c = cos(angle);
    const s = sin(angle);
    const rx = x - bodies.x[bodyIndex]!;
    const ry = y - bodies.y[bodyIndex]!;
    return walkRound(
        design,
        damage,
        bodyIndex,
        path,
        rx * c + ry * s,
        -rx * s + ry * c,
        dirX * c + dirY * s,
        -dirX * s + dirY * c,
        0,
        -1,
        mass,
        calibre,
        speed,
        Infinity,
        out,
        BOTH_LAYERS,
        -1,
        OWN_LAYERS,
        fuel,
        rng,
    );
}

/**
 * One impact worth drawing: where it was, how hard, and what it happened *on*.
 *
 * The position is recorded twice, in the world and in the struck ship's own
 * frame, because a flash belongs to the hull it went off against: a ship doing
 * two hundred metres a second would otherwise leave its own hits behind. The
 * world position is what a flash falls back to when the ship it was on is no
 * longer there to carry it.
 */
/**
 * Who did the damage: one row per hit that landed, naming the hull that fired
 * and the hull that took it.
 *
 * The impact log next door records the same hits for a renderer to draw, and
 * deliberately does not say who fired: a flash looks the same whoever's gun it
 * came out of. Scoring a battle is the other question — a fitness function
 * that cannot tell a ship that did the shooting from one that happened to be
 * nearby is scoring the battle's luck — so it gets a store of its own rather
 * than a field on that one, and nothing fills it unless something asks.
 *
 * Filled and drained per step, like `ProjectileHits`: whatever is scoring
 * reads it after each step and keeps its own totals.
 */
export class Credit {
    /** Body that fired. */
    attacker = new Int32Array(64);
    /** Body that absorbed it. */
    victim = new Int32Array(64);
    /** Joules the victim took, as delivered — a module already spent takes it too. */
    energy = new Float64Array(64);
    /** The victim's module it landed on first, or -1. */
    module = new Int32Array(64);
    /** The attacker's module that did it, or -1: known for a collision, not for fire. */
    attackerModule = new Int32Array(64);
    /** The ship that did it, where known whatever has become of its body (wreckage, a spent ram), or -1 (`Ships.attackerOf`). */
    attackerShip = new Int32Array(64);
    count = 0;

    push(attacker: number, victim: number, energy: number, module = -1, attackerModule = -1, attackerShip = -1): void {
        if ((attacker < 0 && attackerShip < 0) || !(energy > 0)) return;
        if (this.count === this.attacker.length) this.grow();
        const i = this.count++;
        this.attacker[i] = attacker;
        this.victim[i] = victim;
        this.energy[i] = energy;
        this.module[i] = module;
        this.attackerModule[i] = attackerModule;
        this.attackerShip[i] = attackerShip;
    }

    clear(): void {
        this.count = 0;
    }

    private grow(): void {
        const size = this.attacker.length * 2;
        const attacker = new Int32Array(size);
        attacker.set(this.attacker);
        this.attacker = attacker;
        const victim = new Int32Array(size);
        victim.set(this.victim);
        this.victim = victim;
        const energy = new Float64Array(size);
        energy.set(this.energy);
        this.energy = energy;
        const module = new Int32Array(size);
        module.set(this.module);
        this.module = module;
        const attackerModule = new Int32Array(size);
        attackerModule.set(this.attackerModule);
        this.attackerModule = attackerModule;
        const attackerShip = new Int32Array(size);
        attackerShip.set(this.attackerShip);
        this.attackerShip = attackerShip;
    }
}

export class ImpactLog {
    /**
     * Whether something drains this, as a viewer's `capture` does. Until then
     * nothing will, and a battle empties it every step rather than let a
     * headless run hold every hit it ever saw.
     */
    watched = false;
    x = new Float64Array(64);
    y = new Float64Array(64);
    /** Body struck, or -1 for a hit on nothing in particular. */
    body = new Int32Array(64);
    /** For hulls meeting, the other body, which is struck too; -1 otherwise. */
    other = new Int32Array(64);
    /** The same point in that body's frame, so the flash rides it. */
    localX = new Float64Array(64);
    localY = new Float64Array(64);
    /** Energy the ship absorbed, joules. What decides how bright it reads. */
    energy = new Float64Array(64);
    /** One of the `IMPACT_` kinds. */
    kind = new Uint8Array(64);
    /** How fast it moves, m/s, for one that rides nothing: a burst goes on at its shell's velocity. */
    vx = new Float64Array(64);
    vy = new Float64Array(64);
    /** How fast it spreads, m/s: a burst's, as fast as its fastest fragment leaves. */
    growth = new Float64Array(64);
    /**
     * The way it points, a unit vector in the struck body's frame, or zero for
     * no way: a muzzle's, and the way a round was going where it met a surface.
     */
    dirX = new Float64Array(64);
    dirY = new Float64Array(64);
    /** The outward normal of the surface it met, in the same frame, or zero for none: what is thrown off leaves along it. */
    normalX = new Float64Array(64);
    normalY = new Float64Array(64);
    /** How fast it happened, m/s: two hulls' closing speed, which sets how fast what they break off leaves. */
    speed = new Float64Array(64);
    /** The struck body's angle and velocity as it happened, or zero for none: what it throws off leaves from these. */
    hullAngle = new Float64Array(64);
    hullVx = new Float64Array(64);
    hullVy = new Float64Array(64);
    count = 0;

    push(
        x: number,
        y: number,
        energy: number,
        kind: number,
        bodies?: Bodies,
        body = -1,
        vx = 0,
        vy = 0,
        growth = 0,
        dirX = 0,
        dirY = 0,
        normalX = 0,
        normalY = 0,
        speed = 0,
    ): void {
        if (this.count === this.x.length) this.grow();
        const i = this.count++;
        this.speed[i] = speed;
        this.growth[i] = growth;
        this.dirX[i] = dirX;
        this.dirY[i] = dirY;
        this.normalX[i] = normalX;
        this.normalY[i] = normalY;
        this.x[i] = x;
        this.y[i] = y;
        this.vx[i] = vx;
        this.vy[i] = vy;
        this.energy[i] = energy;
        this.kind[i] = kind;
        this.body[i] = body;
        this.other[i] = -1;
        this.localX[i] = 0;
        this.localY[i] = 0;
        this.hullAngle[i] = 0;
        this.hullVx[i] = 0;
        this.hullVy[i] = 0;
        if (bodies === undefined || body < 0) return;
        const angle = bodies.angle[body]!;
        this.hullAngle[i] = angle;
        this.hullVx[i] = bodies.vx[body]!;
        this.hullVy[i] = bodies.vy[body]!;
        const c = cos(angle);
        const sn = sin(angle);
        const dx = x - bodies.x[body]!;
        const dy = y - bodies.y[body]!;
        this.localX[i] = dx * c + dy * sn;
        this.localY[i] = -dx * sn + dy * c;
        this.dirX[i] = dirX * c + dirY * sn;
        this.dirY[i] = -dirX * sn + dirY * c;
        this.normalX[i] = normalX * c + normalY * sn;
        this.normalY[i] = -normalX * sn + normalY * c;
    }

    clear(): void {
        this.count = 0;
    }

    private grow(): void {
        const size = this.x.length * 2;
        const vx = new Float64Array(size);
        const vy = new Float64Array(size);
        vx.set(this.vx);
        vy.set(this.vy);
        this.vx = vx;
        this.vy = vy;
        const growth = new Float64Array(size);
        growth.set(this.growth);
        this.growth = growth;
        const dirX = new Float64Array(size);
        const dirY = new Float64Array(size);
        dirX.set(this.dirX);
        dirY.set(this.dirY);
        this.dirX = dirX;
        this.dirY = dirY;
        const normalX = new Float64Array(size);
        const normalY = new Float64Array(size);
        normalX.set(this.normalX);
        normalY.set(this.normalY);
        this.normalX = normalX;
        this.normalY = normalY;
        const speed = new Float64Array(size);
        speed.set(this.speed);
        this.speed = speed;
        for (const name of ["hullAngle", "hullVx", "hullVy"] as const) {
            const grown = new Float64Array(size);
            grown.set(this[name]);
            this[name] = grown;
        }
        const x = new Float64Array(size);
        const y = new Float64Array(size);
        const energy = new Float64Array(size);
        const kind = new Uint8Array(size);
        x.set(this.x);
        y.set(this.y);
        energy.set(this.energy);
        kind.set(this.kind);
        const body = new Int32Array(size);
        const other = new Int32Array(size);
        const localX = new Float64Array(size);
        const localY = new Float64Array(size);
        body.set(this.body);
        other.set(this.other);
        localX.set(this.localX);
        localY.set(this.localY);
        this.x = x;
        this.y = y;
        this.energy = energy;
        this.kind = kind;
        this.body = body;
        this.other = other;
        this.localX = localX;
        this.localY = localY;
    }
}

/** Kinds of impact, as the log records them. */
export const IMPACT_ROUND = 0;
export const IMPACT_BEAM = 1;

/**
 * The share of a beam's power that what it hits takes in, the rest reflected
 * or radiated back off a surface it has made glow. **A stop-gap until heat is
 * modelled**, which would decide how much a hull sheds.
 */
export const BEAM_ABSORBED_SHARE = 0.2;
/** Two hulls meeting. Drawn like a round's: a flash, not a glow. */
export const IMPACT_COLLISION = 2;
/** A shell bursting, in open space or not. */
export const IMPACT_BURST = 3;
/** A gun firing: logged at its muzzle, with the round's energy, rather than at anything hit. */
export const IMPACT_MUZZLE = 4;
/** A round coming out of a hull, or down a step from thick to thin, with what the plate it left took. */
export const IMPACT_EXIT = 5;
/**
 * An engine's plume burning another body, logged against the body burnt with
 * what it took in the step: for what is heard on that hull, not drawn, since
 * the flame already is.
 */
export const IMPACT_PLUME = 6;
/**
 * A module shattered: logged at its centre on the body it was blown out of,
 * with the energy of the blow that did it. For what is heard on that hull, not
 * drawn, since its debris already is.
 */
export const IMPACT_SHATTER = 7;
/**
 * A weld loaded hard by a blow that held, logged at the weld. Its `energy` is
 * not joules but the share of what would have torn the weld, from
 * `STRAIN_LEAST` to 1. Heard, not drawn.
 */
export const IMPACT_STRAIN = 8;

/**
 * Resolving a step's impacts: what each hit does, and a log of them to draw.
 *
 * Holds the scratch both halves need, so that resolving a fleet action's worth
 * of hits allocates nothing. Kept apart from `Ships` so that the damage model
 * can be driven — and tested — without one.
 */
export class Impacts {
    private readonly path = new HullPath();
    private readonly outcome = roundOutcome();
    /**
     * Whether rounds break up going through modules and debris wears away
     * (`debrisPieces`, `DEBRIS_ERODE`). Off only to follow one round whole.
     */
    fragmenting = true;
    /** The design each round inside a hull is walking, by round. */
    private readonly walking: (ShipDesign | null)[] = [];
    /** What `rounds` was given to fly a round on with, for the step in hand. */
    private designs: HullDesigns | undefined;
    private readonly flight: {
        dt: number;
        grid: SpatialGrid | undefined;
        hulls: Hulls | undefined;
        hits: ProjectileHits | undefined;
    } = { dt: Infinity, grid: undefined, hulls: undefined, hits: undefined };
    /** What decides whether a round leaves a hole in a tank, for the step in hand. */
    private rng: Rng | undefined;
    /** Hulls each round has met this step, stamped by step. */
    private chainStamp = new Int32Array(0);
    private chains = new Uint8Array(0);
    private stamp = 0;
    /** Impacts since the last time something drained this. Presentation only. */
    readonly log = new ImpactLog();

    /**
     * Spend every round that hit something this step, and carry on every round
     * already passing through a hull.
     *
     * **A round takes time to get through a hull.** It goes in at the speed it
     * arrived at, loses speed at each plate, and crosses a module in the time
     * that takes — so a round down the length of a capital ship is seen to go
     * down it, and the far end is hurt after the near end rather than at the
     * same instant. It is walked in the hull's frame, so it rides the hull while
     * it is inside, and comes out still flying the way it went in.
     *
     * A round is killed where it stops and put back into flight where it does
     * not: out the far side at what is left of its speed, and off a plate along
     * the direction the skid gave it.
     *
     * `dt` is the step, and a round that hit this step has only the part of it
     * after the hit to spend. Leave it out to walk every round the whole way at
     * once. Given `grid`, a round out of the far side flies on for the rest of
     * the step, and what it meets is added to `hits` and spent in turn — so a
     * hull moving the way it is going cannot catch it again, and a piece of
     * ship just behind the one it came out of is hit rather than skipped.
     */
    rounds(
        designs: HullDesigns,
        damage: Damage,
        bodies: Bodies,
        projectiles: Projectiles,
        hits: ProjectileHits,
        shocks?: Shocked,
        credit?: Credit,
        dt = Infinity,
        grid?: SpatialGrid,
        hulls?: Hulls,
        rng?: Rng,
    ): void {
        this.designs = designs;
        this.rng = rng;
        this.flight.dt = dt;
        this.flight.grid = grid;
        this.flight.hulls = hulls;
        this.flight.hits = hits;
        this.stamp++;
        if (this.chainStamp.length < projectiles.capacity) {
            this.chainStamp = new Int32Array(projectiles.capacity);
            this.chains = new Uint8Array(projectiles.capacity);
        }
        // Before this step's arrivals, which have only the rest of the step.
        if (projectiles.insideCount > 0) {
            for (let round = 0; round < projectiles.highWater; round++) {
                if (projectiles.alive[round] === 0 || projectiles.inside[round] === NOT_INSIDE) continue;
                const design = designs.designOf(projectiles.inside[round]!);
                // Cut down or gone since the last step. The line was in a frame that
                // no longer exists, so the round goes back into flight from where it
                // got to, and the cast finds whatever is left in its way — without
                // striking again the module it was already in.
                if (design === null || design !== this.walking[round]) {
                    projectiles.leave(round);
                    this.walking[round] = null;
                    continue;
                }
                this.walk(design, damage, bodies, projectiles, round, dt, shocks, credit);
            }
        }

        for (let i = 0; i < hits.count; i++) {
            const round = hits.projectile[i]!;
            const body = hits.body[i]!;
            const x = hits.x[i]!;
            const y = hits.y[i]!;
            const design = designs.designOf(body);

            // How it moves against the hull where it meets it, which is what it strikes with.
            hullVelocityAt(bodies, body, x, y, HULL_V);
            const vx = projectiles.vx[round]! - HULL_V.x;
            const vy = projectiles.vy[round]! - HULL_V.y;
            const speed = sqrt(vx * vx + vy * vy);
            // A round with no design to walk, or no speed left to walk it with, is
            // absorbed where it stopped: there is nothing else to spend it on.
            if (design === null || !(speed > 0)) {
                this.log.push(x, y, 0.5 * projectiles.mass[round]! * speed * speed, IMPACT_ROUND, bodies, body);
                const mass = projectiles.mass[round]!;
                shove(bodies, body, mass * projectiles.vx[round]!, mass * projectiles.vy[round]!, x, y);
                projectiles.kill(round);
                continue;
            }

            const angle = bodies.angle[body]!;
            const c = cos(angle);
            const s = sin(angle);
            const rx = x - bodies.x[body]!;
            const ry = y - bodies.y[body]!;
            const ux = vx / speed;
            const uy = vy / speed;
            projectiles.enter(
                round,
                body,
                rx * c + ry * s,
                -rx * s + ry * c,
                ux * c + uy * s,
                -ux * s + uy * c,
                projectiles.vz[round]! / speed,
            );
            this.walking[round] = design;
            const time = dt === Infinity ? dt : (1 - hits.t[i]!) * dt;
            this.walk(design, damage, bodies, projectiles, round, time, shocks, credit);
        }
    }

    /** Walk one round inside a hull on through it for `time` seconds. */
    private walk(
        design: ShipDesign,
        damage: Damage,
        bodies: Bodies,
        projectiles: Projectiles,
        round: number,
        time: number,
        shocks?: Shocked,
        credit?: Credit,
    ): void {
        const body = projectiles.inside[round]!;
        const mass = projectiles.mass[round]!;
        // It walks the hull at the speed it moves against it.
        hullVelocityAt(bodies, body, projectiles.x[round]!, projectiles.y[round]!, HULL_V);
        const hvx = HULL_V.x;
        const hvy = HULL_V.y;
        const wx = projectiles.vx[round]!;
        const wy = projectiles.vy[round]!;
        const vx = wx - hvx;
        const vy = wy - hvy;
        const speed = sqrt(vx * vx + vy * vy);
        const out = walkRound(
            design,
            damage,
            body,
            this.path,
            projectiles.lineX[round]!,
            projectiles.lineY[round]!,
            projectiles.lineUx[round]!,
            projectiles.lineUy[round]!,
            projectiles.along[round]!,
            projectiles.crossing[round]!,
            mass,
            projectiles.width[round]!,
            speed,
            time,
            this.outcome,
            projectiles.layers[round]!,
            body === projectiles.owner[round] ? projectiles.fromModule[round]! : -1,
            this.designs?.layersOf?.(body) ?? OWN_LAYERS,
            this.designs,
            this.rng,
            projectiles.fragment[round] === 1 ? SCAR_PEPPER : SCAR_ROUND,
            this.fragmenting,
            this.fragmenting && projectiles.broken[round] === 1,
            projectiles.spare[round]!,
            HEIGHTS.on ? projectiles.lineZ[round]! : NaN,
            projectiles.lineSlope[round]!,
        );
        projectiles.spare[round] = -1;
        if (HEIGHTS.on) {
            projectiles.z[round] = out.z + out.slope * out.along;
            projectiles.vz[round] = out.slope * out.speed;
        }

        const angle = bodies.angle[body]!;
        const c = cos(angle);
        const s = sin(angle);
        const bx = bodies.x[body]!;
        const by = bodies.y[body]!;
        // Where it has got to, back in the world.
        const lx = out.ox + out.ux * out.along;
        const ly = out.oy + out.uy * out.along;
        projectiles.x[round] = bx + lx * c - ly * s;
        projectiles.y[round] = by + lx * s + ly * c;

        if (out.first >= 0) {
            // It keeps going the way it was against the hull, unless it skidded, and moves with the hull besides.
            const dirX = out.skidded ? out.ux * c - out.uy * s : speed > 0 ? vx / speed : 0;
            const dirY = out.skidded ? out.ux * s + out.uy * c : speed > 0 ? vy / speed : 0;
            projectiles.vx[round] = hvx + dirX * out.speed;
            projectiles.vy[round] = hvy + dirY * out.speed;

            const px = bx + out.firstX * c - out.firstY * s;
            const py = by + out.firstX * s + out.firstY * c;
            // A flash at every surface it met that can be seen, with the way it was
            // going and the face's normal, so what is thrown off leaves the right way.
            for (let f = 0; f < out.faces; f++) {
                const fx = out.faceX[f]!;
                const fy = out.faceY[f]!;
                const ux = out.faceUx[f]!;
                const uy = out.faceUy[f]!;
                const nx = out.faceNx[f]!;
                const ny = out.faceNy[f]!;
                this.log.push(
                    bx + fx * c - fy * s,
                    by + fx * s + fy * c,
                    out.faceEnergy[f]!,
                    out.faceOut[f] === 1 ? IMPACT_EXIT : IMPACT_ROUND,
                    bodies,
                    body,
                    0,
                    0,
                    0,
                    ux * c - uy * s,
                    ux * s + uy * c,
                    nx * c - ny * s,
                    nx * s + ny * c,
                );
            }
            credit?.push(projectiles.owner[round]!, body, out.energy, out.first, -1, projectiles.ship[round]!);
            // The momentum the round lost is the momentum the ship gained, which is
            // a shove and — where it lands — a blow the hull has to hold together
            // under.
            // What wore away of it is spent at the hull's velocity, counted as a round's that expires;
            // the momentum it brought in beyond that is the ship's.
            const worn = mass - out.mass;
            projectiles.mass[round] = out.mass;
            projectiles.expiredPx += worn * hvx;
            projectiles.expiredPy += worn * hvy;
            const jx = mass * wx - out.mass * projectiles.vx[round]! - worn * hvx;
            const jy = mass * wy - out.mass * projectiles.vy[round]! - worn * hvy;
            shove(bodies, body, jx, jy, px, py);
            shocks?.blow(body, out.first, jx, jy, px, py);
        }

        if (out.broke) {
            this.walking[round] = null;
            projectiles.leave(round);
            this.breakUp(design, bodies, projectiles, round, body, hvx, hvy, out);
            return;
        }
        if (out.inside) {
            if (out.skidded) {
                projectiles.enter(round, body, out.ox, out.oy, out.ux, out.uy, out.slope);
                projectiles.lineZ[round] = out.z;
            }
            projectiles.along[round] = out.along;
            projectiles.crossing[round] = out.crossing;
            return;
        }
        this.walking[round] = null;
        if (out.speed <= 0) {
            // Stopped in the hull, it is moving with it: that momentum is the hull's too.
            shove(bodies, body, mass * projectiles.vx[round]!, mass * projectiles.vy[round]!, projectiles.x[round]!, projectiles.y[round]!);
            projectiles.kill(round);
            return;
        }
        projectiles.leave(round);
        if (projectiles.broken[round] === 1) projectiles.cleared[round] = body;
        this.flyOn(bodies, projectiles, round, body, out.time);
    }

    /**
     * Round `round`, broken up going into a module of body `b` moving at
     * (`hvx`, `hvy`) there (`debrisPieces`), is gone: what is left of it, its
     * mass shared between the pieces, goes on in a cone from that face
     * (`debrisCone`), through the module it broke on and into what is behind.
     * The hull takes the momentum the cone does not carry on. The pieces are
     * walked on through the hull from there, as the round was, and break up
     * again while big and fast enough.
     */
    private breakUp(
        design: ShipDesign,
        bodies: Bodies,
        projectiles: Projectiles,
        round: number,
        b: number,
        hvx: number,
        hvy: number,
        out: RoundOutcome,
    ): void {
        const mass = projectiles.mass[round]!;
        const x = projectiles.x[round]!;
        const y = projectiles.y[round]!;
        const speed = out.speed;
        const n = out.pieces;
        const half = out.cone;
        const each = mass / n;
        const width = projectiles.width[round]! / sqrt(n);
        const ttl = min(projectiles.ttl[round]!, DEBRIS_LIFE);
        // From the far face, in the hull's frame.
        const lx = out.ox + out.ux * out.along;
        const ly = out.oy + out.uy * out.along;
        const angle = bodies.angle[b]!;
        const ca = cos(angle);
        const sa = sin(angle);
        let px = 0;
        let py = 0;
        for (let k = 0; k < n; k++) {
            const t = this.rng === undefined ? 0.5 : this.rng.nextFloat();
            const turn = (-1 + (2 * (k + t)) / n) * half;
            const c = cos(turn);
            const s = sin(turn);
            const ux = out.ux * c - out.uy * s;
            const uy = out.ux * s + out.uy * c;
            const vx = hvx + (ux * ca - uy * sa) * speed;
            const vy = hvy + (ux * sa + uy * ca) * speed;
            const piece = projectiles.spawnRaw(
                x,
                y,
                vx,
                vy,
                width,
                ttl,
                each,
                projectiles.damage[round]! / n,
                projectiles.penetration[round]!,
                projectiles.owner[round]!,
                projectiles.kind[round]!,
                projectiles.fromModule[round]!,
                projectiles.layers[round]!,
            );
            projectiles.ship[piece] = projectiles.ship[round]!;
            projectiles.asFragment(
                piece,
                projectiles.launch[round]!,
                projectiles.rail[round]!,
                0,
                projectiles.z[round]!,
                out.slope * speed,
            );
            projectiles.broken[piece] = 1;
            projectiles.enter(piece, b, lx, ly, ux, uy, out.slope);
            projectiles.spare[piece] = out.spare;
            this.walking[piece] = design;
            px += each * vx;
            py += each * vy;
        }
        // What the cone does not carry on, the hull takes.
        shove(bodies, b, mass * projectiles.vx[round]! - px, mass * projectiles.vy[round]! - py, x, y);
        projectiles.kill(round);
    }

    /** Cast a round that came out of a hull on for the `time` left in the step. */
    private flyOn(bodies: Bodies, projectiles: Projectiles, round: number, left: number, time: number): void {
        const { dt, grid, hulls, hits } = this.flight;
        if (grid === undefined || hits === undefined || !(time > 0) || !(dt < Infinity)) return;
        // A bound on hulls met in one step, for a corner where two pieces of ship
        // could hand a round back and forth.
        if (this.chainStamp[round] !== this.stamp) {
            this.chainStamp[round] = this.stamp;
            this.chains[round] = 0;
        }
        if (this.chains[round]! >= MAX_HULLS_PER_STEP) return;
        this.chains[round]!++;
        projectiles.flyOn(round, left, max(0, 1 - time / dt), dt, bodies, grid, hits, hulls);
    }

    /**
     * Pour every beam's power, the share `BEAM_ABSORBED_SHARE` of it that is not
     * reflected or radiated away, into what it is burning through.
     *
     * A beam is not a round: there is no perforation law for it, and no residual
     * to carry deeper. It deposits `power · dt` into the module it reached —
     * which, because a spent module no longer stops a beam, walks inward through
     * a hull as it destroys it.
     */
    beams(damage: Damage, beams: Beams, hits: BeamHits, dt: number, bodies?: Bodies, designs?: HullDesigns, credit?: Credit): void {
        for (let i = 0; i < hits.count; i++) {
            const energy = beams.power[hits.beam[i]!]! * hits.share[i]! * BEAM_ABSORBED_SHARE * dt;
            damage.absorb(hits.body[i]!, hits.module[i]!, energy);
            if (bodies !== undefined) {
                const beam = hits.beam[i]!;
                const dx = hits.x[i]! - beams.startX[beam]!;
                const dy = hits.y[i]! - beams.startY[beam]!;
                const d = sqrt(dx * dx + dy * dy);
                if (d > 0)
                    damage.scarInWorld(bodies, hits.body[i]!, hits.module[i]!, SCAR_BURN, hits.x[i]!, hits.y[i]!, dx / d, dy / d, energy);
            }
            this.log.push(hits.x[i]!, hits.y[i]!, energy, IMPACT_BEAM, bodies, hits.body[i]!);
            credit?.push(beams.owner[hits.beam[i]!]!, hits.body[i]!, energy, hits.module[i]!);
            if (bodies !== undefined && designs !== undefined) {
                this.burnSeams(damage, designs, bodies, beams, hits, i, energy);
            }
        }
    }

    /**
     * Burn along every weld the beam is shining through.
     *
     * A beam bores inward: it is stopped only by matter it can still boil away,
     * so everything between where it entered the hull and where it is working
     * now is a tunnel it has already made. Every weld that tunnel crosses is a
     * seam the beam is passing through, and it goes on cutting all of them for
     * as long as the beam is held there — which is what lets a beam cut a ship
     * in half rather than merely hollow it out.
     *
     * This is the whole of how a beam can take a piece off a ship. It carries no
     * momentum, so nothing it does can *tear* anything (`Ships.sever`); what it
     * can do is leave nothing there to tear.
     */
    /**
     * Spend what every collision this step lost on the hulls that lost it.
     *
     * A bounce gives back only part of the closing speed (`RESTITUTION`); the
     * rest of the energy went into folding metal, and this is where it lands.
     * **Half to each hull**, which needs no rule about which is the harder: a
     * module's capacity already goes with its mass, so the same energy that
     * merely dents a capital ship destroys the fighter that flew into it.
     *
     * Call it with the contacts from this step's collision pass, before
     * severing: what a ram breaks off should be broken off a hull that has
     * already taken the ram's damage.
     */
    /** Log this step's shell bursts, each as bright as its charge's energy. */
    bursts(projectiles: Projectiles): void {
        for (let k = 0; k < projectiles.burstCount; k++) {
            const energy = projectiles.burstCharge[k]! * EXPLOSIVE_YIELD;
            const vx = projectiles.burstVx[k]!;
            const vy = projectiles.burstVy[k]!;
            const growth = projectiles.burstSpread[k]!;
            this.log.push(projectiles.burstX[k]!, projectiles.burstY[k]!, energy, IMPACT_BURST, undefined, -1, vx, vy, growth);
        }
    }

    /**
     * Given `credit`, each hull is credited with what it did to the other, so a
     * ram pays for what it breaks as well as costing what it takes.
     */
    collisions(designs: HullDesigns, damage: Damage, bodies: Bodies, contacts: Contacts, credit?: Credit): void {
        for (let k = 0; k < contacts.count; k++) {
            const impulse = contacts.impulse[k]!;
            if (!(impulse > 0)) continue;
            // The energy a collision loses, from what the solver already worked out:
            // the impulse is `(1 + e)` times the closing momentum, and what does not
            // come back out is `(1 - e)` of it.
            const energy = 0.5 * (1 - RESTITUTION) * contacts.closing[k]! * impulse;
            if (!(energy > 0)) continue;
            const half = energy * 0.5;
            const x = contacts.x[k]!;
            const y = contacts.y[k]!;
            const nx = contacts.nx[k]!;
            const ny = contacts.ny[k]!;

            // The normal runs from `a` towards `b`, so it points into `b` and the
            // other way into `a`.
            const a = contacts.a[k]!;
            const b = contacts.b[k]!;
            const ma = contacts.moduleA[k]!;
            const mb = contacts.moduleB[k]!;
            // How `b` is sliding across `a` at the contact, less its closing.
            const ax = x - bodies.x[a]!;
            const ay = y - bodies.y[a]!;
            const bx = x - bodies.x[b]!;
            const by = y - bodies.y[b]!;
            let sx = bodies.vx[b]! - bodies.angularVel[b]! * by - (bodies.vx[a]! - bodies.angularVel[a]! * ay);
            let sy = bodies.vy[b]! + bodies.angularVel[b]! * bx - (bodies.vy[a]! + bodies.angularVel[a]! * ax);
            const closing = sx * nx + sy * ny;
            sx -= closing * nx;
            sy -= closing * ny;
            const spentA = this.crush(designs, damage, bodies, a, x, y, -nx, -ny, half, sx, sy);
            const spentB = this.crush(designs, damage, bodies, b, x, y, nx, ny, half, -sx, -sy);
            if (spentA >= 0) {
                credit?.push(b, a, half, ma, mb);
                contacts.spareA[k] = half - spentA;
            }
            if (spentB >= 0) {
                credit?.push(a, b, half, mb, ma);
                contacts.spareB[k] = half - spentB;
            }
            // With how `b` slid across `a`, the normal between them and how fast they closed, for what breaks off.
            this.log.push(x, y, energy, IMPACT_COLLISION, bodies, a, 0, 0, 0, sx, sy, nx, ny, contacts.closing[k]!);
            this.log.other[this.log.count - 1] = b;
        }
    }

    private crush(
        designs: HullDesigns,
        damage: Damage,
        bodies: Bodies,
        body: number,
        x: number,
        y: number,
        nx: number,
        ny: number,
        energy: number,
        slideX: number,
        slideY: number,
    ): number {
        const design = designs.designOf(body);
        if (design === null) return -1;
        return resolveCollision(design, damage, bodies, body, this.path, x, y, nx, ny, energy, slideX, slideY);
    }

    private burnSeams(damage: Damage, designs: HullDesigns, bodies: Bodies, beams: Beams, hits: BeamHits, i: number, energy: number): void {
        const body = hits.body[i]!;
        const design = designs.designOf(body);
        if (design === null) return;
        const stopped = hits.module[i]!;
        if (stopped < 0) return;

        // The beam's line, in the hull's frame, where its modules live.
        const angle = bodies.angle[body]!;
        const c = cos(angle);
        const s = sin(angle);
        const beam = hits.beam[i]!;
        const sx = beams.startX[beam]! - bodies.x[body]!;
        const sy = beams.startY[beam]! - bodies.y[body]!;
        const ex = hits.x[i]! - bodies.x[body]!;
        const ey = hits.y[i]! - bodies.y[body]!;
        modulesAlong(
            design,
            sx * c + sy * s,
            -sx * s + sy * c,
            ex * c + ey * s,
            -ex * s + ey * c,
            this.path,
            beams.layers[beam]!,
            body === beams.owner[beam] ? beams.fromModule[beam]! : -1,
            designs.layersOf?.(body) ?? OWN_LAYERS,
            designs,
            body,
            HEIGHTS.on ? beams.startZ[beam]! : NaN,
            beams.slope[beam]!,
        );

        for (let k = 1; k < this.path.count; k++) {
            const from = this.path.module[k - 1]!;
            const into = this.path.module[k]!;
            const joint = jointBetween(design, from, into);
            if (joint >= 0) {
                // The seam's own thickness is what has to be boiled through, and it is
                // the thinner of the two walls meeting there — the same section the
                // weld is rated by.
                const thickness = min(design.modules[from]!.stats.wallThickness, design.modules[into]!.stats.wallThickness);
                if (thickness > 0) {
                    damage.cutWeld(body, joint, energy / (thickness * SEAM_CUT_ENERGY_PER_AREA));
                }
            }
            if (into === stopped) break;
        }
    }
}

/** The velocity of body `b`'s hull at world point (`x`, `y`): its own, and its spin's there. */
function hullVelocityAt(bodies: Bodies, b: number, x: number, y: number, out: { x: number; y: number }): void {
    const spin = bodies.angularVel[b]!;
    out.x = bodies.vx[b]! - spin * (y - bodies.y[b]!);
    out.y = bodies.vy[b]! + spin * (x - bodies.x[b]!);
}

const HULL_V = { x: 0, y: 0 };

/** The most pieces a round breaks up into at once, and the least each may weigh, kg: a round lighter than two goes on whole. */
export const DEBRIS_PIECES = 4;
export const DEBRIS_LEAST = 2;
/** The slowest a round strikes at and still breaks up, m/s: slower, it only dents or goes through whole. */
export const DEBRIS_BREAK_SPEED = 300;
/** Impact speed at which shock alone breaks a round as much as a plate taking all of it would, m/s. */
export const DEBRIS_SHOCK_SPEED = 3000;
/** How fast debris spreads sideways, as a share of the speed the plate took out of it; and the widest its cone goes either side, radians. */
export const DEBRIS_LATERAL = 0.3;
export const DEBRIS_CONE = PI / 3;
/** The share of itself debris too small or slow to break up wears away at each module it goes through. */
export const DEBRIS_ERODE = 0.25;
/** Seconds debris flies at most: it is spent close behind what it came through. */
export const DEBRIS_LIFE = 0.5;

/**
 * How many pieces a round of `mass` kg breaks into going through a plate it
 * struck at `arrived` m/s and left at `left`: none below `DEBRIS_BREAK_SPEED`;
 * else more the more of its energy the plate took and the faster it struck,
 * up to `DEBRIS_PIECES`, and no more than leaves each `DEBRIS_LEAST`.
 */
export function debrisPieces(mass: number, arrived: number, left: number): number {
    if (!(arrived >= DEBRIS_BREAK_SPEED)) return 0;
    const lost = 1 - (left * left) / (arrived * arrived);
    const shock = arrived / DEBRIS_SHOCK_SPEED;
    return min(DEBRIS_PIECES, floor(mass / DEBRIS_LEAST), nearest((lost + shock * shock) * DEBRIS_PIECES));
}

/**
 * How wide either side debris spreads going on at `left` m/s from a plate it
 * struck at `arrived`, radians: what the plate took out of it sends it
 * sideways, so one that only just got through spreads wide and one that went
 * through with little lost stays narrow.
 */
export function debrisCone(arrived: number, left: number): number {
    const sideways = DEBRIS_LATERAL * sqrt(max(0, arrived * arrived - left * left));
    const cone = atan2(sideways, left);
    return cone < DEBRIS_CONE ? cone : DEBRIS_CONE;
}
