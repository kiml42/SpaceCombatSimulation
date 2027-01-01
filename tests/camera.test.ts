import { describe, expect, it } from "vitest";
import { Snapshot, type OrderView, type ShipView } from "../sim/index.js";
import {
    describeStep,
    editorOpenWidth,
    fitEditor,
    easeScale,
    fitScale,
    frame,
    frameClear,
    frameOpening,
    gridStep,
    jumpAnchors,
    moveAcrossJump,
    moveWithVisibleShips,
    selectionBounds,
    snapStep,
    zoomAt,
    type Camera,
    withProbe,
} from "../render/camera.js";

/**
 * The camera is arithmetic over a snapshot, so it can be tested without a
 * browser — which matters, because camera behaviour is far easier to get wrong
 * than to notice. Lag in particular looks like "the view feels sluggish"
 * rather than like a failure.
 */

const WIDTH = 1000;
const HEIGHT = 600;
const DT = 1 / 60;

function ship(x: number, y: number, vx = 0, vy = 0, hasControl = true, isDerelict = false, isMissionKilled = false): ShipView {
    return {
        // The camera reads position, velocity and radius; the rest is for drawing.
        currentStructure: { radius: 20 } as ShipView["currentStructure"],
        team: 0,
        serial: 0,
        x,
        y,
        angle: 0,
        vx,
        vy,
        turretBearings: [],
        turretReady: [],
        throttles: [],
        landed: [],
        integrity: [],
        body: -1,
        hasControl,
        isDerelict,
        isMissionKilled,
        turretDisabled: [],
    };
}

/** A snapshot of ships, with the bounds the simulation would have filled in. */
function snapshotOf(ships: ShipView[]): Snapshot {
    const snapshot = new Snapshot();
    snapshot.ships = ships;
    snapshot.shipCount = ships.length;
    // As `capture` does: the ships still in the fight are what is framed,
    // and all of them when none is.
    const fighting = (s: ShipView): boolean => s.hasControl && !s.isMissionKilled;
    const framed = ships.some(fighting) ? ships.filter(fighting) : ships;
    snapshot.minX = Math.min(...framed.map((s) => s.x - 20));
    snapshot.maxX = Math.max(...framed.map((s) => s.x + 20));
    snapshot.minY = Math.min(...framed.map((s) => s.y - 20));
    snapshot.maxY = Math.max(...framed.map((s) => s.y + 20));
    return snapshot;
}

/**
 * Advance the ships and the camera together for `seconds`.
 *
 * The two halves are driven the way the viewer drives them: the feed-forward
 * takes the simulated step, the framing eases per frame.
 */
function follow(camera: Camera, ships: ShipView[], seconds: number, dt = DT): void {
    for (let n = 0; n < Math.round(seconds / dt); n++) {
        for (const s of ships) {
            s.x += s.vx * dt;
            s.y += s.vy * dt;
        }
        const snapshot = snapshotOf(ships);
        moveWithVisibleShips(camera, snapshot, dt, WIDTH, HEIGHT);
        frame(camera, snapshot, WIDTH, HEIGHT);
    }
}

