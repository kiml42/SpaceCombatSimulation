import { describe, expect, it } from "vitest";
import { capture, Snapshot, type ShipView } from "../sim/snapshot.js";
import {
    IMPACT_BURST,
    IMPACT_COLLISION,
    IMPACT_EXIT,
    IMPACT_MUZZLE,
    IMPACT_PLUME,
    IMPACT_ROUND,
    IMPACT_SHATTER,
    IMPACT_STRAIN,
    subDesign,
    weldDesigns,
} from "../sim/index.js";
import { duel } from "../scenarios/duel.js";
import { BEAM_CORVETTE, CORVETTE, LANCE_CORVETTE, RAIL_CORVETTE } from "../scenarios/blueprints.js";
import { compileBlueprint } from "../sim/blueprint.js";
import {
    blowLoudness,
    blowPitch,
    BUMP_SPEED,
    engineNoise,
    hear,
    hullChanges,
    hullChangesOf,
    microphoneOf,
    charging,
    moduleCentredAt,
    moduleKey,
    venting,
    plumeLoudness,
    sparking,
    QUIET_SPEED,
    severing,
    SOUND_PARTS,
    sourceOf,
    padding,
    stepping,
    type Footfall,
    strainLoudness,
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
const noise = (): EngineNoise => ({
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
});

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
        expect(sourceOf(IMPACT_ROUND)).toBe("impact");
        expect(sourceOf(IMPACT_EXIT)).toBe("exit");
        expect(sourceOf(IMPACT_PLUME)).toBe("plume");
        expect(sourceOf(IMPACT_SHATTER)).toBe("shatter");
        expect(sourceOf(IMPACT_STRAIN)).toBe("strain");
    });

    it("hears hulls meeting slowly as a bump, and fast as a crash", () => {
        expect(sourceOf(IMPACT_COLLISION, QUIET_SPEED / 2)).toBeNull();
        expect(sourceOf(IMPACT_COLLISION, BUMP_SPEED / 2)).toBe("bump");
        expect(sourceOf(IMPACT_COLLISION, BUMP_SPEED * 2)).toBe("crash");
    });

    it("names every sound part once", () => {
        const parts = SOUND_PARTS.map(({ part }) => part);
        expect(new Set(parts).size).toBe(parts.length);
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
        expect(out.big + out.small).toBe(0);
    });

    it("sound the same whatever else the ship has, adding as powers", () => {
        const ship = { ...firstShip() };
        const engines = ship.currentStructure.engines;
        const m = microphoneOf(ship, mic());
        const alone = (e: number) => {
            const out = engineNoise({ ...ship, throttles: engines.map((_, i) => (i === e ? 1 : 0)) }, m, [], noise());
            return Math.hypot(out.big, out.small);
        };
        const both = engineNoise({ ...ship, throttles: engines.map((_, i) => (i < 2 ? 1 : 0)) }, m, [], noise());
        expect(Math.hypot(both.big, both.small)).toBeCloseTo(Math.hypot(alone(0), alone(1)), 9);
        expect(both.full).toBeGreaterThanOrEqual(Math.hypot(both.big, both.small));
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
        expect(out.big + out.small).toBeGreaterThan(0);
        // And burning on is no new knock.
        expect(engineNoise(ship, m, was, noise()).lit).toBe(0);
    });
});

