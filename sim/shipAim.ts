import { Bodies } from "./bodies.js";
import {
    aimRadiusOf,
    aspectAlong,
    chanceWanted,
    EVASION_ACCEL,
    lethalRadius,
    radiusOf,
    reachAgainst,
    type DesignTurret,
    type ShipDesign,
} from "./blueprint.js";
import { aimHeight, HEIGHTS, muzzleHeight, shipHeight, steepestDown } from "./heights.js";
import { BOTH_LAYERS, HULL_LAYER, moduleLayers, OWN_LAYERS, WEAPONS_LAYER } from "./hull.js";
import { DamageEffect } from "./damage.js";
import { lookFrom, score, seenCandidate, visibility } from "./targeting.js";
import { pushAcross } from "./swerve.js";
import {
    aimOffset,
    bodySpec,
    clawReach,
    BOTH_LAYERS_CALIBRE,
    DEFAULT_FUSE,
    isHullMount,
    mountGeometryOf,
    firesShells,
    type ModuleSpec,
    GunType,
    type GunStats,
    type ModuleKind,
    targetRateOf,
} from "./modules.js";
import { mountRethinkSeconds, nextLook } from "./rethink.js";
import { abs, angleDelta, atan2, cos, length, max, min, sin, sqrt } from "./math.js";
import { overriddenMount, placementOf, type Targeting } from "./doctrine.js";
import type { World } from "./world.js";
import type { SpatialGrid } from "./index.js";
import { MAX_BEAM_LENGTH } from "./beams.js";
import { gunScatter, MOST_STRAY } from "./scatter.js";
import { type Order, type Ships, NEUTRAL_TEAM, NO_TARGET, WHOLE_SHIP, bearing } from "./ships.js";

/** The candidate each target is looked at through, filled in afresh for each, so choosing allocates nothing. */
const SEEN = seenCandidate();

/**
 * Turrets: what each mount picks to shoot at and which part of it, where it
 * aims to meet it, and whether a friend or a rock is in the way of the shot.
 */

/**
 * How far ahead of a gun's muzzle a friendly stops it firing, in seconds of
 * the round's own flight.
 *
 * Short on purpose. A shell is slow enough and a battle wide enough that
 * asking "is a friend anywhere along where this round could go" would stop a
 * fleet firing at all; what this is for is the consort that has just drifted
 * across the muzzle, which is the case a gunner would actually notice. Beyond
 * it, a round is everyone's problem and the ship that flew into the line of
 * fire is the one that made the mistake.
 *
 * A beam gets no such allowance: it arrives instantly along its whole length,
 * so anything in the line *is* hit, and the cast is the beam itself.
 */
const FRIENDLY_LOOKAHEAD = 0.5;

/**
 * Nothing on this ship that this mount's doctrine will shoot at.
 *
 * Distinct from `WHOLE_SHIP`, which is a mount with no opinion about parts
 * firing at the hull: a ship is made of its modules, so a doctrine that has
 * refused every one left has refused the ship. Aiming at the hull instead
 * would hit exactly what was refused.
 */
const NOTHING_AIMABLE = -2;

/** What a doctrine thinks one kind of module is worth shooting at. */
function partWeight(doctrine: Targeting, kind: ModuleKind): number {
    if (kind === "core") return doctrine.coreWeight;
    if (kind === "engine") return doctrine.engineWeight;
    // A tank or a hold is shot at as plating until hitting one does something more.
    if (kind === "structure" || kind === "tank" || kind === "hold") return doctrine.structureWeight;
    return doctrine.gunWeight;
}

/**
 * Whether this doctrine would rather not damage some kind of module.
 *
 * The strongest of the three things an aim weight says, and the only one that
 * reaches the trigger: **above zero is destroy this, zero is leave it alone,
 * and below zero is mind not to hit it.** The first two are about what a
 * mount aims at; the third is about what it might hit by accident, so a mount
 * holding one waits until the part it chose is under the muzzle rather than
 * firing at anything on the hull.
 */
function refusesAnything(doctrine: Targeting): boolean {
    return doctrine.coreWeight < 0 || doctrine.engineWeight < 0 || doctrine.gunWeight < 0 || doctrine.structureWeight < 0;
}

/** Whether a doctrine has any opinion about which part of a ship to hit. */
function picksParts(doctrine: Targeting): boolean {
    return doctrine.coreWeight !== 0 || doctrine.engineWeight !== 0 || doctrine.gunWeight !== 0 || doctrine.structureWeight !== 0;
}

/**
 * Let every mount pick its own fight.
 *
 * Same doctrine as the hull's, asked from the mount's point of view: its
 * own gun's reach rather than the ship's best, and nothing it cannot train
 * on. A mount that has been wrecked chooses nothing, which is also what
 * takes its firing arc off the display.
 */
export function decideTurrets(ships: Ships, world: World, bodies: Bodies, i: number): void {
    const design = ships.designs[i]!;
    const indices = ships.turretIndex[i]!;
    const targets = ships.turretTarget[i]!;
    const aims = ships.turretAimModule[i]!;
    const schedule = ships.turretRethinkAt[i]!;
    const b = bodies.indexOf(ships.bodyIds[i]!);
    if (b < 0) return;

    const focus = focusOf(ships, i);
    // A secondary mount ignores orders, so converges on what doctrine chose.
    const ownFocus = ships.chosenOf(i);

    for (let t = 0; t < indices.length; t++) {
        // A mount another ship on this body works is that ship's to aim.
        if (!ships.ownsAt(i, b, design.turrets[t]!.module)) continue;
        // What it was fighting is dropped the moment that stops being a fight,
        // whatever its schedule says: a mount tracking a wreck, or a hulk, is
        // worse than a mount at rest, because it goes on shooting at it.
        const held = targets[t]!;
        if (held !== NO_TARGET && (ships.alive[held] !== 1 || ships.derelict[held] === 1 || !ships.hasControl(held))) {
            targets[t] = NO_TARGET;
            aims[t] = WHOLE_SHIP;
        }
        if (world.tick < schedule[t]!) continue;
        const mount = design.turrets[t]!;
        const layers = mountLayers(ships, i, mount);
        // A shell's fragments may land in either layer, so it can hurt a ship its own
        // layer would pass by.
        const hurts = firesShellsFrom(ships, i, mount) ? BOTH_LAYERS : layers;
        const usual = mountRethinkSeconds(mount.mount, mount.gun);
        schedule[t] = nextLook(schedule[t]!, world.tick, usual, targetRateOf(design.modules[mount.module]!.spec), world.dt);

        if (!(ships.left(i, b, mount.module, DamageEffect.FireRate) > 0)) {
            targets[t] = NO_TARGET;
            aims[t] = WHOLE_SHIP;
            continue;
        }

        const ti = indices[t]!;
        const doctrine = aimDoctrine(ships, i, mount);

        // Everything is measured from the gun rather than from the hull it is
        // bolted to. Metres, against gunnery range — but enough to order two
        // targets differently, which is what stops both beams piling onto the
        // same one when either could take it.
        locateMount(ships, bodies, b, mount);
        const gunX = ships.gunPoint.x;
        const gunY = ships.gunPoint.y;
        const gunVx = ships.gunPoint.vx;
        const gunVy = ships.gunPoint.vy;
        const barrel = ships.turrets.worldBearing(bodies, ti);
        const faceX = cos(barrel);
        const faceY = sin(barrel);

        ships.choice.begin();
        ships.maskedChoice.begin();
        ships.farChoice.begin();
        for (let e = 0; e < ships.alive.length; e++) {
            if (e === i || ships.alive[e] === 0) continue;
            if (ships.derelict[e] === 1 || !ships.hostile(i, e) || !ships.hasControl(e)) continue;
            const tb = bodies.indexOf(ships.bodyIds[e]!);
            if (tb < 0) continue;
            // An enemy hooked on shares this body, so the body's centre says
            // nothing about where it is: it is where the part this mount would
            // shoot at is.
            const hooked = tb === b;
            // So does one sharing a body with others, a friend or a rock.
            const shared = !hooked && sharesBody(ships, e, tb);
            let tx = bodies.x[tb]!;
            let ty = bodies.y[tb]!;
            if (!hooked && !canAimAt(ships, i, mount, hurts, e, tb)) {
                // A ship with nothing left this mount will shoot at is not a target
                // for it, however good it looks by every other measure.
                continue;
            }
            if (hooked || shared) {
                const part = aimModule(ships, bodies, i, mount, layers, e, gunX, gunY, hooked);
                if (part < 0) continue;
                partPoint(ships, bodies, tb, ships.designs[e]!, part);
                tx = ships.partAt.x;
                ty = ships.partAt.y;
            }
            // What it cannot point at or fire at yet is still worth tracking: the
            // gun is on it the moment the target, or the ship, moves round.
            const towards = bearing(gunX, gunY, tx, ty);
            const clear = ships.turrets.firesOn(bodies, ti, towards);
            const seen = lookFrom(
                bodies,
                gunX,
                gunY,
                gunVx,
                gunVy,
                faceX,
                faceY,
                tb,
                e,
                ships.designs[e]!.mass,
                !ships.isDisarmed(e),
                !ships.hasNoEngines(e),
                SEEN,
            );
            if (hooked || shared) {
                const partRange = length(tx - gunX, ty - gunY);
                seen.range = partRange;
                if (hooked) seen.closing = 0;
                seen.facing = partRange > 0 ? (faceX * (tx - gunX) + faceY * (ty - gunY)) / partRange : 1;
            }
            // Out of reach is tracked but never preferred to anything in reach,
            // and never fired on: proximity alone would let a mount shoot at
            // something far outside what its gun is good for all battle.
            //
            // Against *this* target's size rather than the one the doctrine
            // expects: a capital is worth shooting at from far further off than a
            // fighter. A doctrine that minds what it hits fires only on the part
            // it picked, so its reach is against that part.
            const against = reachOn(
                ships,
                i,
                mount,
                e,
                refusesAnything(doctrine) ? aimFor(ships, bodies, i, mount, layers, e, gunX, gunY, hooked) : WHOLE_SHIP,
            );
            // A hooked target is alongside, with nothing between to look past.
            if (!hooked && doctrine.sightWeight !== 0) seen.sight = visibility(bodies, gunX, gunY, b, tb);
            (seen.range > against ? ships.farChoice : clear ? ships.choice : ships.maskedChoice).offer(
                seen,
                score(doctrine, seen, against, design.mass, targets[t]!, mount.main ? focus : ownFocus),
            );
        }
        // Something it can fire at first; then what is in reach but behind its
        // own ship or out of its arc; then what it will be able to reach.
        targets[t] =
            ships.choice.ship !== NO_TARGET
                ? ships.choice.ship
                : ships.maskedChoice.ship !== NO_TARGET
                  ? ships.maskedChoice.ship
                  : ships.farChoice.ship;
        aims[t] = targets[t] === NO_TARGET ? WHOLE_SHIP : choosePart(ships, bodies, b, i, mount, layers, targets[t]!, gunX, gunY);
    }
}

