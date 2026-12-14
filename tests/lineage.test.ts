import { describe, expect, it } from "vitest";
import { enemyTitle, lineName, roman } from "../skirmish/lineage.js";
import { enemyTitleOf, lineOf, newSkirmish, nextRound, parseSkirmish, serialiseSkirmish, withLine } from "../scenarios/skirmish.js";
import { EMPTY_HISTORY } from "../scenarios/history.js";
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

    it("names the enemy one way wherever it is named, the line's latest unless another is asked for", () => {
        const skirmish = newSkirmish(shipFleet(GUNSHIP), shipFleet(CORVETTE), 777);
        const history = { ...EMPTY_HISTORY, enemyVersion: 3 };
        expect(enemyTitleOf(skirmish, history)).toBe(enemyTitle(lineName(777), 3));
        expect(enemyTitleOf(skirmish, history, 4)).toBe(enemyTitle(lineName(777), 4));
    });

    it("draws a line for a skirmish begun before lines had names from its first match, not its round's seed", () => {
        const { line: _line, ...older } = { ...newSkirmish(shipFleet(GUNSHIP), shipFleet(CORVETTE), 777), seed: 999 };
        const first = { seed: 777 } as (typeof EMPTY_HISTORY.rows)[number];
        expect(lineOf(older, { ...EMPTY_HISTORY, rows: [first, { ...first, seed: 999 }] })).toBe(lineName(777));
    });

    it("keeps a line drawn with no history, and leaves its numeral off once past the first round", () => {
        const { line: _line, ...older } = newSkirmish(shipFleet(GUNSHIP), shipFleet(CORVETTE), 777);
        const named = withLine(older, EMPTY_HISTORY);
        const later = nextRound({ ...named, won: 4242 }, named.enemy);
        expect(later.line).toBe(named.line);
        expect(lineOf(later, EMPTY_HISTORY)).toBe(named.line);
        expect(enemyTitleOf(named, EMPTY_HISTORY)).toBe(enemyTitle(named.line!, 1));
        expect(enemyTitleOf(later, EMPTY_HISTORY)).toBe(named.line);
    });
});
