import {
    barrelCalibres,
    CORE_COMPUTING_SHARE,
    CORE_SHARE_DEFAULTS,
    CORE_SHARE_KEYS,
    countsOutlets,
    DEFAULT_NOZZLE_WIDTHS,
    defaultPriority,
    readsBarrelCalibres,
    readsComputing,
    readsFill,
    readsNozzle,
    readsSealing,
} from "~/sim/index";
import { specOf, trains, type Part, type Settings } from "./model";

/** SPIKE: the settings a kind reads, the game's own, as rows of a panel. */

export interface Setting {
    readonly key: keyof Settings;
    readonly label: string;
    readonly unit?: string;
    readonly min: number;
    readonly max: number;
    readonly step: number;
    readonly value: number;
    /** What a unit on the panel is in the settings. */
    readonly scale: number;
}

const STORES = ["Fuel share", "Hold share", "Generator share", "Battery share"];

export function settingsOf(part: Part): Setting[] {
    const { kind, settings } = part;
    const out: Setting[] = [];
    const add = (
        key: keyof Settings,
        label: string,
        fallback: number,
        min: number,
        max: number,
        step: number,
        unit = "",
        scale = 1,
    ): void => {
        const value = typeof settings[key] === "number" ? (settings[key] as number) : fallback;
        out.push({ key, label, min, max, step, scale, unit, value: Math.round((value / scale) * 1e4) / 1e4 });
    };
    if (readsComputing(kind)) add("computing", "Computing", CORE_COMPUTING_SHARE, 0, 100, 1, "%", 0.01);
    if (kind === "core") CORE_SHARE_KEYS.forEach((key, i) => add(key, STORES[i]!, CORE_SHARE_DEFAULTS[i]!, 0, 1, 0.05));
    if (readsFill(kind)) add("fill", "Filled to", 1, 0, 100, 5, "%", 0.01);
    if (countsOutlets(kind)) add("barrels", kind === "engine" ? "Nozzles across" : "Barrels", 1, 1, 8, 1);
    if (readsNozzle(kind)) add("nozzle", "Bell length", DEFAULT_NOZZLE_WIDTHS, 0, 2, 0.05, "×");
    if (readsBarrelCalibres(kind)) add("barrelCalibres", "Barrel length", barrelCalibres(specOf(part)), 1, 120, 1, "×");
    if (countsOutlets(kind) && kind !== "engine") add("bore", kind === "hullBeam" ? "Lens size" : "Bore", 1, 0.1, 3, 0.05, "×");
    if (trains(kind)) {
        add("rest", "Rest angle", 0, 0, 90, 1, "°", Math.PI / 180);
        add("arc", "Arc each way", 0, 0, 180, 1, "°", Math.PI / 180);
    }
    add("reinforcement", "Wall thickness", 1, 1, 20, 0.5, "×");
    if (readsSealing(kind)) add("sealing", "Sealing", 0, 0, 200, 5, "mm", 0.001);
    add("priority", "Priority", defaultPriority(kind), -5, 10, 1);
    return out;
}
