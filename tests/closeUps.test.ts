import { describe, expect, it } from "vitest";
import { closeUps, openArea } from "../render/canvas2d.js";
import { parseView } from "../host/viewSettings.js";
import type { StripColumn } from "../render/fleetStrip.js";
import type { Inset } from "../render/inset.js";
import { drawProbe, probeCountdown, probeTurn } from "../render/probe.js";
import { type ProbeView, Snapshot, type ShipView } from "../sim/index.js";

// Every ship far off screen, so each one asked for gets a close-up.
const CAMERA = { x: 0, y: 0, scale: 0.01 };

function picture(ships: { body: number; fighting: number; radius?: number; x?: number }[]): Snapshot {
    const snapshot = new Snapshot();
    snapshot.ships = ships.map(
        ({ body, fighting, radius = 10, x = 1e6 + body * 1e4 }) =>
            ({
                body,
                fighting,
                x,
                y: 0,
                vx: 0,
                vy: 0,
                currentStructure: { radius },
            }) as unknown as ShipView,
    );
    snapshot.shipCount = ships.length;
    return snapshot;
}

const shown = (snapshot: Snapshot, selected: number, also: number[] = []): number[] =>
    closeUps(snapshot, CAMERA, 1000, 600, selected, 1, null, also).map((inset) => inset.body);

describe("close-ups", () => {
    const snapshot = picture([
        { body: 1, fighting: 9 },
        { body: 2, fighting: 9 },
        { body: 3, fighting: 8 },
        { body: 8, fighting: -1 },
        { body: 9, fighting: -1 },
    ]);

    it("show one picked ship and what it is fighting", () => {
        expect(shown(snapshot, 1)).toEqual([1, 9]);
    });

    it("show only the target several picked ships share", () => {
        expect(shown(snapshot, -1, [1, 2])).toEqual([9]);
    });

    it("show nothing for several picked ships with different targets", () => {
        expect(shown(snapshot, -1, [1, 2, 3])).toEqual([]);
    });
});

describe("close-ups on the line to a target", () => {
    const view = { x: 0, y: 0, scale: 1 };
    const pair = (): Snapshot => {
        const snapshot = picture([
            { body: 1, fighting: 9, x: 0 },
            { body: 9, fighting: -1, x: 4000 },
        ]);
        snapshot.ships[1]!.y = 2000;
        return snapshot;
    };
    const middle = (snapshot: Snapshot, selected: number): { x: number; y: number } => {
        const inset = closeUps(snapshot, view, 1000, 600, selected).find((i) => i.body === 9)!;
        return { x: inset.x + inset.size / 2 - 500, y: 300 - inset.y - inset.size / 2 };
    };

    it("put the target's where the line drawn to it leaves the view", () => {
        const at = middle(pair(), 1);
        expect(at.y).toBeCloseTo(at.x / 2);
    });

    it("follow the line round the corner it is drawn by", () => {
        const snapshot = pair();
        Object.assign(snapshot.ships[0]!, { routeX: 0, routeY: 200 });
        const at = middle(snapshot, 1);
        expect(at.y).toBeCloseTo(200 + (at.x * 1800) / 4000);
    });

    it("put a picked ship with no line as near it as fits", () => {
        const at = middle(pair(), 9);
        expect(at.x).toBeGreaterThan(400);
        expect(at.y).toBeGreaterThan(200);
    });
});

describe("the FTL probe's close-up", () => {
    const WIDE = { x: 0, y: 0, scale: 1 };
    const coming = { x: 5000, y: 0, vx: 4, vy: 0, radius: 120, coming: true, building: 0, seconds: 10, body: -1 };
    const here = { ...coming, coming: false, body: 7 };
    const withProbe = (probe: ProbeView, ships: Parameters<typeof picture>[0] = []): Snapshot => {
        const snapshot = picture(ships);
        snapshot.probe = probe;
        return snapshot;
    };

    it("is shown with nothing picked, whenever the probe is off screen", () => {
        expect(closeUps(withProbe(here), WIDE, 1000, 600, -1)).toMatchObject([{ body: 7, probe: true, camera: { x: 5000 } }]);
        expect(closeUps(withProbe({ ...here, x: 100 }), WIDE, 1000, 600, -1)).toEqual([]);
    });

    it("shows the whole circle until the probe comes", () => {
        const [inset] = closeUps(withProbe(coming), WIDE, 1000, 600, -1);
        expect(inset).toMatchObject({ body: -1, probe: true });
        expect(inset!.size / inset!.camera.scale).toBeGreaterThanOrEqual(240);
    });

    it("goes by where the probe is on the view, however the view is turned", () => {
        expect(closeUps(withProbe(here), WIDE, 1000, 600, -1, 1, null, [], 1, () => ({ x: 500, y: 300 }))).toEqual([]);
    });

    it("keeps to the part of the view nothing covers", () => {
        const clear = { left: 90, top: 0, right: 910, bottom: 520 };
        const [inset] = closeUps(withProbe({ ...here, y: -5000 }), WIDE, 1000, 600, -1, 1, clear);
        expect(inset!.x + inset!.size).toBeLessThan(910);
        expect(inset!.y + inset!.size).toBeLessThan(520);
    });

    it("comes up to an edge with no fleet strip down it", () => {
        const strip = (width: number): StripColumn => ({ width }) as StripColumn;
        const none = { left: 0, top: 0, right: 0, bottom: 80 };
        const open = openArea({ left: strip(94), right: strip(0) }, none, 1000, 600);
        expect(open).toEqual({ left: 94, top: 0, right: 1000, bottom: 520 });
        const nearEdge = picture([{ body: 1, fighting: -1, radius: 20, x: 227 }]);
        expect(closeUps(nearEdge, { x: 0, y: 0, scale: 2 }, 1000, 600, 1, 1, open)).toEqual([]);
    });

    it("keeps clear of a picked ship's", () => {
        const insets = closeUps(withProbe(here, [{ body: 1, fighting: -1, x: 6000 }]), WIDE, 1000, 600, 1);
        expect(insets.map((inset) => inset.body)).toEqual([7, 1]);
        const [a, b] = insets as [Inset, Inset];
        expect(a.y + a.size <= b.y || b.y + b.size <= a.y || a.x + a.size <= b.x || b.x + b.size <= a.x).toBe(true);
    });

    it("is not shown twice when the probe is picked", () => {
        const snapshot = withProbe(here, [{ body: 7, fighting: -1, x: 5000 }]);
        snapshot.ships[0]!.probe = true;
        expect(closeUps(snapshot, WIDE, 1000, 600, 7).map((inset) => inset.body)).toEqual([7]);
    });
});

