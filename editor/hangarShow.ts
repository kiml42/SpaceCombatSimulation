import {
    BAY_ARRIVAL_SPEED,
    BAY_FIELD_REACH,
    bayDoor,
    bayDoorLeaves,
    bayDoorTime,
    bayInside,
    bayStandoff,
    bayWall,
    catapultSpeed,
    comesBack,
    footprintOf,
    math,
    type BayOrder,
    type ShipDesign,
    type Snapshot,
} from "../sim/index.js";

const { cos, sin, max, min, PI, sqrt } = math;

/**
 * A selected hangar, shown at work: its door opens, its catapult throws a
 * craft out, and the door shuts behind it; a craft that would come back
 * aboard stops out in front, waits for the door to open again, and flies back
 * in. Unselected, its craft lies ghosted in front of the door, so a hangar
 * shows what it holds although its roof hides it; at work, it is drawn whole.
 *
 * Like the guns' (`Demonstration`), **this is an animation and not a
 * simulation**: nothing collides and nothing is integrated. What it shows is
 * the battle's own figures — the door's `bayDoorTime`, the catapult's
 * `catapultSpeed` over its stroke, the pilot's `BAY_ARRIVAL_SPEED` in from
 * its `bayStandoff` — save the wait between launches, which is cut to `PAUSE`
 * rather than shown in full (it is on the panel, as "Launches every").
 */

/** Seconds between one part of the show and the next, in place of the hangar's handling time. */
export const PAUSE = 0.5;

/** How far past the open leaves' tips a resting craft's back lies, as a share of its length. */
const REST_GAP = 0.25;

/** How far past where it would wait to come in a craft that does not come back is shown going, in its lengths. */
const GONE = 1;

/** A hangar's figures for its show, along the bay's facing from the middle of its inside, metres. */
export interface HangarFigures {
    /** How far forward of the module's middle the middle of its inside is, and how long its craft lies along it. */
    readonly middle: number;
    readonly long: number;
    /** How far out of the door its field reaches (`BAY_FIELD_REACH` of its runway). */
    readonly reach: number;
    /** Where its craft's middle lies at the back of the runway, and where the door is. */
    readonly start: number;
    readonly door: number;
    /** Where its craft's back clears the open leaves' tips; where it rests ghosted; where it waits to come in. */
    readonly clear: number;
    readonly rest: number;
    readonly standoff: number;
    /** How far its craft goes before the show forgets it, when it does not come back. */
    readonly gone: number;
    /** How long its door takes to swing, s; how fast its catapult throws its craft, m/s, and for how long, s. */
    readonly doorTime: number;
    readonly speed: number;
    readonly throwTime: number;
    /** Whether its craft comes back aboard (`comesBack`). */
    readonly back: boolean;
    /** How long one round of the show takes, s. */
    readonly cycle: number;
}

/**
 * Where a hangar's show is at: its door, 0 shut to 1 open; its craft's middle
 * along the bay's facing; whether the craft is out; how far its launch track
 * has filled; and whether the hangar is pushing the craft out (1), pulling
 * it in (-1) or neither (0).
 */
export interface HangarState {
    open: number;
    along: number;
    out: boolean;
    load: number;
    moving: number;
}

const LEAVES = new Float64Array(17);
const FIGURES = new WeakMap<BayOrder, HangarFigures>();

/** The show's figures for hangar `order` of `carrier`. */
export function hangarFigures(carrier: ShipDesign, order: BayOrder): HangarFigures {
    const known = FIGURES.get(order);
    if (known !== undefined) return known;
    const spec = carrier.modules[order.bay]!.spec;
    const layout = order.layout;
    const craft = order.design;
    const half = bayInside(spec).depth / 2;
    const long = layout.long;
    const start = max(-half + long / 2, half - layout.runway + long / 2);
    const clear = half + bayDoor(spec) / 2 + bayDoorLeaves(spec, 1, LEAVES)[16]! + long / 2;
    const rest = clear + REST_GAP * long;
    const standoff = max(rest, half + bayStandoff(craft.radius));
    const thrown = catapultSpeed(layout.force, layout.stroke, craft.launchMass);
    const speed = thrown > 0 && Number.isFinite(thrown) ? thrown : 1;
    const doorTime = bayDoorTime(spec);
    const throwTime = (2 * layout.stroke) / speed;
    const back = comesBack(craft);
    const middle = (bayWall(spec) - bayDoor(spec)) / 2;
    const figures = {
        middle,
        long,
        reach: BAY_FIELD_REACH * layout.runway,
        start,
        door: half,
        clear,
        rest,
        standoff,
        gone: standoff + GONE * long,
        doorTime,
        speed,
        throwTime,
        back,
        cycle: 0,
    };
    const cycle = back ? returning(figures, Infinity, STATE).end : oneWay(figures, Infinity, STATE).end;
    const done = { ...figures, cycle };
    FIGURES.set(order, done);
    return done;
}