describe("the camera", () => {
    it("settles on a stationary scene", () => {
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        follow(camera, [ship(500, -300), ship(900, 100)], 10);

        expect(camera.x).toBeCloseTo(700, 0);
        expect(camera.y).toBeCloseTo(-100, 0);
    });

    it("keeps up with ships under way instead of trailing behind them", () => {
        // The failure this guards against: easing toward where the ships *are*
        // means always chasing them, and the faster they go the further back the
        // camera sits.
        const ships = [ship(0, 0, 400, 0), ship(300, 120, 400, 0)];
        const camera: Camera = { x: 150, y: 60, scale: 0.1 };
        follow(camera, ships, 12);

        const centreX = (ships[0]!.x + ships[1]!.x) / 2;
        const centreY = (ships[0]!.y + ships[1]!.y) / 2;
        // Within a metre of the formation after twelve seconds at 400 m/s, having
        // travelled the better part of five kilometres.
        expect(Math.abs(camera.x - centreX)).toBeLessThan(1);
        expect(Math.abs(camera.y - centreY)).toBeLessThan(1);
    });

    it("trails far behind without the feed-forward, which is what it is for", () => {
        // The same run with `dt` withheld, which is exactly the old behaviour. The
        // comparison is the point rather than any particular distance: containment
        // caps how far the camera may fall back, so the absolute lag depends on
        // how much slack the view has.
        const run = (fedForward: boolean): number => {
            const ships = [ship(0, 0, 400, 0), ship(300, 120, 400, 0)];
            const camera: Camera = { x: 150, y: 60, scale: 0.1 };
            for (let n = 0; n < Math.round(12 / DT); n++) {
                for (const s of ships) s.x += s.vx * DT;
                const snapshot = snapshotOf(ships);
                if (fedForward) moveWithVisibleShips(camera, snapshot, DT, WIDTH, HEIGHT);
                frame(camera, snapshot, WIDTH, HEIGHT);
            }
            return Math.abs(camera.x - (ships[0]!.x + ships[1]!.x) / 2);
        };

        const withIt = run(true);
        const withoutIt = run(false);
        expect(withoutIt).toBeGreaterThan(20);
        expect(withoutIt).toBeGreaterThan(withIt * 20);
    });

    it("never crops the ships, however fast the scene spreads", () => {
        // Two ships flying apart at speed: the bounds grow faster than easing can
        // follow, so the camera has to widen at once rather than ease.
        const ships = [ship(0, 0, -600, -200), ship(0, 0, 600, 200)];
        const camera: Camera = { x: 0, y: 0, scale: 5 };

        for (let n = 0; n < Math.round(20 / DT); n++) {
            for (const s of ships) {
                s.x += s.vx * DT;
                s.y += s.vy * DT;
            }
            const snapshot = snapshotOf(ships);
            frame(camera, snapshot, WIDTH, HEIGHT, DT);

            const halfW = WIDTH / 2 / camera.scale;
            const halfH = HEIGHT / 2 / camera.scale;
            expect(snapshot.minX).toBeGreaterThanOrEqual(camera.x - halfW - 1e-6);
            expect(snapshot.maxX).toBeLessThanOrEqual(camera.x + halfW + 1e-6);
            expect(snapshot.minY).toBeGreaterThanOrEqual(camera.y - halfH - 1e-6);
            expect(snapshot.maxY).toBeLessThanOrEqual(camera.y + halfH + 1e-6);
        }
    });

    it("picks a round grid spacing that stays legible at any zoom", () => {
        for (const scale of [0.001, 0.01, 0.1, 1, 10, 100]) {
            const step = gridStep(scale);
            const px = step * scale;
            expect(px).toBeGreaterThan(40);
            expect(px).toBeLessThan(400);
            // 1, 2 or 5 times a power of ten.
            const mantissa = step / 10 ** Math.round(Math.log10(step / 1.0000001));
            expect([1, 2, 5, 10]).toContain(Math.round(mantissa));
        }
    });

    it("snaps on a tenth of the grid, so the step suits the ship on screen", () => {
        for (const scale of [0.001, 0.01, 0.1, 1, 10, 100, 1000]) {
            expect(snapStep(scale) * 10).toBeCloseTo(gridStep(scale), 12);
        }
        // A Star Destroyer filling the view, and a drone filling it. The point of
        // the whole exercise is that these two are different.
        expect(snapStep(1.2)).toBe(10);
        expect(snapStep(640)).toBe(0.02);
    });

    it("zooms about a point, leaving what is under it where it was", () => {
        const camera: Camera = { x: 100, y: -50, scale: 0.5 };
        const px = 120;
        const py = -80;
        const under = (): { x: number; y: number } => ({ x: camera.x + px / camera.scale, y: camera.y - py / camera.scale });
        const before = under();
        zoomAt(camera, px, py, 3);
        expect(camera.scale).toBeCloseTo(1.5, 12);
        expect(under().x).toBeCloseTo(before.x, 9);
        expect(under().y).toBeCloseTo(before.y, 9);
    });

    it("names a step in the unit that makes it a small whole number", () => {
        expect(describeStep(50)).toBe("50 m");
        expect(describeStep(1)).toBe("1 m");
        expect(describeStep(0.5)).toBe("50 cm");
        expect(describeStep(0.02)).toBe("2 cm");
        expect(describeStep(0.01)).toBe("1 cm");
        expect(describeStep(0.005)).toBe("5 mm");
    });
});