describe("the FTL probe's countdown", () => {
    const probe = { x: 0, y: 0, vx: 0, vy: 0, radius: 120, coming: true, building: 0, seconds: 9.2, body: -1 };
    it("counts whole seconds down to its coming, then to its leaving", () => {
        expect(probeCountdown(probe)).toBe("FTL probe arrives in 0:10");
        expect(probeCountdown({ ...probe, seconds: 60 + 1e-9 })).toBe("FTL probe arrives in 1:00");
        expect(probeCountdown({ ...probe, coming: false, seconds: 65 })).toBe("FTL probe leaves in 1:05");
    });
});

describe("a close-up's size", () => {
    // A ship big enough that its close-up is held to the largest size.
    const big = picture([{ body: 1, fighting: -1, radius: 500 }]);
    const side = (width: number, height: number, ratio = 1, scale = 1): number =>
        closeUps(big, CAMERA, width, height, 1, ratio, null, [], scale)[0]!.size;

    it("is in CSS pixels, the same on any screen", () => {
        expect(side(3000, 2400, 3)).toBe(3 * side(1000, 800));
    });

    it("is kept to a share of a small view's shorter side", () => {
        expect(side(1000, 800)).toBe(side(1000, 1200));
        expect(side(1000, 300)).toBeCloseTo(0.35 * 300);
    });

    it("is scaled as chosen, from where the share leaves it", () => {
        expect(side(1000, 800, 1, 0.5)).toBeCloseTo(0.5 * side(1000, 800));
        expect(side(1000, 300, 1, 0.5)).toBeCloseTo(0.5 * 0.35 * 300);
        expect(side(1000, 300, 1, 1.5)).toBeCloseTo(1.5 * 0.35 * 300);
    });

    it("is kept with the page's settings, at full size unless one of the sizes offered", () => {
        const defaults = { arcs: "threat", teamShots: false, strips: true, speed: 1 } as const;
        expect(parseView(null, defaults).closeUps ?? 1).toBe(1);
        expect(parseView(JSON.stringify({ closeUps: 0.75 }), defaults).closeUps).toBe(0.75);
        expect(parseView(JSON.stringify({ closeUps: 7 }), defaults).closeUps).toBe(1);
    });
});

describe("a ship on screen", () => {
    const framed = (radius: number, pixelsAMetre: number, scale = 1): boolean =>
        closeUps(picture([{ body: 1, fighting: -1, radius, x: 0 }]), { x: 0, y: 0, scale: pixelsAMetre }, 1000, 800, 1, 1, null, [], scale)
            .length > 0;

    it("is shown close up where that shows it at least half as big again", () => {
        // 10 px across on screen, and the smallest window, 64 px, draws it 45 px.
        expect(framed(50, 0.1)).toBe(true);
    });

    it("is not where the close-up would barely enlarge it", () => {
        // 15.8 px across, and the smallest window at half size, 32 px, draws it 22.4 px: under half as big again.
        expect(framed(1, 7.9, 0.5)).toBe(false);
        expect(framed(1, 7.9)).toBe(true);
    });

    it("is not, however small, where it is big enough to make out", () => {
        expect(framed(1, 8)).toBe(false);
    });
});

describe("the FTL probe from above", () => {
    /** How far round the first corner of each shape it fills is, in the order drawn. */
    const turns = (time: number): number[] => {
        const out: number[] = [];
        let corner = 0;
        const calls: Record<string, (x: number, y: number) => void> = {
            moveTo: (x, y) => (corner = Math.atan2(y, x)),
            fill: () => out.push(corner),
        };
        const ctx = new Proxy({}, { get: (_, name) => calls[String(name)] ?? ((): void => {}), set: () => true });
        drawProbe(ctx as CanvasRenderingContext2D, 0, 0, time, 10);
        return out;
    };

    it("shows its bottom pyramid under its top one, turned as far the other way", () => {
        const [under, over, ...rest] = turns(0.5);
        expect(under).toBeCloseTo(-probeTurn(0.5));
        expect(over).toBeCloseTo(probeTurn(0.5));
        expect(rest).toEqual([]);
    });
});
