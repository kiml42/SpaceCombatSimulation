import { Bodies } from "./bodies.js";
import { HEIGHTS } from "./heights.js";
import { BOTH_LAYERS, HULL_LAYER, WEAPONS_LAYER } from "./hull.js";
import { DamageEffect, IMPACT_MUZZLE, type Credit, type ImpactLog } from "./damage.js";
import { Claim, Resource } from "./supply.js";
import {
    chargeShare,
    DEFAULT_BURST_SPEED,
    DEFAULT_FRAGMENTS,
    DEFAULT_FUSE,
    firesShells,
    GAS_RECOIL,
    type GunStats,
    LANCE_LEAK,
    type ModuleSpec,
    GunType,
    shotCharge,
    shotFuel,
    shotMetal,
    volleyCharge,
} from "./modules.js";
import { Projectiles } from "./projectiles.js";
import { TurretState } from "./turrets.js";
import type { World } from "./world.js";
import type { BeamHits, Beams, SpatialGrid } from "./index.js";
import { BEAM_PLASMA, MAX_BEAM_LENGTH } from "./beams.js";
import * as shipSupply from "./shipSupply.js";
import * as shipBreakup from "./shipBreakup.js";
import * as shipAim from "./shipAim.js";
import { gunScatter, strayAngle } from "./scatter.js";
import { cos, sin } from "./math.js";
import { type Ships, NO_TARGET, type FireReport } from "./ships.js";

/**
 * Firing: rounds and beams leaving the muzzles of the mounts that are ready and
 * on target, plumes scorching what they land on, and guns reloading.
 */

/** The least a fragment flies, seconds, however short its fuse. */
const FRAGMENT_MIN_LIFE = 0.5;

/**
 * Seconds a round lives before expiring. At any muzzle velocity these guns
 * reach, this is tens of kilometres — far outside an engagement — so it is a
 * guard against rounds accumulating for ever, not a range limit.
 */
const ROUND_FLIGHT_TIME = 30;

/** Twice the lead, so a fragment outlives the burst's arrival at what it was aimed at. */
function fragmentLife(spec: ModuleSpec): number {
    const life = 2 * (spec.fuse ?? DEFAULT_FUSE);
    return life > FRAGMENT_MIN_LIFE ? life : FRAGMENT_MIN_LIFE;
}

const TIMER_SETTLE = 1e-9;

/**
 * Fire every gun that is loaded, on target and clear to shoot. Call after
 * the world has stepped and the index has been rebuilt. Given `log`, each
 * round fired is recorded at its muzzle, for a flash.
 */
