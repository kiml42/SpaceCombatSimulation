import { MAX_BEAM_LENGTH } from "../sim/beams.js";
import { Bodies, IMPACT_BURST, IMPACT_MUZZLE, math, Turrets, type DesignWarhead, type ShipDesign, type Snapshot } from "../sim/index.js";
import { AIM_SLACK, gunsBearing, triggerHalfAngle } from "./preview.js";
import {
    backblastBearing,
    GunType,
    firingPeriod,
    WARHEAD_BACKBLAST_FRAGMENTS,
    WARHEAD_SIDE_FRAGMENTS,
    sprayBearing,
    warheadSideBearing,
    warheadSideGrade,
    warheadBurst,
} from "../sim/modules.js";
import { Flashes } from "../render/flashes.js";
import { HangarShow } from "./hangarShow.js";

const { cos, sin, min, max } = math;

/**
 * The selected module, shown doing its job: an engine burns, a gun fires.
 *
 * A module's figures are hard to feel. "9.4 rounds per minute" and "600" are
 * both just numbers until you watch the gun cycle, and an engine's share of
 * the ship's thrust is a plume's length rather than a fraction. This animates
 * exactly the figures already on the panel, so it adds nothing that is not
 * already claimed — the rate is the gun's `firingPeriod`, the rounds leave at its
 * `muzzleSpeed` and are its calibre wide, and the plume is drawn by the same
 * renderer from the same throttle a flying ship would report.
 *
 * **This is an animation and not a simulation, and the distinction is the
 * point.** Nothing is integrated, nothing collides, no round can hit anything
 * and the ship does not move however hard its engine burns. Rounds fly
 * straight, ignore gravity, and are forgotten when their time is up. The
 * editor's *test flight* — the thing that would put a ship in a scene and let
 * it fly — is a separate piece of work (ROADMAP.md §8, step 1), and this is
 * deliberately not a start on it: a straight line at a constant speed cannot
 * grow into one by accident.
 */

/** How long a round is kept before it is forgotten, seconds. */
export const ROUND_LIFETIME = 2.5;

/** Most rounds held at once, so a fast gun cannot grow the buffer without end. */
const MAX_ROUNDS = 256;

/** Steel, which sizes a warhead's fragment from its mass. */
const FRAGMENT_DENSITY = 7800;

/** Seconds for a selected engine to come up to full throttle, and to fall back. */
const SPOOL_TIME = 0.8;

/** Rounds in the air, as flat arrays so the snapshot can be filled without objects. */
interface Rounds {
    // Typed to a plain ArrayBuffer so they can be handed straight to a snapshot,
    // whose buffers are the same shape.
    x: Float64Array<ArrayBuffer>;
    y: Float64Array<ArrayBuffer>;
    vx: Float64Array<ArrayBuffer>;
    vy: Float64Array<ArrayBuffer>;
    width: Float64Array<ArrayBuffer>;
    age: Float64Array<ArrayBuffer>;
    count: number;
}

/**
 * Beams being shown, as flat arrays so the snapshot can be filled without
 * objects.
 *
 * A beam is not in flight the way a round is — it exists for as long as its
 * mount holds the trigger down and then stops — so what is stored is how much
 * of that dwell is left rather than how far it has travelled.
 */
interface Beams {
    // Typed to a plain ArrayBuffer so they can be handed straight to a snapshot,
    // whose buffers are the same shape.
    startX: Float64Array<ArrayBuffer>;
    startY: Float64Array<ArrayBuffer>;
    endX: Float64Array<ArrayBuffer>;
    endY: Float64Array<ArrayBuffer>;
    width: Float64Array<ArrayBuffer>;
    power: Float64Array<ArrayBuffer>;
    /** Seconds of dwell still to run. */
    remaining: Float64Array<ArrayBuffer>;
    /** 1 for a plasma lance's pulse. */
    plasma: Uint8Array<ArrayBuffer>;
    /** How far each was fired, metres. */
    reach: Float64Array<ArrayBuffer>;
    /** Which turret, and how far across its mount the barrel it left is, metres: it turns with them. */
    turret: Int32Array<ArrayBuffer>;
    lateral: Float64Array<ArrayBuffer>;
    count: number;
}

/** A bearing, body frame, for every gun to go for as it would an enemy there. */
export interface Aim {
    bearing: number;
}

