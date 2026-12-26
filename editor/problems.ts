import type { BlueprintFault, ModuleSpec } from "../sim/index.js";
import { kindName } from "./doctrine.js";

/** A problem with a layout, as the editor says it: in words the editor shows, and the drawn modules it is about. */
export interface Problem {
    readonly text: string;
    readonly modules: readonly number[];
}

/**
 * A fault as the editor says it. A fault names modules by their index in the
 * layout, which the editor never shows, and starts with the ship's name, which
 * a one-ship editor needs no telling; here each module is named by its kind,
 * with where it is when the ship has more than one of that kind.
 */
export function sayFault(fault: BlueprintFault, shipName: string, modules: readonly ModuleSpec[]): Problem {
    let text = fault.message;
    for (const prefix of [`${shipName}: `, `${shipName}, `]) {
        if (text.startsWith(prefix)) {
            text = text.slice(prefix.length);
            break;
        }
    }
    const indices = new Set(fault.modules);
    text = text.replace(/\bmodules? (\d+(?:(?:, | and )\d+)*)/g, (whole, list: string) => {
        const named = list.split(/, | and /).map(Number);
        if (!named.every((i) => indices.has(i) && modules[i] !== undefined)) return whole;
        return listed(named.map((i) => nameOf(modules, i)));
    });
    return { text, modules: fault.modules };
}

/** The module `i` of `modules` in words: its kind, and its position if it is not the only one of its kind. */
function nameOf(modules: readonly ModuleSpec[], i: number): string {
    const spec = modules[i]!;
    const name = `the ${kindName(spec.kind)}`;
    const alone = modules.every((other, k) => k === i || other.kind !== spec.kind);
    // Its position as the selected module's panel gives it, under that name, so the two can be matched.
    return alone ? name : `${name} at position (${metres(spec.x)}, ${metres(spec.y)})`;
}

function metres(value: number): string {
    const rounded = Math.round(value * 10) / 10;
    return `${rounded === 0 ? 0 : rounded}`;
}

function listed(names: readonly string[]): string {
    if (names.length < 2) return names[0] ?? "";
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]!}`;
}
