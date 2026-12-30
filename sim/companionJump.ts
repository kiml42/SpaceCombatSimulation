import type { Bodies } from "./bodies.js";
import type { ShipDesign } from "./blueprint.js";
import {
    COMPANION_LEGS,
    Foot,
    footRest,
    HAND,
    hipOf,
    KEEPS_IN,
    keepWithin,
    legPlace,
    legSide,
    nearestHull,
    reframe,
    REST,
    STANDING_HEIGHT,
    turned,
    type CompanionBody,
} from "./companionBody.js";
import { cos, length, max, min, sin } from "./math.js";
import type { Leaper } from "./shipLeap.js";
import type { Ships } from "./ships.js";

/**
 * The companion in open space: holding on with its back feet until it is at
 * full stretch, turning slowly with its legs paddling, reaching for the hull
 * it comes to, and, if it misses, scrabbling for it, then curling up until
 * somebody comes. Where it goes is `shipLeap.ts`'s; this is what it does with
 * its legs on the way.
 */

/** How long after it springs each pair of legs lets go, from the hands back, s: once the last has, it is turning freely. */
const LETS_GO = [0.11, 0.19, 0.25, 0.29];
export const FREE_AFTER = 0.29;
/** Where each pair reaches in flight, as shares of its length ahead of its middle and aside: spread out all round it, its hands foremost. */
const FLIES_AHEAD = [0.85, 0.4, -0.25, -0.8];
const FLIES_ASIDE = [0.68, 1, 1.02, 0.78];
/** A leg's length, near enough, for those, m, and how far each paddles, m, and how fast, rad/s. */
const LEG = 1.16;
const PADDLES = 0.2;
const PADDLING = 6;
/** How far below where its middle stands its feet are as it flies, m. */
const FLIES_BELOW = 0.2;
/** How near a hull it opens its legs to it, m, and by when it has. */
const REACHES_FROM = 1.7;
const REACHES_BY = 0.6;
/** How far out to its own side each foot is still as it reaches, as a share of how far out it flies. */
const KEEPS_OUT = 0.65;
/** Missing: how long it scrabbles, s, how wildly, and how long it takes to curl up after. */
const SCRABBLES_FOR = 3;
const SCRABBLES = 0.38;
const SCRABBLING = 15;
const CURLING = 1;
/** How far out from its hip each foot is curled up, and how far below its middle, m: near enough under it that its knees stick out all round. */
const CURLED_OUT = 0.2;
const CURLED_BELOW = 0.5;
/** How near its ship must be for it to start to uncurl, m, and to be reaching out for it. */
const NOTICES = 9;
const STRETCHES_OUT = 5;

/** Scratch: where feet were planted, before their frame changes. */
const PLANTED = new Float64Array(2 * COMPANION_LEGS);

