import type { Ships } from "../sim/ships.js";
import type { Snapshot } from "../sim/snapshot.js";
import { canFight } from "../scenarios/decision.js";

/**
 * Auto speed: the battle's speed picked from what is happening in it (SCS-218).
 * Fighting is shown at 1x; an approach runs fast, slowing so the first shot is
 * always a couple of real seconds off; a lull speeds back up. Only what is in
 * shot counts, and a fight drawn small slows it less than one drawn large. Once
 * the battle has settled, with nothing left to fight or nothing happening for a
 * while, it goes back to 1x. Below 1x only in slow motion: the view close in and
 * a heavy round in it about to strike (SCS-230). It leaves the camera alone.
 *
 * Reads the battle and changes nothing in it.
 */

/** The fastest Auto goes: the top of the speed list. */
export const AUTO_MAX = 16;
/** Real seconds' warning Auto leaves before a ship comes within reach. */
export const AUTO_WARNING = 2;
/** Battle seconds after the last shot that still count as fighting. */
export const AUTO_LULL = 5;
/** Battle seconds with nobody firing, in reach or closing, after the first shot, before the battle counts as settled. */
export const AUTO_SETTLED = 20;
/** Real seconds for the speed to come most of the way down, and up. */
const EASE_DOWN = 0.2;
const EASE_UP = 1;

/** What of a battle Auto reads. */
export interface AutoWatched {
    readonly ships: Pick<
        Ships,
        | "highWater"
        | "isAlive"
        | "teamOf"
        | "hostile"
        | "hasControl"
        | "isRamming"
        | "hasNoEngines"
        | "canShoot"
        | "canRam"
        | "canBuildArmed"
        | "lastFired"
        | "designs"
        | "bodyIds"
        | "bodyStore"
    >;
    readonly world: { readonly tick: number; readonly dt: number };
}

/** What the camera shows, so Auto slows only for what is in shot. Metres, world frame. */
export interface AutoView {
    x: number;
    y: number;
    /** How far the view is turned anticlockwise, radians. */
    turn: number;
    halfWidth: number;
    halfHeight: number;
}

/**
 * How large a ship must be, as a share of the largest in shot, for its fighting
 * to count in full and slow Auto to 1x. Smaller, it is a detail of the scene and
 * slows it less: at half that, no lower than 2x.
 */
export const AUTO_FULL_SHARE = 1 / 3;

/** How near the battle is to fighting. */
export interface Tension {
    /** Whether an armed ship has an enemy within its reach, anywhere. */
    readonly inReach: boolean;
    /** Battle seconds until the first ship closing on an enemy has it in reach, anywhere; infinite if none is closing. */
    readonly contactIn: number;
    /** Battle seconds since anything last fired, anywhere; infinite if nothing has. */
    readonly sinceFired: number;
    /** The fastest Auto may go for what is in shot: 1 for a fight among its largest ships, up to `AUTO_MAX` for none. */
    readonly cap: number;
    /** Whether nothing more looks likely to happen: no armed ship has an enemy left, or nothing has for `AUTO_SETTLED` since the fighting. */
    readonly settled: boolean;
}

/** How slow slow motion is. */
export const AUTO_SLOWEST = 0.25;
/** Real seconds slow motion takes to come down from 1x to `AUTO_SLOWEST`, and to go back up. */
export const SLOW_RAMP_S = 0.2;
/** Real seconds it holds after the strike, to watch the debris and the round carry on. */
export const SLOW_HOLD_S = 1.5;
/** A view no wider than this, m, is close enough in for slow motion. */
export const SLOW_VIEW_M = 400;
/** Battle seconds ahead a heavy round is watched for, to strike. */
export const SLOW_AHEAD = 0.8;
/** A round at least this wide, m, is heavy: a main gun's, not point defence's. */
export const HEAVY_CALIBRE = 0.04;

/**
 * Whether a heavy round in `view` will strike another side's ship in it within
 * `SLOW_AHEAD`: its line over that time, relative to the ship, meets the ship's
 * bounding circle. Rough, as a glance would be.
 */
