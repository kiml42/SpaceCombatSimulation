import type { Ships } from "~/sim/index";

/**
 * The heaviest ship of `team` still under control, by the simulation's index,
 * the first of those equally heavy; null for none. What a round picks out as it
 * opens, so the player sees their own ship up close.
 */
export function largestShip(ships: Pick<Ships, "highWater" | "designs" | "team" | "hasControl">, team: number): number | null {
    let best: number | null = null;
    let bestMass = -Infinity;
    for (let i = 0; i < ships.highWater; i++) {
        const mass = ships.designs[i]?.mass;
        if (mass === undefined || ships.team[i] !== team || !ships.hasControl(i) || mass <= bestMass) continue;
        best = i;
        bestMass = mass;
    }
    return best;
}
