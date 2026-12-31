import { useState, type ReactNode } from "react";
import {
    comingDown,
    heldBattle,
    shipIntegrity,
    shipMetal,
    stillToBuild,
    type ComingDown,
    type HeldBattle,
    type ShipMetal,
} from "~/editor/battleShip";
import { pauseView } from "~/features/battle/pauseView";
import type { BattleView } from "~/host/battleView";
import { viewOf } from "~/render/picking";
import { blueprintOf, type Blueprint, type ShipModuleKind, type Snapshot, type Unbuilt } from "~/sim/index";
import { RefitEditor } from "./RefitEditor";

/** The ships being redesigned, and what they are built to. */
interface Refitting {
    readonly ships: readonly number[];
    readonly blueprint: Blueprint;
    readonly integrity: ReadonlyMap<string, number>;
    readonly leftOn: readonly ComingDown[];
    readonly unbuilt: Unbuilt;
    readonly metal: ShipMetal;
    readonly battle: HeldBattle;
    readonly carryOn: () => void;
}

/** The ship editor over a battle: `redesign` opens it on ships of one design, holding the battle until `refit`, for the page to show, is done with. */
export function useRefit(
    view: BattleView | null,
    shown: () => Snapshot | null,
    unlocked: readonly ShipModuleKind[] | null = null,
    known: Readonly<Partial<Record<ShipModuleKind, number>>> = {},
): { readonly refit: ReactNode; readonly redesign: (ships: readonly number[]) => void } {
    const [open, setOpen] = useState<Refitting | null>(null);

    const redesign = (ships: readonly number[]): void => {
        const at = shown();
        const ship = at === null || ships[0] === undefined ? null : viewOf(at, ships[0]);
        const blueprint = ship === null ? undefined : blueprintOf(ship.blueprint ?? ship.currentStructure);
        if (at === null || ship === null || blueprint === undefined || view === null) return;
        const { flashes, sides, camera } = view;
        const moving = { x: camera.vx ?? 0, y: camera.vy ?? 0 };
        const battle = heldBattle(at, ship, { flashes, light: view.battle?.light, sides, moving });
        const [integrity, leftOn, unbuilt] = [shipIntegrity(ship), comingDown(ship), stillToBuild(ship)];
        setOpen({
            ships: [...ships],
            blueprint,
            integrity,
            leftOn,
            unbuilt,
            metal: shipMetal(ship),
            battle,
            carryOn: pauseView(() => view)(),
        });
    };
    const close = (): void => {
        setOpen(null);
        open?.carryOn();
    };
    const refit = open !== null && (
        <RefitEditor
            blueprint={open.blueprint}
            integrity={open.integrity}
            leftOn={open.leftOn}
            unbuilt={open.unbuilt}
            metal={open.metal}
            unlocked={unlocked}
            known={known}
            battle={open.battle}
            onSwing={(seat, now) => view?.swing(seat, now) ?? Promise.resolve()}
            onDone={(blueprint) => {
                view?.issue({ kind: "remodel", ships: open.ships, blueprint });
                close();
            }}
            onCancel={close}
        />
    );
    return { refit, redesign };
}
