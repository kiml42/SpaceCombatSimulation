/**
 * The battle's sound: what a microphone on the picked ship's hull picks up,
 * synthesised as it happens. Nothing is recorded; every sound is built from
 * noise and oscillators, shaped by what the simulation says happened.
 *
 * `render/hearing.ts` decides what is heard and how far across the hull it
 * came; this plays it. Events are timed by the step they happened in, not the
 * frame they were drawn in, so a burst of fire at eight times speed keeps its
 * rhythm. Continuous sounds (engines, venting, a beam on the hull) follow the
 * frame, and fall silent while the battle is paused: no time is passing.
 *
 * Presentation only: nothing here may change what happens.
 */

import { IMPACT_EXIT, type Bodies, type GunStats, type ImpactLog, type ShipDesign, type ShipView, type Snapshot } from "../sim/index.js";
import {
    blowLoudness,
    blowPitch,
    strainLoudness,
    strainNearness,
    crawling,
    decade,
    engineNoise,
    everySoundPart,
    gunSound,
    hear,
    hullChanges,
    hullChangesOf,
    microphoneOf,
    nearestTurret,
    charging,
    moduleCentredAt,
    plumeLoudness,
    sparking,
    type Charging,
    padding,
    ROBOT_STRIDE,
    severing,
    LOUDEST_PART,
    SOUND_PARTS,
    sourceOf,
    venting,
    type Breaking,
    type EngineNoise,
    type Heard,
    type Microphone,
    type Venting,
    type SoundPart,
    type SoundParts,
    type Source,
} from "../render/hearing.js";

/** Seconds of audio scheduled ahead of the clock, so a frame's steps can be laid out across it. */
const LATENCY = 0.08;
/** The most sounds of a moment playing at once; more are dropped, quietest first being too hard to know. */
const MOST_VOICES = 40;
/** The most events kept from a frame's steps. */
/** Welds heard straining a frame, the hardest strained first. */
const MOST_CREAKS = 3;
const MOST_EVENTS = 256;
/** Seconds a continuous sound takes to follow a change. */
const FOLLOW = 0.04;
/** Below this a one-shot sound is not worth playing. */
const INAUDIBLE = 0.002;
/** The key that turns sound on and off, on every page that has it. */
export const SOUND_KEY = "m";
/** Where the on-or-off setting is kept, for every page alike. */
const STORAGE_KEY = "scs2d.sound";
/** Where each part's volume is kept. */
const PARTS_KEY = "scs2d.soundVolumes";
/**
 * How loud every engine of a ship at full throttle is heard, whatever the
 * ship: the microphone's gain is set for the ship it is on, as a small hull
 * also shakes more for the same push.
 */
const FULL_LOUDNESS = 2;
/** How big an engine, by `EngineNoise.bigSize`, past which it crackles. */
const CRACKLE_FROM = 0.5;
/** How big an engine, by `EngineNoise.bigSize`, past which its roar broadens rather than only deepening. */
const BROAD_FROM = 0.55;
/** How loud a valve is beside everything else: real, but nothing a player is listening for. */
const VALVE_GAIN = 0.25;
/** The most footfalls of the robots heard a frame. */
const MOST_STEPS = 4;

export function loadSoundSetting(): boolean {
    try {
        return window.localStorage.getItem(STORAGE_KEY) === "on";
    } catch {
        return false;
    }
}

function loadSoundParts(): Record<SoundPart, number> {
    const parts = everySoundPart(1);
    try {
        const kept: unknown = JSON.parse(window.localStorage.getItem(PARTS_KEY) ?? "{}");
        if (typeof kept === "object" && kept !== null) {
            for (const { part } of SOUND_PARTS) {
                const volume = (kept as Record<string, unknown>)[part];
                if (typeof volume === "number" && volume >= 0) parts[part] = Math.min(LOUDEST_PART, volume);
            }
        }
    } catch {
        // Every part as made.
    }
    return parts;
}

/** Which parts are heard at all: those not turned right down. */
function heardParts(volumes: SoundParts): Record<SoundPart, boolean> {
    return Object.fromEntries(SOUND_PARTS.map(({ part }) => [part, volumes[part] > 0])) as Record<SoundPart, boolean>;
}

function saveSoundParts(parts: SoundParts): void {
    try {
        window.localStorage.setItem(PARTS_KEY, JSON.stringify(parts));
    } catch {
        // Every part as made next visit.
    }
}

function saveSoundSetting(on: boolean): void {
    try {
        window.localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
    } catch {
        // Not remembered: sound starts off next visit.
    }
}

/** What a step did to the hull, one a kind. */
interface Event {
    source: Source;
    energy: number;
    x: number;
    y: number;
    speed: number;
    time: number;
    /** The most energy any one of the impacts it stands for had. */
    loudest: number;
    /** For a shot, the turret it came from, or -1 for none known. */
    turret: number;
    /** For a round striking, the energy of the strikes it went on through: a plate punched, not stopped. */
    through: number;
}

/** A looping noise source into a filter, a gain and a panner: one continuous sound. */
interface Drone {
    filter: BiquadFilterNode;
    gain: GainNode;
    pan: StereoPannerNode;
}

type ReloadKind = "open" | "work" | "shut";

/** A gun reloading's sound to come, heard from where the gun was when it fired. */
interface Reload {
    time: number;
    kind: ReloadKind;
    size: number;
    gain: number;
    pan: number;
    cutoff: number;
}

/** The most reload sounds waiting. */
const MOST_RELOADS = 64;

/** Watts of beam heard at `BIG_BEAM_LOUDNESS`: a gunship's main beam. */
const BIG_BEAM = 1e8;
const BIG_BEAM_LOUDNESS = 0.83;

/** How loud beams drawing `power` watts hum: a tenth of the power is about half as loud. */
function beamLoudness(power: number): number {
    return Math.min(1.2, BIG_BEAM_LOUDNESS * (power / BIG_BEAM) ** 0.35);
}

/** The nodes of an engine's burn, as `ShipSound.burner` builds them. */
interface Burn {
    rumble: Drone;
    rumbleLow: BiquadFilterNode;
    flutter: GainNode;
    /** How fast the rumble surges and the roar shakes: slower for a bigger engine. */
    surge: BiquadFilterNode;
    roar: Drone;
    /** The roar's low edge. */
    roarHigh: BiquadFilterNode;
    shake: BiquadFilterNode;
    popping: Drone;
    pops: AudioBufferSourceNode;
}

export class ShipSound {
    private ctx: AudioContext | null = null;
    private bus: GainNode | null = null;
    /** As `bus`, but not into the hull's ring: what a blow too small to ring the whole hull is heard through. */
    private dry: GainNode | null = null;
    private master: GainNode | null = null;
    /** The design's engines at full throttle, as `EngineNoise.full`, that the microphone's gain is set for. */
    private full = 0;
    private reverb: ConvolverNode | null = null;
    private white: AudioBuffer | null = null;
    /** Random pops, as `crackleNoise`. */
    private pops: AudioBuffer | null = null;
    private brown: AudioBuffer | null = null;
    private pink: AudioBuffer | null = null;
    /** The bigger engines' roar and the smaller's: the same sound, each pitched by its own engines' size. */
    private bigBurn: Burn | null = null;
    private smallBurn: Burn | null = null;
    private sizzle: Drone | null = null;
    /** A beam on the hull: the buzz of the plate heated in time with the ripple of what powers it, and molten metal spitting. */
    private buzz: Drone | null = null;
    private buzzTone: OscillatorNode | null = null;
    private spatter: Drone | null = null;
    private vent: Drone | null = null;
    private hum: Drone | null = null;
    /** A rail gun's bank whining up as it charges. */
    private charge: Drone | null = null;
    private chargeTone: OscillatorNode | null = null;
    private readonly charging: Charging = { gain: 0, pan: 0, cutoff: 0, fill: 0, fast: 0 };
    private humTone: OscillatorNode | null = null;
    /** A lance firing: a burn like an engine's, the hum of what powers it, and its arc spitting. */
    private lanceBurn: Burn | null = null;
    /** Another ship's plume on the hull: an engine's burn heard from where it lands, and the hiss of gas scouring the plate. */
    private blast: Burn | null = null;
    private scour: Drone | null = null;
    private lanceHum: Drone | null = null;
    private lanceTone: OscillatorNode | null = null;
    private arc: Drone | null = null;
    /** A charged lance's lightning crackling on its mount. */
    private spark: Drone | null = null;
    private readonly venting: Venting = { gain: 0, pan: 0, cutoff: 0, width: 0 };
    private readonly sparking: Charging = { gain: 0, pan: 0, cutoff: 0, fill: 0, fast: 0 };
    private scorch: Drone | null = null;
    private weld: Drone | null = null;
    private padHum: Drone | null = null;
    private padTone: OscillatorNode | null = null;

