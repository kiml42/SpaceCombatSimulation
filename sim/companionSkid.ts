import type { Bodies } from "./bodies.js";
import type { ShipDesign } from "./blueprint.js";
import {
    blockAt,
    COMPANION_LEGS,
    Foot,
    footing,
    footRest,
    HAND,
    HIP_AHEAD,
    HIP_APART,
    HIP_ASIDE,
    HIP_BELOW,
    KEEPS_IN,
    keepWithin,
    hullAt,
    LEG_LOWER,
    LEG_UPPER,
    legPlace,
    legSide,
    reachFor,
    REACHES_AT,
    reframe,
    REST,
    scrape,
    SKID_STRIDE,
    tangled,
    turned,
    type CompanionBody,
} from "./companionBody.js";
import { nearestTo } from "./companionJump.js";
import type { Damage } from "./damage.js";
import { abs, cos, length, max, min, sin, sqrt } from "./math.js";
import type { Rng } from "./rng.js";
import type { Leaper } from "./shipLeap.js";

/**
 * The companion coming in to land: it meets the hull as fast as it leapt and
 * slides on over it, still turning, grabbing for a hold. Each foot takes its
 * own chances. It may glance off; it may scrape along behind, slowing it, and
 * lose contact; or it may get a hold, which goes taut as the body slides on,
 * and then stops it or is torn loose. None is picked to be the one that
 * holds. Running out of hull it clings harder, and it always stops.
 */

/** What each foot has in `CompanionBody.skid`: how long it has been at what it is doing, how long that lasts, how hard it drags or holds, how long it is caught for, when it next goes down, how long since its last mark, and the energy it has scraped off since, J. */
const enum Skid {
    At = 0,
    For = 1,
    Hard = 2,
    Caught = 3,
    Next = 4,
    Marked = 5,
    Worked = 6,
}

/** The chances: that a foot going down glances off, and that one scraping gets a hold when it is done rather than losing contact. */
const GLANCES = 0.22;
const HOLDS = 0.5;
const HOLDS_AT_EDGE = 0.95;
/** How long a foot scrapes for, s, at the least and how much longer it may; and at the edge. */
const SCRAPES = 0.4;
const SCRAPES_ON = 0.75;
const SCRAPES_AT_EDGE = 0.08;
/** How long a foot that has let go is thrown about before it goes down again, s, at the least and how much longer it may be. */
const LOOSE = 0.3;
const LOOSE_ON = 0.4;
/** How much a scraping foot slows it, m/s each second, trailing slack and on a leg out straight; and how much more while it is caught on something. */
const DRAGS_SLACK = 0.13;
const DRAGS_TAUT = 0.27;
const CAUGHT = 1.7;
/** How often a second a scraping foot catches, and for how long, s, at the least and how much longer. */
const CATCHES = 2.6;
const CATCHES_FOR = 0.05;
/** The change of speed a hold stands before it is torn loose, m/s, at the least and how much more it may; how much of that it takes off as it goes; and how much more it stands at the edge. */
const GRIPS = 0.6;
const GRIPS_ON = 1.5;
const TEARS = 0.8;
const GRIPS_AT_EDGE = 2.2;
/** How much of what a hold stops comes back as a recoil. */
const RECOIL = 0.18;
/**
 * How far behind its middle its weight is, m: in its abdomen, so a pull on
 * any leg swings it round to trail behind that leg, facing back the way it
 * came. And how readily it turns, rad/s for each m/s of pull at a metre.
 */
export const WEIGHT_BEHIND = 0.4;
const TWISTS = 5;
/** How far out from that its turning counts towards how fast it is going, m. */
const SWINGS = 0.45;
/** How fast a leg with hold and the hull under it take its swinging off it, a share a second. */
const SETTLES = 0.7;
/** Slower than this it is over, m/s: pulled up by a hold, or as soon as it has one. */
const STOPS_HELD = 0.35;
const STOPS = 0.3;
/** How far ahead it feels for the edge, m, and how far off the hull it is before some foot must hold. */
const FEELS_FOR = 0.7;
const OVERHANGS = 0.5;
/** How high its middle is as it slides, m. */
const SLIDING_HEIGHT = 0.72;
/** How near straight a leg goes. */
const TAUT = 0.985;
/** What a foot that glances off strikes with, kg. */
const FOOT_KG = 4;
/** How often a scraping foot leaves a mark, s. */
const MARKS_EVERY = 0.05;