export class Demonstration {
    /** Throttle each of the design's engines is showing, 0 to 1. */
    private throttles = new Float64Array(0);
    /** Seconds until each of the design's turrets fires its next round. */
    private cycles = new Float64Array(0);
    private rounds: Rounds = {
        x: new Float64Array(MAX_ROUNDS),
        y: new Float64Array(MAX_ROUNDS),
        vx: new Float64Array(MAX_ROUNDS),
        vy: new Float64Array(MAX_ROUNDS),
        width: new Float64Array(MAX_ROUNDS),
        age: new Float64Array(MAX_ROUNDS),
        count: 0,
    };
    private beams: Beams = {
        startX: new Float64Array(MAX_ROUNDS),
        startY: new Float64Array(MAX_ROUNDS),
        endX: new Float64Array(MAX_ROUNDS),
        endY: new Float64Array(MAX_ROUNDS),
        width: new Float64Array(MAX_ROUNDS),
        power: new Float64Array(MAX_ROUNDS),
        remaining: new Float64Array(MAX_ROUNDS),
        plasma: new Uint8Array(MAX_ROUNDS),
        reach: new Float64Array(MAX_ROUNDS),
        turret: new Int32Array(MAX_ROUNDS),
        lateral: new Float64Array(MAX_ROUNDS),
        count: 0,
    };
    /** Whether each turret is being shown, for whether a lance's lightning is. */
    private shown = new Uint8Array(0);
    /** Seconds shown, which a lance's lightning is drawn at. */
    private clock = 0;
    /** Which barrel of each turret fires next, so a multi-barrel mount alternates. */
    private barrels = new Int32Array(0);
    /**
     * The design's mounts as the battle's own `Turrets` slews them, on a body
     * at the origin facing along +x, so body frame and world are one: each
     * comes round at its rate, the way its arc allows, stops at an end, and
     * will not fire into its own ship. Rebuilt for each design.
     */
    private mounts = new Turrets(8);
    private body = new Bodies(1);
    private mountsFor: ShipDesign | null = null;
    /** Each turret's index in `mounts`. */
    private mountIndex: number[] = [];
    private reaction = new Float64Array(1);
    /** Whether the guns are going for a bearing, so their cones are the ones they fire in. */
    private aiming = false;
    /** Muzzle flashes, drawn as a battle's are. */
    readonly flashes = new Flashes();
    /** The selected hangars, letting their craft out and taking them back in. */
    private hangars = new HangarShow();
    /** The turrets that have fired a round since this was last emptied, for the sound of it. */
    readonly fired: number[] = [];
    /**
     * The modules of warheads that have gone off at the rosette's bearing, not
     * drawn until it lets go. Never for one only selected, which would leave
     * nothing to edit.
     */
    private gone = new Set<number>();

    /**
     * Whether there is anything to keep drawing for.
     *
     * What the page uses to decide whether to ask for another frame: an editor
     * that runs an animation loop while nothing is animating is burning a
     * laptop's battery to redraw the same picture.
     *
     * It has to mean *something to show* rather than *something moving*, and the
     * difference is not pedantic — both of the cases it covers were bugs. The
     * first frame after a selection arrives with no elapsed time, so nothing has
     * moved yet and an engine would never start spooling; and a selected gun
     * between shots has nothing in the air, so a slow one would stop being drawn
     * before it ever fired.
     */
    get running(): boolean {
        return this.busy;
    }

    private busy = false;

    /** Forget everything, for when a different ship is opened. */
    reset(): void {
        this.busy = false;
        this.fired.length = 0;
        this.throttles = new Float64Array(0);
        this.cycles = new Float64Array(0);
        this.barrels = new Int32Array(0);
        this.mountsFor = null;
        this.shown = new Uint8Array(0);
        this.clock = 0;
        this.rounds.count = 0;
        this.beams.count = 0;
        this.flashes.clear();
        this.gone.clear();
        this.hangars.reset();
    }