/** One step in open space. */
export function fly(ships: Ships, bodies: Bodies, leaper: Leaper, body: CompanionBody, dt: number): void {
    const { feet, doing, steps } = body;
    body.winding = 0;
    body.springs = 0;
    body.edging = false;
    if (body.frame !== -1) {
        // Just off: whatever feet are down hold on, where they are on the hull it is leaving.
        for (let k = 0; k < COMPANION_LEGS; k++) {
            PLANTED[2 * k] = feet[3 * k]!;
            PLANTED[2 * k + 1] = feet[3 * k + 1]!;
        }
        reframe(bodies, body, -1, null);
        for (let k = 0; k < COMPANION_LEGS; k++) {
            doing[k] = doing[k] === Foot.Planted && leaper.leaving >= 0 ? Foot.Holding : Foot.Up;
            steps[5 * k] = PLANTED[2 * k]!;
            steps[5 * k + 1] = PLANTED[2 * k + 1]!;
        }
    }
    if (Number.isNaN(body.x)) {
        // In flight from before it had a body, so there is nowhere for it to have been.
        body.x = leaper.x;
        body.y = leaper.y;
        body.heading = leaper.angle;
        for (let k = 0; k < COMPANION_LEGS; k++) {
            footRest(k, body.x, body.y, body.heading, 0);
            doing[k] = Foot.Up;
            feet[3 * k] = REST.x;
            feet[3 * k + 1] = REST.y;
        }
    }
    const dx = leaper.x - body.x;
    const dy = leaper.y - body.y;
    // Its legs are carried along and round with it.
    const c = cos(leaper.angle - body.heading);
    const s = sin(leaper.angle - body.heading);
    for (let k = 0; k < COMPANION_LEGS; k++) {
        const fx = feet[3 * k]! - body.x;
        const fy = feet[3 * k + 1]! - body.y;
        feet[3 * k] = body.x + dx + fx * c - fy * s;
        feet[3 * k + 1] = body.y + dy + fx * s + fy * c;
    }
    body.x = leaper.x;
    body.y = leaper.y;
    body.heading = leaper.angle;
    body.height += (STANDING_HEIGHT - body.height) * min(1, 6 * dt);

    const left = hullOf(ships, bodies, leaper.leaving);
    const to = hullOf(ships, bodies, leaper.adrift ? leaper.home : leaper.goal);
    const design = to < 0 ? null : ships.hullDesign[to]!;
    // How far off what it is coming to is, and how far it has opened its legs to it.
    let reaching = 0;
    let far = Infinity;
    if (design !== null) {
        nearestTo(bodies, to, design, body.x, body.y);
        far = length(REST.x - body.x, REST.y - body.y);
        reaching = max(0, min(1, (REACHES_FROM - far) / (REACHES_FROM - REACHES_BY)));
    }
    const toX = REST.x - body.x;
    const toY = REST.y - body.y;
    const t = leaper.aloft;
    // Done scrabbling, it goes still, curling up unless its ship is near.
    const still = leaper.adrift ? min(1, max(0, (leaper.lost - SCRABBLES_FOR) / CURLING)) : 0;
    const curled = still * min(1, max(0, (far - STRETCHES_OUT) / (NOTICES - STRETCHES_OUT)));
    const scrabbling = leaper.adrift && leaper.lost < SCRABBLES_FOR;
    // Out towards a ship come to fetch it, once it has seen it.
    const out = leaper.adrift && !scrabbling && far < NOTICES ? (1 - curled) * 0.4 : 0;
    const wide = leaper.adrift ? SCRABBLES * (1 - still) : PADDLES;
    const fast = leaper.adrift ? SCRABBLING : PADDLING;
    const near = 1 - 1 / (1 + (scrabbling || reaching > 0 ? 22 : 11) * dt);
    for (let k = 0; k < COMPANION_LEGS; k++) {
        const place = legPlace(k);
        if (doing[k] === Foot.Holding) {
            if (left >= 0 && t < LETS_GO[place]!) {
                const hc = cos(bodies.angle[left]!);
                const hs = sin(bodies.angle[left]!);
                const hx = steps[5 * k]!;
                const hy = steps[5 * k + 1]!;
                feet[3 * k] = bodies.x[left]! + hx * hc - hy * hs;
                feet[3 * k + 1] = bodies.y[left]! + hx * hs + hy * hc;
                feet[3 * k + 2] = 0;
                continue;
            }
            doing[k] = Foot.Up;
        }
        const long = LEG * (place === 0 ? HAND : 1);
        const beat = fast * t + 2.1 * k;
        let ahead = FLIES_AHEAD[place]! * long + 0.12;
        let aside = legSide(k) * FLIES_ASIDE[place]! * long;
        let z = STANDING_HEIGHT - FLIES_BELOW + 0.18 * (1 - still) * sin(1.15 * beat);
        if (leaper.adrift) {
            // Nothing to fly towards: all round it, drawn in as it curls up.
            footRest(k, 0, 0, 0, 0);
            ahead = REST.x;
            aside = REST.y;
            hipOf(k, 0, 0, 0);
            const outX = ahead - REST.x;
            const outY = aside - REST.y;
            const share = CURLED_OUT / length(outX, outY);
            ahead += (REST.x + outX * share - ahead) * curled;
            aside += (REST.y + outY * share - aside) * curled;
            z += (STANDING_HEIGHT - CURLED_BELOW - z) * curled;
        }
        turned(body.x, body.y, body.heading, ahead + wide * sin(beat), aside + wide * cos(1.13 * beat));
        let x = REST.x + out * (toX / max(far, 1e-6));
        let y = REST.y + out * (toY / max(far, 1e-6));
        if (reaching > 0 && design !== null) {
            // For the hull nearest where the foot would rest, paddling less the nearer it is.
            footRest(k, body.x + 0.5 * toX, body.y + 0.5 * toY, body.heading, 0);
            nearestTo(bodies, to, design, REST.x, REST.y);
            x += (REST.x - x) * reaching;
            y += (REST.y - y) * reaching;
            z += (0.08 - z) * reaching;
        }
        REST.x = x;
        REST.y = y;
        // Out to its own side still, however far round the hull is: not under its body.
        keepWithin(k, body.x, body.y, body.heading, 0, KEEPS_IN, reaching > 0 ? KEEPS_OUT * FLIES_ASIDE[place]! * long : 0);
        x = REST.x;
        y = REST.y;
        feet[3 * k] = feet[3 * k]! + (x - feet[3 * k]!) * near;
        feet[3 * k + 1] = feet[3 * k + 1]! + (y - feet[3 * k + 1]!) * near;
        feet[3 * k + 2] = feet[3 * k + 2]! + (z - feet[3 * k + 2]!) * near;
    }
}

function hullOf(ships: Ships, bodies: Bodies, i: number): number {
    const b = i >= 0 && ships.alive[i] === 1 ? bodies.indexOf(ships.bodyIds[i]!) : -1;
    return b >= 0 && ships.hullDesign[b] != null ? b : -1;
}

/** The nearest place to hold on to (`hullAt`) on body `b`, of `design`, to world point (`x`, `y`), into `REST`, in the world's frame. */
export function nearestTo(bodies: Bodies, b: number, design: ShipDesign, x: number, y: number): void {
    const c = cos(bodies.angle[b]!);
    const s = sin(bodies.angle[b]!);
    const wx = x - bodies.x[b]!;
    const wy = y - bodies.y[b]!;
    const hx = wx * c + wy * s;
    const hy = wy * c - wx * s;
    nearestHull(design, hx, hy);
    const bestX = REST.x;
    const bestY = REST.y;
    REST.x = bodies.x[b]! + bestX * c - bestY * s;
    REST.y = bodies.y[b]! + bestX * s + bestY * c;
}
