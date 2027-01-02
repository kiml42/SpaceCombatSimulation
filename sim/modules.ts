import type { UnreadKeys } from "./unread.js";
import type { Targeting } from "./doctrine.js";
import { abs, asin, atan2, cos, floor as roundDown, max, min, PI, pow, round, sin, sqrt, TAU } from "./math.js";
import {
    canShape,
    cornersAllowed,
    insetTriangle,
    isConvexAnticlockwise,
    MAX_CORNERS,
    normalizeShape,
    polygonArea,
    polygonCentroid,
    polygonMomentOfArea,
    triangleAcross,
    triangleBounds,
    shapeOf,
    triangleRadius,
} from "./shape.js";

/**
 * Parametric ship modules: a few archetypes with continuous parameters, rather
 * than a catalogue of discrete parts (DESIGN.md §4).
 *
 * Every module is a box: `length` along the way it faces, `width` across, and
 * the deck height below — the third dimension the plane does not draw but does
 * account for. Its walls are a constant thickness, so a module does not get
 * proportionally sturdier by being drawn bigger, and everything else follows
 * from geometry:
 *
 * - **mass** from the volume of the walls, plus whatever machinery the
 *   archetype needs,
 * - **capacity** from the interior area left inside them,
 * - **strength** from wall thickness and reinforcement.
 *
 * The point of doing it this way is that balancing becomes *designing scaling
 * laws* instead of tuning a table of hundreds of part stats — and that a
 * genetic algorithm searching shape rather than a part index has something
 * continuous to search. The cost is that a mispriced exponent is an exploit:
 * if capacity grows as the square of size and mass only as the first power,
 * every ship worth building is one enormous module. Watch for that whenever a
 * law here changes; the GA will find it within a few generations.
 *
 * **The constants are calibrated against real hardware, not chosen for feel.**
 * That is what SI units are for (DESIGN.md §4): each one below records the
 * thing it was checked against, so a later change can be argued with rather
 * than merely preferred. They are a first cut — the numbers that make the
 * game good will differ, and moving them is expected — but they start
 * somewhere defensible and every derived figure can be sanity-checked against
 * a real ship or gun.
 *
 * Note what they are, though: a *law* here is the functional form, while a
 * constant is a choice of material or technology. `HULL_DENSITY` is steel and
 * `CHARGE_ENERGY_PER_BORE_VOLUME` is a chemical propellant, neither of which
 * is a fact about the universe. Better materials belong to a module rather
 * than to this file, and a genuinely different technology — a railgun, whose
 * energy comes from a power supply and not a charge — is a new archetype
 * rather than a new number. ROADMAP.md §12 records how that separation works
 * when it is made.
 */

/**
 * How deep one layer is, metres, and so the deepest a module in only one of
 * them can be (`moduleThickness`). The plane is a deck plan viewed from above
 * (DESIGN.md §3), so a module's third dimension is never drawn — but it is
 * what makes wall volumes and therefore masses honest.
 */
export const DECK_HEIGHT = 3;

/** The narrowest bore a thick hull gun fires slugs in both layers from; anything smaller shoots along the deck. */
export const BOTH_LAYERS_CALIBRE = 0.5;

/** Structural material density, kg/m³. Steel. */
export const HULL_DENSITY = 7800;

/**
 * Wall thickness at reinforcement 1, metres. Constant across module sizes, so
 * that scale reads honestly: a bigger tank is a bigger *thin-walled* tank, and
 * the only way to buy thickness is to pay for it.
 */
export const BASE_WALL_THICKNESS = 0.02;

/**
 * Thrust per unit of nozzle exit area, N/m². An RS-25 delivers about 2.2 MN
 * through a 4.2 m² exit, so half a megapascal; a tenth of that is a plausible
 * figure for an engine sized for endurance rather than for lifting itself off
 * a planet.
 */
export const THRUST_PER_EXIT_AREA = 5e4;

/**
 * Engine machinery mass per newton of thrust, kg/N. The RS-25 manages
 * 1.5e-3 (3.2 t for 2.2 MN); this is deliberately a little worse.
 *
 * Priced against the thrust the exit area could produce through a perfect
 * bell rather than against what the engine actually delivers, because what
 * this mass *is* — chamber, pumps, plumbing — is sized by the gas flowing
 * through the throat. A bad nozzle wastes that flow sideways; it does not
 * make the machinery behind it any smaller.
 */
export const ENGINE_MASS_PER_NEWTON = 2e-3;

/**
 * The throat, as a fraction of its exit's width, that an engine's flow and
 * exhaust velocity are measured against: an engine with this throat pushes
 * `THRUST_PER_EXIT_AREA` and runs at `EXHAUST_VELOCITY`, as every engine did
 * when this was every engine's throat.
 */
export const NOZZLE_THROAT_FRACTION = 0.55;

/**
 * The angle a bell's wall flares at, from its throat to its exit: so a longer
 * bell narrows its throat behind the same exit, and expands its gas the more
 * (`expansion`). Fifteen degrees, as conical nozzles are built; written as its
 * tangent, `2 − √3`, so no trig function is needed.
 */
export const NOZZLE_WALL_SLOPE = 2 - sqrt(3);

/**
 * The widest a throat is drawn, as a share of its exit: a short bell steepens
 * its wall rather than leave its throat as wide as its exit, down to a flat
 * plate with a hole in it at no length at all, which throws its gas sideways.
 */
export const MOST_THROAT_SHARE = 0.6;

/**
 * The narrowest a throat is drawn, as a share of its exit: past the length
 * that reaches it, a bell flares more gently instead, so length buys aim but
 * no more expansion. It sets the most an engine gives up in flow for
 * efficiency, an area ratio of about 8.
 */
export const LEAST_THROAT_SHARE = 0.35;

/**
 * The ratio of specific heats of an engine's exhaust, which with the area
 * ratio sets how fast it leaves (`expansion`). 1.2, as hot rocket exhaust
 * has; it makes the ideal-expansion relations work out in square roots.
 */
const GAMMA = 1.2;

/**
 * Bell skin thickness as a fraction of hull plate.
 *
 * A nozzle is sheet held in shape by the gas going through it, not armour and
 * not a pressure vessel, so it weighs a fraction of what the machinery box of
 * the same size does. This is the whole of why a long-belled engine is the
 * lighter one.
 */
export const NOZZLE_SKIN_FRACTION = 0.35;

/**
 * Machinery depth, in the engine's own widths, that feeds the throat at
 * `THRUST_PER_EXIT_AREA`.
 *
 * Measured against the engine's own width because that is what sets the
 * throat: the chamber and pumps have to fill the hole they are behind, and a
 * wide engine needs proportionally more machinery to do it. Which makes the
 * whole law a question of *proportions*, so an engine scaled up bodily
 * behaves the same.
 *
 * A third of a width, which is about what the engines people draw actually
 * have behind them: a mounting wider than it is deep is the usual shape, and
 * the reference engine has to be one somebody would draw. Set to a whole
 * width — the depth a *rocket* has — every ship in the game is starved to a
 * third of its thrust and stops being able to cross the distances its
 * scenarios put it at. This is the constant to move if a fleet ought to be
 * generally faster or slower; it decides nothing about the *shape* of the
 * knob, which is the throat and the bell arguing.
 */
export const PUMP_DEPTH_WIDTHS = 0.35;

/**
 * The most a chamber may over-feed its own throat, as a multiple of what
 * `THRUST_PER_EXIT_AREA` passes.
 *
 * A throat chokes: past the speed of sound in it, more pressure behind it
 * stops buying more flow through it, so there is an end to what stacking
 * machinery behind a hole can do. Without this, a long thin engine is
 * unbounded thrust for the price of being long — which is the shape of
 * exploit `§12` warns about for rate of fire, arriving instead through the
 * engine.
 */
export const THROAT_CHOKE = 2;

/**
 * Exhaust velocity of an ideal engine, m/s: what its gas would leave at if
 * all of it went straight out of the back.
 *
 * Futuristic on purpose. The best chemical engines manage about 4.4 km/s (an
 * Isp near 450 s); this is a drive that heats its reaction mass with something
 * far hotter than combustion, so even the worst engine `engineExhaustVelocity`
 * allows beats any flying today. It sets how long a tank lasts, and with
 * `FUEL_DENSITY` how much tank a ship needs to fight a battle on full thrust.
 */
export const EXHAUST_VELOCITY = 2e4;

/**
 * The most efficiency a small throat can lose, as a fraction of its exhaust
 * velocity.
 *
 * Losses to the walls — heat soaking into them, gas slowed against them —
 * scale with a chamber's surface and output with its volume, so a small engine
 * is the less efficient one, as small thrusters are in practice. Bounded, so
 * a tiny engine is worse rather than useless.
 */
export const SMALL_ENGINE_LOSS = 0.3;

/**
 * The throat width at which an engine has lost half of `SMALL_ENGINE_LOSS`,
 * metres. A fighter's thrusters sit below it and a capital's mains well above.
 */
export const SMALL_ENGINE_THROAT = 0.25;

/**
 * The throat width below which an engine is pressure-fed, metres: too small
 * for turbopumps, as is a block shorter than `PRESSURE_FED_BLOCK`, so its
 * tanks' pressure pushes the propellant through. Far
 * simpler to build (`PRESSURE_FED_COMPLEXITY`), and a step worse at once in
 * flow and efficiency, as a fighter's thrusters are against its mains.
 */
export const PRESSURE_FED_THROAT = 0.25;

/** What a pressure-fed engine's chamber passes, as a share of a pumped one's: its thrust, and the machinery sized by it. */
export const PRESSURE_FED_FLOW = 0.5;

/** A pressure-fed engine's exhaust velocity, as a share of a pumped one's. */
export const PRESSURE_FED_EXHAUST = 0.75;

/** A pressure-fed engine's complexity, in units of `COMPLEXITY_WORK`: a chamber and a valve, no pumps. */
const PRESSURE_FED_COMPLEXITY = 1;

/**
 * The shortest machinery block a pump fits in, metres: shorter, and it is
 * pressure-fed however wide it is. Room, not proportion, since a pump is
 * the size it is.
 */
export const PRESSURE_FED_BLOCK = 0.25;

/** A pressure-fed engine's machinery mass, as a share of a pumped one's: a chamber and injectors, no pumps. */
export const PRESSURE_FED_MASS = 0.5;

/** Mass of an engine's bell, kg per square metre of its wall: sheet with coolant channels through it. */
export const BELL_MASS_PER_AREA = 50;

/** A pressure-fed bell's mass as a share of a pumped one's: with no pump to drive coolant through it, it is bare sheet. */
export const PRESSURE_FED_BELL = 0.6;

/** The wall area of an engine's bells, m²: each a square-sectioned flare from its throat to its exit. */
export function bellWallArea(geometry: EngineGeometry): number {
    const flare = (geometry.exitWidth - geometry.throatWidth) * 0.5;
    const slant = sqrt(geometry.bellLength * geometry.bellLength + flare * flare);
    const perimeter = geometry.exitWidth + geometry.exitHeight + 2 * geometry.throatWidth;
    return geometry.nozzles * slant * perimeter;
}

/** Whether an engine of this geometry has no room for pumps: too small a throat (`PRESSURE_FED_THROAT`), or too short a block (`PRESSURE_FED_BLOCK`). */
export function isPressureFed(geometry: EngineGeometry): boolean {
    return engineSize(geometry) < PRESSURE_FED_THROAT || geometry.machineryLength < PRESSURE_FED_BLOCK;
}

/**
 * How big an engine is, as the throat it would have at `NOZZLE_THROAT_FRACTION`,
 * metres: what its pumps and its walls' losses are sized by, which its bell's
 * length, narrowing its actual throat, does not change.
 */
export function engineSize(geometry: Pick<EngineGeometry, "exitWidth">): number {
    return geometry.exitWidth * NOZZLE_THROAT_FRACTION;
}

/**
 * Density of reaction mass, kg/m³: liquid methane.
 *
 * A drive that only heats its propellant can throw whatever is denser and
 * easier to keep than hydrogen. Water would be denser still, and makes a tank
 * the size of a module several times heavier than the ship around it.
 */
export const FUEL_DENSITY = 420;

/**
 * Drag coefficient of a round driving through fuel. About what a fast
 * projectile meets in water.
 */
export const FUEL_DRAG_COEFFICIENT = 0.3;

/**
 * Density of metal in a hold, kg/m³: steel stock racked with the gaps that
 * handling it needs, about half solid.
 */
export const METAL_DENSITY = HULL_DENSITY * 0.5;

/**
 * How a core's interior past its computing is shared when its layout does not
 * say (`ModuleSpec.fuelShare` and the rest), as weights over that room: mostly
 * fuel, so a bare core with one engine can move; some metal, so one with a gun
 * can fire a few rounds; and a generator and a battery, so one big enough can
 * drive anything bolted to it. A battery passes power at its share of what a
 * battery the core's size would.
 */
export const CORE_FUEL_SHARE = 0.75;
export const CORE_METAL_SHARE = 0.05;
export const CORE_GENERATOR_SHARE = 0.1;
export const CORE_BATTERY_SHARE = 0.1;

/**
 * The least of each store a core takes by default, m³: below it a store is not
 * worth having, so it is left out, in the order a small ship needs them — fuel,
 * then a hold, a generator, and last a battery, since things run off a
 * generator directly — and the core is that much simpler (`CORE_PART_COMPLEXITY`).
 * One its layout sets is kept however small.
 */
export const CORE_FUEL_LEAST = 0.25;
export const CORE_HOLD_LEAST = 0.1;
export const CORE_GENERATOR_LEAST = 0.1;
export const CORE_BATTERY_LEAST = 0.1;

/**
 * The most a core's generator may fill, m³, the rest of its share going to
 * fuel: enough to run a small beam, so a big core is not a power plant too.
 * A step towards a core that generates nothing (ROADMAP.md §12).
 */
export const CORE_GENERATOR_MAX_VOLUME = 2;

/** The volume inside a module's walls and any sealing lining, m³. */
export function interiorVolume(stats: ModuleStats): number {
    return stats.interior;
}

/**
 * Density of a sealing lining, kg/m³: rubber, which swells where fuel reaches it
 * and so closes a hole punched through it.
 */
export const SEALANT_DENSITY = 1100;

/**
 * How fast a lining closes a hole, as the width it closes a second per metre of
 * lining, 1/s. A 20 mm lining closes a fragment's pinhole in under a second and
 * a shell's 200 mm gash in ten.
 */
export const SEAL_SPEED = 1;

/**
 * How wide a hole a lining can close, in its own thicknesses. Wider than this
 * and the lining swells as far as it can and the rest stays open.
 */
export const SEAL_REACH = 10;

/** Whether `sealing` means anything on this kind: what holds fuel. */
export function readsSealing(kind: ModuleKind): boolean {
    return kind === "tank" || kind === "core";
}

/** Whether `drainPriority` means anything on this kind: what holds fuel. */
export function readsDrainPriority(kind: ModuleKind): boolean {
    return readsSealing(kind) || kind === "warhead";
}

/**
 * The drain priority a warhead has when it states none: below any tank's, so
 * its ship burns its charge only once every other tank on its piece is dry,
 * and refuelling fills it first.
 */
export const WARHEAD_DRAIN_PRIORITY = -100;

/** A store's drain priority (`ModuleSpec.drainPriority`), or its kind's default. */
export function drainPriorityOf(spec: ModuleSpec): number {
    return spec.drainPriority ?? (spec.kind === "warhead" ? WARHEAD_DRAIN_PRIORITY : 0);
}

/** The most times as often a gun or core may be built to look for a target. */
export const MAX_TARGET_RATE = 8;

/** Whether `targetRate` means anything on this kind: what chooses targets, a weapon mount for itself and a core for its ship. */
export function readsTargetRate(kind: ModuleKind): boolean {
    return kind === "core" || isWeaponMount(kind);
}

/** How many times as often as usual this part looks for a target (`ModuleSpec.targetRate`); 1 for one that never does. */
export function targetRateOf(spec: ModuleSpec): number {
    return readsTargetRate(spec.kind) ? (spec.targetRate ?? 1) : 1;
}

/**
 * How soon a part of each kind is served from its ship's stores, and mended,
 * when it states no `priority`: engines, weapons and cores first, then robot
 * bays, then the rest, slipways last.
 */
const DEFAULT_PRIORITY: Readonly<Record<ShipModuleKind, number>> = {
    core: 3,
    engine: 3,
    turret: 3,
    beamTurret: 3,
    hullGun: 3,
    railGun: 3,
    hullBeam: 3,
    plasmaLance: 3,
    warhead: 3,
    robotBay: 2,
    structure: 1,
    tank: 1,
    hold: 1,
    battery: 1,
    generator: 1,
    claw: 1,
    pad: 1,
    port: 1,
    slipway: 0,
    fighterBay: 1,
};

/** A part's priority (`ModuleSpec.priority`), or its kind's default. */
export function partPriority(spec: ModuleSpec): number {
    return spec.priority ?? DEFAULT_PRIORITY[spec.kind as ShipModuleKind] ?? 0;
}

/** Whether `priority` means anything on this kind: any part of a ship. */
export function readsPriority(kind: ModuleKind): boolean {
    return kind in DEFAULT_PRIORITY;
}

/** The priority a part of this kind has when it states none. */
export function defaultPriority(kind: ModuleKind): number {
    return DEFAULT_PRIORITY[kind as ShipModuleKind] ?? 0;
}

/** Whether `craft` and `keep` mean anything on this kind: what builds ships. */
export function readsCraft(kind: ModuleKind): boolean {
    return kind === "pad" || kind === "slipway" || kind === "fighterBay";
}

/** Whether `docked` means anything on this kind: a pad or a fighter bay, which hold what they set out with. */
export function readsDocked(kind: ModuleKind): boolean {
    return kind === "pad" || kind === "fighterBay";
}

/** Whether this kind carries fighters: a pad, or a fighter bay. */
export function carriesFighters(kind: ModuleKind): boolean {
    return kind === "pad" || kind === "fighterBay";
}

/** Whether `craftAngle` means anything on this kind: a slipway, which lays out what it builds. */
export function readsCraftAngle(kind: ModuleKind): boolean {
    return kind === "slipway";
}

/** Whether `fill` means anything on this kind: what holds fuel, metal or charge. */
export function readsFill(kind: ModuleKind): boolean {
    return readsSealing(kind) || kind === "hold" || kind === "battery" || kind === "warhead";
}

/** Whether `slots` and `catapult` mean anything on this kind. */
export function readsBayLayout(kind: ModuleKind): boolean {
    return kind === "fighterBay";
}

/** Whether `robotsPerBerth` means anything on this kind. */
export function readsRobotsPerBerth(kind: ModuleKind): boolean {
    return kind === "robotBay";
}

/** Whether `turning` means anything on this kind: a turret, whose ring and drive are its own. */
export function readsTurning(kind: ModuleKind): boolean {
    return kind === "turret" || kind === "beamTurret";
}

/** Whether a module is the player's core in the campaign (`ModuleSpec.companion`). */
export function isCompanionCore(spec: ModuleSpec): boolean {
    return spec.kind === "core" && spec.companion === true;
}

/** Whether robots berth in a module: a robot bay, or the companion's core. */
export function berthsRobots(spec: ModuleSpec): boolean {
    return spec.kind === "robotBay" || isCompanionCore(spec);
}

/** Whether `computing` means anything on this kind. */
export function readsComputing(kind: ModuleKind): boolean {
    return kind === "core";
}

/**
 * Whether a module only works within a core's reach (`ShipDesign.coveredBy`):
 * everything but hull and what only holds or makes something.
 */
export function needsControl(kind: ModuleKind): boolean {
    return !(
        kind === "structure" ||
        kind === "tank" ||
        kind === "hold" ||
        kind === "core" ||
        kind === "battery" ||
        kind === "generator" ||
        kind === "kernel" ||
        kind === "rock"
    );
}

/** How much of an `interior` m³ core computes, m³. */
export function coreComputing(spec: ModuleSpec, interior: number): number {
    return coreLayout(spec, interior).computing;
}

/** The settings that share a core's room past its computing, in the order its stores step in. */
export const CORE_SHARE_KEYS = ["fuelShare", "holdShare", "generatorShare", "batteryShare"] as const;
export type CoreShareKey = (typeof CORE_SHARE_KEYS)[number];
/** What each of `CORE_SHARE_KEYS` weighs when a core's layout does not say. */
export const CORE_SHARE_DEFAULTS = [CORE_FUEL_SHARE, CORE_METAL_SHARE, CORE_GENERATOR_SHARE, CORE_BATTERY_SHARE] as const;
const CORE_SHARE_LEAST = [CORE_FUEL_LEAST, CORE_HOLD_LEAST, CORE_GENERATOR_LEAST, CORE_BATTERY_LEAST] as const;

/** What an `interior` m³ core holds, m³ each: its computing, fuel, hold, generator and battery. */
export interface CoreLayout {
    /** Its room past its computing, shared between its stores. */
    room: number;
    computing: number;
    fuel: number;
    hold: number;
    generator: number;
    battery: number;
}

/**
 * How a core's interior is shared out. Up to `CORE_COMPUTING_VOLUME` it is all
 * computing; past it, `computing` of it computes, and the rest is shared by
 * weight between the stores it has (`ModuleSpec.fuelShare` and the rest). One
 * its layout leaves to its default steps in, in order, once its share would be
 * at least its least; until the first does, the core is all computing. A
 * generator past `CORE_GENERATOR_MAX_VOLUME` gives the rest to fuel, or to
 * computing where it holds none.
 */
export function coreLayout(spec: ModuleSpec, interior: number): CoreLayout {
    const out = { room: 0, computing: interior, fuel: 0, hold: 0, generator: 0, battery: 0 };
    if (!(interior > CORE_COMPUTING_VOLUME)) return out;
    const computing = max(CORE_COMPUTING_VOLUME, (spec.computing ?? CORE_COMPUTING_SHARE) * interior);
    const spare = interior - computing;
    if (!(spare > 0)) return out;
    const weights = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) weights[k] = spec[CORE_SHARE_KEYS[k]!] ?? 0;
    for (let k = 0; k < 4; k++) {
        if (spec[CORE_SHARE_KEYS[k]!] !== undefined) continue;
        weights[k] = CORE_SHARE_DEFAULTS[k]!;
        const total = weights[0]! + weights[1]! + weights[2]! + weights[3]!;
        // Not worth having yet, nor anything after it, nor if it would leave one already in short.
        let short = false;
        for (let j = 0; j <= k; j++) {
            if (spec[CORE_SHARE_KEYS[j]!] === undefined && weights[j]! > 0 && (spare * weights[j]!) / total < CORE_SHARE_LEAST[j]!)
                short = true;
        }
        if (short) {
            weights[k] = 0;
            for (let later = k + 1; later < 4; later++) if (spec[CORE_SHARE_KEYS[later]!] === undefined) weights[later] = 0;
            break;
        }
    }
    const total = weights[0]! + weights[1]! + weights[2]! + weights[3]!;
    if (!(total > 0)) return out;
    out.room = spare;
    out.computing = computing;
    out.fuel = (spare * weights[0]!) / total;
    out.hold = (spare * weights[1]!) / total;
    out.generator = (spare * weights[2]!) / total;
    out.battery = (spare * weights[3]!) / total;
    if (out.generator > CORE_GENERATOR_MAX_VOLUME) {
        const over = out.generator - CORE_GENERATOR_MAX_VOLUME;
        out.generator = CORE_GENERATOR_MAX_VOLUME;
        if (out.fuel > 0) out.fuel += over;
        else out.computing += over;
    }
    return out;
}

/**
 * How far from its centre a core with this much computing controls modules,
 * metres. Diminishing returns: ten times the computing reaches twice as far.
 */
export function controlRadius(computing: number): number {
    return computing > 0 ? CONTROL_REACH * pow(computing, CONTROL_EXPONENT) : 0;
}

/** How full a module starts, 0 to 1. */
export function fillOf(spec: ModuleSpec): number {
    return readsFill(spec.kind) ? (spec.fill ?? 1) : 1;
}

/** How thick a module's sealing lining is, metres: zero where its kind has none. */
export function liningOf(spec: ModuleSpec): number {
    return readsSealing(spec.kind) ? (spec.sealing ?? 0) : 0;
}

/** Standard gravity, m/s², for stating an exhaust velocity as a specific impulse. */
export const STANDARD_GRAVITY = 9.80665;

/**
 * How long an engine's bell is when its layout does not say, in widths of its
 * exit: as long as it is wide, which collimates well (`divergence` near 0.99)
 * without the bell being most of the engine.
 */
export const DEFAULT_NOZZLE_WIDTHS = 1;

/**
 * Bore as a fraction of a turret's dome, the smaller of its two sides. A
 * triple 16-inch turret is about 10 m across the barbette for a 0.406 m bore,
 * and a 5-inch mount about 4 m for 0.127 m: both land near a twenty-fifth.
 * Small enough that a row of barrels and their bracing always fits on it.
 */
export const CALIBRE_FRACTION = 0.04;

/**
 * The most a gun's `bore` may multiply its archetype's: a turret's single barrel
 * then takes about a third of its dome, the most that still looks like a gun on
 * a mount. The rails that cap a bore in metres still apply on top.
 */
export const MAX_BORE = 8;

/** A barrel's outside diameter in calibres. A tube is thick-walled steel. */
export const BARREL_OUTER_CALIBRES = 2;

/** How long before its aim point a round bursts when its mount does not say, seconds. */
export const DEFAULT_FUSE = 0.02;

/**
 * The widest bore a turret carries, metres: a tube no wider outside than the
 * deck is deep, so a barrel is always a cylinder the hull can hold. A beam's
 * housing is held to the same, being drawn as wide.
 */
export const MAX_TURRET_CALIBRE = DECK_HEIGHT / BARREL_OUTER_CALIBRES;

/**
 * The most of its room a hull mount's barrel or lens may fill: of the face,
 * for one; of the gap between neighbours, for several.
 *
 * A rail rather than a price. For one outlet, it keeps a barrel narrower than
 * the face it comes out of. For several, it keeps
 * them apart: they spread across the face the way a turret's barrels do, one
 * gap outboard of each end, and a barrel that filled its gap would touch the
 * next one.
 *
 * Outlets share one weapon's budget the way a turret's barrels do — a gun's
 * tubes divide the bore, a beam's lenses divide the optic's area — so the cap
 * seldom binds: a gun's tubes never do, and a beam's lenses only at dozens.
 */
export const HULL_BARREL_WIDTH_CAP = 0.8;

/**
 * Bore as a fraction of a hull mount's width, before the cap.
 *
 * More than twice a turret's, because the two pay for different things. A
 * turret's bore is small because everything it does — the ring, the barbette,
 * the hoists, the mass it has to swing — scales with the bore and has to fit
 * inside a circle. A hull mount swings nothing but the tube, so what it can
 * carry is set by the hole it is let into.
 *
 * Not an order of magnitude more, though it was tried: a bore near the width
 * of its own mount gives a barrel a handful of calibres long, and a gun with a
 * bore wider than its barrel is long is a mortar throwing a ninety-tonne shell
 * at walking pace. At this figure a hull gun on an 8x4 mount carries two and a
 * half times a 5x4 turret's bore and three times its muzzle energy for about
 * half as much mass again — and has twenty-odd degrees to point it through
 * instead of a clear sky. That is the trade the archetype is for.
 */
export const HULL_CALIBRE_FRACTION = 0.1;

/**
 * The same for a beam's optic, which is a clearer case: an optic's limit is
 * the intensity its own face can pass, so a wider one is simply a stronger
 * beam, and what stops a turret having it is having to spin it.
 */
export const HULL_APERTURE_FRACTION = 0.1;

/**
 * Mass of a weapon's training gear, as a fraction of what it has to move.
 *
 * Every weapon that trains carries the ring, the drive and the bearings that
 * train it, and until this it carried none of them: a mount's mass was its
 * barrels and the machinery that loads them, as though it were pointed by
 * hand. A tenth, which is the right order for a roller path and a drive under
 * a turret and is the constant to move if mounts come out too heavy.
 *
 * **What it is a fraction of is what actually swings.** A turret turns bodily,
 * so its gear is sized by the whole mount; a hull weapon swings its barrels
 * in a bed that does not move, so its gear is sized by the barrels alone.
 * That is most of why a hull mount is the cheaper way to carry a big bore,
 * and it is what makes a *fixed* one free.
 */
