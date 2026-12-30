import { NEUTRAL_TEAM, Unarmed, type Credit, type ShipDesign, type Ships } from "../sim/index.js";
import * as math from "../sim/math.js";

/**
 * When a skirmish battle is decided: once one side has fired or rammed in the
 * last `quietTime` (`QUIET_TIME` unless given) and no other has, counted only
 * once every side has fired at least once, so slow ships closing from far off
 * are not out before they are in range. A ship too far off to shoot is out of
 * it, and an unarmed ship never fires. A hit landing on another side counts
 * as firing, so a slow round that wins after the last shot does not hand the
 * battle to the ship it disables, and a side left with nothing armed or
 * ramming is out at once. Ramming counts as firing only while the rammer is
 * getting closer to what it is ramming and can still burn: one that circles
 * instead goes quiet, and one out of fuel is only drifting, so is out of it.
 * While it closes, the side it is closing on is not quiet either: waiting for
 * a rammer to come into reach is not giving up the battle to it.
 * A carrier that can still build an armed fighter is armed, and one
 * building a fighter is busy, though it is not firing: otherwise a carrier
 * with no gun of its own would be out before its first fighter was. Only a
 * real attack counts: fire, or a collision by a ship under control, landing on
 * another side's ship under control until it landed. Wreckage drifting into something
 * is not fighting, nor is anything hitting a wreck. The side that goes quiet
 * first is out; sides that last fought on the same step go quiet together, a
 * draw. A stalemate where both keep fighting ends at `TIME_CAP`.
 */

/**
 * Whether ship `i` can still fight, as the decision counts it: shoot, ram or
 * be ramming, or build an armed fighter. A side with none that can is out.
 */
export function canFight(
    ships: Pick<Ships, "hasControl" | "isRamming" | "hasNoEngines" | "canShoot" | "canRam" | "canBuildArmed">,
    i: number,
): boolean {
    const ramming = ships.hasControl(i) && ships.isRamming(i) && !ships.hasNoEngines(i);
    // A torpedo is armed before it commits to its ram, docked or on its way in.
    return ramming || ships.canShoot(i) || ships.canRam(i) || ships.canBuildArmed(i);
}

/** How long a side may go without firing or ramming before it is out of the battle, s. */
export const QUIET_TIME = 30;
/** When a battle nobody has won ends anyway, s. */
export const TIME_CAP = 600;

export interface Decision {
    /** The side that won, or -1 for a draw. */
    readonly winner: number;
    /** Why: the losers had nothing left to fight with, went quiet for `quietTime`, or time ran out. */
    readonly reason: "disarmed" | "quiet" | "time";
    /** Simulated time it was decided at, s. */
    readonly time: number;
}

/** What of a battle the rule reads. */
export interface Watched {
    readonly ships: Pick<
        Ships,
        | "highWater"
        | "isAlive"
        | "teamOf"
        | "hasControl"
        | "isRamming"
        | "hasNoEngines"
        | "canShoot"
        | "canRam"
        | "lastFired"
        | "pilotAt"
        | "attackerOf"
        | "canBuildArmed"
        | "lastBuilt"
        | "ramTarget"
        | "distanceBetween"
        | "nearestEnemy"
    >;
    readonly world: { readonly tick: number; readonly dt: number };
    readonly credit: Pick<Credit, "count" | "attacker" | "attackerModule" | "attackerShip" | "victim" | "module">;
}

/** How much closer than its best a ship must come to count as closing, m: drift and wobble are not an approach. */
const CLOSING_MARGIN = 1;
/** What a ship is closing on when it is not ramming anything: whichever enemy is nearest. */
const NEAREST = -2;
const UNSET = -3;

/**
 * Whether each ship is getting closer to what it is closing on: closer than it
 * has been since it started on it, by `CLOSING_MARGIN`. A ship circling at one
 * range never is. After a fresh start — the battle's, a new target, or a hit
 * it has just landed — the mark follows it out until it turns, so a ship
 * thrown clear by its own ram, or started moving away, is not held to where it
 * was.
 */
export class Closing {
    private best = new Float64Array(0);
    private subject = new Int32Array(0);
    private outbound = new Uint8Array(0);