    private on = false;
    private volumes: Record<SoundPart, number> = loadSoundParts();
    /** Which parts are heard at all: those not turned right down. */
    private parts: Record<SoundPart, boolean> = heardParts(this.volumes);
    /** Each part's own volume, into the hull's ring and past it, set by `volumes`. */
    private groups: Record<SoundPart, { wet: GainNode; dry: GainNode }> | null = null;
    private voices = 0;
    /** The sounds of guns reloading, to come, by the simulation's clock: a gun's reload is its own time, not the frame's. */
    private readonly reloads: Reload[] = [];
    private readonly events: Event[] = [];
    private eventCount = 0;
    /** How far into the impact log has been read. */
    private cursor = 0;
    /** The battle's time at the last frame: where this frame's steps start. */
    private frameTime = -1;
    /** Which body the microphone is on, and the design it last rang like. */
    private body = -1;
    private ringRadius = -1;
    private readonly rings = new Map<number, AudioBuffer>();
    private readonly throttles: number[] = [];
    private readonly integrity = new Map<number, number>();
    private readonly robots: number[] = [];
    /** Metres the robots have crawled since their last footfall. */
    private stride = 0;
    /** The power of the ship's beams last frame, and where they left it; -1 for not yet known. */
    private beamPower = -1;
    private beamX = 0;
    private beamY = 0;
    /** The design the microphone was on last frame, and where on it, to hear what comes off it. */
    private design: ShipDesign | null = null;
    private readonly lastMic: Microphone = { x: 0, y: 0, rightX: 1, rightY: 0, span: 1 };
    private readonly mic: Microphone = { x: 0, y: 0, rightX: 1, rightY: 0, span: 1 };
    private readonly heard: Heard = { gain: 0, cutoff: 0, pan: 0 };
    private readonly engines: EngineNoise = {
        big: 0,
        small: 0,
        full: 1,
        bigSize: 0,
        smallSize: 0,
        pan: 0,
        cutoff: 0,
        lit: 0,
        litPan: 0,
        litCutoff: 0,
        outPan: 0,
        outCutoff: 0,
        out: 0,
    };
    private readonly changes = hullChanges();
    private readonly ripped: Breaking = { loudness: 0, pan: 0, cutoff: 0 };
    /** Modules shattered since last frame, where on the hull and how hard, by the simulation's clock. */
    private readonly shatters: { x: number; y: number; energy: number; time: number }[] = [];
    /** Welds strained since last frame, where and how near tearing (`IMPACT_STRAIN`'s share), by the simulation's clock. */
    private readonly strains: { x: number; y: number; energy: number; time: number }[] = [];
    private readonly shatteredModules = new Set<number>();
    private readonly unlock = (): void => {
        if (this.on) this.start();
    };

    /** A hidden page draws no frames to tell the sound to stop, so it stops with the page. */
    private readonly visibility = (): void => {
        if (this.ctx === null) return;
        if (document.hidden) {
            this.silence();
            this.eventCount = 0;
            void this.ctx.suspend();
        } else if (this.on) void this.ctx.resume();
    };

    /** `audible` false for a view nobody can pick a ship in or turn sound on from, which never builds any. */
    constructor(on = loadSoundSetting(), audible = true) {
        this.on = on && audible;
        if (!audible) return;
        // Browsers only let audio start from something the person did.
        window.addEventListener("pointerdown", this.unlock);
        window.addEventListener("keydown", this.unlock);
        document.addEventListener("visibilitychange", this.visibility);
    }

    get enabled(): boolean {
        return this.on;
    }

    /** Whether anything set to play can be heard now. */
    get playing(): boolean {
        return this.on && this.ctx?.state === "running";
    }

    get soundParts(): SoundParts {
        return this.volumes;
    }

    setSoundParts(parts: SoundParts): void {
        this.volumes = { ...parts };
        this.parts = heardParts(this.volumes);
        saveSoundParts(this.volumes);
        this.turnUp();
    }

    /** Each part's gain set to its volume. */
    private turnUp(): void {
        if (this.ctx === null || this.groups === null) return;
        const t = this.ctx.currentTime;
        for (const { part } of SOUND_PARTS) {
            const group = this.groups[part];
            group.wet.gain.setTargetAtTime(this.volumes[part], t, 0.02);
            group.dry.gain.setTargetAtTime(this.volumes[part], t, 0.02);
        }
    }

    setEnabled(on: boolean): void {
        this.on = on;
        saveSoundSetting(on);
        if (on) this.start();
        else void this.ctx?.suspend();
    }

    /**
     * After each step: what it did to the microphone's hull, read from the log
     * since last time. `bodies`, where given, finds the hulls meeting that the
     * log puts against the other one.
     */
    listen(log: ImpactLog, time: number, bodies?: Bodies): void {
        if (!this.on || this.body < 0) {
            this.cursor = log.count;
            return;
        }
        if (log.count < this.cursor) this.cursor = 0;
        const design = this.design;
        // One sound a kind a step: a round tearing through several modules is one blow, a volley one bang.
        const first = this.eventCount;
        for (let i = this.cursor; i < log.count; i++) {
            const kind = log.kind[i]!;
            const source = sourceOf(kind, log.speed[i]);
            if (source === null) continue;
            let x = log.localX[i]!;
            let y = log.localY[i]!;
            if (log.body[i] !== this.body) {
                // Hulls meeting are logged against one of the two only.
                if (log.other[i] !== this.body || bodies === undefined || this.body >= bodies.count) continue;
                const angle = bodies.angle[this.body]!;
                const dx = log.x[i]! - bodies.x[this.body]!;
                const dy = log.y[i]! - bodies.y[this.body]!;
                x = dx * Math.cos(angle) + dy * Math.sin(angle);
                y = -dx * Math.sin(angle) + dy * Math.cos(angle);
            }
            if (source === "shatter" || source === "strain") {
                const list = source === "shatter" ? this.shatters : this.strains;
                if (list.length < MOST_EVENTS) list.push({ x, y, energy: log.energy[i]!, time });
                continue;
            }
            const turret = source === "shot" && design !== null ? nearestTurret(design, x, y) : -1;
            // A round's faces are logged in the order it met them: one that comes straight out went through.
            const through = source === "impact" && i + 1 < log.count && log.kind[i + 1] === IMPACT_EXIT && log.body[i + 1] === log.body[i];
            this.add(first, source, turret, log.energy[i]!, x, y, log.speed[i]!, time, through);
        }
        this.cursor = log.count;
    }

    /**
     * Turret `turret` of `design`, the one about to be heard, firing a round
     * of `energy` joules at `time`, for a ship shown firing rather than fighting.
     */
    hearShot(design: ShipDesign, turret: number, energy: number, time: number): void {
        const module = design.modules[design.turrets[turret]?.module ?? -1];
        if (!this.on || module === undefined) return;
        this.add(this.eventCount, "shot", turret, energy, module.x, module.y, 0, time);
    }

    /** The ship redesigned rather than damaged: what came off or changed was not torn off or broken. */
    redesigned(): void {
        this.forget();
        this.design = null;
    }

    /** Nothing to hear: every continuous sound winds down. */
    hush(): void {
        this.eventCount = 0;
        if (this.ctx !== null) this.silence();
    }

    /** One impact into this step's events, from `first` on, merged with one of its kind and turret. */
    private add(
        first: number,
        source: Source,
        turret: number,
        energy: number,
        x: number,
        y: number,
        speed: number,
        time: number,
        through = false,
    ): void {
        let e: Event | undefined;
        for (let k = first; k < this.eventCount; k++) {
            const other = this.events[k]!;
            if (other.source === source && other.turret === turret) e = other;
        }
        if (e === undefined) {
            if (this.eventCount >= MOST_EVENTS) return;
            e = this.events[this.eventCount++] ??= { source, energy: 0, x: 0, y: 0, speed: 0, time: 0, loudest: 0, turret, through: 0 };
            e.source = source;
            e.turret = turret;
            e.energy = 0;
            e.through = 0;
            e.loudest = 0;
            e.speed = 0;
            e.time = time;
        }
        e.energy += energy;
        if (through) e.through += energy;
        e.speed = Math.max(e.speed, speed);
        // Heard from where the most of it landed.
        if (energy >= e.loudest) {
            e.loudest = energy;
            e.x = x;
            e.y = y;
        }
    }

    /** The log has been emptied, as a picture of the battle is taken. */
    drained(): void {
        this.cursor = 0;
    }

