import { doctrineNumberLabel } from "~/editor/doctrine";
import { KIND_NAMES } from "~/skirmish/techTree";

/**
 * What a mutation did, as a player reads it: a short phrase an edit, naming a
 * module by its kind and the shared part it is in rather than by its place in
 * the file. The edits themselves, written by `evolution/mutate.ts` and
 * `evolution/fleetMutate.ts`, stay the full detail, for the tooltip.
 */

/** A module or part kind's name, lower case; the shared part's own name for one that is not a kind. */
function kindName(kind: string): string {
    if (kind === "structure") return "armour";
    const name = (KIND_NAMES as Readonly<Record<string, string>>)[kind];
    return name === undefined ? kind : name.toLowerCase();
}

/** `a` or `an` before a word, by its first letter. */
function a(word: string): string {
    return `${/^[aeiou]/i.test(word) ? "an" : "a"} ${word}`;
}

/** Armour is a mass noun: "armour moved", not "an armour moved". */
function one(kind: string): string {
    const name = kindName(kind);
    return kind === "structure" ? name : a(name);
}

/** Which way a number went. */
function moved(was: string, now: string): "raised" | "lowered" | "set" | "reset" {
    if (now === "default") return "reset";
    if (was === "default") return "set";
    return Number(now) > Number(was) ? "raised" : "lowered";
}

/** A number's name in a site edit, its values and units stripped, as a player reads it. */
const FIELD_NAMES: Readonly<Record<string, string>> = {
    barrel: "barrel length",
    "starts full": "starting fill",
    "robots to a berth while moored": "robots a berth",
};

/** Which numbers a change drifted, if that is all it did: a doctrine's, or a module's build. */
type Drift = "doctrine" | "module";

/** One change in words, and whether it was a number drifting, which a sentence counts rather than lists once there are many. */
interface Phrase {
    readonly text: string;
    readonly drift?: Drift;
}

/** Up to this many drifted numbers of a design are each said; more are counted. */
const NAMED_DRIFTS = 3;

/** One number changed on a module: `barrels 2 → 3`, `30% turning gear → 40%`, `proximityWeight 1 → 2`. */
function numberChange(owner: string, rest: string): Phrase | null {
    const arrow = rest.indexOf(" → ");
    if (arrow < 0) return null;
    const left = rest.slice(0, arrow);
    const right = rest.slice(arrow + 3);
    const was = /(-?\d+(?:\.\d+)?|default)/.exec(left)?.[1];
    const now = /^(-?\d+(?:\.\d+)?|default)/.exec(right)?.[1];
    if (was === undefined || now === undefined) return null;
    const words = left
        .replace(/-?\d+(?:\.\d+)?(%|°| mm| s| m\/s)?/g, "")
        .replace(/\bdefault\b/g, "")
        .replace(/\s+/g, " ")
        .trim();
    // A word is a doctrine field where a mount's own targeting moved.
    const doctrine = /^[a-z]+[A-Z]/.test(words);
    const field = FIELD_NAMES[words] ?? (doctrine ? doctrineNumberLabel(words) : words);
    const drift: Drift = doctrine ? "doctrine" : "module";
    if (/^keeps /.test(words)) return { text: `${owner} keeps ${Number(now) > Number(was) ? "more" : "fewer"} ${words.slice(6)}`, drift };
    // "of" rather than a possessive, which would land on the part's name: "an engine in Side's nozzle".
    return { text: owner.includes(" in ") ? `${field} of ${owner} ${moved(was, now)}` : `${owner}'s ${field} ${moved(was, now)}`, drift };
}

/** An edit made at one placement, `label[i] kind: rest`, in words; null where it is not one. */
function siteChange(label: string, kind: string, rest: string): Phrase {
    const text = siteText(label, kind, rest);
    return typeof text === "string" ? { text } : text;
}