export function strikeSoon(snapshot: Snapshot, view: AutoView): boolean {
    for (let p = 0; p < snapshot.projectileCount; p++) {
        if (snapshot.projectileWidth[p]! < HEAVY_CALIBRE || snapshot.projectileWreckage[p] === 1 || snapshot.projectileInside[p] === 1)
            continue;
        const px = snapshot.projectileX[p]!;
        const py = snapshot.projectileY[p]!;
        if (!inShot(view, px, py, 0)) continue;
        for (let k = 0; k < snapshot.shipCount; k++) {
            const ship = snapshot.ships[k]!;
            if (ship.team < 0 || ship.team === snapshot.projectileTeam[p] || !ship.hasControl || ship.isMissionKilled) continue;
            if (!inShot(view, ship.x, ship.y, ship.currentStructure.radius)) continue;
            // The round's path relative to the ship, from now to `SLOW_AHEAD` on, and its nearest to the ship's middle.
            const dx = (snapshot.projectileVx[p]! - ship.vx) * SLOW_AHEAD;
            const dy = (snapshot.projectileVy[p]! - ship.vy) * SLOW_AHEAD;
            const ox = ship.x - px;
            const oy = ship.y - py;
            const r = ship.currentStructure.radius;
            // Only one coming in from outside: a round fired from within, or flying away, strikes nothing new.
            if (ox * ox + oy * oy <= r * r || ox * dx + oy * dy <= 0) continue;
            const along = dx * dx + dy * dy > 0 ? Math.max(0, Math.min(1, (ox * dx + oy * dy) / (dx * dx + dy * dy))) : 0;
            const mx = ox - dx * along;
            const my = oy - dy * along;
            if (mx * mx + my * my <= r * r) return true;
        }
    }
    return false;
}

/** The speed Auto aims for. */
export function targetSpeed({ cap, settled }: Pick<Tension, "cap" | "settled">): number {
    if (settled) return 1;
    return Math.min(AUTO_MAX, Math.max(1, cap));
}

/**
 * Slow motion as a step, not a drift: down from wherever the speed is to
 * `AUTO_SLOWEST` in `SLOW_RAMP_S`, held while a strike is coming and for
 * `SLOW_HOLD_S` after, then back up to 1x as steeply, so it reads plainly as
 * slow motion ending. Past 1x Auto's own easing takes over again.
 */
export class SlowMotion {
    private hold = 0;
    private ramping = false;

    /** The speed this frame, from `speed` last frame, `normal` what Auto would otherwise ease to, over `elapsed` real seconds. */
    step(speed: number, normal: number, striking: boolean, elapsed: number): number {
        const rate = ((1 - AUTO_SLOWEST) / SLOW_RAMP_S) * elapsed;
        if (striking) this.hold = SLOW_HOLD_S;
        else this.hold = Math.max(0, this.hold - elapsed);
        if (striking || this.hold > 0) {
            this.ramping = true;
            return Math.max(AUTO_SLOWEST, speed - rate);
        }
        if (this.ramping && speed < 1) return Math.min(1, speed + rate);
        this.ramping = false;
        return easeSpeed(speed, normal, elapsed);
    }
}

/** `current` eased towards `target` over `elapsed` real seconds: quickly down, gently up. */
export function easeSpeed(current: number, target: number, elapsed: number): number {
    if (target === current) return current;
    const tau = target < current ? EASE_DOWN : EASE_UP;
    // Eased by ratio, so 16x to 8x takes as long as 2x to 1x.
    const eased = current * (target / current) ** (1 - Math.exp(-elapsed / tau));
    return Math.abs(eased - target) < 0.01 ? target : eased;
}

/** Measures a battle's tension, keeping its buffers from frame to frame. */
export class AutoSpeed {
    private x = new Float64Array(0);
    private y = new Float64Array(0);
    private vx = new Float64Array(0);
    private vy = new Float64Array(0);
    /** Reach, m, for a ship that can fight; -1 for one that cannot. */
    private reach = new Float64Array(0);
    private radius = new Float64Array(0);
    /** The slowest Auto goes for this ship's fighting: 1 for one among the largest in shot, more for a smaller one. */
    private floor = new Float64Array(0);
    /** Whether any of this ship is in shot. */
    private shown = new Uint8Array(0);
    private present = new Uint8Array(0);
    /** Battle time anything last fired, was in reach or was closing; the start counts. */
    private lively = 0;