    /**
     * Each frame: play what the steps since the last frame did to `ship`, the
     * one the microphone is on, or nothing for none. `flowing` is false while
     * no battle time passes, as when paused or jumping. `time` is the view's
     * unless it keeps none, as a ship shown in the editor does not.
     */
    frame(view: Snapshot, ship: ShipView | null, speed: number, flowing: boolean, time = view.time): void {
        const ctx = this.ctx;
        const from = this.frameTime;
        this.frameTime = time;
        const body = ship?.body ?? -1;
        if (body !== this.body) {
            this.body = body;
            this.forget();
            // Another ship, not this one come apart.
            this.design = null;
        }
        if (ctx === null || !this.on || ctx.state !== "running" || ship === null) {
            this.eventCount = 0;
            // Forgotten, so turning sound on later does not hear everything since as just happening.
            this.forget();
            this.design = ship?.currentStructure ?? null;
            if (ctx !== null) this.silence();
            return;
        }
        const parts = this.parts;
        const design = ship.currentStructure;
        const mic = microphoneOf(ship, this.mic);
        this.ringLike(design.radius);
        const now = ctx.currentTime + LATENCY;
        const live = flowing && time > from && from >= 0;
        const dt = time - from;

        // Modules blown apart: each a blast of its own, heard where it was on the hull as it was, and not a piece coming off.
        this.shatteredModules.clear();
        for (const s of this.shatters) {
            const module = this.design === null ? undefined : moduleCentredAt(this.design, s.x, s.y);
            if (module !== undefined) this.shatteredModules.add(module.index);
            if (!live || !parts.damage) continue;
            const at = now + (speed > 0 ? Math.max(0, (s.time - view.dt - from) / speed) : 0);
            hear(this.lastMic, s.x, s.y, Math.min(1.3, 1.2 * blowLoudness(s.energy)), this.heard);
            if (this.heard.gain > INAUDIBLE) this.shattered(module?.stats.mass ?? 100, this.heard, at);
        }
        this.shatters.length = 0;

        // Welds strained: the hardest few, each from where it is.
        this.strains.sort((a, b) => b.energy - a.energy);
        for (let k = 0; k < Math.min(MOST_CREAKS, this.strains.length); k++) {
            const s = this.strains[k]!;
            if (!live || !parts.damage) break;
            const at = now + (speed > 0 ? Math.max(0, (s.time - view.dt - from) / speed) : 0) + 0.03 * k;
            hear(this.lastMic, s.x, s.y, strainLoudness(s.energy), this.heard);
            if (this.heard.gain > INAUDIBLE) this.creak(s.energy, this.heard, at);
        }
        this.strains.length = 0;

        // A piece come off: heard from where it was on the hull as it was.
        if (this.design !== null && this.design !== design) {
            const ripped = severing(this.design, design, this.lastMic, this.ripped, this.shatteredModules);
            if (live && parts.damage && ripped.loudness > INAUDIBLE) this.rip(ripped, now);
        }
        this.design = design;
        Object.assign(this.lastMic, mic);

        // Beams on the hull, told apart by what is burning on it now.
        const lanceShare = this.lanceShare(view, ship);

        // One-shot sounds, laid out across the frame as their steps were.
        let beamEnergy = 0;
        let plumeEnergy = 0;
        let plumeX = 0;
        let plumeY = 0;
        let beamX = 0;
        let beamY = 0;
        for (let i = 0; i < this.eventCount; i++) {
            const e = this.events[i]!;
            if (e.source === "plume") {
                plumeEnergy += e.energy;
                plumeX += e.energy * e.x;
                plumeY += e.energy * e.y;
                continue;
            }
            if (e.source === "beam") {
                beamEnergy += e.energy;
                beamX += e.energy * e.x;
                beamY += e.energy * e.y;
                continue;
            }
            if (!live) continue;
            const at = now + (speed > 0 ? Math.max(0, (e.time - view.dt - from) / speed) : 0);
            hear(mic, e.x, e.y, blowLoudness(e.energy), this.heard);
            if (this.heard.gain < INAUDIBLE) continue;
            if (e.source === "shot") {
                const gun = design.turrets[e.turret]?.gun;
                const sort = gun === undefined ? "gun" : gunSound(gun);
                if (sort === "rail" && parts.weapons) this.rail(gun!, e.energy, this.heard, at);
                else if (sort === "gun" && parts.weapons) this.shot(gun, e.energy, this.heard, at);
                if (gun !== undefined && parts.weapons && (sort === "rail" || sort === "gun")) this.reloading(gun, sort === "rail", e.time);
            } else if (e.source === "impact" && parts.hits) this.impact(e.energy, e.energy > 0 ? e.through / e.energy : 0, this.heard, at);
            else if (e.source === "exit" && parts.hits) this.penetration(e.energy, this.heard, at);
            else if (e.source === "crash" && parts.other) this.crash(e.energy, e.speed, this.heard, at);
            else if (e.source === "bump" && parts.other) this.bump(e.energy, this.heard, at);
        }
        this.eventCount = 0;
        this.reloaded(live, time, from, speed, now);

        const engines = engineNoise(ship, mic, this.throttles, this.engines);
        if (live && parts.engines && engines.lit > INAUDIBLE) this.valve(engines.lit, engines.litPan, engines.litCutoff, now, true);
        if (live && parts.engines && engines.out > INAUDIBLE) this.valve(engines.out, engines.outPan, engines.outCutoff, now, false);
        const changes = hullChangesOf(ship, mic, this.integrity, dt, this.changes);
        if (live && parts.damage && changes.destroyed.loudness > INAUDIBLE) this.groan(changes.destroyed, now);
        if (live && parts.damage && changes.battered.loudness > INAUDIBLE) this.buckle(changes.battered, now);
        const crawled = crawling(ship, mic, this.robots, this.heard);
        if (live && parts.other && crawled > 0) this.footfalls(crawled, now, speed > 0 ? dt / speed : 0);

        if (!live) {
            this.silence();
            return;
        }
        const t = ctx.currentTime;
        // Set at once, for a ship just picked or redesigned: only the design changes it.
        if (engines.full !== this.full) {
            this.full = engines.full;
            this.bus!.gain.cancelScheduledValues(t);
            this.bus!.gain.setValueAtTime(FULL_LOUDNESS / engines.full, t);
            this.dry!.gain.cancelScheduledValues(t);
            this.dry!.gain.setValueAtTime(FULL_LOUDNESS / engines.full, t);
        }
        const on = parts.engines ? 1 : 0;
        this.burn(this.bigBurn!, on * engines.big, engines.bigSize, engines.pan, engines.cutoff);
        this.burn(this.smallBurn!, on * engines.small, engines.smallSize, engines.pan, engines.cutoff);

        // A plume on the hull: its power roars on the plate as the engines making it would, and adds as theirs do.
        const plumePower = dt > 0 ? plumeEnergy / dt : 0;
        if (plumeEnergy > 0 && parts.hits) hear(mic, plumeX / plumeEnergy, plumeY / plumeEnergy, plumeLoudness(plumePower), this.heard);
        else this.heard.gain = 0;
        const blast = decade(plumePower, 1e5, 1e8);
        this.burn(this.blast!, this.heard.gain, blast, this.heard.pan, this.heard.cutoff);
        this.follow(this.scour!, 0.3 * this.heard.gain, this.heard.pan, Math.max(1500, Math.min(this.heard.cutoff, 4000)), FOLLOW);

        // A beam on the hull: power, not energy, is what it sizzles with.
        const power = dt > 0 ? beamEnergy / dt : 0;
        if (beamEnergy > 0) hear(mic, beamX / beamEnergy, beamY / beamEnergy, decade(power, 1e3, 1e9), this.heard);
        else this.heard.gain = 0;
        this.follow(
            this.sizzle!,
            parts.hits ? 0.35 * this.heard.gain * (1 - lanceShare) : 0,
            this.heard.pan,
            Math.max(2000, this.heard.cutoff),
            0.02,
        );
        // Heated in pulses, with the ripple of what powers the beam, the plate buzzes.
        const beamOn = parts.hits ? this.heard.gain * (1 - lanceShare) : 0;
        this.buzzTone!.frequency.setTargetAtTime(200 + 40 * decade(power, 1e3, 1e9), t, 0.2);
        this.follow(this.buzz!, 0.25 * beamOn, this.heard.pan, Math.min(900, Math.max(300, this.heard.cutoff)), 0.02);
        this.follow(this.spatter!, 1.2 * beamOn, this.heard.pan, Math.max(1500, Math.min(this.heard.cutoff, 6000)), 0.02);
        this.follow(
            this.scorch!,
            parts.hits ? 0.5 * this.heard.gain * lanceShare : 0,
            this.heard.pan,
            Math.min(1500, this.heard.cutoff),
            0.02,
        );

        const vent = venting(ship, mic, this.venting);
        // A 5 mm hole hisses about 6 kHz, a 40 cm one under 1 kHz.
        const hiss = vent.width > 0 ? 6000 * Math.sqrt(0.005 / Math.max(0.005, vent.width)) : 4000;
        this.follow(this.vent!, parts.damage ? 0.1 * Math.min(3, vent.gain) : 0, vent.pan, Math.min(hiss, vent.cutoff), FOLLOW);

        const mending = changes.mending;
        this.follow(this.weld!, parts.other ? 0.12 * mending.gain : 0, mending.pan, Math.min(mending.cutoff, 5000), 0.1);
        const pads = padding(ship, mic, this.heard);
        this.follow(this.padHum!, parts.other ? 0.1 * Math.min(1.5, pads.gain) : 0, pads.pan, Math.min(pads.cutoff, 2400), 0.1);
        this.padTone!.frequency.setTargetAtTime(55 + 25 * Math.min(1, pads.gain), t, 0.3);

        // A rail gun's bank, or a beam's or lance's capacitor: rising as it fills, for as long as it takes, only while it charges.
        const charge = charging(ship, mic, this.charging);
        if (!parts.weapons) charge.gain = 0;
        // Six octaves, ending at the top of hearing and beyond for a fast round.
        const pitch = 300 * 2 ** ((5.5 + 0.7 * charge.fast) * charge.fill);
        this.chargeTone!.frequency.setTargetAtTime(pitch, t, FOLLOW);
        this.follow(this.charge!, 0.005 * charge.gain, charge.pan, Math.max(1.2 * pitch, Math.min(charge.cutoff, 2 * pitch)), FOLLOW);

        this.firing(view, ship, mic, t, live, now);
    }

    /** A continuous sound set to follow: how loud, where, how bright. */
    private follow(drone: Drone, gain: number, pan: number, cutoff: number, time: number): void {
        const t = this.ctx!.currentTime;
        drone.gain.gain.setTargetAtTime(gain, t, time);
        drone.pan.pan.setTargetAtTime(pan, t, FOLLOW);
        drone.filter.frequency.setTargetAtTime(cutoff, t, FOLLOW);
    }

    private forget(): void {
        this.reloads.length = 0;
        this.throttles.length = 0;
        this.integrity.clear();
        this.robots.length = 0;
        this.stride = 0;
        this.shatters.length = 0;
        this.strains.length = 0;
        this.beamPower = -1;
    }

    /** The share of the beams ending on `ship` that are plasma lances', by power. */
    private lanceShare(view: Snapshot, ship: ShipView): number {
        const reach = ship.currentStructure.radius * 1.2;
        let all = 0;
        let lance = 0;
        for (let b = 0; b < view.beamCount; b++) {
            const dx = view.beamEndX[b]! - ship.x;
            const dy = view.beamEndY[b]! - ship.y;
            if (dx * dx + dy * dy > reach * reach) continue;
            const p = view.beamPower[b]!;
            all += p;
            if (view.beamPlasma[b] === 1) lance += p;
        }
        return all > 0 ? lance / all : 0;
    }

