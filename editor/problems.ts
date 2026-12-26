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
 * a one-ship editor needs no telling; here each module is named by its kind:
 * "the turret" where the ship has one, "an engine" where it has several. Where
 * they are is the drawing's to show, not a figure for the player to read.
 */
export function sayFault(fault: BlueprintFault, shipName: string, modules: readonly ModuleSpec[]): Problem {
    let text = fault.message;
    for (const prefix of [`${shipName}: `, `${shipName}, `]) {
        if (text.startsWith(prefix)) {
            text = text.slice(prefix.length);
            break;
        }
    }
    // Only the reference a fault opens with: what follows may quote another layout's
    // fault, a pad's or a slipway's craft, whose module numbers are not this ship's.
    const indices = new Set(fault.modules);
    text = text.replace(/^modules? (\d+(?:(?:, | and )\d+)*)/, (whole, list: string) => {
        const named = list.split(/, | and /).map(Number);
        if (!named.every((i) => indices.has(i) && modules[i] !== undefined)) return whole;
        return listed(namesOf(modules, named));
    });
    return { text, modules: fault.modules };
}

/**
 * The modules `named` of `modules` in words, by kind: "the" one the ship has
 * only one of, "a" or "an" one of several, and "another" a second of those.
 */
function namesOf(modules: readonly ModuleSpec[], named: readonly number[]): string[] {
    const said = new Set<string>();
    return named.map((i) => {
        const kind = kindName(modules[i]!.kind);
        const alone = modules.every((other, k) => k === i || other.kind !== modules[i]!.kind);
        if (alone) return `the ${kind}`;
        const again = said.has(kind);
        said.add(kind);
        return again ? `another ${kind}` : `${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}`;
    });
}

function listed(names: readonly string[]): string {
    if (names.length < 2) return names[0] ?? "";
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]!}`;
}
