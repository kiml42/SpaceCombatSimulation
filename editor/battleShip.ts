import type { ShipView } from "../sim/index.js";

/** How much is left of each part a ship in a battle is built to, 1 whole to 0 for wrecked or gone, by its key (`ShipDesign.keys`). */
export function shipIntegrity(ship: ShipView): Map<string, number> {
    const now = ship.currentStructure;
    const left = new Map(now.modules.map((module, m) => [now.keys?.[module.index], ship.integrity[m] ?? 0]));
    return new Map(((ship.blueprint ?? now).keys ?? []).map((key) => [key, left.get(key) ?? 0]));
}

/** Show `view`, a design being edited, as damaged as `integrity` has it, but for the modules a refit would build. */
export function wear(view: ShipView, integrity: ReadonlyMap<string, number>, built: readonly number[]): void {
    const { modules, keys } = view.currentStructure;
    modules.forEach((module, m) => {
        if (!built.includes(m)) view.integrity[m] = integrity.get(keys?.[module.index] ?? "") ?? 1;
    });
}