    /** The ship's own beams and lances going out: the hum of what powers a beam, a lance burning and spitting, heard where they leave. */
    private firing(view: Snapshot, ship: ShipView, mic: Microphone, t: number, live: boolean, now: number): void {
        let beam = 0;
        let bx = 0;
        let by = 0;
        let lance = 0;
        let lx = 0;
        let ly = 0;
        const radius = ship.currentStructure.radius;
        const c = Math.cos(ship.angle);
        const s = Math.sin(ship.angle);
        for (let b = 0; b < view.beamCount; b++) {
            if (view.beamTeam[b] !== ship.team) continue;
            const dx = view.beamStartX[b]! - ship.x;
            const dy = view.beamStartY[b]! - ship.y;
            if (dx * dx + dy * dy > radius * radius) continue;
            const p = view.beamPower[b]!;
            const x = p * (dx * c + dy * s);
            const y = p * (-dx * s + dy * c);
            if (view.beamPlasma[b] === 1) {
                lance += p;
                lx += x;
                ly += y;
            } else {
                beam += p;
                bx += x;
                by += y;
            }
        }
        const parts = this.parts;
        if (beam > 0) {
            bx /= beam;
            by /= beam;
        }
        // A beam locks on until it is done, so a step in the power is one switched on or off.
        const step = beam - this.beamPower;
        if (live && parts.weapons && this.beamPower >= 0 && Math.abs(step) > 0.01 * Math.max(beam, this.beamPower)) {
            const on = step > 0;
            hear(mic, on ? bx : this.beamX, on ? by : this.beamY, beamLoudness(Math.abs(step)), this.heard);
            this.switched(Math.abs(step), on, this.heard, now);
        }
        this.beamPower = beam;
        if (beam > 0) {
            this.beamX = bx;
            this.beamY = by;
        }
        if (beam > 0 && parts.weapons) hear(mic, bx, by, beamLoudness(beam), this.heard);
        else this.heard.gain = 0;
        this.follow(this.hum!, 0.25 * this.heard.gain, this.heard.pan, Math.min(this.heard.cutoff, 1800), 0.015);
        this.humTone!.frequency.setTargetAtTime(100 + 20 * decade(beam, 1e3, 1e9), t, 0.2);
        if (lance > 0 && parts.weapons) hear(mic, lx / lance, ly / lance, 0.5 + 0.5 * decade(lance, 1e8, 1e10), this.heard);
        else this.heard.gain = 0;
        // Like an engine burning and a beam humming at once, the hum spitting as its arc does.
        const size = decade(lance, 1e8, 1e10);
        const g = this.heard.gain;
        this.burn(this.lanceBurn!, 2 * g, 0.6 + 0.4 * size, this.heard.pan, this.heard.cutoff);
        this.follow(this.lanceHum!, 0.3 * g, this.heard.pan, Math.min(this.heard.cutoff, 1500), 0.015);
        this.lanceTone!.frequency.setTargetAtTime(110 - 40 * size, t, 0.2);
        this.follow(this.arc!, 0.9 * g, this.heard.pan, Math.min(this.heard.cutoff, 2500), 0.015);
        // Charged and waiting: its lightning crackles, louder the fuller it is.
        const spark = parts.weapons && lance === 0 ? sparking(ship, mic, this.sparking) : null;
        const held = spark === null ? 0 : spark.gain * spark.fill;
        this.follow(this.spark!, 0.6 * held, spark?.pan ?? 0, Math.min(spark?.cutoff ?? 4000, 4000), 0.05);
    }

    dispose(): void {
        window.removeEventListener("pointerdown", this.unlock);
        window.removeEventListener("keydown", this.unlock);
        document.removeEventListener("visibilitychange", this.visibility);
        void this.ctx?.close();
        this.ctx = null;
    }

    private start(): void {
        if (this.ctx === null) this.build();
        if (this.ctx!.state === "suspended") void this.ctx!.resume();
    }

    private silence(): void {
        const t = this.ctx!.currentTime;
        for (const drone of [
            this.bigBurn?.rumble,
            this.bigBurn?.roar,
            this.bigBurn?.popping,
            this.smallBurn?.rumble,
            this.smallBurn?.roar,
            this.smallBurn?.popping,
            this.sizzle,
            this.buzz,
            this.spatter,
            this.vent,
            this.hum,
            this.charge,
            this.lanceBurn?.rumble,
            this.lanceBurn?.roar,
            this.lanceBurn?.popping,
            this.blast?.rumble,
            this.blast?.roar,
            this.blast?.popping,
            this.scour,
            this.lanceHum,
            this.arc,
            this.spark,
            this.scorch,
            this.weld,
            this.padHum,
        ])
            drone?.gain.gain.setTargetAtTime(0, t, 0.05);
        this.bigBurn?.flutter.gain.setTargetAtTime(0, t, 0.05);
        this.smallBurn?.flutter.gain.setTargetAtTime(0, t, 0.05);
        this.lanceBurn?.flutter.gain.setTargetAtTime(0, t, 0.05);
        this.blast?.flutter.gain.setTargetAtTime(0, t, 0.05);
    }

    private build(): void {
        const ctx = new AudioContext();
        this.ctx = ctx;
        this.white = noiseBuffer(ctx, 2, false);
        this.brown = noiseBuffer(ctx, 4, true);
        this.pink = pinkNoise(ctx, 4);
        this.pops = crackleNoise(ctx, 4);
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -18;
        compressor.ratio.value = 6;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.25;
        this.master = ctx.createGain();
        this.master.gain.value = 0.8;
        compressor.connect(this.master).connect(ctx.destination);
        // Everything heard goes through the hull, which rings with it.
        this.bus = ctx.createGain();
        this.full = 0;
        this.bus.connect(compressor);
        this.dry = ctx.createGain();
        this.dry.connect(compressor);
        const groups = {} as Record<SoundPart, { wet: GainNode; dry: GainNode }>;
        for (const { part } of SOUND_PARTS) {
            const wet = ctx.createGain();
            wet.connect(this.bus);
            const dry = ctx.createGain();
            dry.connect(this.dry);
            groups[part] = { wet, dry };
        }
        this.groups = groups;
        this.turnUp();
        this.reverb = ctx.createConvolver();
        this.ringRadius = -1;
        const wet = ctx.createGain();
        wet.gain.value = 0.45;
        this.bus.connect(this.reverb).connect(wet).connect(compressor);

        this.bigBurn = this.burner("engines");
        this.smallBurn = this.burner("engines");
        this.sizzle = this.drone("hits", this.white, "highpass", 3000, 0.7);
        this.buzz = this.drone("hits", null, "bandpass", 600, 0.8);
        this.buzzTone = ctx.createOscillator();
        this.buzzTone.type = "square";
        this.buzzTone.frequency.value = 110;
        this.buzzTone.connect(this.buzz.filter);
        this.buzzTone.start();
        this.crackle(this.buzz, 20, 1);
        this.spatter = this.drone("hits", this.pops, "highpass", 1500, 0.7);
        this.crackle(this.spatter, 15, 3);
        this.vent = this.drone("damage", this.white, "bandpass", 4000, 0.5);
        this.charge = this.drone("weapons", null, "lowpass", 3000, 0.7);
        this.chargeTone = ctx.createOscillator();
        this.chargeTone.type = "sawtooth";
        this.chargeTone.connect(this.charge.filter);
        this.chargeTone.start();
        this.hum = this.drone("weapons", null, "lowpass", 900, 1);
        this.humTone = ctx.createOscillator();
        this.humTone.type = "sawtooth";
        this.humTone.frequency.value = 110;
        this.humTone.connect(this.hum.filter);
        this.humTone.start();
        this.lanceBurn = this.burner("weapons");
        this.blast = this.burner("hits");
        this.scour = this.drone("hits", this.white, "bandpass", 2500, 0.5);
        this.crackle(this.scour, 30);
        this.lanceHum = this.drone("weapons", null, "lowpass", 1500, 1);
        this.lanceTone = ctx.createOscillator();
        this.lanceTone.type = "sawtooth";
        this.lanceTone.frequency.value = 90;
        this.lanceTone.connect(this.lanceHum.filter);
        this.lanceTone.start();
        this.crackle(this.lanceHum, 70, 3);
        this.arc = this.drone("weapons", this.pops, "bandpass", 2500, 0.6);
        this.crackle(this.arc, 30);
        this.spark = this.drone("weapons", this.pops, "bandpass", 4000, 0.8);
        this.crackle(this.spark, 12, 3);
        // The lance's pulse roaring on the hull it reaches.
        this.scorch = this.drone("hits", this.brown, "bandpass", 600, 0.6);
        this.crackle(this.scorch, 40);
        // Robots mending: the spit of a welding arc, never steady.
        this.weld = this.drone("other", this.white, "bandpass", 3500, 1.2);
        this.crackle(this.weld, 25);
        // A pad's field: mains-like hum and its buzz.
        this.padHum = this.drone("other", null, "lowpass", 1200, 0.7);
        this.padTone = ctx.createOscillator();
        this.padTone.type = "square";
        this.padTone.frequency.value = 60;
        this.padTone.connect(this.padHum.filter);
        this.padTone.start();
    }

