import type { Ships } from "~/sim/index";

/** The ships of `team` still under control, by the simulation's index: what a round picks out as it opens. */
export function sideShips(ships: Pick<Ships, "highWater" | "team" | "hasControl">, team: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < ships.highWater; i++) if (ships.team[i] === team && ships.hasControl(i)) out.push(i);
    return out;
}