export const TRAVERSE_GEAR_FRACTION = 0.1;

/** The most of a turret `turning` may give to its traverse gear. */
export const MAX_TURNING = 0.5;

/**
 * What a turret's loading gear, or a beam's bank, is left with for its
 * `turning`, as a share of what it has at `TRAVERSE_GEAR_FRACTION`.
 */
export function loadingShare(spec: ModuleSpec): number {
    const turning = readsTurning(spec.kind) ? (spec.turning ?? TRAVERSE_GEAR_FRACTION) : TRAVERSE_GEAR_FRACTION;
    return (1 - turning) / (1 - TRAVERSE_GEAR_FRACTION);
}

/**
 * The traverse a full ring buys, radians either way: all the way round.
 *
 * A hull weapon's bed sweeps a fraction of that, and pays that fraction of
 * the gear — so a mount limited to a few degrees carries a few per cent of
 * what a turret's ring costs, and one limited to nothing carries none of it.
 */
export const FULL_TRAVERSE = PI;

/**
 * A hull weapon's training gear for having any arc at all, as a share of the
 * rest of its machinery: the trunnions, the drive, and a feed and recoil path
 * that work at more than one angle.
 *
 * **A hull weapon's arc is a setting, and this and `HULL_GEAR_PER_RADIAN` are
 * its price.** A fixed mount carries neither, so going fixed is a real saving
 * rather than the last few degrees of a slope. Together they put a row's old
 * 6° near the tenth it carried, a single gun's old 24° a little over it, a
 * right angle either way at about a quarter and all the way round two fifths.
 * The constants to move if wide hull guns come out too cheap or too dear.
 */
export const HULL_GEAR_BASE = 0.08;

/** A hull weapon's training gear for each radian it trains either way, on top of `HULL_GEAR_BASE`. */
export const HULL_GEAR_PER_RADIAN = 0.1;

/**
 * A platform mount's walls, as a share of what its reinforcement gives any
 * other module's. A turret on a platform stands out of the hull rather than
 * being let into it, and has less around it: half, so it carries half the
 * steel and takes half the damage to wreck. The constant to move if platforms
 * come out too fragile or too sturdy.
 */
export const PLATFORM_WALL_SHARE = 0.5;

/**
 * A pillbox's cap is a half ellipse out of its block's face, as wide as the
 * block, standing out as far as its arc shows: `sin` of the arc times half the
 * block's width, so a right angle either way is a half circle and a few
 * degrees a flat curve. Never less than this share of half the width, so the
 * least arc is still a step from fixed.
 */
export const PILLBOX_CAP_LEAST = 0.25;

/**
 * And no further out than this share of the barrel's length, so a short
 * barrel still shows past it when aimed straight ahead.
 */
export const PILLBOX_CAP_SHARE = 0.6;

/** Corners of a pillbox's cap as it collides, face to face round the curve: a convex polygon `collision.ts` can meet. */
export const PILLBOX_CAP_CORNERS = 12;

/**
 * A platform turret's dome, as a share of half the mount's width: a turret as
 * wide as the mount would fill the platform, so a little less, leaving its rim.
 */
export const PLATFORM_DOME_SHARE = 0.8;

/**
 * The arc either way, radians, from which a hull gun is a turret on a platform
 * rather than a pillbox: a right angle, past which a barrel would have to
 * swing back across its own block's face.
 */
export const PLATFORM_TRAVERSE = PI / 2;

/**
 * How a hull weapon is built, which its arc decides (`hullMountStep`).
 *
 * - **`fixed`**: no arc and no turning mechanism; the ship aims it by turning.
 *   A beam's emitter sits straight on its block, with no stalk.
 * - **`pillbox`**: a gun whose block has a rounded cap out of its face, which
 *   its barrels come out of and swing round in.
 * - **`platform`**: a gun from `PLATFORM_TRAVERSE` up, a turret on a
 *   curve-fronted platform just ahead of its block, which goes round until its
 *   barrels would meet the block (`HullMountGeometry.blockArc`); less armoured
 *   than a pillbox (`PLATFORM_WALL_SHARE`).
 * - **`stalk`**: a beam whose lenses are out on stalks, which already stand
 *   them clear of the hull, so any arc up to all the way round.
 */
export type HullMountStep = "fixed" | "pillbox" | "platform" | "stalk";

/** How a hull weapon is built for the arc it is set to. */
export function hullMountStep(spec: ModuleSpec): HullMountStep {
    const asked = askedTraverse(spec);
    if (!(asked > 0)) return "fixed";
    if (isHullBeam(spec.kind)) return "stalk";
    return asked >= PLATFORM_TRAVERSE ? "platform" : "pillbox";
}

/**
 * The block depth, in calibres of the round it loads, that a hull gun reloads
 * at `CYCLE_TIME_PER_CALIBRE` in — the machinery a gun of that bore expects.
 *
 * Ten, which is what half the length of an 8x4 mount comes to at the bore that
 * mount carries. So a hull gun whose layout says nothing about its
 * proportions loads at exactly a turret's rate for its calibre, and the knob
 * moves it either way from there rather than up or down from it.
 */
export const LOADING_BLOCK_CALIBRES = 10;

/**
 * The share of a loading cycle no amount of machinery shortens.
 *
 * Opening the breech, running the round in, and the barrel coming back out of
 * recoil all take as long as they take: the hoist behind them can be the size
 * of a house and the gun still cannot fire until the shell is home. A quarter,
 * so a block twice the expected depth is worth about a third off the cycle and
 * a very large one approaches four times the rate rather than an unbounded
 * one — rate of fire is the figure an evolved design would run away with, and
 * this is what stops it.
 */
export const LOADING_FLOOR = 0.25;

/**
 * The longest barrel that holds itself up, in calibres: a turret's or hull
 * gun's barrel when its layout does not say, and the length muzzle energy is
 * calibrated at.
 * Naval rifles run 45–55, and past that a tube sags and whips when it fires.
 */
export const BARREL_CALIBRES = 50;

/**
 * A rail gun's rails when its layout does not say, in calibres: short, since
 * whatever reaches beyond its block is braced along its whole length.
 */
export const DEFAULT_RAIL_BARREL_CALIBRES = 10;

/** The longest barrel any gun may have, in calibres, however well braced. */
export const MAX_BARREL_CALIBRES = 100;

/**
 * Width of the bracing either side of a barrel longer than `BARREL_CALIBRES`,
 * in calibres. It runs for as long as the barrel is over that, so past it each
 * metre of barrel costs its own tube and a metre of bracing too.
 *
 * Neighbouring barrels share the bracing between them, so a row of `n` needs
 * `n + 1` strips rather than `2n` — which is the discount a multi-barrel mount
 * gets for being a row.
 */
export const BRACE_CALIBRES = 1;

/** Shell length in calibres. A real armour-piercing shell is 4–5. */
export const SHELL_CALIBRES = 4.5;

/**
 * Mean density of solid shot, kg/m³. Below the density of steel because the
 * round is ogive-nosed, so it does not fill its own bounding cylinder. A shell
 * that bursts is lighter still, for the charge it carries (`chargeShare`).
 */
export const SHELL_DENSITY = 6200;

/** Density of the bursting charge, kg/m³. A cast high explosive. */
export const EXPLOSIVE_DENSITY = 1650;

/**
 * Energy a kilogram of charge gives the casing it bursts, J/kg: the Gurney
 * energy of a typical high explosive, so a burst's speed decides how much of
 * the shell has to be charge (`chargeShare`).
 */
export const EXPLOSIVE_YIELD = 2.9e6;

/** Fragments a shell bursts into when its mount does not say. One or fewer is solid shot. */
export const DEFAULT_FRAGMENTS = 8;

/** The most fragments a shell may burst into: each is a round in flight. */
export const MAX_FRAGMENTS = 64;

/**
 * How fast fragments leave a burst when the mount does not say, m/s. About
 * a fifth of the shell is then charge, so a shell is about 84% of the mass
 * of solid shot.
 */
export const DEFAULT_BURST_SPEED = 650;

/**
 * Muzzle energy per unit of bore volume, J/m³, for a barrel `BARREL_CALIBRES`
 * long. Calibrated on the 16"/50: a 1225 kg shell at 762 m/s is 356 MJ from
 * 2.6 m³ of bore. Solid propellant holds around 6.4 GJ/m³, so this is a couple
 * of per cent of the bore filled with charge at realistic efficiency.
 *
 * Shorter barrels get it in proportion. Longer ones get less (`muzzleEnergyOf`):
 * the charge has burnt by then, and gas that is only expanding pushes less
 * the further it goes, so each calibre past fifty is worth less than the last.
 */
export const CHARGE_ENERGY_PER_BORE_VOLUME = 1.4e8;

/**
 * Muzzle energy per kilogram of fuel burnt as propellant, J/kg. The 16"/50
 * again: 356 MJ from a 297 kg charge. Fixed, so a round's propellant goes
 * with the square of its muzzle speed, and a long barrel costs fuel each shot.
 */
export const PROPELLANT_ENERGY = 1.2e6;

/**
 * How much faster than the round its propellant's gas leaves the muzzle,
 * for recoil: about 1.5 for a gun without a muzzle brake.
 */
export const GAS_RECOIL = 1.5;

/**
 * The least share of a magnetic engine's nozzle its ring and the gap before it
 * take. Its bell is only as long as a wall at the usual slope needs to reach the
 * exit from its wide throat, and the ring and gap take whatever is left.
 */
export const RING_SHARE = 0.25;

/**
 * How much longer a plain bell would have to be to aim a jet as well as a
 * powered magnetic nozzle's field does: so a magnetic nozzle always beats a
 * plain one of its length, and a longer one still aims better.
 */
export const MAGNETIC_BELL_REACH = 3;

/**
 * How much further a powered ring's field holds a flame together past the
 * exit than a bell can, whose walls end where the gas leaves them.
 */
export const MAGNETIC_PLUME_REACH = 1.5;

/**
 * Power a magnetic nozzle draws at full throttle, watts per square metre of
 * exit, for a nozzle one exit width long; in proportion to its length, as a
 * longer field takes more coil. Set so a core's generator runs a fighter's
 * ring, and a capital's mains want generators of their own.
 */
export const MAGNETIC_POWER_PER_EXIT_AREA = 2e5;

/** Mass of a magnetic nozzle's ring, kg per square metre of exit. */
export const MAGNETIC_MASS_PER_EXIT_AREA = 300;

/** The share of a plasma lance's length its base takes, aft of the gap between its prongs. */
export const LANCE_BASE_SHARE = 0.25;

/** A plasma lance's prongs, each as a share of its width: its pulse fills the gap between them. */
export const LANCE_PRONG_SHARE = 0.22;

/** Seconds a plasma lance's pulse lasts. */
export const LANCE_PULSE = 1;

/**
 * The share of its fuel's energy, as an engine would throw it, that a lance's
 * pulse delivers to what it meets, on top of its bank: what of the jet its
 * field holds together all the way there. A balance dial, as
 * `PLUME_POWER_PER_NEWTON` is for a flame, and far more, the jet being held
 * together rather than spraying.
 */
export const LANCE_FUEL_SHARE = 0.05;

/** How far a lance's pulse holds together, metres per metre of its length. Its power falls to nothing there. */
export const LANCE_REACH_PER_METRE = 40;

/** The share of its reach a lance is worth firing within, where it still hits with more than half its power. */
export const LANCE_WORTH = 0.5;

/**
 * The share of a pulse's charge and fuel a charged lance leaks a second: a
 * third of what its base charges a second.
 */
export const LANCE_LEAK = 0.025;

/** How much faster a rail gun throws its round than powder would from the same barrel. */
export const RAIL_SPEED = 2;

/** The share of the charge a rail gun draws that reaches its round as kinetic energy. */
export const RAIL_EFFICIENCY = 0.5;

/** How far in from the back of its block a rail gun's rails start, in calibres. */
export const RAIL_SETBACK_CALIBRES = 2;

/**
 * How fast a rail gun's block charges the bank a shot is fired from, watts per
 * cubic metre of block: the bank, not the breech, is what limits how often it
 * fires, as a hull beam's does.
 */
export const RAIL_BANK_POWER_PER_VOLUME = 1.2e6;

/**
 * The share of a rail gun's block given to its capacitor bank, of what its
 * rails and loader leave: the rest is charging gear and heat handling.
 */
export const RAIL_BANK_SHARE = 0.8;

/** How long a rail gun's loader is, in calibres, as wide and deep as its barrel. */
export const RAIL_LOADER_CALIBRES = 3;

/** Mass of a rail gun's capacitor bank, kg per cubic metre of block, on top of the block's hull and loading gear. */
export const RAIL_BANK_MASS_PER_VOLUME = 500;

/** How much heavier a rail gun's barrel is than a powder gun's, for the rails it carries, all along it. */
export const RAIL_BARREL_MASS = 2;

/**
 * How long a rail gun's rails are, metres: along its block from
 * `RAIL_SETBACK_CALIBRES` in from the back, and on out as far as its barrel
 * reaches beyond the block.
 */
export function railLength(calibre: number, blockLength: number, extension: number): number {
    const along = blockLength - RAIL_SETBACK_CALIBRES * calibre;
    return (along > 0 ? along : 0) + extension;
}

/**
 * Loading cycle time per metre of calibre, seconds. A 16" gun manages a round
 * every 30 s and a 5" mount several times a minute; one number cannot honour
 * both, and this sits between them. The most obviously provisional constant
 * here, and the one a rate-of-fire exploit would come through.
 */
export const CYCLE_TIME_PER_CALIBRE = 40;

/**
 * Loading machinery mass per metre of calibre, kg/m. Every barrel needs its
 * own hoist, rammer and breech, and what those are sized by is the round they
 * move rather than the gun that fires it.
 *
 * Calibrated on the Mk 45 5"/54: a 22 t mount whose barrel is about 2 t by the
 * annulus below, leaving several tonnes of loader drum and hoist for a 0.127 m
 * bore. At the other end of the range it gives a 16"/50 sixteen tonnes of
 * loading gear per gun, against a rotating structure of some 1700 t — plausible
 * at both ends, which is the most that can be said for it.
 *
 * Linear in calibre and not in the cube of it, deliberately: a rammer is a
 * machine sized by the round's diameter and stroke, and it does not shrink to
 * a scale model of itself the way a mass of steel would.
 *
 * Note what linearity does to a multi-barrel mount, because it is exact rather
 * than approximate. Splitting a mount's bore across `n` barrels divides the
 * calibre by `n`, so `n` mechanisms each linear in calibre come to
 * `MECHANISM_MASS_PER_CALIBRE * dome * CALIBRE_FRACTION` however many barrels
 * there are: the loading machinery is sized by the mount's bore *budget* and
 * not by how it is divided up. That is coherent, and it puts a floor under a
 * multi-barrel mount that the tubes alone do not — barrel steel falls away as
 * `n^-3/2` — but it is a floor and not a penalty. If barrels are to cost mass
 * rather than merely stop being free, this exponent is the dial: below linear
 * the total rises with `n`, above it the total falls. ROADMAP.md §12 holds the
 * open question.
 */
export const MECHANISM_MASS_PER_CALIBRE = 4e4;

/**
 * A laser's final optic, as a fraction of the mount's smaller face.
 *
 * Smaller than it sounds, and for a real reason: a laser weapon is mostly the
 * plant behind the mirror — pumping, power conditioning, the capacitor bank and
 * the cooling that all of it needs — so the aperture is a modest disc on the
 * front of a box full of machinery, not a telescope with a gun bolted on.
 *
 * It is the mount's *smaller* dimension for the same reason a gun's row of
 * barrels is: a turret traverses, so its footprint is the circle inscribed in
 * it. And it is a single disc rather than a row, because splitting an aperture
 * makes every part of it spread faster — see `beamGunStats`.
 *
 * This one is calibrated on the game rather than on hardware, and it is worth
 * being plain about that. What it decides is the range at which a beam starts
 * to spread — `D² / 2.44λ`, from the diffraction below — and at a twentieth of
 * the face the shipped mounts land between about 9 km and 190 km. That puts
 * the interesting part of the curve inside the engagement ranges this game
 * intends to reach, which is the whole point of the number. Pick it much larger
 * and no beam ever spreads at any range worth fighting at; much smaller and
 * every beam is diffuse before it arrives.
 */
export const BEAM_APERTURE_FRACTION = 0.05;

/**
 * Intensity the final optic can pass without destroying itself, W/m².
 *
 * This is what sets a beam mount's power: unlike a gun, whose charge could in
 * principle be made arbitrarily large, a laser is limited by its own last
 * mirror. Dielectric coatings damage somewhere around 10^7–10^8 W/m² under
 * continuous load today; at 2·10^8 this is a couple of times better, which is
 * the licence a new technology gets against one that has been optimised for
 * six centuries.
 *
 * Note what it does to the design space. Power goes as the *square* of the
 * aperture, so widening a mount buys output steeply — and the same widening
 * spreads that output over a bigger spot at short range. Which of those wins
 * is a damage-model question (ROADMAP.md §12).
 */
export const OPTIC_INTENSITY_LIMIT = 2e8;

/**
 * What a weapon's capacitor bank holds, J per cubic metre of bank: about what
 * supercapacitors reach. Every powered weapon's bank is this; what differs is
 * how much of its mount the bank takes.
 */
export const CAPACITOR_ENERGY_PER_VOLUME = 2e7;

/**
 * The share of a beam mount given to its capacitor bank, the rest being
 * optics, pumping and cooling — the right shape for a weapon whose real
 * problem is heat.
 *
 * A beam mount does not reload; it discharges. The bank is what lets it put
 * out far more power than the ship's plant can supply, for as long as the bank
 * lasts, and that is what `beamOnTime` measures.
 */
export const BEAM_BANK_SHARE = 0.012;

/** Energy in a beam mount's bank per cubic metre of mount, J/m³. */
export const BEAM_STORED_ENERGY_PER_VOLUME = CAPACITOR_ENERGY_PER_VOLUME * BEAM_BANK_SHARE;

/**
 * Fraction of the time a beam turret can be firing, given all the power it
 * wants: how fast its own charging gear refills its bank. Short of power it
 * refills slower, at what its piece of hull can supply (`recharged` in shipFire.ts).
 *
 * **A stop-gap until heat is modelled**, which is what should decide the
 * rest: the mount can keep firing until its heat sinks are full.
 */
export const BEAM_DUTY_CYCLE = 0.25;

/**
 * How long a beam mount takes to be ready again after emptying its bank,
 * seconds, given all the power it wants; short of power it takes longer.
 *
 * **A time rather than a rate, and that is not a simplification.** The bank
 * holds energy in proportion to the machinery's volume, and the plant and heat
 * sinks that refill it and dump what the shot made are the same machinery — so
 * the volume cancels and what is left is a property of the technology. A big
 * mount takes no longer to recover than a small one; it simply had more to
 * spend.
 *
 * Which is the whole of why depth is worth buying on a beam: the burn grows
 * with the bank and the recovery does not, so a deep mount spends more of its
 * time firing. Set so that a hull beam of the proportions an unsaid layout
 * gets — half block, half housing — works at about the flat quarter duty that
 * `BEAM_DUTY_CYCLE` assumes, so this refines that stop-gap where it applies
 * rather than moving the balance out from under it.
 */
export const BEAM_RECHARGE_TIME = 0.7;

/**
 * The shortest burn a hull beam's block can cool after in `BEAM_RECHARGE_TIME`,
 * seconds. A block too small for its emitter burns for less, and recovers that
 * much slower in proportion: a block that holds half this burn takes twice as
 * long. **A stop-gap until heat is modelled**, when how much block an emitter
 * has to shed its heat into should decide it.
 */
export const BEAM_COOLING_BURN = 0.5;

/**
 * Depth of the emitter housing, in apertures.
 *
 * A laser has no barrel. What protrudes is the housing round the final optic,
 * and it is as deep as the optic is wide rather than fifty times. That is most
 * of why a beam mount trains faster than a gun of the same size: the mass is
 * the same box, but there is no long rod of steel held out in front of it.
 */
export const BEAM_EMITTER_APERTURES = 1.5;

/**
 * How far out of its block a hull beam's lens stands on its stalk, in lengths
 * of its housing: far enough that the lens, turning about its own centre on
 * the disc it is mounted on, is clear of the block.
 */
export const BEAM_STALK_SHARE = 0.5;

/** How wide a hull beam's stalk is, as a share of its lens. */
export const BEAM_STALK_WIDTH = 0.6;

/** The radius of the disc a hull beam's lens turns on: as wide as the lens sweeps. */
export function lensDiscRadius(mount: HullMountGeometry): number {
    return 0.5 * sqrt(mount.barrelLength * mount.barrelLength + mount.outletWidth * mount.outletWidth);
}

/**
 * Areal density of the final optic, kg/m².
 *
 * The JWST primary manages 26 kg/m² in beryllium, but it is never slewed hard
 * and nobody shoots at it. Sixty is that mirror built to be trained at degrees
 * a second and to survive its own ship manoeuvring.
 */
export const OPTIC_AREAL_DENSITY = 60;

/**
 * Laser head, pumping and power conditioning, kg per watt of beam.
 *
 * A current fibre system runs to tens of kilograms per kilowatt all in — the
 * US Navy's HELIOS is 60 kW in several tonnes. A tenth of a kilogram per
 * kilowatt is some five hundred times better, which is a large claim and the
 * one the whole archetype rests on: it is what makes a beam mount lighter than
 * a gun, and therefore quicker onto a target.
 */
export const BEAM_MASS_PER_WATT = 1e-4;

/**
 * Control machinery mass per square metre of a core's interior, kg/m².
 *
 * A control centre is a compartment given over to computing, communications
 * and the power conditioning that keeps both alive, so what it weighs follows
 * the floor it fills rather than the walls around it. Rather less than a deck
 * packed with equipment racks, rather more than a room with consoles in it.
 */
export const CORE_MASS_PER_AREA = 150;

/**
 * A claw's jaws and pump per square metre of its floor, kg/m². Heavier than a
 * core's racks: it is machinery that closes on a hull and holds it.
 */
export const CLAW_MASS_PER_AREA = 250;

/** How far a claw's arms reach where it does not say, as a share of its width. */
export const CLAW_REACH_SHARE = 1;

/** The shortest arms anything but a hand gives a claw, metres. */
export const LEAST_CLAW_REACH = 0.1;

/** The furthest a claw's arms may reach, metres. */
export const MAX_CLAW_REACH = 50;

/**
 * What a claw pumps per metre of its jaw, kg/s. Its jaw is its bow face, so a
 * wider claw grips more and pumps faster.
 */
export const CLAW_PUMP_PER_METRE = 250;

/**
 * A landing pad's fittings per square metre of its floor, kg/m²: a flat
 * reinforced deck, its clamps, and a fuel line up through it. Light, since
 * most of a pad is room left clear.
 */
export const PAD_MASS_PER_AREA = 50;

/** What a pad pumps per metre of its width, kg/s, into what has landed on it. */
export const PAD_PUMP_PER_METRE = 50;

/**
 * Damage a pad undoes per square metre of its deck, J/s, on what has landed on
 * it: what it builds at too. Slow, since all that does the work is out in space
 * and has to be rugged: a pad is for refuelling and rearming, and a fighter bay
 * (`BAY_WORK_PER_VOLUME`) for mending and building.
 */
export const PAD_REPAIR_PER_AREA = 400;

/**
 * A slipway's fittings per square metre of its floor, kg/m²: a cradle that
 * holds a ship being built, and the feed lines into it. Heavier than a pad,
 * whose deck only takes a fighter landing.
 */
export const SLIPWAY_MASS_PER_AREA = 150;

/** What a slipway pumps per metre of its width, kg/s, into the ship it is building. */
export const SLIPWAY_PUMP_PER_METRE = 50;

/**
 * The work a slipway puts into the ship it is building per metre of its
 * width, J/s: a kilogram a second takes about a thousand. Set so a Scavenger
 * comes off a slipway as wide as it in about three minutes, given the metal
 * and the charge.
 */
export const SLIPWAY_BUILD_PER_METRE = 5e4;

/**
 * How fast a slipway pushes a ship it lets go off, relative to its builder,
 * m/s: a stage separating, so it drifts clear before it lights its engines.
 */
export const SLIPWAY_PUSH = 2;

/** The longest a ship off a slipway keeps its engines off for fear of burning its builder, s. */
export const SLIPWAY_CLEAR_TIME = 30;

/**
 * A fighter bay's workshop per cubic metre, kg/m³: the machinery that mends and
 * builds its fighters, in what its slots and catapult leave of its interior
 * (`BayVolumes`). Its slots and runway are empty room and weigh nothing. As a
 * bay weighed when the whole of it counted as workshop.
 */
export const BAY_WORKSHOP_MASS_PER_VOLUME = 30;

/** How deep a fighter bay's catapult rail is sunk in its floor, metres: as wide as its fighter, and as long as its runway. */
export const CATAPULT_RAIL_DEPTH = 0.1;

/** A catapult rail's density, kg/m³: steel track, the shuttle and what drives it, packed into the floor. */
export const CATAPULT_DENSITY = 2000;

/**
 * What of a fighter bay's interior its fighter layout takes, m³: `empty`
 * room for its slots and its catapult's runway, which weighs nothing, and its
 * catapult's `rail`. What is left is workshop.
 */
export interface BayVolumes {
    readonly empty: number;
    readonly rail: number;
}

/** What is left of a fighter bay's `interior` for its workshop, m³, past `volumes`: all of it for a bay laid out for no fighter. */
export function bayWorkshop(interior: number, volumes: BayVolumes | undefined): number {
    return volumes === undefined ? interior : max(0, interior - volumes.empty - volumes.rail);
}

/** How thick each of a fighter bay's three walls is, as a share of its smaller side: as drawn, and as met. */
export const BAY_WALL_SHARE = 0.1;

/** How thick each of fighter bay `spec`'s walls is, metres (`BAY_WALL_SHARE`). */
export function bayWall(spec: ModuleSpec): number {
    return min(spec.length, spec.width) * BAY_WALL_SHARE;
}

/**
 * How thick a fighter bay's door is, as a share of its smaller side: half a
 * wall, across the front of the module, so the bay's inside stops short of
 * the front by as much and a closed door is seen.
 */
export const BAY_DOOR_SHARE = 0.05;

/** How thick fighter bay `spec`'s door is, metres (`BAY_DOOR_SHARE`). */
export function bayDoor(spec: ModuleSpec): number {
    return min(spec.length, spec.width) * BAY_DOOR_SHARE;
}

/**
 * How long a fighter bay's door takes to open or to close, s, for a door a
 * metre wide: a wider one takes longer, as the square root of its width,
 * since it has bigger motors (`bayDoorTime`).
 */
export const BAY_DOOR_TIME = 1;

/**
 * Fighter bay `spec`'s door `open` of the way open, as its four leaves, into
 * `out`: for each, its middle along the bay's facing and across it from the
 * module's middle and its direction along and across, then at `out[16]` how
 * long each leaf is. Each half of the door is two leaves folding out from flat
 * across the doorway: the outer hinged in the side wall, its face flush with
 * the module's side, and the inner hinged to it, its free edge running along
 * the door's line out to the wall's face. Open, they stand out from the wall
 * in a shallow V, clear of the doorway.
 */
export function bayDoorLeaves(spec: ModuleSpec, open: number, out: Float64Array): Float64Array {
    const door = bayDoor(spec);
    const front = spec.length / 2 - door / 2;
    const opening = (spec.width - 2 * bayWall(spec)) / 2;
    // The outer leaf's hinge, and how far out the inner's free edge runs: its middle onto the wall's face.
    const hinge = opening + bayWall(spec) - door / 2;
    const free = max(0, min(1, open)) * (opening + door / 2);
    const leaf = hinge / 2;
    // Where the two meet: out from the door's line, and across, from the middle.
    const gap = (hinge - free) / 2;
    const ahead = sqrt(max(0, leaf * leaf - gap * gap));
    const meet = (hinge + free) / 2;
    const s = ahead / leaf;
    const c = gap / leaf;
    let k = 0;
    for (let side = -1; side <= 1; side += 2) {
        // Out of the hinge to where they meet; then back to the door's line.
        out[k++] = front + ahead / 2;
        out[k++] = (side * (hinge + meet)) / 2;
        out[k++] = s;
        out[k++] = -side * c;
        out[k++] = front + ahead / 2;
        out[k++] = (side * (meet + free)) / 2;
        out[k++] = -s;
        out[k++] = -side * c;
    }
    out[16] = leaf;
    return out;
}