const STATE: HangarState = { open: 0, along: 0, out: false, load: 0, moving: 0 };

/** Hangar `figures` at `t` s into a round of its show, into `out`. */
export function hangarAt(figures: HangarFigures, t: number, out: HangarState): HangarState {
    if (figures.back) returning(figures, t, out);
    else oneWay(figures, t, out);
    return out;
}

/** Door `open` while it swings from `from` s, for `time` s, opening or shutting. */
function swing(t: number, from: number, time: number, opening: boolean): number {
    const done = time > 0 ? min(1, max(0, (t - from) / time)) : 1;
    return opening ? done : 1 - done;
}

/** Where the catapult has its craft `t` s after the door is open, or null once it has let go. */
function thrown(f: HangarFigures, t: number): number | null {
    if (t >= f.throwTime) return null;
    const a = f.speed / f.throwTime;
    return f.start + (a * t * t) / 2;
}

/** Whether the catapult is pushing a craft out at `at`: out of its slot and not yet wholly through the door. */
function pushed(f: HangarFigures, at: HangarState): number {
    return at.out && at.along - f.long / 2 < f.door ? 1 : 0;
}

/** A launch track at `t`: full until the catapult starts at `start`, empty until its craft is through the door at `through`, then filling again until `end`. */
function refill(t: number, start: number, through: number, end: number): number {
    if (t < start) return 1;
    if (t < through) return 0;
    return end > through ? (t - through) / (end - through) : 1;
}

/** Open, thrown out, and gone, while the door shuts behind it. Its `end` is the round's length. */
function oneWay(f: HangarFigures, t: number, out: HangarState): HangarState & { end: number } {
    const launched = f.doorTime + f.throwTime;
    const cleared = launched + (f.clear - f.door) / f.speed;
    const through = launched + f.long / 2 / f.speed;
    const gone = launched + (f.gone - f.door) / f.speed;
    const end = max(cleared + f.doorTime, gone) + PAUSE;
    out.open = t < f.doorTime ? swing(t, 0, f.doorTime, true) : t < cleared ? 1 : swing(t, cleared, f.doorTime, false);
    const throwing = thrown(f, t - f.doorTime);
    out.along = t < f.doorTime ? f.start : throwing !== null ? throwing : t < gone ? f.door + f.speed * (t - launched) : f.start;
    out.out = t >= f.doorTime && t < gone;
    // Its track full until it goes, then filling again for the next through the rest of the round; pushed until it is gone.
    out.load = refill(t, f.doorTime, through, end);
    out.moving = pushed(f, out);
    return { ...out, end };
}

/** Open, thrown out to stop where it would wait to come in, the door shut and opened again, and flown back in. */
function returning(f: HangarFigures, t: number, out: HangarState): HangarState & { end: number } {
    const launched = f.doorTime + f.throwTime;
    // Slowing evenly from the catapult's speed to stop where it waits.
    const reach = f.standoff - f.door;
    const slowing = (2 * reach) / f.speed;
    const stopped = launched + slowing;
    const cleared = launched + slowing * (1 - sqrt(max(0, 1 - (f.clear - f.door) / reach)));
    const through = launched + slowing * (1 - sqrt(max(0, 1 - f.long / 2 / reach)));
    const reopened = max(cleared + f.doorTime, stopped) + PAUSE;
    const inside = reopened + f.doorTime;
    // In from rest to rest, never faster than a pilot flies in: a smooth step peaks at half again its mean.
    const creep = (1.5 * (f.standoff - f.start)) / BAY_ARRIVAL_SPEED;
    const home = inside + creep;
    const end = home + f.doorTime + PAUSE;
    if (t < launched) {
        out.open = swing(t, 0, f.doorTime, true);
    } else if (t < reopened) {
        out.open = t < cleared ? 1 : swing(t, cleared, f.doorTime, false);
    } else if (t < home) {
        out.open = swing(t, reopened, f.doorTime, true);
    } else {
        out.open = swing(t, home, f.doorTime, false);
    }
    const throwing = thrown(f, t - f.doorTime);
    if (t < f.doorTime) out.along = f.start;
    else if (throwing !== null) out.along = throwing;
    else if (t < stopped) {
        const s = t - launched;
        out.along = f.door + f.speed * s - (f.speed * f.speed * s * s) / (4 * reach);
    } else if (t < inside) out.along = f.standoff;
    else if (t < home) {
        const p = (t - inside) / creep;
        out.along = f.standoff + (f.start - f.standoff) * p * p * (3 - 2 * p);
    } else out.along = f.start;
    out.out = t >= f.doorTime && t < home;
    out.load = refill(t, f.doorTime, through, end);
    // Pushed out until it stops, and pulled back in by the field.
    out.moving =
        t >= f.doorTime && t < stopped ? pushed(f, out) : t >= inside && t < home && out.along - f.long / 2 < f.door + f.reach ? -1 : 0;
    return { ...out, end };
}