/**
 * The part of a target a mount aims at, or the whole ship.
 *
 * The part, as a doctrine picks it, wherever that is worth shooting at.
 * Further out than that, when hitting any of the ship will do, the middle
 * of the ship: more of the shots land. A shell bursts into the hull layer,
 * so it can be aimed there too; solid shot in the weapons layer would pass
 * over the deck, and takes the part it can hit nearest the middle instead.
 */
export function choosePart(
    ships: Ships,
    bodies: Bodies,
    b: number,
    i: number,
    mount: DesignTurret,
    layers: number,
    target: number,
    gunX: number,
    gunY: number,
): number {
    const shells = firesShellsFrom(ships, i, mount);
    const tb = bodies.indexOf(ships.bodyIds[target]!);
    const hooked = tb === b;
    const part = aimFor(ships, bodies, i, mount, layers, target, gunX, gunY, hooked);
    if (part < 0 || hooked || sharesBody(ships, target, tb) || refusesAnything(aimDoctrine(ships, i, mount))) return part;
    const design = ships.designs[target]!;
    partPoint(ships, bodies, tb, design, part);
    const range = length(ships.partAt.x - gunX, ships.partAt.y - gunY);
    if (range <= reachFor(ships, i, mount, aimRadiusOf(design.modules[part]!))) return part;
    if (meetsWhole(ships, shells ? layers | HULL_LAYER : layers, target)) return WHOLE_SHIP;
    let middle = part;
    let nearest = Infinity;
    for (let k = 0; k < design.modules.length; k++) {
        if (!reaches(ships, layers, design, tb, target, k)) continue;
        const m = design.modules[k]!;
        const off = m.x * m.x + m.y * m.y;
        if (off < nearest) {
            nearest = off;
            middle = k;
        }
    }
    return middle;
}

/**
 * How far a mount will fire at a target, aiming at `part` of it: against
 * the size of what it will fire on, which is the whole ship unless its
 * doctrine minds what it hits, and as far out as its doctrine says.
 */
export function reachOn(ships: Ships, i: number, mount: DesignTurret, target: number, part: number): number {
    const design = ships.designs[target]!;
    const selective = refusesAnything(aimDoctrine(ships, i, mount)) && part >= 0 && part < design.modules.length;
    return reachFor(ships, i, mount, selective ? aimRadiusOf(design.modules[part]!) : sizeOf(ships, target));
}

/** The least of its design's reach a ship holds by (`reachAt`): closer, and its band is against the hull. */
const REACH_FLOOR = 0.25;

/**
 * How far ship `i` fights `target` from, metres, for the band it holds: its
 * design's reach, unless every main mount minds what it hits. Those fire only
 * as far as the part each is aimed at allows (`reachOn`), so the furthest of
 * those, a mount not aimed at a part of `target` counting its reach against
 * the whole of it; never less than `REACH_FLOOR` of the design's reach. A
 * main warhead or weapon engine keeps the design's reach.
 */
export function reachAt(ships: Ships, i: number, target: number): number {
    const design = ships.designs[i]!;
    if (design.mainWeaponEngines.length > 0) return design.reach;
    for (let w = 0; w < design.warheads.length; w++) if (design.warheads[w]!.main) return design.reach;
    const modules = ships.designs[target]!.modules.length;
    let reach = 0;
    let mounts = 0;
    for (let t = 0; t < design.turrets.length; t++) {
        const mount = design.turrets[t]!;
        if (!mount.main) continue;
        if (!refusesAnything(aimDoctrine(ships, i, mount))) return design.reach;
        mounts++;
        const aimed = ships.turretTarget[i]![t] === target ? ships.turretAimModule[i]![t]! : -1;
        const at = reachOn(ships, i, mount, target, aimed >= 0 && aimed < modules ? aimed : WHOLE_SHIP);
        if (at > reach) reach = at;
    }
    if (mounts === 0) return design.reach;
    return max(reach, REACH_FLOOR * design.reach);
}

/** How far a mount will fire at something of this radius, metres. */
export function reachFor(ships: Ships, i: number, mount: DesignTurret, radius: number): number {
    return reachAgainst(mount.gun, radius) * aimDoctrine(ships, i, mount).fireRange;
}

/**
 * Where a mount is and how fast that point is moving, into `gunPoint`.
 *
 * A mount out on a beam is carried round by its ship, so its velocity is
 * the hull's plus ω × r — the same term a round leaving it inherits.
 */
export function locateMount(ships: Ships, bodies: Bodies, b: number, mount: DesignTurret): void {
    const angle = bodies.angle[b]!;
    const rx = mount.mount.x * cos(angle) - mount.mount.y * sin(angle);
    const ry = mount.mount.x * sin(angle) + mount.mount.y * cos(angle);
    const spin = bodies.angularVel[b]!;
    ships.gunPoint.x = bodies.x[b]! + rx;
    ships.gunPoint.y = bodies.y[b]! + ry;
    ships.gunPoint.vx = bodies.vx[b]! - spin * ry;
    ships.gunPoint.vy = bodies.vy[b]! + spin * rx;
}

/**
 * Which part of a target to shoot at: the best-weighted module still worth
 * hitting, or the ship as a whole when the doctrine has no opinion.
 *
 * Ties go to whatever is nearest the gun — the gun itself, not its ship —
 * so a mount aiming for engines takes the engine on the near side rather
 * than shooting through the ship to reach one behind it. A module already
 * spent is no longer worth a round. Among parts of a kind, the doctrine's
 * part traits (`largePartWeight`) scale each by what it is beside the rest.
 */
export function aimModule(
    ships: Ships,
    bodies: Bodies,
    i: number,
    mount: DesignTurret,
    layers: number,
    target: number,
    fromX: number,
    fromY: number,
    hooked = false,
): number {
    const doctrine = aimDoctrine(ships, i, mount);
    // A mount in the hull layer with no opinion about parts shoots at the
    // hull. One in the weapons layer cannot: amidships is usually deck, which
    // its rounds pass over, so it always picks something in the weapons layer. Nor can one
    // hooked to its target, whose hull's middle may be its own.
    const anyPart = !picksParts(doctrine);
    const tb = bodies.indexOf(ships.bodyIds[target]!);
    if (tb < 0) return WHOLE_SHIP;
    // Nor one sharing its body with others, whose middle may be theirs.
    if (anyPart && meetsWhole(ships, layers, target) && !hooked && !sharesBody(ships, target, tb)) return WHOLE_SHIP;
    const design = ships.designs[target]!;
    const angle = bodies.angle[tb]!;
    const c = cos(angle);
    const s = sin(angle);

    // Counting neighbours, the ranking shifts as the ships move, so the part
    // it already holds keeps a margin: one barely better is not worth retraining for.
    const t = doctrine.clusterWeight === 0 ? -1 : ships.designs[i]!.turrets.indexOf(mount);
    const held = t >= 0 && ships.turretTarget[i]![t] === target ? ships.turretAimModule[i]![t]! : -1;
    const traits = hasTraits(doctrine);
    if (traits) measureParts(ships, layers, design, tb, target);
    let best = WHOLE_SHIP;
    let bestWeight = 0;
    let bestRange = 0;
    for (let k = 0; k < design.modules.length; k++) {
        if (!reaches(ships, layers, design, tb, target, k)) continue;
        const kindWeight = anyPart ? 1 : partWeight(doctrine, design.modules[k]!.spec.kind);
        // Only what this doctrine wants destroyed. Zero is not a poor ranking
        // but a different statement — *not worth a shot* — and the best of a
        // bad list would otherwise still be chosen however bad the list is.
        if (kindWeight <= 0) continue;
        const mx = bodies.x[tb]! + design.modules[k]!.x * c - design.modules[k]!.y * s;
        const my = bodies.y[tb]! + design.modules[k]!.x * s + design.modules[k]!.y * c;
        const own = traits ? kindWeight * (1 + partTraits(ships, bodies, doctrine, target, tb, k, mx, my, fromX, fromY)) : kindWeight;
        const range = length(mx - fromX, my - fromY);
        const weight =
            doctrine.clusterWeight === 0
                ? own
                : own +
                  (doctrine.clusterWeight / 100) * neighbours(ships, bodies, layers, target, tb, k, fromX, fromY, mount.gun, doctrine) +
                  (k === held ? HELD_PART_MARGIN * own : 0);
        if (best !== WHOLE_SHIP && (weight < bestWeight || (weight === bestWeight && range >= bestRange))) {
            continue;
        }
        best = k;
        bestWeight = weight;
        bestRange = range;
    }
    // Nothing left that this doctrine wants destroyed, so there is nothing
    // here to shoot at — not the hull either, since the hull is the modules
    // it has just passed over.
    return best === WHOLE_SHIP ? NOTHING_AIMABLE : best;
}