/** How long fighter bay `spec`'s door takes to open or to close, s (`BAY_DOOR_TIME`). */
export function bayDoorTime(spec: ModuleSpec): number {
    return BAY_DOOR_TIME * sqrt(max(0, spec.width - 2 * bayWall(spec)));
}

/** What a fighter bay pumps per metre of its door, kg/s, into the fighter it is filling. */
export const BAY_PUMP_PER_METRE = 50;

/**
 * Damage a fighter bay undoes per cubic metre of its interior, J/s, on the
 * fighters stowed in it: what it builds at too. A bay a deck high works ten
 * times as fast as a pad of the same floor (`PAD_REPAIR_PER_AREA`).
 */
export const BAY_WORK_PER_VOLUME = (10 * PAD_REPAIR_PER_AREA) / DECK_HEIGHT;

/**
 * The square of a bay's deck a robot's berth takes, metres a side: a bay has
 * as many as fit across its length and its width, in a grid.
 */
export const ROBOT_BERTH_PITCH = 2;

/**
 * Bay interior behind each berth at which a robot is built and refilled in
 * `ROBOT_BUILD_TIME` and `ROBOT_REFILL_TIME`, m³: more is quicker in proportion
 * (`berthRate`), less slower.
 */
export const ROBOT_BERTH_VOLUME = 10;

/** The companion's length and width against a repair robot's. */
export const COMPANION_SCALE = 1.5;
/** A module narrower than this either way is too small for a robot to stand on, m: it works on it from what it is welded to. */
export const ROBOT_ROOM_TO_STAND = 0.8;

/** How much quicker than a repair robot the companion builds, mends and takes apart. */
export const COMPANION_PACE = 5;

/** What the companion weighs and carries, metal and charge, against a repair robot: its size, cubed. */
export const COMPANION_BULK = COMPANION_SCALE * COMPANION_SCALE * COMPANION_SCALE;

/** The square of its core's deck the companion's berth takes, metres a side. */
export const COMPANION_BERTH = ROBOT_BERTH_PITCH * COMPANION_SCALE;

/** What a robot weighs, kg, counted in its bay's fittings. */
export const ROBOT_MASS = 300;

/** A robot bay's racks and charging gear per cubic metre of its interior, kg/m³. */
export const ROBOT_BAY_MASS_PER_VOLUME = 50;

/** The deck a robot needs to work on a module, m²: so many share one module, at least one, and the rest go elsewhere. */
export const ROBOT_WORK_AREA = 2;

/** How many robots may work on a module at once, by the area of its block (`ROBOT_WORK_AREA`). */
export function robotsOn(spec: ModuleSpec): number {
    const fit = roundDown((blockIn(spec).length * spec.width) / ROBOT_WORK_AREA);
    return fit > 1 ? fit : 1;
}

/** How fast a robot crawls over a module no more than `ROBOT_ROOM` across, as over a ship, carefully, m/s. */
export const ROBOT_SPEED = 2;

/** The fastest a robot runs over a broad module, as over an asteroid's rock, m/s. */
export const ROBOT_TOP_SPEED = 5;

/** Across a module past which a robot has room to run faster than `ROBOT_SPEED`, in proportion, m. */
export const ROBOT_ROOM = 10;

/** How fast a robot crosses a module, m/s: faster the broader it is, from `ROBOT_SPEED` up to `ROBOT_TOP_SPEED`. */
export function robotSpeedOver(spec: ModuleSpec): number {
    const across = spec.length < spec.width ? spec.length : spec.width;
    const speed = (ROBOT_SPEED * across) / ROBOT_ROOM;
    return speed < ROBOT_SPEED ? ROBOT_SPEED : speed > ROBOT_TOP_SPEED ? ROBOT_TOP_SPEED : speed;
}

/** Damage a robot undoes a second, J/s. */
export const ROBOT_REPAIR_RATE = 5e4;

/** Metal a robot carries out from its bay, kg. */
export const ROBOT_LOAD = 1000;

/** Charge a robot carries out from its bay, J. */
export const ROBOT_CHARGE = 5e7;

/** How long a bay takes to refill a robot, s. */
export const ROBOT_REFILL_TIME = 5;

/** How long a berth takes to build a robot, s, given the charge (`ROBOT_BUILD_ENERGY`). */
export const ROBOT_BUILD_TIME = 20;

/**
 * The charge building a robot takes, J, drawn from its bay's piece of hull as
 * the work goes on: what putting its weight of hull back takes a robot mending
 * one, `DAMAGE_ENERGY_PER_KG` over `ROBOT_MASS` at `REPAIR_ENERGY_PER_JOULE`.
 */
export const ROBOT_BUILD_ENERGY = 3e6;

/**
 * How many robots a bay keeps: one to a berth, or while its ship is moored to
 * a rock its `robotsPerBerth` to a berth, whole robots only. The extra work
 * the rock and wait there for a berth to come home to, so they are left on it
 * when the ship casts off.
 */
export function robotsKept(spec: ModuleSpec, stats: ModuleStats, moored: boolean): number {
    if (!moored) return stats.robots;
    const kept = roundDown(stats.robots * (spec.robotsPerBerth ?? 1));
    return kept > stats.robots ? kept : stats.robots;
}

/** What a robot berthed in a module weighs, kg. */
export function robotMassIn(spec: ModuleSpec): number {
    return isCompanionCore(spec) ? COMPANION_BULK * ROBOT_MASS : ROBOT_MASS;
}

/** The most charge a robot berthed in a module carries, J. */
export function robotChargeIn(spec: ModuleSpec): number {
    return isCompanionCore(spec) ? COMPANION_BULK * ROBOT_CHARGE : ROBOT_CHARGE;
}

/** How many berths a robot bay, or the companion's core, has along its length and across its width. */
export function berthGrid(spec: ModuleSpec): { across: number; down: number } {
    if (isCompanionCore(spec)) return { across: 1, down: 1 };
    return { across: roundDown(spec.length / ROBOT_BERTH_PITCH), down: roundDown(spec.width / ROBOT_BERTH_PITCH) };
}

/**
 * How fast a bay builds and refills its robots against the standard: the
 * interior behind each berth over `ROBOT_BERTH_VOLUME`. Nought for no berths.
 */
export function berthRate(stats: ModuleStats): number {
    return stats.robots > 0 ? stats.berths / stats.robots / ROBOT_BERTH_VOLUME : 0;
}

/**
 * A docking port's collar, clamps and coupling per square metre of its floor,
 * kg/m²: machinery like a claw's, without the jaws.
 */
export const PORT_MASS_PER_AREA = 200;

/** What a port pumps per metre of its face, kg/s, across a dock to another port. */
export const PORT_PUMP_PER_METRE = 250;

/**
 * Power a pad or a port passes across a dock per metre of its width, W/m:
 * a coupling's heavy cabling, as its pump is its plumbing.
 */
export const DOCK_POWER_PER_METRE = 1e6;

/**
 * Energy a battery holds per cubic metre inside its walls, J/m³: about a
 * supercapacitor's, well short of a chemical cell's, so a battery is a buffer
 * for a fight rather than a whole battle's worth of shooting.
 */
export const BATTERY_ENERGY_PER_VOLUME = 5e7;

/** A battery's cells per cubic metre inside its walls, kg/m³. */
export const BATTERY_MASS_PER_VOLUME = 1000;

/**
 * What a battery can pass in or out per square metre of its sides, W/m².
 *
 * By its sides, the perimeter times its depth, because that is where the
 * wiring is: storage grows with volume and the rate with the edge, so several
 * small batteries in the room of one big one hold less but deliver faster.
 */
export const BATTERY_POWER_PER_AREA = 1.5e6;

/**
 * What a generator makes per cubic metre inside its walls, W/m³. A reactor
 * that needs nothing and gives off nothing, which is all it is until fuel and
 * heat reach it.
 */
export const GENERATOR_POWER_PER_VOLUME = 1e6;

/** A generator's plant per cubic metre inside its walls, kg/m³: heavier than a battery's cells. */
export const GENERATOR_MASS_PER_VOLUME = 1500;

/**
 * Least a core's machinery can weigh, kg, however small the compartment.
 *
 * Every ship in this game is computer-flown, so a core is a processor, its
 * power supply and the aerials that reach the rest of the ship — which is why
 * the floor is low enough that half a metre square is a working control
 * centre and a fighter can carry one. It binds only below that, and the point
 * of having it at all is that a core cannot be shrunk to nothing.
 */
export const CORE_MINIMUM_FITTING_MASS = 25;

/**
 * Interior a core needs for itself, m³: one this size or smaller is all
 * computing. A bigger one computes with `computing` of its interior but never
 * less than this, and the rest is stores (`coreLayout`), so a bare core with one
 * engine can move (ROADMAP.md §8).
 */
export const CORE_COMPUTING_VOLUME = 0.5;

/** The share of a core's interior that computes when its layout does not say (`ModuleSpec.computing`). */
export const CORE_COMPUTING_SHARE = 0.1;

/**
 * How far a core with `CORE_COMPUTING_VOLUME` of computing reaches, metres.
 * The reach grows as computing to the power `CONTROL_EXPONENT` (`controlRadius`).
 */
export const CONTROL_REACH = 15;
export const CONTROL_EXPONENT = 0.3;

/**
 * Traverse torque the mount ring can deliver per kilogram of turret, N·m/kg.
 * A bigger turret gets a bigger ring, so the torque available grows with the
 * mass it has to shift; what it does not grow with is how that mass is spread,
 * which is why a long-barrelled gun is sluggish and a compact one is not.
 */
export const TRAVERSE_TORQUE_PER_KG = 2;

/**
 * Traverse torque per kilogram of a turret's traverse gear, N·m/kg. Its own
 * gear is what a turret's drive is, so `turning` is what buys its torque.
 * Set so that a turret at `TRAVERSE_GEAR_FRACTION` has `TRAVERSE_TORQUE_PER_KG`
 * of its whole mass, as before the knob.
 */
export const TRAVERSE_TORQUE_PER_GEAR_KG = TRAVERSE_TORQUE_PER_KG * (1 + 1 / TRAVERSE_GEAR_FRACTION);

/**
 * Traverse drive power per kilogram of turret, W/kg. With the torque above it
 * sets the drive's top rate, `power / torque`, which is the same for every
 * mount: both grow with the mass the drive is sized for, so a big mount is
 * slower off the mark but not slower once going. What tells mounts apart is
 * acceleration, which is why a heavy gun takes a long time to swing a long way
 * — about as long again for twice the size, rather than four times.
 *
 * 8 puts the top rate at four radians a second, a little over what a
 * close-in weapon trains at; only the smallest mounts ever reach it.
 */
export const TRAVERSE_POWER_PER_KG = 8;

/** The traverse drive's top rate, rad/s (`TRAVERSE_POWER_PER_KG`). */
export const TRAVERSE_TOP_RATE = TRAVERSE_POWER_PER_KG / TRAVERSE_TORQUE_PER_KG;

export type ModuleKind =
    | "structure"
    | "tank"
    | "core"
    | "engine"
    | "turret"
    | "beamTurret"
    | "hullGun"
    | "railGun"
    | "hullBeam"
    | "plasmaLance"
    | "claw"
    | "warhead"
    | "pad"
    | "port"
    | "hold"
    | "battery"
    | "generator"
    | "robotBay"
    | "slipway"
    | "fighterBay"
    /**
     * An asteroid's heart: a solid convex polygon, indestructible and on no
     * side, that carries a well and rides its rail. Not something a ship is
     * built of, so not among `MODULE_KINDS`.
     */
    | "kernel"
    /**
     * An asteroid's body: solid rock, a share of it ore and a share ice and the
     * rest worth nothing, wedged round a kernel or making up a minor asteroid.
     */
    | "rock";

/** The kinds a ship may be built of: none of an asteroid's. */
export type ShipModuleKind = Exclude<ModuleKind, "kernel" | "rock">;

/** How deep an asteroid's thick rock and kernel are, metres: past a deck, so they stand in both layers. */
export const ASTEROID_DEPTH = 10;

/** Density of an asteroid's rock, kg/m³. */
export const ROCK_DENSITY = 2500;

/**
 * How thick a seam between two pieces of rock is, as a weld goes, metres: a
 * hull plate's, so that rubble, loosely bound, comes apart no harder than a
 * hull does, however deep the rock. A first guess.
 */
export const ROCK_SEAM_THICKNESS = BASE_WALL_THICKNESS;

/**
 * Every archetype there is, in one order.
 *
 * A list rather than a set of literals repeated wherever one is needed: the
 * file format, a run's mutation weights, the weighted draw itself and the
 * flattener each want to walk the kinds, and four copies of the same list is
 * four places to forget when an archetype is added — which is a bug that
 * shows up as a valid ship being refused, or as a kind nothing ever builds.
 *
 * The order is load-bearing in two of them, so it is fixed here rather than
 * per caller: the draw walks it, and the flattener sorts by it.
 */
export const MODULE_KINDS: readonly ShipModuleKind[] = [
    "structure",
    "tank",
    "core",
    "engine",
    "turret",
    "beamTurret",
    "hullGun",
    "railGun",
    "hullBeam",
    "plasmaLance",
    "claw",
    "pad",
    "port",
    "hold",
    "battery",
    "generator",
    "robotBay",
    "slipway",
    "warhead",
    "fighterBay",
];

/**
 * One module in a layout: what it is, where it sits, and how big it is.
 *
 * Positions are in the blueprint's own frame with an arbitrary origin;
 * compiling a blueprint re-expresses them about the centre of mass.
 */
export interface ModuleSpec {
    kind: ModuleKind;
    /**
     * Which placement this is, kept through every edit and every mutation, so
     * one version of a design can be matched module by module to the next — the
     * refit question (ROADMAP.md §8 step 12). Unique in its blueprint, an
     * assembly's own included; one missing or repeated is given the next free
     * one (`settleIds`).
     */
    id?: number;
    /**
     * Where the middle of the module's block is, metres: for an engine or a hull
     * weapon, of the block without the bell or barrel reaching out of it
     * (`blockCentre`). `moduleCentre` is the middle of all of it, bell or barrel
     * included, and everything geometric goes through it.
     */
    x: number;
    y: number;
    /**
     * Which way it faces, radians, in the blueprint frame. This is the module's
     * local +x, the way whatever sticks out of it points: the bearing a turret
     * rests at, a hull weapon's barrel, and an engine's bell — so an engine
     * pushes the ship the opposite way.
     */
    angle?: number;
    /**
     * Extent along the facing, metres. For an engine or a hull weapon this is
     * the machinery block alone: the bell or barrel reaches out beyond it, and
     * is in the way of other modules all the same (`bodySpec`).
     */
    length: number;
    /** Extent across the facing, metres. */
    width: number;
    /**
     * Three corners, flat `x, y` pairs in the module's own frame, which make it
     * a **triangle** rather than the box its length and width describe. Hull and
     * store only (`canShape`), and absent on everything else.
     *
     * The corners are what the author places, one at a time, and the whole of
     * what the module is: its mass, its walls, what a shot crosses, what it is
     * welded to and what a turret cannot see past all come from them. What they
     * buy is a hull that can draw a prow — a shape a packing of rectangles can
     * only step towards — and they cost the two things a rectangle has that a
     * triangle does not: a face to grow by, and a face for something to stick
     * out of. That is why only the two archetypes with nothing protruding may
     * have them.
     *
     * **Centred on the triangle's own centroid and wound anticlockwise**
     * (`normalizeShape`), so `x`/`y` goes on meaning the middle the module's
     * mass acts at. `length` and `width` stay filled in as the box the corners
     * fit inside, for the format's sake — a refit, a mutation, the editor's
     * number boxes — and are derived rather than authored: that box is not
     * centred on the module's position, so nothing that asks where the matter is
     * may read them.
     */
    vertices?: readonly number[];
    /** A rock's share of ore and of ice, 0 to 1 each and no more than 1 together; the rest is worthless. */
    ore?: number;
    ice?: number;
    /**
     * Set on a spec that is already the body it makes (`bodySpec`): an engine's
     * or hull weapon's `length` then includes its bell or barrel. Never in a
     * file; what a compiled design holds.
     */
    body?: true;
    /**
     * Wall thickness multiplier, at least 1. Buying reinforcement buys armour
     * and structural strength, and pays for it in mass — which is the whole of
     * the armour trade-off.
     */
    reinforcement?: number;

    /**
     * How many barrels a turret has, or how many nozzles an engine has — the
     * editor calls it Nozzles there.
     *
     * The same number because it is the same idea: one mount's budget divided
     * between several outlets. `n` barrels divide a gun's bore and `n` nozzles
     * divide an engine's exit face, so neither count is free power. What a
     * cluster of small bells buys an engine is expansion — a narrow nozzle
     * collimates in less length than a wide one — and a flame combed into `n`
     * fingers rather than thrown as one sheet.
     */
    barrels?: number;

    /**
     * How long an engine's bell is, in widths of its exit, reaching out beyond
     * the machinery block `length` measures. `DEFAULT_NOZZLE_WIDTHS` when unsaid.
     *
     * In exit widths because that is what decides how well a bell collimates, so
     * the number means the same efficiency on any size of engine; a longer bell
     * is more aim, and more length to fit in. See `engineGeometry`.
     *
     * Zero is legal and is a rocket whose bell has blown off: gas thrown in
     * every direction, about half the thrust, and a flame that goes nowhere.
     */
    nozzle?: number;

    /**
     * How long a gun's barrels are, in calibres of its bore. A turret's run out
     * from its pivot; a hull gun's take that much of the module's length and
     * leave the rest as the block that loads them. The function of the same
     * name gives the default when unsaid.
     *
     * Length is muzzle energy, less so past `BARREL_CALIBRES`, and costs steel,
     * swing and — on a hull gun — rate of fire and traverse. Past that a barrel
     * needs bracing, so each calibre costs more, and nothing may exceed
     * `MAX_BARREL_CALIBRES`. Guns only: a laser's housing has one best depth.
     */
    barrelCalibres?: number;

    /**
     * How far a claw's arms reach out of its block, metres; `clawReach` gives
     * the default when unsaid. Longer arms sink further in before they close,
     * so take a heavier or faster ship, and weigh more. A claw only.
     */
    reach?: number;

    /**
     * A multiple of the bore its archetype's rule gives a gun, from a turret's
     * dome or a hull mount's face: 1 when unsaid, up to `MAX_BORE`. More bore
     * is a heavier shell, a heavier barrel and a slower load, so it is a trade
     * against rate of fire rather than free weight of metal. Guns only.
     */
    bore?: number;

    /**
     * How far a weapon may train either way from where it rests, radians, up
     * to all the way round. When unsaid, all the way round for a turret and
     * none for a hull mount, which is then fixed. What the ship itself is in
     * the way of still applies on top. Weapons only; a hull mount is built
     * for it (`hullMountStep`), and a rail gun and a lance never train.
     *
     * What it costs is where the two archetypes differ, and the difference is
     * the machine rather than the rule. A turret's ring goes all the way round
     * whatever it is told to do with it, so limiting one is programming and
     * weighs exactly the same. A hull weapon's bed is built for the arc it
     * sweeps, so a narrower one is a simpler machine and a lighter one — and a
     * mount told to train nothing at all is a gun welded to the ship, which is
     * how a very light hull carries a very large bore.
     */
    traverse?: number;
    /**
     * A turret's traverse gear, as a share of the rest of the mount
     * (`TRAVERSE_GEAR_FRACTION` unless set). More gear is more torque, so a
     * quicker swing, and it weighs what it is; it also takes room from the
     * loading gear, or a beam's bank, so a gun reloads slower and a beam holds
     * on for less. Turrets only.
     */
    turning?: number;

    /**
     * How long before it would reach its aim point a gun's round bursts,
     * seconds. `DEFAULT_FUSE` when absent. Zero bursts at the aim point, which
     * still counts on a miss or on what is behind the target. A shell only
     * (`firesShells`).
     */
    fuse?: number;
    /**
     * How many fragments a gun's round bursts into. `DEFAULT_FRAGMENTS` when
     * absent; one or fewer fires solid shot, all metal and never bursting. A
     * projectile gun only (`readsFuse`).
     */
    fragments?: number;
    /**
     * How fast the fragments leave the burst, m/s. `DEFAULT_BURST_SPEED` when
     * absent. Faster needs more of the shell to be charge, so a lighter shell.
     * A shell only.
     */
    burstSpeed?: number;
    /**
     * How wide a warhead throws its fragments, radians, centred on its facing,
     * and the same again behind: `PI` or more all round, down to a narrow cone.
     * `DEFAULT_WARHEAD_SPREAD` when absent. A warhead only.
     */
    spread?: number;

    /**
     * What this mount goes after, where it differs from its archetype's default.
     *
     * Only the differences, and the rest comes from the kind rather than from
     * the hull: a mount answers "which of the things I can train on do I
     * shoot", which is not the question its ship answers about where to fly,
     * and `focusWeight` is what ties the two together. This is what makes a
     * close-in mount a close-in mount — "go for something a twentieth my ship's
     * mass" on the same hull whose main battery wants something its own size —
     * rather than a second kind of turret.
     */
    targeting?: Partial<Targeting>;

    /**
     * Whether this engine is pointed at things on purpose. Engines only.
     *
     * An exhaust burns whatever stands in it whoever meant it to (`exhaust.ts`),
     * so this changes nothing about what a plume *does* — it changes when the
     * engine burns. A weapon engine lights up on its own account the moment an
     * enemy is close enough behind it to take a real share of the flame, whether
     * or not the pilot wanted thrust just then, and the ship wears the push.
     *
     * A flag rather than a kind of module, because an engine used this way is
     * the same engine: it is still what moves the ship, still costs what an
     * engine costs, and can still be the only thing holding a heading. What a
     * designer is choosing is a *role* for a mount already on the hull.
     */
    weapon?: boolean;

    /**
     * Whether this weapon is part of the ship's main battery: a gun, a beam, or
     * an engine marked as a weapon. Main unless set false, so a designer marks
     * the secondaries.
     *
     * A ship flies to its main guns' reach and is armed while one of them works,
     * so losing its point defence does not make it think itself harmless. One
     * with every weapon secondary, a carrier, has no main armament at all.
     */
    main?: boolean;

    /**
     * Whether this module is free of the deck's depth (`moduleThickness`):
     * as deep as it is across, rather than held to `DECK_HEIGHT`. Nothing to a
     * module no more than a deck across, which is as deep as it is wide either
     * way (`canThicken`) — **except a kind that `inheritsDepth`**, which may
     * always be marked.
     *
     * What is thick stands up through the weapons layer as well as the hull
     * (`inWeaponsLayer`). Thick structure is cover: it stops turret fire at whatever
     * is behind it. A thick hull weapon or engine gets a wider barrel or
     * nozzle, and machinery that keeps growing with the square of the width. It
     * pays in wall, in turrets being able to reach it, and in the arcs of every
     * turret it stands in front of.
     *
     * **Most modules take their depth from what they are welded to**
     * (`inheritsDepth`), up to a deck, and a thick one without that limit, which is
     * the whole of why a plate narrower than a deck may be marked at all. Held
     * to its own width, a strip of plating laid along a thick module would stand
     * a third as high as the thing it was meant to be covering and stop nothing
     * aimed at it — so a thick plate is as deep as the deepest module it
     * touches, and no thinner than it would have been on its own. It is paid for
     * at that depth: a plate standing as high as a citadel has a citadel's area
     * of wall to carry, so applique armour costs what the steel in it costs.
     *
     * A neighbour offers the depth it has *of its own* and never one it
     * borrowed, so depth does not travel: a run of plating over a hull stands as
     * high as whatever is under each part of it rather than carrying the best
     * module's depth along the run.
     */
    thick?: boolean;
    /**
     * An engine with a magnetic nozzle: a ring at the end of its bell that,
     * powered, aims and expands the jet better than a bell can. It takes the
     * end of the nozzle's length, so unpowered its short bell does both worse.
     */
    magnetic?: boolean;
    /**
     * A plasma lance kept charged and ready, leaking power and fuel as it
     * waits, rather than charged only once it is on target.
     */
    ready?: boolean;

    /**
     * How thick a self-sealing lining is inside the walls, metres; zero or absent
     * for none. A tank or a core only. Thicker closes a hole faster and closes a
     * wider one (`SEAL_SPEED`, `SEAL_REACH`), and weighs more and holds less.
     */
    sealing?: number;

    /**
     * Which tanks an engine draws on first: the highest priority among those it
     * is connected to, and the next once they are dry. A whole number, zero when
     * absent. A tank or a core only. So a drop tank outboard can be emptied
     * before the one buried behind the armour.
     */
    drainPriority?: number;

    /**
     * How long a refit leaves this gun the metal to go on firing for, s: its
     * robots build only with what is over what every working gun is left. Zero
     * leaves it none; `AMMO_RESERVE` when absent. A gun that fires rounds only.
     */
    ammoReserve?: number;

    /**
     * How soon this part gets its ship's fuel, metal and charge when there is
     * not enough to go round, and how soon it is mended: a higher priority is
     * served in full before a lower one gets any. A whole number; absent, its
     * kind's (`partPriority`).
     */
    priority?: number;

    /**
     * How full it starts, 0 to 1: all of it when absent. A tank or a core
     * only. A ship sent out part full weighs less, so it costs less of a budget,
     * and has to find the rest — from a wreck, or a carrier.
     */
    fill?: number;

    /**
     * The share of a core's interior that computes, 0 to 1, rather than holding
     * stores: more reaches further (`controlRadius`). `CORE_COMPUTING_SHARE`
     * when absent. A core only, and moot on one no bigger than
     * `CORE_COMPUTING_VOLUME`, which is all computing.
     */
    computing?: number;
    /**
     * How a core shares its room past its computing between fuel, metal, a
     * generator and a battery, as weights, at least 0, scaled to fill it. One
     * left out takes its default (`CORE_FUEL_SHARE` and the rest), stepped in
     * only once it would be worth having (`CORE_FUEL_LEAST` and the rest); one
     * set is kept however small, and 0 leaves it out, with its complexity. A core only.
     */
    fuelShare?: number;
    /**
     * Whether a core can bring its fighter down onto a friend's pad, to be
     * filled or mended there. True when absent. A fighter none of whose working
     * cores has it never lands, and its core is simpler by
     * `LANDING_GEAR_COMPLEXITY`; it is still built on a pad and launched from
     * one. A core only, and only on a fighter: on any other ship it is dropped
     * when the design is compiled, since nothing else lands on a pad.
     */
    landingGear?: boolean;
    holdShare?: number;
    generatorShare?: number;
    batteryShare?: number;

    /**
     * What this part's usual interval between acquiring targets is divided by
     * (`sim/rethink.ts`): a gun or beam's own, a core's its ship's. A whole
     * number from 1, the default, to `MAX_TARGET_RATE`, each step past the
     * first adding `TARGET_RATE_COMPLEXITY`.
     */
    targetRate?: number;
    /**
     * Whether this is the player's core in the campaign (campaign/campaign.allium):
     * one of a kind, with the companion's berth in the middle of it, taking the
     * room of `COMPANION_BERTH`. A ship has one at most, and a refit neither
     * takes it down nor builds one. Not a knob of evolution's, since nothing
     * else may be built with one (DECISIONS.md). A core only.
     */
    companion?: boolean;
    /**
     * How many robots a robot bay keeps for each of its berths while its ship
     * is moored to a rock, at least one, and one when absent (`robotsKept`).
     * A robot bay only.
     */
    robotsPerBerth?: number;