describe("what the camera keeps up with", () => {
    it("keeps up with the ships still flown, not with the wreckage", () => {
        // A wreck blown clear of the battle would otherwise drag the view off it.
        const flown = ship(0, 0, 100, 0);
        const hulk = ship(0, 0, -900, 0, false);
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        moveWithVisibleShips(camera, snapshotOf([flown, hulk]), 1, WIDTH, HEIGHT);
        expect(camera.x).toBeCloseTo(100, 9);
    });

    it("keeps up with the ships still fighting, not one flown that has lost its guns and engines", () => {
        const flown = ship(0, 0, 100, 0);
        const killed = ship(0, 0, -900, 0, true, false, true);
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        moveWithVisibleShips(camera, snapshotOf([flown, killed]), 1, WIDTH, HEIGHT);
        expect(camera.x).toBeCloseTo(100, 9);
    });

    it("ignores a ship that is off screen", () => {
        // The camera holds still what the viewer is looking at. At this zoom the
        // view is 10 km across, so the second ship is a long way outside it.
        const watched = ship(0, 0, 100, 0);
        const elsewhere = ship(50_000, 0, -900, 0);
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        moveWithVisibleShips(camera, snapshotOf([watched, elsewhere]), 1, WIDTH, HEIGHT);
        expect(camera.x).toBeCloseTo(100, 9);
    });

    it("counts a ship crossing the edge, so it does not flick in and out", () => {
        // Just outside by its centre, still in shot by its hull. Followed, but at
        // the edge's reduced pace rather than at its full speed — which is the
        // next test's subject; what this one asks is that it counts at all.
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        const halfWidth = WIDTH / (2 * camera.scale);
        const straddling = ship(halfWidth + 10, 0, 300, 0);
        moveWithVisibleShips(camera, snapshotOf([straddling]), 1, WIDTH, HEIGHT);
        expect(camera.x).toBeGreaterThan(0);
        expect(camera.x).toBeLessThan(300);
    });
});

describe("the pace it reports for streaks", () => {
    it("keeps the pace while paused, without moving", () => {
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        moveWithVisibleShips(camera, snapshotOf([ship(0, 0, 100, 40)]), 0, WIDTH, HEIGHT);
        expect(camera.x).toBe(0);
        expect(camera.vx).toBeCloseTo(100, 9);
        expect(camera.vy).toBeCloseTo(40, 9);
    });

    it("keeps up with a ship that crossed the whole view in one frame (SCS-232)", () => {
        // Zoomed in to 10 m across: a frame at 300 m/s carries the ship 30 m.
        const camera: Camera = { x: 0, y: 0, scale: WIDTH / 10 };
        moveWithVisibleShips(camera, snapshotOf([ship(30, 0, 300, 0)]), 0.1, WIDTH, HEIGHT);
        expect(camera.x).toBeCloseTo(30, 9);
    });

    it("is still with nothing in shot", () => {
        const camera: Camera = { x: 0, y: 0, scale: 0.1, vx: 50, vy: 50 };
        moveWithVisibleShips(camera, snapshotOf([ship(50_000, 0, 100, 0)]), 1, WIDTH, HEIGHT);
        expect(camera.vx).toBe(0);
        expect(camera.vy).toBe(0);
    });
});

