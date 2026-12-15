import { IMPACT_BURST, IMPACT_MUZZLE, Rng, firingPeriod, type ShipView, type Snapshot } from "../sim/index.js";
import { DEFAULT_BURST_SPEED, EXPLOSIVE_YIELD, GunType } from "../sim/modules.js";
import { barrelLines } from "../render/barrels.js";
import type { Flashes } from "../render/flashes.js";

/**
 * A ship's guns drawn as though each had started firing a while ago and kept
 * on: its muzzle flashes, its rounds in flight and the shells bursting at the
 * end of their reach, or its beam burning. Nothing is simulated, as on the
 * Effects page: the ship stands still, rounds fly straight and nothing is hit.
 */

/** A battle step: how long a flash is kept past its life, as a battle keeps it. */
const STEP = 1 / 60;
/** Most rounds drawn for one gun, so a fast-firing one held a long time stays quick to draw. */
const MOST_ROUNDS = 400;

/**
 * Fill `snapshot`'s rounds and beams and `flashes` for `ship`, its gun `t`
 * having started firing `fired[t]` seconds before `snapshot.time`; one not
 * said, or said as 0 or less, has not fired.
 */
export function drawFiring(snapshot: Snapshot, flashes: Flashes, ship: ShipView, fired: readonly (number | null)[]): void {
    const design = ship.currentStructure;
    for (let t = 0; t < design.turrets.length; t++) {
        const since = fired[t];
        if (since === null || since === undefined || !(since > 0)) continue;
        const turret = design.turrets[t]!;
        const gun = turret.gun;
        const muzzles: { x: number; y: number; dx: number; dy: number }[] = [];
        barrelLines(ship, t, (x0, y0, x1, y1) => {
            const length = Math.hypot(x1 - x0, y1 - y0) || 1;
            muzzles.push({ x: x1, y: y1, dx: (x1 - x0) / length, dy: (y1 - y0) / length });
        });
        if (muzzles.length === 0) continue;
        const period = firingPeriod(gun);
        // A rail gun's barrels take turns; any other fires them all at once.
        const turns = gun.bankEnergy > 0;
        const shots = Math.min(MOST_ROUNDS, Math.floor(since / period) + 1);
        for (let k = 0; k < shots; k++) {
            const age = since - k * period;
            if (gun.type === GunType.Beam) {
                if (age > gun.beamOnTime) continue;
                for (const m of muzzles)
                    beam(snapshot, m.x, m.y, m.x + m.dx * turret.reach, m.y + m.dy * turret.reach, gun.calibre, gun.beamPower, ship.team);
                continue;
            }
            const from = turns ? [muzzles[k % muzzles.length]!] : muzzles;
            for (const m of from) shot(snapshot, flashes, ship, t, k, m, age, turret.reach);
        }
    }
}

/** One round fired `age` seconds ago from muzzle `m`: its flash, and it in flight or burst. */
function shot(
    snapshot: Snapshot,
    flashes: Flashes,
    ship: ShipView,
    t: number,
    k: number,
    m: { x: number; y: number; dx: number; dy: number },
    age: number,
    reach: number,
): void {
    const turret = ship.currentStructure.turrets[t]!;
    const gun = turret.gun;
    flash(flashes, snapshot.time, age, m.x, m.y, gun.muzzleEnergy, IMPACT_MUZZLE, 0, m.dx, m.dy);
    const vx = m.dx * gun.muzzleSpeed;
    const vy = m.dy * gun.muzzleSpeed;
    const flying = reach / gun.muzzleSpeed;
    if (age < flying) {
        round(snapshot, m.x + vx * age, m.y + vy * age, vx, vy, m.x, m.y, gun.calibre, ship.team);
        return;
    }
    // Spent at the end of its reach: a shell bursts there, solid shot flies on out of the picture.
    const burst = gun.burst;
    if (burst === null) return;
    const atX = m.x + vx * flying;
    const atY = m.y + vy * flying;
    const after = age - flying;
    const spec = ship.currentStructure.modules[turret.module]!.spec;
    const spread = spec.burstSpeed ?? DEFAULT_BURST_SPEED;
    flash(flashes, snapshot.time, after, atX, atY, (gun.roundMass - gun.casing) * EXPLOSIVE_YIELD, IMPACT_BURST, spread, 0, 0, vx, vy);
    // Spread over a disc in twins, as the sim bursts a shell, from a seed of the shot's own.
    const rng = new Rng(1 + t * 7919 + k);
    for (let f = 0; f + 1 < burst.fragments; f += 2) {
        const angle = rng.nextFloat() * 2 * Math.PI;
        const speed = spread * Math.sqrt(rng.nextFloat());
        for (const side of [1, -1]) {
            const fx = vx + side * Math.cos(angle) * speed;
            const fy = vy + side * Math.sin(angle) * speed;
            round(snapshot, atX + fx * after, atY + fy * after, fx, fy, atX, atY, burst.fragmentWidth, ship.team);
        }
    }
}