    /**
     * What this pad, fighter bay or slipway builds, by name: the ship's own, or
     * one in the blueprint's `hangar`. For a pad or bay the fighter it sets out
     * with (`docked`) and builds (`keep`).
     */
    craft?: string;
    /**
     * What sets out aboard: for a pad, whether its `craft` sets out docked on
     * it; for a fighter bay, how many set out stowed in it, up to what it holds
     * (`bayHolds`), `true` reading as one. A pad or fighter bay only.
     */
    docked?: boolean | number;
    /**
     * How many fighters a fighter bay has room for, each in a slot the size of
     * its `craft`; what is left of its inside past them and its catapult is
     * workshop, which mends and builds them (`bayLayout`). As many as fit
     * beside its catapult by default. How many it sets out with is `docked`.
     */
    slots?: number;
    /**
     * How far a fighter bay's catapult reaches in from its door, as a share of
     * the way from one fighter's length to the whole bay: longer launches
     * faster, at the cost of room for slots and workshop (`bayLayout`). The
     * whole bay, 1, is the default; none, 0, is just enough to give a fighter a
     * push out.
     */
    catapult?: number;
    /**
     * How many of its `fighter` the pad keeps in the fight, building one from a
     * core whenever it has fewer, counting the one it set out with. A pad only;
     * none for 0, the default.
     */
    keep?: number;
    /**
     * Which way the ship a slipway builds lies on it, radians from the
     * slipway's facing to the ship's: 0, the default, builds it bow first, and
     * a quarter turn builds it side first, for a ship shorter than it is wide.
     * A slipway only.
     */
    craftAngle?: number;
    /**
     * Whether this pad or slipway lays down a new craft only while its ship's
     * claw holds something, and a slipway works only then, its claw holding on
     * until what it builds is let go: a miner that builds where it mines, held
     * still, rather than flying about with half a ship on its stern.
     */
    buildAnchored?: boolean;

    /**
     * Why this module is here, in the author's own words. Carried through the
     * file format and the editor, and ignored by every scaling law.
     *
     * It exists because the alternative is losing the reasoning: a layout's
     * numbers say what a ship is and never why it was drawn that way, and a
     * comment in a source file does not survive being edited by a tool.
     */
    notes?: string;
    /** Keys its file carried that nothing reads, kept to be written back (`UnreadKeys`). */
    unread?: UnreadKeys;
}

export enum GunType {
    Projectile = 0,
    Beam = 1,
}

/**
 * What a shell scatters when it bursts — absent on solid shot and on a beam.
 *
 * It is what a gun is loaded with rather than what it is, so it is filled in
 * by `loaded` beside the other things the shell changes about the round.
 */
export interface BurstStats {
    /** How many fragments one round bursts into. */
    fragments: number;
    /** How wide one fragment is, metres. */
    fragmentWidth: number;
    /** How far they have spread by the time the burst reaches the aim point, metres. */
    radius: number;
}

/** What a gun derived from a turret module's geometry can do. */
export interface GunStats {
    /** What type of gun is this, projectile, beam etc. */
    type: GunType;
    /** Bore diameter, metres. */
    calibre: number;
    /** Muzzle to breech, metres. */
    barrelLength: number;
    /**
     * How much of each barrel is braced, metres, out from its root: what it
     * runs past `BARREL_CALIBRES`. Zero for a barrel that holds itself up.
     */
    braceLength: number;
    /** Width of each strip of bracing, metres. */
    braceWidth: number;
    /** Number of barrels. */
    barrelCount: number;
    /** Centre-to-centre distance between adjacent barrels across the mount, metres. */
    barrelSpacing: number;
    /** Mass of one round, kg. */
    roundMass: number;
    /** The metal in a round, kg: all of it, less a shell's bursting charge. */
    casing: number;
    /** Fuel burnt to fire a round, kg. */
    propellant: number;
    /** Charge each shot draws as the mount reloads, J: a beam's burst, a rail gun's round or a lance's field. */
    shotEnergy: number;
    /** How far a plasma lance's pulse reaches, metres; zero for any other weapon. */
    plasmaReach: number;
    /** What a plasma lance's jet pushes back with while it fires, newtons. */
    jetThrust: number;
    /** What a rail gun's capacitor bank holds, J: a volley or more. Zero for a gun that charges each shot as it reloads. */
    bankEnergy: number;
    /** How fast a rail gun's block charges its bank, watts. */
    bankPower: number;
    /** Muzzle velocity, m/s. */
    muzzleSpeed: number;
    /** Kinetic energy of one round at the muzzle, joules. */
    muzzleEnergy: number;
    /** How far its rounds stray from the barrel's line, undamaged: one standard deviation, radians. Zero for a beam. */
    scatter: number;
    /** beam power at the muzzle, watts. */
    beamPower: number;
    /** Seconds spent reloading between shots: after a beam's burst, not including it, and between a rail gun's volleys. */
    cycleTime: number;
    /** Seconds a beam stays on. */
    beamOnTime: number;
    /** What its shell bursts into, or null for solid shot and for a beam. */
    burst: BurstStats | null;
}

/** Fuel a gun draws for each round, kg: its propellant and any bursting charge. */
export function shotFuel(gun: GunStats): number {
    return gun.propellant + gun.roundMass - gun.casing;
}

/** Metal a gun loads for each shot, kg: a round's casing, or a rail gun's volley of them; none for a beam. */
export function shotMetal(gun: GunStats): number {
    return gun.type === GunType.Projectile ? gun.casing * (gun.bankEnergy > 0 ? gun.barrelCount : 1) : 0;
}

/** Charge a mount draws for each shot, J. */
export function shotCharge(gun: GunStats): number {
    return gun.shotEnergy;
}

/** The charge a volley draws from a rail gun's bank, J: a round from every barrel. */
export function volleyCharge(gun: GunStats): number {
    return gun.barrelCount * gun.shotEnergy;
}

/**
 * Seconds from one shot to the next, sustained: a beam's burst, then its
 * reload; a rail gun's round, as fast as its bank charges or it loads.
 */
export function firingPeriod(gun: GunStats): number {
    if (gun.type === GunType.Beam) return gun.beamOnTime + gun.cycleTime;
    if (!(gun.bankPower > 0)) return gun.cycleTime;
    const charging = volleyCharge(gun) / gun.bankPower;
    return (charging > gun.cycleTime ? charging : gun.cycleTime) / gun.barrelCount;
}

/** How long a refit leaves a gun the metal to go on firing for where it does not say (`ModuleSpec.ammoReserve`), s. */
export const AMMO_RESERVE = 10;

/** Seconds of firing a refit leaves this gun the metal for (`ModuleSpec.ammoReserve`). */
export function ammoReserveOf(spec: ModuleSpec): number {
    return spec.ammoReserve ?? AMMO_RESERVE;
}

/** The metal a refit leaves for a gun made to `spec`, kg: at least a shot's, unless it is to be left none. */
export function ammoKept(gun: GunStats, spec: ModuleSpec): number {
    const shot = shotMetal(gun);
    const seconds = ammoReserveOf(spec);
    return shot > 0 && seconds > 0 ? max(shot, (seconds * gun.casing) / firingPeriod(gun)) : 0;
}

/** Everything the scaling laws derive from a module's geometry. */
export interface ModuleStats {
    /**
     * How deep the module is, metres — `moduleThickness`, measured in the layout
     * it sits in, so a thick plate's borrowed depth is recorded here rather than
     * worked out again. What is deeper than `DECK_HEIGHT` stands in the weapons
     * layer, and a severed chunk keeps the depth it was built with.
     */
    thickness: number;
    /** Wall thickness after reinforcement, metres. Also the armour it presents. */
    wallThickness: number;
    /** Volume of structural material in the walls, m³. */
    wallVolume: number;
    /** Mass of that structure, kg. */
    structureMass: number;
    /** Mass of the archetype's machinery and fittings, kg. */
    fittingMass: number;
    /** Structure plus fittings, kg. */
    mass: number;
    /** Floor area left inside the walls, m². What a store can hold. */
    capacity: number;
    /**
     * Moment of inertia about the module's own centre, kg·m². The box formula
     * in the plane for the module itself — the deck height does not enter a
     * rotation about the vertical axis — plus each barrel as a rod running out
     * from that centre, which is where a turret's sluggishness comes from.
     */
    inertia: number;
    /**
     * How far the module's centre of mass sits from its centre, metres, along
     * the way its box is laid out (`boxAngle`): ahead into a hull mount's
     * barrel or towards an engine's block. Zero for a module whose mass is
     * spread evenly, and for a turret, whose barrels go round.
     */
    massAlong: number;
    /**
     * Damage the module absorbs before it stops working. Its structure mass in
     * kilograms — matter is what stops a shell, so there is no separate
     * toughness constant to invent. A destroyed module keeps that matter and
     * goes on stopping shells (DESIGN.md §4); this is only the threshold at
     * which it stops *functioning*.
     */
    hitPoints: number;
    /** Thrust at full throttle, newtons. Zero unless the module is an engine. */
    thrust: number;
    /**
     * How fast the exhaust leaves along the axis, m/s: thrust per kilogram of
     * fuel a second. Zero unless the module is an engine.
     */
    exhaustVelocity: number;
    /** Power a magnetic nozzle draws at full throttle, watts. Zero for any other module. */
    ringPower: number;
    /** Fuel the module holds when full, kg, counted in `mass`. Zero unless it is a tank. */
    fuel: number;
    /** Metal the module holds when full, kg, counted in `mass`. Zero unless it is a hold. */
    metal: number;
    /** Self-sealing lining inside the walls, metres; zero for none. */
    lining: number;
    /** Volume inside the walls and the lining, m³. */
    interior: number;
    /** Gun derived from the mount, or null unless the module is a weapon. */
    gun: GunStats | null;
    /**
     * Mass of the gear that trains this weapon, kg, and zero for everything
     * else. Part of `fittingMass`, named separately because it is the one part
     * of a mount that its *arc* decides rather than its bore.
     */
    traverseMass: number;
    /**
     * Moment the traverse drive has to swing, about the point it swings it,
     * kg·m². A turret's dome and barrels about its centre, a hull mount's
     * barrels alone about their root — which is why a gun let into a hull
     * trains briskly through the very little arc it has — and the whole module
     * for anything else.
     */
    swingInertia: number;
    /** Fuel a claw, a pad or a port pumps across what it holds, kg/s. Zero for anything else. */
    pumpRate: number;
    /** Energy the module holds when full, J. Zero unless it is a battery or a core. */
    charge: number;
    /** The most it can take in or give out, W. Zero unless it is a battery or a core. */
    chargeRate: number;
    /** What it makes, W. Zero unless it is a generator or a core. */
    generation: number;
    /** Robots it berths. Zero unless it is a robot bay, or the companion's core. */
    robots: number;
    /** What those robots weigh, kg. */
    robotMass: number;
    /** The room behind those berths, m³ (`berthRate`). */
    berths: number;
    /** How intricate it is to make or mend (`complexityOf`), in units of `COMPLEXITY_WORK`. */
    complexity: number;
    /** How far a core controls modules from its centre, metres (`controlRadius`); zero for anything else. */
    controlRadius: number;
}

/**
 * How far a triangle's corners may average off the module's own position
 * before the layout is refused, metres.
 *
 * A micron, which is a hundred-thousandth of the smallest module anyone draws
 * and far above the last-bit noise a turned frame leaves. It is not a
 * tolerance for sloppy authoring: a file whose corners do not average to the
 * position it declares is one where the mass acts somewhere other than where
 * every other law thinks the module is, and that disagreement is invisible
 * until a ship flies crabwise.
 */
const CENTROID_TOLERANCE = 1e-6;

/**
 * Why a module cannot exist, or null if it can.
 *
 * Separate from `moduleStats` so that an editor can report the problem rather
 * than catch an exception, and so the reasons live in one place.
 */
export function moduleProblem(spec: ModuleSpec): string | null {
    if (!(spec.length > 0) || !(spec.width > 0)) {
        return `${spec.kind}: length and width must be positive, got ${spec.length}x${spec.width}`;
    }
    if (spec.kind === "fighterBay" && !(min(spec.length, spec.width) > DECK_HEIGHT)) {
        return `hangar: must be more than a deck (${DECK_HEIGHT} m) across both ways, for fighters to fly into`;
    }
    if (isCompanionCore(spec) && !(min(spec.length, spec.width) >= COMPANION_BERTH + 2 * BASE_WALL_THICKNESS * (spec.reinforcement ?? 1))) {
        return `core: too small for the companion's berth, which is ${COMPANION_BERTH} m across`;
    }
    if (spec.vertices !== undefined) {
        // Not dormant the way a bell is: a shape nothing reads is a module drawn
        // as something other than what it weighs, so the kind has to admit it
        // rather than carry it until a refit back.
        if (!canShape(spec.kind)) {
            return `${spec.kind}: only structure, tanks and holds may be given corners`;
        }
        const [fewest, most] = cornersAllowed(spec.kind);
        const corners = spec.vertices.length / 2;
        if (spec.vertices.length % 2 !== 0 || corners < fewest || corners > most) {
            const wanted = fewest === most ? `${fewest}` : `${fewest} to ${most}`;
            return `${spec.kind}: a shaped module takes ${wanted} corners as x,y pairs, got ${corners}`;
        }
        for (const value of spec.vertices) {
            if (!Number.isFinite(value)) return `${spec.kind}: a corner is not a number`;
        }
        if (polygonArea(spec.vertices) <= 0) {
            return `${spec.kind}: corners in a line enclose nothing`;
        }
        if ((spec.kind === "kernel" || spec.kind === "rock") && !isConvexAnticlockwise(spec.vertices)) {
            return `${spec.kind}: corners must make a convex outline, wound anticlockwise`;
        }
        // The centroid is the module's position, which is what keeps `x`/`y`
        // meaning the same thing it means for a box (`normalizeShape`).
        const centroid = { x: 0, y: 0 };
        polygonCentroid(spec.vertices, centroid);
        if (abs(centroid.x) > CENTROID_TOLERANCE || abs(centroid.y) > CENTROID_TOLERANCE) {
            return `${spec.kind}: corners must be centred on the module's own middle`;
        }
    }
    const ore = spec.ore ?? 0;
    const ice = spec.ice ?? 0;
    if (!(ore >= 0) || !(ice >= 0) || !(ore + ice <= 1)) {
        return `${spec.kind}: ore and ice are shares, at least 0 and together no more than 1, got ${ore} and ${ice}`;
    }
    const reinforcement = spec.reinforcement ?? 1;
    if (!(reinforcement >= 1)) {
        return `${spec.kind}: reinforcement must be at least 1, got ${reinforcement}`;
    }
    if (spec.barrels !== undefined && countsOutlets(spec.kind)) {
        // Whole barrels only. A fractional count divides the calibre and the cycle
        // time perfectly happily, so nothing downstream complains — but the firing
        // order steps through it modulo the count, landing on positions between
        // barrels, while a renderer counting whole barrels draws a different number
        // from the one the gun fires out of.
        if (!(spec.barrels >= 1) || !Number.isInteger(spec.barrels)) {
            return `${spec.kind}: barrels must be a whole number of at least 1, got ${spec.barrels}`;
        }
    }
    if (spec.nozzle !== undefined) {
        // No bell at all is legal, and a bad engine; a long one is held in check
        // by what it runs into rather than by a rule of its own.
        if (!(spec.nozzle >= 0) || !Number.isFinite(spec.nozzle)) {
            return `${spec.kind}: nozzle must be at least 0 exit widths, got ${spec.nozzle}`;
        }
        // On a kind that does not read it the value is dormant — kept against a
        // refit back rather than refused, see `readsNozzle` — so only the range
        // applies there.
    }
    if (spec.barrelCalibres !== undefined) {
        // Dormant on a kind that does not read it, as a bell is: only the range.
        // A rail gun's says how far its rails reach beyond the block, which may be not at all.
        const rail = spec.kind === "railGun";
        if (!(rail ? spec.barrelCalibres >= 0 : spec.barrelCalibres > 0) || !(spec.barrelCalibres <= MAX_BARREL_CALIBRES)) {
            return `${spec.kind}: barrel must be ${rail ? "at least" : "more than"} 0 and at most ${MAX_BARREL_CALIBRES} calibres, got ${spec.barrelCalibres}`;
        }
    }
    if (spec.reach !== undefined && !(spec.reach > 0 && spec.reach <= MAX_CLAW_REACH)) {
        // Dormant on a kind that does not read it, as a barrel's length is: only the range.
        return `${spec.kind}: reach must be more than 0 and at most ${MAX_CLAW_REACH} m, got ${spec.reach}`;
    }
    if (spec.bore !== undefined && !(spec.bore > 0 && spec.bore <= MAX_BORE)) {
        // Dormant on a kind that does not read it, as a barrel's length is: only the range.
        return `${spec.kind}: bore must be more than 0 and at most ${MAX_BORE} times its archetype's, got ${spec.bore}`;
    }
    if (spec.traverse !== undefined && !(spec.traverse >= 0)) {
        // Dormant on a kind that does not train, as a bell is on a gun mount: only
        // the range applies there. See `isWeaponMount`.
        return `${spec.kind}: traverse must be at least 0, got ${spec.traverse}`;
    }
    if (spec.turning !== undefined && !(spec.turning > 0 && spec.turning <= MAX_TURNING)) {
        return `${spec.kind}: turning must be above 0 and at most ${MAX_TURNING}, got ${spec.turning}`;
    }
    if (spec.fuse !== undefined && !(spec.fuse >= 0)) {
        return `${spec.kind}: fuse must be at least 0, got ${spec.fuse}`;
    }
    if (spec.fragments !== undefined && !(Number.isInteger(spec.fragments) && spec.fragments >= 0 && spec.fragments <= MAX_FRAGMENTS)) {
        return `${spec.kind}: fragments must be a whole number from 0 to ${MAX_FRAGMENTS}, got ${spec.fragments}`;
    }
    if (spec.sealing !== undefined && !(spec.sealing >= 0)) {
        return `${spec.kind}: sealing must be at least 0, got ${spec.sealing}`;
    }
    if (spec.fill !== undefined && !(spec.fill >= 0 && spec.fill <= 1)) {
        return `${spec.kind}: fill must be from 0 to 1, got ${spec.fill}`;
    }
    if (spec.computing !== undefined && !(spec.computing >= 0 && spec.computing <= 1)) {
        return `${spec.kind}: computing must be from 0 to 1, got ${spec.computing}`;
    }
    for (const key of CORE_SHARE_KEYS) {
        const share = spec[key];
        if (share !== undefined && !(share >= 0 && Number.isFinite(share))) return `${spec.kind}: ${key} must be at least 0, got ${share}`;
    }
    if (spec.robotsPerBerth !== undefined && !(spec.robotsPerBerth >= 1 && Number.isFinite(spec.robotsPerBerth))) {
        return `${spec.kind}: robots per berth must be at least 1, got ${spec.robotsPerBerth}`;
    }
    if (spec.slots !== undefined && !(Number.isInteger(spec.slots) && spec.slots >= 1)) {
        return `${spec.kind}: slots must be a whole number of at least 1, got ${spec.slots}`;
    }
    if (spec.catapult !== undefined && !(spec.catapult >= 0 && spec.catapult <= 1)) {
        return `${spec.kind}: catapult must be from 0 to 1, got ${spec.catapult}`;
    }
    if (spec.priority !== undefined && !Number.isInteger(spec.priority)) {
        return `${spec.kind}: priority must be a whole number, got ${spec.priority}`;
    }
    if (spec.drainPriority !== undefined && !Number.isInteger(spec.drainPriority)) {
        return `${spec.kind}: drain priority must be a whole number, got ${spec.drainPriority}`;
    }
    if (spec.ammoReserve !== undefined && !(spec.ammoReserve >= 0 && spec.ammoReserve < Infinity)) {
        return `${spec.kind}: ammo reserve must be at least 0 seconds, got ${spec.ammoReserve}`;
    }
    if (
        spec.targetRate !== undefined &&
        !(Number.isInteger(spec.targetRate) && spec.targetRate >= 1 && spec.targetRate <= MAX_TARGET_RATE)
    ) {
        return `${spec.kind}: target rate must be a whole number from 1 to ${MAX_TARGET_RATE}, got ${spec.targetRate}`;
    }
    if (spec.spread !== undefined && !(spec.spread >= 0 && spec.spread <= TAU)) {
        return `${spec.kind}: spread must be from 0 to a full turn, got ${spec.spread}`;
    }
    if (spec.burstSpeed !== undefined && !(spec.burstSpeed > 0)) {
        return `${spec.kind}: burst speed must be more than 0, got ${spec.burstSpeed}`;
    }
    const thickness = BASE_WALL_THICKNESS * reinforcement;
    // For an engine it is the machinery block that has to be a box: the bell is
    // meant to be open at both ends. This is also what makes "all nozzle"
    // impossible by running out of block rather than by a rule of its own.
    const boxLength =
        spec.kind === "engine"
            ? engineGeometry(spec).machineryLength
            : isHullMount(spec.kind)
              ? hullMountGeometry(spec).blockLength
              : spec.length;
    const smallest = boxLength < spec.width ? boxLength : spec.width;
    const thick = moduleThickness(spec);
    const limiting = smallest < thick ? smallest : thick;
    if (2 * thickness >= limiting) {
        return `${spec.kind}: walls ${thickness.toFixed(3)} m thick leave no interior in a ` + `${boxLength}x${spec.width} m module`;
    }
    if (2 * (thickness + liningOf(spec)) >= limiting) {
        return `${spec.kind}: a ${(liningOf(spec) * 1000).toFixed(0)} mm sealing lining leaves no room inside`;
    }
    if (isHullMount(spec.kind)) {
        // Outlets with no bore left are nothing at all.
        if (!(hullMountGeometry(spec).outletWidth > 0)) return `${spec.kind}: ${spec.barrels ?? 1} outlets leave no bore`;
    }
    if (spec.kind === "engine") {
        // Its widest throat, which a short enough bell has: a long one only narrows it to what its skin leaves.
        const { exitWidth } = engineGeometry(spec);
        const throatWidth = exitWidth * MOST_THROAT_SHARE;
        const skin = thickness * NOZZLE_SKIN_FRACTION;
        if (2 * skin >= throatWidth) {
            return (
                `${spec.kind}: ${spec.barrels ?? 1} nozzles across ${spec.width} m leave a ` +
                `${throatWidth.toFixed(3)} m throat, which is all skin`
            );
        }
        if (exitWidth <= 0) return `${spec.kind}: nozzles leave no exit`;
    }
    return null;
}

/** The scaling laws, applied. Throws if the module could not exist. */
/**
 * How big a module is to something shooting at it: half its diagonal.
 *
 * A bounding circle rather than the box, because what asks is gunnery, where
 * a target's *angular* size is the question and a box has no single one — it
 * depends which way the module is turned relative to the gun. The circle is
 * the box's worst case, so a weapon judging whether it would hit is generous
 * by at most the difference between a square and the circle round it, and
 * generous in the direction of a shot that lands somewhere on the ship rather
 * than one held back over a rounding.
 */
export function moduleRadius(spec: ModuleSpec): number {
    spec = bodySpec(spec);
    const triangle = shapeOf(spec);
    // A triangle's furthest corner, which is exact rather than conservative:
    // the box round it is not centred on it, so the box's half-diagonal is
    // neither a bound nor a useful approximation of one.
    if (triangle !== null) return triangleRadius(triangle);
    return sqrt(spec.length * spec.length + spec.width * spec.width) / 2;
}

/** Whether a kind has something reaching out of its block: a bell, a barrel or a claw's arms. */
function protrudes(kind: ModuleKind): boolean {
    // A plasma lance's prongs are the whole of it, with nothing out past them.
    return kind === "engine" || kind === "claw" || (isHullMount(kind) && kind !== "plasmaLance");
}

/** How long an engine's bell is, metres: so many exit widths. */
function bellLength(spec: ModuleSpec): number {
    return (spec.nozzle ?? DEFAULT_NOZZLE_WIDTHS) * moduleThickness(spec);
}

/**
 * A module as the body it makes: for an engine or a hull weapon, its block with
 * the bell or barrel that reaches out of it, as one box.
 *
 * **A layout says how big the block is; everything that asks where the matter
 * is asks this.** An author sizes the machinery, and the barrel or bell is
 * whatever its own numbers make it — so no length can leave a gun no room to
 * load from. But the barrel is still there: it is in the way of other modules,
 * it stops shells and it reaches out to the hull's bounding circle, so
 * outlines, centres and stats are all taken of the body.
 *
 * Marked, so a body is never extended twice, and every geometric question in
 * this file asks it first: a layout's spec and a compiled one can be handed
 * to any of them. Kinds with nothing protruding are their own body.
 */
export function bodySpec(spec: ModuleSpec): ModuleSpec {
    if (spec.body === true || !protrudes(spec.kind)) return spec;
    if (spec.kind === "engine") {
        // The bell goes on the end it faces, against the way it pushes; laid out at
        // `boxAngle`, so an aft engine moves along x alone.
        const bell = bellLength(spec);
        const angle = boxAngle(spec);
        return {
            ...spec,
            length: spec.length + bell,
            x: spec.x - cos(angle) * bell * 0.5,
            y: spec.y - sin(angle) * bell * 0.5,
            body: true,
        };
    }
    const barrel = spec.kind === "claw" ? clawReach(spec) : hullBarrelLength(spec);
    const angle = spec.angle ?? 0;
    return {
        ...spec,
        length: spec.length + barrel,
        x: spec.x + cos(angle) * barrel * 0.5,
        y: spec.y + sin(angle) * barrel * 0.5,
        body: true,
    };
}

/**
 * The middle of a module's block: what a layout's own box is drawn about, and
 * so what the editor and the mutation operators move and resize. For anything
 * with nothing protruding it is `moduleCentre`.
 */
export function blockCentre(spec: ModuleSpec): { x: number; y: number } {
    const block = spec.body === true ? weldBox(spec) : spec;
    return { x: block.x, y: block.y };
}

/**
 * Where a module's body sits: the middle of its block, and of the bell or
 * barrel reaching out of it — see `ModuleSpec.x`.
 *
 * Everything that asks a geometric question about a module goes through this:
 * its corners, what it overlaps, what it blocks, where its mass acts, and
 * where it is drawn. A caller that reads `spec.x` directly for any of those is
 * asking where its block is and using the answer for all of it, which for an
 * engine or a hull weapon is off by half its bell or barrel.
 */
export function moduleCentre(spec: ModuleSpec): { x: number; y: number } {
    spec = bodySpec(spec);
    return { x: spec.x, y: spec.y };
}

/** Where a module's mass acts: its centre (`moduleCentre`), moved `stats.massAlong` along its box. */
export function massCentre(spec: ModuleSpec, stats: Pick<ModuleStats, "massAlong">): { x: number; y: number } {
    const centre = moduleCentre(spec);
    if (stats.massAlong === 0) return centre;
    const angle = boxAngle(bodySpec(spec));
    return { x: centre.x + cos(angle) * stats.massAlong, y: centre.y + sin(angle) * stats.massAlong };
}

/**
 * The angle a module's box is laid out at, which is its facing for every kind
 * but an engine: an engine's box is laid out along the way it pushes, half a
 * turn from its facing.
 *
 * The same box either way, but not the same arithmetic. The usual engine faces
 * aft, and `sin(PI)` is 1.2e-16 rather than 0, so laying its box out at its
 * facing would put last-bit noise into every aft engine's corners — enough to
 * turn a flush joint into an overlap, and to lean a symmetric ship off its
 * spine. Laid out at the way it pushes, an aft engine is at exactly 0. So
 * every geometric question about a module's box asks this, not `angle`.
 */
export function boxAngle(spec: ModuleSpec): number {
    const angle = spec.angle ?? 0;
    if (spec.kind !== "engine") return angle;
    const turned = angle + PI;
    return turned > PI ? turned - 2 * PI : turned;
}

/**
 * A module's corners with every face pushed `margin` metres outward, written
 * into `out` as x,y pairs, and how many there are.
 *
 * What a tolerance means geometrically: two modules count as touching when
 * each grown by half of one has reached the other. Grown by its *own* faces
 * rather than by a disc, so a box grows into a box — which is the arithmetic
 * the layout rules have always done — and a triangle keeps its corners sharp
 * instead of gaining three rounded ones a layout could then be welded by.
 *
 * A margin large enough to collapse a triangle leaves the module unchanged,
 * since a tolerance is never meant to be a size.
 */
export function grownOutline(spec: ModuleSpec, margin: number, out: number[]): number {
    spec = bodySpec(spec);
    const triangle = shapeOf(spec);
    if (triangle !== null) {
        const grown = insetTriangle(triangle, -margin);
        return moduleOutline(grown === null ? spec : { ...spec, vertices: grown }, out);
    }
    const grown: ModuleSpec = {
        ...spec,
        length: spec.length + 2 * margin,
        width: spec.width + 2 * margin,
    };
    return moduleOutline(grown, out);
}