describe("the pace the camera keeps", () => {
    /** How far the camera moves in a second, for a lone ship that far out of the middle. */
    function paceAt(outFraction: number): number {
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        const halfWidth = WIDTH / (2 * camera.scale);
        // Where it was a second ago, when the camera was put.
        const lone = ship(halfWidth * outFraction + 300, 0, 300, 0);
        moveWithVisibleShips(camera, snapshotOf([lone]), 1, WIDTH, HEIGHT);
        return camera.x;
    }

    it("matches a ship exactly while it is inside where a fitted frame would put it", () => {
        // The feed-forward's whole job, and the thing that must not be traded away
        // for the easing below: a settled scene sits at four fifths of the way out
        // — `fitScale`'s margin, whatever the scene — and is held perfectly still.
        expect(paceAt(0)).toBeCloseTo(300, 9);
        expect(paceAt(0.5)).toBeCloseTo(300, 9);
        expect(paceAt(0.8)).toBeCloseTo(300, 9);
    });

    it("falls short of a ship out past that, so it makes ground towards the middle", () => {
        // A ship the frame has not caught up with. Matching it exactly would pin
        // it to the edge for as long as it flew straight, which is the camera
        // faithfully keeping the worst composition it was handed.
        const atEdge = paceAt(1);
        expect(atEdge).toBeGreaterThan(0);
        expect(atEdge).toBeLessThan(300);
        // And the shortfall is what the ship closes the gap with: over a second at
        // 300 m/s it comes this much nearer the middle.
        expect(300 - atEdge).toBeGreaterThan(100);
    });

    it("comes up to meet the ship as it arrives, rather than in a step", () => {
        // A jump in pace would read as a lurch. Monotonic all the way in, and
        // level once inside.
        let previous = 0;
        for (let out = 1; out >= 0; out -= 0.05) {
            const pace = paceAt(out);
            expect(pace).toBeGreaterThanOrEqual(previous - 1e-9);
            previous = pace;
        }
        expect(previous).toBeCloseTo(300, 9);
    });

    it("holds a ship wider than the view still, wherever on it the camera sits", () => {
        // Zoomed in on a capital's stern. Its centre of mass is far outside the
        // frame, and measured centre to centre that reads as a ship out on the
        // edge — so the camera would keep only part of its pace and the view would
        // slide down the hull towards the middle of the ship while the viewer was
        // trying to watch the engines.
        const capital = ship(0, 0, 300, 0);
        capital.currentStructure = { radius: 1086 } as ShipView["currentStructure"];
        // A 300 m view, a kilometre off the ship's middle and well inside its hull.
        const camera: Camera = { x: -900, y: 0, scale: WIDTH / 300 };
        moveWithVisibleShips(camera, snapshotOf([capital]), 1, WIDTH, HEIGHT);
        expect(camera.x - -900).toBeCloseTo(300, 9);
    });

    it("still eases in a ship small enough for the frame to be about where it is", () => {
        // The other half of the same rule: subtracting the radius must not turn
        // the easing off for the ships it was written for. A fighter at the edge
        // of a wide view is barely wider than a pixel, so it is still eased in.
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        const halfWidth = WIDTH / (2 * camera.scale);
        const fighter = ship(halfWidth, 0, 300, 0);
        moveWithVisibleShips(camera, snapshotOf([fighter]), 1, WIDTH, HEIGHT);
        expect(camera.x).toBeLessThan(300);
        expect(camera.x).toBeGreaterThan(0);
    });

    it("lets a ship that flew in at the edge settle into the middle of the frame", () => {
        // End to end, against the whole camera rather than the feed-forward alone:
        // a lone ship under way is centred and held there.
        const flying = ship(0, 0, 400, 0);
        const camera: Camera = { x: -4000, y: 0, scale: 0.1 };
        follow(camera, [flying], 20);
        expect(Math.abs(camera.x - flying.x)).toBeLessThan(1);
    });

    it("is steered by the capital rather than by whoever brought most fighters", () => {
        // Same frame, opposite courses, and the big ship wins by its radius.
        const capital = ship(0, 0, 200, 0);
        capital.currentStructure = { radius: 300 } as ShipView["currentStructure"];
        const fighters = [ship(50, 0, -200, 0), ship(-50, 0, -200, 0), ship(0, 50, -200, 0)];
        const camera: Camera = { x: 0, y: 0, scale: 0.05 };
        moveWithVisibleShips(camera, snapshotOf([capital, ...fighters]), 1, WIDTH, HEIGHT);
        expect(camera.x).toBeGreaterThan(0);
    });

    it("all but holds a picked ship still, whatever else is in shot", () => {
        // Three ships the same size, the picked one going the other way.
        const watched = { ...ship(0, 0, 300, 0), ship: 7 };
        const others = [
            { ...ship(50, 0, -300, 0), ship: 1 },
            { ...ship(-50, 0, -300, 0), ship: 2 },
        ];
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        moveWithVisibleShips(camera, snapshotOf([watched, ...others]), 1, WIDTH, HEIGHT, [7]);
        expect(camera.vx).toBeGreaterThan(0.8 * watched.vx);
    });

    it("holds still when there is nothing in shot at all", () => {
        // Panned away: nothing to keep up with, and dividing by none of them would
        // put the camera at NaN and take the view with it. Emptiness rather than a
        // scene of wreckage, which is followed — see below.
        const panned: Camera = { x: 100_000, y: 0, scale: 0.1 };
        moveWithVisibleShips(panned, snapshotOf([ship(0, 0, 400, 0)]), 1, WIDTH, HEIGHT);
        expect(panned.x).toBe(100_000);
        expect(panned.y).toBe(0);
    });

    it("falls back to the hulks once nothing is under control", () => {
        // A fight that ends with every core shot out should leave the camera
        // travelling with what it made, rather than letting it slide off the edge.
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        moveWithVisibleShips(camera, snapshotOf([ship(0, 0, 400, 0, false)]), 1, WIDTH, HEIGHT);
        expect(camera.x).toBeCloseTo(400, 9);
    });

    it("falls back again to the wreckage when even the hulks have gone", () => {
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        const pieces = [ship(0, 0, 400, 0, false, true), ship(100, 0, 400, 0, false, true)];
        moveWithVisibleShips(camera, snapshotOf(pieces), 1, WIDTH, HEIGHT);
        expect(camera.x).toBeCloseTo(400, 9);
    });

    it("prefers a hulk to the debris around it, and neither to a ship still flown", () => {
        // Three kinds in one frame, each moving differently, so whichever is being
        // followed is plain from the answer alone.
        const flown = ship(0, 0, 100, 0);
        const hulk = ship(0, 0, -900, 0, false);
        const piece = ship(0, 0, 500, 0, false, true);

        const watching: Camera = { x: 0, y: 0, scale: 0.1 };
        moveWithVisibleShips(watching, snapshotOf([flown, hulk, piece]), 1, WIDTH, HEIGHT);
        expect(watching.x).toBeCloseTo(100, 9);

        // The same scene with nothing under control: the hulk, not the debris, and not the
        // mean of the two.
        const afterwards: Camera = { x: 0, y: 0, scale: 0.1 };
        moveWithVisibleShips(afterwards, snapshotOf([hulk, piece]), 1, WIDTH, HEIGHT);
        expect(afterwards.x).toBeCloseTo(-900, 9);
    });

    it("still frames the wreckage when that is all there is", () => {
        // Otherwise the bounds are empty and the camera has nothing to fit.
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        const hulks = [ship(1000, 0, 0, 0, false), ship(1400, 0, 0, 0, false)];
        for (let n = 0; n < 600; n++) frame(camera, snapshotOf(hulks), WIDTH, HEIGHT);
        expect(Number.isFinite(camera.x)).toBe(true);
        expect(camera.x).toBeCloseTo(1200, 0);
    });
});

