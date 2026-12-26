import type { Flashes } from "../render/flashes.js";
import { flashesIn, lightIn, snapshotIn, turned, type Frame, type Point } from "../render/frame.js";
import { DEFAULT_LIGHT, type Light } from "../render/light.js";
import type { Sides } from "../render/teams.js";
import { originOf, Snapshot, type ShipView } from "../sim/index.js";

/** Whether module `m` of `ship`'s hull is one of its own: joined to another ship, the two share a hull. */
function ownParts(ship: ShipView): (m: number) => boolean {
    const now = ship.currentStructure;
    const pieces = now.pieces;
    const own = pieces?.[ship.flownCore ?? -1];
    const others = new Set<number | undefined>(
        own === undefined ? [] : now.cores.map((core) => pieces![core]).filter((piece) => piece !== own),
    );
    return (m) => !others.has(pieces?.[m]);
}

/** How much is left of each part a ship in a battle is built to, 1 whole to 0 for wrecked or gone, by its key (`ShipDesign.keys`). */
export function shipIntegrity(ship: ShipView): Map<string, number> {
    const now = ship.currentStructure;
    const keys = (ship.blueprint ?? now).keys ?? [];
    // Another it is joined to may be of the same design.
    const own = ownParts(ship);
    const left = new Map<string, number>();
    now.modules.forEach((_, m) => {
        if (!own(m)) return;
        // A hull rebuilt or cut has no keys of its own: each part has those of the design it was compiled in.
        const { design, module } = originOf(now, m);
        // A part of an older design is coming down, whatever has its key in this one.
        if (design.keys === keys) left.set(keys[design.modules[module]!.index]!, ship.integrity[m] ?? 0);
    });
    return new Map(keys.map((key) => [key, left.get(key) ?? 0]));
}

/** Show `view`, a design being edited, as damaged as `integrity` has it, but for the modules a refit would build. */
export function wear(view: ShipView, integrity: ReadonlyMap<string, number>, built: readonly number[]): void {
    const { modules, keys } = view.currentStructure;
    modules.forEach((module, m) => {
        if (!built.includes(m)) view.integrity[m] = integrity.get(keys?.[module.index] ?? "") ?? 1;
    });
}

/** Where the frame `ship`'s blueprint is laid out in lies in the world: its hull may have been welded, cut or rebuilt since. */
export function designFrame(ship: ShipView): Frame {
    const now = ship.currentStructure;
    const built = ship.blueprint ?? now;
    const own = ownParts(ship);
    const c = Math.cos(ship.angle);
    const s = Math.sin(ship.angle);
    const at = (x: number, y: number, designX: number, designY: number, turn: number): Frame => {
        const angle = ship.angle + turn;
        const worldX = ship.x + x * c - y * s;
        const worldY = ship.y + x * s + y * c;
        return {
            x: worldX - (designX * Math.cos(angle) - designY * Math.sin(angle)),
            y: worldY - (designX * Math.sin(angle) + designY * Math.cos(angle)),
            angle,
        };
    };
    // By a part still standing where it was laid out, the core it is flown from first; an older design's if it has none of this one's.
    const parts = now.modules.map((_, m) => m).filter((m) => own(m) && now.modules[m]!.shell === undefined);
    if (ship.flownCore !== undefined) parts.unshift(ship.flownCore);
    const m = parts.find((each) => originOf(now, each).design.keys === built.keys) ?? parts[0];
    if (m === undefined) return at(0, 0, now.centreOfMassX, now.centreOfMassY, 0);
    const part = now.modules[m]!;
    const { design, module } = originOf(now, m);
    const laid = design.modules[module]!;
    return at(part.x, part.y, design.centreOfMassX + laid.x, design.centreOfMassY + laid.y, part.angle - laid.angle);
}

/** A battle held while a ship in it is redesigned, as seen from the frame that ship's blueprint is laid out in. */
export interface HeldBattle {
    readonly frame: Frame;
    /** All of it but the ship's own hull, which its design is drawn in place of. */
    readonly seen: Snapshot;
    readonly flashes: Flashes;
    readonly light: Light;
    readonly sides: Sides;
    readonly ship: ShipView;
    /** How fast the view of it was moving, m/s: its streaks are drawn against that. */
    readonly moving: Point;
}

