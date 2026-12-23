import { describe, expect, it } from "vitest";
import { optionLabel } from "./fleetOptions";

const mine = { key: "My ships/Wasp", name: "Wasp", stock: false, saved: true, category: "My ships" };
const stock = { key: "Stock/Corvette", name: "Corvette", stock: true, saved: true, category: "Stock" };

describe("a library entry's label", () => {
    it("marks the player's own with a dot only where no category heading says whose it is", () => {
        expect(optionLabel(mine)).toBe("Wasp •");
        expect(optionLabel(mine, true)).toBe("Wasp");
    });

    it("marks a stock design a saved one shadows, grouped or not", () => {
        expect(optionLabel(stock)).toBe("Corvette (stock)");
        expect(optionLabel(stock, true)).toBe("Corvette (stock)");
        expect(optionLabel({ ...stock, saved: false }, true)).toBe("Corvette");
    });
});