export function fire(
    ships: Ships,
    world: World,
    projectiles: Projectiles,
    beams: Beams,
    grid: SpatialGrid,
    beamHits: BeamHits,
    log?: ImpactLog,
): FireReport {
    ships.tick = world.tick;
    const bodies = world.bodies;
    ships.bodyStore = bodies;
    shipAim.noteRocks(ships, world.tick);
    let projectilesFired = 0;
    let beamsFired = 0;

    for (let i = 0; i < ships.alive.length; i++) {
        if (ships.alive[i] === 0) continue;
        // A gun with nothing left to tell it what to shoot at holds its fire,
        // which is the same rule for a severed chunk and for a ship whose cores
        // have gone.
        if (!ships.hasControl(i)) continue;
        const design = ships.designs[i]!;
        const indices = ships.turretIndex[i]!;
        const aiming = ships.turretAiming[i]!;
        const timers = ships.cooldown[i]!;

        const turretStates = ships.turretStates[i]!;
        const barrels = ships.nextBarrelToFire[i]!;
        const bodyIdx = bodies.indexOf(ships.bodyIds[i]!);
        if (bodyIdx < 0 || ships.onSlipway(i, bodyIdx)) continue;

        // Recoil is accumulated across the ship's guns and applied once, after
        // all of them have fired. Applying it per gun would work only for a ship
        // with one: `fireFrom` gives a round the hull's velocity, so the second
        // gun's round would inherit a hull the first gun had already pushed, and
        // the salvo would quietly gain the momentum that ordering invented. A
        // broadside leaves together.
        let impulseX = 0;
        let impulseY = 0;
        let angularImpulse = 0;
        let loaded = false;

        for (let t = 0; t < indices.length; t++) {
            let state = turretStates[t]!;
            const gun = design.turrets[t]!.gun;
            let barrel = barrels[t]!;

            // What damage has left of this mount's rate of fire. A wrecked mount
            // stops where it is: it does not finish the shot it was committed to,
            // because there is no longer a gun to finish it with.
            if (!ships.ownsAt(i, bodyIdx, design.turrets[t]!.module)) continue;
            const rate = ships.left(i, bodyIdx, design.turrets[t]!.module, DamageEffect.FireRate);
            if (!(rate > 0)) {
                turretStates[t] = TurretState.Idle;
                timers[t] = 0;
                continue;
            }

            if (timers[t]! <= 0 && state != TurretState.Idle) {
                // the timer's run out, progress the state (except idle, which only progresses when ready to fire)
                if (state == TurretState.Reloading) {
                    // finished reloading -> idle & switch to the next barrel
                    state = turretStates[t] = TurretState.Idle;
                    barrel = barrels[t] = (barrel + 1) % gun.barrelCount;
                }
                if (state == TurretState.CommittedOn) {
                    // finished firing -> reload
                    state = turretStates[t] = TurretState.Reloading;
                    timers[t] = gun.cycleTime / rate;
                }
            }

            const ti = indices[t]!;
            ships.turrets.lit[ti] = state == TurretState.CommittedOn ? 1 : 0;
            if (state == TurretState.Reloading) continue; // Can't fire while reloading.

            // What this gun was trained on, rather than what it would pick now:
            // the hull has turned since, and a target chosen after the barrel
            // stopped moving is one the barrel is not pointing at.
            const target = aiming[t]!;

            // Told to hold its fire, it finishes only a shot already begun.
            if (ships.holdingFire[i] === 1 && state != TurretState.CommittedOn) continue;

            // skip if it's not ready to fire, and it's not committed to being on.
            if ((target === NO_TARGET || !ships.turrets.readyToFire(ti)) && state != TurretState.CommittedOn) continue;

            const lateralOffset = gun.barrelCount > 1 ? (barrel - (gun.barrelCount - 1) * 0.5) * gun.barrelSpacing : 0;

            ships.turrets.firingSolution(bodies, ti, ships.solution, lateralOffset);

            const scatter = gun.scatter > 0 ? gunScatter(ships, bodyIdx, design.turrets[t]!) : 0;
            shipAim.aimUp(ships, bodies, i, bodyIdx, t, target, gun.muzzleSpeed);

            // A burst already committed is seen through: the emitter is lit and
            // there is nothing to hold. Discipline is about pulling the trigger.
            if (
                (state != TurretState.CommittedOn &&
                    shipAim.friendlyInTheWay(
                        ships,
                        bodies,
                        grid,
                        i,
                        bodyIdx,
                        gun,
                        target === NO_TARGET ? design.turrets[t]!.reach : ships.turrets.fireReach[ti]!,
                        target,
                        shipAim.mountLayers(ships, i, design.turrets[t]!),
                        scatter,
                    )) ||
                (target !== NO_TARGET && shipAim.rockInTheWay(ships, bodies, bodyIdx, target))
            ) {
                continue;
            }

            if (gun.type == GunType.Projectile) {
                // Its round and fuel went in before and as it reloaded (`chamber`,
                // `recharged`). A rail gun fires a round down every rail at
                // once, once its bank holds them.
                const volley = gun.bankEnergy > 0;
                const rounds = volley ? gun.barrelCount : 1;
                if (!ships.isLoaded(bodyIdx, design.turrets[t]!)) continue;
                if (volley && ships.bank[i]![t]! < volleyCharge(gun)) continue;
                ships.metal.unload(bodyIdx, design.turrets[t]!.module);
                loaded = true;
                if (volley) ships.bank[i]![t] = ships.bank[i]![t]! - volleyCharge(gun);
                const fuse = design.modules[design.turrets[t]!.module]!.spec;
                for (let r = 0; r < rounds; r++) {
                    if (volley && gun.barrelCount > 1) {
                        ships.turrets.firingSolution(bodies, ti, ships.solution, (r - (gun.barrelCount - 1) * 0.5) * gun.barrelSpacing);
                    }
                    const stray = strayAngle(world.rng, scatter);
                    const c = cos(stray);
                    const s = sin(stray);
                    const dirX = ships.solution.dirX * c - ships.solution.dirY * s;
                    const dirY = ships.solution.dirX * s + ships.solution.dirY * c;
                    const round = projectiles.fireFrom(
                        bodies,
                        bodyIdx,
                        ships.solution.x,
                        ships.solution.y,
                        dirX * gun.muzzleSpeed + ships.solution.vx,
                        dirY * gun.muzzleSpeed + ships.solution.vy,
                        gun.calibre,
                        ROUND_FLIGHT_TIME,
                        gun.roundMass,
                        gun.muzzleEnergy,
                        0,
                        0,
                        design.turrets[t]!.module,
                        shipAim.mountLayers(ships, i, design.turrets[t]!),
                        shipAim.fuseFor(ships, bodies, i, ti, target, fuse),
                        fuse.burstSpeed ?? DEFAULT_BURST_SPEED,
                        fragmentLife(fuse),
                        firesShells(fuse) ? (fuse.fragments ?? DEFAULT_FRAGMENTS) : 0,
                        gun.casing,
                        firesShells(fuse) ? 1 - chargeShare(fuse.burstSpeed ?? DEFAULT_BURST_SPEED) : 1,
                    );
                    if (HEIGHTS.on) {
                        // As likely to stray up or down as to either side.
                        const slope = shipAim.SHOT_LINE.slope + strayAngle(world.rng, scatter);
                        projectiles.climb(round, shipAim.SHOT_LINE.z, slope * gun.muzzleSpeed);
                    }
                    projectiles.launch[round] = gun.muzzleEnergy / gun.roundMass;
                    projectiles.rail[round] = volley ? 1 : 0;
                    log?.push(ships.solution.x, ships.solution.y, gun.muzzleEnergy, IMPACT_MUZZLE, bodies, bodyIdx, 0, 0, 0, dirX, dirY);

                    // An impulse rather than a force: the round leaves within the step, so
                    // there is no interval to spread it over. A beam mount firing off the
                    // centreline also yaws its own hull, which is part of what an outrigger
                    // costs.
                    //
                    // Only the muzzle velocity recoils. The round also leaves carrying the
                    // tangential velocity of the mount it sat on, but that is momentum it
                    // already had while attached rather than anything the gun gave it, so
                    // the charge does not push back for it. The barrel's swing is
                    // motion the hull's momentum leaves out, so that does push back.
                    //
                    // The round was part of the hull's mass until it was loaded, so the
                    // hull's velocity it leaves with is momentum the hull no longer has.
                    // The propellant's gas pushes back too, and it leaves faster.
                    const impulse = (gun.roundMass + GAS_RECOIL * gun.propellant) * gun.muzzleSpeed;
                    const jx = -dirX * impulse - ships.solution.swingVx * gun.roundMass;
                    const jy = -dirY * impulse - ships.solution.swingVy * gun.roundMass;
                    impulseX += jx;
                    impulseY += jy;
                    angularImpulse += (ships.solution.x - bodies.x[bodyIdx]!) * jy - (ships.solution.y - bodies.y[bodyIdx]!) * jx;
                    projectilesFired++;
                }

                // A battered mount loads slower, which is the whole of what damage
                // does to a gun for now.
                timers[t] = gun.cycleTime / rate;

                turretStates[t] = TurretState.Reloading; // Projectile guns immediately reload after firing.

                ships.firedAt[i] = world.tick;
            } else {
                // One beam a layer, each with its share of the power: a thick
                // module takes both, and what is in one layer only takes its half
                // and lets the other go on past it, as a thick engine's flame does.
                const layers = shipAim.mountLayers(ships, i, design.turrets[t]!);
                const split = layers === BOTH_LAYERS && !HEIGHTS.on;
                for (let k = 0; k < (split ? 2 : 1); k++) {
                    const layer = split ? (k === 0 ? HULL_LAYER : WEAPONS_LAYER) : layers;
                    beams.fireFrom(
                        bodyIdx,
                        ships.solution.x,
                        ships.solution.y,
                        ships.solution.dirX,
                        ships.solution.dirY,
                        gun.calibre,
                        split ? gun.beamPower / 2 : gun.beamPower,
                        gun.plasmaReach > 0 ? BEAM_PLASMA : 0,
                        bodies,
                        grid,
                        beamHits,
                        ships.holedHulls,
                        design.turrets[t]!.module,
                        layer,
                        gun.plasmaReach > 0 ? gun.plasmaReach : MAX_BEAM_LENGTH,
                        shipAim.SHOT_LINE.z,
                        shipAim.SHOT_LINE.slope,
                    );
                }
                // A lance's jet pushes back for as long as it burns.
                if (gun.jetThrust > 0) {
                    const kick = gun.jetThrust * world.dt;
                    const jx = -ships.solution.dirX * kick;
                    const jy = -ships.solution.dirY * kick;
                    impulseX += jx;
                    impulseY += jy;
                    angularImpulse += (ships.solution.x - bodies.x[bodyIdx]!) * jy - (ships.solution.y - bodies.y[bodyIdx]!) * jx;
                }
                ships.firedAt[i] = world.tick;
                if (state == TurretState.Idle) {
                    // was idle before, now committed on for beamOnTime
                    turretStates[t] = TurretState.CommittedOn;
                    timers[t] = gun.beamOnTime;
                    ships.turrets.lit[ti] = 1;

                    beamsFired++; // only increment when going from idle to on.
                }
            }
        }

        // Lighter by what left, before what pushed it off acts on what remains.
        if (loaded) shipBreakup.settleMass(ships, bodies, bodyIdx);
        const mass = bodies.mass[bodyIdx]!;
        if (mass > 0 && (impulseX !== 0 || impulseY !== 0)) {
            bodies.vx[bodyIdx] = bodies.vx[bodyIdx]! + impulseX / mass;
            bodies.vy[bodyIdx] = bodies.vy[bodyIdx]! + impulseY / mass;
        }
        const inertia = bodies.inertia[bodyIdx]!;
        if (inertia > 0 && angularImpulse !== 0) {
            bodies.angularVel[bodyIdx] = bodies.angularVel[bodyIdx]! + angularImpulse / inertia;
        }
    }

    // Not left for whatever is looked at next.
    shipAim.SHOT_LINE.z = NaN;
    shipAim.SHOT_LINE.slope = 0;
    return { projectilesFired, beamsFired };
}