    /** With no `view`, everything counts as in shot and in full. */
    measure(battle: AutoWatched, view?: AutoView): Tension {
        const { ships, world } = battle;
        const n = ships.highWater;
        if (this.x.length < n) this.grow(n * 2);
        const bodies = ships.bodyStore;
        const lull = AUTO_LULL / world.dt;
        let lastFired = -1;
        let cap = Infinity;
        let largest = 0;
        for (let i = 0; i < n; i++) {
            this.present[i] = 0;
            if (!ships.isAlive(i) || !ships.hasControl(i) || bodies === null) continue;
            const b = bodies.indexOf(ships.bodyIds[i]!);
            if (b < 0) continue;
            this.present[i] = 1;
            this.x[i] = bodies.x[b]!;
            this.y[i] = bodies.y[b]!;
            this.vx[i] = bodies.vx[b]!;
            this.vy[i] = bodies.vy[b]!;
            const design = ships.designs[i]!;
            this.reach[i] = canFight(ships, i) ? design.reach : -1;
            this.radius[i] = design.radius;
            this.shown[i] = view === undefined || inShot(view, this.x[i]!, this.y[i]!, design.radius) ? 1 : 0;
            if (this.shown[i] === 1 && design.radius > largest) largest = design.radius;
            const fired = ships.lastFired(i);
            if (fired > lastFired) lastFired = fired;
        }
        for (let i = 0; i < n; i++) {
            if (this.present[i] === 0) continue;
            this.floor[i] = view === undefined ? 1 : shareFloor(this.radius[i]!, largest);
            const fired = ships.lastFired(i);
            if (this.shown[i] === 1 && fired >= 0 && world.tick - fired < lull) cap = Math.min(cap, this.floor[i]!);
        }
        let inReach = false;
        let contactIn = Infinity;
        let enemies = false;
        for (let i = 0; i < n; i++) {
            const reach = this.reach[i]!;
            if (this.present[i] === 0 || reach < 0) continue;
            for (let j = 0; j < n; j++) {
                if (j === i || this.present[j] === 0 || !ships.hostile(i, j)) continue;
                enemies = true;
                // Seen if either is in shot, and as large as the ship doing the fighting: a fighter
                // closing on a capital is a fighter's worth, a capital opening fire a capital's.
                const floor = this.shown[i] === 1 || this.shown[j] === 1 ? this.floor[i]! : Infinity;
                const dx = this.x[j]! - this.x[i]!;
                const dy = this.y[j]! - this.y[i]!;
                const distance = Math.sqrt(dx * dx + dy * dy);
                const gap = distance - reach;
                if (gap <= 0) {
                    inReach = true;
                    cap = Math.min(cap, floor);
                    continue;
                }
                const closing = -((this.vx[j]! - this.vx[i]!) * dx + (this.vy[j]! - this.vy[i]!) * dy) / distance;
                if (closing <= 0) continue;
                const until = gap / closing;
                contactIn = Math.min(contactIn, until);
                cap = Math.min(cap, Math.max(floor, until / AUTO_WARNING));
            }
        }
        const now = world.tick * world.dt;
        const sinceFired = lastFired < 0 ? Infinity : (world.tick - lastFired) * world.dt;
        // Wound back past it, the battle is as lively as it was then.
        if (inReach || sinceFired < AUTO_LULL || Number.isFinite(contactIn) || now < this.lively) this.lively = now;
        // Gone quiet only once there has been a fight to go quiet after: before the first shot,
        // ships mining and building towards one are not settled.
        const settled = !enemies || (lastFired >= 0 && now - this.lively >= AUTO_SETTLED);
        return { inReach, contactIn, sinceFired, cap, settled };
    }

    private grow(size: number): void {
        this.x = new Float64Array(size);
        this.y = new Float64Array(size);
        this.vx = new Float64Array(size);
        this.vy = new Float64Array(size);
        this.reach = new Float64Array(size);
        this.radius = new Float64Array(size);
        this.floor = new Float64Array(size);
        this.shown = new Uint8Array(size);
        this.present = new Uint8Array(size);
    }
}

/** Whether a ship of this radius here is in shot, any of it. */
export function inShot(view: AutoView, x: number, y: number, radius: number): boolean {
    const dx = x - view.x;
    const dy = y - view.y;
    const cos = Math.cos(view.turn);
    const sin = Math.sin(view.turn);
    // Along the view's right, at a bearing of -turn, and its up.
    const across = dx * cos - dy * sin;
    const up = dx * sin + dy * cos;
    return Math.abs(across) <= view.halfWidth + radius && Math.abs(up) <= view.halfHeight + radius;
}

/** The slowest Auto goes for a ship of this radius's fighting, beside the largest in shot. */
export function shareFloor(radius: number, largest: number): number {
    const share = largest > 0 ? radius / largest : 1;
    return share >= AUTO_FULL_SHARE ? 1 : Math.min(AUTO_MAX, AUTO_FULL_SHARE / share);
}