describe("a shared scale", () => {
    it("fits the bounds with a margin, whichever way is tighter", () => {
        const shot = new Snapshot();
        shot.minX = -50;
        shot.maxX = 50;
        shot.minY = -10;
        shot.maxY = 10;
        // 100 m wide with a 1.25 margin across 1000 px: 8 px/m, tighter than the height allows.
        expect(fitScale(shot, WIDTH, HEIGHT)).toBeCloseTo(8, 12);
    });

    it("eases by ratio, the same number of steps zooming in as out", () => {
        const steps = (from: number, to: number): number => {
            let scale = from;
            let n = 0;
            while (scale !== to && n < 1000) {
                scale = easeScale(scale, to, 0.15);
                n++;
            }
            return n;
        };
        expect(steps(1, 10)).toBe(steps(10, 1));
        expect(steps(1, 10)).toBeGreaterThan(5);
        expect(steps(1, 10)).toBeLessThan(100);
        // Lands on the target exactly, so an easing can tell that it has finished.
        expect(easeScale(0, 4, 0.15)).toBe(4);
    });
});

describe("picking out a ship", () => {
    const picked = (): Snapshot => {
        const a = { ...ship(0, 0), body: 3, fighting: 7 };
        const b = { ...ship(500, 0), body: 7, fighting: 3 };
        const c = { ...ship(0, 300), body: 9 };
        return snapshotOf([a, b, c]);
    };

    it("frames the ship and what it is fighting, and nothing else", () => {
        const bounds = selectionBounds(picked(), 3)!;
        expect(bounds).toEqual({ minX: -20, minY: -20, maxX: 520, maxY: 20 });
        expect(selectionBounds(picked(), -1)).toBeNull();
        // Fighting nothing frames the ship alone.
        expect(selectionBounds(picked(), 9)).toEqual({ minX: -20, minY: 280, maxX: 20, maxY: 320 });
    });

    it("takes in what the ship is escorting as well", () => {
        const scene = picked();
        scene.ships[0]!.covering = 9;
        expect(selectionBounds(scene, 3)).toEqual({ minX: -20, minY: -20, maxX: 520, maxY: 320 });
    });

    it("takes in what the ship is keeping clear of", () => {
        const scene = picked();
        scene.ships[0]!.avoiding = 9;
        expect(selectionBounds(scene, 3)).toEqual({ minX: -20, minY: -20, maxX: 520, maxY: 320 });
    });

    it("takes in what the ship is scavenging or docking with, but not what it is on any other errand", () => {
        const scene = picked();
        scene.ships[0]!.doing = "scavenge";
        scene.ships[0]!.doingTo = 9;
        expect(selectionBounds(scene, 3)).toEqual({ minX: -20, minY: -20, maxX: 520, maxY: 320 });
        scene.ships[0]!.doing = "dock";
        expect(selectionBounds(scene, 3)).toEqual({ minX: -20, minY: -20, maxX: 520, maxY: 320 });
        scene.ships[0]!.doing = "deliver";
        expect(selectionBounds(scene, 3)).toEqual({ minX: -20, minY: -20, maxX: 520, maxY: 20 });
    });
});

