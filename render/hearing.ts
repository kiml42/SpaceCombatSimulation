/**
 * What a microphone on a ship's hull hears: the arithmetic behind the battle's
 * sound, kept apart from the Web Audio that plays it so it can be tested.
 *
 * **There is no air, so nothing is heard through it.** Sound reaches the
 * microphone only through the hull it is bolted to: the ship's own engines and
 * guns, and whatever strikes it. A shell bursting a hundred metres off is
 * silent until its fragments land. Distance is measured across the hull, from
 * the source to the flown core, where the microphone is. With nowhere for it
 * to go, a hull rings as a whole and loses little to damping, so distance
 * matters only a little: a far source is a little quieter, duller, and has
 * less of a side to come from.
 *
 * Presentation only, like the flashes: it reads a snapshot and the impact log,
 * and nothing here may change what happens. DOM-free.
 */

import {
    IMPACT_BEAM,
    IMPACT_PLUME,
    IMPACT_SHATTER,
    IMPACT_STRAIN,
    PLUME_POWER_PER_NEWTON,
    IMPACT_COLLISION,
    IMPACT_EXIT,
    IMPACT_MUZZLE,
    IMPACT_ROUND,
    RAGGED_INTEGRITY,
    ROBOT_VIEW_STRIDE,
    type GunStats,
    type ShipDesign,
    type ShipView,
} from "../sim/index.js";

/** Each kind of sound, with a volume of its own, for the balance between them. */
export const SOUND_PARTS = [
    { part: "engines", label: "Engines" },
    { part: "weapons", label: "Firing" },
    // What strikes the hull: rounds, beams, plumes, and hulls meeting hard.
    { part: "hits", label: "Hits" },
    { part: "damage", label: "Damage" },
    // Robots' footfalls, pads, and hulls touching gently.
    { part: "other", label: "Other" },
] as const;

export type SoundPart = (typeof SOUND_PARTS)[number]["part"];
/** Each part's volume: 0 silent, 1 as made, up to `LOUDEST_PART`. */
export type SoundParts = Readonly<Record<SoundPart, number>>;
export const LOUDEST_PART = 2;

/** Every part at `volume`. */
export function everySoundPart(volume: number): Record<SoundPart, number> {
    return Object.fromEntries(SOUND_PARTS.map(({ part }) => [part, volume])) as Record<SoundPart, number>;
}

/** The share of a source heard as the whole hull ringing, whatever the distance. */
export const REVERBERANT_SHARE = 0.6;
/** Metres of hull over which the share that comes straight across falls to half. */
export const HALF_LOUD_DISTANCE = 8;
/** The brightest a source right at the microphone is heard, Hz. */
const NEAR_CUTOFF = 12000;
/** Metres of hull over which that brightness halves: damping takes the high notes first, but slowly. */
const HALF_BRIGHT_DISTANCE = 40;
/** The dullest anything is heard, Hz. */
const FAR_CUTOFF = 300;

/** Where the microphone is, body frame, and which way is right of the bow. */
export interface Microphone {
    x: number;
    y: number;
    rightX: number;
    rightY: number;
    /** Half the hull's width, metres: how far off the bow a source is heard fully to one side. */
    span: number;
}

/** The flown core, or the middle of the hull without one, facing the way the ship points. */
export function microphoneOf(ship: ShipView, out: Microphone): Microphone {
    const design = ship.currentStructure;
    out.x = 0;
    out.y = 0;
    const flown = ship.flownCore === undefined ? undefined : design.modules[ship.flownCore];
    if (flown !== undefined) {
        out.x = flown.x;
        out.y = flown.y;
    } else
        for (let k = 0; k < design.cores.length; k++) {
            if (ship.coresWorking !== undefined && ship.coresWorking[k] === false) continue;
            const module = design.modules[design.cores[k]!];
            if (module === undefined) continue;
            out.x = module.x;
            out.y = module.y;
            break;
        }
    // World y is up, so right of a bow along (cos h, sin h) is (sin h, −cos h).
    const h = (ship.heading ?? ship.angle) - ship.angle;
    out.rightX = Math.sin(h);
    out.rightY = -Math.cos(h);
    out.span = Math.max(1, design.radius);
    return out;
}

