import { describe, expect, it } from "vitest";
import type { BattleView } from "~/host/battleView";
import { Snapshot, type ShipView } from "~/sim/index";
import { orderState } from "./orderState";

function shown(ships: ShipView[]): Snapshot {
    const snapshot = new Snapshot();
    snapshot.ships = ships;
    snapshot.shipCount = ships.length;
    return snapshot;
}

const view = (picked: number[], told = picked): BattleView =>
    ({ picked, told, armed: null, orderSide: () => 0, sides: undefined }) as unknown as BattleView;

const miner = { ship: 0, body: 10, team: 0, currentStructure: { name: "Salvager" }, doing: "scavenge", doingTo: 11 } as ShipView;
const rock = { body: 11, team: -1, currentStructure: { name: "Asteroid" }, rock: { rock: 5000, ore: 1000, ice: 200 } } as ShipView;

it("is about the ship told while another is looked at", () => {
    const raider = { ship: 1, body: 12, team: 1, currentStructure: { name: "Raider" } } as ShipView;
    const state = orderState(view([1], [0]), shown([miner, raider, rock]));
    expect(state.told).toEqual([0]);
    expect(state.queue?.ship).toBe(0);
    expect(state.designs).toEqual(["Salvager"]);
});

describe("the asteroid card", () => {
    it("shows the asteroid picked, whoever is told", () => {
        const near = { ...rock, ship: 1 } as ShipView;
        const { doing: _doing, doingTo: _to, ...idle } = miner;
        const state = orderState(view([1], [0]), shown([idle, near]));
        expect(state.asteroid).toMatch(/^rock/);
        expect(state.mining).toBe(false);
    });

    it("shows the asteroid a ship picked out alone is mining", () => {
        const state = orderState(view([0]), shown([miner, rock]));
        expect(state.asteroid).toMatch(/^rock 5\.00 t · ore 1\.00 t · ice 0\.200 t/);
        expect(state.mining).toBe(true);
    });

    it("shows nothing for a ship that is not mining", () => {
        const { doing: _doing, doingTo: _to, ...idle } = miner;
        expect(orderState(view([0]), shown([idle, rock])).asteroid).toBeNull();
    });
});

describe("a ship's orders", () => {
    const told = { ...miner, hasControl: true, orders: [{ kind: "attack", target: 11 }] } as ShipView;

    it("are carried out while it has a working core", () => {
        expect(orderState(view([0]), shown([told, rock])).queue?.held).toBe(false);
    });

    it("are held, not dropped, while its cores are out", () => {
        const queue = orderState(view([0]), shown([{ ...told, hasControl: false }, rock])).queue;
        expect(queue?.orders).toHaveLength(1);
        expect(queue?.held).toBe(true);
    });

    it("name the FTL probe one is sent to", () => {
        const sent = { ...told, orders: [{ kind: "waypoint", target: 12 }] } as ShipView;
        const probe = { body: 12, team: -1, currentStructure: { name: "FTL probe" }, probe: true } as ShipView;
        expect(orderState(view([0]), shown([sent, probe])).queue?.orders).toEqual(["waypoint FTL probe"]);
    });

    it("say whether its own robots may mend it", () => {
        const out = { ...told, hasControl: false };
        expect(orderState(view([0]), shown([out, rock])).queue?.mendable).toBe(false);
        expect(orderState(view([0]), shown([{ ...out, bayRobots: [0, 2] }, rock])).queue?.mendable).toBe(true);
    });
});
