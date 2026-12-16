/**
 * Light brighter than the screen can show. Glows and flames are added over
 * each other into a half-float frame, so their sum can pass full; this brings
 * it back on the way to the screen. Cut off channel by channel instead, a warm
 * colour loses red first, then green, and an overexposed orange flame comes
 * out pale yellow. Here it keeps its hue and turns white instead: scaled down
 * until its brightest channel is full, then mixed towards white by as much as
 * it was over. Anything not over full is left exactly as it is.
 *
 * Both renderers draw through `TONE_MAP_GLSL`; `toneMap` is the same sum, for
 * tests.
 */

/** GLSL `vec3 toneMap(vec3)`, for a shader drawing the frame to the screen. */
export const TONE_MAP_GLSL = `
vec3 toneMap(vec3 colour)
{
    float top = max(colour.r, max(colour.g, colour.b));
    if (top <= 1.0) return colour;
    return mix(colour / top, vec3(1.0), 1.0 - 1.0 / top);
}
`;

/** `TONE_MAP_GLSL`'s sum on one colour, written into `out`. */
export function toneMap(r: number, g: number, b: number, out: [number, number, number]): [number, number, number] {
    const top = Math.max(r, g, b);
    if (top <= 1) {
        out[0] = r;
        out[1] = g;
        out[2] = b;
        return out;
    }
    const white = 1 - 1 / top;
    out[0] = (r / top) * (1 - white) + white;
    out[1] = (g / top) * (1 - white) + white;
    out[2] = (b / top) * (1 - white) + white;
    return out;
}