/** Hangar `order`'s craft, its middle `along` the bay's facing from the middle of its inside, as its pose in `carrier`'s frame. */
export function craftPose(carrier: ShipDesign, order: BayOrder, along: number): { x: number; y: number; angle: number } {
    const module = carrier.modules[order.bay]!;
    const spec = module.spec;
    const box = footprintOf(order.design);
    const angle = module.angle + (order.layout.noseOut ? 0 : PI / 2);
    // The middle of the inside, between the back wall and the door.
    const forward = (bayWall(spec) - bayDoor(spec)) / 2 + along;
    const bx = (box.minX + box.maxX) / 2;
    const by = (box.minY + box.maxY) / 2;
    const c = cos(angle);
    const s = sin(angle);
    return {
        x: module.x + cos(module.angle) * forward - (bx * c - by * s),
        y: module.y + sin(module.angle) * forward - (bx * s + by * c),
        angle,
    };
}

/** Where hangar `k`'s ghosted craft is among a preview's ships (`previewSnapshot`): after the craft on its pads. */
export function hangarGhost(carrier: ShipDesign, k: number): number {
    return 1 + (carrier.aboard?.length ?? 0) + k;
}

/** The hangars of a design being shown at work, each by how far into a round of its show it is. */
export class HangarShow {
    private clocks = new Map<number, number>();
    private busy = false;

    /** Whether a hangar is being shown, so there is something to keep drawing for. */
    get running(): boolean {
        return this.busy;
    }

    reset(): void {
        this.clocks.clear();
        this.busy = false;
    }

    /** On by `dt` wall seconds, for the hangars among `selected`, layout indices; any other goes back to rest. */
    step(design: ShipDesign, selected: readonly number[], dt: number): void {
        let busy = false;
        for (const order of design.bays ?? []) {
            if (!selected.includes(design.modules[order.bay]!.index)) {
                this.clocks.delete(order.bay);
                continue;
            }
            const cycle = hangarFigures(design, order).cycle;
            const t = (this.clocks.get(order.bay) ?? 0) + dt;
            this.clocks.set(order.bay, cycle > 0 ? t % cycle : 0);
            busy = true;
        }
        this.busy = busy;
    }

    /** Each hangar's door, its stowed lights and its ghosted craft as the show has them, into a preview. */
    writeInto(snapshot: Snapshot): void {
        const view = snapshot.ships[0];
        if (view === undefined) return;
        const design = view.currentStructure;
        (design.bays ?? []).forEach((order, k) => {
            const t = this.clocks.get(order.bay);
            if (t === undefined) return;
            const at = hangarAt(hangarFigures(design, order), t, STATE);
            const figures = hangarFigures(design, order);
            if (view.bayDoor !== undefined) view.bayDoor[order.bay] = at.open;
            if (view.bayLoad !== undefined) view.bayLoad[order.bay] = at.load;
            if (at.out && order.docked > 0) {
                if (view.bayStowed !== undefined) view.bayStowed[order.bay] = order.docked - 1;
                // Its berth light out with it.
                const craft = view.bayCraft ?? [];
                for (let j = 0; j + 3 < craft.length; j += 4) {
                    if (craft[j] !== order.bay) continue;
                    craft.splice(j, 4);
                    break;
                }
            }
            if (at.moving !== 0) {
                const middle = figures.middle + at.along;
                (view.bayPulse ??= []).push(order.bay, middle - figures.long / 2, middle + figures.long / 2, at.moving, 1);
            }
            const ghost = snapshot.ships[hangarGhost(design, k)];
            if (ghost === undefined || ghost.currentStructure !== order.design) return;
            const pose = craftPose(design, order, at.along);
            ghost.x = design.centreOfMassX + pose.x;
            ghost.y = design.centreOfMassY + pose.y;
            ghost.angle = pose.angle;
            // At work, it is drawn as the craft it is, held by the field while it pulls it in.
            ghost.ghost = 1;
            ghost.heldField = at.moving < 0 ? 1 : 0;
        });
    }
}