/**
 * The module given these three corners, in its own frame, and moved so they
 * stay where the caller put them — or null if they enclose nothing, or the
 * kind may not be shaped.
 *
 * **The only way a triangle enters a layout.** The corners are re-centred on
 * their own centroid and the module is moved by the same amount, so dragging
 * one corner leaves the other two exactly where they were on the ship while
 * `x`/`y` goes on being the middle. `length` and `width` are refilled as the
 * box the corners fit inside, which keeps them derived rather than stale.
 *
 * Passing `null` for the corners makes the module the box they fitted inside,
 * which is how a triangle is squared off again.
 */
export function shapeModule(spec: ModuleSpec, vertices: readonly number[] | null): ModuleSpec | null {
    if (vertices === null) {
        const squared = { ...spec };
        const triangle = shapeOf(spec);
        delete squared.vertices;
        if (triangle === null) return squared;
        // The box the corners fitted inside, left where that box was. A triangle's
        // centroid is not the middle of that box, so leaving the position alone
        // would slide the module as it squared off.
        const bounds = triangleBounds(triangle);
        const angle = spec.angle ?? 0;
        const c = cos(angle);
        const s = sin(angle);
        squared.length = bounds.length;
        squared.width = bounds.width;
        squared.x = tidy(spec.x + bounds.x * c - bounds.y * s);
        squared.y = tidy(spec.y + bounds.x * s + bounds.y * c);
        return squared;
    }
    if (!canShape(spec.kind)) return null;
    const shape = normalizeShape(vertices);
    if (shape === null) return null;
    const angle = spec.angle ?? 0;
    const c = cos(angle);
    const s = sin(angle);
    const bounds = triangleBounds(shape.vertices);
    return {
        ...spec,
        // The shift is in the module's own frame; its position is in the layout's.
        x: tidy(spec.x + shape.dx * c - shape.dy * s),
        y: tidy(spec.y + shape.dx * s + shape.dy * c),
        length: bounds.length,
        width: bounds.width,
        vertices: shape.vertices,
    };
}

/**
 * A module's corners in the frame its layout is written in, written into `out`
 * as x,y pairs, and how many there are.
 *
 * **The one place a module turns into geometry.** Everything that asks a
 * geometric question — what a shot crosses, what two modules overlap along,
 * what a turret cannot see past, what the renderer fills — comes through here,
 * so a box and a triangle are the same question asked of a different number of
 * corners rather than two code paths that can drift apart. A caller that
 * rebuilds a rectangle from `length` and `width` instead draws a module the
 * simulation does not have.
 *
 * A box gives its four corners about the middle of the box, which an engine's
 * position is not; a triangle gives its three about its centroid, which its
 * position is. Both come out wound anticlockwise, so `outlineAxes` can take
 * the outward normals of either.
 *
 * `out` is written in place and truncated to the count, so a caller that keeps
 * one array across a loop allocates nothing (non-negotiable 4).
 */
export function moduleOutline(spec: ModuleSpec, out: number[]): number {
    spec = bodySpec(spec);
    const angle = boxAngle(spec);
    const c = cos(angle);
    const s = sin(angle);
    // Its body's middle, as `moduleCentre` gives it, read here without making a point of it.
    const midX = spec.x;
    const midY = spec.y;
    const triangle = shapeOf(spec);

    if (triangle !== null) {
        for (let i = 0; i < triangle.length; i += 2) {
            const x = triangle[i]!;
            const y = triangle[i + 1]!;
            out[i] = midX + x * c - y * s;
            out[i + 1] = midY + x * s + y * c;
        }
        out.length = triangle.length;
        return triangle.length / 2;
    }

    const hl = spec.length * 0.5;
    const hw = spec.width * 0.5;
    // (+l,-w), (+l,+w), (-l,+w), (-l,-w): wound anticlockwise, as a triangle is
    // stored, so that `outlineAxes` takes outward normals from either — and
    // starting on the bow face, so a box's two axes come out along its length
    // and then across it, which is the order the layout rules try them in.
    for (let i = 0; i < MAX_CORNERS; i++) {
        const dl = i < 2 ? hl : -hl;
        const dw = i === 0 || i === 3 ? -hw : hw;
        out[i * 2] = midX + dl * c - dw * s;
        out[i * 2 + 1] = midY + dl * s + dw * c;
    }
    out.length = MAX_CORNERS * 2;
    return MAX_CORNERS;
}

/**
 * The module as another kind, in the same box.
 *
 * The block's centre is what is kept (`blockCentre`), which is its position
 * for every kind.
 *
 * The facing is kept: every kind faces the way whatever sticks out of it
 * points, so what faced out of the ship still does. `turn` is any rotation
 * the caller wants on top.
 *
 * Fields the new kind does not read are kept, so swapping back restores them.
 */
export function refitModule(spec: ModuleSpec, to: ModuleKind, turn = 0): ModuleSpec {
    const centre = blockCentre(spec);
    const next: ModuleSpec = { ...spec, kind: to };
    // What sets out aboard: a pad says whether one does, a fighter bay how many.
    if (to === "pad" && typeof next.docked === "number") next.docked = next.docked > 0;
    if (to === "fighterBay" && next.docked === true) next.docked = 1;
    // Corners are the one field a refit cannot keep dormant: a kind with a bell
    // or a barrel coming out of a face has to have the face. The module becomes
    // the box its corners fitted inside, which is the same room on the hull.
    if (next.vertices !== undefined && !canShape(to)) delete next.vertices;
    if (turn !== 0) {
        // Folded into (-π, π], so a file says 180 rather than 540 after a few turns.
        let angle = (spec.angle ?? 0) + turn;
        while (angle > PI) angle -= 2 * PI;
        while (angle <= -PI) angle += 2 * PI;
        next.angle = angle;
    }
    const placed = blockCentre({ ...next, x: 0, y: 0 });
    next.x = tidy(centre.x - placed.x);
    next.y = tidy(centre.y - placed.y);
    return next;
}

/** Rounds away the last-bit noise a turn leaves, so a file does not gain 1e-16s. */
function tidy(value: number): number {
    const tidied = round(value * 1e9) / 1e9;
    return tidied === 0 ? 0 : tidied;
}

/**
 * An engine's two halves, and what the bell's shape does to the gas.
 *
 * An engine is a machinery block with a bell on the back of it. The block is
 * the structural part — it holds the chamber and the pumps, it is what the
 * engine is welded to the ship by, and it is what the mounting rule asks
 * about. The bell is sheet metal in the exhaust: it weighs little, it can be
 * bolted to nothing, and its *length* is the only thing that makes an engine
 * more than a hole with gas coming out of it.
 *
 * **Expansion is the whole trade.** Gas leaving a bell of half-angle `a`
 * keeps `(1 + cos a) / 2` of its momentum along the axis and throws the rest
 * sideways — the standard divergence correction, and the reason a real nozzle
 * is a long cone rather than a short flare. A bare throat is `a = 90°` and
 * loses half of everything; lengthening the bell recovers it, steeply at
 * first and then barely, so the first metre of bell is worth a great deal and
 * the fifth is worth almost nothing. That curve is the parameter's answer to
 * "why not make it all nozzle": a long bell costs length and structure for a
 * gain that has already been had.
 *
 * It is also why nozzle *count* interacts with it. Dividing the exit face
 * between `n` bells makes each one `n` times narrower, and a narrow bell
 * collimates in a fraction of the length — so a cluster is how a stubby
 * engine gets a good nozzle, and there is a reason to choose it beyond how
 * the flame is shaped.
 *
 * Expansion buys efficiency as well as thrust, from the same number: see
 * `engineExhaustVelocity`.
 */
export interface EngineGeometry {
    /** Nozzles across the exit face, at least one. */
    nozzles: number;
    /** The bell's share of the module's length, 0 to 1. */
    share: number;
    /** Length of the machinery block, metres. Always positive. */
    machineryLength: number;
    /** Length of the bell, metres. Zero for a throat with nothing on it. */
    nozzleLength: number;
    /** The share of the face each nozzle sits in, metres, centre to centre. */
    pitch: number;
    /** Exit width of one nozzle, metres: as wide as it is deep, so no wider than its pitch. */
    exitWidth: number;
    /** Exit height of every nozzle, metres: the engine's thickness. */
    exitHeight: number;
    /** Throat width of one nozzle, metres. */
    throatWidth: number;
    /** Bell half-angle, radians. A right angle when there is no bell. */
    halfAngle: number;
    /** Momentum kept along the axis, `(1 + cos a) / 2`: 0.5 to 1; through a powered magnetic nozzle, as a bell `MAGNETIC_BELL_REACH` times as long. */
    divergence: number;
    /** What the bell alone keeps: `divergence`, but for a magnetic nozzle unpowered. */
    bellDivergence: number;
    /** Length of the bell proper, metres: short of `nozzleLength` by a magnetic nozzle's ring and gap. */
    bellLength: number;
    /** Exit area over throat area: how far the bell expands its gas, which `expansion` turns into exhaust speed; through a powered magnetic nozzle, how far its field does. */
    areaRatio: number;
    /** The share of its thrust a magnetic engine keeps with its ring unpowered, aimed and expanded by its bell alone; 1 for any other engine. */
    unpowered: number;
}

/** Whether `magnetic` means anything on this kind. */
export function readsMagnetic(kind: ModuleKind): boolean {
    return kind === "engine";
}

/**
 * Whether this is an engine with a magnetic nozzle: set so, and with a nozzle
 * for its ring to stand on. With none, there is no ring, and it is a plain engine.
 */
export function isMagnetic(spec: ModuleSpec): boolean {
    return readsMagnetic(spec.kind) && spec.magnetic === true && (spec.nozzle ?? DEFAULT_NOZZLE_WIDTHS) > 0;
}

/** An engine's halves and its bell geometry. Engines only. */
export function engineGeometry(spec: ModuleSpec): EngineGeometry {
    spec = bodySpec(spec);
    const nozzles = spec.barrels ?? 1;
    const nozzleLength = bellLength(spec);
    const magnetic = isMagnetic(spec);
    const share = nozzleLength / spec.length;
    const pitch = spec.width / nozzles;
    // Square: a thin engine's bell is held to a deck both ways.
    const exitHeight = moduleThickness(spec);
    const exitWidth = exitHeight;
    // The throat narrows behind the exit at the wall's slope, as far as the bell reaches; no wider than the most
    // share, so a short bell steepens instead, and no narrower than the least, nor than its own skin allows.
    const skin = BASE_WALL_THICKNESS * (spec.reinforcement ?? 1) * NOZZLE_SKIN_FRACTION;
    const narrowest = max(exitWidth * LEAST_THROAT_SHARE, 3 * skin);
    const widest = exitWidth * MOST_THROAT_SHARE;
    const narrowed = exitWidth - 2 * nozzleLength * NOZZLE_WALL_SLOPE;
    // A ring's field is the nozzle, so its throat stays widest: the field does the expanding the walls would.
    const throatWidth = magnetic ? widest : narrowed > widest ? widest : narrowed < narrowest ? min(narrowest, widest) : narrowed;
    const bellRatio = (exitWidth / throatWidth) * (exitWidth / throatWidth);
    // Past the exit, as a wall at the bell's slope would over `MAGNETIC_BELL_REACH` times the nozzle's length.
    const fieldExit = exitWidth + 2 * nozzleLength * MAGNETIC_BELL_REACH * NOZZLE_WALL_SLOPE;
    const areaRatio = magnetic ? (fieldExit / throatWidth) * (fieldExit / throatWidth) : bellRatio;
    // How far the wall has to travel sideways over the bell's length.
    const flare = (exitWidth - throatWidth) * 0.5;
    // A ring's bell flares at the wall's slope, as a plain one does, and the ring and its gap take the rest:
    // at least `RING_SHARE` of the nozzle, so a short one's bell steepens instead.
    const bell = magnetic ? min(flare / NOZZLE_WALL_SLOPE, nozzleLength * (1 - RING_SHARE)) : nozzleLength;
    const halfAngle = atan2(flare, bell);
    // cos of that angle without going back through a trig function, and exactly
    // zero rather than nearly so when there is no bell at all.
    const aimed = (length: number): number => (length > 0 ? length / sqrt(length * length + flare * flare) : 0);
    const axial = aimed(bell);
    // A powered ring aims the jet as a plain bell `MAGNETIC_BELL_REACH` times the whole nozzle's length would.
    const divergence = magnetic ? (1 + aimed(nozzleLength * MAGNETIC_BELL_REACH)) * 0.5 : (1 + axial) * 0.5;
    const bellDivergence = (1 + axial) * 0.5;
    return {
        nozzles,
        share,
        machineryLength: spec.length - nozzleLength,
        nozzleLength,
        pitch,
        exitWidth,
        exitHeight,
        throatWidth,
        halfAngle,
        divergence,
        bellDivergence,
        bellLength: bell,
        areaRatio,
        unpowered: magnetic ? (bellDivergence * expansion(bellRatio)) / (divergence * expansion(areaRatio)) : 1,
    };
}

/**
 * How fast an exhaust expanded through `areaRatio` (exit over throat) leaves,
 * as a share of how fast it would leave expanded without end: the ideal
 * relations for a gas of `GAMMA`. With it 1.2, the exit's Mach number `m`
 * gives the area ratio as `((1 + m²/10) / 1.1)^5.5 / m` and the speed as
 * `√(m² / (10 + m²))`, so only square roots are needed; the Mach number is
 * found by halving, as the ratio rises with it from 1 at the throat.
 */
export function expansion(areaRatio: number): number {
    const ratioAt = (m: number): number => {
        const x = (1 + (m * m * (GAMMA - 1)) / 2) / ((GAMMA + 1) / 2);
        const x5 = x * x * x * x * x;
        return (x5 * sqrt(x)) / m;
    };
    let lo = 1;
    let hi = 40;
    if (!(areaRatio > 1)) hi = 1;
    for (let k = 0; k < 60 && hi > lo; k++) {
        const mid = (lo + hi) / 2;
        if (ratioAt(mid) < areaRatio) lo = mid;
        else hi = mid;
    }
    const m = (lo + hi) / 2;
    return sqrt((m * m) / (2 / (GAMMA - 1) + m * m));
}

/** `expansion` at `NOZZLE_THROAT_FRACTION`'s area ratio: what `EXHAUST_VELOCITY` and `THRUST_PER_EXIT_AREA` are measured at. */
const REFERENCE_EXPANSION = expansion(1 / (NOZZLE_THROAT_FRACTION * NOZZLE_THROAT_FRACTION));

/**
 * How fast an engine's exhaust leaves along its axis, m/s.
 *
 * `EXHAUST_VELOCITY`, less what the bell throws sideways — the same
 * `divergence` that costs it thrust, since gas going the wrong way pushes
 * nothing whatever it was fed — and less what a small throat loses to its
 * walls. A long bell on a big throat is the efficient engine.
 */
export function engineExhaustVelocity(geometry: EngineGeometry): number {
    const small = SMALL_ENGINE_THROAT / (SMALL_ENGINE_THROAT + engineSize(geometry));
    const fed = isPressureFed(geometry) ? PRESSURE_FED_EXHAUST : 1;
    const expanded = expansion(geometry.areaRatio) / REFERENCE_EXPANSION;
    return EXHAUST_VELOCITY * expanded * geometry.divergence * (1 - SMALL_ENGINE_LOSS * small) * fed;
}

/** An exhaust velocity as a specific impulse, seconds. */
export function specificImpulse(exhaustVelocity: number): number {
    return exhaustVelocity / STANDARD_GRAVITY;
}

/**
 * The machinery block as a box in its own right, for the questions that are
 * about how the engine is *held on*: what it overlaps, what it is welded to.
 * Its body without the bell, at the end of it away from the way it faces.
 */
export function engineMachinery(spec: ModuleSpec): ModuleSpec {
    spec = bodySpec(spec);
    const length = engineGeometry(spec).machineryLength;
    const angle = boxAngle(spec);
    const bell = (spec.length - length) * 0.5;
    return { ...spec, length, x: spec.x + cos(angle) * bell, y: spec.y + sin(angle) * bell };
}

/**
 * Where one nozzle's axis sits across the exit face, metres from the middle.
 *
 * Each at the middle of its share of the face. They tile it when they are
 * no deeper than a deck, and sit apart on a thin engine wider than that.
 */
export function nozzleOffset(geometry: EngineGeometry, index: number): number {
    return (index - (geometry.nozzles - 1) * 0.5) * geometry.pitch;
}

/**
 * Material in an engine's bells, m³.
 *
 * Every bell is an open-ended tapered duct: two flanks running down the slant
 * and a roof and floor spanning the taper, in skin a fraction of hull plate
 * thick. Nothing is enclosed, which is the point — a bell holds no cargo, has
 * no interior to hollow out, and weighs a small fraction of what the same
 * length of machinery block does.
 */
function nozzleSkinVolume(geometry: EngineGeometry, wallThickness: number): number {
    const { nozzles, nozzleLength, exitWidth, exitHeight, throatWidth } = geometry;
    if (!(nozzleLength > 0)) return 0;
    const flare = (exitWidth - throatWidth) * 0.5;
    const slant = sqrt(nozzleLength * nozzleLength + flare * flare);
    const meanWidth = (exitWidth + throatWidth) * 0.5;
    const area = 2 * slant * exitHeight + 2 * meanWidth * nozzleLength;
    return area * wallThickness * NOZZLE_SKIN_FRACTION * nozzles;
}

/**
 * An engine's moment about its own centre, kg·m².
 *
 * Two pieces sitting at different places along the engine, so the box formula
 * over the whole declared length would be wrong twice over: it puts the heavy
 * machinery further aft than it is, and it treats a light bell as though it
 * were packed as densely as the block. A cluster of bells is spread across the
 * face as well, which the single-box formula cannot see at all.
 */
function engineInertia(spec: ModuleSpec, geometry: EngineGeometry, blockMass: number, skinMass: number): number {
    const { machineryLength, nozzleLength, nozzles, exitWidth } = geometry;
    // Both pieces are measured from the middle of the whole engine, which is
    // half a bell ahead of the block's middle and half a block behind the
    // bells'.
    const blockOffset = nozzleLength * 0.5;
    const bellOffset = machineryLength * 0.5;
    let inertia = (blockMass * (machineryLength * machineryLength + spec.width * spec.width)) / 12 + blockMass * blockOffset * blockOffset;

    const perBell = skinMass / nozzles;
    for (let i = 0; i < nozzles; i++) {
        const across = nozzleOffset(geometry, i);
        inertia +=
            (perBell * (nozzleLength * nozzleLength + exitWidth * exitWidth)) / 12 + perBell * (bellOffset * bellOffset + across * across);
    }
    return inertia;
}

/** An engine's block and bells' mass times how far each sits from its middle, towards the block, as `engineInertia` places them. */
function engineMoment(geometry: EngineGeometry, blockMass: number, skinMass: number): number {
    return blockMass * geometry.nozzleLength * 0.5 - skinMass * geometry.machineryLength * 0.5;
}

/**
 * A hull mount's two halves, and where its barrel trains from.
 *
 * A hull weapon is a **block with a barrel out of the front of it**, which is
 * the same shape an engine is and the opposite way round: the block holds the
 * breech, the loading gear or the capacitor bank, and it is the only part that
 * may be welded to anything. The barrel is out in the open and welds to
 * nothing, which is what stops a designer using a gun as a girder.
 *
 * **It trains about the point where the two meet**, not about the middle of
 * the module, because that is where the trunnions of such a mount are: the
 * block does not move and only the tube swings. So a hull gun trains quickly,
 * there being very little to swing, through whatever arc it is built for
 * (`traverse`, and `hullMountStep` for what that builds).
 */
export interface HullMountGeometry {
    /** Barrels or lenses across the face, at least one. */
    outlets: number;
    /** The barrel's share of the module's length. */
    share: number;
    /** Length of the block, metres. Always positive. */
    blockLength: number;
    /** Length of the barrel or lens housing, metres. */
    barrelLength: number;
    /**
     * How far it reaches out of the block, metres: a gun's barrel, or a beam's
     * lenses out on their stalks (`BEAM_STALK_SHARE`).
     */
    reach: number;
    /** Width of one barrel or lens, metres, after `HULL_BARREL_WIDTH_CAP`. */
    outletWidth: number;
    /** Centre to centre, metres: the face in `outlets + 1` gaps, as a turret's barrels. Zero for one. */
    outletSpacing: number;
    /** Across the whole row, outer edge to outer edge, metres. What swings in the opening. */
    barrelWidth: number;
    /** How far ahead of the module's centre the barrels pivot, metres: the block's front face. */
    pivot: number;
    /**
     * How far ahead of the module's centre the mount trains, metres: a gun's
     * barrel root, where its barrels share one mantlet; for a beam, the middle of
     * its lenses, each turning about its own centre out on a stalk.
     */
    trains: number;
    /** From where it trains to where a shot leaves, metres. */
    muzzle: number;
    /**
     * How far a pillbox's cap, a half ellipse as wide as the block, stands out
     * of the block's face, metres (`PILLBOX_CAP_LEAST`). Zero on any other step.
     */
    cap: number;
    /**
     * The cap as it collides: `PILLBOX_CAP_CORNERS` corners, anticlockwise,
     * `along, across` pairs from the middle of the block's face. Empty on any
     * other step.
     */
    capCorners: readonly number[];
    /**
     * How far ahead of the block's face a platform's turret stands, metres:
     * half the mount's width, so the platform is as long as it is wide. Zero on
     * any other step.
     */
    standoff: number;
    /**
     * The radius of a platform's curved front, centred on its turret, metres:
     * half the block's width, the module reaching out past a barrel shorter than
     * that to take it in. Zero on any other step.
     */
    platform: number;
    /** A platform turret's dome, metres (`PLATFORM_DOME_SHARE`). Zero on any other step. */
    dome: number;
    /**
     * How far either way a platform's turret may train before its barrels meet
     * its own block, radians; all the way round on any other step.
     */
    blockArc: number;
}

/** A hull mount's outlets and barrel, which its length does not enter into. */
function hullOutlets(spec: ModuleSpec): {
    outlets: number;
    outletWidth: number;
    outletSpacing: number;
    barrelWidth: number;
    barrelLength: number;
    reach: number;
} {
    const outlets = countsOutlets(spec.kind) ? (spec.barrels ?? 1) : 1;
    // What a single outlet would be, and each of several split the way a
    // turret splits it: tubes divide the bore, so each is `1/n` as wide; lenses
    // divide the optic's area, and rails their bank, so each is about `1/√n` as wide.
    const single = isHullBeam(spec.kind)
        ? HULL_APERTURE_FRACTION * spec.width
        : BARREL_OUTER_CALIBRES * HULL_CALIBRE_FRACTION * spec.width * boreScale(spec);
    const each = isHullBeam(spec.kind) || spec.kind === "railGun" ? single / sqrt(outlets) : single / outlets;
    // Spread across the face as a turret's barrels are, one gap outboard of
    // each end, so neighbours stand apart rather than touching.
    const outletSpacing = outlets > 1 ? spec.width / (outlets + 1) : 0;
    // No wider than the opening leaves room for, nor than the mount is deep:
    // an outlet is always a cylinder the hull can hold.
    const opening = HULL_BARREL_WIDTH_CAP * (outlets > 1 ? outletSpacing : spec.width);
    const depth = moduleThickness(spec);
    const cap = opening < depth ? opening : depth;
    const outletWidth = each < cap ? each : cap;
    const barrelWidth = (outlets - 1) * outletSpacing + outletWidth;
    // A gun's barrel is as many calibres as it says; a lens housing is as deep
    // as a turret's, since a shallower one is better in every way.
    const barrelLength =
        spec.kind === "plasmaLance"
            ? 0
            : isHullBeam(spec.kind)
              ? outletWidth * BEAM_EMITTER_APERTURES
              : (barrelCalibres(spec) * outletWidth) / BARREL_OUTER_CALIBRES;
    // A fixed beam's emitter sits straight on its block, with no stalk; a
    // platform's turret stands half the block's width ahead of it, and the
    // module reaches to its muzzle or the platform's front, whichever is further.
    const step = hullMountStep(spec);
    const reach =
        step === "stalk"
            ? barrelLength * (1 + BEAM_STALK_SHARE)
            : step === "platform"
              ? spec.width * 0.5 + max(barrelLength, spec.width * 0.5)
              : barrelLength;
    return { outlets, outletWidth, outletSpacing, barrelWidth, barrelLength, reach };
}

/** How far a hull mount's barrel or lens housing reaches out of its block, metres. */
function hullBarrelLength(spec: ModuleSpec): number {
    return hullOutlets(spec).reach;
}

/** A hull mount's halves and its outlets. */
export function hullMountGeometry(spec: ModuleSpec): HullMountGeometry {
    spec = bodySpec(spec);
    const { outlets, outletWidth, outletSpacing, barrelWidth, barrelLength, reach: out } = hullOutlets(spec);
    const share = out / spec.length;
    const blockLength = spec.length - out;
    const pivot = spec.length * 0.5 - out;

    const step = hullMountStep(spec);
    const halfWidth = spec.width * 0.5;
    const cap = step === "pillbox" ? pillboxCap(askedTraverse(spec), halfWidth, barrelWidth * 0.5, barrelLength) : 0;
    const standoff = step === "platform" ? halfWidth : 0;
    return {
        cap,
        capCorners: cap > 0 ? halfEllipse(cap, halfWidth, PILLBOX_CAP_CORNERS) : [],
        standoff,
        platform: step === "platform" ? halfWidth : 0,
        dome: step === "platform" ? halfWidth * PLATFORM_DOME_SHARE : 0,
        blockArc: step === "platform" ? blockArcOf(standoff, halfWidth, barrelLength, barrelWidth * 0.5) : FULL_TRAVERSE,
        outlets,
        share,
        blockLength,
        barrelLength,
        reach: out,
        outletWidth,
        outletSpacing,
        barrelWidth,
        pivot,
        trains: isHullBeam(spec.kind) ? pivot + out - barrelLength * 0.5 : pivot + standoff,
        // A lance's pulse starts at the back of the gap between its prongs.
        muzzle:
            spec.kind === "plasmaLance"
                ? -spec.length * 0.5 + spec.length * LANCE_BASE_SHARE - (pivot + out - barrelLength * 0.5)
                : isHullBeam(spec.kind)
                  ? barrelLength * 0.5
                  : barrelLength,
    };
}

/**
 * How far a pillbox's cap stands out for an arc of `arc` either way on a block
 * `halfWidth` either side, its row of barrels `halfRow` either side of their
 * line and `length` long: as the arc shows, deep enough that the row's roots
 * stay under it swung all the way, and no deeper than the block is wide; then
 * squashed for a short barrel, and never less than the least.
 */
function pillboxCap(arc: number, halfWidth: number, halfRow: number, length: number): number {
    const shown = halfWidth * sin(arc);
    // A root's outer corner, `halfRow` out and swung through `arc`, inside the ellipse.
    const across = halfRow * cos(arc);
    const room = 1 - (across * across) / (halfWidth * halfWidth);
    const roots = room > 0 ? (halfRow * sin(arc)) / sqrt(room) : halfWidth;
    const wanted = min(halfWidth, max(shown, roots), length * PILLBOX_CAP_SHARE);
    const least = halfWidth * PILLBOX_CAP_LEAST;
    return wanted > least ? wanted : least;
}

/** `corners` points round a half ellipse `along` out and `across` either side, from `(0, -across)` to `(0, across)`. */
function halfEllipse(along: number, across: number, corners: number): number[] {
    const out: number[] = [];
    for (let k = 0; k < corners; k++) {
        const a = -PI / 2 + (k / (corners - 1)) * PI;
        out.push(cos(a) * along, sin(a) * across);
    }
    return out;
}

/**
 * How far either way a turret `standoff` ahead of a block `halfWidth` either
 * side of its axis may train before a row of barrels `length` long and
 * `halfRow` either side of its line meets the block, radians.
 *
 * A barrel long enough to reach the block's front corner stops with its side
 * against it; a shorter one swings on past the corner until its muzzle meets
 * the face; one too short to reach even the face goes all the way round.
 */
function blockArcOf(standoff: number, halfWidth: number, length: number, halfRow: number): number {
    const corner = sqrt(standoff * standoff + halfWidth * halfWidth);
    const clear = (gap: number, at: number): number => {
        const share = at > 0 ? gap / at : 1;
        return asin(share < 1 ? share : 1);
    };
    const arc =
        length >= corner
            ? PI - atan2(halfWidth, standoff) - clear(halfRow, corner)
            : length > standoff
              ? PI - atan2(sqrt(length * length - standoff * standoff), standoff) - clear(halfRow, length)
              : FULL_TRAVERSE;
    return arc > 0 ? arc : 0;
}

