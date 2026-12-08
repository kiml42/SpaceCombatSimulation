/**
 * How hot a round is, and how brightly that shows: a round is seen because it
 * is a hot lump of metal, so it is drawn by the light it gives off, as a camera
 * would record it. Arithmetic only, beside `strokes.ts`, so it can be tested.
 *
 * Temperatures are shares of a typical powder gun's round's, not kelvin: only
 * their ratios reach the screen.
 */

/** The energy per kilogram a typical powder gun's round leaves with, J/kg: temperature 1. */
const LAUNCH_REFERENCE = 3e5;
/** How steeply a round's temperature rises with its launch energy per kilogram: a larger charge makes it hotter, gently. */
const LAUNCH_HEAT_EXPONENT = 0.15;
/** How much hotter a rail gun's round leaves than a powder gun's with the same energy per kilogram. */
export const RAIL_HEAT = 1.25;
/** The temperature a burst adds to its fragments at `BURST_REFERENCE`, in proportion to how hard it throws them. */
const BURST_HEAT = 1;
const BURST_REFERENCE = 650;
/**
 * Seconds per metre of a fragment's width it takes to cool from temperature 1
 * to about half. Far quicker than radiating into vacuum would really manage,
 * which takes minutes, so that a fragment visibly cools in its short life;
 * smaller ones cool faster, as more surface for their volume makes them.
 */
const COOLING_TIME = 40;

/**
 * Temperature of a round that left its gun with `launch` J/kg, from a rail gun
 * or not. A fragment `burst` m/s from its round's path is hotter for the burst
 * and cools with `age`, faster for a smaller `width`. A round that does not say
 * (`launch` 0 and no burst, as in a picture made up for the editor) is a typical one.
 */
export function roundTemperature(launch: number, rail: boolean, burst: number, age: number, width: number): number {
    let t = launch > 0 ? (launch / LAUNCH_REFERENCE) ** LAUNCH_HEAT_EXPONENT : burst > 0 ? 0 : 1;
    if (rail) t *= RAIL_HEAT;
    if (!(burst > 0)) return t;
    t += (BURST_HEAT * burst) / BURST_REFERENCE;
    // Cooling by radiation, dT/dt ∝ -T⁴ / width, solved.
    const cooled = 1 + (3 * age * t * t * t) / (COOLING_TIME * width);
    return cooled > 1 ? t / Math.cbrt(cooled) : t;
}

/** The share of an exposure over each point of its streak drawn fully bright at temperature 1, about a heavy shell's at gunnery speed. */
const FULL_EXPOSURE = 0.15;
/** How bright the picture is: a typical round at `FULL_EXPOSURE` that fills its pixels is this many times full brightness. Sets how close the camera must be to see light rounds. */
export const ROUND_GAIN = 40;

/**
 * How bright each pixel of a round's streak is, where 1 is full brightness and
 * more is overexposed: the light it gives off, ∝ temperature⁴, times the share
 * of the exposure it spends over each point (`length / (travel + length)`, so
 * a fast round is fainter). Narrower than a pixel (`widthPx`), its light is
 * spread across one, so it dims in proportion and fades out as the camera
 * draws back, light rounds first.
 */
export function roundBrightness(temperature: number, length: number, travel: number, widthPx: number): number {
    if (!(length > 0)) return 0;
    const t2 = temperature * temperature;
    const share = length / (travel + length) / FULL_EXPOSURE;
    return ROUND_GAIN * t2 * t2 * share * (widthPx < 1 ? widthPx : 1);
}

/** The brightness at which a round's glow is at its widest. */
const FULL_GLOW_BRIGHTNESS = 10;

/** How much of its widest glow a round of `brightness` has: none unless it is overexposed, growing as it is more so. */
export function glowShare(brightness: number): number {
    if (!(brightness > 1)) return 0;
    const share = Math.log(brightness) / Math.log(FULL_GLOW_BRIGHTNESS);
    return share >= 1 ? 1 : Math.sqrt(share);
}

/** How much a light drawn `floor` across rather than its true `size`, which is smaller, is dimmed to keep its light the same: by area. */
export function subPixelFade(size: number, floor: number): number {
    if (!(size < floor)) return 1;
    const share = size / floor;
    return share > 0 ? share * share : 0;
}