/** The battle `seen` shows, held to redesign `ship` in it. */
export function heldBattle(
    seen: Snapshot,
    ship: ShipView,
    battle: { readonly flashes: Flashes; readonly light: Light | undefined; readonly sides: Sides; readonly moving: Point },
): HeldBattle {
    const frame = designFrame(ship);
    const out = snapshotIn(frame, seen);
    const own = ownParts(ship);
    const hull = ship.currentStructure;
    out.ships.forEach((view, i) => {
        // Only the design being drawn shows where it can fire.
        delete view.turretTrigger;
        delete view.turretTriggerReach;
        delete view.engineTriggerReach;
        delete view.warheadCones;
        if (seen.ships[i] !== ship) return;
        // A wreck joined to it may be its to draw; its own parts, icon and names give way to the design's.
        view.drawn = hull.modules.map((_, m) => !own(m) && view.drawn?.[m] !== false);
        view.riding = true;
        view.coreNames = hull.cores.map(() => null);
    });
    return {
        frame,
        seen: out,
        flashes: flashesIn(frame, battle.flashes),
        light: lightIn(frame, battle.light ?? DEFAULT_LIGHT),
        sides: battle.sides,
        ship,
        moving: turned(frame, battle.moving.x, battle.moving.y),
    };
}

/** `drawn`, a design as the editor shows it, in the middle of the battle its ship is in. */
export function amidBattle(drawn: Snapshot, battle: HeldBattle): Snapshot {
    const { seen, ship } = battle;
    const out = Object.assign(new Snapshot(), seen);
    const own = drawn.ships.slice(0, drawn.shipCount);
    // The craft it would set out with are in the battle already, if it has them; a ghost shows what a hangar would build.
    const ships = own.filter((view, i) => i === 0 || view.ghost !== undefined);
    for (const view of own) view.team = ship.team;
    if (own[0] !== undefined) {
        own[0].serial = ship.serial;
        if (ship.name !== undefined) own[0].name = ship.name;
    }
    out.ships = [...ships, ...seen.ships];
    out.shipCount = out.ships.length;
    // The editor's own shots after the battle's, saying no more of themselves than they do without one.
    const rounds = drawn.projectileCount;
    if (rounds > 0) {
        // With those that landed this step, which are kept after those still flying.
        const flown = seen.projectileCount + seen.spentProjectileCount;
        for (const field of ["projectileX", "projectileY", "projectileVx", "projectileVy", "projectileWidth"] as const)
            out[field] = joined(seen[field], flown, drawn[field], rounds);
        for (const field of ["projectileStartX", "projectileStartY", "projectileFade", "projectileLaunch", "projectileBurst"] as const)
            out[field] = seen[field].slice(0, flown);
        for (const field of ["projectileInside", "projectileWreckage", "projectileLayers", "projectileRail"] as const)
            out[field] = seen[field].slice(0, flown);
        out.projectileTeam = Int16Array.from({ length: flown + rounds }, (_, i) => (i < flown ? seen.projectileTeam[i]! : ship.team));
        out.projectileCount = flown + rounds;
        out.spentProjectileCount = 0;
    }
    const beams = drawn.beamCount;
    if (beams > 0) {
        for (const field of ["beamStartX", "beamStartY", "beamEndX", "beamEndY", "beamWidth", "beamPower", "beamReach"] as const)
            out[field] = joined(seen[field], seen.beamCount, drawn[field], beams);
        out.beamPlasma = new Uint8Array([...seen.beamPlasma.subarray(0, seen.beamCount), ...drawn.beamPlasma.subarray(0, beams)]);
        out.beamTeam = Int16Array.from({ length: seen.beamCount + beams }, (_, i) => (i < seen.beamCount ? seen.beamTeam[i]! : ship.team));
        const layers = new Uint8Array(seen.beamCount + beams);
        layers.set(seen.beamLayers.subarray(0, seen.beamCount));
        out.beamLayers = layers;
        out.beamCount = seen.beamCount + beams;
    }
    return out;
}

function joined(first: Float64Array, n: number, second: Float64Array, m: number): Float64Array<ArrayBuffer> {
    const out = new Float64Array(n + m);
    out.set(first.subarray(0, n));
    out.set(second.subarray(0, m), n);
    return out;
}