/**
 * The arc either way a hull mount had in files before its arc was a setting
 * (`blueprintFile.ts`, format 3 and earlier), radians: as far as its barrel
 * could swing before its corner met the edge of its opening, held to 30°.
 */
export function legacyHullTraverse(spec: ModuleSpec): number {
    const { barrelWidth, barrelLength } = hullMountGeometry(spec);
    const cap = 30 * (PI / 180);
    const half = barrelWidth * 0.5;
    const radius = sqrt(barrelLength * barrelLength + half * half);
    const corner = atan2(half, barrelLength);
    const reach = spec.width * 0.5;
    const limit = radius > reach ? asin(reach / radius) - corner : cap;
    return limit > 0 ? (limit < cap ? limit : cap) : 0;
}

/**
 * Whether this kind is a gun let into a hull: a hull gun, or a rail gun, which
 * is one whose rails throw solid shot on power rather than powder on fuel. The
 * two share a block, a barrel out of its face and every law that sizes them.
 */
export function isHullGun(kind: ModuleKind): boolean {
    return kind === "hullGun" || kind === "railGun";
}

/** Whether `fuse` means anything on this kind: a gun that fires rounds. */
export function readsFuse(kind: ModuleKind): boolean {
    return kind === "turret" || kind === "hullGun";
}

/** Whether `ammoReserve` means anything on this kind: a gun that loads metal, a rail gun's slugs among it. */
export function readsAmmoReserve(kind: ModuleKind): boolean {
    return readsFuse(kind) || kind === "railGun";
}

/** Whether this kind trains a weapon, and so carries gear to train it with. */
export function isWeaponMount(kind: ModuleKind): boolean {
    return kind === "turret" || kind === "beamTurret" || isHullMount(kind);
}

/**
 * How far this mount may train either way, radians: what it was told, what its
 * archetype allows, and the narrower of the two.
 *
 * What the *ship* is in the way of is a separate question and a later one —
 * it belongs to the layout rather than to the module, so `compileBlueprint`
 * asks it, and this stays a property of the mount alone.
 */
export function mountTraverse(spec: ModuleSpec): number {
    const asked = askedTraverse(spec);
    // A platform's turret goes round only until its barrels meet its block.
    if (isHullMount(spec.kind) && hullMountStep(spec) === "platform") {
        const most = mountGeometryOf(spec).blockArc;
        return asked < most ? asked : most;
    }
    return asked;
}

/** The arc a mount is set to, up to all the way round, before its own block has its say. */
function askedTraverse(spec: ModuleSpec): number {
    if (spec.kind === "railGun" || spec.kind === "plasmaLance") return 0;
    const asked = spec.traverse;
    // A hull mount is built for the arc it is set to, and set to none unless it says.
    if (asked === undefined) return isHullMount(spec.kind) ? 0 : FULL_TRAVERSE;
    return asked < FULL_TRAVERSE ? asked : FULL_TRAVERSE;
}

/** Whether this kind is a weapon let into the hull rather than a turret on it. */
const mountGeometries = new WeakMap<ModuleSpec, HullMountGeometry>();

/**
 * How far along its own axis from its centre a shot meant for a module is aimed,
 * metres: a hull weapon's block, the front of its box being barrels or lenses
 * with sky between them (`hullMountAlong`); a claw's block, since shots pass
 * between its arms; anything else, its centre.
 */
export function aimOffset(spec: ModuleSpec): number {
    if (spec.kind === "claw") return -0.5 * clawReach(spec);
    return isHullMount(spec.kind) ? -0.5 * mountGeometryOf(spec).reach : 0;
}

/** How far either side of where it is aimed (`aimOffset`) a shot still meets a module, metres. */
export function aimRadius(spec: ModuleSpec): number {
    if (!isHullMount(spec.kind) && spec.kind !== "claw") return moduleRadius(spec);
    const block = spec.kind === "claw" ? bodySpec(spec).length - clawReach(spec) : mountGeometryOf(spec).blockLength;
    return 0.5 * sqrt(block * block + spec.width * spec.width);
}

/** `hullMountGeometry`, worked out once for each spec. */
export function mountGeometryOf(spec: ModuleSpec): HullMountGeometry {
    let geometry = mountGeometries.get(spec);
    if (geometry === undefined) {
        geometry = hullMountGeometry(spec);
        mountGeometries.set(spec, geometry);
    }
    return geometry;
}

export function isHullMount(kind: ModuleKind): boolean {
    return isHullGun(kind) || isHullBeam(kind);
}

/**
 * Which optional fields a kind actually reads.
 *
 * **A field a kind does not read is allowed to sit on it, holding its value.**
 * Mutation refits a module from one archetype to another and back, and a
 * lineage that has spent twenty generations tuning a bell should not lose it
 * to a spell as a gun mount — so a dormant field is kept rather than cleared,
 * and wakes with the value it had. What is *not* allowed is a dormant field in
 * a file: `serialiseBlueprint` writes only what the kind reads and the file
 * format refuses the rest, so a saved ship still says exactly what it is and a
 * hand-written `nozzle` on a turret is still a mistake rather than a secret.
 *
 * Ranges are checked on a dormant value all the same, since the point of
 * keeping one is that it is ready to be used.
 */
export function readsNozzle(kind: ModuleKind): boolean {
    return kind === "engine";
}

/** Whether `reach` means anything on this kind: a claw, whose arms it is. */
export function readsReach(kind: ModuleKind): boolean {
    return kind === "claw";
}

/** How far a claw's arms reach out of its block, metres: what it says, or `CLAW_REACH_SHARE` of its width. */
export function clawReach(spec: ModuleSpec): number {
    return spec.reach ?? CLAW_REACH_SHARE * spec.width;
}

/** Whether `barrelCalibres` means anything on this kind: a gun with a barrel. */
export function readsBarrelCalibres(kind: ModuleKind): boolean {
    return kind === "turret" || isHullGun(kind);
}

/** How many times its archetype's bore a gun has: what it says, or 1. */
export function boreScale(spec: ModuleSpec): number {
    return readsBarrelCalibres(spec.kind) ? (spec.bore ?? 1) : 1;
}

/** How many calibres long a gun's barrels are: what it says, or its archetype's default. */
export function barrelCalibres(spec: ModuleSpec): number {
    if (spec.barrelCalibres !== undefined) return spec.barrelCalibres;
    return spec.kind === "railGun" ? DEFAULT_RAIL_BARREL_CALIBRES : BARREL_CALIBRES;
}

/** Scatter no length of barrel takes off, radians: play in the mount and the sights. */
const MOUNT_SCATTER = 0.0005;
/** Scatter a barrel of `BARREL_CALIBRES` adds, radians: in proportion to how short it is. */
const BARREL_SCATTER = 0.001;

/** How far a barrel this many calibres long lets its rounds stray, one standard deviation, radians. */
function barrelScatter(calibres: number): number {
    return calibres > 0 ? MOUNT_SCATTER + (BARREL_SCATTER * BARREL_CALIBRES) / calibres : 0;
}

/**
 * Kinetic energy a bore gives its round, joules: in proportion to the bore's
 * volume up to `BARREL_CALIBRES`, and past it `2√x − 1` of that for `x` times
 * the length, which meets the line there without a kink.
 */
function muzzleEnergyOf(calibre: number, calibres: number): number {
    const boreArea = PI * 0.25 * calibre * calibre;
    const x = calibres / BARREL_CALIBRES;
    const share = x > 1 ? 2 * sqrt(x) - 1 : x;
    return CHARGE_ENERGY_PER_BORE_VOLUME * boreArea * calibre * BARREL_CALIBRES * share;
}

/** How much of each barrel `calibres` long needs bracing, metres. */
function braceLengthOf(calibre: number, calibres: number): number {
    return calibres > BARREL_CALIBRES ? (calibres - BARREL_CALIBRES) * calibre : 0;
}

/**
 * The steel bracing a gun's barrels, kg, for the whole row: `n + 1` strips,
 * each as deep as a barrel is wide, since neighbours share the one between
 * them.
 */
export function braceMass(gun: GunStats): number {
    const section = gun.braceWidth * BARREL_OUTER_CALIBRES * gun.calibre;
    return (gun.barrelCount + 1) * section * gun.braceLength * HULL_DENSITY;
}

/**
 * Whether `barrels` means anything on this kind: barrels, outlets or nozzles.
 * A lance has one jet, so it ignores the field, but keeps it for a refit.
 */
export function countsOutlets(kind: ModuleKind): boolean {
    return kind === "turret" || kind === "beamTurret" || kind === "engine" || (isHullMount(kind) && kind !== "plasmaLance");
}

/** Whether `weapon` means anything on this kind. Only an engine has a plume to point. */
export function readsWeapon(kind: ModuleKind): boolean {
    return kind === "engine";
}

/** Whether `main` means anything on this kind: a weapon mount, or an engine that may be one. */
export function readsMain(kind: ModuleKind): boolean {
    return isWeaponMount(kind) || kind === "engine" || kind === "warhead";
}

/**
 * Whether `thick` means anything on this kind: everything but a turret, which
 * is held to a deck, a pad, which is a deck a fighter above it lands on, a
 * port, which mates in the hull layer with another, and a fighter bay, which
 * is always thick.
 */
export function readsThick(kind: ModuleKind): boolean {
    return kind !== "turret" && kind !== "beamTurret" && kind !== "pad" && kind !== "port" && kind !== "fighterBay";
}

/**
 * Whether a module stands in the weapons layer (DESIGN.md §3), and so blocks
 * turrets and can be hit by them. Every module is in the hull layer.
 *
 * Turrets always are, and so is anything deeper than one layer — which is what
 * being thick buys. `touching` is what a thick plate borrows, as
 * `moduleThickness` reads it: a plate is cover once it stands as high as the
 * module it is covering, and not before.
 */
export function inWeaponsLayer(spec: ModuleSpec, touching = 0): boolean {
    if (spec.kind === "turret" || spec.kind === "beamTurret") return true;
    return moduleThickness(spec, touching) > DECK_HEIGHT;
}

/** Whether a module is marked thick, on a kind and a size where that means anything. */
export function isThick(spec: ModuleSpec): boolean {
    // An asteroid's kernel always stands in both layers; its rock does unless it
    // is the thin rubble at its edge.
    if (spec.kind === "kernel") return true;
    if (spec.kind === "rock") return spec.thick === true;
    // A hangar fighters fly into at their own height, over the deck.
    if (spec.kind === "fighterBay") return true;
    return spec.thick === true && canThicken(spec);
}

/**
 * Whether marking a module thick would make it any deeper.
 *
 * False for one no more than a deck across, since its own width already leaves
 * it inside a single layer — **except structure**, whose depth comes from what
 * it is welded to rather than from its own width, so a plate of any size may
 * be marked. See `ModuleSpec.thick`.
 */
export function canThicken(spec: ModuleSpec): boolean {
    if (!readsThick(spec.kind)) return false;
    return inheritsDepth(spec.kind) || acrossOf(spec) > DECK_HEIGHT;
}

/**
 * Whether a kind takes its depth from the deepest module it is welded to, where
 * that is deeper than it is: everything but an engine, whose bells are round, a
 * core, which is sized for its ship, a turret, held to a deck, and rock.
 */
export function inheritsDepth(kind: ModuleKind): boolean {
    return kind !== "engine" && kind !== "core" && kind !== "turret" && kind !== "beamTurret" && kind !== "rock" && kind !== "kernel";
}

/**
 * How deep a module is, metres: as deep as it is across, and no deeper than
 * a deck unless it is thick.
 *
 * Across is the smaller of length and width for a box; the width alone for a
 * hull weapon, whose length is mostly barrel; and one nozzle's width for an
 * engine, so each bell is as deep as it is wide. A turret is held to a deck.
 *
 * `touching` is the depth of the deepest module this one is welded to, which
 * every kind that `inheritsDepth` reads — a wedge or a plate stands as high as
 * what it joins, up to a deck unless thick, and falls back on its own width
 * when nothing it touches is deeper. `layoutStats` is what works that out, so
 * a module asked about on its own is as deep as it is across.
 */
export function moduleThickness(spec: ModuleSpec, touching = 0): number {
    const across = acrossOf(spec);
    const deep = inheritsDepth(spec.kind) && touching > across ? touching : across;
    if (!isThick(spec)) return deep < DECK_HEIGHT ? deep : DECK_HEIGHT;
    // An asteroid is a disc of rock rather than a ball: thick, but no deeper than this.
    if (spec.kind === "kernel" || spec.kind === "rock") return across < ASTEROID_DEPTH ? across : ASTEROID_DEPTH;
    return deep;
}

function acrossOf(spec: ModuleSpec): number {
    if (spec.kind === "engine") return spec.width / (spec.barrels ?? 1);
    // A claw's block is a cylinder along its arms, as deep as it is wide.
    if (isHullMount(spec.kind) || spec.kind === "claw") return spec.width;
    const triangle = shapeOf(spec);
    // The narrowest way through a triangle, which is what the box's smaller side
    // is for a box: a long thin wedge is a thin module however far it reaches.
    if (triangle !== null) return triangleAcross(triangle);
    return spec.length < spec.width ? spec.length : spec.width;
}

/** How far a slipway's weld box stops short of its building face, metres: wider than a weld's tolerance. */
export const SLIPWAY_FACE_GAP = 0.05;

/**
 * The part of a module another module may be welded to.
 *
 * The whole of it for nearly everything, and the **block alone** for a hull
 * mount and an engine: a barrel sticking out of a ship is not somewhere to
 * hang the rest of the ship from, and letting it weld would make a long gun
 * the cheapest spar in the game; a bell is sheet metal in the exhaust, and
 * anything hung from it sits in the flame. A slipway's building face is left
 * out too, by a sliver (`SLIPWAY_FACE_GAP`): what it builds comes out of it,
 * so nothing may be welded across it. A fighter bay's door welds, since its
 * fighters fly over what is welded to it, but lends none of its depth
 * (`depthBox`). Both the layout rule and the
 * connectivity graph ask `contactWidth`, and `contactWidth` asks this, so the
 * two cannot disagree about what is attached to what.
 *
 * The barrel or bell is still *there* — it takes up room, nothing may overlap
 * it, and it stops shells like any other matter. What it does not do is hold
 * the ship together.
 */
/** `spec` short of its face, by a sliver (`SLIPWAY_FACE_GAP`): a slipway's building face, a bay's door. */
function withoutFace(spec: ModuleSpec): ModuleSpec {
    const angle = spec.angle ?? 0;
    const gap = min(SLIPWAY_FACE_GAP, spec.length * 0.5);
    return { ...spec, length: spec.length - gap, x: spec.x - cos(angle) * gap * 0.5, y: spec.y - sin(angle) * gap * 0.5 };
}

/**
 * What of a module lends its depth to what is welded to it (`inheritsDepth`):
 * its `weldBox`, but a fighter bay's door lends none, so a thin plate welded
 * across the front of it stays thin, and its fighters fly over it.
 */
export function depthBox(spec: ModuleSpec): ModuleSpec {
    const weld = weldBox(spec);
    return weld.kind === "fighterBay" ? withoutFace(weld) : weld;
}

/** Where a module's block is along its box, from the box's middle, and how long it is, m: all of it but an engine's bell, a gun's barrel or a claw's arms. */
export interface Block {
    readonly along: number;
    readonly length: number;
}
const blocks = new WeakMap<ModuleSpec, Block>();
export function blockIn(spec: ModuleSpec): Block {
    let block = blocks.get(spec);
    if (block === undefined) {
        const box = bodySpec(spec);
        const solid = protrudes(spec.kind) ? weldBox(box) : box;
        const angle = boxAngle(box);
        block = { along: (solid.x - box.x) * cos(angle) + (solid.y - box.y) * sin(angle), length: solid.length };
        blocks.set(spec, block);
    }
    return block;
}

/** `spec`'s block alone (`blockIn`), as a box of its own. */
export const blockBox = (spec: ModuleSpec): ModuleSpec => (protrudes(spec.kind) ? weldBox(spec) : spec);

export function weldBox(spec: ModuleSpec): ModuleSpec {
    spec = bodySpec(spec);
    if (spec.kind === "engine") return engineMachinery(spec);
    if (spec.kind === "slipway") return withoutFace(spec);
    if (!isHullMount(spec.kind) && spec.kind !== "claw") return spec;
    const reach = spec.kind === "claw" ? clawReach(spec) : hullMountGeometry(spec).reach;
    const angle = spec.angle ?? 0;
    const back = reach * 0.5;
    return {
        ...spec,
        length: spec.length - reach,
        x: spec.x - cos(angle) * back,
        y: spec.y - sin(angle) * back,
    };
}

/**
 * A gun let into a hull: as big a bore as the opening allows, and only the arc
 * it pays for to point it in.
 *
 * The derivations are the turret's — a bore, a barrel so many calibres long
 * to accelerate a shell down, a shell that is so many calibres long — and only
 * what sets the bore differs: it comes from the **opening** rather than from a
 * fraction of the mount, since there is no ring to fit inside. The barrel
 * takes its length out of the module, so that is the trade the archetype
 * exists for: length is muzzle energy, and it is also the block it no longer
 * loads from and the traverse it no longer has.
 */
export function hullGunStats(spec: ModuleSpec): GunStats {
    if (spec.kind === "railGun") return railGunStats(spec);
    const { outlets, outletWidth, outletSpacing, barrelLength, blockLength } = hullMountGeometry(spec);
    const calibre = outletWidth / BARREL_OUTER_CALIBRES;
    const calibres = barrelCalibres(spec);
    const boreArea = PI * 0.25 * calibre * calibre;
    const roundMass = boreArea * (calibre * SHELL_CALIBRES) * SHELL_DENSITY;
    const muzzleEnergy = muzzleEnergyOf(calibre, calibres);
    const muzzleSpeed = roundMass > 0 ? sqrt((2 * muzzleEnergy) / roundMass) : 0;

    return {
        type: GunType.Projectile,
        calibre,
        barrelLength,
        braceLength: braceLengthOf(calibre, calibres),
        braceWidth: BRACE_CALIBRES * calibre,
        barrelCount: outlets,
        barrelSpacing: outletSpacing,
        roundMass,
        casing: roundMass,
        propellant: muzzleEnergy / PROPELLANT_ENERGY,
        shotEnergy: 0,
        plasmaReach: 0,
        jetThrust: 0,
        bankEnergy: 0,
        bankPower: 0,
        muzzleSpeed,
        muzzleEnergy,
        scatter: barrelScatter(calibres),
        beamPower: 0,
        // One block loads every tube, so its depth is measured against the bore
        // they share rather than each tube's own.
        cycleTime: hullCycleTime(calibre, blockLength * loadingDecks(spec), outlets) / outlets,
        beamOnTime: 0,
        burst: null,
    };
}

/**
 * The charge a rail gun's bank holds with a bore of `calibre`, J: of its block,
 * what its rails along it and a loader for each barrel leave, `RAIL_BANK_SHARE`
 * of it capacitors.
 */
export function railBankEnergy(spec: ModuleSpec, calibre: number): number {
    const { outlets, blockLength } = hullMountGeometry(spec);
    const outer = BARREL_OUTER_CALIBRES * calibre;
    const along = blockLength - RAIL_SETBACK_CALIBRES * calibre;
    const barrels = outlets * outer * outer * ((along > 0 ? along : 0) + RAIL_LOADER_CALIBRES * calibre);
    const free = blockLength * spec.width * moduleThickness(spec) - barrels;
    return free > 0 ? CAPACITOR_ENERGY_PER_VOLUME * RAIL_BANK_SHARE * free : 0;
}

/** Bisection steps to the calibre a rail gun's bank fills: far finer than anything a design can tell. */
const RAIL_CALIBRE_STEPS = 48;

/**
 * A rail gun: a hull gun on power, firing solid shot `RAIL_SPEED` times as
 * fast as powder would from the same run of barrel, a volley at a time.
 *
 * **Its bore is whatever its bank fills.** A wider bore wants more energy for
 * every shot and leaves less of the block for capacitors, so there is one
 * calibre at which a round from every barrel uses exactly the charge its bank
 * holds, and that is the gun's. More barrel narrows it, so a longer gun throws
 * a lighter shot faster for much the same energy, which its block sets. What
 * fits caps it, its barrels side by side in the block's depth, and a capped
 * bank holds more than one volley, fired as a salvo as fast as it loads.
 */
function railGunStats(spec: ModuleSpec): GunStats {
    const { outlets, outletSpacing, barrelLength, blockLength } = hullMountGeometry(spec);
    const room = HULL_BARREL_WIDTH_CAP * (outlets > 1 ? outletSpacing : spec.width);
    const depth = moduleThickness(spec);
    const widest = (room < depth ? room : depth) / BARREL_OUTER_CALIBRES;
    const need = (calibre: number): number =>
        (muzzleEnergyOf(calibre, railLength(calibre, blockLength, barrelLength) / calibre) * RAIL_SPEED * RAIL_SPEED) / RAIL_EFFICIENCY;
    const short = (calibre: number): boolean => outlets * need(calibre) > railBankEnergy(spec, calibre);
    let calibre = widest;
    if (short(widest)) {
        let lo = 0;
        let hi = widest;
        for (let k = 0; k < RAIL_CALIBRE_STEPS; k++) {
            const mid = (lo + hi) * 0.5;
            if (short(mid)) hi = mid;
            else lo = mid;
        }
        calibre = lo;
    }
    const shotEnergy = need(calibre);
    const muzzleEnergy = shotEnergy * RAIL_EFFICIENCY;
    const roundMass = PI * 0.25 * calibre * calibre * (calibre * SHELL_CALIBRES) * SHELL_DENSITY;
    return {
        type: GunType.Projectile,
        calibre,
        barrelLength,
        // What reaches beyond its block is braced all along its sides.
        braceLength: barrelLength,
        braceWidth: BRACE_CALIBRES * calibre,
        barrelCount: outlets,
        barrelSpacing: outletSpacing,
        roundMass,
        casing: roundMass,
        propellant: 0,
        shotEnergy,
        plasmaReach: 0,
        jetThrust: 0,
        bankEnergy: railBankEnergy(spec, calibre),
        bankPower: RAIL_BANK_POWER_PER_VOLUME * blockLength * spec.width * depth,
        muzzleSpeed: roundMass > 0 ? sqrt((2 * muzzleEnergy) / roundMass) : 0,
        muzzleEnergy,
        scatter: barrelScatter(railLength(calibre, blockLength, barrelLength) / calibre),
        beamPower: 0,
        // Between volleys of a salvo: its breech is simpler than a powder gun's,
        // so only the fixed part of loading counts.
        cycleTime: CYCLE_TIME_PER_CALIBRE * calibre * LOADING_FLOOR,
        beamOnTime: 0,
        burst: null,
    };
}

/**
 * How many decks' worth of loading gear a turret's box holds over its area:
 * one when held to a deck, and its depth over the dome's own when thick.
 */
function turretDecks(spec: ModuleSpec, height: number): number {
    const dome = spec.length < spec.width ? spec.length : spec.width;
    const thin = dome < DECK_HEIGHT ? dome : DECK_HEIGHT;
    return height / thin;
}

/**
 * How many decks' worth of loading gear a hull gun's block holds per metre of
 * its length: one when it is held to a deck (or narrower than one), and its
 * depth over a deck's when it is thick. The gear fills the block, so standing
 * through more of the ship buys rounds per minute as a longer block does.
 */
function loadingDecks(spec: ModuleSpec): number {
    const thin = spec.width < DECK_HEIGHT ? spec.width : DECK_HEIGHT;
    return moduleThickness(spec) / thin;
}

/**
 * How long a hull gun takes to load, seconds.
 *
 * **The block is the loading gear**, so how deep it is decides how fast the
 * gun works: the hoist, the rammer and the heat the breech has to lose all
 * live in it, and a gun given nothing but a barrel is one being fed by hand.
 * Measured in calibres of the round rather than in metres, because what the
 * machinery has to move is the shell — so the same proportions mean the same
 * rate of fire whatever size the mount is drawn at.
 *
 * `LOADING_FLOOR` of the cycle is fixed and the rest scales with the depth,
 * which is what makes it a trade with the barrel rather than a second way of
 * saying "bigger is better": every metre given to the barrel is a metre of
 * muzzle velocity bought with rounds per minute, and the ceiling on what
 * loading machinery can do stops a stub-barrelled mount being a free
 * autocannon.
 */
function hullCycleTime(calibre: number, blockLength: number, outlets: number): number {
    const base = CYCLE_TIME_PER_CALIBRE * calibre;
    const depth = blockLength / (LOADING_BLOCK_CALIBRES * calibre * outlets);
    // A block with no depth at all is a gun with nowhere to load from, and the
    // arithmetic would say it never fires. It is unreachable — a module needs an
    // interior to exist — but the law should not depend on that to be finite.
    if (!(depth > 0)) return base / LOADING_FLOOR;
    return base * (LOADING_FLOOR + (1 - LOADING_FLOOR) / depth);
}

/**
 * A beam let into a hull. The same shape of answer as `hullGunStats`, and the
 * same two departures from its turret: the optic is as wide as the opening
 * allows, and how deep its housing runs is authored.
 *
 * **The bank is in the block**, so giving the length to the housing takes it
 * off how long the beam can be held on. That is the beam's version of the
 * gun's trade, and it is why the same rule was worth trying on both before
 * inventing a second one.
 */
export function hullBeamStats(spec: ModuleSpec): GunStats {
    if (spec.kind === "plasmaLance") return lanceStats(spec);
    const { outlets, outletWidth, outletSpacing, barrelLength, blockLength } = hullMountGeometry(spec);
    const aperture = outletWidth;
    const apertureArea = PI * 0.25 * aperture * aperture;
    const power = OPTIC_INTENSITY_LIMIT * apertureArea;
    const stored = BEAM_STORED_ENERGY_PER_VOLUME * blockLength * spec.width * moduleThickness(spec);
    const beamOnTime = power > 0 ? stored / power : 0;
    // **The block is the bank and the cooling, so depth buys duty rather than
    // only burst.** The burn grows with the bank behind it while the recovery
    // does not, so a mount given more block spends a larger share of its time
    // firing — where a flat duty cycle would have made a bigger bank buy a
    // longer shot and an exactly proportionally longer wait, which is no gain at
    // all on the only figure that matters over a battle.
    const recharge =
        beamOnTime > 0 && beamOnTime < BEAM_COOLING_BURN ? (BEAM_RECHARGE_TIME * BEAM_COOLING_BURN) / beamOnTime : BEAM_RECHARGE_TIME;
    const cycleTime = beamOnTime + recharge;

    return {
        type: GunType.Beam,
        calibre: aperture,
        barrelLength,
        braceLength: 0,
        braceWidth: 0,
        barrelCount: outlets,
        barrelSpacing: outletSpacing,
        roundMass: 0,
        casing: 0,
        propellant: 0,
        shotEnergy: power * beamOnTime,
        plasmaReach: 0,
        jetThrust: 0,
        bankEnergy: 0,
        bankPower: 0,
        muzzleSpeed: -1,
        muzzleEnergy: 0,
        scatter: 0,
        beamPower: power,
        beamOnTime,
        cycleTime,
        burst: null,
    };
}

/**
 * A plasma lance: a jet of the ship's fuel thrown out of its face for a pulse,
 * held together by a field between its prongs.
 *
 * A powered weapon, as a rail gun is: its base is a capacitor bank, at the
 * rail gun's share (`RAIL_BANK_SHARE`) of the capacitors every powered weapon
 * has, charged at a rail gun's rate, and a pulse spends all of it. On top it
 * delivers `LANCE_FUEL_SHARE` of its fuel's energy as an engine would throw it.
 * Its face is its exit, so a wider lance throws more fuel, hits harder and
 * kicks harder, as an engine's exit does. Its length is its field and its
 * bank, so a longer lance reaches further and stores more. Its power falls off
 * along its reach to nothing at the end of it.
 */
