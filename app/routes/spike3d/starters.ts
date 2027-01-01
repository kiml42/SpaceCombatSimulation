import { math, type ShipModuleKind } from "~/sim/index";
import { Vector3 } from "three";
import { EMPTY, quad, turnTo, type Part, type Settings, type Ship, type Triple } from "./model";

/** SPIKE: the ship to start from, and what a part is as it leaves the palette. */

const WAYS: Readonly<Record<string, Vector3>> = {
    fore: new Vector3(1, 0, 0),
    aft: new Vector3(-1, 0, 0),
    port: new Vector3(0, 1, 0),
    up: new Vector3(0, 0, 1),
};

/** What makes a turret of a hull gun: resting along its face, going all round, and with a small enough gun to swing. */
const TURRET: Settings = { barrels: 2, bore: 0.4, rest: math.PI / 2, arc: math.PI };

/** The Gunship, with a height of its own: its core, magazine and tank in the middle, and armour all round them. */
export function gunship(): Ship {
    const parts: Part[] = [];
    const add = (
        kind: ShipModuleKind,
        name: string,
        pos: Triple,
        size: Triple,
        mirror: "" | "y" | "z" | "yz" = "",
        settings: Settings = {},
        way = "fore",
        up = "up",
    ): void => {
        parts.push({
            id: parts.length + 1,
            kind,
            name,
            pos,
            size,
            turn: quad(turnTo(WAYS[way]!, WAYS[up]!)),
            mirrorY: mirror.includes("y"),
            mirrorZ: mirror.includes("z"),
            settings,
        });
    };
    add("core", "Core", [0, 0, 0], [4, 6, 5], "", { reinforcement: 6 });
    add("hold", "Magazine", [4, 0, 0], [4, 6, 5]);
    add("tank", "Main tank", [-6, 0, 0], [8, 6, 5]);
    add("structure", "Deck armour", [-2, 0, 3], [16, 8, 1], "z", { reinforcement: 5 });
    add("structure", "Side armour", [-2, 3.5, 0], [16, 5, 1], "y", { reinforcement: 5 }, "fore", "port");
    add("structure", "Bow bulkhead", [6.5, 0, 0], [7, 8, 1], "", { reinforcement: 5 }, "up", "fore");
    add("structure", "Stern bulkhead", [-10.5, 0, 0], [7, 8, 1], "", { reinforcement: 5 }, "up", "aft");
    add("hullGun", "Bow gun", [13.5, 0, 0], [13, 6, 5], "", { barrels: 2, barrelCalibres: 50, arc: (6.54 * math.PI) / 180 });
    add("engine", "Main engine", [-13, 2, 0], [4, 4, 4], "y", { nozzle: 0.838 }, "aft");
    // The bow gun's arc and the broadside's are the real Gunship's, but that nothing swings into its own face.
    add("hullGun", "Deck turret", [-2, 0, 4], [1, 4, 4.5], "z", TURRET, "up", "fore");
    add(
        "hullGun",
        "Broadside gun",
        [-2, 4.5, 0],
        [1, 3, 4],
        "y",
        { barrels: 4, barrelCalibres: 90, bore: 0.4, arc: math.PI / 2 },
        "port",
        "fore",
    );
    add("tank", "Bow node", [3, 5.25, 0], [4, 2.5, 4], "y");
    add("tank", "Stern node", [-7.5, 5.25, 0], [4, 2.5, 4], "y");
    add("engine", "Bow lateral", [3, 7.25, 0], [1.5, 3, 3], "y", { nozzle: 0.4 }, "port");
    add("engine", "Stern lateral", [-7.5, 7.25, 0], [1.5, 3, 3], "y", { nozzle: 0.4 }, "port");
    add("engine", "Bow lifter", [3, 5.25, 2.75], [1.5, 2.5, 2.5], "yz", { nozzle: 0.4 }, "up", "fore");
    add("engine", "Stern lifter", [-7.5, 5.25, 2.75], [1.5, 2.5, 2.5], "yz", { nozzle: 0.4 }, "up", "fore");
    add("engine", "Retro", [5.75, 5.25, 0], [1.5, 2.5, 2.5], "y", { nozzle: 0.6 });
    return { name: "Gunship 3D", parts, nextId: parts.length + 1, version: EMPTY.version! };
}

export interface Offer {
    readonly key: string;
    readonly label: string;
    readonly kind: ShipModuleKind;
    readonly size: Triple;
    readonly settings?: Settings;
    readonly title: string;
}

export const PALETTE: readonly { readonly title: string; readonly offers: readonly Offer[] }[] = [
    {
        title: "Hull",
        offers: [
            { key: "core", label: "Core", kind: "core", size: [3, 3, 3], title: "Every ship needs one" },
            {
                key: "armour",
                label: "Armour",
                kind: "structure",
                size: [6, 4, 0.5],
                settings: { reinforcement: 5 },
                title: "A slab that takes the size of the face it is put on",
            },
            { key: "structure", label: "Structure", kind: "structure", size: [6, 4, 4], title: "A plain hollow block" },
            { key: "tank", label: "Tank", kind: "tank", size: [6, 4, 4], title: "Fuel" },
            { key: "hold", label: "Hold", kind: "hold", size: [4, 3, 3], title: "Metal the guns load from: a magazine" },
        ],
    },
    {
        title: "Power and propulsion",
        offers: [
            { key: "engine", label: "Engine", kind: "engine", size: [1.5, 3, 3], title: "Pushes the opposite way to its bell" },
            { key: "generator", label: "Generator", kind: "generator", size: [4, 4, 4], title: "Makes power" },
            { key: "battery", label: "Battery", kind: "battery", size: [4, 3, 3], title: "Stores charge" },
            { key: "robotBay", label: "Robot bay", kind: "robotBay", size: [4, 4, 3], title: "Berths for robots" },
        ],
    },
    {
        title: "Weapons",
        offers: [
            {
                key: "turret",
                label: "Turret",
                kind: "hullGun",
                size: [1, 3, 4],
                settings: TURRET,
                title: "A hull gun resting along its face, free to swing all round",
            },
            {
                key: "beamTurret",
                label: "Beam turret",
                kind: "hullBeam",
                size: [1, 3, 4],
                settings: { bore: 0.5, rest: math.PI / 2, arc: math.PI },
                title: "A hull beam resting along its face, free to swing all round",
            },
            { key: "hullGun", label: "Hull gun", kind: "hullGun", size: [6, 3, 3], title: "Fires out of the face it is on" },
            {
                key: "railGun",
                label: "Rail gun",
                kind: "railGun",
                size: [6, 3, 3],
                settings: { barrelCalibres: 10 },
                title: "Fires out of the face it is on",
            },
            { key: "hullBeam", label: "Hull beam", kind: "hullBeam", size: [4, 3, 3], title: "Fires out of the face it is on" },
            { key: "claw", label: "Claw", kind: "claw", size: [1, 2, 2], title: "Reaches out of the face it is on" },
        ],
    },
];

export function offered(offer: Offer, id: number, mirrorY: boolean, mirrorZ: boolean): Part {
    return {
        id,
        kind: offer.kind,
        pos: [0, 0, 0],
        turn: [0, 0, 0, 1],
        size: offer.size,
        mirrorY,
        mirrorZ,
        settings: offer.settings ?? {},
    };
}