/** What a step of the skid does to its speed, in its hull's frame, m/s, and to where its weight is, m; and to its turning, rad/s, and which way it faces, radians. */
export const SLIDE = { dvx: 0, dvy: 0, dx: 0, dy: 0, spin: 0, turn: 0 };

/** Meet body `b` of `design`: the feet foremost go down first, and the rest as it comes over the hull. */
export function meetHull(bodies: Bodies, body: CompanionBody, b: number, design: ShipDesign, rng: Rng): void {
    reframe(bodies, body, b, design);
    const { skid, doing } = body;
    for (let k = 0; k < COMPANION_LEGS; k++) {
        const at = SKID_STRIDE * k;
        doing[k] = Foot.Up;
        skid[at + Skid.At] = 0;
        skid[at + Skid.Caught] = 0;
        // Its hands, reaching for it, and then the others back from them.
        skid[at + Skid.Next] = 0.14 * legPlace(k) + 0.1 * rng.nextFloat();
    }
}

/**
 * One step of sliding over body `b` of `design`, its weight moving at (`vx`,
 * `vy`) over it in its frame and turning at `spin` to it, `leaper.skidded` s in, `kg` of it. What it does to it is left in
 * `SLIDE`; what its feet take off its speed goes into the hull as damage. Says whether it has stopped.
 */
