import { describe, expect, it } from "vitest";
import { massUnit, shownAgainst, timeUnit } from "./BudgetTable";

describe("a figure over its limit", () => {
    it("reads as over, where whole minutes would show it on the limit", () => {
        expect(shownAgainst(timeUnit(312), 312, 300)).toBe("5.2 min");
        expect(shownAgainst(timeUnit(301), 301, 300)).toBe("5.02 min");
    });

    it("rounds up at the last place, so a hair over never reads as the limit", () => {
        expect(shownAgainst(timeUnit(300.01), 300.01, 300)).toBe("5.001 min");
    });

    it("gets more places only where it needs them", () => {
        expect(shownAgainst(massUnit(7340), 7340, 7300)).toBe("7.34 t");
        expect(shownAgainst(massUnit(9000), 9000, 7300)).toBe("9 t");
        expect(shownAgainst(timeUnit(300), 290, 300)).toBe("5 min");
        expect(shownAgainst(timeUnit(300), 300, 300)).toBe("5 min");
    });
});