/** A flash of `kind` gone off `age` seconds before `now`, if it is still showing. */
function flash(
    flashes: Flashes,
    now: number,
    age: number,
    x: number,
    y: number,
    energy: number,
    kind: number,
    growth: number,
    dirX: number,
    dirY: number,
    vx = 0,
    vy = 0,
): void {
    const before = flashes.count;
    flashes.add(x + vx * age, y + vy * age, energy, kind, -1, 0, 0, vx, vy, growth, dirX, dirY);
    if (flashes.count === before) return;
    flashes.age[before] = age;
    flashes.born[before] = now - age;
    if (age - STEP >= flashes.kept[before]!) flashes.count = before;
}

function round(
    snapshot: Snapshot,
    x: number,
    y: number,
    vx: number,
    vy: number,
    fromX: number,
    fromY: number,
    width: number,
    team: number,
): void {
    room(snapshot, snapshot.projectileCount + 1, snapshot.beamCount);
    const i = snapshot.projectileCount++;
    snapshot.projectileX[i] = x;
    snapshot.projectileY[i] = y;
    snapshot.projectileStartX[i] = fromX;
    snapshot.projectileStartY[i] = fromY;
    snapshot.projectileVx[i] = vx;
    snapshot.projectileVy[i] = vy;
    snapshot.projectileWidth[i] = width;
    snapshot.projectileInside[i] = 0;
    snapshot.projectileTeam[i] = team;
    snapshot.projectileWreckage[i] = 0;
    snapshot.projectileFade[i] = 1;
}

function beam(snapshot: Snapshot, x0: number, y0: number, x1: number, y1: number, width: number, power: number, team: number): void {
    room(snapshot, snapshot.projectileCount, snapshot.beamCount + 1);
    const i = snapshot.beamCount++;
    snapshot.beamStartX[i] = x0;
    snapshot.beamStartY[i] = y0;
    snapshot.beamEndX[i] = x1;
    snapshot.beamEndY[i] = y1;
    snapshot.beamWidth[i] = width;
    snapshot.beamPower[i] = power;
    snapshot.beamTeam[i] = team;
}

/** Room in `snapshot` for `rounds` rounds and `beams` beams, keeping what it holds. */
function room(snapshot: Snapshot, rounds: number, beams: number): void {
    const grow = <T extends Float64Array | Int16Array | Uint8Array>(array: T, n: number): T => {
        if (array.length >= n) return array;
        const out = new (array.constructor as new (size: number) => T)(Math.max(n, array.length * 2, 16));
        out.set(array);
        return out;
    };
    snapshot.projectileX = grow(snapshot.projectileX, rounds);
    snapshot.projectileY = grow(snapshot.projectileY, rounds);
    snapshot.projectileStartX = grow(snapshot.projectileStartX, rounds);
    snapshot.projectileStartY = grow(snapshot.projectileStartY, rounds);
    snapshot.projectileVx = grow(snapshot.projectileVx, rounds);
    snapshot.projectileVy = grow(snapshot.projectileVy, rounds);
    snapshot.projectileWidth = grow(snapshot.projectileWidth, rounds);
    snapshot.projectileInside = grow(snapshot.projectileInside, rounds);
    snapshot.projectileTeam = grow(snapshot.projectileTeam, rounds);
    snapshot.projectileWreckage = grow(snapshot.projectileWreckage, rounds);
    snapshot.projectileFade = grow(snapshot.projectileFade, rounds);
    snapshot.beamStartX = grow(snapshot.beamStartX, beams);
    snapshot.beamStartY = grow(snapshot.beamStartY, beams);
    snapshot.beamEndX = grow(snapshot.beamEndX, beams);
    snapshot.beamEndY = grow(snapshot.beamEndY, beams);
    snapshot.beamWidth = grow(snapshot.beamWidth, beams);
    snapshot.beamPower = grow(snapshot.beamPower, beams);
    snapshot.beamTeam = grow(snapshot.beamTeam, beams);
}