/** How a source is heard: how loud, how bright, and where, −1 left to 1 right. */
export interface Heard {
    gain: number;
    cutoff: number;
    pan: number;
}

/** A source at `x`, `y` on the hull, body frame, `loudness` 0 to 1 at the microphone. */
export function hear(mic: Microphone, x: number, y: number, loudness: number, out: Heard): Heard {
    const dx = x - mic.x;
    const dy = y - mic.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    // A closed hull rings as a whole, losing little to damping, so most of what is heard is that
    // and the same anywhere aboard; only the share that comes straight across falls with distance.
    const direct = (1 - REVERBERANT_SHARE) / Math.sqrt(1 + (3 * distance) / HALF_LOUD_DISTANCE);
    out.gain = loudness * (REVERBERANT_SHARE + direct);
    out.cutoff = Math.max(FAR_CUTOFF, NEAR_CUTOFF / Math.sqrt(1 + (3 * distance) / HALF_BRIGHT_DISTANCE));
    // Only what comes straight across has a side to come from; the hull's ringing is all round.
    const side = Math.max(-1, Math.min(1, (dx * mic.rightX + dy * mic.rightY) / mic.span));
    out.pan = (0.8 * side * direct) / (REVERBERANT_SHARE + direct);
    return out;
}

/** `value` placed between `low` and `high` on a log scale, 0 to 1. */
export function decade(value: number, low: number, high: number): number {
    if (!(value > low)) return 0;
    if (value >= high) return 1;
    return Math.log10(value / low) / Math.log10(high / low);
}

/** What a sound comes from. */
export type Source = "shot" | "impact" | "exit" | "crash" | "bump" | "beam" | "plume" | "shatter" | "strain";

/** Closing speed below which hulls touching make no sound, m/s. */
export const QUIET_SPEED = 0.2;
/** Closing speed below which hulls meeting is a bump rather than a crash, m/s. */
export const BUMP_SPEED = 2;

/**
 * Which impacts make a sound, and as what: none for a burst, which is in open
 * space. `speed` is how fast it happened, which tells a bump from a crash.
 */
export function sourceOf(kind: number, speed = 0): Source | null {
    switch (kind) {
        case IMPACT_MUZZLE:
            return "shot";
        case IMPACT_ROUND:
            return "impact";
        case IMPACT_EXIT:
            return "exit";
        case IMPACT_COLLISION:
            // Slower than this is hulls resting against each other, logged every step: no sound.
            if (speed < QUIET_SPEED) return null;
            return speed < BUMP_SPEED ? "bump" : "crash";
        case IMPACT_BEAM:
            return "beam";
        case IMPACT_PLUME:
            return "plume";
        case IMPACT_SHATTER:
            return "shatter";
        case IMPACT_STRAIN:
            return "strain";
        default:
            return null;
    }
}

/** How near a strained weld came to tearing, from just logged (0) to on the point of it (1), given `IMPACT_STRAIN`'s share of its strength. */
export function strainNearness(share: number): number {
    return Math.max(0, Math.min(1, (share - 0.5) / 0.5));
}

/** How loud a weld straining is, from its share: quiet when barely loaded, as loud as a hit on the point of tearing. */
export function strainLoudness(share: number): number {
    return 0.25 + 0.75 * strainNearness(share);
}

/** What sort of weapon a gun is, to be heard as. */
export type GunSound = "gun" | "rail" | "beam" | "lance";

export function gunSound(gun: GunStats): GunSound {
    if (gun.beamPower > 0) return gun.plasmaReach > 0 ? "lance" : "beam";
    // No propellant: the round is thrown by a field, not a charge.
    return gun.propellant > 0 ? "gun" : "rail";
}

/** A capacitor charging, as heard: how loud, where, how full (0 to 1) and how fast its gun's rounds go (0 to 1). */
export interface Charging extends Heard {
    fill: number;
    fast: number;
}

