import { NEUTRAL_TEAM, type ShipView, type Snapshot } from "../sim/index.js";

/**
 * Which ships the viewer has picked out to give orders to, as the ships the
 * simulation knows them by. A selection is one side only, and never a
 * neutral's, so that one right-click means one thing for all of it; a plain
 * click can still pick out a neutral, alone, to look at.
 *
 * DOM-free arithmetic over a snapshot, like the camera, so it is unit-tested.
 */

/**
 * The ship under a world point, or null: the nearest whose hull circle, or
 * `reach` round its centre when it is drawn smaller than that, holds the point.
 * A ship drawn narrower than the reach is passed over for a wider one that also
 * holds the point, so a click on a carrier does not pick out a fighter on its deck.
 */
export function shipViewAt(snapshot: Snapshot, x: number, y: number, reach: number): ShipView | null {
    let nearest: ShipView | null = null;
    let nearestSeen: ShipView | null = null;
    let d = Infinity;
    let dSeen = Infinity;
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        const radius = ship.currentStructure.radius;
        const at = Math.hypot(ship.x - x, ship.y - y);
        if (at > Math.max(radius, reach)) continue;
        if (at < d) {
            d = at;
            nearest = ship;
        }
        if (2 * radius >= reach && at < dSeen) {
            dSeen = at;
            nearestSeen = ship;
        }
    }
    return nearestSeen ?? nearest;
}

/** The side a selection is of, or null for none or for a neutral looked at alone. */
export function sideOf(snapshot: Snapshot, picked: readonly number[]): number | null {
    const first = viewOf(snapshot, picked[0]);
    return first === null || first.team === NEUTRAL_TEAM ? null : first.team;
}

/**
 * The ships orders go to with `picked` picked out: those, unless the player is
 * a ship of their own (`you`) and they can take none, being on another side
 * than `side`, a neutral or a wreck looked at. Then it is the player's ship.
 */
export function toldBy(snapshot: Snapshot, picked: readonly number[], you: number | null, side: number | null): readonly number[] {
    if (you === null || viewOf(snapshot, you) === null) return picked;
    const of = sideOf(snapshot, picked);
    const takesOrders = of !== null && (side === null || of === side) && viewOf(snapshot, picked[0])?.isDerelict !== true;
    return takesOrders ? picked : [you];
}

/** A click on `ship` (or on nothing): it alone, or with Shift, added to or taken from the selection. */
export function clicked(snapshot: Snapshot, picked: readonly number[], ship: ShipView | null, shift: boolean): number[] {
    if (!shift) return ship?.ship === undefined ? [] : [ship.ship];
    if (ship?.ship === undefined || ship.team === NEUTRAL_TEAM) return [...picked];
    const side = sideOf(snapshot, picked);
    if (side === null) return [ship.ship];
    // Shift never changes the side picked; a plain click does that.
    if (ship.team !== side) return [...picked];
    return picked.includes(ship.ship) ? picked.filter((i) => i !== ship.ship) : [...picked, ship.ship];
}

/**
 * A tile's ships Shift-clicked: added to the selection, or let go if all of
 * them are in it already. As with `clicked`, Shift never changes the side
 * picked, and with none picked they become the selection.
 */
export function shiftTile(snapshot: Snapshot, picked: readonly number[], ships: readonly ShipView[]): number[] {
    const tile = ships.filter((ship) => ship.ship !== undefined && ship.team !== NEUTRAL_TEAM);
    if (tile.length === 0) return [...picked];
    const indices = tile.map((ship) => ship.ship!);
    const side = sideOf(snapshot, picked);
    if (side === null) return indices;
    if (tile[0]!.team !== side) return [...picked];
    if (indices.every((i) => picked.includes(i))) return picked.filter((i) => !indices.includes(i));
    return [...picked, ...indices.filter((i) => !picked.includes(i))];
}

/**
 * A box dragged from (x0, y0) to (x1, y1), added to the selection: the ships
 * inside it of the selection's side, or with none picked, of whichever side
 * has the most ships in it, a tie going to the side of the ship nearest
 * where the drag started.
 */
