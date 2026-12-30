import { NEUTRAL_TEAM, ProbeState } from "../sim/index.js";
import { canFight } from "./decision.js";
import type { Battle } from "./types.js";

/**
 * The moments that decide a battle, picked out as it is fought so a long one
 * can be read at a glance: the first shot, a core out, a capital lost, a
 * warhead cooking off, a ram, a side's last gun gone, an FTL probe coming or
 * leaving. Only read from the battle, never written to it.
 */

export type BattleEventKind = "firstShot" | "coreOut" | "capitalLost" | "cookOff" | "ram" | "lastGun" | "probe";

export interface BattleEvent {
    readonly kind: BattleEventKind;
    /** The step it happened on. */
    readonly step: number;
    /** Seconds into the battle. */
    readonly time: number;
    /** The side it happened to, or -1 for none. */
    readonly team: number;
    /** The ship it happened to, by the simulation's index, or -1. */
    readonly ship: number;
    /** What happened, as a player reads it, the ship or side named by `name`. */
    readonly text: string;
}

/** A ship this share of its side's heaviest, or more, and not a fighter, is a capital: losing it is an event. */
const CAPITAL_SHARE = 0.5;

/** How a ship or side is named in an event: by the page, which knows the sides' names. */
export type Namer = (team: number, ship: number) => string;

function probeEvent(battle: Battle, step: number, what: "arrived" | "left"): BattleEvent {
    return { kind: "probe", step, time: step * battle.world.dt, team: -1, ship: -1, text: `The FTL probe ${what}` };
}

/** Every event of one battle so far, kept through rewinds: told each step it takes or takes again. */
export class BattleEvents {
    private readonly list: BattleEvent[] = [];
    /** The furthest step looked at; steps up to it, taken again after a rewind, only bring the state up to date. */
    private seen = -1;
    private fired = false;
    private rams = 0;
    private cookOffs = 0;
    private cores: number[] = [];
    private fighting: boolean[] = [];
    private armedSides = new Set<number>();
    private heaviest = new Map<number, number>();
    private readonly scratch: boolean[] = [];

    /** `begun` is the battle to be watched: one part way through still tells of the FTL probe that has come to it, or left. */
    constructor(
        private readonly name: Namer,
        begun?: Battle,
    ) {
        if (begun === undefined) return;
        const { state, comesAt, leavesAt } = begun.probe;
        this.seen = begun.world.tick;
        if (state === ProbeState.Here || state === ProbeState.Gone) this.list.push(probeEvent(begun, comesAt, "arrived"));
        if (state === ProbeState.Gone) this.list.push(probeEvent(begun, leavesAt, "left"));
    }

    /** The events so far, oldest first. */
    get events(): readonly BattleEvent[] {
        return this.list;
    }

    /** Forget everything after `step`: the battle has gone another way from there. */
    truncate(step: number): void {
        if (step >= this.seen) return;
        while (this.list.length > 0 && this.list[this.list.length - 1]!.step > step) this.list.pop();
        this.seen = step;
        this.fired = this.list.some((event) => event.kind === "firstShot");
    }

    observe(battle: Battle): void {
        const { ships, world } = battle;
        const step = world.tick;
        const fresh = step > this.seen;
        if (fresh) this.seen = step;
        const time = step * world.dt;
        const add = (kind: BattleEventKind, team: number, ship: number, text: string): void => {
            if (fresh) this.list.push({ kind, step, time, team, ship, text });
        };

        const shots = battle.totalProjectilesFired + battle.totalBeamsFired;
        if (!this.fired && shots > 0) {
            this.fired = true;
            let by = -1;
            for (let i = 0; i < ships.highWater && by < 0; i++) if (ships.isAlive(i) && ships.lastFired(i) === step) by = i;
            add("firstShot", by < 0 ? -1 : ships.teamOf(by), by, `${by < 0 ? "First" : `${this.name(ships.teamOf(by), by)}'s first`} shot`);
        } else if (shots > 0) this.fired = true;

        if (battle.contactGrades.rams > this.rams) add("ram", -1, -1, "A ram");
        this.rams = battle.contactGrades.rams;
        if (battle.totalCookOffs > this.cookOffs) add("cookOff", -1, -1, "A warhead cooked off");
        this.cookOffs = battle.totalCookOffs;

        const { probe } = battle;
        if (fresh && probe.state === ProbeState.Here && step === probe.comesAt) this.list.push(probeEvent(battle, step, "arrived"));
        if (fresh && probe.state === ProbeState.Gone && step === probe.leavesAt) this.list.push(probeEvent(battle, step, "left"));

        const armed = new Set<number>();
        for (let i = 0; i < ships.highWater; i++) {
            const team = ships.teamOf(i);
            const alive = ships.isAlive(i);
            const design = ships.designs[i] ?? undefined;
            if (alive && design !== undefined && !design.fighter && team !== NEUTRAL_TEAM) {
                // Every ship of a side seen at the start, or brought in later, counts towards its heaviest.
                const mass = design.launchMass;
                if (mass > (this.heaviest.get(team) ?? 0)) this.heaviest.set(team, mass);
            }
            const fights = alive && ships.hasControl(i) && canFight(ships, i);
            if (fights && team !== NEUTRAL_TEAM) armed.add(team);

            let working = 0;
            if (alive && design !== undefined) {
                ships.coresWorking(i, this.scratch);
                for (const core of this.scratch) if (core) working++;
            }
            const had = this.cores[i];
            const capital =
                design !== undefined && !design.fighter && design.launchMass >= CAPITAL_SHARE * (this.heaviest.get(team) ?? Infinity);
            if (this.fighting[i] === true && !fights && capital) add("capitalLost", team, i, `${this.name(team, i)} is out of the fight`);
            // Only while it is still in the fight: once it is out, what else it loses decides nothing.
            else if (had !== undefined && working < had && this.fighting[i] === true && design !== undefined && !design.fighter)
                add("coreOut", team, i, `${this.name(team, i)} lost a core`);
            this.cores[i] = working;
            this.fighting[i] = fights;
        }
        for (const team of this.armedSides)
            if (!armed.has(team)) add("lastGun", team, -1, `${this.name(team, -1)} has nothing left to fight with`);
        this.armedSides = armed;
    }
}