    /**
     * Advance by `dt` wall seconds, with `selected` the layout indices of the
     * modules currently selected, and `aim` a bearing on the attack rosette
     * every gun slews to, firing once it is on it.
     *
     * Wall seconds, not simulated ones: this is a picture of a module rather
     * than a state of the world, so there is nothing here that has to be
     * reproducible and nothing that a fixed step would buy.
     */
    step(design: ShipDesign, selected: readonly number[], dt: number, aim: Aim | null = null): void {
        this.fit(design);
        let busy = false;
        this.clock += dt;
        // Aged before this frame's shots are added, which are born now.
        this.flashes.step(dt);

        for (let t = 0; t < design.engines.length; t++) {
            const module = design.modules[this.engineModule(design, t)];
            const wanted = module !== undefined && selected.includes(module.index) ? 1 : 0;
            const step = dt / SPOOL_TIME;
            const at = this.throttles[t]!;
            this.throttles[t] = wanted > at ? min(1, at + step) : max(0, at - step);
            if (wanted > 0 || this.throttles[t]! > 0) busy = true;
        }

        // The trigger cone is on the bearing at once; the barrel comes round to it.
        for (let t = 0; t < design.turrets.length; t++) {
            const ti = this.mountIndex[t]!;
            if (aim !== null) {
                this.mounts.commandWorldBearing(this.body, ti, aim.bearing);
                // At least the pointer's own slack, or a gun that does not train never meets it.
                this.mounts.allowSlack(ti, max(triggerHalfAngle(design, t), AIM_SLACK));
            } else {
                this.mounts.returnToRest(ti);
            }
        }
        // A mount burning a beam is lit, so it stops at the edge of its own ship rather than sweep across it.
        this.mounts.lit.fill(0);
        for (let i = 0; i < this.beams.count; i++) {
            const ti = this.mountIndex[this.beams.turret[i]!];
            if (ti !== undefined) this.mounts.lit[ti] = 1;
        }
        this.mounts.step(dt, this.body, this.reaction);
        for (let i = 0; i < this.beams.count; i++) this.placeBeam(design, i);
        this.aiming = aim !== null;

        for (let t = 0; t < design.turrets.length; t++) {
            const turret = design.turrets[t]!;
            const module = design.modules[turret.module];
            const ti = this.mountIndex[t]!;
            if (this.mounts.rate[ti] !== 0 || this.mounts.onTarget[ti] === 0) busy = true;
            this.shown[t] = 0;
            const aimed = aim !== null;
            // Aimed, it fires as the battle's would: only on target and clear of its own ship.
            const firing = aimed ? this.mounts.readyToFire(ti) : module !== undefined && selected.includes(module.index);
            if (aimed) busy = true;
            // The reload runs on whether or not it is firing, so moving the aim does not reload it.
            if (!firing) {
                this.cycles[t] = max(0, this.cycles[t]! - dt);
                if (this.cycles[t]! > 0) busy = true;
                continue;
            }
            this.shown[t] = 1;
            const cycle = firingPeriod(turret.gun);
            if (!(cycle > 0)) continue;
            // A gun waiting out a long cycle is still being shown, even with nothing
            // in the air to prove it.
            busy = true;
            this.cycles[t] = this.cycles[t]! - dt;
            // One round per cycle elapsed, and never more than one per frame: a gun
            // whose cycle is shorter than a frame is drawn as fast as the display
            // can show rather than in a burst that arrives together.
            if (this.cycles[t]! <= 0) {
                this.cycles[t] = cycle;
                this.fire(design, t);
            }
        }

        // A warhead the aim falls inside goes off, once, and is gone until the aim lets go.
        if (aim === null) this.gone.clear();
        else {
            const bearing = gunsBearing(design, aim.bearing).warheads;
            design.warheads.forEach((head, w) => {
                if (bearing[w] !== true || this.gone.has(head.module)) return;
                this.gone.add(head.module);
                this.burst(design, head);
                busy = true;
            });
        }

        const rounds = this.rounds;
        for (let i = rounds.count - 1; i >= 0; i--) {
            rounds.x[i] = rounds.x[i]! + rounds.vx[i]! * dt;
            rounds.y[i] = rounds.y[i]! + rounds.vy[i]! * dt;
            rounds.age[i] = rounds.age[i]! + dt;
            if (rounds.age[i]! < ROUND_LIFETIME) continue;
            // Swap the last round into the gap rather than shifting the rest down.
            const last = --rounds.count;
            rounds.x[i] = rounds.x[last]!;
            rounds.y[i] = rounds.y[last]!;
            rounds.vx[i] = rounds.vx[last]!;
            rounds.vy[i] = rounds.vy[last]!;
            rounds.width[i] = rounds.width[last]!;
            rounds.age[i] = rounds.age[last]!;
        }

        const beams = this.beams;
        for (let i = beams.count - 1; i >= 0; i--) {
            beams.remaining[i] = beams.remaining[i]! - dt;
            if (beams.remaining[i]! > 0) continue;
            // Swap the last beam into the gap rather than shifting the rest down.
            const last = --beams.count;
            beams.startX[i] = beams.startX[last]!;
            beams.startY[i] = beams.startY[last]!;
            beams.endX[i] = beams.endX[last]!;
            beams.endY[i] = beams.endY[last]!;
            beams.width[i] = beams.width[last]!;
            beams.power[i] = beams.power[last]!;
            beams.remaining[i] = beams.remaining[last]!;
            beams.plasma[i] = beams.plasma[last]!;
            beams.reach[i] = beams.reach[last]!;
            beams.turret[i] = beams.turret[last]!;
            beams.lateral[i] = beams.lateral[last]!;
        }

        this.hangars.step(design, selected, dt);
        this.busy = busy || rounds.count > 0 || beams.count > 0 || this.flashes.count > 0 || this.hangars.running;
    }