    /** Ship `i`, `distance` from `subject` this step; whether it has come closer. `fresh` starts it again. */
    update(i: number, subject: number, distance: number, fresh: boolean): boolean {
        if (i >= this.best.length) this.grow(i + 1);
        if (fresh || this.subject[i] !== subject) {
            this.subject[i] = subject;
            this.best[i] = distance;
            this.outbound[i] = 1;
            return false;
        }
        if (!(distance < Infinity)) return false;
        if (distance < this.best[i]! - CLOSING_MARGIN) {
            this.best[i] = distance;
            this.outbound[i] = 0;
            return true;
        }
        if (this.outbound[i] === 1 && distance > this.best[i]!) this.best[i] = distance;
        return false;
    }

    /** Forget ship `i`, so its next update starts it again. */
    clear(i: number): void {
        if (i < this.subject.length) this.subject[i] = UNSET;
    }

    /** Another, as this one is now. */
    copy(): Closing {
        const out = new Closing();
        out.best = this.best.slice();
        out.subject = this.subject.slice();
        out.outbound = this.outbound.slice();
        return out;
    }

    private grow(size: number): void {
        const n = math.max(size, this.best.length * 2, 16);
        const best = new Float64Array(n);
        best.set(this.best);
        const subject = new Int32Array(n).fill(UNSET);
        subject.set(this.subject);
        const outbound = new Uint8Array(n);
        outbound.set(this.outbound);
        this.best = best;
        this.subject = subject;
        this.outbound = outbound;
    }
}

/**
 * Watches a battle step by step and says when it is decided. With `approach`,
 * closing on the nearest enemy counts as activity too, though not as a first
 * shot: evolution plays a match on until every side is quiet, and a ship on
 * its way into range is not.
 */
export class Activity {
    /** When each side last fired or rammed, s; the start counts, so nobody is out before `quietTime`. */
    private readonly lastActive: Float64Array;
    /** Whether each side has fired or rammed yet. */
    private readonly fired: Uint8Array;
    /** Whether each side has a ship under control that is armed or ramming, this step. */
    private readonly able: Uint8Array;
    /** Whether each side has landed a hit on another side's ship. */
    private readonly struck: Uint8Array;
    private closing = new Closing();
    /** Per ship this step: whether it landed a hit, which starts its approach again. */
    private landed = new Uint8Array(0);
    /** Whether each ship was under control when last looked at, so the hit that ends one still counts. */
    private flown = new Uint8Array(0);
    private now = 0;
    private decision: Decision | null = null;

    constructor(
        readonly sides: number,
        private readonly cap = TIME_CAP,
        private readonly quietTime = QUIET_TIME,
        private readonly approach = false,
    ) {
        this.lastActive = new Float64Array(sides);
        this.fired = new Uint8Array(sides);
        this.able = new Uint8Array(sides);
        this.struck = new Uint8Array(sides);
    }

    /** The decision, once there is one. */
    get decided(): Decision | null {
        return this.decision;
    }

    /** Another, as this one is now, to go back to: a battle wound back takes its watcher with it. */
    copy(): Activity {
        const out = new Activity(this.sides, this.cap, this.quietTime, this.approach);
        out.lastActive.set(this.lastActive);
        out.fired.set(this.fired);
        out.able.set(this.able);
        out.struck.set(this.struck);
        out.closing = this.closing.copy();
        out.flown = this.flown.slice();
        out.landed = this.landed.slice();
        out.now = this.now;
        out.decision = this.decision;
        return out;
    }

