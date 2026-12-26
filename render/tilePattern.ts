/** A picture repeated to fill a shape. */
export type Tile = HTMLCanvasElement | OffscreenCanvas;

/**
 * A pattern repeating the tile `made` gives, or null for none. A browser can
 * lose what is on a canvas kept from frame to frame, and then throws whenever
 * it is used: such a tile is forgotten and made again, and if the new one
 * throws too, the shape goes without for that frame.
 */
export function tilePattern(ctx: CanvasRenderingContext2D, made: () => Tile | null, forget: () => void): CanvasPattern | null {
    for (let tries = 0; tries < 2; tries++) {
        const tile = made();
        if (tile === null) return null;
        try {
            return ctx.createPattern(tile, "repeat");
        } catch {
            forget();
        }
    }
    return null;
}
