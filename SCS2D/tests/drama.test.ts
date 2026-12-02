import { describe, expect, it } from "vitest";
import { Snapshot, type ShipView } from "../sim/index.js";
import { Drama } from "../render/drama.js";
import { parseView } from "../host/viewSettings.js";

const camera = { x: 0, y: 0, scale: 1 };

/** A snapshot at `time` of one ship, body 7, with `cores` of its two working. */
function shown(time: number, cores: number): Snapshot {
    const snapshot = new Snapshot();
    snapshot.time = time;
    snapshot.ships = [{ body: 7, currentStructure: { cores: [1, 2] }, coresWorking: [cores > 0, cores > 1] } as unknown as ShipView];
    snapshot.shipCount = 1;
    return snapshot;
}

describe("big moments on the battle view", () => {
    it("shakes for a big blast near the middle, less for one off to the side, and not at all for a small one", () => {
        const middle = new Drama();
        middle.blast(0, 0, 1e9, camera, 1000, 800, 1, 0);
        const edge = new Drama();
        edge.blast(450, 0, 1e9, camera, 1000, 800, 1, 0);
        const small = new Drama();
        small.blast(0, 0, 1e6, camera, 1000, 800, 1, 0);
        const size = (drama: Drama, now: number): number => Math.hypot(drama.offset(now).x, drama.offset(now).y);
        expect(size(middle, 10)).toBeGreaterThan(size(edge, 10));
        expect(size(edge, 10)).toBeGreaterThan(0);
        expect(size(small, 10)).toBe(0);
        // And dies away.
        expect(size(middle, 2000)).toBe(0);
    });

    it("barely shakes for a blast seen from far out", () => {
        const near = new Drama();
        near.blast(0, 0, 1e9, camera, 1000, 800, 1, 0);
        const far = new Drama();
        far.blast(0, 0, 1e9, { ...camera, scale: 0.02 }, 1000, 800, 1, 0);
        expect(Math.abs(far.offset(10).x) + Math.abs(far.offset(10).y)).toBeLessThan(
            Math.abs(near.offset(10).x) + Math.abs(near.offset(10).y),
        );
    });

    it("holds the battle a moment when a core goes out, but not across a wind back", () => {
        const drama = new Drama();
        drama.watch(shown(1, 2), 0);
        drama.watch(shown(2, 1), 100);
        expect(drama.holding(150)).toBe(true);
        expect(drama.holding(400)).toBe(false);
        // Wound back to before it went out, then on again: nothing has just gone.
        drama.watch(shown(1.5, 2), 500);
        expect(drama.holding(510)).toBe(false);
    });

    it("holds again only once the battle has run on a while, however often cores go out", () => {
        const drama = new Drama();
        drama.watch(shown(1, 2), 0);
        drama.watch(shown(2, 1), 100);
        expect(drama.holding(150)).toBe(true);
        drama.watch(shown(3, 2), 300);
        drama.watch(shown(4, 1), 320);
        expect(drama.holding(330)).toBe(false);
        drama.watch(shown(5, 2), 3000);
        drama.watch(shown(6, 1), 3016);
        expect(drama.holding(3030)).toBe(true);
    });

    it("does nothing switched off", () => {
        const drama = new Drama();
        drama.on = false;
        drama.blast(0, 0, 1e9, camera, 1000, 800, 1, 0);
        drama.watch(shown(1, 2), 0);
        drama.watch(shown(2, 1), 100);
        expect(drama.offset(10)).toEqual({ x: 0, y: 0 });
        expect(drama.holding(150)).toBe(false);
    });

    it("is on unless kept off", () => {
        const defaults = { arcs: "none" as const, teamShots: false, strips: true, speed: 1 };
        expect(parseView(null, defaults).drama ?? true).toBe(true);
        expect(parseView(JSON.stringify({ drama: false }), defaults).drama).toBe(false);
    });
});