describe("fitting an FTL probe in", () => {
    const ships = { minX: -50, minY: -500, maxX: 50, maxY: 20 };
    const probe = { x: 100, y: 0, vx: 0, vy: 0, radius: 120, coming: true, building: 0, seconds: 8, body: -1 };
    const wide = { minX: -50, minY: -500, maxX: 220, maxY: 120 };
    const told = (...kinds: OrderView["kind"][]): Pick<ShipView, "orders"> => ({ orders: kinds.map((kind) => ({ kind, target: -1 })) });

    it("takes in its circle, coming or here, while a ship is told to approach or flee it", () => {
        expect(withProbe(ships, { probe }, [told("approachProbe")])).toEqual(wide);
        expect(withProbe(ships, { probe: { ...probe, coming: false, body: 3 } }, [{}, told("fleeProbe")])).toEqual(wide);
    });

    it("leaves it out while no ship is doing anything about it", () => {
        expect(withProbe(ships, { probe }, [{}, told("scavenge", "approachProbe")])).toEqual(ships);
    });

    it("changes nothing once the probe has gone, in its bubble or not", () => {
        expect(withProbe(ships, { probe: null }, [told("approachProbe")])).toEqual(ships);
    });
});

describe("the camera across a jump in time", () => {
    const at = (x: number, y: number, serial: number): ShipView => ({ ...ship(x, y), serial });

    it("moves as far as the ship it is following did, either way", () => {
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        const anchors = jumpAnchors(camera, snapshotOf([at(0, 0, 1)]), WIDTH, HEIGHT);
        moveAcrossJump(camera, anchors, snapshotOf([at(-300, 40, 1)]));
        expect(camera.x).toBeCloseTo(-300, 9);
        expect(camera.y).toBeCloseTo(40, 9);
    });

    it("goes by the ships it was looking at, not one off screen or gone", () => {
        const camera: Camera = { x: 0, y: 0, scale: 0.1 };
        const anchors = jumpAnchors(camera, snapshotOf([at(0, 0, 1), at(90_000, 0, 2), at(10, 0, 3)]), WIDTH, HEIGHT);
        moveAcrossJump(camera, anchors, snapshotOf([at(100, 0, 1), at(0, 0, 2)]));
        // Ship 2 was out of shot and ship 3 is gone, so ship 1 alone carries it.
        expect(camera.x).toBeCloseTo(100, 9);
    });
});