/**
 * The loudest of the ship's capacitors charging towards a next shot, by its
 * gun's load in the snapshot: a rail gun's bank, or a beam's or plasma
 * lance's reload. Silent where none is.
 */
export function charging(ship: ShipView, mic: Microphone, out: Charging): Charging {
    out.gain = 0;
    const design = ship.currentStructure;
    const load = ship.turretLoad;
    const reloading = ship.turretReloading;
    if (load === undefined || reloading === undefined) return out;
    for (let t = 0; t < design.turrets.length; t++) {
        const turret = design.turrets[t]!;
        if (!reloading[t]) continue;
        const sound = gunSound(turret.gun);
        if (sound === "gun") continue;
        const module = design.modules[turret.module];
        if (module === undefined) continue;
        const size = sound === "rail" ? decade(turret.gun.calibre, 0.005, 0.5) : decade(turret.gun.beamPower, 1e6, 1e9);
        hear(mic, module.x, module.y, 0.3 + 0.7 * size, heard);
        if (heard.gain <= out.gain) continue;
        out.gain = heard.gain;
        out.pan = heard.pan;
        out.cutoff = heard.cutoff;
        out.fill = Math.max(0, Math.min(1, load[t] ?? 0));
        out.fast = sound === "rail" ? decade(turret.gun.muzzleSpeed, 1000, 10000) : 0.5;
    }
    return out;
}

/**
 * The loudest of the ship's plasma lances crackling with its held charge, as
 * the lightning on its mount shows: `fill` is how charged, 0 to 1, and `fast`
 * how big the lance is. Silent where none sparks.
 */
export function sparking(ship: ShipView, mic: Microphone, out: Charging): Charging {
    out.gain = 0;
    const design = ship.currentStructure;
    const sparks = ship.turretSparks;
    if (sparks === undefined) return out;
    for (let t = 0; t < design.turrets.length; t++) {
        const fill = sparks[t] ?? 0;
        if (!(fill > 0)) continue;
        const turret = design.turrets[t]!;
        const module = design.modules[turret.module];
        if (module === undefined) continue;
        const size = decade(turret.gun.beamPower, 1e8, 1e10);
        hear(mic, module.x, module.y, (0.4 + 0.6 * size) * Math.min(1, fill), heard);
        if (heard.gain <= out.gain) continue;
        out.gain = heard.gain;
        out.pan = heard.pan;
        out.cutoff = heard.cutoff;
        out.fill = Math.min(1, fill);
        out.fast = size;
    }
    return out;
}

/** The turret whose mount is nearest `x`, `y`, body frame, or -1 for none. */
export function nearestTurret(design: ShipDesign, x: number, y: number): number {
    let best = -1;
    let bestD = Infinity;
    for (let t = 0; t < design.turrets.length; t++) {
        const module = design.modules[design.turrets[t]!.module];
        if (module === undefined) continue;
        const d = (module.x - x) ** 2 + (module.y - y) ** 2;
        if (d < bestD) {
            bestD = d;
            best = t;
        }
    }
    return best;
}

/** Joules over which a shot or hit goes from barely heard to as loud as it gets. */
export const QUIETEST_BLOW = 1e3;
export const LOUDEST_BLOW = 1e8;

/** How loud a blow of `energy` joules is right at the microphone, 0 to 1. */
export function blowLoudness(energy: number): number {
    return 0.15 + 0.85 * decade(energy, QUIETEST_BLOW, LOUDEST_BLOW);
}

/** How far hulls meeting crumple each other, 0 to 1: from a heavy shell's blow, by way of a ram, to a ship driven into a rock. */
export function crumpling(energy: number): number {
    return decade(energy, 1e7, 1e11);
}

/** How loud hulls meeting are: as a blow, and louder as they crumple. */
export function crashLoudness(energy: number): number {
    return blowLoudness(energy) * (1 + 0.5 * crumpling(energy));
}