    /** Write what is being shown into a snapshot the renderer already understands. */
    writeInto(snapshot: Snapshot): void {
        this.hangars.writeInto(snapshot);
        const view = snapshot.ships[0];
        if (view !== undefined) {
            for (let t = 0; t < view.throttles.length; t++) view.throttles[t] = this.throttles[t] ?? 0;
            const load = (view.turretLoad ??= []);
            const reloading = (view.turretReloading ??= []);
            const sparks = (view.turretSparks ??= []);
            load.length = reloading.length = sparks.length = view.currentStructure.turrets.length;
            const aim = (view.turretAim ??= []);
            const trigger = (view.turretTrigger ??= []);
            const fouled = (view.turretFouled ??= []);
            for (let t = 0; t < load.length; t++) {
                const ti = this.mountIndex[t];
                if (ti !== undefined) {
                    view.turretBearings[t] = this.mounts.worldBearing(this.body, ti) + view.angle;
                    aim[t] = this.mounts.worldTrigger(this.body, ti) + view.angle;
                    if (this.aiming) trigger[t] = this.mounts.triggerHalfAngle(ti);
                    fouled[t] = this.mounts.aimFouled(ti);
                    view.turretReady[t] = this.mounts.readyToFire(ti);
                }
                this.loadOf(view.currentStructure, t, load, reloading);
                // A lance shows its lightning only while it is being shown firing.
                const lance = view.currentStructure.modules[view.currentStructure.turrets[t]!.module]?.spec.kind === "plasmaLance";
                sparks[t] = lance && this.shown[t] === 1 ? load[t]! : 0;
            }
            view.sparkClock = this.clock;
            if (this.gone.size === 0) delete view.drawn;
            else {
                const drawn = (view.drawn ??= []);
                drawn.length = view.currentStructure.modules.length;
                drawn.fill(true);
                for (const m of this.gone) drawn[m] = false;
            }
        }
        const rounds = this.rounds;
        snapshot.projectileX = rounds.x;
        snapshot.projectileY = rounds.y;
        snapshot.projectileVx = rounds.vx;
        snapshot.projectileVy = rounds.vy;
        snapshot.projectileWidth = rounds.width;
        snapshot.projectileCount = rounds.count;
        const beams = this.beams;
        snapshot.beamStartX = beams.startX;
        snapshot.beamStartY = beams.startY;
        snapshot.beamEndX = beams.endX;
        snapshot.beamEndY = beams.endY;
        snapshot.beamWidth = beams.width;
        snapshot.beamPower = beams.power;
        snapshot.beamPlasma = beams.plasma;
        snapshot.beamReach = beams.reach;
        snapshot.beamCount = beams.count;
        // Every beam shown is the ship's own.
        if (snapshot.beamTeam.length < beams.count) snapshot.beamTeam = new Int16Array(MAX_ROUNDS);
        snapshot.beamTeam.fill(view?.team ?? -1, 0, beams.count);
    }

