import type { Ships } from "../sim/ships.js";
import type { Snapshot } from "../sim/snapshot.js";
import { canFight } from "../scenarios/decision.js";

/**
 * Auto speed: the battle's speed picked from what is happening in it (SCS-218).
 * Fighting is shown at 1x; an approach runs fast, slowing so the first shot is
 * always a couple of real seconds off; a lull speeds back up. Once the battle
 * has settled, with nothing left to fight or nothing happening for a while,
 * it goes back to 1x. Below 1x only in slow motion: the view close in and a
 * heavy round in it about to strike (SCS-230). It leaves the camera alone.
 *
 * Reads the battle and changes nothing in it.
 */

/** The fastest Auto goes: the top of the speed list. */
export const AUTO_MAX = 16;
/** Real seconds' warning Auto leaves before a ship comes within reach. */
export const AUTO_WARNING = 2;
/** Battle seconds after the last shot that still count as fighting. */
export const AUTO_LULL = 5;
/** Battle seconds with nobody firing, in reach or closing before the battle counts as settled. */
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

/** How near the battle is to fighting. */
export interface Tension {
    /** Whether an armed ship has an enemy within its reach. */
    readonly inReach: boolean;
    /** Battle seconds until the first ship closing on an enemy has it in reach; infinite if none is closing. */
    readonly contactIn: number;
    /** Battle seconds since anything last fired; infinite if nothing has. */
    readonly sinceFired: number;
    /** Whether nothing more looks likely to happen: no armed ship has an enemy left, or nothing has for `AUTO_SETTLED`. */
    readonly settled: boolean;
}

/** The slowest Auto goes, in slow motion. */
export const AUTO_SLOWEST = 0.25;
/** A view no wider than this, m, is close enough in for slow motion. */
export const SLOW_VIEW_M = 400;
/** Battle seconds ahead a heavy round is watched for, to strike. */
export const SLOW_AHEAD = 0.4;
/** A round at least this wide, m, is heavy: a main gun's, not point defence's. */
export const HEAVY_CALIBRE = 0.04;

/**
 * Whether a heavy round in the view, `x` and `y` its middle and `halfWidth` and
 * `halfHeight` its half sizes, m, will strike another side's ship within
 * `SLOW_AHEAD`: its line over that time, relative to the ship, meets the ship's
 * bounding circle. Rough, as a glance would be.
 */
export function strikeSoon(snapshot: Snapshot, x: number, y: number, halfWidth: number, halfHeight: number): boolean {
    for (let p = 0; p < snapshot.projectileCount; p++) {
        if (snapshot.projectileWidth[p]! < HEAVY_CALIBRE || snapshot.projectileWreckage[p] === 1 || snapshot.projectileInside[p] === 1)
            continue;
        const px = snapshot.projectileX[p]!;
        const py = snapshot.projectileY[p]!;
        if (Math.abs(px - x) > halfWidth || Math.abs(py - y) > halfHeight) continue;
        for (let k = 0; k < snapshot.shipCount; k++) {
            const ship = snapshot.ships[k]!;
            if (ship.team < 0 || ship.team === snapshot.projectileTeam[p] || !ship.hasControl || ship.isMissionKilled) continue;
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
export function targetSpeed({ inReach, contactIn, sinceFired, settled }: Tension): number {
    if (settled || inReach || sinceFired < AUTO_LULL) return 1;
    return Math.min(AUTO_MAX, Math.max(1, contactIn / AUTO_WARNING));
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
    /** Reach, m, for a ship that can fight; -1 for one that cannot, 0 for one not under control. */
    private reach = new Float64Array(0);
    private present = new Uint8Array(0);
    /** Battle time anything last fired, was in reach or was closing; the start counts. */
    private lively = 0;

    measure(battle: AutoWatched): Tension {
        const { ships, world } = battle;
        const n = ships.highWater;
        if (this.x.length < n) this.grow(n * 2);
        const bodies = ships.bodyStore;
        let lastFired = -1;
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
            this.reach[i] = canFight(ships, i) ? ships.designs[i]!.reach : -1;
            lastFired = Math.max(lastFired, ships.lastFired(i));
        }
        let inReach = false;
        let contactIn = Infinity;
        let enemies = false;
        for (let i = 0; i < n && !inReach; i++) {
            const reach = this.reach[i]!;
            if (this.present[i] === 0 || reach < 0) continue;
            for (let j = 0; j < n; j++) {
                if (j === i || this.present[j] === 0 || !ships.hostile(i, j)) continue;
                enemies = true;
                const dx = this.x[j]! - this.x[i]!;
                const dy = this.y[j]! - this.y[i]!;
                const distance = Math.sqrt(dx * dx + dy * dy);
                const gap = distance - reach;
                if (gap <= 0) {
                    inReach = true;
                    break;
                }
                const closing = -((this.vx[j]! - this.vx[i]!) * dx + (this.vy[j]! - this.vy[i]!) * dy) / distance;
                if (closing > 0) contactIn = Math.min(contactIn, gap / closing);
            }
        }
        const now = world.tick * world.dt;
        const sinceFired = lastFired < 0 ? Infinity : (world.tick - lastFired) * world.dt;
        // Wound back past it, the battle is as lively as it was then.
        if (inReach || sinceFired < AUTO_LULL || Number.isFinite(contactIn) || now < this.lively) this.lively = now;
        const settled = !enemies || now - this.lively >= AUTO_SETTLED;
        return { inReach, contactIn, sinceFired, settled };
    }

    private grow(size: number): void {
        this.x = new Float64Array(size);
        this.y = new Float64Array(size);
        this.vx = new Float64Array(size);
        this.vy = new Float64Array(size);
        this.reach = new Float64Array(size);
        this.present = new Uint8Array(size);
    }
}