/**
 * The lowest note a blow rings at, Hz: a heavy one shakes more of the hull,
 * so rings lower.
 */
export function blowPitch(energy: number): number {
    return 900 - 780 * decade(energy, QUIETEST_BLOW, LOUDEST_BLOW);
}

/** Newtons over which an engine goes from the smallest to the biggest sounding: what sets its pitch. */
export const SMALLEST_THRUST = 1e4;
export const BIGGEST_THRUST = 2e7;
/**
 * Newtons of thrust an engine is heard at a loudness of 1 with, at the
 * microphone. Loudness goes with the root of power, which goes with thrust at
 * a given exhaust speed, so four times the thrust is twice as loud, without
 * end: a big engine far aft still outroars a small one beside the core.
 */
export const UNIT_THRUST = 1e6;

/**
 * How loud plumes putting `power` watts into a hull are, right at the
 * microphone: as loud as the thrust that makes that much flame, by the same
 * law, so three plumes are as loud together as their engines would be.
 */
export function plumeLoudness(power: number): number {
    return Math.sqrt(Math.max(0, power) / PLUME_POWER_PER_NEWTON / UNIT_THRUST);
}

/**
 * Everything a ship's engines put into its hull this frame, summed: how hard
 * they rumble, how big the engines doing it are (0 small to 1 large, which
 * sets the pitch), where they are heard, and which have just lit or gone out.
 */
export interface EngineNoise {
    /** The roar of the bigger engines and of the smaller: their powers added, so the root of their loudnesses squared. */
    big: number;
    small: number;
    /** How loud every engine of the ship's design is, all at full throttle. */
    full: number;
    /** Weighted size of each's engines, 0 to 1, by thrust from `SMALLEST_THRUST` to `BIGGEST_THRUST`. */
    bigSize: number;
    smallSize: number;
    pan: number;
    cutoff: number;
    /** Total loudness of engines lit and put out this frame, and where the loudest was. */
    lit: number;
    litPan: number;
    litCutoff: number;
    out: number;
    outPan: number;
    outCutoff: number;
}

const heard: Heard = { gain: 0, cutoff: 0, pan: 0 };

/**
 * Newtons below which an engine is heard only with the smaller engines, and
 * above which only with the bigger; between, with both. Two voices, so a big
 * ship's thrusters are not lost in its main engines' roar.
 */
export const SMALL_THRUST = 5e4;
export const BIG_THRUST = 5e5;

/** The loudness of the quietest engine a ship is heard by, so one without any is not heard by nothing. */
const QUIETEST_FULL = Math.sqrt(SMALLEST_THRUST / UNIT_THRUST);

/** Below this throttle, an engine is out. */
const LIT_THROTTLE = 0.02;

/**
 * What the ship's engines sound like this frame, given each engine's throttle
 * last frame in `was`, which is updated to this frame's. A `was` of the wrong
 * length, as for a ship just picked, is taken as every engine already where it
 * is, so picking a ship does not light them all at once.
 */
