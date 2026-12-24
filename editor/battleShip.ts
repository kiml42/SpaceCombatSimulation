import { originOf, type ShipView } from "../sim/index.js";

/** How much is left of each part a ship in a battle is built to, 1 whole to 0 for wrecked or gone, by its key (`ShipDesign.keys`). */
export function shipIntegrity(ship: ShipView): Map<string, number> {
    const now = ship.currentStructure;
    const keys = (ship.blueprint ?? now).keys ?? [];
    // Joined to another ship, the two share a hull, and may be of one design.
    const pieces = now.pieces;
    const own = pieces?.[ship.flownCore ?? -1];
    const others = new Set<number | undefined>(
        own === undefined ? [] : now.cores.map((core) => pieces![core]).filter((piece) => piece !== own),
    );
    const left = new Map<string, number>();
    now.modules.forEach((_, m) => {
        if (others.has(pieces?.[m])) return;
        // A hull rebuilt or cut has no keys of its own: each part has those of the design it was compiled in.
        const { design, module } = originOf(now, m);
        // A part of an older design is coming down, whatever has its key in this one.
        if (design.keys === keys) left.set(keys[design.modules[module]!.index]!, ship.integrity[m] ?? 0);
    });
    return new Map(keys.map((key) => [key, left.get(key) ?? 0]));
}

/** Show `view`, a design being edited, as damaged as `integrity` has it, but for the modules a refit would build. */
export function wear(view: ShipView, integrity: ReadonlyMap<string, number>, built: readonly number[]): void {
    const { modules, keys } = view.currentStructure;
    modules.forEach((module, m) => {
        if (!built.includes(m)) view.integrity[m] = integrity.get(keys?.[module.index] ?? "") ?? 1;
    });
}
