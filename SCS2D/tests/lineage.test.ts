import { describe, expect, it } from "vitest";
import { enemyTitle, lineName, roman } from "../skirmish/lineage.js";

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
});