describe("the hull's modules", () => {
    it("are heard destroyed once, as a module's integrity runs out", () => {
        const ship = { ...firstShip() };
        const m = microphoneOf(ship, mic());
        const was = new Map<number, number>();
        const out = hullChanges();
        expect(hullChangesOf(ship, m, was, out).destroyed.loudness).toBe(0);
        ship.integrity = ship.integrity.map((v, i) => (i === 0 ? 0 : v));
        expect(hullChangesOf(ship, m, was, out).destroyed.loudness).toBeGreaterThan(0);
        expect(hullChangesOf(ship, m, was, out).destroyed.loudness).toBe(0);
    });

    it("are not heard destroyed over and over on a hull welded from two, whose modules share layout indices", () => {
        const ship = { ...firstShip() };
        const design = ship.currentStructure;
        const welded = weldDesigns(design, design, 2 * design.radius, 0, 0, 0, 0, 1);
        ship.currentStructure = welded;
        // The second hull's first module wrecked, the first's whole.
        ship.integrity = welded.modules.map((_, k) => (k === design.modules.length ? 0 : 1));
        const m = microphoneOf(ship, mic());
        const was = new Map<number, number>();
        const out = hullChanges();
        for (let k = 0; k < 3; k++) expect(hullChangesOf(ship, m, was, out).destroyed.loudness).toBe(0);
    });

    it("are heard destroyed though a piece came off in the same frame", () => {
        const ship = { ...firstShip() };
        const m = microphoneOf(ship, mic());
        const was = new Map<number, number>();
        const out = hullChanges();
        hullChangesOf(ship, m, was, out);
        const design = ship.currentStructure;
        ship.currentStructure = { ...design, modules: design.modules.slice(1) };
        ship.integrity = ship.integrity.slice(1).map((v, i) => (i === 0 ? 0 : v));
        expect(hullChangesOf(ship, m, was, out).destroyed.loudness).toBeGreaterThan(0);
    });

    it("are heard battered going down past a quarter, but not destroyed", () => {
        const ship = { ...firstShip() };
        const m = microphoneOf(ship, mic());
        const was = new Map<number, number>();
        const out = hullChanges();
        hullChangesOf(ship, m, was, out);
        ship.integrity = ship.integrity.map((v, i) => (i === 0 ? 0.2 : v));
        hullChangesOf(ship, m, was, out);
        expect(out.battered.loudness).toBeGreaterThan(0);
        expect(out.destroyed.loudness).toBe(0);
    });

    it("are heard ripping as a piece comes off, and not otherwise", () => {
        const design = firstShip().currentStructure;
        expect(design.modules.length).toBeGreaterThan(1);
        const out: Breaking = { loudness: 0, pan: 0, cutoff: 0 };
        expect(severing(design, design, mic(), out).loudness).toBe(0);
        const kept = design.modules.map((_, k) => k).slice(0, -1);
        expect(severing(design, subDesign(design, kept), mic(), out).loudness).toBeGreaterThan(0);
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

describe("a capacitor charging", () => {
    const design = compileBlueprint(RAIL_CORVETTE);
    const rails = design.turrets.length;
    const ship = (reloading: boolean, load: number, built = design): ShipView =>
        ({
            ...firstShip(),
            currentStructure: built,
            turretLoad: new Array<number>(built.turrets.length).fill(load),
            turretReloading: new Array<boolean>(built.turrets.length).fill(reloading),
        }) as ShipView;
    const charged = () => ({ gain: 0, pan: 0, cutoff: 0, fill: 0, fast: 0 });

    it("is heard in a rail gun's bank, as full as its load, only while it charges", () => {
        expect(rails).toBeGreaterThan(0);
        const m = mic();
        const half = charging(ship(true, 0.5), m, charged());
        expect(half.gain).toBeGreaterThan(0);
        expect(half.fill).toBe(0.5);
        expect(charging(ship(false, 1), m, charged()).gain).toBe(0);
    });

    it("is heard in a beam's or a plasma lance's reload", () => {
        expect(charging(ship(true, 0.5, compileBlueprint(BEAM_CORVETTE)), mic(), charged()).gain).toBeGreaterThan(0);
        expect(charging(ship(true, 0.5, compileBlueprint(LANCE_CORVETTE)), mic(), charged()).gain).toBeGreaterThan(0);
    });

    it("is not heard in a gun's reload: no capacitor charges", () => {
        expect(charging(ship(true, 0.5, compileBlueprint(CORVETTE)), mic(), charged()).gain).toBe(0);
    });
});

describe("a module shattering", () => {
    it("is found by its centre, and not heard again as a piece coming off", () => {
        const design = compileBlueprint(CORVETTE);
        const last = design.modules.length - 1;
        const gone = design.modules[last]!;
        expect(moduleCentredAt(design, gone.x, gone.y)).toBe(last);
        expect(moduleCentredAt(design, gone.x + 0.5, gone.y)).toBe(-1);
        const now = subDesign(
            design,
            design.modules.slice(0, -1).map((_, i) => i),
        );
        const heard = { loudness: 0, pan: 0, cutoff: 0 };
        expect(severing(design, now, mic(), heard).loudness).toBeGreaterThan(0);
        expect(severing(design, now, mic(), heard, new Set([moduleKey(design, last)])).loudness).toBe(0);
    });
});

describe("fuel venting", () => {
    const leaking = (rates: number[], widths: number[]): ShipView =>
        ({
            ...firstShip(),
            leakRate: rates,
            leakWidth: widths,
            leakX: rates.map(() => 0),
            leakY: rates.map(() => 0),
        }) as ShipView;
    const out = () => ({ gain: 0, pan: 0, cutoff: 0, width: 0 });

    it("is the root of its rate as loud, holes adding as power", () => {
        const m = mic();
        const one = venting(leaking([1], [0.01]), m, out()).gain;
        expect(venting(leaking([100], [0.1]), m, out()).gain / one).toBeCloseTo(10, 6);
        expect(venting(leaking([1, 1, 1, 1], [0.01, 0.01, 0.01, 0.01]), m, out()).gain / one).toBeCloseTo(2, 6);
    });

    it("pitches by the width of the loudest holes", () => {
        expect(venting(leaking([1, 100], [0.01, 0.1]), mic(), out()).width).toBeGreaterThan(0.09);
        expect(venting(leaking([], []), mic(), out()).gain).toBe(0);
    });
});

describe("plumes on the hull", () => {
    it("add as the engines making them do: three are the root of three times as loud as one", () => {
        expect(plumeLoudness(3e6) / plumeLoudness(1e6)).toBeCloseTo(Math.sqrt(3), 9);
        expect(plumeLoudness(0)).toBe(0);
    });
});

describe("a charged lance sparking", () => {
    const lances = compileBlueprint(LANCE_CORVETTE);
    const ship = (sparks: number): ShipView =>
        ({
            ...firstShip(),
            currentStructure: lances,
            turretSparks: new Array<number>(lances.turrets.length).fill(sparks),
        }) as ShipView;
    const out = () => ({ gain: 0, pan: 0, cutoff: 0, fill: 0, fast: 0 });

    it("crackles as charged as its lightning shows, and not at all with none", () => {
        const full = sparking(ship(1), mic(), out());
        expect(full.gain).toBeGreaterThan(0);
        expect(full.fill).toBe(1);
        expect(sparking(ship(0.5), mic(), out()).gain).toBeLessThan(full.gain);
        expect(sparking(ship(0), mic(), out()).gain).toBe(0);
    });
});

describe("a weld straining", () => {
    it("is louder the nearer it came to tearing, and never louder than that", () => {
        expect(strainLoudness(0.5)).toBeGreaterThan(0);
        expect(strainLoudness(0.75)).toBeGreaterThan(strainLoudness(0.5));
        expect(strainLoudness(1)).toBeGreaterThan(strainLoudness(0.75));
        expect(strainLoudness(2)).toBe(strainLoudness(1));
    });
});

describe("robots walking", () => {
    it("put a foot down each stride, alternate feet, at the right moment in the frame", () => {
        const ship = { ...firstShip(), robots: [0, 0, 0, 1, 1] };
        const m = microphoneOf(ship, mic());
        const was: number[] = [];
        const walked: number[] = [];
        const out: Footfall[] = [];
        expect(stepping(ship, m, was, walked, out, 12).length).toBe(0);
        ship.robots = [1, 0, 0, 1, 1];
        const steps = stepping(ship, m, was, walked, out, 12).map((s) => ({ when: s.when, foot: s.foot }));
        expect(steps.length).toBe(2);
        expect(steps[0]!.when).toBeCloseTo(0.4);
        expect(steps[1]!.when).toBeCloseTo(0.8);
        expect(steps[0]!.foot).not.toBe(steps[1]!.foot);
        // A short step on: the next foot comes down two thirds of the way through it.
        ship.robots = [1.3, 0, 0, 1, 1];
        const next = stepping(ship, m, was, walked, out, 12);
        expect(next.length).toBe(1);
        expect(next[0]!.when).toBeCloseTo(2 / 3);
        expect(next[0]!.foot).toBe(steps[0]!.foot);
    });

    it("are not heard walking when put somewhere rather than walking there", () => {
        const ship = { ...firstShip(), robots: [0, 0, 0, 1, 1] };
        const m = microphoneOf(ship, mic());
        const was: number[] = [];
        const walked: number[] = [];
        stepping(ship, m, was, walked, [], 12);
        ship.robots = [20, 0, 0, 1, 1];
        expect(stepping(ship, m, was, walked, [], 12).length).toBe(0);
    });
});

describe("a pad's field", () => {
    it("is heard by the fighter it holds, from its middle", () => {
        const ship = { ...firstShip(), heldField: 0 };
        const m = microphoneOf(ship, mic());
        const out = { gain: 0, pan: 0, cutoff: 0 };
        expect(padding(ship, m, out).gain).toBe(0);
        ship.heldField = 0.5;
        expect(padding(ship, m, out).gain).toBeGreaterThan(0);
    });
});