/**
 * Burn whatever every burning engine is pointed at.
 *
 * Driven after the index is rebuilt, like firing, and with the throttles the
 * pilot set before the world stepped: an engine damages what is behind it
 * now, where it is now.
 *
 * The thrust it burns with is what the engine is actually producing rather
 * than what it is rated at, so an engine that damage has already half killed
 * leaves a shorter, weaker flame — which is also the flame the renderer
 * draws, since `throttleOf` reports the same fraction. Given `log`, a flame
 * burning another body is logged against it.
 */
export function scorch(ships: Ships, world: World, grid: SpatialGrid, dt: number, credit?: Credit, log?: ImpactLog): void {
    const bodies = world.bodies;
    ships.bodyStore = bodies;

    for (let i = 0; i < ships.alive.length; i++) {
        if (ships.alive[i] === 0) continue;
        const bodyIdx = bodies.indexOf(ships.bodyIds[i]!);
        if (bodyIdx < 0) continue;
        const design = ships.designs[i]!;
        const throttles = ships.throttles[i]!;
        const landed = ships.landed[i]!;
        landed.fill(0);

        for (let t = 0; t < design.engines.length; t++) {
            const force = throttles[t]! * ships.exhaustOf(i, design, bodyIdx, t);
            if (!(force > 0)) continue;
            const layers = ships.pieceLayers(i, bodyIdx, design, design.engines[t]!.module ?? -1);
            ships.plumes.burn(design, t, force, ships.damage, bodies, bodyIdx, grid, ships.holedHulls, dt, landed, layers, credit, i, log);
        }
    }
}