/** The share of its own aim weight a held part is preferred by, counting neighbours. */
const HELD_PART_MARGIN = 0.25;

function hasTraits(doctrine: Targeting): boolean {
    return (
        doctrine.largePartWeight !== 0 || doctrine.longRangeWeight !== 0 || doctrine.pointedWeight !== 0 || doctrine.weakPartWeight !== 0
    );
}

/** The best of a target's parts in reach, that `partTraits` measures each against. */
const PARTS = { size: 0, reach: 0, left: 0 };

/** Fill `PARTS` from the parts of `target` a mount in `layers` could land on. */
function measureParts(ships: Ships, layers: number, design: ShipDesign, tb: number, target: number): void {
    const mounts = mountsOf(design);
    PARTS.size = 0;
    PARTS.reach = 0;
    PARTS.left = Infinity;
    for (let k = 0; k < design.modules.length; k++) {
        if (!reaches(ships, layers, design, tb, target, k)) continue;
        PARTS.size = max(PARTS.size, aimRadiusOf(design.modules[k]!));
        const t = mounts[k]!;
        if (t >= 0) PARTS.reach = max(PARTS.reach, design.turrets[t]!.reach);
        const left = ships.damage.capacityLeft(tb, k);
        if (left > 0) PARTS.left = min(PARTS.left, left);
    }
}

/**
 * How much more module `k` of `target`, at `(mx, my)`, is worth than its
 * kind, as a share of its kind's weight (`largePartWeight`), for a gun at
 * `(fromX, fromY)`. `PARTS` must hold the target's, from `measureParts`.
 */
function partTraits(
    ships: Ships,
    bodies: Bodies,
    doctrine: Targeting,
    target: number,
    tb: number,
    k: number,
    mx: number,
    my: number,
    fromX: number,
    fromY: number,
): number {
    const design = ships.designs[target]!;
    const t = mountsOf(design)[k]!;
    let total = 0;
    if (doctrine.largePartWeight !== 0 && PARTS.size > 0) {
        total += doctrine.largePartWeight * (aimRadiusOf(design.modules[k]!) / PARTS.size);
    }
    if (doctrine.longRangeWeight !== 0 && t >= 0 && PARTS.reach > 0) {
        total += doctrine.longRangeWeight * (design.turrets[t]!.reach / PARTS.reach);
    }
    if (doctrine.pointedWeight !== 0 && t >= 0) {
        const ti = ships.turretIndex[target]?.[t];
        const range = length(fromX - mx, fromY - my);
        if (ti !== undefined && range > 0) {
            const barrel = ships.turrets.worldBearing(bodies, ti);
            total += doctrine.pointedWeight * max(0, (cos(barrel) * (fromX - mx) + sin(barrel) * (fromY - my)) / range);
        }
    }
    if (doctrine.weakPartWeight !== 0) {
        // A part with no record of what it can take is as weak as the weakest.
        const left = ships.damage.capacityLeft(tb, k);
        total += doctrine.weakPartWeight * (left > 0 && PARTS.left < Infinity ? PARTS.left / left : 1);
    }
    return total / 100;
}

/** Each module's mount on a design, by index into its turrets, or -1. */
const designMounts = new WeakMap<ShipDesign, Int32Array>();

function mountsOf(design: ShipDesign): Int32Array {
    let mounts = designMounts.get(design);
    if (mounts === undefined) {
        mounts = new Int32Array(design.modules.length).fill(-1);
        for (let t = 0; t < design.turrets.length; t++) mounts[design.turrets[t]!.module] = t;
        designMounts.set(design, mounts);
    }
    return mounts;
}

/**
 * What a miss at module `k` of `target`, on body `tb`, from a gun at
 * `(fromX, fromY)`, is likely to land on instead: the aim weight of each
 * other module it can reach, by how near it is across the line of fire,
 * falling to nothing a likely miss's width past touching it. That width is
 * the part's own size close in, and how far the target may jink in the
 * flight time further out. Modules the doctrine minds hitting count against.
 */
function neighbours(
    ships: Ships,
    bodies: Bodies,
    layers: number,
    target: number,
    tb: number,
    k: number,
    fromX: number,
    fromY: number,
    gun: GunStats,
    doctrine: Targeting,
): number {
    const design = ships.designs[target]!;
    const anyPart = !picksParts(doctrine);
    const c = cos(bodies.angle[tb]!);
    const s = sin(bodies.angle[tb]!);
    aimSpot(design, k, SPOT);
    const mx = bodies.x[tb]! + SPOT.x * c - SPOT.y * s;
    const my = bodies.y[tb]! + SPOT.x * s + SPOT.y * c;
    const range = length(mx - fromX, my - fromY);
    if (!(range > 0)) return 0;
    const dx = (mx - fromX) / range;
    const dy = (my - fromY) / range;
    const flight = gun.type === GunType.Beam || !(gun.muzzleSpeed > 0) ? 0 : range / gun.muzzleSpeed;
    const miss = aimRadiusOf(design.modules[k]!) + 0.5 * EVASION_ACCEL * flight * flight;
    let total = 0;
    for (let m = 0; m < design.modules.length; m++) {
        if (m === k || !reaches(ships, layers, design, tb, target, m)) continue;
        const module = design.modules[m]!;
        const weight = anyPart ? 1 : partWeight(doctrine, module.spec.kind);
        if (weight === 0) continue;
        aimSpot(design, m, SPOT);
        const ox = bodies.x[tb]! + SPOT.x * c - SPOT.y * s - mx;
        const oy = bodies.y[tb]! + SPOT.x * s + SPOT.y * c - my;
        const across = abs(ox * dy - oy * dx);
        const reach = miss + aimRadiusOf(module);
        if (across < reach) total += weight * (1 - across / reach);
    }
    return total;
}

/**
 * `aimModule` for ship `i`'s mount, looking past its own layer when that has
 * nothing to offer and it fires shells, whose fragments may land in either.
 */
export function aimFor(
    ships: Ships,
    bodies: Bodies,
    i: number,
    mount: DesignTurret,
    layers: number,
    target: number,
    fromX: number,
    fromY: number,
    hooked: boolean,
): number {
    const part = aimModule(ships, bodies, i, mount, layers, target, fromX, fromY, hooked);
    if (part !== NOTHING_AIMABLE || !firesShellsFrom(ships, i, mount)) return part;
    return aimModule(ships, bodies, i, mount, BOTH_LAYERS, target, fromX, fromY, hooked);
}

/** How big ship `t` is to anything aiming at it: its own radius, or what `locate` makes of it. */
export function sizeOf(ships: Ships, t: number): number {
    const bodies = ships.bodyStore;
    const tb = bodies === null ? -1 : bodies.indexOf(ships.bodyIds[t]!);
    return tb < 0 || !sharesBody(ships, t, tb) ? ships.designs[t]!.radius : ships.locate(bodies!, t, tb, ships.sizeAt).radius;
}

/** Whether ship `t` shares body `tb` with another ship or with rock it hooked on to. */
export function sharesBody(ships: Ships, t: number, tb: number): boolean {
    const pilots = ships.pilots[tb];
    if (pilots === null || pilots === undefined) return false;
    for (let k = 0; k < pilots.length; k++) if (pilots[k] !== t) return true;
    return false;
}

/**
 * Whether ship `t`, on body `tb`, shares it with a friend of ship `i`'s: then
 * `i` fires only with its barrel on the part of `t` it picked. Wreckage is no
 * friend, as in `friendlyInTheWay`, and nor is a rock.
 */
export function clingsToFriend(ships: Ships, i: number, t: number, tb: number): boolean {
    const pilots = ships.pilots[tb];
    if (pilots === null || pilots === undefined) return false;
    for (let k = 0; k < pilots.length; k++) {
        const p = pilots[k]!;
        if (p < 0 || p === t || p === i) continue;
        if (ships.team[p] === NEUTRAL_TEAM || ships.alive[p] !== 1 || ships.derelict[p] === 1) continue;
        if (!ships.hostile(i, p)) return true;
    }
    return false;
}

/**
 * Whether the line of fire, out to `range`, passes over a module of body `tb`
 * that a friend of ship `i`'s works, other than `target`, or near enough to one
 * that a round straying as far as `scatter` lets it would. The hull is taken
 * where a shot at `speed` meets it, drifted and turned: one that spins would
 * otherwise carry the friend into the line. A `speed` of 0 or less arrives at once.
 */
