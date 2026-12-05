import { describe, expect, it } from "vitest";
import { capture, Snapshot, type ShipView } from "../sim/snapshot.js";
import { IMPACT_BURST, IMPACT_EXIT, IMPACT_MUZZLE, IMPACT_ROUND } from "../sim/index.js";
import { duel } from "../scenarios/duel.js";
import {
    blowLoudness,
    blowPitch,
    breaking,
    engineNoise,
    hear,
    microphoneOf,
    sourceOf,
    type Breaking,
    type EngineNoise,
    type Heard,
    type Microphone,
} from "../render/hearing.js";

function firstShip(): ShipView {
    const battle = duel();
    const view = capture(new Snapshot(), battle.world, battle.ships, battle.projectiles, battle.beams);
    return view.ships[0]!;
}

const mic = (): Microphone => ({ x: 0, y: 0, rightX: 0, rightY: -1, span: 10 });
const heard = (): Heard => ({ gain: 0, cutoff: 0, pan: 0 });
const noise = (): EngineNoise => ({ rumble: 0, hiss: 0, size: 0, pan: 0, cutoff: 0, lit: 0, litPan: 0, litCutoff: 0, out: 0 });

describe("hearing through the hull", () => {
    it("hears a source further across the hull quieter and duller", () => {
        const near = hear(mic(), 1, 0, 1, heard());
        const far = hear(mic(), 30, 0, 1, heard());
        expect(far.gain).toBeLessThan(near.gain);
        expect(far.cutoff).toBeLessThan(near.cutoff);
    });

    it("hears a source right of the bow to the right", () => {
        // Bow along +x, world y up: right is −y.
        expect(hear(mic(), 0, -5, 1, heard()).pan).toBeGreaterThan(0);
        expect(hear(mic(), 0, 5, 1, heard()).pan).toBeLessThan(0);
    });

    it("puts the microphone on a working core", () => {
        const ship = firstShip();
        const out = microphoneOf(ship, mic());
        const core = ship.currentStructure.modules[ship.currentStructure.cores[0]!]!;
        expect([out.x, out.y]).toEqual([core.x, core.y]);
        expect(Math.hypot(out.rightX, out.rightY)).toBeCloseTo(1);
    });

    it("hears nothing through open space: a burst makes no sound, a shot and a hit do", () => {
        expect(sourceOf(IMPACT_BURST)).toBeNull();
        expect(sourceOf(IMPACT_MUZZLE)).toBe("shot");
        expect(sourceOf(IMPACT_ROUND)).toBe("hit");
        expect(sourceOf(IMPACT_EXIT)).toBe("hit");
    });

    it("hears a bigger blow louder and lower", () => {
        expect(blowLoudness(1e7)).toBeGreaterThan(blowLoudness(1e4));
        expect(blowPitch(1e7)).toBeLessThan(blowPitch(1e4));
    });
});

describe("a ship's engines", () => {
    it("are silent with every throttle shut", () => {
        const ship = { ...firstShip() };
        ship.throttles = ship.throttles.map(() => 0);
        const out = engineNoise(ship, microphoneOf(ship, mic()), [], noise());
        expect(out.rumble + out.hiss).toBe(0);
    });

    it("light with a knock once a throttle opens, not on the frame a ship is first heard", () => {
        const ship = { ...firstShip() };
        expect(ship.throttles.length).toBeGreaterThan(0);
        const m = microphoneOf(ship, mic());
        const was: number[] = [];
        ship.throttles = ship.throttles.map(() => 0);
        expect(engineNoise(ship, m, was, noise()).lit).toBe(0);
        ship.throttles = ship.throttles.map(() => 1);
        const out = engineNoise(ship, m, was, noise());
        expect(out.lit).toBeGreaterThan(0);
        expect(out.rumble + out.hiss).toBeGreaterThan(0);
        // And burning on is no new knock.
        expect(engineNoise(ship, m, was, noise()).lit).toBe(0);
    });
});

describe("modules breaking", () => {
    it("is heard once, as a module's integrity runs out", () => {
        const ship = { ...firstShip() };
        const m = microphoneOf(ship, mic());
        const was: number[] = [];
        const out: Breaking = { loudness: 0, pan: 0, cutoff: 0 };
        expect(breaking(ship, m, was, out).loudness).toBe(0);
        ship.integrity = ship.integrity.map((v, i) => (i === 0 ? 0 : v));
        expect(breaking(ship, m, was, out).loudness).toBeGreaterThan(0);
        expect(breaking(ship, m, was, out).loudness).toBe(0);
    });
});

describe("what the log carries for the microphone", () => {
    it("logs a gun firing against the hull of the ship that fired it", () => {
        const battle = duel();
        const snapshot = new Snapshot();
        const bodies = new Set<number>();
        for (let step = 0; step < 4000 && bodies.size === 0; step++) {
            battle.step();
            const view = capture(snapshot, battle.world, battle.ships, battle.projectiles, battle.beams, battle.wells, battle.impacts.log);
            const ships = new Set(view.ships.slice(0, view.shipCount).map((s) => s.body));
            for (let i = 0; i < view.impactCount; i++) {
                if (view.impactKind[i] === IMPACT_MUZZLE && ships.has(view.impactBody[i]!)) bodies.add(view.impactBody[i]!);
            }
        }
        expect(bodies.size).toBeGreaterThan(0);
    });
});