    /**
     * An engine burning: a deep rumble that surges, a broad rough roar above
     * it, and the crackle of a big one. No tone: a burn is noise.
     */
    private burner(part: SoundPart): Burn {
        const ctx = this.ctx!;
        const rumble = this.drone(part, this.brown, "lowpass", 150, 0.7);
        const rumbleLow = ctx.createBiquadFilter();
        rumbleLow.type = "lowshelf";
        rumbleLow.gain.value = 6;
        rumble.filter.disconnect();
        rumble.filter.connect(rumbleLow).connect(rumble.gain);
        const surge = ctx.createBiquadFilter();
        surge.type = "lowpass";
        surge.frequency.value = 14;
        const flutter = ctx.createGain();
        flutter.gain.value = 0;
        // Slow noise shaking the rumble's level: combustion is never steady.
        this.loop(this.white!).connect(surge).connect(flutter).connect(rumble.gain.gain);
        // Broad noise between a low edge and a high one: a bigger engine reaches both further.
        const roar = this.drone(part, null, "lowpass", 250, 0.7);
        const roarHigh = ctx.createBiquadFilter();
        roarHigh.type = "highpass";
        roarHigh.frequency.value = 60;
        this.loop(this.pink!).connect(roarHigh).connect(roar.filter);
        // Fast, uneven shaking: the roughness of a burn.
        const shake = this.crackle(roar, 60).filter;
        // Sharp one-sided pops at random, mostly small, now and then a loud one.
        const popping = this.drone(part, null, "lowpass", 9000, 0.7);
        const popsHigh = ctx.createBiquadFilter();
        popsHigh.type = "highpass";
        popsHigh.frequency.value = 400;
        const pops = this.loop(this.pops!);
        pops.connect(popsHigh).connect(popping.filter);
        return { rumble, rumbleLow, flutter, surge, roar, roarHigh, shake, popping, pops };
    }

    /** Engines of a `size` burning at loudness `level`: bigger is lower, slower, broader past middling, and crackles. */
    private burn(burn: Burn, level: number, size: number, pan: number, cutoff: number): void {
        const t = this.ctx!.currentTime;
        const small = 1 - size;
        burn.rumble.gain.gain.setTargetAtTime(0.05 * level, t, FOLLOW);
        burn.flutter.gain.setTargetAtTime(0.05 * level, t, FOLLOW);
        burn.rumble.pan.pan.setTargetAtTime(pan, t, FOLLOW);
        burn.rumble.filter.frequency.setTargetAtTime(Math.min(cutoff, 60 * 2 ** (2.5 * small)), t, FOLLOW);
        burn.rumbleLow.frequency.setTargetAtTime(35 * 2 ** (2 * small), t, FOLLOW);
        const broad = Math.max(0, (size - BROAD_FROM) / (1 - BROAD_FROM)) ** 1.5;
        const top = 180 * 2 ** (3 * small) + 3000 * broad;
        this.follow(burn.roar, 0.25 * level, pan, Math.min(cutoff, top), FOLLOW);
        burn.roarHigh.frequency.setTargetAtTime(25 * 2 ** (2 * small), t, FOLLOW);
        const crackling = Math.max(0, (size - CRACKLE_FROM) / (1 - CRACKLE_FROM)) ** 1.5;
        this.follow(burn.popping, 0.5 * level * crackling, pan, Math.min(cutoff, 9000), FOLLOW);
        burn.pops.playbackRate.setTargetAtTime(0.7 + 0.6 * small, t, FOLLOW);
        burn.surge.frequency.setTargetAtTime(5 + 25 * small, t, FOLLOW);
        burn.shake.frequency.setTargetAtTime(15 + 90 * small, t, FOLLOW);
    }

    /** Noise shaking a drone's level about `rate` times a second, so it spits and crackles. */
    private crackle(drone: Drone, rate: number, depth = 2): { filter: BiquadFilterNode; shake: GainNode } {
        const ctx = this.ctx!;
        const shake = ctx.createGain();
        shake.gain.value = 0.6;
        drone.filter.disconnect();
        drone.filter.connect(shake).connect(drone.gain);
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = rate;
        const deep = ctx.createGain();
        deep.gain.value = depth;
        this.loop(this.white!).connect(filter).connect(deep).connect(shake.gain);
        return { filter, shake };
    }

    /** A continuous sound, silent until set. */
    private drone(part: SoundPart, buffer: AudioBuffer | null, type: BiquadFilterType, frequency: number, q: number): Drone {
        const ctx = this.ctx!;
        const filter = ctx.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = frequency;
        filter.Q.value = q;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        const pan = ctx.createStereoPanner();
        filter.connect(gain).connect(pan).connect(this.groups![part].wet);
        if (buffer !== null) this.loop(buffer).connect(filter);
        return { filter, gain, pan };
    }

    private loop(buffer: AudioBuffer): AudioBufferSourceNode {
        const source = this.ctx!.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.start(0, Math.random() * buffer.duration);
        return source;
    }

    /** The hull's ring, as an impulse response: a bigger hull rings lower and longer. */
    private ringLike(radius: number): void {
        if (this.ringRadius > 0 && Math.abs(radius - this.ringRadius) < 0.2 * this.ringRadius) return;
        this.ringRadius = radius;
        // Built once a size, a fifth apart: building one is millions of sines.
        const size = Math.round(Math.log(Math.max(radius, 0.5)) / Math.log(1.2));
        let ring = this.rings.get(size);
        if (ring === undefined) this.rings.set(size, (ring = hullRing(this.ctx!, 1.2 ** size)));
        this.reverb!.buffer = ring;
    }

    /** Where a one-shot sound goes: through the hull's dulling and to its side, and `ring` of it into the hull's ring. */
    private voice(part: SoundPart, heard: Heard, at: number, length: number, ring = 1): AudioNode | null {
        if (this.voices >= MOST_VOICES) return null;
        const ctx = this.ctx!;
        const dull = ctx.createBiquadFilter();
        dull.type = "lowpass";
        dull.frequency.value = heard.cutoff;
        const pan = ctx.createStereoPanner();
        pan.pan.value = heard.pan;
        dull.connect(pan);
        const wet = ctx.createGain();
        wet.gain.value = ring;
        pan.connect(wet).connect(this.groups![part].wet);
        const dry = ctx.createGain();
        dry.gain.value = 1 - ring;
        pan.connect(dry).connect(this.groups![part].dry);
        this.voices++;
        // A silent source whose end says when the voice is done.
        const timer = ctx.createConstantSource();
        timer.offset.value = 0;
        timer.connect(pan);
        timer.start(at);
        timer.stop(at + length);
        timer.onended = () => {
            this.voices--;
            dull.disconnect();
            pan.disconnect();
            wet.disconnect();
            dry.disconnect();
        };
        return dull;
    }

    /** A burst of noise through a filter, struck at `at` and dying away over `decay`. */
    private burst(
        into: AudioNode,
        at: number,
        gain: number,
        decay: number,
        type: BiquadFilterType,
        frequency: number,
        q: number,
        brown = false,
    ): void {
        const ctx = this.ctx!;
        const source = ctx.createBufferSource();
        source.buffer = brown ? this.brown : this.white;
        const filter = ctx.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = frequency;
        filter.Q.value = q;
        const envelope = ctx.createGain();
        strike(envelope.gain, at, gain, 0.001, decay);
        source.connect(filter).connect(envelope).connect(into);
        source.start(at, Math.random() * (source.buffer!.duration - decay - 0.1));
        source.stop(at + decay + 0.05);
    }

    /** A sine falling from `high` to `low` Hz: the body of a thump. */
    private thump(into: AudioNode, at: number, gain: number, decay: number, high: number, low: number): void {
        this.sweep(into, at, gain, decay, high, low, Math.min(0.08, decay * 0.5), "sine");
    }

    /** An oscillator falling from `high` to `low` Hz over `fall` seconds, struck and dying away over `decay`. */
    private sweep(
        into: AudioNode,
        at: number,
        gain: number,
        decay: number,
        high: number,
        low: number,
        fall: number,
        type: OscillatorType,
    ): void {
        const ctx = this.ctx!;
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(high, at);
        osc.frequency.exponentialRampToValueAtTime(low, at + fall);
        const envelope = ctx.createGain();
        strike(envelope.gain, at, gain, 0.002, decay);
        osc.connect(envelope).connect(into);
        osc.start(at);
        osc.stop(at + decay + 0.05);
    }

    /**
     * A beam's power switched on or off: the click of the switch, and on, the
     * thump of the surge shaking its mountings. More power is lower and louder.
     */
    private switched(power: number, on: boolean, heard: Heard, at: number): void {
        const size = decade(power, 1e6, 1e8);
        const into = this.voice("weapons", heard, at, 0.4);
        if (into === null) return;
        const g = heard.gain;
        const pitch = 3000 * 2 ** (-2 * size);
        if (on) {
            this.burst(into, at, (0.3 + 0.5 * size) * g, 0.006 + 0.02 * size, "bandpass", pitch, 5);
            this.thump(into, at + 0.004, (0.2 + 0.6 * size) * g, 0.06 + 0.2 * size, 140 - 60 * size, 45);
            this.burst(into, at + 0.004, 0.4 * size * g, 0.05 + 0.15 * size, "lowpass", 200, 0.7, true);
        } else {
            this.burst(into, at, (0.3 + 0.4 * size) * g, 0.006 + 0.015 * size, "bandpass", 1.2 * pitch, 5);
            this.thump(into, at + 0.004, 0.3 * size * g, 0.04 + 0.08 * size, 110 - 40 * size, 45);
        }
    }

