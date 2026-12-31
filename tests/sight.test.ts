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

    it("is the same circle after zooming in until none of its edge shows, and out again", () => {
        const dark = pane();
        const sight = settled(dark);
        for (let i = 0; i < 30; i++) {
            sight.draw(dark, 5, { left: 400, top: 300, scale: 400 });
            expect(edge(dark)).toBeCloseTo(2000, 0);
        }
        sight.draw(dark, 5, { left: 400, top: 300, scale: 20 });
        expect(edge(dark)).toBeCloseTo(100, 0);
    });

    it("opens out to everything at the same pace however the view zooms", () => {
        const [steady, zoomed] = [pane(), pane()];
        const [one, other] = [settled(steady), settled(zoomed)];
        for (let i = 0; i < 10; i++) {
            one.draw(steady, undefined, { left: 400, top: 300, scale: 2 });
            other.draw(zoomed, undefined, { left: 400, top: 300, scale: 2 + i });
        }
        expect(edge(zoomed) / 11).toBeCloseTo(edge(steady) / 2, 0);
        for (let i = 0; i < 300; i++) one.draw(steady, undefined, { left: 400, top: 300, scale: 2 });
        expect(steady.hidden).toBe(true);
        // And stays so, zoomed out to see further.
        one.draw(steady, undefined, { left: 400, top: 300, scale: 0.01 });
        expect(steady.hidden).toBe(true);
    });

    it("comes no closer when zoomed in away from the ship", () => {
        const dark = pane();
        const sight = settled(dark);
        // The ship far off the left of the view, and the edge of its sight in the middle of it.
        sight.draw(dark, 5, { left: -1600, top: 300, scale: 400 });
        expect(edge(dark)).toBeCloseTo(2000, 0);
    });

    it("shows everything if the ship goes while it is opening out", () => {
        const dark = pane();
        const sight = settled(dark);
        for (let i = 0; i < 5; i++) sight.draw(dark, undefined, { left: 400, top: 300, scale: 2 });
        sight.draw(dark, undefined, null);
        expect(dark.hidden).toBe(true);
    });

    it("shows everything from the first draw with reduced motion", () => {
        vi.stubGlobal("matchMedia", () => ({ matches: true }));
        const dark = pane();
        dark.style.background = "#000";
        new Sight().draw(dark, undefined, { left: 400, top: 300, scale: 2 });
        expect(dark.hidden).toBe(true);
        expect(dark.style.background).toBe("");
    });

    it("tells how far it has opened out until everything shows", () => {
        const dark = pane();
        const sight = settled(dark);
        expect(sight.opening).toBeNull();
        sight.draw(dark, undefined, { left: 400, top: 300, scale: 2 });
        expect(sight.opening).toBeGreaterThan(5);
        for (let i = 0; i < 300; i++) sight.draw(dark, undefined, { left: 400, top: 300, scale: 2 });
        expect(sight.opening).toBeNull();
    });
});
