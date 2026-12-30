import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { most, pushSurface, reportOn } from "./control";
import { overlaps, pieces, seat, wrap } from "./geometry";
import { EMPTY, figuresOf, instancesOf, layout, updated, type Part, type Ship } from "./model";
import { gunship, offered, PALETTE } from "./starters";
import { Store } from "./store";

const offer = (key: string) => PALETTE.flatMap((g) => g.offers).find((o) => o.key === key)!;
const shipOf = (...parts: Part[]): Ship => ({ ...EMPTY, parts, nextId: parts.length + 1 });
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

    it("reflects a turret underneath standing the other way up", () => {
        const turret = { ...offered(offer("turret"), 1, false, true), pos: [1, 0, 3] as const };
        const [, under] = instancesOf(turret);
        expect(under!.pos.z).toBeCloseTo(-3);
        expect(under!.axes[2].z).toBeCloseTo(-1);
        expect(under!.axes[0].x).toBeCloseTo(1);
    });

    it("keeps a turret's dome the same as its block is stretched up", () => {
        const turret = offered(offer("turret"), 1, false, false);
        const tall = { ...turret, size: [4, 3, 5] as const };
        const [low, high] = [turret, tall].map((part) => instancesOf(part)[0]!.boxes);
        expect(high![1]!.half).toEqual(low![1]!.half);
        expect(high![0]!.half[2]).toBe(2.5);
        expect(high![1]!.centre.z - high![0]!.half[2]).toBeCloseTo(low![1]!.centre.z - low![0]!.half[2]);
        // Only the block's walls are heavier: the gun is the same.
        const walls = 4 * 14 * 0.02 * 7800;
        expect(figuresOf(tall).mass - figuresOf(turret).mass).toBeCloseTo(walls, -3);
    });

    it("brings a kept design's turrets up to date where they stand", () => {
        const old = { ...offered(offer("turret"), 1, false, false), size: [4, 3, 2] as const, pos: [0, 0, 4] as const };
        const [now] = updated({ name: "Kept", parts: [old], nextId: 2 }).parts;
        expect(now!.size[2]).toBeCloseTo(0.7);
        expect(now!.pos[2] - now!.size[2] / 2).toBeCloseTo(3);
        const ship = gunship();
        expect(updated(ship)).toBe(ship);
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
        const turret = store.state.ship.parts.find((part) => part.name === "Broadside turret")!;
        store.select([`${turret.id}:0`]);
        const before = store.state.ship;
        for (let k = 0; k < 6; k++) store.turn(new Vector3(0, 1, 0), Math.PI / 12, "ring");
        const [port, starboard] = instancesOf(store.state.ship.parts.find((part) => part.id === turret.id)!);
        expect(Math.abs(port!.axes[0].z)).toBeCloseTo(1);
        expect(starboard!.axes[0].z).toBeCloseTo(port!.axes[0].z);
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
