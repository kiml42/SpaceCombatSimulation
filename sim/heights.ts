import type { ShipDesign } from "./blueprint.js";
import { isDomed } from "./shape.js";
import { BOTH_LAYERS, OWN_LAYERS, WEAPONS_LAYER } from "./hull.js";
import { max, min } from "./math.js";
import { DECK_HEIGHT } from "./modules.js";

/**
 * How high things are, metres from the plane between the deck and what flies
 * over it: what the 3D view draws them at, and, with `HEIGHTS.on`, what a shot
 * meets them at.
 *
 * **`HEIGHTS.on` is an experiment**: whether shots that climb and fall make a
 * battle easier to follow than the two layers do (DESIGN.md §3). With it on, a
 * round or a beam is aimed at the height of what it is fired at, strays up and
 * down as it does to either side, and meets only what it passes through. What
 * collides, what flames burn and where ships fly are still told by the layers.
 * It is for a whole page, set before a battle is built and not while one runs.
 */
export const HEIGHTS = { on: false };

/** The middle of a thin hull, whose top is the deck. */
export const HULL_HEIGHT = -DECK_HEIGHT / 2;
/** The middle of a fighter in flight, and a turret's barrels. */
export const FIGHTER_HEIGHT = DECK_HEIGHT / 2;
export const DECK_TOP = 0;
/** The least a thick module is deep: through both layers. */
const THICK_LEAST = 2 * DECK_HEIGHT;

/** Whether module `m` is part of a fighter: any of a fighter's own, or a landed fighter's in a carrier's structure (`fighterPieces`). */
export function isFighterModule(design: ShipDesign, m: number): boolean {
    if (design.fighter) return true;
    const fighters = design.fighterPieces;
    return fighters !== undefined && fighters.includes(design.pieces?.[m] ?? 0);
}

/** Whether module `i` stands through both layers. A turret's is hull, and a fighter's flies in the weapons layer alone. */
export function standsThrough(design: ShipDesign, i: number): boolean {
    const m = design.modules[i]!;
    return m.weaponsLayer && !isDomed(m.spec.kind) && !isFighterModule(design, i);
}

/** How deep module `i` is. */
export function moduleDepth(design: ShipDesign, i: number): number {
    const m = design.modules[i]!;
    const depth = m.stats.thickness;
    if (m.spec.kind === "rock" || m.spec.kind === "kernel") return depth;
    return standsThrough(design, i) ? max(depth, THICK_LEAST) : min(depth, DECK_HEIGHT);
}

/** How high module `i`'s middle is in its ship's frame: in its layer, or a fighter's piece parked aboard sitting on the deck. */
export function moduleMiddle(design: ShipDesign, i: number): number {
    const kind = design.modules[i]!.spec.kind;
    if (kind === "rock" || kind === "kernel" || design.fighter) return 0;
    if (isFighterModule(design, i)) return DECK_TOP + moduleDepth(design, i) / 2;
    return standsThrough(design, i) ? 0 : HULL_HEIGHT;
}

/** How high what is in `layers` is: in its layer, or between them in both. */
export function layerHeight(layers: number): number {
    if (layers === BOTH_LAYERS) return 0;
    return layers === WEAPONS_LAYER ? FIGHTER_HEIGHT : HULL_HEIGHT;
}

/** How high a ship whose modules are all in `bodyLayers` flies: a fighter over the deck, or down at a hull's height to ram. */
export function shipHeight(bodyLayers: number): number {
    if (bodyLayers === OWN_LAYERS) return 0;
    return bodyLayers === WEAPONS_LAYER ? FIGHTER_HEIGHT : HULL_HEIGHT;
}

/** Each design's modules' bottoms and tops, in its ship's frame. */
const spans = new WeakMap<ShipDesign, Float64Array>();

/** Each module's bottom and top, in turn, in its ship's frame. A turret's is the block it stands on. */
export function moduleSpans(design: ShipDesign): Float64Array {
    let made = spans.get(design);
    if (made === undefined) {
        made = new Float64Array(2 * design.modules.length);
        for (let i = 0; i < design.modules.length; i++) {
            const middle = moduleMiddle(design, i);
            const half = moduleDepth(design, i) / 2;
            made[2 * i] = middle - half;
            made[2 * i + 1] = middle + half;
        }
        spans.set(design, made);
    }
    return made;
}

/** How high what module `i` fires leaves it, on a ship at `lift`. */
export function muzzleHeight(design: ShipDesign, i: number, lift: number): number {
    if (design.fighter) return lift;
    return isDomed(design.modules[i]!.spec.kind) ? FIGHTER_HEIGHT : moduleMiddle(design, i);
}

/** How high to aim to hit module `i` of a ship at `lift`: a turret at its dome, which stands clear of the hull round it. With no module, where the most of it is. */
export function aimHeight(design: ShipDesign, i: number, lift: number): number {
    if (design.fighter) return lift;
    if (i < 0) return HULL_HEIGHT;
    return isDomed(design.modules[i]!.spec.kind) ? FIGHTER_HEIGHT : moduleMiddle(design, i);
}

/** The steepest module `i` can fire down, metres a metre: a turret clears its own deck's far edge. */
export function steepestDown(design: ShipDesign, i: number): number {
    return isDomed(design.modules[i]!.spec.kind) ? -FIGHTER_HEIGHT / (2 * design.radius) : -1;
}
