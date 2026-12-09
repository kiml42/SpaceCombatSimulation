import { describe, expect, it } from "vitest";
import type { ShipDesign } from "~/sim/index";
import { largestShip } from "./largestShip";

/** Ships as `largestShip` reads them: each a team, a mass, and whether anything flies it. */
const fleet = (ships: readonly { team: number; mass: number; control?: boolean }[]) => ({
    highWater: ships.length,
    designs: ships.map((ship) => ({ mass: ship.mass }) as ShipDesign),
    team: ships.map((ship) => ship.team),
    hasControl: (i: number) => ships[i]!.control !== false,
});

describe("the largest ship of a side", () => {
    it("is the heaviest of that side, not of the other", () => {
        const ships = fleet([
            { team: 0, mass: 200 },
            { team: 1, mass: 900 },
            { team: 0, mass: 500 },
            { team: 0, mass: 300 },
        ]);
        expect(largestShip(ships, 0)).toBe(2);
        expect(largestShip(ships, 1)).toBe(1);
    });

    it("passes over a ship nothing flies, and takes the first of equals", () => {
        const ships = fleet([
            { team: 0, mass: 900, control: false },
            { team: 0, mass: 400 },
            { team: 0, mass: 400 },
        ]);
        expect(largestShip(ships, 0)).toBe(1);
    });

    it("is none for a side with no ships", () => {
        expect(largestShip(fleet([{ team: 1, mass: 100 }]), 0)).toBeNull();
    });
});
