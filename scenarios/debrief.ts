import { math, NEUTRAL_TEAM, TurretState, type ShipDesign } from "../sim/index.js";
import { sidesOf, teamName } from "../render/teams.js";
import type { Battle } from "./types.js";

/**
 * What a side's ships did in a battle and had done to them, for a debrief
 * after it: each gun's shots, hits and damage, where each ship was hit, and
 * the one finding most worth acting on. Followed step by step, only read.
 */

/**
 * What one ship's guns did. A round is credited to the ship that fired it rather
 * than to its gun, so hits and damage are the ship's, and only shots each gun's.
 */
export interface GunRecord {
    /** The ship, as "Corvette 2". */
    readonly ship: string;
    /** Each gun, as its kind, and the times it fired: a volley or a beam's pulse counts once. */
    readonly guns: readonly { readonly gun: string; readonly shots: number }[];
    readonly shots: number;
    /** Runs of steps it did damage to another side's ship on, a step or two apart at most: about how many of its shots landed. */
    readonly hits: number;
    /** Damage it did to other sides' ships, J. */
    readonly damage: number;
}

export interface HitRecord {
    readonly ship: string;
    /** Damage it took from other sides, J. */
    readonly taken: number;
    /** How much of that landed on its fore half, its aft half, and on modules within a fifth of its radius of its middle, 0 to 1. */
    readonly fore: number;
    readonly aft: number;
}

export interface Debrief {
    readonly guns: readonly GunRecord[];
    readonly hits: readonly HitRecord[];
    /** The one thing most worth changing, as a sentence, or null where nothing stands out. */
    readonly finding: string | null;
}

/** A share of a ship's damage that, landing on one half, is worth a finding. */
const LOPSIDED = 0.65;
/** A hit rate below which a gun that fired enough is worth a finding. */
const POOR_AIM = 0.15;
/** Shots a gun must have fired before its hit rate says anything. */
const ENOUGH_SHOTS = 8;
/** Steps apart that damage is still the same hit: a round going through a hull over a few steps, or a beam's pulse. */
const SAME_HIT_STEPS = 2;

interface Gunner {
    shots: number[];
    hits: number;
    damage: number;
    lastHit: number;
}

interface Hull {
    taken: number;
    fore: number;
    aft: number;
}

export class GunTally {
    private readonly gunners = new Map<number, Gunner>();
    private readonly hulls = new Map<number, Hull>();
    private readonly names = new Map<number, string>();
    private readonly states = new Map<string, number>();
    private readonly timers = new Map<string, number>();
    /** Each ship's design as its last step left it, whose modules a step's credit numbers. */
    private readonly designs = new Map<number, ShipDesign>();
    /** How to take back what each step added, so a step taken again after a rewind is not counted twice. */
    private readonly undo: { step: number; undo: () => void }[] = [];
    private lastStep = -1;

    constructor(private readonly team: number) {}

    observe(battle: Battle): void {
        const { ships, credit, world } = battle;
        const step = world.tick;
        if (step <= this.lastStep) {
            while (this.undo.length > 0 && this.undo[this.undo.length - 1]!.step >= step) this.undo.pop()!.undo();
        }
        this.lastStep = step;
        for (let i = 0; i < ships.highWater; i++) {
            if (ships.teamOf(i) !== this.team || !ships.isAlive(i)) continue;
            const design = ships.designs[i] ?? null;
            const states = ships.turretStates[i];
            if (design === null || states === undefined) continue;
            // As the round's result names it: its side and number, then its design.
            if (!this.names.has(i))
                this.names.set(i, `${teamName(this.team, sidesOf(battle.liveries))} ${ships.nameOf(i)} (${design.name})`);
            for (let t = 0; t < design.turrets.length; t++) {
                const key = `${i}:${t}`;
                const now = states[t] ?? TurretState.Idle;
                const was = this.states.get(key) ?? TurretState.Idle;
                const timer = ships.cooldownOf(i, t);
                const before = this.timers.get(key) ?? 0;
                // A shot starts its timer again: a beam's on-time, or a gun's reload. A gun that fires again the
                // step it is ready is never seen idle, so the timer going back up says so; a beam going from its
                // pulse to its reload is the same shot.
                const fired =
                    (now === TurretState.CommittedOn && was !== TurretState.CommittedOn) ||
                    (now === TurretState.Reloading && was !== TurretState.CommittedOn && (was === TurretState.Idle || timer > before));
                if (timer !== before) {
                    this.timers.set(key, timer);
                    this.undo.push({ step, undo: () => void this.timers.set(key, before) });
                }
                if (fired) {
                    const shots = this.gunner(i).shots;
                    shots[t] = (shots[t] ?? 0) + 1;
                    this.undo.push({ step, undo: () => void (shots[t] = shots[t]! - 1) });
                }
                if (now !== was) {
                    this.states.set(key, now);
                    this.undo.push({ step, undo: () => void this.states.set(key, was) });
                }
            }
        }
        for (let h = 0; h < credit.count; h++) {
            const attacker = ships.attackerOf(credit, h);
            const victim = ships.pilotAt(credit.victim[h]!, credit.module[h]!);
            if (attacker < 0 || victim < 0) continue;
            const from = ships.teamOf(attacker);
            const to = ships.teamOf(victim);
            if (from === to || to === NEUTRAL_TEAM) continue;
            const energy = credit.energy[h]!;
            // A gun's, not a ram's, which credits the module it hit with.
            if (from === this.team && credit.attackerModule[h]! < 0) {
                const gunner = this.gunner(attacker);
                gunner.damage += energy;
                // A round crossing several modules, over a step or a few, is one hit, and so is a beam's pulse.
                const hit = gunner.lastHit < 0 || step - gunner.lastHit > SAME_HIT_STEPS;
                const lastHit = gunner.lastHit;
                if (hit) gunner.hits++;
                gunner.lastHit = step;
                this.undo.push({
                    step,
                    undo: () => {
                        gunner.damage -= energy;
                        if (hit) gunner.hits--;
                        gunner.lastHit = lastHit;
                    },
                });
            }
            if (to === this.team) {
                // As it was when it was hit: a ship cut in two in the same step has its modules numbered afresh.
                const design = this.designs.get(victim) ?? ships.designs[victim] ?? null;
                const module = design?.modules[credit.module[h]!];
                let hull = this.hulls.get(victim);
                if (hull === undefined) this.hulls.set(victim, (hull = { taken: 0, fore: 0, aft: 0 }));
                hull.taken += energy;
                const half = module === undefined || design === null || !(design.radius > 0) ? null : module.x > 0 ? "fore" : "aft";
                if (half !== null) hull[half] += energy;
                const taken = hull;
                this.undo.push({
                    step,
                    undo: () => {
                        taken.taken -= energy;
                        if (half !== null) taken[half] -= energy;
                    },
                });
            }
        }
        for (let i = 0; i < ships.highWater; i++) {
            const now = ships.teamOf(i) === this.team ? ships.designs[i] : null;
            const was = this.designs.get(i);
            if (!now || now === was) continue;
            this.designs.set(i, now);
            this.undo.push({ step, undo: () => void (was === undefined ? this.designs.delete(i) : this.designs.set(i, was)) });
        }
    }