/**
 * How much of a step's reload a gun gets through, 0 to 1: the share of the
 * step's charge its piece of hull could supply. A beam or a rail gun refills
 * from power over its reload; a powder gun's fuel was claimed whole when the
 * reload began (`chamber`), so it never holds one back. How far through its
 * first reload a gun sets out is what it readied before the battle
 * (`readying.ts`).
 */
export function recharged(ships: Ships, b: number, i: number, t: number, dt: number): number {
    if (ships.turretStates[i]![t] !== TurretState.Reloading) return 1;
    const mount = ships.designs[i]!.turrets[t]!;
    const gun = mount.gun;
    if (!(gun.cycleTime > 0)) return 1;
    // A rail gun's charge goes into its bank (`chargeBank`), not its loader.
    if (gun.bankEnergy > 0) return 1;
    // A lance not kept ready charges only while it is on target.
    if (waitsForTarget(ships, i, t) && !onTarget(ships, i, t)) return 0;
    const scale = (ships.damage.remaining(b, mount.module, DamageEffect.FireRate) * dt) / gun.cycleTime;
    return drawShare(ships, b, mount.module, gun, scale, ships.primed[i]!, t);
}

/**
 * Draw `scale` of a shot's fuel and charge for the mount at `module`, and say
 * what share of it there was. With `primed`, the fuel is what mount `t`
 * claimed for its round, and never short.
 */