function lanceStats(spec: ModuleSpec): GunStats {
    const { barrelLength } = hullMountGeometry(spec);
    const depth = moduleThickness(spec);
    const exitArea = spec.width * depth;
    // As hard as an engine of the same exit can push, its throat choked.
    const jetThrust = THRUST_PER_EXIT_AREA * THROAT_CHOKE * exitArea;
    const plasmaReach = LANCE_REACH_PER_METRE * spec.length;
    const base = LANCE_BASE_SHARE * spec.length * spec.width * depth;
    const bank = CAPACITOR_ENERGY_PER_VOLUME * RAIL_BANK_SHARE * base;
    // The fuel's energy as an engine's jet carries it, half its mass by its speed squared.
    const fuel = (jetThrust / EXHAUST_VELOCITY) * LANCE_PULSE;
    const thrown = 0.5 * fuel * EXHAUST_VELOCITY * EXHAUST_VELOCITY;
    return {
        type: GunType.Beam,
        calibre: spec.width,
        barrelLength,
        braceLength: 0,
        braceWidth: 0,
        barrelCount: 1,
        barrelSpacing: 0,
        roundMass: 0,
        casing: 0,
        propellant: fuel,
        shotEnergy: bank,
        plasmaReach,
        jetThrust,
        bankEnergy: 0,
        bankPower: 0,
        muzzleSpeed: -1,
        muzzleEnergy: 0,
        scatter: 0,
        beamPower: (bank + LANCE_FUEL_SHARE * thrown) / LANCE_PULSE,
        beamOnTime: LANCE_PULSE,
        cycleTime: bank / (RAIL_BANK_POWER_PER_VOLUME * base),
        burst: null,
    };
}

/** Whether `ready` means anything on this kind: a plasma lance. */
export function readsReady(kind: ModuleKind): boolean {
    return kind === "plasmaLance";
}

/**
 * Whether this kind is a hull mount that throws a beam: a hull beam, or a
 * plasma lance, which throws a pulse of fuel. The two share a hull beam's block
 * and outlet, and every law that sizes them.
 */
export function isHullBeam(kind: ModuleKind): boolean {
    return kind === "hullBeam" || kind === "plasmaLance";
}

/** Whether a gun fires shells that burst, rather than solid shot: more than one fragment. */
export function firesShells(spec: ModuleSpec): boolean {
    return readsFuse(spec.kind) && (spec.fragments ?? DEFAULT_FRAGMENTS) > 1;
}

/**
 * The share of a shell's volume given to charge for its casing to leave at
 * `burstSpeed`: the casing's kinetic energy is what the charge's yield
 * supplies, `½ ρs (1−φ) v² = ρe φ Y`.
 */
export function chargeShare(burstSpeed: number): number {
    const casing = SHELL_DENSITY * burstSpeed * burstSpeed;
    return casing / (2 * EXPLOSIVE_DENSITY * EXPLOSIVE_YIELD + casing);
}

/** The mass of a round that is casing rather than charge, kg: all of it, for solid shot. */
export function casingMass(spec: ModuleSpec, roundMass: number): number {
    if (!firesShells(spec)) return roundMass;
    const share = chargeShare(spec.burstSpeed ?? DEFAULT_BURST_SPEED);
    const casing = (1 - share) * SHELL_DENSITY;
    return (roundMass * casing) / (casing + share * EXPLOSIVE_DENSITY);
}

/** Whether `fragments` means anything on this kind: a gun that fires rounds, or a warhead. */
export function readsFragments(kind: ModuleKind): boolean {
    return readsFuse(kind) || kind === "warhead";
}

/** Fragments a warhead throws when it does not say. One is a single slug, a shaped charge's. */
export const DEFAULT_WARHEAD_FRAGMENTS = 16;

/** How wide a warhead throws them when it does not say, radians: a cone ahead of it. */
export const DEFAULT_WARHEAD_SPREAD = PI / 3;

/**
 * The least spread each fragment past the first needs, radians: so 64 thrown
 * at once take at least 10°, rather than leaving as one thick slug.
 */
export const SPREAD_PER_FRAGMENT = (10 * PI) / 180 / (MAX_FRAGMENTS - 1);

/**
 * How far a spray's fragments' speeds stray either side of what the Gurney
 * balance gives them, as a share: the gas does not push every part of a
 * casing alike. Each pair going opposite ways strays together, so their
 * momentum still cancels.
 */
export const WARHEAD_SPEED_SPREAD = 0.1;

/**
 * A spray pair's speed as a share of the Gurney speed, `t` of the way across
 * `WARHEAD_SPEED_SPREAD` either side: scaled so its square averages one, and
 * the yield is right on average.
 */
export function spraySpeedShare(t: number): number {
    const a = WARHEAD_SPEED_SPREAD;
    return (1 + a * (2 * t - 1)) / sqrt(1 + (a * a) / 3);
}

/**
 * The bearing off its facing of a spray's fragment `u` of the way through its
 * lobe, radians: densest in the middle and thinning to none at the edges, as
 * a directed charge's fragments do, rather than even across it. Triangular,
 * so a lobe `spread` wide is still that wide.
 */
export function sprayBearing(u: number, spread: number): number {
    const x = u < 0.5 ? sqrt(2 * u) - 1 : 1 - sqrt(2 * (1 - u));
    return 0.5 * x * spread;
}

/**
 * The spread a warhead throws at, radians: none for a single slug, which goes
 * straight ahead, and never narrower than its fragments need
 * (`SPREAD_PER_FRAGMENT`), whatever it asks for. A half turn at most: it throws
 * the same behind, so that is all round.
 */
export function warheadSpread(spec: ModuleSpec): number {
    const fragments = spec.fragments ?? DEFAULT_WARHEAD_FRAGMENTS;
    if (fragments <= 1) return 0;
    const asked = spec.spread ?? DEFAULT_WARHEAD_SPREAD;
    const least = (fragments - 1) * SPREAD_PER_FRAGMENT;
    const spread = asked > least ? asked : least;
    return spread < PI ? spread : PI;
}

/** Seconds a warhead's fragment flies: as long as a shattered module's. */
export const WARHEAD_FRAGMENT_LIFE = 0.5;

/** How many fragments a warhead throws outside its arcs, half down each side. */
export const WARHEAD_SIDE_FRAGMENTS = 32;

/**
 * What a side fragment broadside weighs and how fast it goes, as a share of
 * one at its arc's edge. Between, it eases from one to this (`warheadSideGrade`),
 * as though the casing thinned and the blast weakened towards the sides. One to tune by eye.
 */
export const WARHEAD_SIDE_FLOOR = 0.25;

/**
 * A slug's side fragments ahead of broadside go on easing down from
 * `WARHEAD_SIDE_FLOOR`, to this share of it beside the slug: a shaped charge
 * throws little forward but its slug.
 */
export const WARHEAD_SLUG_FORE = 0.25;

/**
 * A slug's warhead, a shaped charge: the share of its casing that is its
 * liner, of which the share that collapses into the jet, the fastest thing
 * it throws; the rest of the liner follows as a heavy slug, at this share of
 * the jet's speed. The rest of its casing bursts at this share of the jet's
 * speed, as its back plate behind it and its sides.
 */
export const WARHEAD_LINER_SHARE = 0.4;
export const WARHEAD_JET_SHARE = 0.25;
export const WARHEAD_SLUG_SPEED = 0.1;
export const WARHEAD_CASING_SPEED = 0.2;

/**
 * How many parcels a warhead's gas goes out as, the way the momentum it
 * carries points, across `WARHEAD_BACKBLAST_SPREAD`: rounds as light as gas
 * and as wide as the warhead, which harm what is close behind it and are
 * spent within `WARHEAD_GAS_LIFE` seconds.
 */
export const WARHEAD_GAS_PARCELS = 8;
export const WARHEAD_GAS_LIFE = 0.02;

/** How many pieces a slug's warhead throws back the other way as its back plate, across how wide a cone, radians. */
export const WARHEAD_BACKBLAST_FRAGMENTS = 16;
export const WARHEAD_BACKBLAST_SPREAD = PI / 3;

/** The bearing of backblast piece `k`, radians off straight back, `t` of the way across its slot. */
export function backblastBearing(k: number, t = 0.5): number {
    return ((k + t) / WARHEAD_BACKBLAST_FRAGMENTS - 0.5) * WARHEAD_BACKBLAST_SPREAD;
}

/** The mean of how straight back the backblast's pieces go: what its momentum is spread across. */
function backblastAlong(): number {
    let sum = 0;
    for (let k = 0; k < WARHEAD_BACKBLAST_FRAGMENTS; k++) sum += cos(backblastBearing(k));
    return sum / WARHEAD_BACKBLAST_FRAGMENTS;
}

const BACKBLAST_ALONG = backblastAlong();

/** The bearing of gas parcel `k`, radians off the way it blows, `t` of the way across its slot. */
export function gasBearing(k: number, t = 0.5): number {
    return ((k + t) / WARHEAD_GAS_PARCELS - 0.5) * WARHEAD_BACKBLAST_SPREAD;
}

/** The mean of how straight its parcels go: what the gas's momentum is spread across. */
function gasAlong(): number {
    let sum = 0;
    for (let k = 0; k < WARHEAD_GAS_PARCELS; k++) sum += cos(gasBearing(k));
    return sum / WARHEAD_GAS_PARCELS;
}

const GAS_ALONG = gasAlong();

/** How far either side of its axis a warhead's arcs reach, radians: where its side fragments start. */
export function warheadArcHalf(fragments: number, spread: number): number {
    return fragments === 1 ? WARHEAD_BACKBLAST_SPREAD / 2 : spread / 2;
}

/**
 * The bearing off its facing of side slot `k` of one side's
 * `WARHEAD_SIDE_FRAGMENTS / 2`, `t` of the way across it. A spray's run from
 * its arc ahead to its arc behind, each with a twin opposite; a slug's from
 * its backblast round to its slug, each with a twin mirrored across its axis.
 */
export function warheadSideBearing(fragments: number, spread: number, k: number, t = 0.5): number {
    const slots = WARHEAD_SIDE_FRAGMENTS / 2;
    if (fragments === 1) return (PI - WARHEAD_BACKBLAST_SPREAD / 2) * (1 - (k + t) / slots);
    const half = spread / 2;
    return half + ((k + t) / slots) * (PI - 2 * half);
}

/** Easing from one at `u` = 0 to `floor` at `u` = 1. */
function ease(u: number, floor: number): number {
    const c = cos((u * PI) / 2);
    return floor + (1 - floor) * c * c;
}

/**
 * The share of a fragment at its arc's edge (a slug's backblast piece) that
 * side slot `k` weighs and goes at: one beside an arc, easing to
 * `WARHEAD_SIDE_FLOOR` broadside, and for a slug on down towards its front.
 */
export function warheadSideGrade(fragments: number, k: number): number {
    const t = (k + 0.5) / (WARHEAD_SIDE_FRAGMENTS / 2);
    if (fragments > 1) return ease(1 - abs(2 * t - 1), WARHEAD_SIDE_FLOOR);
    const bearing = warheadSideBearing(1, 0, k);
    const edge = PI - WARHEAD_BACKBLAST_SPREAD / 2;
    if (bearing >= PI / 2) return ease((edge - bearing) / (edge - PI / 2), WARHEAD_SIDE_FLOOR);
    return WARHEAD_SIDE_FLOOR * ease((PI / 2 - bearing) / (PI / 2), WARHEAD_SLUG_FORE);
}

/** The side fragments' grades summed, their cubes, and their squares along the axis: their mass, energy and momentum against an edge fragment's. */
function sideSums(fragments: number): [number, number, number] {
    let mass = 0;
    let energy = 0;
    let along = 0;
    for (let k = 0; k < WARHEAD_SIDE_FRAGMENTS / 2; k++) {
        const g = warheadSideGrade(fragments, k);
        mass += 2 * g;
        energy += 2 * g * g * g;
        along += 2 * g * g * cos(warheadSideBearing(fragments, PI / 2, k));
    }
    return [mass, energy, along];
}

const [SPRAY_SIDE_MASS, SPRAY_SIDE_ENERGY] = sideSums(2);
const [SLUG_SIDE_MASS, SLUG_SIDE_ENERGY, SLUG_SIDE_ALONG] = sideSums(1);

/**
 * What a warhead throws when it goes off. The charge goes to gas, which
 * carries off whatever momentum the fragments do not balance, at the cost of
 * the energy that takes, as in the Gurney balance.
 *
 * A spray throws `fragments` across `spread` ahead and their mirror behind. A
 * slug, a shaped charge, throws its liner ahead as a light, fast jet and a
 * heavy, slow slug, and its back plate behind, `WARHEAD_BACKBLAST_FRAGMENTS`
 * across `WARHEAD_BACKBLAST_SPREAD`. Outside its arcs it throws
 * `WARHEAD_SIDE_FRAGMENTS`, each as heavy and as fast as one at the arcs' edge
 * (a back plate piece) times its `warheadSideGrade`.
 */
export interface WarheadBurst {
    /** How many ahead: one is a slug. */
    fragments: number;
    /** How wide, radians, centred on its facing, and the same behind. */
    spread: number;
    /** The share of the charge's energy that goes ahead and behind; the rest goes to the sides and the gas. */
    focus: number;
    /** The charge's energy, J: what it holds of fuel. */
    energy: number;
    /** The charge, kg, which goes to gas. */
    charge: number;
    /** The casing, kg: its walls, which all the fragments share. */
    casing: number;
    /** How fast the ones ahead leave it, m/s, and what each weighs, kg: a slug's jet. */
    speed: number;
    each: number;
    /** A shaped charge's slug, following its jet; 0 for a spray. */
    slugSpeed: number;
    slugEach: number;
    /** The same for those behind: a spray's mirror, or a slug's back plate. */
    backSpeed: number;
    backEach: number;
    /** The same for a side fragment at an arc's edge, which its grade scales; 0 once a spray's arcs meet. */
    sideSpeed: number;
    sideEach: number;
    /** The momentum the gas carries off along its facing, kg m/s: negative behind. */
    gas: number;
    /** How fast each of its `WARHEAD_GAS_PARCELS` goes, m/s, and what each weighs, kg. */
    gasSpeed: number;
    gasEach: number;
}

/** A burst's speeds and its pieces' masses, filled by `burstOf` without allocating. */
const BURST = { speed: 0, each: 0, slugSpeed: 0, slugEach: 0, back: 0, backSpeed: 0, focus: 0, sides: false, gas: 0 };

function burstOf(fragments: number, spread: number, casing: number, charge: number): typeof BURST {
    const energy = charge * EXPLOSIVE_YIELD;
    if (fragments === 1) {
        // Every mass is set by its share, and every speed is a share of the jet's: the yield, less what the
        // gas carrying off the momentum along the axis takes, decides that.
        const liner = WARHEAD_LINER_SHARE * casing;
        const jet = WARHEAD_JET_SHARE * liner;
        const slug = liner - jet;
        const n = WARHEAD_BACKBLAST_FRAGMENTS;
        const back = (casing - liner) / (n + SLUG_SIDE_MASS);
        const k = WARHEAD_CASING_SPEED;
        const s = WARHEAD_SLUG_SPEED;
        const backEnergy = back * k * k * (n + SLUG_SIDE_ENERGY);
        const along = jet + slug * s - back * k * (n * BACKBLAST_ALONG - SLUG_SIDE_ALONG);
        // Across the cone it blows out in, the gas needs more speed than its momentum alone asks.
        const gasEnergy = charge > 0 ? (along * along) / (charge * GAS_ALONG * GAS_ALONG) : 0;
        const ahead = jet + slug * s * s;
        const total = ahead + backEnergy + gasEnergy;
        const speed = total > 0 && charge > 0 ? sqrt((2 * energy) / total) : 0;
        BURST.speed = speed;
        BURST.each = jet;
        BURST.slugSpeed = s * speed;
        BURST.slugEach = slug;
        BURST.back = back;
        BURST.backSpeed = k * speed;
        BURST.focus = total > 0 ? ahead / total : 0;
        BURST.sides = true;
        BURST.gas = -along * speed;
        return BURST;
    }
    const sides = spread / 2 < PI / 2;
    const sideMass = sides ? SPRAY_SIDE_MASS : 0;
    const sideEnergy = sides ? SPRAY_SIDE_ENERGY : 0;
    const arcs = 2 * fragments;
    const each = casing / (arcs + sideMass);
    BURST.each = each;
    BURST.slugSpeed = 0;
    BURST.slugEach = 0;
    BURST.back = each;
    BURST.speed = each > 0 ? sqrt((2 * energy) / (each * (arcs + sideEnergy))) : 0;
    BURST.backSpeed = BURST.speed;
    BURST.focus = arcs / (arcs + sideEnergy);
    BURST.sides = sides;
    BURST.gas = 0;
    return BURST;
}

/**
 * What a warhead with `casing` kg of walls left and `charge` kg of fuel in it
 * throws, by the Gurney balance `½ m v² = E` over all of it, the gas included.
 * Full, undamaged, when not said.
 */
export function warheadBurst(spec: ModuleSpec, stats: ModuleStats, casing = stats.structureMass, charge = stats.fuel): WarheadBurst {
    const fragments = warheadFragments(spec);
    const spread = warheadSpread(spec);
    const burst = burstOf(fragments, spread, casing, charge);
    return {
        fragments,
        spread,
        focus: burst.focus,
        energy: charge * EXPLOSIVE_YIELD,
        charge,
        casing,
        speed: burst.speed,
        each: burst.each,
        slugSpeed: burst.slugSpeed,
        slugEach: burst.slugEach,
        backSpeed: burst.backSpeed,
        backEach: burst.back,
        sideSpeed: burst.sides ? burst.backSpeed : 0,
        sideEach: burst.sides ? burst.back : 0,
        gas: burst.gas,
        gasSpeed: charge > 0 ? abs(burst.gas) / (charge * GAS_ALONG) : 0,
        gasEach: charge / WARHEAD_GAS_PARCELS,
    };
}

/** How many fragments a warhead throws ahead: one is a slug, which throws a backblast behind rather than the same again. */
export function warheadFragments(spec: ModuleSpec): number {
    const asked = spec.fragments ?? DEFAULT_WARHEAD_FRAGMENTS;
    return asked > 1 ? asked : 1;
}

/** How fast `warheadBurst`'s fragments ahead leave, m/s, without building the rest of it. */
export function warheadBurstSpeed(spec: ModuleSpec, casing: number, charge: number): number {
    if (!(casing > 0)) return 0;
    return burstOf(warheadFragments(spec), warheadSpread(spec), casing, charge).speed;
}

/**
 * How far a warhead's fragments are worth throwing at something `targetRadius`
 * across, metres, as a gun's reach is how far its rounds are: until the gap
 * between them at the edge of its spread is as wide as that, and no further
 * than they fly. Its mount's `fireRange` takes a share of this, as a gun's does.
 */
export function warheadReach(spec: ModuleSpec, stats: ModuleStats, targetRadius: number): number {
    const burst = warheadBurst(spec, stats);
    const flight = burst.speed * WARHEAD_FRAGMENT_LIFE;
    const spaced = burst.spread > 0 ? (2 * targetRadius * burst.fragments) / burst.spread : Infinity;
    return spaced < flight ? spaced : flight;
}

/** Inertia about a barrel's root of `mass` of bracing running out from it. */
function braceInertia(gun: GunStats, mass: number): number {
    return (mass * gun.braceLength * gun.braceLength) / 3;
}

/**
 * A gun with what it is loaded with. Its bore is measured as solid shot; a
 * shell gives some of that volume to charge, which is far lighter than steel,
 * so for the same propellant it leaves faster with less momentum.
 *
 * This is also where the burst is described, since what a round scatters is a
 * property of what the mount loads rather than of the barrel it goes down.
 */
function loaded(gun: GunStats, spec: ModuleSpec): GunStats {
    if (!firesShells(spec)) return gun;
    const burstSpeed = spec.burstSpeed ?? DEFAULT_BURST_SPEED;
    const share = chargeShare(burstSpeed);
    const roundMass = gun.roundMass * (1 - share + (share * EXPLOSIVE_DENSITY) / SHELL_DENSITY);
    const muzzleSpeed = roundMass > 0 ? sqrt((2 * gun.muzzleEnergy) / roundMass) : 0;
    const fragments = spec.fragments ?? DEFAULT_FRAGMENTS;
    return {
        ...gun,
        roundMass,
        casing: gun.roundMass * (1 - share),
        muzzleSpeed,
        burst: {
            fragments,
            // The casing's metal shared out, widths summing in area as `burst` does it.
            fragmentWidth: gun.calibre * sqrt((1 - share) / fragments),
            radius: burstSpeed * (spec.fuse ?? DEFAULT_FUSE),
        },
    };
}

/**
 * The scaling laws, applied. Throws if the module could not exist.
 *
 * `touching` is the depth of the deepest module this one is welded to, which
 * only thick structure reads — see `ModuleSpec.thick`. Everything else derives
 * from the module alone, so a caller with no layout to hand may leave it out.
 */
/**
 * The work one unit of complexity takes to build in, J: what a module costs to
 * make or mend over and above its mass, whatever its size. Set so a small part,
 * such as a Dinky's engine, takes ten times as long to put back as its mass
 * alone would, while a big engine's rebuild is still mostly the moving of its mass.
 */
export const COMPLEXITY_WORK = 4e5;

/** How intricate each kind is, in units of `COMPLEXITY_WORK`: walls and boxes are simple, a core very much not. */
const KIND_COMPLEXITY: Record<ModuleKind, number> = {
    structure: 1,
    tank: 1,
    hold: 1,
    battery: 2,
    claw: 3,
    pad: 3,
    port: 3,
    slipway: 3,
    fighterBay: 3,
    // Never mended or built, so never worked at all.
    kernel: 0,
    rock: 0,
    engine: 4,
    hullGun: 4,
    // The rails and the bank that drives them, on top of a hull gun's breech.
    railGun: 5,
    hullBeam: 4,
    // Its field and the plumbing that feeds it fuel, on top of a hull beam's.
    plasmaLance: 5,
    // A sealed tank with a fuze.
    warhead: 2,
    turret: 7,
    beamTurret: 7,
    generator: 6,
    robotBay: 6,
    core: 16,
};

/** A core's own complexity, computing alone, and what each of its stores adds: fuel, a hold, a generator, a battery. */
const CORE_COMPUTING_COMPLEXITY = 8;
const CORE_PART_COMPLEXITY = [1, 1, 4, 2] as const;

/** What a core's landing gear adds to its complexity: the part of its computing that brings a fighter down onto a pad. */
export const LANDING_GEAR_COMPLEXITY = 2;

/** What a self-sealing lining adds to a tank's complexity. */
const LINING_COMPLEXITY = 2;

/** What each nozzle or barrel past the first adds. */
const OUTLET_COMPLEXITY = 1;

/** What each step of a gun's or core's `targetRate` past the first adds. */
export const TARGET_RATE_COMPLEXITY = 1;

/**
 * How intricate a module is to make or mend, in units of `COMPLEXITY_WORK`:
 * its kind's, a pressure-fed engine's, or a core's by the stores it holds
 * (`layout`, all of them if not given) less its landing gear if it has none,
 * plus a self-sealing lining, every outlet past the first and every step of
 * its `targetRate` past the first.
 */
export function complexityOf(spec: ModuleSpec, layout?: CoreLayout): number {
    let units = spec.kind === "engine" && isPressureFed(engineGeometry(spec)) ? PRESSURE_FED_COMPLEXITY : KIND_COMPLEXITY[spec.kind];
    if (spec.kind === "core" && layout !== undefined) {
        const held = [layout.fuel, layout.hold, layout.generator, layout.battery];
        units = CORE_COMPUTING_COMPLEXITY;
        for (let k = 0; k < 4; k++) if (held[k]! > 0) units += CORE_PART_COMPLEXITY[k]!;
        if (isCompanionCore(spec)) units += KIND_COMPLEXITY.robotBay;
    }
    if (spec.kind === "core" && spec.landingGear === false) units -= LANDING_GEAR_COMPLEXITY;
    if (liningOf(spec) > 0) units += LINING_COMPLEXITY;
    if (countsOutlets(spec.kind)) units += ((spec.barrels ?? 1) - 1) * OUTLET_COMPLEXITY;
    units += (targetRateOf(spec) - 1) * TARGET_RATE_COMPLEXITY;
    return units;
}