export function engineNoise(ship: ShipView, mic: Microphone, was: number[], out: EngineNoise): EngineNoise {
    const engines = ship.currentStructure.engines;
    const fresh = was.length !== engines.length;
    if (fresh) was.length = engines.length;
    out.big = 0;
    out.small = 0;
    out.bigSize = 0;
    out.smallSize = 0;
    out.pan = 0;
    out.cutoff = 0;
    out.lit = 0;
    out.litPan = 0;
    out.litCutoff = 0;
    out.out = 0;
    out.outPan = 0;
    out.outCutoff = 0;
    let weight = 0;
    let loudestLit = 0;
    let loudestOut = 0;
    let bigs = 0;
    let smalls = 0;
    // Engines are unrelated noises, so their powers add: loudness squared.
    let full = 0;
    for (const engine of (ship.blueprint ?? ship.currentStructure).engines) {
        full += hear(mic, engine.x, engine.y, Math.sqrt(engine.maxThrust / UNIT_THRUST), heard).gain ** 2;
    }
    out.full = Math.max(QUIETEST_FULL, Math.sqrt(full));
    for (let e = 0; e < engines.length; e++) {
        const engine = engines[e]!;
        const throttle = ship.throttles[e] ?? 0;
        const before = fresh ? throttle : (was[e] ?? 0);
        was[e] = throttle;
        const size = decade(engine.maxThrust, SMALLEST_THRUST, BIGGEST_THRUST);
        // A valve opening or shutting is a knock, louder for a bigger engine and a bigger change.
        if (before < LIT_THROTTLE !== throttle < LIT_THROTTLE) {
            hear(mic, engine.x, engine.y, 0.2 + 0.8 * size, heard);
            const knock = heard.gain * Math.abs(throttle - before);
            if (throttle >= LIT_THROTTLE) {
                out.lit += knock;
                if (knock > loudestLit) {
                    loudestLit = knock;
                    out.litPan = heard.pan;
                    out.litCutoff = heard.cutoff;
                }
            } else {
                out.out += knock;
                if (knock > loudestOut) {
                    loudestOut = knock;
                    out.outPan = heard.pan;
                    out.outCutoff = heard.cutoff;
                }
            }
        }
        if (throttle < LIT_THROTTLE) continue;
        hear(mic, engine.x, engine.y, Math.sqrt((throttle * engine.maxThrust) / UNIT_THRUST), heard);
        const g = heard.gain;
        // Which voice an engine is heard in goes by its own thrust, whatever else the ship has.
        const share = decade(engine.maxThrust, SMALL_THRUST, BIG_THRUST);
        const big = g * g * share;
        const small = g * g * (1 - share);
        out.big += big;
        out.small += small;
        out.bigSize += big * size;
        bigs += big;
        out.smallSize += small * size;
        smalls += small;
        out.pan += g * heard.pan;
        out.cutoff += g * heard.cutoff;
        weight += g;
    }
    out.big = Math.sqrt(out.big);
    out.small = Math.sqrt(out.small);
    if (weight > 0) {
        out.bigSize = bigs > 0 ? out.bigSize / bigs : 0;
        out.smallSize = smalls > 0 ? out.smallSize / smalls : 0;
        out.pan /= weight;
        out.cutoff /= weight;
    } else {
        out.cutoff = NEAR_CUTOFF;
    }
    return out;
}

/** Loudness summed over a frame's worth of something, and where the loudest of it was. */
export interface Breaking {
    loudness: number;
    pan: number;
    cutoff: number;
}

/** What happened to the hull's modules since last frame. */
export interface HullChanges {
    /** Modules whose integrity ran out. */
    destroyed: Breaking;
    /** Modules that went down past `RAGGED_INTEGRITY` without running out. */
    battered: Breaking;
}

export function hullChanges(): HullChanges {
    return {
        destroyed: { loudness: 0, pan: 0, cutoff: 0 },
        battered: { loudness: 0, pan: 0, cutoff: 0 },
    };
}

function clear(out: Breaking): void {
    out.loudness = 0;
    out.pan = 0;
    out.cutoff = NEAR_CUTOFF;
}

/** `heard` added to `out`, which is heard from somewhere between, as loud as both. */
function add(out: Breaking, loudness: number): void {
    const total = out.loudness + loudness;
    if (!(total > 0)) return;
    out.pan = (out.pan * out.loudness + heard.pan * loudness) / total;
    out.cutoff = Math.max(out.cutoff === NEAR_CUTOFF && out.loudness === 0 ? 0 : out.cutoff, heard.cutoff);
    out.loudness = total;
}

/**
 * How each module's integrity has changed since last frame, given it then
 * in `was`, which is updated. A `was` of the wrong length, for a ship just
 * picked or just changed shape, hears nothing.
 */