function drawShare(ships: Ships, b: number, module: number, gun: GunStats, scale: number, primed?: Float64Array, t = -1): number {
    let share = 1;
    const want = shotFuel(gun) * scale;
    if (primed !== undefined) {
        const paid = primed[t]!;
        primed[t] = paid > want ? paid - want : 0;
    } else if (want > 0) {
        const allowed = shipSupply.allowed(ships, Resource.Fuel, b, module, Claim.Fire, want);
        const got = ships.fuel.feed(b, module, want < allowed ? want : allowed, ships.damage);
        shipSupply.took(ships, Resource.Fuel, b, module, Claim.Fire, got);
        share = got / want;
    }
    const charge = shotCharge(gun) * scale;
    if (charge > 0) {
        const allowed = shipSupply.allowed(ships, Resource.Charge, b, module, Claim.Fire, charge);
        const got = ships.power.draw(b, module, charge < allowed ? charge : allowed);
        shipSupply.took(ships, Resource.Charge, b, module, Claim.Fire, got);
        if (got / charge < share) share = got / charge;
    }
    return share;
}

/** Fill rail gun `t`'s bank towards full, as fast as its block charges it and its piece of hull has the power. */
function chargeBank(ships: Ships, b: number, i: number, t: number, dt: number): void {
    const mount = ships.designs[i]!.turrets[t]!;
    const gun = mount.gun;
    const room = gun.bankEnergy - ships.bank[i]![t]!;
    if (!(room > 0)) return;
    const rate = gun.bankPower * ships.damage.remaining(b, mount.module, DamageEffect.FireRate) * dt;
    const want = rate < room ? rate : room;
    if (!(want > 0)) return;
    const allowed = shipSupply.allowed(ships, Resource.Charge, b, mount.module, Claim.Fire, want);
    const got = ships.power.draw(b, mount.module, want < allowed ? want : allowed);
    shipSupply.took(ships, Resource.Charge, b, mount.module, Claim.Fire, got);
    ships.bank[i]![t] = ships.bank[i]![t]! + got;
}

/** Whether mount `t` is a plasma lance charged only once it is on target. */
function waitsForTarget(ships: Ships, i: number, t: number): boolean {
    const design = ships.designs[i]!;
    const spec = design.modules[design.turrets[t]!.module]?.spec;
    return spec !== undefined && spec.kind === "plasmaLance" && spec.ready !== true;
}

/** Whether mount `t` is trained on something it means to shoot. */
function onTarget(ships: Ships, i: number, t: number): boolean {
    return ships.turretAiming[i]![t] !== NO_TARGET && ships.turrets.readyToFire(ships.turretIndex[i]![t]!);
}

/**
 * A charged lance leaks its pulse's charge and fuel, `LANCE_LEAK` of each a
 * second; what its stores cannot make up, it loses, and has to charge again.
 */
function leak(ships: Ships, b: number, i: number, t: number, dt: number): void {
    const mount = ships.designs[i]!.turrets[t]!;
    const gun = mount.gun;
    const lost = LANCE_LEAK * dt;
    const kept = drawShare(ships, b, mount.module, gun, lost);
    if (kept >= 1) return;
    const rate = ships.damage.remaining(b, mount.module, DamageEffect.FireRate);
    ships.turretStates[i]![t] = TurretState.Reloading;
    ships.cooldown[i]![t] = (lost * (1 - kept) * gun.cycleTime) / (rate > 0 ? rate : 1);
}