export function skidOn(
    bodies: Bodies,
    leaper: Leaper,
    body: CompanionBody,
    b: number,
    design: ShipDesign,
    vx: number,
    vy: number,
    spin: number,
    kg: number,
    damage: Damage,
    rng: Rng,
    dt: number,
): boolean {
    reframe(bodies, body, b, design);
    const { feet, doing, skid } = body;
    const c = cos(bodies.angle[b]!);
    const s = sin(bodies.angle[b]!);
    const wx = leaper.x - bodies.x[b]!;
    const wy = leaper.y - bodies.y[b]!;
    const x = wx * c + wy * s;
    const y = wy * c - wx * s;
    const heading = leaper.angle - bodies.angle[b]!;
    const stepX = x - body.x;
    const stepY = y - body.y;
    body.x = x;
    body.y = y;
    body.heading = heading;
    const t = leaper.skidded;
    body.height += (SLIDING_HEIGHT + 0.03 * sin(31 * t) - body.height) * min(1, 12 * dt);
    SLIDE.dvx = SLIDE.dvy = SLIDE.dx = SLIDE.dy = SLIDE.spin = SLIDE.turn = 0;
    const speed = length(vx, vy);
    // Swinging about a hold is not yet over it.
    const pace = speed + SWINGS * abs(spin);
    if (speed > 0.15) {
        body.wentX = vx / speed;
        body.wentY = vy / speed;
    }
    const ux = body.wentX;
    const uy = body.wentY;
    const over = hullAt(design, x, y);
    const edge = !hullAt(design, x + FEELS_FOR * ux, y + FEELS_FOR * uy);
    const up = body.height - HIP_BELOW;
    /** A foot gouging the hull from (`x0`, `y0`) to (`x1`, `y1`), `joules` of it: sparks, and damage that shows as a scratch. */
    const gouge = (x0: number, y0: number, x1: number, y1: number, torn: number, joules: number): void => {
        scrape(body, x0, y0, x1, y1, torn);
        const m = blockAt(design, x0, y0);
        if (m < 0) return;
        damage.absorb(b, m, joules);
        damage.scratch(b, m, x0, y0, x1, y1, torn, joules);
    };
    let holding = 0;
    let stopped = false;
    for (let k = 0; k < COMPANION_LEGS; k++) {
        const at = SKID_STRIDE * k;
        const place = legPlace(k);
        const long = (LEG_UPPER + LEG_LOWER) * (place === 0 ? HAND : 1) * TAUT;
        const reach = sqrt(max(0.05, long * long - up * up));
        turned(x, y, heading, HIP_AHEAD - HIP_APART * place, legSide(k) * HIP_ASIDE);
        const hipX = REST.x;
        const hipY = REST.y;
        const since = (skid[at + Skid.At] = skid[at + Skid.At]! + dt);
        if (doing[k] === Foot.Up) {
            // Thrown about by the slide, then put down wherever it is; or, with no hull there, on the nearest it reaches.
            const down = t > skid[at + Skid.Next]!;
            const beat = 13 * t + 2.3 * k;
            footRest(k, x, y, heading, 0);
            REST.x += 0.16 * cos(beat);
            REST.y += 0.16 * sin(beat);
            keepWithin(k, x, y, heading, 0, KEEPS_IN);
            let found = hullAt(design, REST.x, REST.y);
            if (!found) {
                footRest(k, x, y, heading, 0);
                found = footing(body, design, k, x, y);
                // None in reach: held out towards it, steady, until there is.
                if (!found) reachFor(body, design, k, x, y);
            }
            const toX = REST.x;
            const toY = REST.y;
            const near = min(1, (found && down ? 30 : 11) * dt);
            const high = !found ? REACHES_AT : down ? 0 : 0.24 + 0.13 * sin(1.3 * beat);
            feet[3 * k] = feet[3 * k]! + stepX + (toX - feet[3 * k]! - stepX) * near;
            feet[3 * k + 1] = feet[3 * k + 1]! + stepY + (toY - feet[3 * k + 1]! - stepY) * near;
            feet[3 * k + 2] = feet[3 * k + 2]! + (high - feet[3 * k + 2]!) * near;
            if (!down || !found || feet[3 * k + 2]! > 0.05 || !hullAt(design, feet[3 * k]!, feet[3 * k + 1]!)) continue;
            feet[3 * k + 2] = 0;
            skid[at + Skid.At] = 0;
            skid[at + Skid.Caught] = 0;
            skid[at + Skid.Marked] = 0;
            skid[at + Skid.Worked] = 0;
            if (rng.nextFloat() < GLANCES) {
                doing[k] = Foot.Glancing;
                skid[at + Skid.For] = 0.05 + 0.05 * rng.nextFloat();
                gouge(
                    feet[3 * k]!,
                    feet[3 * k + 1]!,
                    feet[3 * k]! + 0.05 * ux,
                    feet[3 * k + 1]! + 0.05 * uy,
                    0.2,
                    (FOOT_KG * speed * speed) / 2,
                );
            } else {
                doing[k] = Foot.Scraping;
                skid[at + Skid.For] = edge ? SCRAPES_AT_EDGE + 0.15 * rng.nextFloat() : SCRAPES + SCRAPES_ON * rng.nextFloat();
                skid[at + Skid.Hard] = 0.5 + 0.5 * rng.nextFloat();
            }
            continue;
        }
        if (doing[k] === Foot.Glancing) {
            feet[3 * k] = feet[3 * k]! + 0.9 * stepX;
            feet[3 * k + 1] = feet[3 * k + 1]! + 0.9 * stepY;
            feet[3 * k + 2] = 0.5 * since;
            if (since > skid[at + Skid.For]!) letGo(body, k, t, 0.12, 0.25, rng);
            continue;
        }
        let dx = feet[3 * k]! - hipX;
        let dy = feet[3 * k + 1]! - hipY;
        const far = max(1e-6, length(dx, dy));
        dx /= far;
        dy /= far;
        if (doing[k] === Foot.Scraping) {
            // Down from the moment it touches, and falling behind as the hull drags at it.
            const wasX = feet[3 * k]!;
            const wasY = feet[3 * k + 1]!;
            const caught = skid[at + Skid.Caught]! > 0;
            if (caught) skid[at + Skid.Caught] = skid[at + Skid.Caught]! - dt;
            else if (rng.nextFloat() < CATCHES * dt) skid[at + Skid.Caught] = CATCHES_FOR * (1 + rng.nextFloat());
            const along = caught ? 0.02 : 0.5 + 0.25 * sin(8 * since + k);
            const shake = caught ? 0 : 0.03 * (rng.nextFloat() - 0.5);
            const tight = far > reach ? far - reach : 0;
            feet[3 * k] = wasX + along * vx * dt - shake * uy - dx * tight;
            feet[3 * k + 1] = wasY + along * vy * dt + shake * ux - dy * tight;
            // Off the hull, or dragged across another leg.
            if (!hullAt(design, feet[3 * k]!, feet[3 * k + 1]!) || tangled(body, k)) {
                letGo(body, k, t, 0.2, 0.3, rng);
                continue;
            }
            skid[at + Skid.Marked] = skid[at + Skid.Marked]! + dt;
            if (skid[at + Skid.Marked]! >= MARKS_EVERY) {
                const back = skid[at + Skid.Marked]! / dt;
                gouge(
                    feet[3 * k]! - (feet[3 * k]! - wasX) * back,
                    feet[3 * k + 1]! - (feet[3 * k + 1]! - wasY) * back,
                    feet[3 * k]!,
                    feet[3 * k + 1]!,
                    0,
                    skid[at + Skid.Worked]!,
                );
                skid[at + Skid.Marked] = 0;
                skid[at + Skid.Worked] = 0;
            }
            const taut = far > 0.97 * reach;
            const drag = min(speed, skid[at + Skid.Hard]! * (caught ? CAUGHT : 1) * (taut ? DRAGS_TAUT : DRAGS_SLACK) * dt);
            skid[at + Skid.Worked] = skid[at + Skid.Worked]! + kg * drag * speed;
            SLIDE.dvx -= ux * drag;
            SLIDE.dvy -= uy * drag;
            SLIDE.spin += armOf(k, heading, -ux, -uy) * drag * TWISTS;
            // As good as stopped, whatever is down gets a hold.
            if (since < skid[at + Skid.For]! && pace >= STOPS) continue;
            if (pace < STOPS || rng.nextFloat() < (edge ? HOLDS_AT_EDGE : HOLDS)) {
                doing[k] = Foot.Gripping;
                skid[at + Skid.At] = 0;
                // Mostly weak, now and then strong.
                skid[at + Skid.Hard] = (GRIPS + GRIPS_ON * rng.nextFloat() * rng.nextFloat()) * (edge ? GRIPS_AT_EDGE : 1);
            } else letGo(body, k, t, LOOSE, LOOSE_ON, rng);
            continue;
        }
        // Holding: nothing until its leg is out straight, and then it stops the body or is torn loose.
        holding++;
        if (far <= reach) continue;
        // What its hip has to lose to go no further, some of it off its going and some off its turning.
        const arm = armOf(k, heading, dx, dy);
        const gives = 1 + arm * arm * TWISTS;
        const out = -((vx + SLIDE.dvx) * dx + (vy + SLIDE.dvy) * dy + (spin + SLIDE.spin) * arm) / gives;
        if (out > skid[at + Skid.Hard]! && over) {
            const took = skid[at + Skid.Hard]! * TEARS;
            SLIDE.dvx += dx * took;
            SLIDE.dvy += dy * took;
            SLIDE.spin += arm * took * TWISTS;
            gouge(feet[3 * k]!, feet[3 * k + 1]!, feet[3 * k]! - 0.14 * dx, feet[3 * k + 1]! - 0.14 * dy, 1, kg * took * speed);
            letGo(body, k, t, LOOSE, LOOSE_ON, rng);
            holding--;
            continue;
        }
        if (out > 0) {
            SLIDE.dvx += dx * out * (1 + RECOIL);
            SLIDE.dvy += dy * out * (1 + RECOIL);
            SLIDE.spin += arm * out * (1 + RECOIL) * TWISTS;
            if (out > 0.3)
                gouge(feet[3 * k]!, feet[3 * k + 1]!, feet[3 * k]! - 0.05 * dx, feet[3 * k + 1]! - 0.05 * dy, 0.5, kg * out * speed);
        }
        const short = (far - reach) / gives;
        SLIDE.dx += dx * short;
        SLIDE.dy += dy * short;
        SLIDE.turn += arm * short * TWISTS;
        if (length(vx + SLIDE.dvx, vy + SLIDE.dvy) + SWINGS * abs(spin + SLIDE.spin) < STOPS_HELD) stopped = true;
    }
    if (!over && holding === 0) lunge(bodies, body, b, design, up);
    if (holding > 0) {
        const off = min(1, SETTLES * dt);
        SLIDE.dvx -= vx * off;
        SLIDE.dvy -= vy * off;
        SLIDE.spin -= spin * off;
    }
    return stopped || (pace < STOPS && holding > 0);
}

