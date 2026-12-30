import type { KeyValueStore } from "~/editor/library";

/** Where the Icon maker keeps how it was left, so a reload comes back to it. */
export const ICON_KEY = "scs2d.icon";

/** Every setting the Icon maker has, as kept: plain values, the light by name. */
export interface KeptIcon {
    /**
     * `ship:` or `fleet:` and its library key; or `file:design` or
     * `file:fleet`, for the one in `embedded`.
     */
    readonly entrant: string;
    /** A design or fleet that is not stock, as its own file has it in JSON: what a settings file carries whole. */
    readonly embedded: string;
    readonly facing: number;
    readonly side: string;
    readonly pushAngle: number;
    readonly push: number;
    readonly turn: number;
    /** Which way each gun points, degrees clockwise from the nose, in the design's turret order; at rest where null. */
    readonly guns: readonly (number | null)[];
    /** How long ago each gun started firing, seconds, in the same order; not firing where null or 0. */
    readonly fired: readonly (number | null)[];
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
    try {
        const raw = store.getItem(ICON_KEY);
        return raw === null ? defaults : iconSettings(JSON.parse(raw), defaults);
    } catch {
        return defaults;
    }
}

/** `text` read as an icon's settings file, as `iconSettings` reads it; null if it is not JSON or holds none of the settings. */
export function parseIconSettings(text: string, defaults: KeptIcon): KeptIcon | null {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        return null;
    }
    // A file with none of the settings in it is some other file, not one asking for every setting's default.
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    const keys = [...Object.keys(defaults), "design", "fleet"];
    if (!keys.some((key) => key in value)) return null;
    return iconSettings(value, defaults);
}

/**
 * `value` as an icon's settings, as kept or as a settings file has them: each
 * part that is missing or of the wrong type taken from `defaults`. A file's
 * `design` or `fleet` is the one it is of.
 */
export function iconSettings(value: unknown, defaults: KeptIcon): KeptIcon {
    if (typeof value !== "object" || value === null) return defaults;
    const read = value as Record<string, unknown>;
    const out: Record<string, unknown> = { ...defaults };
    for (const key of Object.keys(defaults)) {
        const each = read[key];
        const fallback = defaults[key as keyof KeptIcon];
        if (Array.isArray(fallback)) {
            if (Array.isArray(each)) out[key] = each.map((gun) => (typeof gun === "number" && Number.isFinite(gun) ? gun : null));
        } else if (typeof each === typeof fallback && (typeof each !== "number" || Number.isFinite(each))) out[key] = each;
    }
    for (const kind of ["design", "fleet"] as const) {
        if (typeof read[kind] !== "object" || read[kind] === null) continue;
        out["entrant"] = `file:${kind}`;
        out["embedded"] = JSON.stringify(read[kind]);
    }
    return out as unknown as KeptIcon;
}

/**
 * `settings` as a settings file: JSON, one setting a line. What it is of is
 * named where it is stock, and carried whole as `design` or `fleet` where
 * not, as `whole` gives it.
 */
export function iconSettingsFile(settings: KeptIcon, whole: { readonly design: unknown } | { readonly fleet: unknown } | null): string {
    const { embedded: _embedded, ...rest } = settings;
    const file = whole === null ? rest : { ...rest, entrant: "design" in whole ? "file:design" : "file:fleet", ...whole };
    return `${JSON.stringify(file, null, 4)}\n`;
}
