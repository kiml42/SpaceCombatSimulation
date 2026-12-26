import { expect, it } from "vitest";
import { tilePattern, type Tile } from "../render/tilePattern.js";

/** A tile kept until forgotten, and a canvas that throws for the first `lost` tiles made. */
function kept(lost: number) {
    let made = 0;
    let tile: Tile | null = null;
    const ctx = {
        createPattern: (each: { readonly n: number }) => {
            if (each.n <= lost) throw new Error("The canvas height is 0.");
            return each;
        },
    } as unknown as CanvasRenderingContext2D;
    const draw = () =>
        tilePattern(
            ctx,
            () => (tile ??= { n: ++made } as unknown as Tile),
            () => (tile = null),
        );
    return { draw, made: () => made };
}

it("keeps a tile from one frame to the next", () => {
    const { draw, made } = kept(0);
    expect(draw()).toBe(draw());
    expect(made()).toBe(1);
});

it("makes a tile again when its canvas has lost what was on it", () => {
    const { draw, made } = kept(1);
    expect(draw()).toEqual({ n: 2 });
    expect(draw()).toEqual({ n: 2 });
    expect(made()).toBe(2);
});

it("goes without a pattern for the frame when the new tile throws too, and tries again the next", () => {
    const { draw } = kept(2);
    expect(draw()).toBeNull();
    expect(draw()).toEqual({ n: 3 });
});
