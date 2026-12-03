import { describe, expect, it } from "vitest";
import { enemyTitle, lineName, roman } from "../skirmish/lineage.js";
import { newSkirmish, parseSkirmish, serialiseSkirmish } from "../scenarios/skirmish.js";
import { shipFleet } from "../sim/index.js";
import { CORVETTE, GUNSHIP } from "../scenarios/blueprints.js";

describe("the skirmish enemy's line", () => {
    it("is named from the skirmish's first seed, the same every time", () => {
        expect(lineName(12345)).toBe(lineName(12345));
        const names = new Set(Array.from({ length: 200 }, (_, seed) => lineName(seed)));
        expect(names.size).toBeGreaterThan(10);
    });

    it("numbers each enemy of it", () => {
        expect(enemyTitle("Hesper", 3)).toBe("Hesper III");
        expect([1, 4, 9, 14, 40, 1999].map(roman)).toEqual(["I", "IV", "IX", "XIV", "XL", "MCMXCIX"]);
        expect(roman(0)).toBe("0");
    });

    it("is kept with the skirmish from when it starts, through a file", () => {
        const skirmish = newSkirmish(shipFleet(GUNSHIP), shipFleet(CORVETTE), 777);
        expect(skirmish.line).toBe(lineName(777));
        expect(parseSkirmish(serialiseSkirmish(skirmish)).line).toBe(skirmish.line);
    });
});