    /** Look at the battle after a step. Returns the decision, once there is one, and the same one after. */
    observe(battle: Watched): Decision | null {
        if (this.decision !== null) return this.decision;
        this.track(battle);
        const now = this.now;
        // Going quiet only counts once every side has fired.
        const quietCounts = !this.fired.includes(0);
        let active = -1;
        let count = 0;
        for (let team = 0; team < this.sides; team++) {
            // A side with nothing left to fight with is out at once, not `quietTime` later.
            if (this.able[team] === 1 && (!quietCounts || now - this.lastActive[team]! < this.quietTime)) {
                active = team;
                count++;
            }
        }
        if (count === 1 && this.sides > 1) {
            const disarmed = this.able.every((able, team) => team === active || able === 0);
            this.decision = { winner: active, reason: disarmed ? "disarmed" : "quiet", time: now };
        } else if (count === 0 && this.sides > 1 && !this.able.includes(1)) this.decision = { winner: -1, reason: "disarmed", time: now };
        // Every armed side gone quiet on the same step, having last fought on the same step: none of them fought last.
        else if (count === 0 && this.sides > 1) this.decision = { winner: -1, reason: "quiet", time: now };
        else if (now >= this.cap) this.decision = { winner: -1, reason: "time", time: now };
        return this.decision;
    }

    /** Take in a step without deciding anything: who fired, hit, built or closed. */
    track(battle: Watched): void {
        const { ships, world, credit } = battle;
        const now = world.tick * world.dt;
        this.now = now;
        const tick = world.tick;
        if (this.landed.length < ships.highWater) this.landed = new Uint8Array(ships.highWater * 2);
        else this.landed.fill(0);
        if (this.flown.length < ships.highWater) {
            const flown = new Uint8Array(ships.highWater * 2);
            flown.set(this.flown);
            this.flown = flown;
        }
        for (let h = 0; h < credit.count; h++) {
            const attacker = ships.attackerOf(credit, h);
            const victim = ships.pilotAt(credit.victim[h]!, credit.module[h]!);
            if (attacker < 0) continue;
            const team = ships.teamOf(attacker);
            if (team === NEUTRAL_TEAM || team >= this.sides) continue;
            // A collision is an attack only from a ship under control: wreckage drifting into something is not fighting.
            if (credit.attackerModule[h]! >= 0 && !(ships.isAlive(attacker) && ships.hasControl(attacker))) continue;
            // Only on another side's ship under control until this step: not its own, an asteroid, a wreck or a loose piece.
            if (victim < 0 || (this.flown[victim] === 0 && !(ships.isAlive(victim) && ships.hasControl(victim)))) continue;
            if (ships.teamOf(victim) === team || ships.teamOf(victim) === NEUTRAL_TEAM) continue;
            this.lastActive[team] = now;
            this.fired[team] = 1;
            this.landed[attacker] = 1;
            if (victim >= 0) this.struck[team] = 1;
        }
        this.able.fill(0);
        for (let i = 0; i < ships.highWater; i++) {
            this.flown[i] = ships.isAlive(i) && ships.hasControl(i) ? 1 : 0;
            if (!ships.isAlive(i)) {
                this.closing.clear(i);
                continue;
            }
            const team = ships.teamOf(i);
            if (team === NEUTRAL_TEAM || team >= this.sides) continue;
            const ramming = ships.hasControl(i) && ships.isRamming(i) && !ships.hasNoEngines(i);
            if (canFight(ships, i)) this.able[team] = 1;
            if (ships.lastFired(i) === tick) {
                this.lastActive[team] = now;
                this.fired[team] = 1;
            }
            if (ramming) {
                const target = ships.ramTarget(i);
                if (this.closing.update(i, target, ships.distanceBetween(i, target), this.landed[i] === 1)) {
                    this.lastActive[team] = now;
                    this.fired[team] = 1;
                    // Nor is the side it is closing on quiet: waiting for a rammer to come
                    // into reach is not giving up, and it would otherwise lose to a ship
                    // that has not yet touched it.
                    const rammed = target >= 0 ? ships.teamOf(target) : NEUTRAL_TEAM;
                    if (rammed !== NEUTRAL_TEAM && rammed < this.sides) this.lastActive[rammed] = now;
                }
            } else if (this.approach && ships.hasControl(i)) {
                if (this.closing.update(i, NEAREST, ships.nearestEnemy(i), this.landed[i] === 1)) this.lastActive[team] = now;
            } else this.closing.clear(i);
            // Busy, but not yet in it: building keeps a side from going quiet, and is not its first shot.
            if (ships.lastBuilt(i) === tick) this.lastActive[team] = now;
        }
    }

    /** Whether `side` has gone `quietTime` without firing, hitting, building or closing in; the start counts. */
    quiet(side: number): boolean {
        return this.now - this.lastActive[side]! >= this.quietTime;
    }

