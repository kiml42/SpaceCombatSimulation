import { useState, type ReactNode } from "react";
import { shipIntegrity } from "~/editor/battleShip";
import { pauseView } from "~/features/battle/pauseView";
import type { BattleView } from "~/host/battleView";
import { viewOf } from "~/render/picking";
import { blueprintOf, type Blueprint, type ShipModuleKind, type Snapshot } from "~/sim/index";
import { RefitEditor } from "./RefitEditor";

/** The ships being redesigned, and what they are built to. */
interface Refitting {
    readonly ships: readonly number[];
    readonly blueprint: Blueprint;
    readonly integrity: ReadonlyMap<string, number>;
    readonly carryOn: () => void;
}

/** The ship editor over a battle: `redesign` opens it on ships of one design, holding the battle until `refit`, for the page to show, is done with. */
export function useRefit(
    view: BattleView | null,
    shown: () => Snapshot | null,
    unlocked: readonly ShipModuleKind[] | null = null,
): { readonly refit: ReactNode; readonly redesign: (ships: readonly number[]) => void } {
    const [open, setOpen] = useState<Refitting | null>(null);

    const redesign = (ships: readonly number[]): void => {
        const at = shown();
        const ship = at === null || ships[0] === undefined ? null : viewOf(at, ships[0]);
        const blueprint = ship === null ? undefined : blueprintOf(ship.blueprint ?? ship.currentStructure);
        if (ship === null || blueprint === undefined) return;
        setOpen({ ships: [...ships], blueprint, integrity: shipIntegrity(ship), carryOn: pauseView(() => view)() });
    };
    const close = (): void => {
        setOpen(null);
        open?.carryOn();
    };
    const refit = open !== null && (
        <RefitEditor
            blueprint={open.blueprint}
            integrity={open.integrity}
            unlocked={unlocked}
            onDone={(blueprint) => {
                view?.issue({ kind: "remodel", ships: open.ships, blueprint });
                close();
            }}
            onCancel={close}
        />
    );
    return { refit, redesign };
}