describe("fitting the ship editor's view", () => {
    const bounds = { minX: -10, minY: -5, maxX: 10, maxY: 5 };

    it("fits into the whole view with nothing laid over it", () => {
        const camera = { x: 3, y: 3, scale: 1 };
        fitEditor(camera, bounds, 1000, 500, editorOpenWidth(1000, null, 16));
        expect(camera.x).toBeCloseTo(0, 9);
        expect(camera.y).toBeCloseTo(0, 9);
    });

    it("fits left of a panel laid over the view, clear of it by the gap", () => {
        const camera = { x: 0, y: 0, scale: 1 };
        const open = editorOpenWidth(1000, 716, 16);
        expect(open).toBe(700);
        fitEditor(camera, bounds, 1000, 500, open);
        // The ship's right edge, on screen, comes no nearer the panel than the gap.
        const right = 500 + (bounds.maxX - camera.x) * camera.scale;
        expect(right).toBeLessThanOrEqual(700);
        // Centred in what is left: as far in from the view's left edge as from the gap.
        const left = 500 + (bounds.minX - camera.x) * camera.scale;
        expect(left).toBeCloseTo(700 - right, 9);
    });

    it("keeps to some of the view however much is laid over it", () => {
        expect(editorOpenWidth(1000, 100, 16)).toBe(400);
        expect(editorOpenWidth(1000, 2000, 16)).toBe(1000);
    });
});

describe("framing clear of what is laid over the view", () => {
    it("keeps the whole of what is framed in the part left clear", () => {
        const camera = { x: 0, y: 0, scale: 1, vx: 0, vy: 0 };
        const bounds = { minX: 300, maxX: 500, minY: -60, maxY: 40 };
        const covered = { left: 400, top: 30, right: 50, bottom: 90 };
        for (let i = 0; i < 400; i++) frameClear(camera, bounds, 1000, 640, covered);
        const x = (at: number): number => 500 + (at - camera.x) * camera.scale;
        const y = (at: number): number => 320 - (at - camera.y) * camera.scale;
        expect(x(bounds.minX)).toBeGreaterThan(400);
        expect(x(bounds.maxX)).toBeLessThan(950);
        expect(y(bounds.maxY)).toBeGreaterThan(30);
        expect(y(bounds.minY)).toBeLessThan(550);
        // In the middle of it.
        expect((x(bounds.minX) + x(bounds.maxX)) / 2).toBeCloseTo(675, 0);
        expect((y(bounds.minY) + y(bounds.maxY)) / 2).toBeCloseTo(290, 0);
    });
});

describe("opening the view out as more is seen", () => {
    const covered = { left: 90, top: 100, right: 90, bottom: 60 };
    const ship = { minX: -2, maxX: 2, minY: -2, maxY: 2 };
    /** With another, a long way off to one side. */
    const both = { minX: -2, maxX: 300, minY: -160, maxY: 2 };
    const settled = (bounds: typeof ship): Camera => {
        const camera: Camera = { x: 0, y: 0, scale: 1 };
        for (let i = 0; i < 400; i++) frameClear(camera, bounds, WIDTH, HEIGHT, covered);
        return camera;
    };

    it("keeps up with the edge of what is seen, without a jump, until all it is to frame is in view", () => {
        const camera = settled(ship);
        const end = settled(both);
        for (let reach = 3; reach < 1000; reach *= 1.06) {
            const was = { ...camera };
            frameOpening(camera, both, 0, 0, reach, WIDTH, HEIGHT, covered);
            // Never wider than it has to be, nor in again.
            expect(camera.scale).toBeLessThanOrEqual(was.scale);
            expect(camera.scale).toBeGreaterThanOrEqual(end.scale * 0.999);
            // A little of the view a frame, wherever the ship is in it.
            const [x, y] = [camera, was].map((at) => [-at.x * at.scale, at.y * at.scale]).reduce((a, b) => [a[0]! - b[0]!, a[1]! - b[1]!]);
            expect(Math.abs(x!)).toBeLessThan(WIDTH / 25);
            expect(Math.abs(y!)).toBeLessThan(HEIGHT / 25);
            // The edge of what is seen is in shot on the side of the other, until that is too.
            if (reach > 4 && reach < both.maxX) expect((reach - camera.x) * camera.scale).toBeLessThan(WIDTH / 2 - covered.right);
        }
        for (let i = 0; i < 200; i++) frameClear(camera, both, WIDTH, HEIGHT, covered);
        expect(camera.x).toBeCloseTo(end.x, 0);
        expect(camera.y).toBeCloseTo(end.y, 0);
    });

    it("stays where it is if it takes in everything already", () => {
        const camera = settled(both);
        const was = { ...camera };
        for (let reach = 1; reach < 1000; reach *= 1.06) frameOpening(camera, both, 0, 0, reach, WIDTH, HEIGHT, covered);
        expect(camera.x).toBeCloseTo(was.x, 6);
        expect(camera.scale).toBeCloseTo(was.scale, 6);
    });
});