    /** Count `side` as having fired: one with no part in the fight would otherwise keep the rest from ever going quiet. */
    excuse(side: number): void {
        this.fired[side] = 1;
    }

    /** Whether `side` has landed a hit on another side's ship. */
    hasStruck(side: number): boolean {
        return this.struck[side] === 1;
    }
}

/** How one ship stood when a battle was decided: what a defeat or a victory is explained by. */
export interface ShipStanding {
    readonly team: number;
    /** Which ship it is after its side's name, as its cores are labelled in the picture: every one it carries. */
    readonly name: string;
    /** Its design's name. */
    readonly design: string;
    /** Why it could not shoot, or `Unarmed.None` if it could. */
    readonly unarmed: Unarmed;
    /** Whether it set out with something to shoot, so having none now means it lost them rather than was built without; true unless `Unfitted`. */
    readonly armedAtLaunch: boolean;
    /** Why it could not push, or `Unarmed.None` if it could. */
    readonly immobile: Unarmed;
    /** Rounds it has the casings for, for the mount with most. */
    readonly rounds: number;
    /** Seconds since it last fired; null if it never did. */
    readonly quietFor: number | null;
    /** Metres to the nearest enemy under control; Infinity if none. */
    readonly nearest: number;
}

/** Whether a design has a mount or weapon engine to shoot with. */
function armedAtLaunch(design: ShipDesign): boolean {
    return design.turrets.length > 0 || design.weaponEngines.length > 0;
}

export type Standable = { readonly ships: Ships; readonly world: { readonly tick: number; readonly dt: number } };

/** Every ship of the first `sides` sides still in the battle, as it stands now: broken-off pieces and ships gone left out. */
export function standings(battle: Standable, sides: number): ShipStanding[] {
    const { ships } = battle;
    const out: ShipStanding[] = [];
    const painted: (string | null)[] = [];
    for (let i = 0; i < ships.highWater; i++) {
        const team = ships.teamOf(i);
        // A ship gone has nothing left to say of it, nor any design to name.
        if (team === NEUTRAL_TEAM || team >= sides || ships.isDerelict(i) || !ships.isAlive(i)) continue;
        out.push(standingOf(battle, i, painted));
    }
    return out;
}

/** How ship `i` stands now. */
export function standingOf(battle: Standable, i: number, painted: (string | null)[] = []): ShipStanding {
    const { ships, world } = battle;
    const fired = ships.lastFired(i);
    const unarmed = ships.whyUnarmed(i);
    return {
        team: ships.teamOf(i),
        name: labelOf(ships, i, painted),
        design: ships.designs[i]!.name,
        unarmed,
        armedAtLaunch: unarmed === Unarmed.Unfitted ? armedAtLaunch(ships.blueprint(i)) : true,
        immobile: ships.whyImmobile(i),
        rounds: ships.roundsAboard(i),
        quietFor: fired < 0 ? null : (world.tick - fired) * world.dt,
        nearest: ships.nearestEnemy(i),
    };
}

/**
 * A ship's name as its hull shows it: the name painted on each core it carries,
 * which a piece broken off keeps from the ship it came from. Its own name where
 * none is painted.
 */
function labelOf(ships: Ships, i: number, painted: (string | null)[]): string {
    ships.coreNames(i, painted);
    const names = painted.filter((name): name is string => name !== null);
    return names.length === 0 ? ships.nameOf(i) : names.join(", ");
}

/** How many of a side's ships a battle's report names. */
export const STANDINGS_SHOWN = 5;

/**
 * The `most` of these worth naming first: the most recently fired, those still
 * able to fight before those that are not, and those that never fired last.
 */
export function mostRelevant(stood: readonly ShipStanding[], most = STANDINGS_SHOWN): ShipStanding[] {
    const firedAgo = (standing: ShipStanding): number => standing.quietFor ?? Infinity;
    return [...stood]
        .sort((a, b) => firedAgo(a) - firedAgo(b) || Number(a.unarmed !== Unarmed.None) - Number(b.unarmed !== Unarmed.None))
        .slice(0, most);
}