    /**
     * How far through the cycle being shown a gun is, as the battle reports it:
     * a beam's burst running down, then a reload filling up to the next shot.
     */
    private loadOf(design: ShipDesign, t: number, load: number[], reloading: boolean[]): void {
        const gun = design.turrets[t]!.gun;
        const cycle = firingPeriod(gun);
        const left = this.cycles[t] ?? 0;
        load[t] = 1;
        reloading[t] = false;
        if (!(cycle > 0) || !(left > 0)) return;
        const elapsed = cycle - left;
        const burst = gun.type === GunType.Beam ? gun.beamOnTime : 0;
        if (elapsed < burst) {
            load[t] = 1 - elapsed / burst;
        } else {
            // Over the whole gap between shots, which a rail gun's charging can stretch past its cycle time.
            load[t] = min(1, (elapsed - burst) / (cycle - burst));
            reloading[t] = true;
        }
    }

    /** Resize the per-module state when a different design is being shown. */
    private fit(design: ShipDesign): void {
        if (this.throttles.length !== design.engines.length) {
            this.throttles = new Float64Array(design.engines.length);
        }
        if (this.cycles.length !== design.turrets.length) {
            this.cycles = new Float64Array(design.turrets.length);
            this.barrels = new Int32Array(design.turrets.length);
            this.shown = new Uint8Array(design.turrets.length);
        }
        if (this.mountsFor !== design) {
            // Kept where they point when the design is only edited, so a change
            // made while aiming does not snap every barrel back to rest.
            const was = this.mountsFor;
            const previous = this.mountIndex.map((ti) => this.mounts.bearing[ti]!);
            this.mounts = new Turrets(Math.max(1, design.turrets.length));
            this.body = new Bodies(1);
            const owner = this.body.indexOf(this.body.create({ ghost: true }));
            this.mountIndex = design.turrets.map((turret) => this.mounts.add({ ...turret.mount, owner }));
            if (was !== null && was.turrets.length === design.turrets.length) {
                this.mountIndex.forEach((ti, t) => (this.mounts.bearing[ti] = previous[t]!));
            }
            this.mountsFor = design;
        }
    }

    /** Which module the `t`th engine is, the design listing them in module order. */
    private engineModule(design: ShipDesign, t: number): number {
        let seen = 0;
        for (let i = 0; i < design.modules.length; i++) {
            if (design.modules[i]!.spec.kind !== "engine") continue;
            if (seen === t) return i;
            seen++;
        }
        return -1;
    }

    /** Lay the `i`-th beam along its barrel as the barrel now points. */
    private placeBeam(design: ShipDesign, i: number): void {
        const beams = this.beams;
        const turret = design.turrets[beams.turret[i]!];
        const ti = this.mountIndex[beams.turret[i]!];
        if (turret === undefined || ti === undefined) return;
        const bearing = this.mounts.bearing[ti]!;
        const dirX = cos(bearing);
        const dirY = sin(bearing);
        const lateral = beams.lateral[i]!;
        // A lance's pulse leaves from the back of the gap between its prongs, and
        // reaches only as far as it holds together.
        const muzzle = beams.plasma[i] === 1 ? (turret.mount.muzzleOffset ?? 0) : turret.gun.barrelLength;
        const startX = design.centreOfMassX + turret.mount.x + dirX * muzzle - dirY * lateral;
        const startY = design.centreOfMassY + turret.mount.y + dirY * muzzle + dirX * lateral;
        beams.startX[i] = startX;
        beams.startY[i] = startY;
        // Both ends are positions. Writing the heading alone here would run the
        // beam from the muzzle to a point measured from the world origin.
        beams.endX[i] = startX + dirX * beams.reach[i]!;
        beams.endY[i] = startY + dirY * beams.reach[i]!;
    }