function crossesFriend(
    ships: Ships,
    bodies: Bodies,
    i: number,
    target: number,
    tb: number,
    range: number,
    scatter: number,
    speed: number,
): boolean {
    const pilots = ships.pilots[tb]!;
    const design = ships.designs[target]!;
    const x = ships.solution.x;
    const y = ships.solution.y;
    const dx = ships.solution.dirX;
    const dy = ships.solution.dirY;
    const own = bodies.indexOf(ships.bodyIds[i]!);
    const spin = bodies.angularVel[tb]!;
    const driftX = bodies.vx[tb]! - bodies.vx[own]! - ships.solution.vx;
    const driftY = bodies.vy[tb]! - bodies.vy[own]! - ships.solution.vy;
    for (let k = 0; k < design.modules.length && k < pilots.length; k++) {
        const p = pilots[k]!;
        if (p < 0 || p === target || p === i || ships.team[p] === NEUTRAL_TEAM || ships.hostile(i, p)) continue;
        if (ships.damage.spent(tb, k)) continue;
        partPoint(ships, bodies, tb, design, k);
        let ox = ships.partAt.x - x;
        let oy = ships.partAt.y - y;
        let along = ox * dx + oy * dy;
        if (speed > 0 && along > 0) {
            const flight = along / speed;
            const armX = ships.partAt.x - bodies.x[tb]!;
            const armY = ships.partAt.y - bodies.y[tb]!;
            // Round the arc it turns through, not off along the tangent.
            const c = cos(spin * flight) - 1;
            const s = sin(spin * flight);
            ox += driftX * flight + armX * c - armY * s;
            oy += driftY * flight + armX * s + armY * c;
            along = ox * dx + oy * dy;
        }
        if (along < 0 || along > range) continue;
        const across = ox * dy - oy * dx;
        const r = aimRadiusOf(design.modules[k]!) + MOST_STRAY * scatter * along;
        if (across * across < r * r) return true;
    }
    return false;
}

/** Where a shot meant for module `part` of a body is aimed, in the world, into `partAt` (`aimSpot`). */
export function partPoint(ships: Ships, bodies: Bodies, tb: number, design: ShipDesign, part: number): void {
    const angle = bodies.angle[tb]!;
    aimSpot(design, part, SPOT);
    ships.partAt.x = bodies.x[tb]! + SPOT.x * cos(angle) - SPOT.y * sin(angle);
    ships.partAt.y = bodies.y[tb]! + SPOT.x * sin(angle) + SPOT.y * cos(angle);
}

/** Where a shot meant for module `k` is aimed, in the design's frame, into `out`: its centre, or a hull weapon's block (`aimOffset`). */
export function aimSpot(design: ShipDesign, k: number, out: { x: number; y: number }): void {
    const module = design.modules[k]!;
    const back = aimOffset(module.spec);
    out.x = module.x + cos(module.angle) * back;
    out.y = module.y + sin(module.angle) * back;
}

const SPOT = { x: 0, y: 0 };

/**
 * Where a ram meant for module `k` steers for, in the design's frame, into
 * `out`: its centre, or the face of a hull weapon's or claw's block, which is
 * solid, unlike the gaps between the barrels, lenses or arms leaving it, and
 * as far out as anything solid of it.
 */
export function ramSpot(design: ShipDesign, k: number, out: { x: number; y: number }): void {
    const module = design.modules[k]!;
    const spec = module.spec;
    const block =
        spec.kind === "claw" ? bodySpec(spec).length - clawReach(spec) : isHullMount(spec.kind) ? mountGeometryOf(spec).blockLength : 0;
    const back = aimOffset(spec) + 0.5 * block;
    out.x = module.x + cos(module.angle) * back;
    out.y = module.y + sin(module.angle) * back;
}

/**
 * The module of `target`, on body `tb`, that ship `i`, on body `b`, rams: by
 * its doctrine's aim weights as a mount picks one, still standing; `WHOLE_SHIP`
 * for a doctrine with no opinion about parts, which goes for the middle.
 *
 * A part that stands up into the weapons layer is rammed from there, over the
 * deck, so it is worth going for only along a line no other such part of the
 * target stands across: a turret behind another is no turret to go for, and
 * passing over the hull to try again beats being spent on the wrong thing.
 * So the best of those with a clear line, nearest first; and only if none has
 * one, the best of the rest, held above the deck until a line opens. Below
 * its doctrine's `ramSelectiveFuel` it has not the fuel to come round for a
 * miss, and goes for the whole ship.
 */
export function ramPart(ships: Ships, bodies: Bodies, i: number, b: number, target: number, tb: number): number {
    const doctrine = ships.doctrines[i]!.targeting;
    if (!picksParts(doctrine)) return WHOLE_SHIP;
    const design = ships.designs[target]!;
    const c = cos(bodies.angle[tb]!);
    const s = sin(bodies.angle[tb]!);
    if (lowForAPass(ships, i, b)) return WHOLE_SHIP;
    const layers = shipLayers(ships, target);
    let best = WHOLE_SHIP;
    let bestRank = 0;
    let bestRange = 0;
    for (let k = 0; k < design.modules.length; k++) {
        if (ships.damage.spent(tb, k) || !ships.ownsAt(target, tb, k)) continue;
        const module = design.modules[k]!;
        const weight = partWeight(doctrine, module.spec.kind);
        if (weight <= 0) continue;
        const mx = bodies.x[tb]! + module.x * c - module.y * s;
        const my = bodies.y[tb]! + module.x * s + module.y * c;
        const tall = (moduleLayers(module, layers) & WEAPONS_LAYER) !== 0;
        // A clear line ranks above any blocked one, and then by weight.
        const blocked = tall && tallBetween(ships, bodies, b, tb, design, layers, k, mx, my);
        const rank = (blocked ? 0 : 1e9) + weight;
        const range = length(mx - bodies.x[b]!, my - bodies.y[b]!);
        if (best !== WHOLE_SHIP && (rank < bestRank || (rank === bestRank && range >= bestRange))) continue;
        best = k;
        bestRank = rank;
        bestRange = range;
    }
    return best;
}

/** Whether ship `i`, on body `b`, is down to its doctrine's `ramSelectiveFuel` of a full tank. */
function lowForAPass(ships: Ships, i: number, b: number): boolean {
    const share = ships.doctrines[i]!.approach.ramSelectiveFuel;
    const core = ships.designs[i]!.cores[0];
    if (!(share > 0) || core === undefined) return false;
    const held = ships.fuel.pieceHeld(b, core);
    const room = ships.fuel.pieceRoom(b, core);
    return held + room > 0 && held < share * (held + room);
}

/**
 * Whether a module of `design`, on body `tb`, other than `k`, stands up into
 * the weapons layer across the line from body `b` to `(x, y)`, within the
 * rammer's own radius of it.
 */
function tallBetween(
    ships: Ships,
    bodies: Bodies,
    b: number,
    tb: number,
    design: ShipDesign,
    layers: number,
    k: number,
    x: number,
    y: number,
): boolean {
    const fromX = bodies.x[b]!;
    const fromY = bodies.y[b]!;
    const dx = x - fromX;
    const dy = y - fromY;
    const span = dx * dx + dy * dy;
    if (!(span > 0)) return false;
    const c = cos(bodies.angle[tb]!);
    const s = sin(bodies.angle[tb]!);
    const own = bodies.radius[b]!;
    for (let m = 0; m < design.modules.length; m++) {
        if (m === k || ships.damage.spent(tb, m)) continue;
        const module = design.modules[m]!;
        if ((moduleLayers(module, layers) & WEAPONS_LAYER) === 0) continue;
        const mx = bodies.x[tb]! + module.x * c - module.y * s;
        const my = bodies.y[tb]! + module.x * s + module.y * c;
        // Nearest point of the line to it, and only short of the part aimed at.
        const along = ((mx - fromX) * dx + (my - fromY) * dy) / span;
        if (!(along > 0 && along < 1)) continue;
        const reach = radiusOf(module) + own;
        const ox = fromX + dx * along - mx;
        const oy = fromY + dy * along - my;
        if (ox * ox + oy * oy < reach * reach) return true;
    }
    return false;
}

/**
 * Whether ship `i` is ramming a part of `target` that stands up into the
 * weapons layer: a turret, a thick engine. It meets that there, so it does
 * not drop to the deck, and nothing thin between is in its way.
 */
export function ramsFromAbove(ships: Ships, i: number, target: number): boolean {
    const part = ships.ramPart[i]!;
    const module = part >= 0 ? ships.designs[target]?.modules[part] : undefined;
    return module !== undefined && module.weaponsLayer;
}

/**
 * Whether a round from this mount could land on module `k` of a target:
 * still standing, still the target's, and in a layer the mount fires in.
 */
export function reaches(ships: Ships, layers: number, design: ShipDesign, tb: number, target: number, k: number): boolean {
    if (ships.damage.spent(tb, k) || !ships.ownsAt(target, tb, k)) return false;
    return (moduleLayers(design.modules[k]!, shipLayers(ships, target)) & layers) !== 0;
}

/**
 * Whether a shot in these layers meets whatever it hits of this ship, so the
 * ship's centre is as good an aim point as any part: in the hull layer, at
 * a ship every module of which is in it.
 */
