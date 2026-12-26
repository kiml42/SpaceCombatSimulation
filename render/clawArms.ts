import { clawReach, type ModuleSpec } from "../sim/index.js";

/**
 * A claw's arms, as every view draws them: each a chain of tapered links from
 * a shoulder on the rim of its block to a hooked talon ending in a point,
 * lying in a plane through the claw's axis, so all that is worked out here is
 * how far along the axis and how far out from it each joint is. DOM-free, so
 * it is unit-tested.
 */

/** A claw reaching at least these shares of its width has arms of two joints, and of three. */
const TWO_JOINTS = 0.45;
const THREE_JOINTS = 0.9;

/** How many joints each of a claw's arms has, its shoulder included: more the longer they are for its width. */
export function clawJoints(spec: ModuleSpec): 1 | 2 | 3 {
    const share = clawReach(spec) / spec.width;
    return share < TWO_JOINTS ? 1 : share < THREE_JOINTS ? 2 : 3;
}

/**
 * An open arm of one, two and three joints: each joint and then the talon's
 * point, as a share of the reach along and of half the claw's width out.
 */
const OPEN: Readonly<Record<1 | 2 | 3, readonly number[]>> = {
    1: [0, 0.74, 1, 0.42],
    2: [0, 0.7, 0.48, 0.86, 1, 0.36],
    3: [0, 0.68, 0.32, 0.87, 0.68, 0.76, 1, 0.3],
};

const open = new WeakMap<ModuleSpec, readonly number[]>();

/** A claw's arm held open, as `along, out` pairs in metres: along from its block's front, out from its axis; its joints from the shoulder, then its point. */
export function openArm(spec: ModuleSpec): readonly number[] {
    let arm = open.get(spec);
    if (arm === undefined) {
        const reach = clawReach(spec);
        arm = OPEN[clawJoints(spec)].map((share, k) => share * (k % 2 === 0 ? reach : spec.width / 2));
        open.set(spec, arm);
    }
    return arm;
}

/** How thick an arm is at its shoulder either side of its middle, metres: by the claw's width, but never too stout for its reach. */
export function armThickness(spec: ModuleSpec): number {
    return Math.min(0.17 * (spec.width / 2), 0.2 * clawReach(spec));
}

/** How thick a link is at its far end, as a share of its near one. */
const LINK_TAPER = 0.8;
/** A joint's knuckle, as a share of the thickness of the link that starts at it. */
const KNUCKLE = 1.35;
/** How far a talon bows out of the straight from its joint to its point, as a share of that length, and how thick it is there. */
const TALON_BOW = 0.17;
const TALON_AT = 0.5;
const TALON_WAIST = 0.72;

/** One tapered length of an arm: its two ends, `along, out`, and half its thickness at each. */
export type EachLink = (x0: number, r0: number, x1: number, r1: number, thick0: number, thick1: number) => void;

/**
 * Every tapered length of an arm posed as `arm` (`openArm`'s pairs), from the
 * shoulder out: a link between each two joints, and the talon in two, bowed
 * outwards so it hooks back in to its point.
 */
export function armLinks(spec: ModuleSpec, arm: readonly number[] | Float64Array, each: EachLink): void {
    let thick = armThickness(spec);
    const last = arm.length - 4;
    for (let k = 0; k < last; k += 2) {
        each(arm[k]!, arm[k + 1]!, arm[k + 2]!, arm[k + 3]!, thick, thick * LINK_TAPER);
        thick *= LINK_TAPER;
    }
    const x0 = arm[last]!;
    const r0 = arm[last + 1]!;
    const x1 = arm[last + 2]!;
    const r1 = arm[last + 3]!;
    const bowX = x0 + (x1 - x0) * TALON_AT - (r1 - r0) * TALON_BOW;
    const bowR = r0 + (r1 - r0) * TALON_AT + (x1 - x0) * TALON_BOW;
    each(x0, r0, bowX, bowR, thick, thick * TALON_WAIST);
    each(bowX, bowR, x1, r1, thick * TALON_WAIST, 0);
}

/** Every joint of an arm posed as `arm`: where it is, `along, out`, and its knuckle's radius. */
export function armKnuckles(
    spec: ModuleSpec,
    arm: readonly number[] | Float64Array,
    each: (x: number, r: number, radius: number) => void,
): void {
    let thick = armThickness(spec);
    for (let k = 0; k < arm.length - 2; k += 2) {
        each(arm[k]!, arm[k + 1]!, thick * KNUCKLE);
        thick *= LINK_TAPER;
    }
}

/** Where a claw's block ends and its arms start, along its body from its middle, metres. */
export function clawFront(spec: ModuleSpec): number {
    return spec.length / 2 - clawReach(spec);
}
