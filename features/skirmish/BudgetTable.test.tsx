import { describe, expect, it } from "vitest";
import { massUnit, shownAgainst, timeUnit } from "./BudgetTable";

describe("a figure over its limit", () => {
    it("reads as over, both to the places that tell them apart, where whole minutes would show it on the limit", () => {
        expect(shownAgainst(timeUnit(312), 312, 300)).toEqual({ used: "5.2 min", limit: "5.0 min" });
        expect(shownAgainst(timeUnit(301), 301, 300)).toEqual({ used: "5.02 min", limit: "5.00 min" });
    });

    it("rounds the figure up and the limit down at the last place, so a hair over never reads as on it", () => {
        expect(shownAgainst(timeUnit(300.01), 300.01, 300)).toEqual({ used: "5.001 min", limit: "5.000 min" });
        // A limit a hair under a round number is not shown rounded up past the figure.
        expect(shownAgainst(timeUnit(300.01), 300.01, 299.99)).toEqual({ used: "5.001 min", limit: "4.999 min" });
    });

    it("gets more places only where it needs them", () => {
        expect(shownAgainst(massUnit(7340), 7340, 7300)).toEqual({ used: "7.34 t", limit: "7.30 t" });
        expect(shownAgainst(massUnit(9000), 9000, 7300)).toEqual({ used: "9 t", limit: "7.3 t" });
        expect(shownAgainst(timeUnit(300), 290, 300)).toEqual({ used: "5 min", limit: "5 min" });
        expect(shownAgainst(timeUnit(300), 300, 300)).toEqual({ used: "5 min", limit: "5 min" });
    });
});
