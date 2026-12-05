import { Rng } from "../sim/index.js";

/**
 * The skirmish enemy as a line with a name: each answer it breeds is the next
 * of that line ("Hesper III", bred from "Hesper II"), so a rival that keeps
 * coming back is one the player remembers. One line a skirmish, named from
 * its first round's seed, which a skirmish never changes.
 */

const NAMES = [
    "Hesper",
    "Aster",
    "Calder",
    "Corvid",
    "Drover",
    "Ember",
    "Fallow",
    "Gannet",
    "Harrow",
    "Juniper",
    "Kestrel",
    "Larch",
    "Merrow",
    "Nadir",
    "Oriel",
    "Pallas",
    "Quill",
    "Rook",
    "Sable",
    "Umber",
    "Vesper",
    "Wren",
    "Yarrow",
    "Zephyr",
    "Cinder",
    "Dunlin",
    "Flint",
    "Gyre",
    "Heron",
    "Ibex",
    "Jasper",
    "Lumen",
    "Nettle",
    "Osprey",
    "Thistle",
    "Varne",
] as const;

/** The name of the line a skirmish whose first round was fought on `seed` is fought against. */
export function lineName(seed: number): string {
    return NAMES[new Rng((seed ^ 0x6c696e65) >>> 0).nextUint32() % NAMES.length]!;
}

/** The line's `version`th enemy, as "Hesper III". */
export function enemyTitle(line: string, version: number): string {
    return `${line} ${roman(version)}`;
}

const NUMERALS: readonly [number, string][] = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
];

/** `n` in Roman numerals, or as digits where it has none. */
export function roman(n: number): string {
    if (!Number.isInteger(n) || n < 1 || n > 3999) return String(n);
    let out = "";
    for (const [value, numeral] of NUMERALS) {
        while (n >= value) {
            out += numeral;
            n -= value;
        }
    }
    return out;
}
