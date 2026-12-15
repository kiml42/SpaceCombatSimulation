import type { KeyValueStore } from "~/editor/library";

/** Where the Icon maker keeps how it was left, so a reload comes back to it. */
export const ICON_KEY = "scs2d.icon";

/** Every setting the Icon maker has, as kept: plain values, the light by name. */
export interface KeptIcon {
    /** `ship:` or `fleet:` and its library key. */
    readonly entrant: string;
    readonly facing: number;
    readonly side: string;
    readonly pushAngle: number;
    readonly push: number;
    readonly turn: number;
    readonly aimGuns: boolean;
    readonly aimAngle: number;
    readonly light: string;
    readonly detail: number;
    readonly grid: boolean;
    readonly arrowhead: string;
    readonly names: boolean;
    readonly ring: boolean;
    readonly arcs: string;
    readonly padding: number;
    readonly offsetX: number;
    readonly offsetY: number;
    readonly outline: number;
    readonly outlineColour: string;
    readonly background: string;
    readonly backgroundColour: string;
    readonly backgroundSize: number;
    readonly saturation: number;
    readonly contrast: number;
}

export function keepIcon(store: KeyValueStore, kept: KeptIcon): void {
    try {
        store.setItem(ICON_KEY, JSON.stringify(kept));
    } catch {
        // Storage full or refused: the page starts from its defaults next time.
    }
}

/** What was kept, each part that is missing or of the wrong type taken from `defaults`. */
export function keptIcon(store: KeyValueStore, defaults: KeptIcon): KeptIcon {
    let value: unknown;
    try {
        const raw = store.getItem(ICON_KEY);
        if (raw === null) return defaults;
        value = JSON.parse(raw);
    } catch {
        return defaults;
    }
    if (typeof value !== "object" || value === null) return defaults;
    const read = value as Record<string, unknown>;
    const out: Record<string, unknown> = { ...defaults };
    for (const key of Object.keys(defaults)) {
        const each = read[key];
        if (typeof each === typeof defaults[key as keyof KeptIcon] && (typeof each !== "number" || Number.isFinite(each))) out[key] = each;
    }
    return out as unknown as KeptIcon;
}