export function meetsWhole(ships: Ships, layers: number, target: number): boolean {
    const whole = shipLayers(ships, target);
    return (layers & HULL_LAYER) !== 0 && (whole === OWN_LAYERS || (whole & HULL_LAYER) !== 0);
}

/** The layers every module of this ship is in, or `OWN_LAYERS`: a fighter's, by whether it has committed. */
export function shipLayers(ships: Ships, i: number): number {
    if (!ships.designs[i]!.fighter) return OWN_LAYERS;
    return ships.committed[i] === 1 ? BOTH_LAYERS : WEAPONS_LAYER;
}

/**
 * The layers this mount's shots fly in. A fighter's fire in the layer it flies
 * in, or once committed in the hull layer, where it meets what it rams.
 */
export function mountLayers(ships: Ships, i: number, mount: DesignTurret): number {
    // Aimed up and down, it can hit anything.
    if (HEIGHTS.on) return BOTH_LAYERS;
    const whole = shipLayers(ships, i);
    if (whole !== OWN_LAYERS) return whole === BOTH_LAYERS ? HULL_LAYER : whole;
    if (!mount.hullLayer) return WEAPONS_LAYER;
    if (!ships.designs[i]!.modules[mount.module]!.weaponsLayer) return HULL_LAYER;
    // A thick hull beam fires a beam in each; a thick hull gun's slug is in both if it is big enough.
    return mount.gun.type === GunType.Beam || mount.gun.calibre >= BOTH_LAYERS_CALIBRE ? BOTH_LAYERS : HULL_LAYER;
}

/** How high the shot being looked at or fired leaves its muzzle, or NaN where heights are not told, and how much it climbs a metre. */
export const SHOT_LINE = { z: NaN, slope: 0 };

/**
 * Point `SHOT_LINE` from ship `i`'s mount `t` at the height of what it fires
 * at, or level with nothing to fire at. `speed` is its rounds', m/s, whose
 * climb is over the time they take to get there; 0 for a beam.
 */
export function aimUp(ships: Ships, bodies: Bodies, i: number, bodyIdx: number, t: number, target: number, speed: number): void {
    SHOT_LINE.z = NaN;
    SHOT_LINE.slope = 0;
    if (!HEIGHTS.on) return;
    const design = ships.designs[i]!;
    const module = design.turrets[t]!.module;
    SHOT_LINE.z = muzzleHeight(design, module, shipHeight(shipLayers(ships, i)));
    const tb = target === NO_TARGET ? -1 : bodies.indexOf(ships.bodyIds[target]!);
    if (tb < 0) return;
    const theirs = ships.designs[target]!;
    const part = aimPart(ships, bodies, i, t, target, tb);
    const m = part >= 0 ? theirs.modules[part] : undefined;
    const c = cos(bodies.angle[tb]!);
    const s = sin(bodies.angle[tb]!);
    const dx = bodies.x[tb]! + (m === undefined ? 0 : m.x * c - m.y * s) - ships.solution.x;
    const dy = bodies.y[tb]! + (m === undefined ? 0 : m.x * s + m.y * c) - ships.solution.y;
    const away = sqrt(dx * dx + dy * dy);
    if (!(away > 0)) return;
    const up = aimHeight(theirs, m === undefined ? -1 : part, shipHeight(shipLayers(ships, target))) - SHOT_LINE.z;
    // Closing on each other, there is less time to climb in.
    const closing = -((bodies.vx[tb]! - bodies.vx[bodyIdx]!) * dx + (bodies.vy[tb]! - bodies.vy[bodyIdx]!) * dy) / away;
    const hurry = speed > 0 && speed + closing > 0 ? (speed + closing) / speed : 1;
    SHOT_LINE.slope = max((up / away) * hurry, steepestDown(design, module));
}

/**
 * The layers what ship `i` throws from module `m` on body `b` starts in: the
 * module's own, but a committed fighter's in the hull layer, as its shots are.
 */
export function firedLayers(ships: Ships, i: number, b: number, design: ShipDesign, m: number): number {
    const layers = moduleLayers(design.modules[m]!, ships.pieceLayers(i, b, design, m));
    return layers === BOTH_LAYERS && design.fighter && ships.committed[i] === 1 ? HULL_LAYER : layers;
}

/** Whether this ship's mount fires shells, whose fragments may land in either layer. */
export function firesShellsFrom(ships: Ships, i: number, mount: DesignTurret): boolean {
    return firesShells(ships.designs[i]!.modules[mount.module]!.spec);
}

/**
 * Whether this mount's doctrine would shoot at anything still standing on
 * that ship, in a layer it can reach.
 *
 * Asked while choosing a target rather than after, because a ship a mount
 * may not fire at is not a worse target than the rest — it is not a target.
 * A mount that scored it anyway would pick it, train on it and hold its
 * fire, which is a gun taken out of the battle by its own doctrine.
 */
export function canAimAt(ships: Ships, i: number, mount: DesignTurret, layers: number, target: number, tb: number): boolean {
    const doctrine = aimDoctrine(ships, i, mount);
    const anyPart = !picksParts(doctrine);
    if (anyPart && meetsWhole(ships, layers, target)) return true;
    const design = ships.designs[target]!;
    for (let k = 0; k < design.modules.length; k++) {
        if (!reaches(ships, layers, design, tb, target, k)) continue;
        if (anyPart || partWeight(doctrine, design.modules[k]!.spec.kind) > 0) return true;
    }
    return false;
}

export function focusOf(ships: Ships, i: number): number {
    const given = ships.getCurrentOrder(i);
    return fights(given) ? given.target : ships.chosenOf(i);
}

/** What ship `i` has been told to fight; `NO_TARGET` for nothing. */
export function orderedFocus(ships: Ships, i: number): number {
    const given = ships.getCurrentOrder(i);
    return fights(given) ? given.target : NO_TARGET;
}

function fights(given: Order | undefined): given is Order {
    return (
        given !== undefined &&
        given.defend !== true &&
        given.errand === undefined &&
        given.flee !== true &&
        given.recover !== true &&
        given.probe === undefined
    );
}

/** A mount's doctrine on ship `i`, with what the ship has been told over it. */
export function aimDoctrine(ships: Ships, i: number, mount: DesignTurret): Targeting {
    const override = ships.overrides[i];
    if (override === undefined) return mount.targeting;
    const design = ships.designs[i]!;
    let cached = ships.mountDoctrines[i];
    if (cached === null || cached === undefined || cached.design !== design) {
        cached = { design, byMount: new Map() };
        ships.mountDoctrines[i] = cached;
    }
    let resolved = cached.byMount.get(mount);
    if (resolved === undefined) {
        const placement = placementOf(design.keys?.[design.modules[mount.module]?.index ?? -1]);
        resolved = overriddenMount(mount.targeting, mount.main, placement, override);
        cached.byMount.set(mount, resolved);
    }
    return resolved;
}

/**
 * What one mount is shooting at.
 *
 * An order given is an order obeyed by the main battery, so a main mount
 * that can train on the ordered target takes it; one that cannot is not left
 * idle for the sake of it, and fights what it can reach. A secondary mount
 * ignores orders, so a close-in gun goes on swatting whatever is about to
 * hit the ship. Otherwise this is whatever the mount picked for itself.
 */
export function turretAim(ships: Ships, bodies: Bodies, i: number, t: number): number {
    const current = ships.designs[i]!.turrets[t]!.main ? ships.getCurrentOrder(i) : undefined;
    // A friend to defend, fetch from or hide behind is not a target.
    const given = fights(current) ? current : undefined;
    let tracksGiven = false;
    if (given !== undefined && given.target !== NO_TARGET && ships.alive[given.target] === 1) {
        const tb = bodies.indexOf(ships.bodyIds[given.target]!);
        const b = bodies.indexOf(ships.bodyIds[i]!);
        if (tb >= 0 && b >= 0 && tb !== b) {
            const ti = ships.turretIndex[i]![t]!;
            locateMount(ships, bodies, b, ships.designs[i]!.turrets[t]!);
            const towards = bearing(ships.gunPoint.x, ships.gunPoint.y, bodies.x[tb]!, bodies.y[tb]!);
            if (ships.turrets.firesOn(bodies, ti, towards)) return given.target;
            tracksGiven = true;
        }
    }
    const own = ships.turretTarget[i]![t]!;
    if (own !== NO_TARGET && ships.alive[own] === 1) return own;
    // Nothing else to do: track the order where it may not fire, or cannot
    // point, so the gun is on it as it comes clear or round.
    return tracksGiven ? given!.target : NO_TARGET;
}

/**
 * Seconds until a round from ship `i`'s mount bursts: its fuse short of the
 * flight time to what it is aimed at. Never, with nothing to time it to, nor
 * at a target clinging to a friend, whom the spray would reach.
 */
export function fuseFor(ships: Ships, bodies: Bodies, i: number, turret: number, target: number, spec: ModuleSpec): number {
    const flight = ships.turrets.aimTime[turret]!;
    if (target === NO_TARGET || !(flight > 0) || !firesShells(spec)) return Infinity;
    if (clingsToFriend(ships, i, target, bodies.indexOf(ships.bodyIds[target]!))) return Infinity;
    const fuse = flight - (spec.fuse ?? DEFAULT_FUSE);
    return fuse > 0 ? fuse : 0;
}