function siteText(label: string, kind: string, rest: string): string | Phrase {
    const where = label === "layout" ? "" : ` in ${label}`;
    const it = `${one(kind)}${where}`;
    const part = kindName(kind);
    let m: RegExpExecArray | null;
    if (/^slid /.test(rest)) return `${it} moved`;
    if ((m = /^reseated on an? (\w+)/.exec(rest))) return `${it} moved onto ${one(m[1]!)}`;
    if (/^a quarter turn/.test(rest)) return `${it} turned`;
    if ((m = /^(length|width) (-?[\d.]+) → (-?[\d.]+)/.exec(rest))) {
        const longer = Number(m[3]) > Number(m[2]);
        return `${it} ${m[1] === "length" ? (longer ? "lengthened" : "shortened") : longer ? "widened" : "narrowed"}`;
    }
    if (/^seam with /.test(rest)) return `${it} reshaped`;
    if (/^cut the .* corner off/.test(rest)) return `${it} cut to a wedge`;
    if (rest === "removed") return `${it} removed`;
    if (rest === "split in two") return `${it} split in two`;
    if ((m = /^copied onto the \w+ face of an? (\w+)/.exec(rest))) return `${it} copied onto ${one(m[1]!)}`;
    if (/^copied onto /.test(rest)) return `${it} copied`;
    if ((m = /^an? (\w+) added as a thruster/.exec(rest))) return `${one(m[1]!)} added as a thruster${where}`;
    if ((m = /^an? (\w+) added/.exec(rest))) return `${one(m[1]!)} added${where}`;
    if ((m = /^made a part of its own, (.+)$/.exec(rest))) return `${it} made into the shared part ${m[1]}`;
    if ((m = /^taken into (.+)$/.exec(rest))) return `${it} taken into ${m[1]}`;
    if (/^dissolved into /.test(rest)) return `${part} broken up${where}`;
    if (rest === "a reflected instance placed") return `a reflected copy of ${part} placed${where}`;
    if (rest === "another instance placed") return `another copy of ${part} placed${where}`;
    if (rest === "an instance dropped") return `a copy of ${part} dropped${where}`;
    if (rest === "now mirrored" || rest === "no longer mirrored") return `${part}${where} ${rest}`;
    if ((m = /^repeat (\d+) → (\d+)/.exec(rest))) return `${Number(m[2]) > Number(m[1]) ? "more" : "fewer"} of ${part} in a row${where}`;
    if (/^[xy] [+-]?[\d.]+$/.test(rest)) return `${part}${where} moved`;
    if (/^landing gear /.test(rest)) return `${it}'s ${rest}`;
    // A switch thrown, which already reads as a phrase: "made thick", "now main", "given a magnetic nozzle".
    if (/^(made|given|lost|now|no longer|charges|kept|builds|lays|shells|solid)\b/.test(rest))
        return `${it} ${rest.replace(/ -?[\d.]+°$/, "")}`;
    return numberChange(it, rest) ?? `${it}: ${rest}`;
}

/** One edit to a ship, in words; null for one that is not a ship's. */
function shipChange(edit: string): Phrase | null {
    let m: RegExpExecArray | null;
    if ((m = /^doctrine\.\w+\.(\w+) (-?[\d.]+) → (-?[\d.]+)$/.exec(edit))) {
        return { text: `${doctrineNumberLabel(m[1]!)} ${moved(m[2]!, m[3]!)}`, drift: "doctrine" };
    }
    const text = shipText(edit);
    return text === null ? null : typeof text === "string" ? { text } : text;
}