export function hullChangesOf(ship: ShipView, mic: Microphone, was: Map<number, number>, out: HullChanges): HullChanges {
    const modules = ship.currentStructure.modules;
    const n = modules.length;
    // Keyed by each module's own index, so a piece coming off keeps what the rest were.
    const fresh = was.size === 0;
    clear(out.destroyed);
    clear(out.battered);
    for (let m = 0; m < n; m++) {
        const module = modules[m]!;
        const now = ship.integrity[m] ?? 0;
        const key = moduleKey(ship.currentStructure, m);
        const before = fresh ? now : (was.get(key) ?? now);
        was.set(key, now);
        const heft = 0.3 + 0.7 * decade(module.stats.mass, 10, 1e5);
        if (before > 0 && now <= 0) {
            hear(mic, module.x, module.y, heft, heard);
            add(out.destroyed, heard.gain);
        } else if (before > RAGGED_INTEGRITY && now <= RAGGED_INTEGRITY) {
            hear(mic, module.x, module.y, 0.7 * heft, heard);
            add(out.battered, heard.gain);
        }
    }
    return out;
}

/**
 * How loud a piece coming off is: the mass of every module the design `was`
 * had that `now` has lost, heard from where they were on the old hull.
 * Zero for a design that has lost none. Modules in `skip` (by `moduleKey`)
 * went another way, as shattering, and are not counted.
 */
export function severing(was: ShipDesign, now: ShipDesign, mic: Microphone, out: Breaking, skip?: ReadonlySet<number>): Breaking {
    clear(out);
    if (now.modules.length >= was.modules.length) return out;
    const kept = new Set<number>();
    for (let m = 0; m < now.modules.length; m++) kept.add(moduleKey(now, m));
    let mass = 0;
    let x = 0;
    let y = 0;
    for (let m = 0; m < was.modules.length; m++) {
        const key = moduleKey(was, m);
        if (kept.has(key) || skip?.has(key)) continue;
        const module = was.modules[m]!;
        mass += module.stats.mass;
        x += module.stats.mass * module.x;
        y += module.stats.mass * module.y;
    }
    if (!(mass > 0)) return out;
    hear(mic, x / mass, y / mass, 0.4 + 0.6 * decade(mass, 10, 1e6), heard);
    out.loudness = heard.gain;
    out.pan = heard.pan;
    out.cutoff = heard.cutoff;
    return out;
}

/** Where in `design` the module centred at `x`, `y` in its body's frame is, as a shatter is logged, or -1 for none. */
export function moduleCentredAt(design: ShipDesign, x: number, y: number): number {
    return design.modules.findIndex((module) => Math.abs(module.x - x) < 1e-3 && Math.abs(module.y - y) < 1e-3);
}

/** Welded pieces a hull can be keyed apart by. */
const PIECE_KEYS = 1 << 20;

/**
 * Module `m` of `design`, named so it keeps its name as the hull gains or
 * loses modules. Its layout index alone does not do: a hull welded from two
 * has both's, from 0 each.
 */
export function moduleKey(design: ShipDesign, m: number): number {
    return (design.pieces?.[m] ?? 0) * PIECE_KEYS + design.modules[m]!.index;
}

/** Metres a robot crawls for each footfall heard. */
export const ROBOT_STRIDE = 0.4;

/** Further than this a robot has gone in a frame, metres, and it was put there rather than walked. */
const FARTHEST_WALK = 5;

/** A robot's foot coming down: when in the frame, as a share of it, which foot, and how it is heard. */
export interface Footfall extends Heard {
    when: number;
    foot: number;
}

/**
 * The footfalls of the robots out on the hull since last frame, into `out`,
 * whose length says how many: each robot walks a cycle of its own, a foot
 * down every `ROBOT_STRIDE` it goes, given where each was in `was` and how far
 * into its stride it was in `walked`, both updated. At most `most` are heard.
 * A `was` of another length, as when one leaves or comes home, starts every
 * robot's walk afresh.
 */