/**
 * Whether a friendly hull is in the way of this shot.
 *
 * A straight cast from the muzzle along the barrel, at this instant and
 * ignoring everyone's velocity: a gun that tried to work out where its
 * friends will be would be solving the firing problem twice, and the answer
 * it wants is the crude one — is somebody *there*.
 *
 * The cast stops at the nearest hull, so an enemy between this gun and a
 * consort behind it is still shot at. Wreckage is not a friend however it
 * is painted: nothing controls it, and holding fire for it would make every
 * broken ship a shield. Nor is what this mount is shooting at, whoever's
 * side it is on — a ship told to fire on one of its own does so, because
 * this is a rule about what is *in the way* and not about who may be shot.
 */
export function friendlyInTheWay(
    ships: Ships,
    bodies: Bodies,
    grid: SpatialGrid,
    i: number,
    bodyIdx: number,
    gun: GunStats,
    reach: number,
    target: number,
    layers: number,
    scatter: number,
): boolean {
    // Never further than the shot itself goes: a consort beyond what this gun
    // is willing to shoot at is not in the way of anything, and a cast that
    // looked past it would hold fire for a ship in no danger — as well as
    // walking grid cells to learn nothing.
    // Out to the target, though, when a friend may be hooked to it: then it is no passer-by.
    const tb = target === NO_TARGET ? -1 : bodies.indexOf(ships.bodyIds[target]!);
    const shared = tb >= 0 && sharesBody(ships, target, tb);
    const lookahead = gun.type === GunType.Beam ? MAX_BEAM_LENGTH : shared ? reach : gun.muzzleSpeed * FRIENDLY_LOOKAHEAD;
    return friendAlong(ships, bodies, grid, i, bodyIdx, lookahead < reach ? lookahead : reach, target, layers, scatter, gun.muzzleSpeed);
}

/**
 * Whether a friend's module is across the line `ships.solution` gives, out to
 * `range`, in `layers`: `friendlyInTheWay`'s test once it knows how far a shot
 * goes, and a warhead's. Looked for down the barrel and as far to either side
 * as the shot's `scatter`, radians, may take it; and one sharing the target's
 * body, where a shot at `speed`, m/s, will meet it.
 */
export function friendAlong(
    ships: Ships,
    bodies: Bodies,
    grid: SpatialGrid,
    i: number,
    bodyIdx: number,
    range: number,
    target: number,
    layers: number,
    scatter: number,
    speed: number,
): boolean {
    const tb = target === NO_TARGET ? -1 : bodies.indexOf(ships.bodyIds[target]!);
    const shared = tb >= 0 && sharesBody(ships, target, tb);
    if (!(range > 0)) return false;
    // Clinging to a friend, a miss or a shell's spray lands on what lies behind: the friend must not.
    if (shared && clingsToFriend(ships, i, target, tb) && crossesFriend(ships, bodies, i, target, tb, range, scatter, speed)) return true;
    const x = ships.solution.dirX * range;
    const y = ships.solution.dirY * range;
    if (friendAcross(ships, bodies, grid, i, bodyIdx, target, layers, x, y, true)) return true;
    if (!(scatter > 0)) return false;
    const c = cos(MOST_STRAY * scatter);
    const s = sin(MOST_STRAY * scatter);
    return (
        friendAcross(ships, bodies, grid, i, bodyIdx, target, layers, x * c - y * s, x * s + y * c, false) ||
        friendAcross(ships, bodies, grid, i, bodyIdx, target, layers, x * c + y * s, y * c - x * s, false)
    );
}

/**
 * Whether the first hull a shot going (`dx`, `dy`) from `ships.solution` meets, in `layers`, is a friend's, or
 * a rock's where `rocks` count: a stray wasted on one does no harm.
 */
function friendAcross(
    ships: Ships,
    bodies: Bodies,
    grid: SpatialGrid,
    i: number,
    bodyIdx: number,
    target: number,
    layers: number,
    dx: number,
    dy: number,
    rocks: boolean,
): boolean {
    const hit = ships.lineOfFire;
    // A friend is only in the way of what it would stop.
    ships.hulls.castFrom(layers, -1, -1, SHOT_LINE.z, SHOT_LINE.slope);
    const found = grid.raycast(
        bodies,
        ships.solution.x,
        ships.solution.y,
        ships.solution.x + dx,
        ships.solution.y + dy,
        hit,
        bodyIdx,
        ships.hulls,
    );
    // Whose module it meets, not whose body: a friend hooked to the target is still in the way, and the target is not.
    const module =
        found && ships.hulls.describe(bodies, hit.bodyIndex, ships.solution.x, ships.solution.y, dx, dy) ? ships.hulls.module : -1;
    ships.hulls.reset();
    if (!found) return false;
    const pilots = ships.pilots[hit.bodyIndex];
    const other = module >= 0 && pilots !== null && pilots !== undefined ? pilots[module]! : ships.shipAt(bodies, hit.bodyIndex);
    if (other < 0 || other === i || other === target || ships.alive[other] !== 1) return false;
    if (!rocks && ships.team[other] === NEUTRAL_TEAM) return false;
    return ships.derelict[other] === 0 && !ships.hostile(i, other);
}

/**
 * Whether an asteroid is across this shot, short of `target`: the line the
 * round leaves on, out to the target's range. Checked against every rock's
 * bounding circle rather than by a cast, because there are few of them and
 * a shot is wasted on one however far down the line it is.
 */
export function rockInTheWay(ships: Ships, bodies: Bodies, bodyIdx: number, target: number): boolean {
    const tb = bodies.indexOf(ships.bodyIds[target]!);
    if (tb < 0) return false;
    const x = ships.solution.x;
    const y = ships.solution.y;
    const range = length(bodies.x[tb]! - x, bodies.y[tb]! - y);
    return rockBetween(ships, bodies, x, y, x + ships.solution.dirX * range, y + ships.solution.dirY * range, bodyIdx, tb);
}

/**
 * Whether an asteroid's bounding circle crosses the line from (`fromX`,
 * `fromY`) to (`toX`, `toY`). Never body `own` or `to`, which a ship moored
 * to a rock or a target clinging to one share, nor a rock the line starts
 * inside, which says nothing about which way is blocked.
 */
export function rockBetween(
    ships: Ships,
    bodies: Bodies,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    own: number,
    to: number,
): boolean {
    return blockingRock(ships, bodies, fromX, fromY, toX, toY, own, to) >= 0;
}

/**
 * `rockBetween`, naming the rock whose circle the line cuts deepest, or -1,
 * and leaving how deep in `blockDepth`: one through its middle, nothing at a graze.
 */
export function blockingRock(
    ships: Ships,
    bodies: Bodies,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    own: number,
    to: number,
): number {
    ships.blockDepth = 0;
    const dx = toX - fromX;
    const dy = toY - fromY;
    const lengthSq = dx * dx + dy * dy;
    if (!(lengthSq > 0)) return -1;
    let deepest = -1;
    for (let k = 0; k < ships.rockShipCount; k++) {
        const rock = ships.rockShips[k]!;
        if (ships.alive[rock] === 0) continue;
        const rb = bodies.indexOf(ships.bodyIds[rock]!);
        if (rb < 0 || rb === own || rb === to || bodies.ghost[rb] === 1) continue;
        const ox = bodies.x[rb]! - fromX;
        const oy = bodies.y[rb]! - fromY;
        const r = bodies.radius[rb]!;
        if (ox * ox + oy * oy < r * r) continue;
        const along = (ox * dx + oy * dy) / lengthSq;
        if (along <= 0 || along >= 1) continue;
        const px = ox - along * dx;
        const py = oy - along * dy;
        const depth = 1 - sqrt(px * px + py * py) / r;
        if (depth > ships.blockDepth) {
            ships.blockDepth = depth;
            deepest = rock;
        }
    }
    return deepest;
}

/**
 * Whether a hull on ship `i`'s side, under control, lies across the line from
 * its body `b` to (`toX`, `toY`), within its own radius of that hull's circle.
 * Never body `to`, nor a fighter, which will be elsewhere by the time it gets there.
 */
export function friendBetween(ships: Ships, bodies: Bodies, i: number, b: number, toX: number, toY: number, to: number): boolean {
    const fromX = bodies.x[b]!;
    const fromY = bodies.y[b]!;
    const dx = toX - fromX;
    const dy = toY - fromY;
    const lengthSq = dx * dx + dy * dy;
    if (!(lengthSq > 0)) return false;
    const mine = ships.designs[i]!.radius;
    for (let t = 0; t < ships.alive.length; t++) {
        if (t === i || ships.alive[t] !== 1 || ships.team[t] !== ships.team[i] || ships.designs[t]!.fighter || !ships.hasControl(t))
            continue;
        const ob = bodies.indexOf(ships.bodyIds[t]!);
        if (ob < 0 || ob === b || ob === to || bodies.ghost[ob] === 1) continue;
        const ox = bodies.x[ob]! - fromX;
        const oy = bodies.y[ob]! - fromY;
        const along = (ox * dx + oy * dy) / lengthSq;
        if (along <= 0 || along >= 1) continue;
        const r = bodies.radius[ob]! + mine;
        const px = ox - along * dx;
        const py = oy - along * dy;
        if (px * px + py * py < r * r) return true;
    }
    return false;
}