/**
 * Claim what gun `t` lacks of its next shot's metal and the rest of its
 * reload's fuel from its piece of hull, all of it or none, and say whether it
 * has it all. A gun reloads only once it has, so one short of either waits
 * empty rather than stopping part way through, and an engine cannot burn the
 * fuel a reload has begun on.
 */
function chamber(ships: Ships, b: number, i: number, t: number): boolean {
    const mount = ships.designs[i]!.turrets[t]!;
    const metal = ships.isLoaded(b, mount) ? 0 : shotMetal(mount.gun);
    const fuel = fuelOwed(ships, b, i, t);
    if (metal > 0) {
        if (shipSupply.allowed(ships, Resource.Metal, b, mount.module, Claim.Fire, metal) < metal) return false;
        if (ships.metal.pieceHeld(b, mount.module) < metal) return false;
    }
    if (fuel > 0) {
        if (shipSupply.allowed(ships, Resource.Fuel, b, mount.module, Claim.Fire, fuel) < fuel) return false;
        if (ships.fuel.fed(b, mount.module, ships.damage) < fuel) return false;
    }
    if (metal > 0) {
        if (!ships.metal.load(b, mount.module, metal)) return false;
        shipSupply.took(ships, Resource.Metal, b, mount.module, Claim.Fire, metal);
    }
    if (fuel > 0) {
        const got = ships.fuel.feed(b, mount.module, fuel, ships.damage);
        shipSupply.took(ships, Resource.Fuel, b, mount.module, Claim.Fire, got);
        ships.primed[i]![t] = ships.primed[i]![t]! + got;
    }
    return true;
}

/** Below this share of a round's fuel, a claim is rounding error and not worth stopping for. */
const FUEL_SETTLE = 1e-9;

/**
 * Fuel gun `t` still lacks for the rest of its reload, kg: what is left of the
 * round's at the rate it reloads now, less what it has claimed. None for a
 * gun that is not reloading, that loads no fuel as it does, or a lance waiting for a target.
 */
function fuelOwed(ships: Ships, b: number, i: number, t: number): number {
    if (ships.turretStates[i]![t] !== TurretState.Reloading) return 0;
    const timer = ships.cooldown[i]![t]!;
    const mount = ships.designs[i]!.turrets[t]!;
    const gun = mount.gun;
    if (!(timer > 0) || !(gun.cycleTime > 0) || gun.bankEnergy > 0) return 0;
    // A lance that charges only on target claims nothing until it begins to.
    if (waitsForTarget(ships, i, t) && !onTarget(ships, i, t)) return 0;
    const whole = shotFuel(gun);
    const rate = ships.damage.remaining(b, mount.module, DamageEffect.FireRate);
    const owed = (whole * rate * timer) / gun.cycleTime - ships.primed[i]![t]!;
    return owed > whole * FUEL_SETTLE ? owed : 0;
}

/** Run down each of ship `i`'s mounts' reload, as far as its metal, power and fuel allow. */
export function reloadOne(ships: Ships, dt: number, bodies: Bodies, i: number): void {
    const timers = ships.cooldown[i]!;
    const b = bodies.indexOf(ships.bodyIds[i]!);
    const mounts = ships.designs[i]!.turrets;
    const fuelSpent = ships.fuel.spentMass(b);
    // The main battery first, so it has the power and fuel when there is not enough to go round.
    for (let pass = 0; pass < 2; pass++) {
        for (let t = 0; t < timers.length; t++) {
            if (mounts[t]!.main !== (pass === 0) || !ships.ownsAt(i, b, mounts[t]!.module)) continue;
            if (mounts[t]!.gun.bankEnergy > 0) chargeBank(ships, b, i, t, dt);
            if (!chamber(ships, b, i, t)) continue;
            if (timers[t]! > 0) {
                const remaining = timers[t]! - dt * recharged(ships, b, i, t, dt);
                timers[t] = remaining > TIMER_SETTLE ? remaining : 0;
            } else if (mounts[t]!.gun.plasmaReach > 0 && ships.turretStates[i]![t] === TurretState.Idle) {
                leak(ships, b, i, t, dt);
            }
        }
    }
    if (ships.fuel.spentMass(b) !== fuelSpent) shipBreakup.settleMass(ships, bodies, b);
}
