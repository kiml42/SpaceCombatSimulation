import { ALL_PARTS, CLOSE_UP_SCALES, type Arcs, type MotionParts } from "../render/canvas2d.js";
import { PATHS, type Paths } from "../render/planning.js";

/**
 * How a page shows a battle, kept between visits: which arcs are drawn (`A`),
 * whether shots are in their side's colours (`C`), whether each side's ships
 * are shown down the edges (`T`), what picked ships' paths are drawn against (`V`), which parts of what a selected ship asks
 * for are drawn apart, and the speed, set or Auto.
 *
 * Per page, since their defaults differ. Kept in the browser only, and read
 * and written inside a try, since storage can be missing or refused: a page
 * that cannot remember simply starts from its defaults.
 */
export interface ViewSettings {
    arcs: Arcs;
    teamShots: boolean;
    strips: boolean;
    /** Against their targets where left out. */
    paths?: Paths;
    /** All of them where left out. */
    parts?: MotionParts;
    /** The speed chosen by hand, which Auto leaves alone for when it is switched off. */
    speed: number;
    /** Whether Auto picks the speed (`autoSpeed.ts`); false where left out. */
    auto?: boolean;
    /** Whether big blasts on the selected ship shake the view (`render/drama.ts`); true where left out. */
    drama?: boolean;
    /** How big close-ups are, one of `CLOSE_UP_SCALES`; 1 where left out. */
    closeUps?: number;
}

const ARCS: readonly Arcs[] = ["none", "firing", "trigger", "threat"];

export function loadView(page: string, defaults: ViewSettings): ViewSettings {
    try {
        return parseView(window.localStorage.getItem(viewKey(page)), defaults);
    } catch {
        return { ...defaults };
    }
}

/** Settings as kept, each one that is missing or unreadable taken from `defaults`. */
export function parseView(raw: string | null, defaults: ViewSettings): ViewSettings {
    if (raw === null) return { ...defaults };
    let kept: Partial<Record<keyof ViewSettings, unknown>>;
    try {
        kept = JSON.parse(raw) as Partial<Record<keyof ViewSettings, unknown>>;
    } catch {
        return { ...defaults };
    }
    if (typeof kept !== "object" || kept === null) return { ...defaults };
    return {
        arcs: ARCS.includes(kept.arcs as Arcs) ? (kept.arcs as Arcs) : defaults.arcs,
        teamShots: typeof kept.teamShots === "boolean" ? kept.teamShots : defaults.teamShots,
        strips: typeof kept.strips === "boolean" ? kept.strips : defaults.strips,
        paths: PATHS.includes(kept.paths as Paths) ? (kept.paths as Paths) : (defaults.paths ?? "target"),
        parts: partsOf(kept.parts, defaults.parts ?? ALL_PARTS),
        speed: typeof kept.speed === "number" && kept.speed > 0 ? kept.speed : defaults.speed,
        auto: typeof kept.auto === "boolean" ? kept.auto : (defaults.auto ?? false),
        drama: typeof kept.drama === "boolean" ? kept.drama : (defaults.drama ?? true),
        closeUps: (CLOSE_UP_SCALES as readonly unknown[]).includes(kept.closeUps) ? (kept.closeUps as number) : (defaults.closeUps ?? 1),
    };
}

/** Each part as kept, where it was kept as true or false, and otherwise as in `defaults`. */
function partsOf(kept: unknown, defaults: MotionParts): MotionParts {
    const parts = typeof kept === "object" && kept !== null ? (kept as Partial<Record<keyof MotionParts, unknown>>) : {};
    const flag = (key: keyof MotionParts): boolean => (typeof parts[key] === "boolean" ? (parts[key] as boolean) : defaults[key]);
    return { clear: flag("clear"), hold: flag("hold"), evade: flag("evade") };
}

export function saveView(page: string, settings: ViewSettings): void {
    try {
        window.localStorage.setItem(viewKey(page), JSON.stringify(settings));
    } catch {
        // Not remembered, which costs a visit its settings and nothing else.
    }
}

/** Where a page's settings are kept, under the name of the page that first kept them. */
export function viewKey(page: string): string {
    return `scs2d.view.${page}`;
}