/** Note which ships are asteroids, once a step: there are few, and every pilot and gun asks. */
export function noteRocks(ships: Ships, tick: number): void {
    if (ships.rocksAt === tick) return;
    ships.rocksAt = tick;
    let count = 0;
    for (let t = 0; t < ships.alive.length; t++) {
        const rock = ships.alive[t] !== 0 && ships.isAsteroid(t);
        ships.rockFlag[t] = rock ? 1 : 0;
        if (rock) ships.rockShips[count++] = t;
    }
    ships.rockShipCount = count;
}

/** Train each of this ship's turrets on what it is fighting, leading it. */
export function trainOne(ships: Ships, bodies: Bodies, i: number): void {
    const indices = ships.turretIndex[i]!;
    const aiming = ships.turretAiming[i]!;
    const own = bodies.indexOf(ships.bodyIds[i]!);
    const mounts = ships.designs[i]!.turrets;
    for (let t = 0; t < indices.length; t++) {
        if (!ships.ownsAt(i, own, mounts[t]!.module)) continue;
        const ti = indices[t]!;
        const target = turretAim(ships, bodies, i, t);
        aiming[t] = NO_TARGET;
        if (target === NO_TARGET) {
            ships.turrets.returnToRest(ti);
            continue;
        }
        const tb = bodies.indexOf(ships.bodyIds[target]!);
        if (tb < 0) {
            ships.turrets.returnToRest(ti);
            continue;
        }
        // Tracked whether or not it is in reach, so the gun is already on it
        // when it closes; the trigger is held until it is (`allowSlack`).
        locateMount(ships, bodies, own, mounts[t]!);
        // Where on it: a part, when the doctrine has an opinion about parts and
        // that part is still there, and otherwise the ship.
        //
        // **The part's position, the hull's velocity.** A part does not travel
        // in the straight line a firing solution assumes: it goes round the
        // centre of mass, so extrapolating the ω × r it has right now sends the
        // aim point off on a tangent that grows with the square of the flight
        // time. Leading the *hull* instead is wrong by at most how far the part
        // sits from the centre of mass, whatever the flight time — metres,
        // against a lead measured in hundreds of them. It is the better
        // approximation for every shot long enough for the difference to
        // matter, and the tangent is worse for exactly those.
        //
        // The error it does leave — a part swinging round to the far side while
        // the round is in the air — grows with the hull's rate of turn and its
        // size, and those pull against each other: a ship large enough for the
        // offset to matter is one too heavy to spin quickly. It is also the
        // forgiving kind of error: an aim point held on the hull puts a round
        // that misses the part it was meant for into some other part of the
        // same ship, where a tangent that has run off the ship misses
        // altogether.
        const part = aimPart(ships, bodies, i, t, target, tb);
        // Nothing on it this mount will shoot at — including under an order,
        // which can say which ship to fight but cannot make a gun fire at the
        // one thing its doctrine refused. It stands down until it looks again,
        // by which time the battle or the target will have changed.
        if (part === NOTHING_AIMABLE) {
            ships.turrets.returnToRest(ti);
            continue;
        }
        aiming[t] = target;
        const point = aimPoint(ships, bodies, target, tb, part, ships.gunPoint.x, ships.gunPoint.y, POINT);
        let flight = ships.turrets.aimAt(bodies, ti, point.x, point.y, bodies.vx[tb]!, bodies.vy[tb]!, point.sweepVx, point.sweepVy);
        const careful = clingsToFriend(ships, i, target, tb);
        const doctrine = aimDoctrine(ships, i, mounts[t]!);
        // Where its push would carry it by the time the shot lands, were it kept up.
        const line = length(ships.turrets.aimDx[ti]!, ships.turrets.aimDy[ti]!);
        const push = line > 0 ? pushAcross(ships, target, ships.turrets.aimDx[ti]! / line, ships.turrets.aimDy[ti]! / line) : 0;
        const carried = flight > 0 ? 0.5 * push * flight * flight : 0;
        if (carried !== 0) {
            leadPush(ships, point, carried * PUSH_KEPT);
            flight = ships.turrets.aimAt(bodies, ti, point.x, point.y, bodies.vx[tb]!, bodies.vy[tb]!, point.sweepVx, point.sweepVy);
        }
        const scatter = mounts[t]!.gun.scatter > 0 ? gunScatter(ships, own, mounts[t]!) : 0;
        let slack = fireCone(
            ships,
            doctrine,
            target,
            part,
            point,
            ships.turrets.aimDx[ti]!,
            ships.turrets.aimDy[ti]!,
            flight,
            lethalRadius(mounts[t]!.gun, point.size) - point.size,
            scatter,
            careful,
        );
        // A part out near or past the edge of its cone is a shot it would wait on for ever: it aims no
        // further off the ship's middle than `AIM_INSIDE` of the way out to that edge.
        const off = abs(ships.slackOffset);
        if (off > AIM_INSIDE * slack) {
            pullTowardsMiddle(bodies, tb, point, 1 - (AIM_INSIDE * slack) / off);
            flight = ships.turrets.aimAt(bodies, ti, point.x, point.y, bodies.vx[tb]!, bodies.vy[tb]!, point.sweepVx, point.sweepVy);
            slack = fireCone(
                ships,
                doctrine,
                target,
                part,
                point,
                ships.turrets.aimDx[ti]!,
                ships.turrets.aimDy[ti]!,
                flight,
                lethalRadius(mounts[t]!.gun, point.size) - point.size,
                scatter,
                careful,
            );
        }
        // Where it aims is settled by where a hit is sure; how near that it must be is by the chance it will take.
        const chance = chanceWanted(mounts[t]!.gun);
        if (chance < 1) {
            slack = fireCone(
                ships,
                doctrine,
                target,
                part,
                point,
                ships.turrets.aimDx[ti]!,
                ships.turrets.aimDy[ti]!,
                flight,
                lethalRadius(mounts[t]!.gun, point.size) - point.size,
                scatter,
                careful,
                chance,
                abs(carried) / 2,
            );
        }
        ships.turrets.allowSlack(
            ti,
            slack,
            ships.slackOffset,
            reachOn(ships, i, mounts[t]!, target, part),
            fireRangeTo(ships, doctrine, part, point, careful),
        );
    }
}

/** How far out to the edge of its firing cone a mount aims, at most, from the middle of what it fires at: the rest is for its tracking. */
const AIM_INSIDE = 0.8;

/** Move `point` the share `by` of the way to the middle of what its ship presents, sweeping as the hull carries it. */
function pullTowardsMiddle(bodies: Bodies, tb: number, point: AimPoint, by: number): void {
    const rx = point.rx + (point.middleX - point.rx) * by;
    const ry = point.ry + (point.middleY - point.ry) * by;
    const spin = bodies.angularVel[tb]!;
    point.x += rx - point.rx;
    point.y += ry - point.ry;
    point.sweepVx = bodies.vx[tb]! - spin * ry;
    point.sweepVy = bodies.vy[tb]! + spin * rx;
    point.rx = rx;
    point.ry = ry;
}

/**
 * How much of a target's push a gun counts on it keeping up while the round
 * flies: ships in battle, evading or not, kept up 0.7 to 0.9 of it over 2 s,
 * and less over longer (DECISIONS.md 2026-12-26).
 */
const PUSH_KEPT = 0.75;

/** Move `point` and the ship about it `by` metres to the left of the line of fire: how far its push is taken to carry it. */
export function leadPush(ships: Ships, point: AimPoint, by: number): void {
    const dx = point.x - ships.gunPoint.x;
    const dy = point.y - ships.gunPoint.y;
    const range = length(dx, dy);
    if (!(range > 0)) return;
    point.x -= (dy * by) / range;
    point.y += (dx * by) / range;
}

/** What a mount aims at on a target, from `aimPoint`: world coordinates and metres. */
export interface AimPoint {
    /** The point it leads: the part, or the middle of what the ship presents. */
    x: number;
    y: number;
    /** How fast that point sweeps the sky, ω × r and all. */
    sweepVx: number;
    sweepVy: number;
    /** The point, and the middle of what the ship presents, from its centre of mass. */
    rx: number;
    ry: number;
    middleX: number;
    middleY: number;
    /** How far either side of its centre of mass it presents along the line, and its size. */
    near: number;
    far: number;
    size: number;
}

const POINT: AimPoint = { x: 0, y: 0, sweepVx: 0, sweepVy: 0, rx: 0, ry: 0, middleX: 0, middleY: 0, near: 0, far: 0, size: 0 };

/**
 * Where a mount at (`fromX`, `fromY`) aims on `target`, on body `tb`: at
 * `part`, or the ship's middle as it presents along the line of fire.
 *
 * **The part's position, the hull's velocity.** A part does not travel in
 * the straight line a firing solution assumes: it goes round the centre of
 * mass, so extrapolating the ω × r it has right now sends the aim point off on
 * a tangent that grows with the square of the flight time. Leading the *hull*
 * instead is wrong by at most how far the part sits from the centre of mass.
 * What the barrel has to keep up with is the part's own motion (`sweep`).
 */
