/**
 * What a microphone on a ship's hull hears: the arithmetic behind the battle's
 * sound, kept apart from the Web Audio that plays it so it can be tested.
 *
 * **There is no air, so nothing is heard through it.** Sound reaches the
 * microphone only through the hull it is bolted to: the ship's own engines and
 * guns, and whatever strikes it. A shell bursting a hundred metres off is
 * silent until its fragments land. Distance is measured across the hull, from
 * the source to the flown core, where the microphone is; metal carries the low
 * end further than the high, so a far source is quieter and duller.
 *
 * Presentation only, like the flashes: it reads a snapshot and the impact log,
 * and nothing here may change what happens. DOM-free.
 */

import { IMPACT_BEAM, IMPACT_COLLISION, IMPACT_EXIT, IMPACT_MUZZLE, IMPACT_ROUND, type ShipView } from "../sim/index.js";

/** Metres of hull over which a source falls to half as loud. */
export const HALF_LOUD_DISTANCE = 8;
/** The brightest a source right at the microphone is heard, Hz. */
const NEAR_CUTOFF = 12000;
/** Metres of hull over which that brightness halves. */
const HALF_BRIGHT_DISTANCE = 4;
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
    out.gain = loudness / (1 + distance / HALF_LOUD_DISTANCE);
    out.cutoff = Math.max(FAR_CUTOFF, NEAR_CUTOFF / (1 + distance / HALF_BRIGHT_DISTANCE));
    // Never wholly to one side: the hull rings everywhere at once.
    out.pan = 0.8 * Math.max(-1, Math.min(1, (dx * mic.rightX + dy * mic.rightY) / mic.span));
    return out;
}

/** `value` placed between `low` and `high` on a log scale, 0 to 1. */
export function decade(value: number, low: number, high: number): number {
    if (!(value > low)) return 0;
    if (value >= high) return 1;
    return Math.log10(value / low) / Math.log10(high / low);
}

/** What a sound comes from. */
export type Source = "shot" | "hit" | "crash" | "beam";

/** Which impacts make a sound, and as what: none for a burst, which is in open space. */
export function sourceOf(kind: number): Source | null {
    switch (kind) {
        case IMPACT_MUZZLE:
            return "shot";
        // A round going in or out is one blow to the hull.
        case IMPACT_ROUND:
        case IMPACT_EXIT:
            return "hit";
        case IMPACT_COLLISION:
            return "crash";
        case IMPACT_BEAM:
            return "beam";
        default:
            return null;
    }
}

/** Joules over which a shot or hit goes from barely heard to as loud as it gets. */
export const QUIETEST_BLOW = 1e3;
export const LOUDEST_BLOW = 1e8;

/** How loud a blow of `energy` joules is right at the microphone, 0 to 1. */
export function blowLoudness(energy: number): number {
    return 0.15 + 0.85 * decade(energy, QUIETEST_BLOW, LOUDEST_BLOW);
}

/**
 * The lowest note a blow rings at, Hz: a heavy one shakes more of the hull,
 * so rings lower.
 */
export function blowPitch(energy: number): number {
    return 900 - 780 * decade(energy, QUIETEST_BLOW, LOUDEST_BLOW);
}

/** Newtons over which an engine goes from barely heard to as loud as it gets. */
export const QUIETEST_THRUST = 50;
export const LOUDEST_THRUST = 5e6;

/**
 * Everything a ship's engines put into its hull this frame, summed: how hard
 * they rumble, how big the engines doing it are (0 small to 1 large, which
 * sets the pitch), where they are heard, and which have just lit or gone out.
 */
export interface EngineNoise {
    /** Rumble from the big engines and hiss from the small, 0 up. */
    rumble: number;
    hiss: number;
    /** Weighted size of what is burning, 0 to 1. */
    size: number;
    pan: number;
    cutoff: number;
    /** Total loudness of engines lit and put out this frame, and where the loudest was. */
    lit: number;
    litPan: number;
    litCutoff: number;
    out: number;
}

const heard: Heard = { gain: 0, cutoff: 0, pan: 0 };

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
    out.rumble = 0;
    out.hiss = 0;
    out.size = 0;
    out.pan = 0;
    out.cutoff = 0;
    out.lit = 0;
    out.litPan = 0;
    out.litCutoff = 0;
    out.out = 0;
    let weight = 0;
    let loudestLit = 0;
    for (let e = 0; e < engines.length; e++) {
        const engine = engines[e]!;
        const throttle = ship.throttles[e] ?? 0;
        const before = fresh ? throttle : (was[e] ?? 0);
        was[e] = throttle;
        const size = decade(engine.maxThrust, QUIETEST_THRUST, LOUDEST_THRUST);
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
            } else out.out += knock;
        }
        if (throttle < LIT_THROTTLE) continue;
        // Loudness goes with the root of power, which goes with thrust at a given exhaust speed.
        hear(mic, engine.x, engine.y, Math.sqrt(throttle) * (0.15 + 0.85 * size), heard);
        const g = heard.gain;
        out.rumble += g * size;
        out.hiss += g * (1 - size);
        out.size += g * size;
        out.pan += g * heard.pan;
        out.cutoff += g * heard.cutoff;
        weight += g;
    }
    if (weight > 0) {
        out.size /= weight;
        out.pan /= weight;
        out.cutoff /= weight;
    } else {
        out.cutoff = NEAR_CUTOFF;
    }
    return out;
}

/** Each module's integrity last frame, compared to this frame's: which were just destroyed, and how loudly. */
export interface Breaking {
    loudness: number;
    pan: number;
    cutoff: number;
}

/**
 * How loud the modules destroyed since last frame are, summed, with `was`
 * updated; a `was` of the wrong length, for a ship just picked, hears none.
 */
export function breaking(ship: ShipView, mic: Microphone, was: number[], out: Breaking): Breaking {
    const modules = ship.currentStructure.modules;
    const fresh = was.length !== modules.length;
    if (fresh) was.length = modules.length;
    out.loudness = 0;
    out.pan = 0;
    out.cutoff = NEAR_CUTOFF;
    let loudest = 0;
    for (let m = 0; m < modules.length; m++) {
        const now = ship.integrity[m] ?? 0;
        const before = fresh ? now : (was[m] ?? 0);
        was[m] = now;
        if (!(before > 0 && now <= 0)) continue;
        const module = modules[m]!;
        hear(mic, module.x, module.y, 0.3 + 0.7 * decade(module.stats.mass, 10, 1e5), heard);
        out.loudness += heard.gain;
        if (heard.gain > loudest) {
            loudest = heard.gain;
            out.pan = heard.pan;
            out.cutoff = heard.cutoff;
        }
    }
    return out;
}

/** Fuel going out of every hole in the hull, kg/s, heard as one hiss. */
export function venting(ship: ShipView, mic: Microphone, out: Heard): Heard {
    out.gain = 0;
    out.pan = 0;
    out.cutoff = NEAR_CUTOFF;
    const rates = ship.leakRate;
    if (rates === undefined || ship.leakX === undefined || ship.leakY === undefined) return out;
    let pan = 0;
    for (let i = 0; i < rates.length; i++) {
        const rate = rates[i]!;
        if (!(rate > 0)) continue;
        hear(mic, ship.leakX[i]!, ship.leakY[i]!, decade(rate, 0.01, 100), heard);
        out.gain += heard.gain;
        pan += heard.gain * heard.pan;
    }
    if (out.gain > 0) out.pan = pan / out.gain;
    return out;
}