export function boxed(snapshot: Snapshot, picked: readonly number[], x0: number, y0: number, x1: number, y1: number): number[] {
    const inside: ShipView[] = [];
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        if (ship.ship === undefined || ship.team === NEUTRAL_TEAM) continue;
        if (ship.x < Math.min(x0, x1) || ship.x > Math.max(x0, x1)) continue;
        if (ship.y < Math.min(y0, y1) || ship.y > Math.max(y0, y1)) continue;
        inside.push(ship);
    }
    const side = sideOf(snapshot, picked) ?? majority(inside, x0, y0);
    const out = sideOf(snapshot, picked) === null ? [] : [...picked];
    for (const ship of inside) if (ship.team === side && !out.includes(ship.ship!)) out.push(ship.ship!);
    return out;
}

function majority(ships: readonly ShipView[], x: number, y: number): number | null {
    const counts = new Map<number, number>();
    for (const ship of ships) counts.set(ship.team, (counts.get(ship.team) ?? 0) + 1);
    const most = Math.max(0, ...counts.values());
    const tied = new Set([...counts].filter(([, n]) => n === most).map(([team]) => team));
    if (tied.size <= 1) return [...tied][0] ?? null;
    let best: number | null = null;
    let nearest = Infinity;
    for (const ship of ships) {
        const d = Math.hypot(ship.x - x, ship.y - y);
        if (tied.has(ship.team) && d < nearest) {
            nearest = d;
            best = ship.team;
        }
    }
    return best;
}

/** Every ship of `ship`'s design on its side: what a double-click picks. */
export function sameDesign(snapshot: Snapshot, ship: ShipView | null): number[] {
    if (ship?.ship === undefined || ship.team === NEUTRAL_TEAM) return ship?.ship === undefined ? [] : [ship.ship];
    const out: number[] = [];
    for (let i = 0; i < snapshot.shipCount; i++) {
        const other = snapshot.ships[i]!;
        if (other.ship !== undefined && other.team === ship.team && blueprintOf(other).name === blueprintOf(ship).name)
            out.push(other.ship);
    }
    return out;
}

/** The design a ship is built to, damage aside. */
function blueprintOf(ship: ShipView): ShipView["currentStructure"] {
    return ship.blueprint ?? ship.currentStructure;
}

/** Every ship on a side that can still be told anything. */
export function wholeSide(snapshot: Snapshot, team: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        if (ship.ship !== undefined && ship.team === team && ship.hasControl) out.push(ship.ship);
    }
    return out;
}

/**
 * The selection, less ships no longer in the picture; and, while several are
 * picked, less those not `kept`: by default, those out of the fight or with
 * no core in control.
 */
export function stillThere(
    snapshot: Snapshot,
    picked: readonly number[],
    kept: (ship: ShipView) => boolean = (ship) => ship.hasControl && !ship.isMissionKilled,
): number[] {
    const several = picked.length > 1;
    return picked.filter((i) => {
        const ship = viewOf(snapshot, i);
        return ship !== null && (!several || kept(ship));
    });
}

/** A ship's view in the picture, by the simulation's index for it. */
export function viewOf(snapshot: Snapshot, ship: number | undefined): ShipView | null {
    if (ship === undefined) return null;
    for (let i = 0; i < snapshot.shipCount; i++) if (snapshot.ships[i]!.ship === ship) return snapshot.ships[i]!;
    return null;
}

/** World metres a click may miss a mount by and still pick it. */
const MOUNT_SLOP = 0.5;

/**
 * The module of the mount of `ship` under a world point, or -1: what a click
 * picks to tell one placement's mounts their doctrine.
 */
export function mountAt(ship: ShipView, x: number, y: number): number {
    const design = ship.currentStructure;
    const c = Math.cos(-ship.angle);
    const s = Math.sin(-ship.angle);
    const bx = (x - ship.x) * c - (y - ship.y) * s;
    const by = (x - ship.x) * s + (y - ship.y) * c;
    for (const mount of design.turrets) {
        const m = design.modules[mount.module];
        if (m === undefined) continue;
        const mc = Math.cos(-m.angle);
        const ms = Math.sin(-m.angle);
        const lx = (bx - m.x) * mc - (by - m.y) * ms;
        const ly = (bx - m.x) * ms + (by - m.y) * mc;
        if (Math.abs(lx) <= m.spec.length / 2 + MOUNT_SLOP && Math.abs(ly) <= m.spec.width / 2 + MOUNT_SLOP) return mount.module;
    }
    return -1;
}