/** Off the hull and holding nothing: the leg nearest it gets a hold that is not torn loose, if it reaches any. */
function lunge(bodies: Bodies, body: CompanionBody, b: number, design: ShipDesign, up: number): void {
    const { x, y, heading, feet, doing, skid } = body;
    const c = cos(bodies.angle[b]!);
    const s = sin(bodies.angle[b]!);
    /** The nearest place on the hull to a point, in its frame, into `REST`. */
    const nearest = (px: number, py: number): void => {
        nearestTo(bodies, b, design, bodies.x[b]! + px * c - py * s, bodies.y[b]! + px * s + py * c);
        const wx = REST.x - bodies.x[b]!;
        const wy = REST.y - bodies.y[b]!;
        REST.x = wx * c + wy * s;
        REST.y = wy * c - wx * s;
    };
    nearest(x, y);
    if (length(REST.x - x, REST.y - y) < OVERHANGS) return;
    let best = -1;
    let least = Infinity;
    let bestX = 0;
    let bestY = 0;
    for (let k = 0; k < COMPANION_LEGS; k++) {
        const place = legPlace(k);
        const long = (LEG_UPPER + LEG_LOWER) * (place === 0 ? HAND : 1) * TAUT;
        turned(x, y, heading, HIP_AHEAD - HIP_APART * place, legSide(k) * HIP_ASIDE);
        const hipX = REST.x;
        const hipY = REST.y;
        nearest(hipX, hipY);
        const spare = length(REST.x - hipX, REST.y - hipY) - sqrt(max(0.05, long * long - up * up));
        if (spare >= least) continue;
        best = k;
        least = spare;
        bestX = REST.x;
        bestY = REST.y;
    }
    if (best < 0) return;
    doing[best] = Foot.Gripping;
    skid[SKID_STRIDE * best + Skid.At] = 0;
    skid[SKID_STRIDE * best + Skid.Hard] = Infinity;
    feet[3 * best] = bestX;
    feet[3 * best + 1] = bestY;
    feet[3 * best + 2] = 0;
}

function letGo(body: CompanionBody, k: number, t: number, least: number, more: number, rng: Rng): void {
    const at = SKID_STRIDE * k;
    body.doing[k] = Foot.Up;
    body.skid[at + Skid.At] = 0;
    body.skid[at + Skid.Next] = t + least + more * rng.nextFloat();
}

/** How far off its weight a pull on leg `k` along (`dx`, `dy`) is, m: which way it turns it, and how much. */
function armOf(k: number, heading: number, dx: number, dy: number): number {
    turned(0, 0, heading, WEIGHT_BEHIND + HIP_AHEAD - HIP_APART * legPlace(k), legSide(k) * HIP_ASIDE);
    return REST.x * dy - REST.y * dx;
}