export function moduleStats(spec: ModuleSpec, touching = 0, bay?: BayVolumes): ModuleStats {
    spec = bodySpec(spec);
    const problem = moduleProblem(spec);
    if (problem !== null) throw new Error(`Invalid module — ${problem}`);

    const reinforcement = spec.reinforcement ?? 1;
    // An asteroid is solid: its walls are as thick as it is, so nothing hollows
    // it and no round gets through it.
    const solid = spec.kind === "kernel" || spec.kind === "rock";
    const platform = isHullMount(spec.kind) && hullMountStep(spec) === "platform" ? PLATFORM_WALL_SHARE : 1;
    const wallThickness = solid ? acrossOf(spec) : BASE_WALL_THICKNESS * reinforcement * platform;

    // An engine is a box with a bell on the back of it rather than one box, and
    // only the box part is walled. Every other archetype is the box it declares.
    const engine = spec.kind === "engine" ? engineGeometry(spec) : null;
    const mount = isHullMount(spec.kind) ? hullMountGeometry(spec) : null;
    const boxLength = engine !== null ? engine.machineryLength : mount !== null ? mount.blockLength : spec.length;

    // The walls are what is left of the box once the interior is hollowed out of
    // it, on all six faces — so a long thin module carries proportionally more
    // wall for the space it encloses, which is the pressure that stops layouts
    // being made of splinters.
    //
    // A triangle is the same law over its own outline: the floor it encloses in
    // place of `length x width`, and the floor left inside walls of the same
    // thickness in place of the box shrunk by two of them. It applies the same
    // pressure through the shape rather than through the proportions — the inner
    // triangle is similar to the outer one, so a sharp corner loses far more
    // area to its walls than a blunt one, and a sliver of a plate is all wall.
    const height = moduleThickness(spec, touching);
    const width = spec.width;
    const triangle = shapeOf(spec);
    const floor = triangle !== null ? polygonArea(triangle) : boxLength * width;
    const hollow = (depth: number): { floor: number; volume: number } => {
        const lid = height - 2 * depth;
        if (!(lid > 0)) return { floor: 0, volume: 0 };
        if (triangle !== null) {
            const inner = insetTriangle(triangle, depth);
            const area = inner === null ? 0 : polygonArea(inner);
            return { floor: area, volume: area * lid };
        }
        const along = boxLength - 2 * depth;
        const across = width - 2 * depth;
        if (!(along > 0) || !(across > 0)) return { floor: 0, volume: 0 };
        return { floor: along * across, volume: along * across * lid };
    };
    const walled = hollow(wallThickness);
    const outer = floor * height;
    const inner = walled.volume;
    // Bells, which are skins rather than boxes: two flanks along the slant and a
    // roof and floor over the taper, with nothing enclosed and both ends open.
    const skinVolume = engine === null ? 0 : nozzleSkinVolume(engine, wallThickness);
    const wallVolume = outer - inner + skinVolume;
    const structureMass = wallVolume * (spec.kind === "rock" ? ROCK_DENSITY : HULL_DENSITY);

    const capacity = walled.floor;
    // A sealing lining is a second skin inside the first, and what it fills is
    // room the fuel no longer has.
    const lining = liningOf(spec);
    const interior = lining > 0 ? hollow(wallThickness + lining).volume : inner;
    const liningMass = (inner - interior) * SEALANT_DENSITY;

    let fittingMass = 0;
    let thrust = 0;
    let exhaustVelocity = 0;
    let ringPower = 0;
    let fuel = 0;
    let metal = 0;
    let charge = 0;
    let chargeRate = 0;
    let generation = 0;
    let robots = 0;
    let berths = 0;
    let computing = 0;
    let coreHeld: CoreLayout | undefined;
    let gun: GunStats | null = null;
    // Mass that hangs off the pivot as a rod rather than filling the box, and
    // the inertia it accounts for. Barrels, and nothing else so far.
    let rodMass = 0;
    let rodInertia = 0;
    // Their mass times how far ahead of the module's centre they sit, for a hull mount.
    let rodMoment = 0;
    let traverseMass = 0;
    // What the traverse drive actually has to swing, about the point it swings
    // it: a turret's dome and barrels, or a hull mount's barrels alone, whose
    // block is welded to the ship.
    let swing = 0;
    // The share of a turret's box, less its traverse gear, that is dome.
    let domeShare = 0;

    if (spec.kind === "core") {
        // What flies the ship: a compartment of computing rather than a box with
        // space left in it, so its machinery is priced by the floor it fills. A
        // core buys no capability beyond being the control centre, so this mass
        // and the fragility of a small one are the whole of what stops a ship
        // carrying five of them.
        fittingMass = max(CORE_MINIMUM_FITTING_MASS, CORE_MASS_PER_AREA * capacity) + liningMass;
        if (isCompanionCore(spec)) {
            robots = 1;
            berths = min(interior, COMPANION_BERTH * COMPANION_BERTH * (inner / capacity));
            fittingMass += berths * ROBOT_BAY_MASS_PER_VOLUME + COMPANION_BULK * ROBOT_MASS;
        }
        const layout = coreLayout(spec, interior - berths);
        coreHeld = layout;
        computing = layout.computing;
        fuel = layout.fuel * FUEL_DENSITY;
        metal = layout.hold * METAL_DENSITY;
        generation = layout.generator * GENERATOR_POWER_PER_VOLUME;
        charge = layout.battery * BATTERY_ENERGY_PER_VOLUME;
        // At the battery's share of what a battery the core's size would pass.
        chargeRate =
            layout.battery > 0 ? (layout.battery / layout.room) * BATTERY_POWER_PER_AREA * 2 * (spec.length + spec.width) * height : 0;
        fittingMass += layout.generator * GENERATOR_MASS_PER_VOLUME + layout.battery * BATTERY_MASS_PER_VOLUME;
    } else if (spec.kind === "port") {
        // A collar on its outward face and a coupling behind it.
        fittingMass = PORT_MASS_PER_AREA * capacity;
    } else if (spec.kind === "pad") {
        fittingMass = PAD_MASS_PER_AREA * capacity;
    } else if (spec.kind === "slipway") {
        fittingMass = SLIPWAY_MASS_PER_AREA * capacity;
    } else if (spec.kind === "fighterBay") {
        fittingMass = BAY_WORKSHOP_MASS_PER_VOLUME * bayWorkshop(interior, bay) + CATAPULT_DENSITY * (bay?.rail ?? 0);
    } else if (spec.kind === "claw") {
        // Its arms and the pump behind them, walls and all, weigh what a box over the
        // whole of it would: its block and its reach together.
        fittingMass = CLAW_MASS_PER_AREA * capacity;
    } else if (spec.kind === "tank") {
        // A box whose whole interior is fuel. It packs the box as the box formula
        // assumes, so the inertia below already holds it.
        fittingMass = liningMass;
        fuel = interior * FUEL_DENSITY;
    } else if (spec.kind === "warhead") {
        // A tank whose walls are the casing and whose fuel is the charge.
        fuel = interior * FUEL_DENSITY;
    } else if (spec.kind === "hold") {
        // A box whose whole interior is metal, as a tank's is fuel.
        metal = interior * METAL_DENSITY;
    } else if (spec.kind === "battery") {
        fittingMass = interior * BATTERY_MASS_PER_VOLUME;
        charge = interior * BATTERY_ENERGY_PER_VOLUME;
        chargeRate = BATTERY_POWER_PER_AREA * 2 * (spec.length + spec.width) * height;
    } else if (spec.kind === "generator") {
        fittingMass = interior * GENERATOR_MASS_PER_VOLUME;
        generation = interior * GENERATOR_POWER_PER_VOLUME;
    } else if (spec.kind === "robotBay") {
        const grid = berthGrid(spec);
        robots = grid.across * grid.down;
        berths = interior;
        fittingMass = interior * ROBOT_BAY_MASS_PER_VOLUME + robots * ROBOT_MASS;
    } else if (engine !== null) {
        // Thrust comes out of the nozzle, so it scales with the exit area: each
        // bell square, as wide as it is deep. A thin engine wider than a deck
        // therefore needs more bells, or to be thick, to use its whole face. An
        // engine gets stronger by being made *wider*, which is what stops "just
        // stretch it" being the answer to every propulsion problem.
        //
        // **How hard that face is fed is the machinery's business**, and the
        // machinery is the block the bell was cut out of. A shallow bell leaves a
        // deep chamber with big pumps and drives more mass through the same
        // throat; a deep bell leaves an engine with nothing behind it. Bounded by
        // the throat itself, which chokes rather than passing whatever is pushed
        // at it.
        const feed = engine.machineryLength / (PUMP_DEPTH_WIDTHS * spec.width);
        const supply = feed < THROAT_CHOKE ? feed : THROAT_CHOKE;
        const exitArea = engine.nozzles * engine.exitWidth * engine.exitHeight;
        // The gas through it is the throat's to pass, and each kilogram pushes as hard as its bell expanded it: a
        // long bell's narrow throat passes less, faster, and a short bell's wide one more, slower.
        // `THRUST_PER_EXIT_AREA` is what an exit pushes behind a throat of `NOZZLE_THROAT_FRACTION`.
        const throat = engine.throatWidth / (engine.exitWidth * NOZZLE_THROAT_FRACTION);
        const expanded = expansion(engine.areaRatio) / REFERENCE_EXPANSION;
        const throughput =
            THRUST_PER_EXIT_AREA * exitArea * throat * throat * expanded * supply * (isPressureFed(engine) ? PRESSURE_FED_FLOW : 1);
        // What the bell then keeps pointed the right way. **The two pull opposite
        // ways**, which is the whole of the knob: length taken off the bell is
        // flow gained and aim lost, so the best engine is neither all bell nor all
        // chamber but somewhere inside, and an engine whose nozzle has fallen off
        // throws its gas sideways however hard it is pumping.
        thrust = throughput * engine.divergence;
        exhaustVelocity = engineExhaustVelocity(engine);
        fittingMass = throughput * ENGINE_MASS_PER_NEWTON * (isPressureFed(engine) ? PRESSURE_FED_MASS : 1);
        // The bell weighs its sheet, so a long one costs mass as well as flow.
        fittingMass += bellWallArea(engine) * BELL_MASS_PER_AREA * (isPressureFed(engine) ? PRESSURE_FED_BELL : 1);
        if (isMagnetic(spec)) {
            ringPower = MAGNETIC_POWER_PER_EXIT_AREA * exitArea * (engine.nozzleLength / engine.exitWidth);
            fittingMass += MAGNETIC_MASS_PER_EXIT_AREA * exitArea;
        }
    } else if (mount !== null) {
        gun = isHullGun(spec.kind) ? loaded(hullGunStats(spec), spec) : hullBeamStats(spec);
        // The same two masses a turret carries, by the same reasoning — a tube of
        // steel or an optic out in front, and the machinery that works it behind.
        let protrudingMass: number;
        if (isHullGun(spec.kind)) {
            const outer = BARREL_OUTER_CALIBRES * gun.calibre;
            const section = PI * 0.25 * (outer * outer - gun.calibre * gun.calibre);
            if (spec.kind === "railGun") {
                // The same mass for the same run of rails, however much of it is
                // along the block, braced all the way, and the bank on top.
                const run = railLength(gun.calibre, mount.blockLength, gun.barrelLength);
                const perMetre = section * HULL_DENSITY * RAIL_BARREL_MASS;
                protrudingMass = perMetre * gun.barrelLength;
                const braceSection = gun.braceWidth * BARREL_OUTER_CALIBRES * gun.calibre;
                const bank = RAIL_BANK_MASS_PER_VOLUME * mount.blockLength * spec.width * height;
                fittingMass =
                    (perMetre * run + MECHANISM_MASS_PER_CALIBRE * gun.calibre) * gun.barrelCount +
                    (gun.barrelCount + 1) * braceSection * run * HULL_DENSITY +
                    bank;
            } else {
                protrudingMass = section * gun.barrelLength * HULL_DENSITY;
                fittingMass = (protrudingMass + MECHANISM_MASS_PER_CALIBRE * gun.calibre) * gun.barrelCount + braceMass(gun);
            }
        } else if (spec.kind === "plasmaLance") {
            // Its field gear, and the bank in its base, which weighs as a rail gun's
            // does: its power comes from that and from its fuel, not from an optic.
            protrudingMass = OPTIC_AREAL_DENSITY * PI * 0.25 * gun.calibre * gun.calibre;
            fittingMass = protrudingMass + RAIL_BANK_MASS_PER_VOLUME * LANCE_BASE_SHARE * spec.length * spec.width * height;
        } else {
            protrudingMass = OPTIC_AREAL_DENSITY * PI * 0.25 * gun.calibre * gun.calibre;
            fittingMass = (protrudingMass + BEAM_MASS_PER_WATT * gun.beamPower) * gun.barrelCount;
        }

        // What swings is the barrels alone, about the root they are trunnioned at
        // rather than about the middle of the module — the block does not move.
        // Each is a rod running out from that root, so it carries `m L²/3` there,
        // plus `m d²` for sitting off the centreline.
        // Bracing swings with the barrels, each barrel taking its share of it.
        const braced = braceMass(gun) / gun.barrelCount;
        rodMass = (protrudingMass + braced) * gun.barrelCount;
        // **The bed is built for the arc it sweeps**, and what has to be built to
        // move is the whole weapon: the trunnions and the drive, but also a feed
        // and a recoil path that work at every angle the gun is allowed. So the
        // gear is a share of the weapon's own machinery for each radian of its
        // arc on top of a share for having one (`HULL_GEAR_BASE`, `HULL_GEAR_PER_RADIAN`),
        // and a fixed mount carries none of it.
        // That is how a light hull affords a heavy bore.
        const arc = mountTraverse(spec);
        traverseMass = arc > 0 ? fittingMass * (HULL_GEAR_BASE + HULL_GEAR_PER_RADIAN * arc) : 0;
        fittingMass += traverseMass;
        const middle = (protrudingMass * gun.barrelLength * gun.barrelLength) / 12;
        // A lens turns about its own centre, a barrel about its root.
        const lens = isHullBeam(spec.kind);
        const spin = lens ? middle : (protrudingMass * gun.barrelLength * gun.barrelLength) / 3;
        const braceSpin = braceInertia(gun, braced);
        const braceMiddle = (braced * gun.braceLength * gun.braceLength) / 12;
        const ahead = lens ? mount.trains : mount.trains + gun.barrelLength * 0.5;
        const braceAhead = mount.trains + gun.braceLength * 0.5;
        const each = protrudingMass + braced;
        for (let barrel = 0; barrel < gun.barrelCount; barrel++) {
            const offset = (barrel - (gun.barrelCount - 1) * 0.5) * gun.barrelSpacing;
            swing += spin + braceSpin + each * offset * offset;
            // The module's own moment wants them about its centre instead, which is
            // the rod's own moment plus where its centre of mass actually sits.
            rodInertia += middle + protrudingMass * ahead * ahead + braceMiddle + braced * braceAhead * braceAhead + each * offset * offset;
            rodMoment += protrudingMass * ahead + braced * braceAhead;
        }
    } else if (spec.kind === "turret" || spec.kind === "beamTurret") {
        gun =
            spec.kind === "turret"
                ? loaded(
                      gunStats(
                          spec.length,
                          spec.width,
                          spec.barrels,
                          barrelCalibres(spec),
                          turretDecks(spec, height) * loadingShare(spec),
                          boreScale(spec),
                      ),
                      spec,
                  )
                : beamGunStats(spec.length, spec.width, spec.barrels, loadingShare(spec));

        // What hangs off the front of the mount, per barrel or emitter. The two
        // archetypes differ in what that is and in almost nothing else: both are a
        // mass held out ahead of the pivot, and both pay for it in traverse.
        let protrudingMass: number;
        if (spec.kind === "turret") {
            // A barrel is a thick-walled tube, taken as steel filling the annulus
            // between the bore and an outside diameter of twice the calibre.
            const outerDiameter = 2 * gun.calibre;
            const barrelSection = PI * 0.25 * (outerDiameter * outerDiameter - gun.calibre * gun.calibre);
            protrudingMass = barrelSection * gun.barrelLength * HULL_DENSITY;
            // Plus the machinery behind each barrel, which every barrel needs its own
            // of and which does not scale down as steeply as the tube does.
            const mechanismMass = MECHANISM_MASS_PER_CALIBRE * gun.calibre;
            fittingMass = (protrudingMass + mechanismMass) * gun.barrelCount + braceMass(gun);
        } else {
            // A laser's mass is its optic and the plant that feeds it, and neither
            // resembles a gun's. There is no tube of steel and no loading machinery,
            // which is why a beam mount comes out lighter than a gun on the same
            // footprint — and, having nothing long held out in front, quicker round.
            protrudingMass = OPTIC_AREAL_DENSITY * PI * 0.25 * gun.calibre * gun.calibre;
            const headMass = BEAM_MASS_PER_WATT * gun.beamPower;
            fittingMass = (protrudingMass + headMass) * gun.barrelCount;
        }

        // What protrudes is the one part of a module that is not shaped like the
        // box it is declared as: each piece is a rod running outward from the pivot
        // at the mount's centre, so it contributes `m L²/3` rather than its share
        // of the box, plus `m d²` for sitting `d` off the centreline. This is what
        // makes reach cost traverse — the box formula cannot see a barrel at all,
        // and under it a long gun and a stubby one of the same weight came round
        // equally fast.
        const braced = braceMass(gun) / gun.barrelCount;
        rodMass = (protrudingMass + braced) * gun.barrelCount;
        // **A turret's ring goes all the way round whatever it is told.** The gear
        // is sized by the whole mount, since that is what turns, and a limit on
        // where it may point is programming rather than a simpler machine — so
        // unlike a hull mount's bed this does not shrink when the arc does.
        traverseMass = (structureMass + fittingMass) * (spec.turning ?? TRAVERSE_GEAR_FRACTION);
        fittingMass += traverseMass;
        // **Only the dome turns.** It is the square the barrels sit across, one deck
        // deep; the rest of the box, and every deck below, is the base — loading
        // gear, the plant, and the ring and drive themselves — which stays put.
        const dome = spec.length < spec.width ? spec.length : spec.width;
        const share = (dome * dome) / (spec.length * spec.width) / turretDecks(spec, height);
        domeShare = share < 1 ? share : 1;
        const spin = (protrudingMass * gun.barrelLength * gun.barrelLength) / 3 + braceInertia(gun, braced);
        const each = protrudingMass + braced;
        for (let barrel = 0; barrel < gun.barrelCount; barrel++) {
            const offset = (barrel - (gun.barrelCount - 1) * 0.5) * gun.barrelSpacing;
            rodInertia += spin + each * offset * offset;
        }
    }

    const mass = structureMass + fittingMass + fuel + metal;
    // Everything but the barrels rotates as the box it is: walls, and machinery
    // packed inside them.
    const boxMass = mass - rodMass;
    const inertia =
        engine !== null
            ? engineInertia(spec, engine, structureMass - skinVolume * HULL_DENSITY + fittingMass, skinVolume * HULL_DENSITY)
            : mount !== null
              ? // The block sits half a barrel aft of the module's middle, and the
                // barrels have already been measured from there.
                (boxMass * (mount.blockLength * mount.blockLength + spec.width * spec.width)) / 12 +
                boxMass * (mount.reach * 0.5) * (mount.reach * 0.5) +
                rodInertia
              : triangle !== null
                ? // The shape's own second moment, per unit of the floor it encloses.
                  // For a rectangle this is `(l² + w²) / 12` exactly, so the two are
                  // one law rather than a box's and a special case.
                  (boxMass * polygonMomentOfArea(triangle)) / floor + rodInertia
                : (boxMass * (spec.length * spec.length + spec.width * spec.width)) / 12 + rodInertia;

    const massAlong =
        mass > 0
            ? engine !== null
                ? engineMoment(engine, structureMass - skinVolume * HULL_DENSITY + fittingMass, skinVolume * HULL_DENSITY) / mass
                : mount !== null
                  ? (rodMoment - boxMass * mount.reach * 0.5) / mass
                  : 0
            : 0;

    if (domeShare > 0) {
        const dome = spec.length < spec.width ? spec.length : spec.width;
        swing = ((boxMass - traverseMass) * domeShare * dome * dome) / 6 + rodInertia;
    }

    return {
        thickness: height,
        wallThickness,
        wallVolume,
        structureMass,
        fittingMass,
        mass,
        capacity,
        inertia,
        massAlong,
        hitPoints: structureMass,
        thrust,
        exhaustVelocity,
        ringPower,
        fuel,
        metal,
        lining,
        interior,
        gun,
        traverseMass,
        swingInertia: mount === null && domeShare === 0 ? inertia : swing,
        pumpRate:
            spec.kind === "claw"
                ? CLAW_PUMP_PER_METRE * width
                : spec.kind === "pad"
                  ? PAD_PUMP_PER_METRE * width
                  : spec.kind === "port"
                    ? PORT_PUMP_PER_METRE * width
                    : spec.kind === "slipway"
                      ? SLIPWAY_PUMP_PER_METRE * width
                      : spec.kind === "fighterBay"
                        ? BAY_PUMP_PER_METRE * width
                        : 0,
        charge,
        chargeRate,
        generation,
        robots,
        robotMass: robots * robotMassIn(spec),
        berths,
        complexity: complexityOf(spec, coreHeld),
        controlRadius: controlRadius(computing),
    };
}

/**
 * The gun a turret mount of this size carries.
 *
 * The bore is set by how wide the mount is, and the barrel is `calibres` of
 * that bore long. Everything after that is physics: charge energy scales with
 * the volume of bore it fills, less so past `BARREL_CALIBRES`, shell mass with
 * the cube of calibre, and muzzle velocity is whatever dividing one by the
 * other leaves.
 *
 * The trade this produces is the real one. A bigger dome buys a heavier
 * shell that hits harder but flies slower and reloads less often; a longer
 * barrel buys velocity — flatter trajectory, shorter flight time, less lead to
 * misjudge — at the cost of steel that traverses more sluggishly, and past
 * `BARREL_CALIBRES` of bracing as well. The barrel is not held to the mount's
 * own length: it is out over the ship, and the arc it leaves is the price.
 *
 * **Multiple barrels** put a row of what are essentially independent guns on
 * one mount, firing in turn, so the mount's rate of fire rises — twice over,
 * since each barrel is narrower than a single gun would be and a narrower gun
 * cycles faster. A row shares its bracing (`braceMass`), so long barrels cost
 * it less than they cost one gun.
 *
 * Two rules shape that row, and they are independent of each other. Saying so
 * is worth the space, because they look related and are not:
 *
 * - **How much bore.** A mount of a given dome is allowed a fixed total bore,
 *   `dome * CALIBRE_FRACTION`, and `n` barrels divide it — so calibre falls as
 *   `1/n`. This is a *budget*, not a packing constraint: the barrels never come
 *   close to filling the face, and there would be room for far more of them.
 *   What it says is that a mount of a given size is worth the same weight of
 *   metal downrange however it is arranged, and the interesting choice is
 *   whether to spend it on one heavy shell or many light ones.
 * - **Where the barrels go.** They spread evenly right across the mount face
 *   with `n + 1` equal gaps, so there is one whole gap outboard of each end
 *   barrel and the row is as wide as the mount can make it. Nothing is chosen
 *   here — the face and the barrel count between them fix the spacing, which
 *   is why there is no constant. It cannot overhang, either: the row spans
 *   `(n-1)/(n+1)` of the face and that is under 1 for every `n`.
 *
 * The face in question, and the bore's too, is the *dome*: the smaller of the
 * mount's two dimensions, because a turret traverses. At rest the row lies
 * across the width; ninety degrees round it lies along the length, and a
 * mount wider than it is long would otherwise sweep a row of barrels through
 * whatever is beside it. Taking the lesser makes what turns the circle
 * inscribed in the footprint, which is what a barbette is.
 *
 * **The rest of the box is loading gear**, so which way round a box is drawn
 * does not matter: the dome sets the gun, and the box's area — and depth, when
 * thick — beyond the dome's own square loads it faster, by the law a hull
 * gun's block does (`turretCycleTime`).
 *
 * Note what this does *not* model: the barrels fire parallel, never converged,
 * so a barrel `d` off the mount's centreline misses the aim point by `d` at
 * every range. That is a real effect and currently a small one, ships being
 * far wider than the row; against small targets it would bite, and harmonising
 * the barrels to converge at a chosen range is the natural answer when it does.
 */
export function gunStats(
    mountLength: number,
    mountWidth: number,
    barrelCount: number = 1,
    calibres: number = BARREL_CALIBRES,
    decks: number = 1,
    bore: number = 1,
): GunStats {
    const dome = mountWidth < mountLength ? mountWidth : mountLength;
    const wide = (dome * CALIBRE_FRACTION * bore) / barrelCount;
    const calibre = wide < MAX_TURRET_CALIBRE ? wide : MAX_TURRET_CALIBRE;
    const barrelLength = calibre * calibres;

    const boreArea = PI * 0.25 * calibre * calibre;
    const roundMass = boreArea * (calibre * SHELL_CALIBRES) * SHELL_DENSITY;
    const muzzleEnergy = muzzleEnergyOf(calibre, calibres);
    const muzzleSpeed = sqrt((2 * muzzleEnergy) / roundMass);
    // One whole gap outboard of each end barrel, so `n` barrels make `n + 1`
    // gaps. Zero rather than a notional half-face for a single barrel, which has
    // nothing to be spaced from.
    const barrelSpacing = barrelCount > 1 ? dome / (barrelCount + 1) : 0;

    return {
        type: GunType.Projectile,
        calibre,
        barrelLength,
        braceLength: braceLengthOf(calibre, calibres),
        braceWidth: BRACE_CALIBRES * calibre,
        barrelCount,
        barrelSpacing,
        roundMass,
        casing: roundMass,
        propellant: muzzleEnergy / PROPELLANT_ENERGY,
        shotEnergy: 0,
        plasmaReach: 0,
        jetThrust: 0,
        bankEnergy: 0,
        bankPower: 0,
        muzzleSpeed,
        muzzleEnergy,
        scatter: barrelScatter(calibres),
        beamPower: 0,
        cycleTime: turretCycleTime(calibre, ((mountLength * mountWidth) / (dome * dome)) * decks) / barrelCount,
        beamOnTime: 0,
        burst: null,
    };
}

/**
 * How long one of a turret's barrels takes to load, seconds, given how many
 * squares of its dome its box holds: the dome's own square loads at
 * `CYCLE_TIME_PER_CALIBRE`, and more gear beyond it approaches `LOADING_FLOOR`
 * of that, as a hull gun's deeper block does.
 */
function turretCycleTime(calibre: number, gear: number): number {
    return CYCLE_TIME_PER_CALIBRE * calibre * (LOADING_FLOOR + (1 - LOADING_FLOOR) / gear);
}

/**
 * The beam a laser mount of this size projects.
 *
 * A laser is not a gun with the shell removed, and almost none of a gun's
 * arithmetic survives the translation. There is no bore, no charge, no round
 * and no barrel; what there is instead is an aperture, a power limit set by
 * that aperture, and a bank of stored energy that decides how long the mount
 * can hold the trigger down.
 *
 * **Width buys power, length buys endurance.** The optic sits across the
 * mount's smaller face and the power it can pass goes as its area, so a wider
 * mount projects a harder beam. The capacitor bank fills the mount's volume,
 * so a *longer* mount of the same width holds the beam on for longer without
 * making it any stronger. The dwell that falls out is `L/W` — an aspect ratio
 * and not a size, so a mount cannot buy endurance simply by being huge.
 *
 * That is deliberately the opposite trade from a gun, where the dome buys
 * weight of shell, the barrel muzzle velocity and the rest rate of fire. The two archetypes want differently
 * shaped mounts, which is most of what makes having both interesting.
 *
 * **What is not modelled here, and why it is worth knowing about.** A beam
 * leaving an aperture `D` at wavelength `λ` spreads at `1.22 λ / D`, so its
 * spot at range `R` is `D + 2.44 λ R / D` and the intensity that does the
 * damage is the power divided by that area. Nothing consumes intensity yet —
 * a hit is a hit — so the figure is not computed, but it is the reason the
 * aperture is sized as it is, and ROADMAP.md §12 holds the rest: that a small
 * aperture concentrates harder while a large one reaches further, that
 * wavelength moves the same curve, and that reflective armour answers it.
 *
 * **Multiple barrels are a discount, not a bargain.** `n` emitters divide the
 * optic's *area*, so each is `D/√n` across and passes `1/n` the power: the
 * mount's total output is unchanged however it is split, exactly as a gun's
 * bore budget is. What splitting costs is focus — every sub-beam spreads `√n`
 * times faster than the single optic would have. There is no reason to build
 * one until a mount can track more than one target, and if every design
 * settles on a single emitter that is the laws working rather than failing.
 */
export function beamGunStats(mountLength: number, mountWidth: number, barrelCount: number = 1, bank: number = 1): GunStats {
    // One disc, or `n` discs dividing the same area between them.
    const face = mountWidth < mountLength ? mountWidth : mountLength;
    const wide = (face * BEAM_APERTURE_FRACTION) / sqrt(barrelCount);
    const aperture = wide < MAX_TURRET_CALIBRE ? wide : MAX_TURRET_CALIBRE;
    const apertureArea = PI * 0.25 * aperture * aperture;

    // What the optic can pass without destroying itself, which is the whole of
    // what limits a beam mount's output.
    const power = OPTIC_INTENSITY_LIMIT * apertureArea;

    // The bank fills the mount, and feeds one emitter at a time.
    const depth = face < DECK_HEIGHT ? face : DECK_HEIGHT;
    const stored = BEAM_STORED_ENERGY_PER_VOLUME * mountLength * mountWidth * depth * bank;
    const beamOnTime = stored / power;

    // No barrel: a housing round the optic, as deep as the optic is wide.
    const barrelLength = aperture * BEAM_EMITTER_APERTURES;

    // Emitters spread across the mount face the same way barrels do, for the
    // same reason — one whole gap outboard of each.
    const barrelSpacing = barrelCount > 1 ? face / (barrelCount + 1) : 0;

    return {
        type: GunType.Beam,
        calibre: aperture,
        barrelLength,
        braceLength: 0,
        braceWidth: 0,
        barrelCount,
        barrelSpacing,
        // A beam has no round, so nothing here describes one. Negative muzzle
        // speed is how a weapon says it arrives the instant it is fired.
        roundMass: 0,
        casing: 0,
        propellant: 0,
        shotEnergy: power * beamOnTime,
        plasmaReach: 0,
        jetThrust: 0,
        bankEnergy: 0,
        bankPower: 0,
        muzzleSpeed: -1,
        muzzleEnergy: 0,
        scatter: 0,
        beamPower: power,
        beamOnTime,
        cycleTime: beamOnTime / BEAM_DUTY_CYCLE,
        burst: null,
    };
}

/**
 * Seconds a mount at rest takes to swing through `angle` and stop, under the
 * rate and acceleration limits — accelerating, perhaps cruising, then braking.
 */
export function slewTime(angle: number, rate: number, accel: number): number {
    if (!(angle > 0)) return 0;
    if (!(rate > 0) || !(accel > 0)) return Infinity;
    // Too short a swing to reach the top rate: half accelerating, half braking.
    if (rate * rate >= angle * accel) return 2 * sqrt(angle / accel);
    return angle / rate + rate / accel;
}

/**
 * Traverse acceleration limit, radians per second squared.
 *
 * Torque grows with the mount's mass and resistance with its inertia, so what
 * survives is a ratio: mass alone does not slow a mount down, but mass spread
 * out along a barrel does.
 */
export function traverseAccel(mass: number, inertia: number): number {
    return (TRAVERSE_TORQUE_PER_KG * mass) / inertia;
}

/**
 * How fast a weapon mount's drive can swing it, radians per second squared.
 *
 * A turret's drive is its traverse gear (`turning`), and swings only its dome
 * and barrels, so a wide turret, whose sides are base, trains briskly for its
 * size. A hull mount swings only its barrels, and its drive is sized by the weapon
 * it trains rather than the block it is welded into — so a deeper block,
 * which is more loading gear behind the same barrels, trains them no faster
 * and no slower.
 */
export function mountAccel(spec: ModuleSpec, stats: ModuleStats): number {
    if (isHullMount(spec.kind)) return traverseAccel(stats.fittingMass, stats.swingInertia);
    return (TRAVERSE_TORQUE_PER_GEAR_KG * stats.traverseMass) / stats.swingInertia;
}
