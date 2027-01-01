import type { Flashes } from "../render/flashes.js";
import { flashesIn, lightIn, snapshotIn, turned, type Frame, type Point } from "../render/frame.js";
import { DEFAULT_LIGHT, type Light } from "../render/light.js";
import type { Sides } from "../render/teams.js";
import {
    blueprintOf,
    COMPANION_BULK,
    expandWithOrigins,
    fittingOf,
    isCompanionCore,
    moduleCentre,
    originOf,
    ROBOT_LOAD,
    ROBOT_VIEW_STRIDE,
    shedShare,
    Snapshot,
    type ModuleSpec,
    type ShipView,
    type Unbuilt,
} from "../sim/index.js";
import { moduleAt } from "./edit.js";

/** Whether module `m` of `ship`'s hull is one of its own: another ship or a wreck joined to it shares its hull. */
function ownParts(ship: ShipView): (m: number) => boolean {
    const { pieces } = ship.currentStructure;
    const own = pieces?.[ship.flownCore ?? -1];
    return (m) => own === undefined || pieces![m] === own;
}

/** Each part a ship in a battle is built to, by its key (`ShipDesign.keys`), with where it is on the hull, or -1 for not there. */
function builtTo(ship: ShipView): Map<string, number> {
    const now = ship.currentStructure;
    const keys = (ship.blueprint ?? now).keys ?? [];
    // Another it is joined to may be of the same design.
    const own = ownParts(ship);
    const at = new Map<string, number>(keys.map((key) => [key, -1]));
    now.modules.forEach((_, m) => {
        if (!own(m)) return;
        // A hull rebuilt or cut has no keys of its own: each part has those of the design it was compiled in.
        const { design, module } = originOf(now, m);
        // A part of an older design is coming down, whatever has its key in this one.
        if (design.keys === keys) at.set(keys[design.modules[module]!.index]!, m);
    });
    return at;
}

/** How much is left of each part a ship in a battle is built to, 1 whole to 0 for wrecked or gone, by its key. */
export function shipIntegrity(ship: ShipView): Map<string, number> {
    return new Map([...builtTo(ship)].map(([key, m]) => [key, m < 0 ? 0 : (ship.integrity[m] ?? 0)]));
}

/** The parts a ship in a battle is built to that its robots have still to build. */
export function stillToBuild(ship: ShipView): Unbuilt {
    const { modules } = ship.currentStructure;
    const unbuilt = new Map<string, "gone" | "part built">();
    for (const [key, m] of builtTo(ship)) {
        if (m < 0) unbuilt.set(key, "gone");
        else if (modules[m]!.shell !== undefined || (ship.fitted?.[m] ?? 1) < 1) unbuilt.set(key, "part built");
    }
    return unbuilt;
}

/** A part still on a ship that the design it is being built to leaves out. */
export interface ComingDown {
    /** As a layout writes it. */
    readonly part: ModuleSpec;
    /** How much is left of it, 1 whole to 0 for wrecked. */
    readonly left: number;
    /** What is standing of it, kg. */
    readonly standing: number;
    /** How much metal it holds, full, kg. */
    readonly holds: number;
}

/** What a ship in a battle has for a refit to be made from. */
export interface ShipMetal {
    /** In its holds and its robots', kg. */
    readonly aboard: number;
    /** What is standing of each part it is built to, kg, by key: its walls and fittings, less what damage has shed. */
    readonly standing: ReadonlyMap<string, number>;
    /** How much metal each of those holds, full, kg, by key. */
    readonly holds: ReadonlyMap<string, number>;
    /** How much of what is aboard its robots carry, kg. */
    readonly carried: number;
    /** How many robots its bays have. */
    readonly robots: number;
}

/** What is standing of module `m` of `ship`'s hull, kg. */
function standingOf(ship: ShipView, m: number): number {
    const { stats } = ship.currentStructure.modules[m]!;
    const fitted = (ship.fitted?.[m] ?? 1) * fittingOf(stats);
    const shed = shedShare(1 - (ship.integrity[m] ?? 1), 1) * (stats.structureMass + fittingOf(stats));
    return Math.max(0, stats.structureMass + fitted - shed);
}

/** What `ship`'s robots have in their own holds, home and out, kg. */
function carried(ship: ShipView): number {
    const load = (companion: boolean): number => (companion ? COMPANION_BULK : 1) * ROBOT_LOAD;
    let kg = 0;
    const docked = ship.docked ?? [];
    for (let k = 0; k < docked.length; k += 4)
        kg += docked[k + 2]! * load(isCompanionCore(ship.currentStructure.modules[docked[k]!]!.spec));
    const out = ship.robots ?? [];
    for (let k = 0; k < out.length; k += ROBOT_VIEW_STRIDE) kg += out[k + 4]! * load(out[k + 5] === 1);
    return kg;
}

/** The metal a ship in a battle has, in its holds, its robots' and its own hull. */
export function shipMetal(ship: ShipView): ShipMetal {
    const own = ownParts(ship);
    const loads = carried(ship);
    let aboard = loads;
    let robots = 0;
    ship.currentStructure.modules.forEach(({ spec, stats }, m) => {
        if (!own(m)) return;
        aboard += (ship.metal?.[m] ?? 0) * stats.metal;
        if (!isCompanionCore(spec)) robots += ship.bayRobots?.[m] ?? 0;
    });
    const built = [...builtTo(ship)];
    return {
        aboard,
        standing: new Map(built.map(([key, m]) => [key, m < 0 ? 0 : standingOf(ship, m)])),
        holds: new Map(built.map(([key, m]) => [key, m < 0 ? 0 : ship.currentStructure.modules[m]!.stats.metal])),
        carried: loads,
        robots,
    };
}

/** What a ship in a battle part way through a refit has still to take down. */
export function comingDown(ship: ShipView): ComingDown[] {
    const now = ship.currentStructure;
    const keys = (ship.blueprint ?? now).keys;
    const own = ownParts(ship);
    const parts: ComingDown[] = [];
    now.modules.forEach((_, m) => {
        const { design, module } = originOf(now, m);
        if (!own(m) || design.keys === keys) return;
        const blueprint = blueprintOf(design);
        // From its own layout, to the last bit: a refit keeps only what is laid out the same.
        const part = blueprint && expandWithOrigins(blueprint).modules[design.modules[module]!.index];
        if (part !== undefined)
            parts.push({ part, left: ship.integrity[m] ?? 0, standing: standingOf(ship, m), holds: now.modules[m]!.stats.metal });
    });
    return parts;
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
    /** All of it but the parts of the ship its design is drawn in place of. */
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
    const built = ship.blueprint ?? hull;
    const parts = built.modules.map((module) => module.spec);
    /** Whether part `m` is an older design's, coming down with nothing of this one's to go in its place. */
    const stays = (m: number): boolean => {
        const { design, module } = originOf(hull, m);
        const middle = moduleCentre(design.modules[module]!.spec);
        return design.keys !== built.keys && moduleAt(parts, middle.x, middle.y) < 0;
    };
    out.ships.forEach((view, i) => {
        // Only the design being drawn shows where it can fire.
        delete view.turretTrigger;
        delete view.turretTriggerReach;
        delete view.engineTriggerReach;
        delete view.warheadCones;
        if (seen.ships[i] !== ship) return;
        // A wreck joined to it may be its to draw; its own parts, icon and names give way to the design's.
        view.drawn = hull.modules.map((_, m) => (!own(m) || stays(m)) && view.drawn?.[m] !== false);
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
