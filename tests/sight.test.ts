import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Sight } from "../host/sight.js";

/** What `Sight` uses of the element it darkens. */
const pane = () => ({ clientWidth: 800, clientHeight: 600, hidden: false, style: { background: "" } }) as unknown as HTMLElement;
/** Where the black begins, CSS pixels from the ship. */
const edge = (dark: HTMLElement): number => Number(/([\d.]+)px, #000/.exec(dark.style.background)![1]);

describe("how far the player sees", () => {
    beforeEach(() => vi.stubGlobal("matchMedia", () => ({ matches: false })));
    afterEach(() => vi.unstubAllGlobals());

    const settled = (dark: HTMLElement): Sight => {
        const sight = new Sight();
        for (let i = 0; i < 300; i++) sight.draw(dark, 5, { left: 400, top: 300, scale: 20 });
        return sight;
    };

    it("stays the same distance from the ship as the view zooms", () => {
        const dark = pane();
        const sight = settled(dark);
        expect(edge(dark)).toBeCloseTo(100, 0);
        sight.draw(dark, 5, { left: 400, top: 300, scale: 60 });
        expect(edge(dark)).toBeCloseTo(300, 0);
    });

    it("comes no closer when zoomed in away from the ship", () => {
        const dark = pane();
        const sight = settled(dark);
        // The ship far off the left of the view, and the edge of its sight in the middle of it.
        sight.draw(dark, 5, { left: -1600, top: 300, scale: 400 });
        expect(edge(dark)).toBeCloseTo(2000, 0);
    });
});