export function aimPoint(
    ships: Ships,
    bodies: Bodies,
    target: number,
    tb: number,
    part: number,
    fromX: number,
    fromY: number,
    out: AimPoint,
): AimPoint {
    const design = ships.designs[target]!;
    let x = bodies.x[tb]!;
    let y = bodies.y[tb]!;
    let sweepVx = bodies.vx[tb]!;
    let sweepVy = bodies.vy[tb]!;
    let rx = 0;
    let ry = 0;
    if (part !== WHOLE_SHIP) {
        const angle = bodies.angle[tb]!;
        aimSpot(design, part, SPOT);
        rx = SPOT.x * cos(angle) - SPOT.y * sin(angle);
        ry = SPOT.x * sin(angle) + SPOT.y * cos(angle);
        const spin = bodies.angularVel[tb]!;
        x += rx;
        y += ry;
        sweepVx -= spin * ry;
        sweepVy += spin * rx;
    }
    // Sharing a body, the ship is the modules it works, not the body: one
    // stuck to a rock is a small thing on it, not the whole rock.
    let middleX = 0;
    let middleY = 0;
    let size = design.radius;
    const shared = sharesBody(ships, target, tb);
    if (shared) {
        const at = ships.locate(bodies, target, tb, ships.sizeAt);
        middleX = at.x - bodies.x[tb]!;
        middleY = at.y - bodies.y[tb]!;
        size = at.radius;
    }
    // What it can hit is the hull as it presents itself along the line of
    // fire, not its bounding circle: a long thin ship seen end on is only its
    // width, and its edges are not equally far from its centre of mass.
    const sight = atan2(y - fromY, x - fromX);
    let near = -size;
    let far = size;
    if (!shared) {
        aspectAlong(design, sight - bodies.angle[tb]!, aspect);
        near = aspect.near;
        far = aspect.far;
    }
    // The middle of what it presents, off its centre of mass for a lopsided
    // ship: what the cone is about, and what a gun aiming at the whole ship aims at.
    const across = (near + far) / 2;
    middleX -= sin(sight) * across;
    middleY += cos(sight) * across;
    if (part === WHOLE_SHIP && !shared) {
        x += middleX;
        y += middleY;
        rx = middleX;
        ry = middleY;
    }
    out.x = x;
    out.y = y;
    out.sweepVx = sweepVx;
    out.sweepVy = sweepVy;
    out.rx = rx;
    out.ry = ry;
    out.middleX = middleX;
    out.middleY = middleY;
    out.near = near;
    out.far = far;
    out.size = size;
    return out;
}

/**
 * How far off its lead (`aimX`, `aimY`) a mount aimed at `point` may fire,
 * radians, with `ships.slackOffset` its offset: what the target presents,
 * less how far it may have jinked by the time the shot arrives after
 * `flight`, so an aim on the edge at long range is a likely miss and the cone
 * narrows towards the middle as the flight grows. A burst `widens` it by that
 * many metres either side, and the weapon's own `scatter`, radians, narrows it.
 *
 * A gun content with less than a sure hit (`chanceWanted`) fires wherever its
 * round has that `chance`, taking the target as likely to be anywhere it could
 * have jinked to: so its cone widens with the flight instead. It runs past the
 * hull by no more than `either` metres, half the ground its push could carry it
 * over: a shot wide of one flying straight is only wasted.
 */
export function fireCone(
    ships: Ships,
    doctrine: Targeting,
    target: number,
    part: number,
    point: AimPoint,
    aimX: number,
    aimY: number,
    flight: number,
    widens: number,
    scatter: number,
    careful: boolean,
    chance = 1,
    either = 0,
): number {
    const strays = 0.5 * EVASION_ACCEL * flight * flight + scatter * length(aimX, aimY);
    const across = point.far - point.near;
    let cone = 0;
    if (flight >= 0 && across > 2 * (chance * strays - widens)) {
        cone = across / 2 - ((2 * chance - 1) * strays - widens);
        cone = min(cone, across / 2 + widens + either);
    }
    return firingSlack(ships, doctrine, target, part, aimX, aimY, point.rx - point.middleX, point.ry - point.middleY, cone, careful);
}

/**
 * How far off what a mount will fire on is: the part it picked if it minds
 * what it hits, and otherwise the ship, from its middle. Measured from
 * `ships.gunPoint`.
 */
export function fireRangeTo(ships: Ships, doctrine: Targeting, part: number, point: AimPoint, careful: boolean): number {
    const selective = (careful || refusesAnything(doctrine)) && part !== WHOLE_SHIP;
    return selective
        ? length(point.x - ships.gunPoint.x, point.y - ships.gunPoint.y)
        : length(point.x - point.rx + point.middleX - ships.gunPoint.x, point.y - point.ry + point.middleY - ships.gunPoint.y);
}

/** The presented aspect along a line of fire, filled by `aspectAlong`. */
const aspect = { near: 0, far: 0 };

/**
 * How far off its aim point a mount may fire and still do what its doctrine
 * asked, radians.
 *
 * **The angular size of what it is shooting at**, which is the whole of why
 * a fixed tolerance was wrong: a gun trained to within a twentieth of a
 * degree of the centre of a capital it could not miss was waiting for
 * nothing, while the same tolerance on a fighter two kilometres off is
 * looser than the target is wide.
 *
 * **Which thing has to be hit is the doctrine's own refusals, rather than a
 * setting of its own.** The question a gunner is asking is "would this shot
 * land on something I am allowed to shoot at", and the aim weights already
 * answer it. A doctrine that refuses nothing is allowed to hit any part of
 * that ship, so anywhere on the hull will do. One that refuses something is
 * not: the part it chose is the only piece it is sure of, so it holds until
 * that part is under the muzzle. A refusal therefore says two things at
 * once, and they are the same thing — *mind what you hit*.
 *
 * Where the ship will do, the cone is `radius` about the ship's middle (the
 * caller's: what the round can hit, less how far the target may jink before it lands), which is `partX`, `partY` short of the part, whatever part the aim
 * is on: `slackOffset` says how far that middle is off the aim point. A gun
 * aiming at a wing fires once anywhere on the hull is under the muzzle.
 * `careful` is a target sharing a body with a friend: only its part will do.
 *
 * Approximate on purpose, and in the forgiving direction: a bounding circle
 * is not a silhouette, so a target seen end-on is taken to be as wide as it
 * is long. What that costs is a shot sent at a ship that has presented its
 * bow, which is a shot at a ship rather than a shot at nothing. ROADMAP §12
 * holds the presented aspect, and with it the finer answer this
 * approximates — which of a target's *neighbouring* parts a stray shot
 * would land on, rather than whether any of them might be refused.
 */
export function firingSlack(
    ships: Ships,
    doctrine: Targeting,
    target: number,
    part: number,
    aimX: number,
    aimY: number,
    partX: number,
    partY: number,
    radius = ships.designs[target]!.radius,
    careful = false,
): number {
    ships.slackOffset = 0;
    const design = ships.designs[target]!;
    const range = length(aimX, aimY);
    if (!(range > 0)) return 0;

    // Selective, or clinging to a friend, so the part it picked is the whole of what it will accept.
    if ((careful || refusesAnything(doctrine)) && part !== WHOLE_SHIP) {
        return atan2(aimRadiusOf(design.modules[part]!), range);
    }

    // Otherwise the whole ship's cone, about its middle: where the aim is,
    // less where the part sits on the hull, led alike.
    const cx = aimX - partX;
    const cy = aimY - partY;
    const centre = length(cx, cy);
    if (!(centre > 0)) return 0;
    ships.slackOffset = angleDelta(atan2(aimY, aimX), atan2(cy, cx));
    return atan2(radius, centre);
}

/**
 * The part of its target this mount is aiming at, or `WHOLE_SHIP`.
 *
 * Checked here rather than trusted, because what was chosen may since have
 * been shot away or broken off — and a gun holding its aim on a module that
 * is no longer there would be pointing at empty space beside the ship. A
 * target that has just come apart renumbers its modules, so a mount may aim
 * at the wrong part of it until it next looks; that is a fraction of a
 * second of pointing at the same ship, which is why it is left alone.
 */
export function aimPart(ships: Ships, bodies: Bodies, i: number, t: number, target: number, targetBody: number): number {
    const mount = ships.designs[i]!.turrets[t]!;
    const doctrine = aimDoctrine(ships, i, mount);
    const part = ships.turretAimModule[i]![t]!;
    // The ship as a whole, chosen for this target: too far out for a part.
    if (part === WHOLE_SHIP && ships.turretTarget[i]![t] === target) return WHOLE_SHIP;
    const held =
        ships.turretTarget[i]![t] !== target ||
        part === WHOLE_SHIP ||
        part === NOTHING_AIMABLE ||
        part >= ships.designs[target]!.modules.length ||
        ships.damage.spent(targetBody, part)
            ? -1
            : part;
    if (held >= 0) return held;

    // Nothing usable held: the part has been shot away, or this is a target
    // the mount was ordered onto rather than one it chose. A doctrine with no
    // refusals can fall back on the hull, which is where a mount with no
    // opinion about parts aims anyway — if it fires in the hull layer. In the
    // weapons layer amidships is deck its rounds pass over.
    const hooked = targetBody === bodies.indexOf(ships.bodyIds[i]!);
    const layers = mountLayers(ships, i, mount);
    if (!refusesAnything(doctrine) && meetsWhole(ships, layers, target) && !hooked && !sharesBody(ships, target, targetBody))
        return WHOLE_SHIP;

    // One that *has* refused something cannot: a ship's centre is whatever is
    // amidships, which on most hulls is the plating a beam has just turned
    // down. So it chooses again from what is actually left, now, and only
    // stands down when the answer is that there is nothing it will shoot at.
    // The mount is already located by the caller.
    return aimFor(ships, bodies, i, mount, layers, target, ships.gunPoint.x, ships.gunPoint.y, hooked);
}
