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

import { type ImpactLog, type ShipView, type Snapshot } from "../sim/index.js";
import {
    blowLoudness,
    blowPitch,
    breaking,
    decade,
    engineNoise,
    hear,
    microphoneOf,
    sourceOf,
    venting,
    type Breaking,
    type EngineNoise,
    type Heard,
    type Microphone,
    type Source,
} from "../render/hearing.js";

/** Seconds of audio scheduled ahead of the clock, so a frame's steps can be laid out across it. */
const LATENCY = 0.08;
/** The most sounds of a moment playing at once; more are dropped, quietest first being too hard to know. */
const MOST_VOICES = 40;
/** The most events kept from a frame's steps. */
const MOST_EVENTS = 256;
/** Seconds a continuous sound takes to follow a change. */
const FOLLOW = 0.04;
/** Below this a one-shot sound is not worth playing. */
const INAUDIBLE = 0.002;
/** Where the on-or-off setting is kept, for every page alike. */
const STORAGE_KEY = "scs2d.sound";

export function loadSoundSetting(): boolean {
    try {
        return window.localStorage.getItem(STORAGE_KEY) === "on";
    } catch {
        return false;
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
}

/** A looping noise source into a filter, a gain and a panner: one continuous sound. */
interface Drone {
    filter: BiquadFilterNode;
    gain: GainNode;
    pan: StereoPannerNode;
}

export class ShipSound {
    private ctx: AudioContext | null = null;
    private bus: GainNode | null = null;
    private master: GainNode | null = null;
    private reverb: ConvolverNode | null = null;
    private white: AudioBuffer | null = null;
    private brown: AudioBuffer | null = null;
    private rumble: Drone | null = null;
    private rumbleLow: BiquadFilterNode | null = null;
    private flutter: GainNode | null = null;
    private whine: OscillatorNode | null = null;
    private whineGain: GainNode | null = null;
    private hiss: Drone | null = null;
    private sizzle: Drone | null = null;
    private vent: Drone | null = null;
    private hum: Drone | null = null;
    private humTone: OscillatorNode | null = null;

    private on = false;
    private voices = 0;
    private readonly events: Event[] = [];
    private eventCount = 0;
    /** How far into the impact log has been read. */
    private cursor = 0;
    /** The battle's time at the last frame: where this frame's steps start. */
    private frameTime = -1;
    /** Which body the microphone is on, and the design it last rang like. */
    private body = -1;
    private ringRadius = -1;
    private readonly throttles: number[] = [];
    private readonly integrity: number[] = [];
    private readonly mic: Microphone = { x: 0, y: 0, rightX: 1, rightY: 0, span: 1 };
    private readonly heard: Heard = { gain: 0, cutoff: 0, pan: 0 };
    private readonly engines: EngineNoise = {
        rumble: 0,
        hiss: 0,
        size: 0,
        pan: 0,
        cutoff: 0,
        lit: 0,
        litPan: 0,
        litCutoff: 0,
        out: 0,
    };
    private readonly broken: Breaking = { loudness: 0, pan: 0, cutoff: 0 };
    private readonly unlock = (): void => {
        if (this.on) this.start();
    };

    constructor(on = loadSoundSetting()) {
        this.on = on;
        // Browsers only let audio start from something the person did.
        window.addEventListener("pointerdown", this.unlock);
        window.addEventListener("keydown", this.unlock);
    }

    get enabled(): boolean {
        return this.on;
    }

    setEnabled(on: boolean): void {
        this.on = on;
        saveSoundSetting(on);
        if (on) this.start();
        else void this.ctx?.suspend();
    }

    /** After each step: what it did to the microphone's hull, read from the log since last time. */
    listen(log: ImpactLog, time: number): void {
        if (!this.on || this.body < 0) {
            this.cursor = log.count;
            return;
        }
        if (log.count < this.cursor) this.cursor = 0;
        // One sound a kind a step: a round tearing through several modules is one blow, a volley one bang.
        const first = this.eventCount;
        for (let i = this.cursor; i < log.count; i++) {
            if (log.body[i] !== this.body) continue;
            const source = sourceOf(log.kind[i]!);
            if (source === null) continue;
            const energy = log.energy[i]!;
            let e: Event | undefined;
            for (let k = first; k < this.eventCount; k++) if (this.events[k]!.source === source) e = this.events[k];
            if (e === undefined) {
                if (this.eventCount >= MOST_EVENTS) continue;
                e = this.events[this.eventCount++] ??= { source, energy: 0, x: 0, y: 0, speed: 0, time: 0, loudest: 0 };
                e.source = source;
                e.energy = 0;
                e.loudest = 0;
                e.speed = 0;
                e.time = time;
            }
            e.energy += energy;
            e.speed = Math.max(e.speed, log.speed[i]!);
            // Heard from where the most of it landed.
            if (energy >= e.loudest) {
                e.loudest = energy;
                e.x = log.localX[i]!;
                e.y = log.localY[i]!;
            }
        }
        this.cursor = log.count;
    }

    /** The log has been emptied, as a picture of the battle is taken. */
    drained(): void {
        this.cursor = 0;
    }

    /**
     * Each frame: play what the steps since the last frame did to `ship`, the
     * one the microphone is on, or nothing for none. `flowing` is false while
     * no battle time passes, as when paused or jumping.
     */
    frame(view: Snapshot, ship: ShipView | null, speed: number, flowing: boolean): void {
        const ctx = this.ctx;
        const from = this.frameTime;
        this.frameTime = view.time;
        const body = ship?.body ?? -1;
        if (body !== this.body) {
            this.body = body;
            this.throttles.length = 0;
            this.integrity.length = 0;
        }
        if (ctx === null || !this.on || ctx.state !== "running" || ship === null) {
            this.eventCount = 0;
            // Forgotten, so turning sound on later does not hear everything since as just happening.
            this.throttles.length = 0;
            this.integrity.length = 0;
            if (ctx !== null) this.silence();
            return;
        }
        const mic = microphoneOf(ship, this.mic);
        this.ringLike(ship.currentStructure.radius);
        const now = ctx.currentTime + LATENCY;
        const live = flowing && view.time > from && from >= 0;

        // One-shot sounds, laid out across the frame as their steps were.
        let beamEnergy = 0;
        let beamX = 0;
        let beamY = 0;
        for (let i = 0; i < this.eventCount; i++) {
            const e = this.events[i]!;
            if (e.source === "beam") {
                beamEnergy += e.energy;
                beamX += e.energy * e.x;
                beamY += e.energy * e.y;
                continue;
            }
            const at = now + (live && speed > 0 ? Math.max(0, (e.time - view.dt - from) / speed) : 0);
            hear(mic, e.x, e.y, blowLoudness(e.energy), this.heard);
            if (this.heard.gain < INAUDIBLE) continue;
            if (e.source === "shot") this.shot(e.energy, this.heard, at);
            else this.blow(e.source, e.energy, e.speed, this.heard, at);
        }
        this.eventCount = 0;

        const engines = engineNoise(ship, mic, this.throttles, this.engines);
        if (live && engines.lit > INAUDIBLE) this.valve(engines.lit, engines.litPan, engines.litCutoff, now, true);
        if (live && engines.out > INAUDIBLE) this.valve(engines.out, engines.litPan, engines.litCutoff, now, false);
        const broken = breaking(ship, mic, this.integrity, this.broken);
        if (live && broken.loudness > INAUDIBLE) this.groan(broken.loudness, broken.pan, broken.cutoff, now);

        if (!live) {
            this.silence();
            return;
        }
        const t = ctx.currentTime;
        const rumble = this.rumble!;
        // Many engines together saturate rather than add up without end.
        const level = 1 - Math.exp(-engines.rumble);
        rumble.gain.gain.setTargetAtTime(0.3 * level, t, FOLLOW);
        this.flutter!.gain.setTargetAtTime(0.15 * level, t, FOLLOW);
        rumble.pan.pan.setTargetAtTime(engines.pan, t, FOLLOW);
        // Bigger engines rumble lower; further ones duller.
        rumble.filter.frequency.setTargetAtTime(Math.min(engines.cutoff, 260 - 190 * engines.size), t, FOLLOW);
        this.rumbleLow!.frequency.setTargetAtTime(30 + 50 * (1 - engines.size), t, FOLLOW);
        // The pumps spin up with the burn, never quite steadily.
        const spin = (0.7 + 0.3 * level) * (1 + 0.01 * (Math.random() - 0.5));
        this.whine!.frequency.setTargetAtTime((700 + 1800 * (1 - engines.size)) * spin, t, 0.3);
        this.whineGain!.gain.setTargetAtTime(0.006 * level * engines.size, t, 0.2);
        const hiss = this.hiss!;
        hiss.gain.gain.setTargetAtTime(0.12 * (1 - Math.exp(-engines.hiss)), t, FOLLOW);
        hiss.pan.pan.setTargetAtTime(engines.pan, t, FOLLOW);
        hiss.filter.frequency.setTargetAtTime(Math.min(engines.cutoff, 2500), t, FOLLOW);

        // A beam on the hull: power, not energy, is what it sizzles with.
        const dt = view.time - from;
        const power = dt > 0 ? beamEnergy / dt : 0;
        if (beamEnergy > 0) hear(mic, beamX / beamEnergy, beamY / beamEnergy, decade(power, 1e3, 1e9), this.heard);
        else this.heard.gain = 0;
        const sizzle = this.sizzle!;
        sizzle.gain.gain.setTargetAtTime(0.35 * this.heard.gain, t, 0.02);
        sizzle.pan.pan.setTargetAtTime(this.heard.pan, t, FOLLOW);
        sizzle.filter.frequency.setTargetAtTime(Math.max(2000, this.heard.cutoff), t, FOLLOW);

        const vent = venting(ship, mic, this.heard);
        this.vent!.gain.gain.setTargetAtTime(0.2 * Math.min(1.5, vent.gain), t, FOLLOW);
        this.vent!.pan.pan.setTargetAtTime(vent.pan, t, FOLLOW);

        this.firing(view, ship, mic, t);
    }

    /** The ship's own beams going out: the hum of what powers them, heard where they leave. */
    private firing(view: Snapshot, ship: ShipView, mic: Microphone, t: number): void {
        let power = 0;
        let px = 0;
        let py = 0;
        const radius = ship.currentStructure.radius;
        const c = Math.cos(ship.angle);
        const s = Math.sin(ship.angle);
        for (let b = 0; b < view.beamCount; b++) {
            if (view.beamTeam[b] !== ship.team) continue;
            const dx = view.beamStartX[b]! - ship.x;
            const dy = view.beamStartY[b]! - ship.y;
            if (dx * dx + dy * dy > radius * radius) continue;
            const p = view.beamPower[b]!;
            power += p;
            px += p * (dx * c + dy * s);
            py += p * (-dx * s + dy * c);
        }
        if (power > 0) hear(mic, px / power, py / power, decade(power, 1e3, 1e9), this.heard);
        else this.heard.gain = 0;
        const hum = this.hum!;
        hum.gain.gain.setTargetAtTime(0.25 * this.heard.gain, t, 0.015);
        hum.pan.pan.setTargetAtTime(this.heard.pan, t, FOLLOW);
        hum.filter.frequency.setTargetAtTime(Math.min(this.heard.cutoff, 1800), t, FOLLOW);
        this.humTone!.frequency.setTargetAtTime(100 + 20 * decade(power, 1e3, 1e9), t, 0.2);
    }

    dispose(): void {
        window.removeEventListener("pointerdown", this.unlock);
        window.removeEventListener("keydown", this.unlock);
        void this.ctx?.close();
        this.ctx = null;
    }

    private start(): void {
        if (this.ctx === null) this.build();
        if (this.ctx!.state === "suspended") void this.ctx!.resume();
    }

    private silence(): void {
        const t = this.ctx!.currentTime;
        for (const drone of [this.rumble, this.hiss, this.sizzle, this.vent, this.hum]) drone?.gain.gain.setTargetAtTime(0, t, 0.05);
        this.flutter?.gain.setTargetAtTime(0, t, 0.05);
        this.whineGain?.gain.setTargetAtTime(0, t, 0.05);
    }

    private build(): void {
        const ctx = new AudioContext();
        this.ctx = ctx;
        this.white = noiseBuffer(ctx, 2, false);
        this.brown = noiseBuffer(ctx, 4, true);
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
        this.bus.connect(compressor);
        this.reverb = ctx.createConvolver();
        const wet = ctx.createGain();
        wet.gain.value = 0.45;
        this.bus.connect(this.reverb).connect(wet).connect(compressor);

        // Engines: a low rumble that flutters as the burn does, a pump's whine, and small thrusters' hiss.
        this.rumble = this.drone(this.brown, "lowpass", 150, 0.7);
        this.rumbleLow = ctx.createBiquadFilter();
        this.rumbleLow.type = "lowshelf";
        this.rumbleLow.gain.value = 6;
        this.rumble.filter.disconnect();
        this.rumble.filter.connect(this.rumbleLow).connect(this.rumble.gain);
        const flutterSource = this.loop(this.white!);
        const flutterFilter = ctx.createBiquadFilter();
        flutterFilter.type = "lowpass";
        flutterFilter.frequency.value = 14;
        this.flutter = ctx.createGain();
        this.flutter.gain.value = 0;
        // Slow noise shaking the rumble's level: combustion is never steady.
        flutterSource.connect(flutterFilter).connect(this.flutter).connect(this.rumble.gain.gain);
        this.whine = ctx.createOscillator();
        this.whine.type = "triangle";
        this.whineGain = ctx.createGain();
        this.whineGain.gain.value = 0;
        this.whine.connect(this.whineGain).connect(this.rumble.pan);
        this.whine.start();
        this.hiss = this.drone(this.white, "bandpass", 1500, 0.6);
        this.sizzle = this.drone(this.white, "highpass", 3000, 0.7);
        this.vent = this.drone(this.white, "bandpass", 4000, 0.5);
        this.hum = this.drone(null, "lowpass", 900, 1);
        this.humTone = ctx.createOscillator();
        this.humTone.type = "sawtooth";
        this.humTone.frequency.value = 110;
        this.humTone.connect(this.hum.filter);
        this.humTone.start();
    }

    /** A continuous sound, silent until set. */
    private drone(buffer: AudioBuffer | null, type: BiquadFilterType, frequency: number, q: number): Drone {
        const ctx = this.ctx!;
        const filter = ctx.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = frequency;
        filter.Q.value = q;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        const pan = ctx.createStereoPanner();
        filter.connect(gain).connect(pan).connect(this.bus!);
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
        this.reverb!.buffer = hullRing(this.ctx!, radius);
    }

    /** Where a one-shot sound goes: through the hull's dulling and to its side. */
    private voice(heard: Heard, at: number, length: number): AudioNode | null {
        if (this.voices >= MOST_VOICES) return null;
        const ctx = this.ctx!;
        const dull = ctx.createBiquadFilter();
        dull.type = "lowpass";
        dull.frequency.value = heard.cutoff;
        const pan = ctx.createStereoPanner();
        pan.pan.value = heard.pan;
        dull.connect(pan).connect(this.bus!);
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
        const ctx = this.ctx!;
        const osc = ctx.createOscillator();
        osc.frequency.setValueAtTime(high, at);
        osc.frequency.exponentialRampToValueAtTime(low, at + Math.min(0.08, decay * 0.5));
        const envelope = ctx.createGain();
        strike(envelope.gain, at, gain, 0.002, decay);
        osc.connect(envelope).connect(into);
        osc.start(at);
        osc.stop(at + decay + 0.05);
    }

    /** The ship's own gun: a heavy kick through the mount, the crack of the charge, the breech cycling. */
    private shot(energy: number, heard: Heard, at: number): void {
        const d = decade(energy, 1e3, 1e8);
        const decay = 0.15 + 0.6 * d;
        const into = this.voice(heard, at, decay + 0.3);
        if (into === null) return;
        const g = heard.gain;
        const low = 30 + 80 * (1 - d);
        this.thump(into, at, 1.4 * g, decay, low * 3.5, low);
        this.burst(into, at, 0.5 * g, 0.03 + 0.06 * d, "bandpass", 1200 + 1500 * (1 - d), 0.8);
        this.burst(into, at, 0.8 * g, decay * 0.7, "lowpass", 300, 0.7, true);
        // The kick through the mount sets the hull ringing, as a blow does.
        this.ring(into, at, 0.6 * g, blowPitch(energy) * 0.7, 0.2 + 0.5 * d);
        // The round and its casing cycling through the mechanism.
        const cycle = 0.05 + 0.15 * d;
        this.burst(into, at + cycle, 0.12 * g, 0.025, "bandpass", 3200, 6);
        this.burst(into, at + cycle + 0.04 + 0.06 * d, 0.1 * g, 0.03, "bandpass", 2400, 6);
    }

    /** Something striking the hull: the clang of the plate, the thud through the frame, the tearing if it gets in. */
    private blow(source: Source, energy: number, speed: number, heard: Heard, at: number): void {
        const d = decade(energy, 1e3, 1e8);
        const ring = 0.25 + 0.9 * d;
        const scrape = source === "crash" ? Math.min(1.5, 0.15 + speed / 40) : 0;
        const into = this.voice(heard, at, Math.max(ring, scrape) + 0.3);
        if (into === null) return;
        const g = heard.gain;
        this.ring(into, at, g, blowPitch(energy), ring);
        this.thump(into, at, g, 0.1 + 0.3 * d, 180, 45 + 40 * (1 - d));
        // A heavy hit tears; a collision grinds on for as long as it closes.
        this.burst(into, at, (0.15 + 0.6 * d) * g, 0.05 + 0.25 * d, "lowpass", 1400, 0.7);
        if (scrape > 0) {
            this.burst(into, at, 0.6 * g, scrape, "bandpass", 500, 1.5, true);
            this.burst(into, at, 0.3 * g, scrape * 0.8, "bandpass", 2600, 3);
        }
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

    /** An engine lighting (a soft whump) or shutting off (a valve's knock). */
    private valve(loudness: number, pan: number, cutoff: number, at: number, lit: boolean): void {
        const heard: Heard = { gain: Math.min(1, loudness), pan, cutoff };
        const into = this.voice(heard, at, 0.5);
        if (into === null) return;
        const g = heard.gain;
        this.burst(into, at, 0.25 * g, 0.025, "bandpass", 1800, 5);
        this.thump(into, at, 0.5 * g, 0.08, 160, 70);
        if (lit) this.burst(into, at, 0.6 * g, 0.2, "lowpass", 220, 0.8, true);
    }

    /** Modules destroyed: the frame groaning as it gives, and the crunch of what goes. */
    private groan(loudness: number, pan: number, cutoff: number, at: number): void {
        const heard: Heard = { gain: Math.min(1, loudness), pan, cutoff };
        const into = this.voice(heard, at, 1.3);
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