    /**
     * A gun firing, heard through its mount: the hard crack of the charge going
     * off, the pop of the barrel taking it, the kick of the recoil, a little of
     * the hull ringing, and the mechanism cycling. Bigger is longer and fuller
     * below, never duller; faster is brighter.
     */
    private shot(gun: GunStats | undefined, energy: number, heard: Heard, at: number): void {
        const d = decade(energy, 1e3, 1e8);
        const size = gun === undefined ? d : decade(gun.calibre, 0.005, 0.5);
        const fast = gun === undefined ? 0.5 : decade(gun.muzzleSpeed, 300, 3000);
        const into = this.voice("weapons", heard, at, 0.6 + 0.4 * size);
        if (into === null) return;
        const g = heard.gain;
        this.burst(into, at, 1.2 * g, 0.004 + 0.02 * size, "highpass", 600 + 1400 * fast, 0.5);
        // The charge burning out: a rough, rolling boom rather than one blow.
        this.burst(into, at, (0.6 + 0.6 * size) * g, 0.05 + 0.25 * size, "lowpass", 1200 + 1500 * fast, 0.5);
        this.grit(into, at, (0.4 + 0.6 * size) * g, 0.04 + 0.2 * size);
        this.burst(into, at, 0.8 * size * g, 0.08 + 0.3 * size, "lowpass", 160, 0.7, true);
        this.ring(into, at, 0.06 * g, blowPitch(energy), 0.1 + 0.15 * size);
    }

    /**
     * A rail gun firing: no charge going off, but its bank dumping into the
     * rails in a violent electric crack, the arc spitting, and the round
     * slamming out. A faster round snaps higher; a bigger one kicks harder.
     */
    private rail(gun: GunStats, energy: number, heard: Heard, at: number): void {
        const size = decade(gun.calibre, 0.005, 0.5);
        const fast = decade(gun.muzzleSpeed, 1000, 10000);
        const into = this.voice("weapons", heard, at, 1);
        if (into === null) return;
        const g = heard.gain;
        // The bank dumping into the rails: a violent electric crack, the arc spitting as the round leaves.
        this.burst(into, at, 2.2 * g, 0.004, "highpass", 2500, 0.7);
        this.burst(into, at, 1.2 * g, 0.015, "highpass", 200, 0.5);
        this.grit(into, at, (0.7 + 0.5 * size) * g, 0.03 + 0.06 * size);
        this.sweep(into, at, 0.5 * g, 0.06, 2000 + 4000 * fast, 150, 0.04, "sawtooth");
        // The round slamming out and the rails kicking back in their mount.
        this.burst(into, at, (1 + 0.6 * size) * g, 0.03 + 0.1 * size, "lowpass", 4000, 0.5);
        // Most of its body in the middle, where every speaker plays it.
        this.burst(into, at, (1.2 + 1.2 * size) * g, 0.08 + 0.25 * size, "bandpass", 1000, 0.6);
        this.burst(into, at, 1.4 * size * g, 0.1 + 0.35 * size, "lowpass", 160, 0.7, true);
        this.ring(into, at, 0.1 * g, blowPitch(energy), 0.1 + 0.2 * size);
    }

    /**
     * What a gun's reload will sound like, from the shot at `time`: a click
     * as the breech opens, another just before it is ready, and for a long
     * one the mechanism working between. A rail gun's are quick and simple:
     * most of its wait is the bank charging.
     */
    private reloading(gun: GunStats, rail: boolean, time: number): void {
        const size = decade(gun.calibre, 0.005, 0.5);
        const cycle = gun.cycleTime;
        const sounds = this.reloads;
        const add = (after: number, kind: ReloadKind): void => {
            if (sounds.length >= MOST_RELOADS) sounds.shift();
            sounds.push({ time: time + after, kind, size, gain: this.heard.gain, pan: this.heard.pan, cutoff: this.heard.cutoff });
        };
        if (rail) {
            add(Math.min(0.06, 0.2 * cycle), "open");
            add(Math.min(0.2, 0.5 * cycle), "shut");
            return;
        }
        const open = Math.min(0.1 + 0.2 * size, 0.25 * cycle);
        const shut = Math.max(open + 0.05, cycle - 0.1 - 0.15 * size);
        add(open, "open");
        const between = Math.min(4, Math.floor((shut - open) / 1.2));
        for (let k = 1; k <= between; k++) add(open + ((shut - open) * (k - 0.2 + 0.4 * Math.random())) / (between + 1), "work");
        add(shut, "shut");
    }

    /** The reload sounds falling due between `from` and `time` on the simulation's clock. */
    private reloaded(live: boolean, time: number, from: number, speed: number, now: number): void {
        const sounds = this.reloads;
        // Gone back in time: what was to come never will.
        if (time < from) sounds.length = 0;
        let kept = 0;
        for (const r of sounds) {
            if (r.time > time && r.time - time < 60) {
                sounds[kept++] = r;
                continue;
            }
            if (!live || r.time <= from) continue;
            this.heard.gain = r.gain;
            this.heard.pan = r.pan;
            this.heard.cutoff = r.cutoff;
            const at = now + (speed > 0 ? Math.max(0, (r.time - from) / speed) : 0);
            const into = this.voice("weapons", this.heard, at, 0.3);
            if (into === null) continue;
            const g = r.gain;
            const big = r.size;
            if (r.kind === "work") {
                // The mechanism moving: a smaller tick and slide.
                this.burst(into, at, (0.02 + 0.13 * big * big) * g, 0.02, "bandpass", 1800 * 2 ** -big, 3);
                this.burst(into, at + 0.03, (0.01 + 0.1 * big * big) * g, 0.06, "bandpass", 900 * 2 ** -big, 1.5);
                continue;
            }
            // A breech opening or slamming shut: bigger is louder and deeper, with a clunk under it.
            const pitch = (r.kind === "open" ? 3200 : 2400) * 2 ** (-1.5 * big);
            // Squared, so the biggest guns keep their weight and a light turret's is a tick.
            this.burst(into, at, (0.05 + 0.4 * big * big) * g, 0.02 + 0.03 * big, "bandpass", pitch, 6);
            this.burst(into, at, 0.6 * big * big * g, 0.04 + 0.1 * big, "lowpass", 300, 0.7, true);
        }
        sounds.length = kept;
    }

    /** A short burst of uneven pops: what makes a blast rough rather than smooth. */
    private grit(into: AudioNode, at: number, gain: number, decay: number): void {
        const ctx = this.ctx!;
        const source = ctx.createBufferSource();
        source.buffer = this.pops!;
        const high = ctx.createBiquadFilter();
        high.type = "highpass";
        high.frequency.value = 300;
        const envelope = ctx.createGain();
        strike(envelope.gain, at, gain, 0.001, decay);
        source.connect(high).connect(envelope).connect(into);
        source.start(at, Math.random() * (source.buffer.duration - decay - 0.1));
        source.stop(at + decay + 0.05);
    }

    /**
     * A round or fragment striking: the crack of the blow and the thud of the
     * plate and frame taking it. A welded plate is damped, so only a heavy blow
     * that stops rings it, and briefly; a small one is a tick that dies where
     * it lands, too small to ring the whole hull. A heavy one booms and
     * crunches through the frame. One that punches `through` (a share, 0 to 1)
     * spends itself tearing the plate instead: a sharper crack, less thud.
     */
    private impact(energy: number, through: number, heard: Heard, at: number): void {
        const d = decade(energy, 1e3, 1e8);
        const heavy = Math.max(0, (d - 0.3) / 0.7);
        const stopped = 1 - through;
        const into = this.voice("hits", heard, at, 0.8, 0.15 + 0.85 * d * d);
        if (into === null) return;
        const g = heard.gain;
        this.burst(into, at, (0.9 + 0.3 * through) * g, 0.004 + 0.01 * d, "bandpass", 3500 - 1500 * d, 0.8);
        this.thump(into, at, (0.2 + 1.2 * d * d) * (0.4 + 0.6 * stopped) * g, 0.04 + 0.25 * d, 160, 35 + 45 * (1 - d));
        this.burst(into, at, 0.5 * d * stopped * g, 0.03 + 0.12 * d, "lowpass", 500, 0.7, true);
        if (heavy > 0) {
            this.burst(into, at, 1.2 * heavy * heavy * (0.5 + 0.5 * stopped) * g, 0.1 + 0.4 * heavy, "lowpass", 150, 0.7, true);
            this.grit(into, at, 0.7 * heavy * g, 0.04 + 0.2 * heavy);
            this.ring(into, at, 0.35 * heavy * (0.2 + 0.8 * stopped) * g, blowPitch(energy), 0.05 + 0.3 * heavy);
        }
    }

    /** A round tearing out through a plate: the crack of it giving, the shriek and crunch of torn metal. */
    private penetration(energy: number, heard: Heard, at: number): void {
        const d = decade(energy, 1e3, 1e8);
        const into = this.voice("hits", heard, at, 0.6);
        if (into === null) return;
        const g = heard.gain;
        this.burst(into, at, 0.5 * g, 0.01, "highpass", 4000, 0.7);
        this.burst(into, at, (0.3 + 0.6 * d) * g, 0.05 + 0.25 * d, "lowpass", 1400, 0.7);
        this.burst(into, at + 0.005, 0.3 * g, 0.08 + 0.2 * d, "bandpass", 3000, 4);
    }

    /** Hulls meeting hard: a blow that grinds on for as long as they close. */
    private crash(energy: number, speed: number, heard: Heard, at: number): void {
        const d = decade(energy, 1e3, 1e8);
        const ring = 0.25 + 0.9 * d;
        const scrape = Math.min(1.5, 0.15 + speed / 40);
        const into = this.voice("other", heard, at, Math.max(ring, scrape) + 0.3);
        if (into === null) return;
        const g = heard.gain;
        this.ring(into, at, g, blowPitch(energy), ring);
        this.thump(into, at, g, 0.1 + 0.3 * d, 180, 45 + 40 * (1 - d));
        this.burst(into, at, (0.15 + 0.6 * d) * g, 0.05 + 0.25 * d, "lowpass", 1400, 0.7);
        this.burst(into, at, 0.6 * g, scrape, "bandpass", 500, 1.5, true);
        this.burst(into, at, 0.3 * g, scrape * 0.8, "bandpass", 2600, 3);
    }

