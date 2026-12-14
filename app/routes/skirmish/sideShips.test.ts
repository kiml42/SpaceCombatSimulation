import { describe, expect, it } from "vitest";
import { sideShips } from "./sideShips";

/** Ships as `sideShips` reads them: each a team, and whether anything flies it. */
const fleet = (ships: readonly { team: number; control?: boolean }[]) => ({
    highWater: ships.length,
    team: ships.map((ship) => ship.team),
    hasControl: (i: number) => ships[i]!.control !== false,
});

describe("a side's ships", () => {
    it("are those of that side something still flies", () => {
        const ships = fleet([{ team: 0 }, { team: 1 }, { team: 0, control: false }, { team: 0 }]);
        expect(sideShips(ships, 0)).toEqual([0, 3]);
        expect(sideShips(ships, 1)).toEqual([1]);
    });

    it("are none for a side with no ships", () => {
        expect(sideShips(fleet([{ team: 1 }]), 0)).toEqual([]);
    });
});