    /**
     * Set off a warhead as a battle does (`detonate`): across its spread ahead and
     * the same behind, or a slug and its backblast, and lighter ones all round,
     * at the speeds they leave at, with its flash. Evenly rather than at random.
     */
    private burst(design: ShipDesign, head: DesignWarhead): void {
        const placed = design.modules[head.module]!;
        const burst = warheadBurst(placed.spec, placed.stats);
        const x = design.centreOfMassX + placed.x;
        const y = design.centreOfMassY + placed.y;
        const facing = placed.angle;
        const n = burst.fragments;
        if (n === 1) {
            this.throwOne(x, y, facing, burst.speed, burst.each);
            this.throwOne(x, y, facing, burst.slugSpeed, burst.slugEach);
            for (let k = 0; k < WARHEAD_BACKBLAST_FRAGMENTS; k++)
                this.throwOne(x, y, facing + math.PI + backblastBearing(k), burst.backSpeed, burst.backEach);
        } else {
            for (let k = 0; k < n; k++) {
                const slice = (k + 0.5) / n;
                const heading = facing + sprayBearing(slice, burst.spread);
                this.throwOne(x, y, heading, burst.speed, burst.each);
                this.throwOne(x, y, heading + math.PI, burst.backSpeed, burst.backEach);
            }
        }
        if (burst.sideEach > 0) {
            for (let k = 0; k < WARHEAD_SIDE_FRAGMENTS / 2; k++) {
                const bearing = warheadSideBearing(n, burst.spread, k);
                const g = warheadSideGrade(n, k);
                this.throwOne(x, y, facing + bearing, g * burst.sideSpeed, g * burst.sideEach);
                this.throwOne(x, y, facing + (n === 1 ? -bearing : bearing + math.PI), g * burst.sideSpeed, g * burst.sideEach);
            }
        }
        this.flashes.add(x, y, burst.energy, IMPACT_BURST, -1, 0, 0, 0, 0, burst.speed);
    }

    /** One fragment of a warhead going off, of `each` kg, along `heading` at `speed`. */
    private throwOne(x: number, y: number, heading: number, speed: number, each: number): void {
        const rounds = this.rounds;
        if (!(each > 0) || rounds.count >= MAX_ROUNDS) return;
        const i = rounds.count++;
        rounds.x[i] = x;
        rounds.y[i] = y;
        rounds.vx[i] = cos(heading) * speed;
        rounds.vy[i] = sin(heading) * speed;
        rounds.width[i] = Math.cbrt(each / FRAGMENT_DENSITY);
        rounds.age[i] = 0;
    }

    /** Put one round in the air, leaving the next barrel at the gun's muzzle speed. */
    private fire(design: ShipDesign, t: number): void {
        const rounds = this.rounds;
        const beams = this.beams;
        const turret = design.turrets[t]!;
        const gun = turret.gun;
        if (gun.type === GunType.Projectile && rounds.count >= MAX_ROUNDS) return;

        const mount = turret.mount;

        // Resting, or along the attack rosette's bearing. The design places its
        // modules about the centre of mass and the preview puts the body there, so
        // the ship's own frame is the world's.
        const bearing = this.mounts.bearing[this.mountIndex[t]!]!;
        const dirX = cos(bearing);
        const dirY = sin(bearing);

        const barrel = this.barrels[t]!;
        this.barrels[t] = (barrel + 1) % gun.barrelCount;
        const lateral = gun.barrelCount > 1 ? (barrel - (gun.barrelCount - 1) * 0.5) * gun.barrelSpacing : 0;

        if (gun.type === GunType.Projectile) {
            const i = rounds.count++;
            rounds.x[i] = design.centreOfMassX + mount.x + dirX * gun.barrelLength - dirY * lateral;
            rounds.y[i] = design.centreOfMassY + mount.y + dirY * gun.barrelLength + dirX * lateral;
            rounds.vx[i] = dirX * gun.muzzleSpeed;
            rounds.vy[i] = dirY * gun.muzzleSpeed;
            rounds.width[i] = gun.calibre;
            rounds.age[i] = 0;
            this.flashes.add(rounds.x[i]!, rounds.y[i]!, gun.muzzleEnergy, IMPACT_MUZZLE, -1, 0, 0, 0, 0, 0, dirX, dirY);
            this.fired.push(t);
        } else {
            if (beams.count >= MAX_ROUNDS) return;
            const i = beams.count++;
            const plasma = gun.plasmaReach > 0;
            beams.turret[i] = t;
            beams.lateral[i] = lateral;
            beams.plasma[i] = plasma ? 1 : 0;
            beams.reach[i] = plasma ? gun.plasmaReach : MAX_BEAM_LENGTH;
            this.placeBeam(design, i);
            beams.width[i] = gun.calibre;
            beams.power[i] = gun.beamPower;
            // Lit for as long as the mount holds it, which is the figure the panel
            // shows — the same relationship a round's speed has to its tracer.
            beams.remaining[i] = gun.beamOnTime;
        }
    }
}