    /** Hulls touching gently: a soft clunk, as a fighter settling or a nudge. */
    private bump(energy: number, heard: Heard, at: number): void {
        const into = this.voice("other", heard, at, 0.5);
        if (into === null) return;
        const g = heard.gain;
        this.thump(into, at, 0.8 * g, 0.12, 140, 60);
        this.ring(into, at, 0.3 * g, blowPitch(energy) * 0.8, 0.3);
        this.burst(into, at, 0.3 * g, 0.08, "lowpass", 400, 0.7, true);
    }

    /** A plate struck: its modes ringing for about `ring` seconds, inharmonic, as a plate's are, a little drawn at random so no two blows match. */
    private ring(into: AudioNode, at: number, g: number, pitch: number, ring: number): void {
        const ctx = this.ctx!;
        const base = pitch * (0.85 + 0.3 * Math.random());
        const strikeSource = ctx.createBufferSource();
        strikeSource.buffer = this.white;
        const strikeGain = ctx.createGain();
        strike(strikeGain.gain, at, 1, 0.0005, 0.006);
        strikeSource.connect(strikeGain);
        strikeSource.start(at, Math.random() * 1.5);
        strikeSource.stop(at + 0.02);
        for (const [ratio, share] of PLATE_MODES) {
            const f = base * ratio * (0.97 + 0.06 * Math.random());
            if (f > 16000) continue;
            const mode = ctx.createBiquadFilter();
            mode.type = "bandpass";
            mode.frequency.value = f;
            // A mode rings for about Q / (π f) seconds, so Q is chosen for how long it should.
            const q = Math.min(400, Math.PI * f * ring * share);
            mode.Q.value = q;
            const level = ctx.createGain();
            // A narrow band passes little of a click, so it is made up.
            level.gain.value = 3 * g * share * Math.sqrt(q);
            strikeGain.connect(mode).connect(level).connect(into);
        }
    }

    /**
     * A valve opening or shutting: no blow, but the double tick of a poppet
     * leaving or meeting its seat, then the flow starting with a rising rush or
     * stopping with a falling one and the short knock of it halting in the line.
     * Kept quiet: it is heard because it is real, not because it matters.
     */
    private valve(loudness: number, pan: number, cutoff: number, at: number, open: boolean): void {
        const heard: Heard = { gain: Math.min(1, loudness), pan, cutoff };
        const into = this.voice("engines", heard, at, 0.4);
        if (into === null) return;
        const g = VALVE_GAIN * heard.gain;
        const tick = 2600 + 1200 * Math.random();
        const gap = 0.006 + 0.006 * Math.random();
        this.burst(into, at, g, 0.004, "bandpass", tick, 8);
        this.burst(into, at + gap, 0.6 * g, 0.004, "bandpass", tick * 1.3, 8);
        // The flow: a rush of noise sweeping up as the line fills, or down as it empties.
        const ctx = this.ctx!;
        const source = ctx.createBufferSource();
        source.buffer = this.white;
        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.Q.value = 1.5;
        const length = open ? 0.25 : 0.08;
        filter.frequency.setValueAtTime(open ? 500 : 2200, at + gap);
        filter.frequency.exponentialRampToValueAtTime(open ? 2200 : 500, at + gap + length);
        const envelope = ctx.createGain();
        envelope.gain.setValueAtTime(0, at + gap);
        envelope.gain.linearRampToValueAtTime(0.5 * g, at + gap + (open ? 0.08 : 0.005));
        envelope.gain.exponentialRampToValueAtTime(0.0001, at + gap + length);
        source.connect(filter).connect(envelope).connect(into);
        source.start(at + gap, Math.random());
        source.stop(at + gap + length + 0.02);
        // Water hammer: the column of propellant stopping dead rings the pipe, not the hull.
        if (!open) this.burst(into, at + gap, 0.4 * g, 0.12, "bandpass", 300 + 150 * Math.random(), 25);
    }

    /** Modules destroyed: the frame groaning as it gives, and the crunch of what goes. */
    private groan(broken: Breaking, at: number): void {
        const heard: Heard = { gain: Math.min(1, broken.loudness), pan: broken.pan, cutoff: broken.cutoff };
        const into = this.voice("damage", heard, at, 1.3);
        if (into === null) return;
        const ctx = this.ctx!;
        const g = heard.gain;
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        const start = 50 + 20 * Math.random();
        osc.frequency.setValueAtTime(start, at);
        osc.frequency.linearRampToValueAtTime(start * 0.6, at + 0.9);
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 350;
        const envelope = ctx.createGain();
        envelope.gain.setValueAtTime(0, at);
        envelope.gain.linearRampToValueAtTime(0.35 * g, at + 0.08);
        envelope.gain.exponentialRampToValueAtTime(0.0001, at + 1);
        osc.connect(filter).connect(envelope).connect(into);
        osc.start(at);
        osc.stop(at + 1.05);
        this.burst(into, at, 0.7 * g, 0.5, "lowpass", 900, 0.7);
        this.burst(into, at + 0.05, 0.4 * g, 0.35, "bandpass", 300, 1, true);
    }

    /**
     * A module shattering: no debris rattling, since its pieces fly off into
     * nothing, but the bang of it failing all at once, the fracture tearing
     * through it and the welds to its neighbours letting go, and the frame,
     * shocked, booming and ringing low. A heavier module is longer and deeper.
     */
    private shattered(mass: number, heard: Heard, at: number): void {
        const size = decade(mass, 10, 1e5);
        const into = this.voice("damage", heard, at, 1.2 + 1.5 * size);
        if (into === null) return;
        const g = heard.gain;
        this.burst(into, at, 1.8 * g, 0.01 + 0.03 * size, "highpass", 600, 0.5);
        this.burst(into, at, 1.2 * g, 0.15 + 0.2 * size, "lowpass", 2500, 0.7);
        this.tear(into, at + 0.01, (0.8 + 0.4 * size) * g, 0.25 + 0.45 * size, 3500, 250);
        this.tear(into, at + 0.08 + 0.1 * Math.random(), 0.5 * g, 0.15 + 0.25 * size, 2500, 400);
        this.burst(into, at, (1.2 + size) * g, 0.5 + 0.9 * size, "lowpass", 120, 0.7, true);
        this.thump(into, at, 1.5 * g, 0.4 + 0.5 * size, 120 - 40 * size, 28);
        this.ring(into, at, 0.4 * g, 250 - 150 * size, 0.8 + 1.2 * size);
    }

    /** Metal tearing: crackle and a rush through a band falling from `high` to `low` Hz as the tear runs. */
    private tear(into: AudioNode, at: number, gain: number, length: number, high: number, low: number): void {
        const ctx = this.ctx!;
        const band = ctx.createBiquadFilter();
        band.type = "bandpass";
        band.Q.value = 2;
        band.frequency.setValueAtTime(high, at);
        band.frequency.exponentialRampToValueAtTime(low, at + length);
        const envelope = ctx.createGain();
        envelope.gain.setValueAtTime(0, at);
        envelope.gain.linearRampToValueAtTime(gain, at + 0.01);
        envelope.gain.setValueAtTime(gain, at + 0.4 * length);
        envelope.gain.exponentialRampToValueAtTime(0.0001, at + length);
        band.connect(envelope).connect(into);
        for (const [buffer, share] of [
            [this.pops!, 1],
            [this.white!, 0.3],
        ] as const) {
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            const level = ctx.createGain();
            level.gain.value = share;
            source.connect(level).connect(band);
            source.start(at, Math.random() * (buffer.duration - length - 0.1));
            source.stop(at + length + 0.05);
        }
    }

    /** Which of the trial creaks plays: a stop-gap until one is chosen. */
    creakStyle: "creak" | "moan" | "ping" | "squeal" = "creak";

