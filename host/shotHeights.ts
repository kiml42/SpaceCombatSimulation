import { HEIGHTS } from "../sim/index.js";

/**
 * Whether the Simulator's battles are fought with shots that climb and fall
 * (`HEIGHTS`, an experiment), as this browser was last told. Only the
 * Simulator's: everywhere else a battle keeps to the two layers.
 */
const KEY = "scs2d.shotHeights";

export function shotHeights(): boolean {
    try {
        return localStorage.getItem(KEY) === "on";
    } catch {
        return HEIGHTS.on;
    }
}

export function setShotHeights(on: boolean): void {
    HEIGHTS.on = on;
    try {
        localStorage.setItem(KEY, on ? "on" : "off");
    } catch {
        // Kept for this page only.
    }
}

/** Fight by what this browser was last told, until the returned function is called. */
export function fightByShotHeights(): () => void {
    HEIGHTS.on = shotHeights();
    return () => void (HEIGHTS.on = false);
}
