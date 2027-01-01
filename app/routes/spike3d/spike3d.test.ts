import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { most, pushSurface, reportOn } from "./control";
import { fieldOf, overlaps, pieces, seat, wrap } from "./geometry";
import { EMPTY, figuresOf, instancesOf, layout, quad, turnTo, updated, type Part, type Ship } from "./model";
import { gunship, offered, PALETTE } from "./starters";
import { Store } from "./store";

const offer = (key: string) => PALETTE.flatMap((g) => g.offers).find((o) => o.key === key)!;
const shipOf = (...parts: Part[]): Ship => ({ ...EMPTY, parts, nextId: parts.length + 1 });
/** Standing on a deck, and leaning to the bow. */
const UPWARD = quad(turnTo(new Vector3(0, 0, 1), new Vector3(1, 0, 0)));
const how = { reach: 0.3, step: 0.5, twist: 0, keep: false, fit: true };

describe("the 3D spike", () => {
    it("starts from a gunship that is whole, clear and fully controlled", () => {
        const report = reportOn(gunship());
        expect(report.overlaps.map(([a, b]) => `${a.part.name} ${b.part.name}`)).toEqual([]);
        expect(report.pieces).toHaveLength(1);
        expect(report.choked).toEqual([]);
        expect(report.invalid).toEqual([]);
        expect(report.controlled).toBe(true);
        const buried = gunship().parts.filter((part) => (report.depth.get(part.id) ?? 0) > 0);
        expect(buried.map((part) => part.name)).toEqual(expect.arrayContaining(["Core", "Magazine", "Main tank"]));
    });

    it("finds six engines never enough, and says what is missing", () => {
        const one = [1, 0, 0, 0, 0, 0];
        expect(most([one, [-1, 0, 0, 0, 0, 0]], one)).toBeCloseTo(1, 3);
        expect(most([one], [-1, 0, 0, 0, 0, 0])).toBe(0);
        // Two pushing together off the middle, one each side: straight on at full, and no turn left over.
        expect(
            most(
                [
                    [1, 0, 0, 0, 0, 2],
                    [1, 0, 0, 0, 0, -1],
                ],
                one,
            ),
        ).toBeCloseTo(1.5, 3);
        const { parts } = gunship();
        expect(reportOn(shipOf(...parts.filter((part) => part.name !== "Retro"))).motions.find((m) => m.name === "Back")!.rate).toBe(0);
    });

    it("seats a part flat on a face, and a slab to the face's size", () => {
        const core = offered(offer("core"), 1, true, false);
        const [hull] = instancesOf(core);
        const hit = { instance: hull!, box: hull!.boxes[0]!, point: new Vector3(0.2, 0.1, 1.5), normal: new Vector3(0, 0, 1), cut: false };
        const slab = seat(offered(offer("armour"), 2, true, false), hit, [hull!], how);
        expect(slab.pos).toEqual([0, 0, 1.75]);
        expect(slab.size).toEqual([3, 3, 0.5]);
        const engine = seat(offered(offer("engine"), 2, false, false), hit, [hull!], { ...how, fit: false });
        expect(instancesOf(engine)[0]!.axes[0].z).toBeCloseTo(1);
        expect(engine.pos).toEqual([0, 0, 2.25]);
        expect(pieces(layout(shipOf(core, engine)))).toHaveLength(1);
    });

    it("slides a part clear of its own reflection and of its neighbours", () => {
        const hull = instancesOf({ ...offered(offer("structure"), 1, false, false), size: [6, 10, 10] })[0]!;
        const hit = { instance: hull, box: hull.boxes[0]!, point: new Vector3(-3, 1, 0), normal: new Vector3(-1, 0, 0), cut: false };
        const plain = { ...how, fit: false };
        const engine = seat(offered(offer("engine"), 2, true, false), hit, [hull], plain);
        expect(engine.pos[1]).toBe(1.5);
        const next = seat(offered(offer("engine"), 3, true, false), hit, [hull, ...instancesOf(engine)], plain);
        expect(overlaps(layout(shipOf(engine, next)))).toEqual([]);
    });

    it("reflects a turret underneath standing the other way up, resting the same way", () => {
        const turret = { ...offered(offer("turret"), 1, false, true), turn: UPWARD, pos: [1, 0, 3] as const };
        const [above, under] = instancesOf(turret);
        expect(above!.axes[0].z).toBeCloseTo(1);
        expect(under!.axes[0].z).toBeCloseTo(-1);
        for (const one of [above!, under!]) expect(one.aim.x).toBeCloseTo(1);
    });

    it("keeps a gun's dome and barrels the same as its block is stretched out", () => {
        const turret = offered(offer("turret"), 1, false, false);
        const tall = { ...turret, size: [5, 3, 4] as const };
        const [low, high] = [turret, tall].map((part) => instancesOf(part)[0]!.boxes);
        for (const k of [1, 2]) {
            expect(high![k]!.half).toEqual(low![k]!.half);
            expect(high![k]!.centre.x - 2.5).toBeCloseTo(low![k]!.centre.x - 0.5);
        }
        expect(figuresOf(tall).gun!.calibre).toBe(figuresOf(turret).gun!.calibre);
        // A deeper block has room to load faster.
        expect(figuresOf(tall).gun!.period).toBeLessThan(figuresOf(turret).gun!.period);
    });

    it("makes a kept design's turrets guns with the same bore, standing and pointing as they did", () => {
        const old = {
            ...offered(offer("core"), 1, false, false),
            size: [4, 3, 2] as const,
            pos: [0, 0, 4] as const,
            settings: { barrels: 2 },
        };
        for (const [version, block] of [
            [undefined, 0.7],
            [2, 2],
        ] as const) {
            const kept = { name: "Kept", parts: [{ ...old, kind: "turret" as const }], nextId: 2, ...(version && { version }) };
            const [now] = updated(kept).parts;
            const [gun] = instancesOf(now!);
            expect(now!.size).toEqual([expect.closeTo(block), 3, 4]);
            expect(gun!.pos.z - now!.size[0] / 2).toBeCloseTo(3);
            expect(gun!.axes[0].z).toBeCloseTo(1);
            expect(gun!.aim.x).toBeCloseTo(1);
            expect(figuresOf(now!).gun!.calibre).toBeCloseTo(0.06);
        }
        const ship = gunship();
        expect(updated(ship)).toBe(ship);
    });

    it("lets a turret and a wide hull gun cover the same half of the sky, and a fixed gun none", () => {
        const sky = (rest: number, arc: number) => {
            const [gun] = instancesOf({ ...offered(offer("hullGun"), 1, false, false), settings: { rest, arc } });
            return fieldOf(gun!, [gun!])!;
        };
        const turret = sky(Math.PI / 2, Math.PI);
        const hull = sky(0, Math.PI / 2);
        expect(turret.sky).toBeCloseTo(0.5, 1);
        expect(hull.sky).toBeCloseTo(0.5, 1);
        expect(sky(0, 0).patches).toEqual([]);
        // What each tracks badly is along the axis it turns about first.
        expect(turret.slow.map((way) => Math.abs(way.x))).toEqual([1]);
        expect(hull.slow.map((way) => Math.abs(Math.round(way.x)))).toEqual([0, 0]);
    });

    it("finds what stands in a gun's way", () => {
        const [gun] = instancesOf({ ...offered(offer("turret"), 1, false, false), turn: UPWARD });
        const [wall] = instancesOf({ ...offered(offer("structure"), 2, false, false), size: [1, 20, 20], pos: [8, 0, 0] });
        const field = fieldOf(gun!, [gun!, wall!])!;
        expect(field.blockers.map((part) => part.id)).toEqual([2]);
        expect(field.patches.filter((patch) => !patch.clear).every(({ corners }) => corners.some((way) => way.x > 0))).toBe(true);
    });

    it("closes a box with six slabs that touch and do not overlap", () => {
        const core = offered(offer("core"), 1, true, false);
        const slabs = wrap(shipOf(core), instancesOf(core), 1, 5);
        expect(slabs).toHaveLength(6);
        const all = layout(shipOf(core, ...slabs));
        expect(overlaps(all)).toEqual([]);
        expect(pieces(all)).toHaveLength(1);
    });

    it("weighs a part by its real height", () => {
        const tank = offered(offer("tank"), 1, false, false);
        expect(figuresOf({ ...tank, size: [6, 4, 8] }).fuel / figuresOf(tank).fuel).toBeCloseTo(8 / 4, 1);
    });

    it("edits a reflection as it stands, and undoes a gesture at once", () => {
        const store = new Store(gunship());
        const node = store.state.ship.parts.find((part) => part.name === "Bow node")!;
        for (const y of [-6, -7]) store.edit([`${node.id}:1`], (part) => ({ ...part, pos: [part.pos[0], y, part.pos[2]] }), "drag");
        expect(store.state.ship.parts.find((part) => part.id === node.id)!.pos[1]).toBe(7);
        store.undo();
        expect(store.state.ship.parts.find((part) => part.id === node.id)!.pos[1]).toBe(5.25);
    });

    it("keeps a part against the hull as its size is typed", () => {
        const store = new Store(gunship());
        const gun = store.state.ship.parts.find((part) => part.name === "Bow gun")!;
        store.resize(`${gun.id}:0`, 0, 7, "field");
        expect(store.state.ship.parts.find((part) => part.id === gun.id)!.pos[0]).toBe(10.5);
    });

    it("turns a part and its reflection together, still standing on the hull, as one undo", () => {
        const store = new Store(gunship());
        const turret = store.state.ship.parts.find((part) => part.name === "Broadside gun")!;
        store.select([`${turret.id}:0`]);
        const before = store.state.ship;
        for (let k = 0; k < 6; k++) store.turn(new Vector3(0, 1, 0), Math.PI / 12, "ring");
        const [port, starboard] = instancesOf(store.state.ship.parts.find((part) => part.id === turret.id)!);
        expect(Math.abs(port!.axes[2].z)).toBeCloseTo(1);
        expect(starboard!.axes[2].z).toBeCloseTo(port!.axes[2].z);
        expect(port!.pos.y).toBeCloseTo(4.5);
        store.undo();
        expect(store.state.ship).toBe(before);
    });

    it("draws the push quickly enough to follow an edit", () => {
        const from = performance.now();
        expect(pushSurface(gunship()).most).toBeGreaterThan(0);
        expect(performance.now() - from).toBeLessThan(3000);
    });
});
