import { BLUEPRINTS } from "../scenarios/blueprints.js";
import { compileBlueprint, math, Rng, type Blueprint, type ShipDesign } from "../sim/index.js";
import type { Entry } from "./battle3.js";

/** SPIKE, not part of the game: who fights whom, and where they start. */

export interface SideShips {
    readonly ship: string;
    readonly count: number;
    readonly hold?: number;
}

export interface Scene3 {
    readonly name: string;
    readonly sides: readonly [readonly SideShips[], readonly SideShips[]];
    /** How far apart they start, m. */
    readonly apart: number;
    readonly says: string;
}

export const SCENES: readonly Scene3[] = [
    {
        name: "Gunship duel",
        sides: [[{ ship: "Gunship", count: 1 }], [{ ship: "Gunship", count: 1 }]],
        apart: 4000,
        says: "Two capitals with one big gun each and slow turrets.",
    },
    {
        name: "Corvette duel",
        sides: [[{ ship: "Corvette", count: 1 }], [{ ship: "Corvette", count: 1 }]],
        apart: 3000,
        says: "Light, quick ships: the most dodging of any.",
    },
    {
        name: "Small fleets",
        sides: [
            [
                { ship: "Gunship", count: 1 },
                { ship: "Corvette", count: 2 },
                { ship: "Broadside", count: 1 },
                { ship: "TIE Fighter", count: 4 },
            ],
            [
                { ship: "Gunship", count: 1 },
                { ship: "Corvette", count: 2 },
                { ship: "Broadside", count: 1 },
                { ship: "TIE Fighter", count: 4 },
            ],
        ],
        apart: 4500,
        says: "The same mixed fleet each side.",
    },
    {
        name: "Fighters against a capital",
        sides: [[{ ship: "TIE Fighter", count: 10 }], [{ ship: "CIWS Gunship", count: 1 }]],
        apart: 3500,
        says: "Whether a shell of fighters forms round a big ship.",
    },
    {
        name: "Beam ships against gun ships",
        sides: [
            [
                { ship: "Beam Gunship", count: 1 },
                { ship: "Beam Corvette", count: 2 },
            ],
            [
                { ship: "Gunship", count: 1 },
                { ship: "Corvette", count: 2 },
            ],
        ],
        apart: 5000,
        says: "A beam cannot be dodged, up or sideways.",
    },
];

/**
 * Two sides drawn up facing each other, each ship's place a little at random.
 * Spread up as well as across, so the same places flattened are the same
 * battle in the plane.
 */
export function drawUp(
    sides: readonly [readonly SideShips[], readonly SideShips[]],
    apart: number,
    seed: number,
    find: (name: string) => ShipDesign = stock,
): Entry[] {
    const { cos, floor, PI, sin, sqrt } = math;
    const rng = new Rng(seed ^ 0x5eed);
    const out: Entry[] = [];
    sides.forEach((side, team) => {
        const way = team === 0 ? -1 : 1;
        const ships = side.flatMap(({ ship, count, hold }) => Array.from({ length: count }, () => ({ design: find(ship), hold })));
        const widest = ships.reduce((most, { design }) => math.max(most, design.radius), 10);
        ships.forEach(({ design, hold }, k) => {
            // Side by side out from the middle, and rounder than a line: a spiral, squashed.
            const at = k === 0 ? 0 : floor((k + 1) / 2) * (k % 2 === 1 ? 1 : -1) * widest * 3.2;
            const turn = k * 2.4;
            const y = at + rng.nextRange(-0.3, 0.3) * widest;
            const z = k === 0 ? rng.nextRange(-50, 50) : sin(turn) * widest * 2 * sqrt(k) + rng.nextRange(-20, 20);
            const x = way * (apart / 2 + cos(turn) * widest * (k === 0 ? 0 : 1) + rng.nextRange(-100, 100));
            out.push({
                design,
                team,
                x,
                y,
                z,
                heading: (team === 0 ? 0 : PI) + rng.nextRange(-0.15, 0.15),
                ...(hold === undefined ? {} : { hold }),
            });
        });
    });
    return out;
}

const compiled = new Map<string, ShipDesign>();
export function stock(name: string): ShipDesign {
    let design = compiled.get(name);
    if (design === undefined) {
        const blueprint = (Object.values(BLUEPRINTS) as Blueprint[]).find((b) => b.name === name);
        if (blueprint === undefined) throw new Error(`No stock ship called ${name}`);
        compiled.set(name, (design = compileBlueprint(blueprint)));
    }
    return design;
}