function shipText(edit: string): string | Phrase | null {
    let m: RegExpExecArray | null;
    if ((m = /^whole ship scaled by ([\d.]+)$/.exec(edit))) return Number(m[1]) > 1 ? "made bigger" : "made smaller";
    if ((m = /^assembly (.+) scaled by ([\d.]+)$/.exec(edit))) return `${m[1]} made ${Number(m[2]) > 1 ? "bigger" : "smaller"}`;
    if ((m = /^fighter: (now|no longer)$/.exec(edit))) return `${m[1]} a fighter`;
    if ((m = /^([^:[]+)\[\d+\]: (\w+) refitted as (\w+)$/.exec(edit))) {
        const where = m[1] === "layout" ? "" : ` in ${m[1]}`;
        return `${one(m[2]!)}${where} refitted as ${one(m[3]!)}`;
    }
    if ((m = /^([^:[]+)\[\d+\] ([^:]+?): (.+)$/.exec(edit))) return siteChange(m[1]!, m[2]!, m[3]!);
    return null;
}

/** One edit to a fleet's layout, its distances and angles left to the tooltip. */
function fleetChange(edit: string): string {
    let m: RegExpExecArray | null;
    if ((m = /^(.+?)( moved [\d.]+ m)?( and)?( turned -?\d+°)?$/.exec(edit)) && (m[2] !== undefined || m[4] !== undefined)) {
        return `${m[1]} ${m[2] !== undefined ? "moved" : ""}${m[2] !== undefined && m[4] !== undefined ? " and " : ""}${m[4] !== undefined ? "turned" : ""}`;
    }
    if ((m = /^fleet (spread out|drawn in) by [\d.]+$/.exec(edit))) return `fleet ${m[1]}`;
    if ((m = /^(.+) scaled by ([\d.]+)$/.exec(edit))) return `${m[1]} made ${Number(m[2]) > 1 ? "bigger" : "smaller"}`;
    return edit.replace(/, -?[\d.]+ m off$/, "");
}

/** An edit in words, and the design a fleet's edit is to, if any. */
function phrase(edit: string): Phrase & { readonly design: string | null } {
    const own = shipChange(edit);
    if (own !== null) return { design: null, ...own };
    // A fleet's design, or a carrier's craft, writes its ship's edits after its own name.
    for (let at = edit.indexOf(": "); at > 0; at = edit.indexOf(": ", at + 1)) {
        const change = shipChange(edit.slice(at + 2));
        if (change !== null) return { design: edit.slice(0, at), ...change };
    }
    return { design: null, text: fleetChange(edit) };
}

/** How many numbers drifted, as a phrase: "40 doctrine numbers and 12 module numbers drifted". */
function drifted(doctrine: number, module: number): string {
    const count = (n: number, of: string): string => `${n} ${of} number${n === 1 ? "" : "s"}`;
    const parts = [doctrine > 0 ? count(doctrine, "doctrine") : "", module > 0 ? count(module, "module") : ""].filter(Boolean);
    return `${parts.join(" and ")} drifted`;
}

/**
 * What the edits that made a design did, in a sentence: one phrase an edit,
 * the same phrase said once with how often, and in a fleet each design named
 * before what was done to it. A design whose numbers drifted by more than a
 * few has them counted, after what else was done to it, rather than listed.
 */
export function changedSentence(edits: readonly string[]): string {
    const phrases = edits.map(phrase);
    const drifts = new Map<string | null, { doctrine: number; module: number }>();
    for (const next of phrases) {
        if (next.drift === undefined) continue;
        const held = drifts.get(next.design) ?? { doctrine: 0, module: 0 };
        held[next.drift]++;
        drifts.set(next.design, held);
    }
    const counted = (design: string | null): boolean => {
        const held = drifts.get(design);
        return held !== undefined && held.doctrine + held.module > NAMED_DRIFTS;
    };
    const out: { design: string | null; text: string; count: number }[] = [];
    const add = (design: string | null, text: string): void => {
        const same = out.find((held) => held.design === design && held.text === text);
        if (same !== undefined) same.count++;
        else out.push({ design, text, count: 1 });
    };
    for (let i = 0; i < phrases.length; i++) {
        const next = phrases[i]!;
        if (next.drift === undefined || !counted(next.design)) add(next.design, next.text);
        // Counted after the design's last edit, so what else was done to it reads first.
        if (counted(next.design) && !phrases.slice(i + 1).some((later) => later.design === next.design)) {
            const held = drifts.get(next.design)!;
            add(next.design, drifted(held.doctrine, held.module));
        }
    }
    let design: string | null = null;
    return out
        .map((held) => {
            const text = held.count > 1 ? `${held.text} (×${held.count})` : held.text;
            const named = held.design !== null && held.design !== design ? `${held.design}: ${text}` : text;
            design = held.design;
            return named;
        })
        .join("; ");
}