export function stepping(ship: ShipView, mic: Microphone, was: number[], walked: number[], out: Footfall[], most: number): Footfall[] {
    const robots = ship.robots ?? [];
    const fresh = was.length !== robots.length;
    let n = 0;
    for (let i = 0, r = 0; i + 1 < robots.length; i += ROBOT_VIEW_STRIDE, r++) {
        if (fresh) {
            walked[r] = 0;
            continue;
        }
        const x = robots[i]!;
        const y = robots[i + 1]!;
        const moved = Math.sqrt((x - was[i]!) ** 2 + (y - was[i + 1]!) ** 2);
        if (!(moved > 0) || moved > FARTHEST_WALK) continue;
        const before = walked[r] ?? 0;
        const after = before + moved;
        for (let k = Math.floor(before / ROBOT_STRIDE) + 1; k * ROBOT_STRIDE <= after && n < most; k++) {
            hear(mic, x, y, 1, heard);
            const step = (out[n++] ??= { gain: 0, pan: 0, cutoff: 0, when: 0, foot: 0 });
            step.gain = heard.gain;
            step.pan = heard.pan;
            step.cutoff = heard.cutoff;
            step.when = (k * ROBOT_STRIDE - before) / moved;
            step.foot = k % 2;
        }
        // Kept within a stride either side of a pair, so it neither grows nor loses which foot is next.
        walked[r] = after % (2 * ROBOT_STRIDE);
    }
    was.length = robots.length;
    for (let i = 0; i < robots.length; i++) was[i] = robots[i]!;
    out.length = n;
    return out;
}

/** Every pad's field working on the fighter it holds, and the field of a pad holding it, heard as one hum. */
export function padding(ship: ShipView, mic: Microphone, out: Heard): Heard {
    out.gain = 0;
    out.pan = 0;
    out.cutoff = NEAR_CUTOFF;
    let pan = 0;
    // Felt through the whole hull it holds, so heard from its middle.
    const held = ship.heldField ?? 0;
    if (held > 0) {
        hear(mic, 0, 0, held, heard);
        out.gain += heard.gain;
        pan += heard.gain * heard.pan;
        out.cutoff = Math.min(out.cutoff, heard.cutoff);
    }
    const field = ship.padField ?? [];
    const modules = ship.currentStructure.modules;
    for (let m = 0; m < field.length; m++) {
        const f = field[m]!;
        const module = modules[m];
        if (!(f > 0) || module === undefined) continue;
        hear(mic, module.x, module.y, f, heard);
        out.gain += heard.gain;
        pan += heard.gain * heard.pan;
        out.cutoff = Math.min(out.cutoff, heard.cutoff);
    }
    if (out.gain > 0) out.pan = pan / out.gain;
    return out;
}

/** Kilograms a second of fuel venting heard at a loudness of 1: a 10 cm hole in a full tank. */
export const UNIT_LEAK = 100;

/** Fuel venting, as heard: `width` is the holes' width, metres, weighted by how loud each is, which sets the pitch. */
export interface Venting extends Heard {
    width: number;
}

/**
 * Fuel going out of every hole in the hull, heard as one hiss. A jet's sound
 * goes with the fuel through it at a given pressure, so its loudness goes with
 * the root of the rate and holes add as power: a hole of twice the width is
 * twice as loud. A wider hole hisses lower.
 */
export function venting(ship: ShipView, mic: Microphone, out: Venting): Venting {
    out.gain = 0;
    out.pan = 0;
    out.cutoff = NEAR_CUTOFF;
    out.width = 0;
    const rates = ship.leakRate;
    if (rates === undefined || ship.leakX === undefined || ship.leakY === undefined) return out;
    let power = 0;
    let pan = 0;
    let width = 0;
    for (let i = 0; i < rates.length; i++) {
        const rate = rates[i]!;
        if (!(rate > 0)) continue;
        hear(mic, ship.leakX[i]!, ship.leakY[i]!, Math.sqrt(rate / UNIT_LEAK), heard);
        const p = heard.gain * heard.gain;
        power += p;
        pan += p * heard.pan;
        width += p * (ship.leakWidth?.[i] ?? 0);
    }
    if (power > 0) {
        out.gain = Math.sqrt(power);
        out.pan = pan / power;
        out.width = width / power;
    }
    return out;
}