    private gunner(ship: number): Gunner {
        let gunner = this.gunners.get(ship);
        if (gunner === undefined) this.gunners.set(ship, (gunner = { shots: [], hits: 0, damage: 0, lastHit: -1 }));
        return gunner;
    }

    report(battle: Battle): Debrief {
        const { ships } = battle;
        const name = (i: number): string => this.names.get(i) ?? `Ship ${i}`;
        const guns: GunRecord[] = [...this.gunners]
            .map(([ship, gunner]) => {
                const design = ships.designs[ship] ?? null;
                const each = gunner.shots.flatMap((shots, t) => {
                    const kind = design?.modules[design.turrets[t]?.module ?? -1]?.spec.kind ?? "gun";
                    return shots > 0 ? [{ gun: KIND_WORDS[kind] ?? kind, shots }] : [];
                });
                const shots = each.reduce((sum, gun) => sum + gun.shots, 0);
                return { ship: name(ship), guns: each, shots, hits: gunner.hits, damage: gunner.damage };
            })
            .filter((record) => record.shots > 0 || record.damage > 0)
            .sort((a, b) => b.damage - a.damage);
        // A ship cut in two is still one ship, under one name.
        const hulls = new Map<string, Hull>();
        for (const [ship, hull] of this.hulls) {
            const into = hulls.get(name(ship)) ?? { taken: 0, fore: 0, aft: 0 };
            into.taken += hull.taken;
            into.fore += hull.fore;
            into.aft += hull.aft;
            hulls.set(name(ship), into);
        }
        const hits: HitRecord[] = [...hulls]
            .map(([ship, hull]) => ({
                ship,
                taken: hull.taken,
                fore: hull.taken > 0 ? hull.fore / hull.taken : 0,
                aft: hull.taken > 0 ? hull.aft / hull.taken : 0,
            }))
            .sort((a, b) => b.taken - a.taken);
        return { guns, hits, finding: finding(guns, hits) };
    }
}

const KIND_WORDS: Readonly<Record<string, string>> = {
    hullGun: "hull gun",
    hullBeam: "hull beam",
    railGun: "rail gun",
    plasmaLance: "plasma lance",
    beamTurret: "beam turret",
    turret: "turret",
};

/** The one finding most worth acting on: a lopsided hammering, else a gun that mostly missed. Armour stops little, so never armour. */
function finding(guns: readonly GunRecord[], hits: readonly HitRecord[]): string | null {
    const worst = hits[0];
    if (worst !== undefined && worst.taken > 0) {
        if (worst.aft >= LOPSIDED)
            return `${percent(worst.aft)} of the damage to your ${worst.ship} landed on its aft half: keep it facing what it fights, or make it more evasive.`;
        if (worst.fore >= LOPSIDED)
            return `${percent(worst.fore)} of the damage to your ${worst.ship} landed on its fore half: make it more evasive.`;
    }
    const missing = guns.filter((gun) => gun.shots >= ENOUGH_SHOTS && gun.hits / gun.shots < POOR_AIM).sort((a, b) => b.shots - a.shots)[0];
    if (missing !== undefined) {
        return `Your ${missing.ship} hit with about ${percent(missing.hits / missing.shots)} of its ${missing.shots} shots: fight closer, or give it a faster round.`;
    }
    return null;
}

const percent = (share: number): string => `${math.round(share * 100)}%`;