    /** A weld strained by a blow and holding, `share` of the way to tearing. */
    private creak(share: number, heard: Heard, at: number): void {
        const near = strainNearness(share);
        const into = this.voice("damage", heard, at, 1.5);
        if (into === null) return;
        const g = heard.gain;
        const ctx = this.ctx!;
        const style = this.creakStyle;
        if (style === "creak") {
            // Stick-slip: the joint catching and letting go, a train of clicks rung through the plate.
            const length = 0.2 + 0.5 * near;
            const osc = ctx.createOscillator();
            osc.type = "sawtooth";
            const rate = 35 + 25 * Math.random();
            osc.frequency.setValueAtTime(rate, at);
            osc.frequency.linearRampToValueAtTime(rate * (0.6 + 0.2 * Math.random()), at + length);
            const wobble = ctx.createOscillator();
            wobble.frequency.value = 7 + 5 * Math.random();
            const depth = ctx.createGain();
            depth.gain.value = 0.25 * rate;
            wobble.connect(depth).connect(osc.frequency);
            const band = ctx.createBiquadFilter();
            band.type = "bandpass";
            band.frequency.value = 900 + 600 * Math.random();
            band.Q.value = 6;
            const envelope = ctx.createGain();
            envelope.gain.setValueAtTime(0, at);
            envelope.gain.linearRampToValueAtTime(0.9 * g, at + 0.3 * length);
            envelope.gain.linearRampToValueAtTime(0.0001, at + length);
            osc.connect(band).connect(envelope).connect(into);
            for (const o of [osc, wobble]) {
                o.start(at);
                o.stop(at + length + 0.05);
            }
        } else if (style === "moan") {
            // The joint flexing: a low metallic moan bending down, like a hull under pressure.
            const length = 0.4 + 0.8 * near;
            const start = 160 + 80 * Math.random();
            const osc = ctx.createOscillator();
            osc.type = "sawtooth";
            osc.frequency.setValueAtTime(start, at);
            osc.frequency.exponentialRampToValueAtTime(start * (0.75 - 0.1 * near), at + length);
            const band = ctx.createBiquadFilter();
            band.type = "bandpass";
            band.frequency.value = 500;
            band.Q.value = 2;
            const envelope = ctx.createGain();
            envelope.gain.setValueAtTime(0, at);
            envelope.gain.linearRampToValueAtTime(0.33 * g, at + 0.15 * length);
            envelope.gain.exponentialRampToValueAtTime(0.0001, at + length);
            osc.connect(band).connect(envelope).connect(into);
            osc.start(at);
            osc.stop(at + length + 0.05);
            this.burst(into, at, 0.17 * g, 0.5 * length, "bandpass", 1500, 4);
        } else if (style === "ping") {
            // The strain snapping back: a hard metallic ping, and near tearing, the tiny cracks of it starting to.
            this.burst(into, at, 0.65 * g, 0.004, "highpass", 3000, 0.7);
            this.ring(into, at, 0.4 * g, 1800 + 1200 * Math.random() - 600 * near, 0.15 + 0.35 * near);
            let t = at + 0.02;
            for (let k = 0; k < Math.round(12 * near); k++) {
                this.burst(into, t, (0.08 + 0.16 * Math.random()) * g, 0.003, "highpass", 4000, 0.7);
                t += 0.01 + 0.04 * Math.random();
            }
        } else {
            // Metal on metal: the faces either side of the weld grinding, a short screech.
            const length = 0.15 + 0.35 * near;
            const pitch = 1600 + 1200 * Math.random();
            const osc = ctx.createOscillator();
            osc.type = "triangle";
            osc.frequency.setValueAtTime(pitch, at);
            osc.frequency.linearRampToValueAtTime(pitch * (1.1 + 0.15 * Math.random()), at + 0.5 * length);
            osc.frequency.linearRampToValueAtTime(pitch * 0.9, at + length);
            const wobble = ctx.createOscillator();
            wobble.frequency.value = 25 + 20 * Math.random();
            const depth = ctx.createGain();
            depth.gain.value = 0.03 * pitch;
            wobble.connect(depth).connect(osc.frequency);
            const envelope = ctx.createGain();
            envelope.gain.setValueAtTime(0, at);
            envelope.gain.linearRampToValueAtTime(0.055 * g, at + 0.02);
            envelope.gain.setValueAtTime(0.055 * g, at + 0.6 * length);
            envelope.gain.exponentialRampToValueAtTime(0.0001, at + length);
            osc.connect(envelope).connect(into);
            for (const o of [osc, wobble]) {
                o.start(at);
                o.stop(at + length + 0.05);
            }
            this.burst(into, at, 0.09 * g, length, "bandpass", pitch * 1.5, 3);
        }
    }

    /** Modules badly hurt: metal bending and a crunch, shorter and higher than one going altogether. */
    private buckle(battered: Breaking, at: number): void {
        const heard: Heard = { gain: Math.min(1, battered.loudness), pan: battered.pan, cutoff: battered.cutoff };
        const into = this.voice("damage", heard, at, 0.7);
        if (into === null) return;
        const g = heard.gain;
        this.sweep(into, at, 0.25 * g, 0.4, 130 + 30 * Math.random(), 70, 0.35, "sawtooth");
        this.burst(into, at, 0.4 * g, 0.15, "lowpass", 1200, 0.7);
        this.ring(into, at, 0.3 * g, 400, 0.4);
    }

    /** A piece torn off: a run of snapping welds, a heavy lurch, and the frame groaning. */
    private rip(ripped: Breaking, at: number): void {
        const heard: Heard = { gain: Math.min(1, ripped.loudness), pan: ripped.pan, cutoff: ripped.cutoff };
        const into = this.voice("damage", heard, at, 1.3);
        if (into === null) return;
        const g = heard.gain;
        let t = at;
        for (let k = 0; k < 10; k++) {
            this.burst(into, t, (0.25 + 0.25 * Math.random()) * g, 0.04 + 0.04 * Math.random(), "bandpass", 700 + 2300 * Math.random(), 2);
            t += 0.02 + 0.06 * Math.random();
        }
        this.thump(into, at, g, 0.5, 120, 35);
        this.sweep(into, at, 0.2 * g, 0.9, 90, 45, 0.8, "sawtooth");
    }

    /**
     * The robots' footfalls: one for each stride of the `metres` they crawled,
     * spread over the `seconds` the frame plays for, heard where `this.heard` says.
     */
    private footfalls(metres: number, now: number, seconds: number): void {
        this.stride += metres;
        const steps = Math.floor(this.stride / ROBOT_STRIDE);
        this.stride -= steps * ROBOT_STRIDE;
        const n = Math.min(steps, MOST_STEPS);
        const heard: Heard = { gain: 0.5 * this.heard.gain, pan: this.heard.pan, cutoff: this.heard.cutoff };
        if (heard.gain < INAUDIBLE) return;
        for (let k = 0; k < n; k++) {
            const at = now + (k * seconds) / n + 0.01 * Math.random();
            const into = this.voice("other", heard, at, 0.1);
            if (into === null) return;
            this.burst(into, at, 0.3 * heard.gain, 0.015, "bandpass", 4000 + 1500 * Math.random(), 5);
            this.thump(into, at, 0.2 * heard.gain, 0.03, 600, 300);
        }
    }
}

/** A plate's lowest modes, as ratios to its first, and how much each rings. */
const PLATE_MODES: readonly (readonly [number, number])[] = [
    [1, 1],
    [1.59, 0.8],
    [2.14, 0.65],
    [2.65, 0.55],
    [3.42, 0.45],
    [4.07, 0.35],
    [5.4, 0.25],
];

/** A gain struck to `peak` over `attack` and dying away exponentially to nothing by `decay`. */
function strike(gain: AudioParam, at: number, peak: number, attack: number, decay: number): void {
    gain.setValueAtTime(0, at);
    gain.linearRampToValueAtTime(Math.max(peak, 0.0002), at + attack);
    gain.exponentialRampToValueAtTime(0.0001, at + Math.max(decay, attack + 0.001));
    gain.setValueAtTime(0, at + Math.max(decay, attack + 0.001) + 0.001);
}

/** Pops a second in a `crackleNoise` buffer, played at its own rate. */
const POPS_PER_SECOND = 180;
/** Seconds a pop takes to die away. */
const POP_DECAY = 0.0005;

/**
 * Seconds of crackle: pops at random times, each a sharp rise and a fast fall,
 * all one way, as a shock is. Their sizes have a long tail, so most are small
 * and now and then one cracks.
 */
function crackleNoise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
    const buffer = ctx.createBuffer(1, Math.floor(seconds * ctx.sampleRate), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    const fall = Math.exp(-1 / (POP_DECAY * ctx.sampleRate));
    const chance = POPS_PER_SECOND / ctx.sampleRate;
    let level = 0;
    for (let i = 0; i < data.length; i++) {
        level *= fall;
        if (Math.random() < chance) level += Math.min(1, (-Math.log(1 - Math.random())) ** 2 / 6);
        data[i] = level;
    }
    return buffer;
}

/** Seconds of pink noise, as loud in every octave: the broad sound of a big burn. */
function pinkNoise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
    const buffer = ctx.createBuffer(1, Math.floor(seconds * ctx.sampleRate), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < data.length; i++) {
        const white = Math.random() * 2 - 1;
        // Paul Kellet's three-pole approximation.
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.25;
    }
    return buffer;
}

/** Seconds of noise: white, or brown (integrated), which is mostly low. */
function noiseBuffer(ctx: BaseAudioContext, seconds: number, brown: boolean): AudioBuffer {
    const buffer = ctx.createBuffer(1, Math.floor(seconds * ctx.sampleRate), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
        const white = Math.random() * 2 - 1;
        if (brown) {
            last = (last + 0.02 * white) / 1.02;
            data[i] = last * 3.5;
        } else data[i] = white;
    }
    return buffer;
}

/**
 * How a hull of this radius rings when struck: decaying sines at a plate's
 * inharmonic modes, lower and longer for a bigger hull, with a wash of noise
 * for the modes too many to name. Each ear gets slightly different ones.
 */
export function hullRing(ctx: BaseAudioContext, radius: number): AudioBuffer {
    const length = 0.6 + Math.min(1.6, radius / 40);
    const buffer = ctx.createBuffer(2, Math.floor(length * ctx.sampleRate), ctx.sampleRate);
    const base = 2500 / (radius + 8);
    const ratios = [1, 1.47, 2.09, 2.56, 3.14, 3.9, 4.6, 5.3, 6.8, 8.2, 10.1, 13.3, 17.1];
    for (let channel = 0; channel < 2; channel++) {
        const data = buffer.getChannelData(channel);
        const modes = ratios.map((ratio, k) => ({
            f: base * ratio * (0.97 + 0.06 * Math.random()),
            phase: Math.random() * Math.PI * 2,
            amp: 1 / Math.sqrt(k + 1),
            tau: (length * 0.3) / Math.sqrt(k + 1),
        }));
        let peak = 0;
        for (let i = 0; i < data.length; i++) {
            const t = i / ctx.sampleRate;
            let v = (Math.random() * 2 - 1) * 0.3 * Math.exp(-t / (length * 0.12));
            for (const m of modes) v += m.amp * Math.exp(-t / m.tau) * Math.sin(2 * Math.PI * m.f * t + m.phase);
            data[i] = v;
            peak = Math.max(peak, Math.abs(v));
        }
        for (let i = 0; i < data.length; i++) data[i]! /= peak * 8;
    }
    return buffer;
}
