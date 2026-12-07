import { describe, expect, it } from "vitest";
import { shipFleet } from "../sim/index.js";
import { CORVETTE, GUNSHIP } from "../scenarios/blueprints.js";
import { customBattle } from "../scenarios/customBattle.js";
import { DEFAULT_SKIRMISH_SETTINGS, roundBattle } from "../scenarios/skirmish.js";
import {
    AUTO_FULL_SHARE,
    AUTO_LULL,
    AUTO_MAX,
    AUTO_SETTLED,
    AUTO_SLOWEST,
    AUTO_WARNING,
    AutoSpeed,
    easeSpeed,
    HEAVY_CALIBRE,
    SLOW_HOLD_S,
    SLOW_RAMP_S,
    SlowMotion,
    inShot,
    shareFloor,
    strikeSoon,
    targetSpeed,
    type AutoView,
} from "../host/autoSpeed.js";
import { Snapshot, type ShipView } from "../sim/index.js";

describe("the speed Auto aims for", () => {
    it("runs no faster than what is in shot allows, between 1x and the top speed", () => {
        expect(targetSpeed({ cap: Infinity, settled: false })).toBe(AUTO_MAX);
        expect(targetSpeed({ cap: 5, settled: false })).toBe(5);
        expect(targetSpeed({ cap: 0.5, settled: false })).toBe(1);
    });

    it("is 1x once the battle has settled", () => {
        expect(targetSpeed({ cap: Infinity, settled: true })).toBe(1);
    });
});

describe("how much a ship in shot counts", () => {
    const view: AutoView = { x: 0, y: 0, turn: 0, halfWidth: 1000, halfHeight: 500 };

    it("counts in full among the largest in shot, less as a detail beside them", () => {
        expect(shareFloor(100, 100)).toBe(1);
        expect(shareFloor(40, 100)).toBe(1);
        expect(shareFloor((100 * AUTO_FULL_SHARE) / 2, 100)).toBeCloseTo(2);
        expect(shareFloor(0.001, 100)).toBe(AUTO_MAX);
    });

    it("is out of shot unless its hull reaches into it", () => {
        expect(inShot(view, 0, 0, 1)).toBe(true);
        expect(inShot(view, 1500, 0, 100)).toBe(false);
        expect(inShot(view, 0, 700, 100)).toBe(false);
        expect(inShot(view, 1050, 0, 100)).toBe(true);
    });

    it("follows the view as it turns", () => {
        // Turned a quarter, the view's long side runs along y.
        const turned = { ...view, turn: Math.PI / 2 };
        expect(inShot(turned, 0, 900, 10)).toBe(true);
        expect(inShot(turned, 900, 0, 10)).toBe(false);
    });
});

describe("easing the speed", () => {
    it("comes down faster than it goes up", () => {
        const down = easeSpeed(16, 1, 0.1);
        const up = easeSpeed(1, 16, 0.1);
        expect(16 / down).toBeGreaterThan(up / 1);
    });

    it("arrives, and stays", () => {
        let speed = 16;
        for (let frame = 0; frame < 120; frame++) speed = easeSpeed(speed, 1, 1 / 60);
        expect(speed).toBe(1);
    });
});

describe("a skirmish round's tension", () => {
    it("closes in from out of reach, then fights", () => {
        const settings = { ...DEFAULT_SKIRMISH_SETTINGS, gap: 6000 };
        const battle = customBattle(roundBattle(shipFleet(GUNSHIP), shipFleet(CORVETTE), 7, settings));
        const auto = new AutoSpeed();
        const start = auto.measure(battle);
        expect(start.inReach).toBe(false);
        expect(start.sinceFired).toBe(Infinity);
        let fighting = null;
        let lastContact = Infinity;
        let fell = false;
        for (let step = 0; step < 60 * 300 && fighting === null; step++) {
            battle.step();
            const tension = auto.measure(battle);
            if (tension.contactIn < lastContact && Number.isFinite(lastContact)) fell = true;
            lastContact = tension.contactIn;
            if (tension.inReach || tension.sinceFired < AUTO_LULL) fighting = tension;
            // On the way in, slowing so first contact is the warning away in real time.
            else if (Number.isFinite(tension.contactIn)) expect(tension.cap).toBe(Math.max(1, tension.contactIn / AUTO_WARNING));
        }
        expect(fell).toBe(true);
        expect(fighting).not.toBeNull();
        expect(targetSpeed(fighting!)).toBe(1);
    });

    it("slows only for a fight in shot", () => {
        const battle = customBattle(roundBattle(shipFleet(GUNSHIP), shipFleet(CORVETTE), 7));
        // Fighting from the start, in reach.
        for (let step = 0; step < 60; step++) battle.step();
        const auto = new AutoSpeed();
        const near: AutoView = { x: 0, y: 0, turn: 0, halfWidth: 3000, halfHeight: 2000 };
        expect(auto.measure(battle, near).cap).toBe(1);
        // Looking elsewhere, it does not slow for them at all.
        const away = auto.measure(battle, { ...near, x: 1e6 });
        expect(away.cap).toBe(Infinity);
        expect(away.inReach).toBe(true);
    });

    it("settles once one side has nothing left to fight", () => {
        const battle = customBattle(roundBattle(shipFleet(GUNSHIP), shipFleet(CORVETTE), 7));
        const auto = new AutoSpeed();
        expect(auto.measure(battle).settled).toBe(false);
        let settledAt = -1;
        for (let step = 0; step < 60 * 600 && settledAt < 0; step++) {
            battle.step();
            if (auto.measure(battle).settled) settledAt = battle.world.tick * battle.dt;
        }
        expect(settledAt).toBeGreaterThan(0);
        // Settled by the fight ending, not merely by the time with nothing happening.
        const ships = battle.ships;
        const armed = Array.from({ length: ships.highWater }, (_, i) => i).filter(
            (i) => ships.isAlive(i) && ships.hasControl(i) && ships.canShoot(i),
        );
        expect(new Set(armed.map((i) => ships.teamOf(i))).size).toBeLessThan(2);
    });

    it("settles after a while with nothing happening since the fighting, and wakes again when wound back", () => {
        const still = { ...DEFAULT_SKIRMISH_SETTINGS, closingSpeed: 0, crossingSpeed: 0 };
        const battle = customBattle(roundBattle(shipFleet(GUNSHIP), shipFleet(CORVETTE), 7, still));
        const at = (tick: number) => ({ ships: battle.ships, world: { tick, dt: battle.dt } });
        // Read at rest and out of reach, as if a shot was last fired at the start, or never.
        const quiet = (lastFired: number) => ({
            ...battle,
            ships: Object.assign(Object.create(battle.ships) as typeof battle.ships, {
                lastFired: () => lastFired,
                designs: battle.ships.designs.map((d) => ({ ...d, reach: 0 })),
            }),
        });
        const late = Math.ceil(AUTO_SETTLED / battle.dt) + Math.ceil(AUTO_LULL / battle.dt);
        const auto = new AutoSpeed();
        expect(auto.measure({ ...quiet(0), world: { tick: 0, dt: battle.dt } }).settled).toBe(false);
        expect(auto.measure({ ...quiet(0), world: { tick: late, dt: battle.dt } }).settled).toBe(true);
        expect(auto.measure(at(1)).settled).toBe(false);
        // Quiet with no shot yet fired, as while ships mine and build towards a fight, is not settled.
        const before = new AutoSpeed();
        expect(before.measure({ ...quiet(-1), world: { tick: late * 2, dt: battle.dt } }).settled).toBe(false);
    });
});

describe("slow motion", () => {
    /** One ship of side 1 at the origin, and one round of side 0 at `x` flying at `vx`, `calibre` wide. */
    function shown(x: number, vx: number, calibre = HEAVY_CALIBRE): Snapshot {
        const snapshot = new Snapshot();
        snapshot.ships = [
            {
                team: 1,
                x: 0,
                y: 0,
                vx: 0,
                vy: 0,
                hasControl: true,
                isMissionKilled: false,
                currentStructure: { radius: 20 },
            } as unknown as ShipView,
        ];
        snapshot.shipCount = 1;
        snapshot.projectileCount = 1;
        snapshot.projectileX = Float64Array.of(x);
        snapshot.projectileY = Float64Array.of(0);
        snapshot.projectileVx = Float64Array.of(vx);
        snapshot.projectileVy = Float64Array.of(0);
        snapshot.projectileWidth = Float64Array.of(calibre);
        snapshot.projectileTeam = Int16Array.of(0);
        snapshot.projectileWreckage = Uint8Array.of(0);
        snapshot.projectileInside = Uint8Array.of(0);
        return snapshot;
    }

    it("is for a heavy round in view about to strike another side's ship", () => {
        expect(strikeSoon(shown(-200, 1000), { x: 0, y: 0, turn: 0, halfWidth: 300, halfHeight: 300 })).toBe(true);
    });

    it("steps down quickly, holds through the strike, and steps back up as quickly", () => {
        const slow = new SlowMotion();
        const frame = 1 / 60;
        let speed = 1;
        let t = 0;
        // Down to the slowest within the ramp.
        for (; t < SLOW_RAMP_S + frame; t += frame) speed = slow.step(speed, 1, true, frame);
        expect(speed).toBe(AUTO_SLOWEST);
        // Held while the strike is coming, and a while after.
        for (let k = 0; k < 30; k++) speed = slow.step(speed, 1, true, frame);
        speed = slow.step(speed, 1, false, SLOW_HOLD_S - frame);
        expect(speed).toBe(AUTO_SLOWEST);
        // Then back up to 1x within the same time it took to come down.
        speed = slow.step(speed, 1, false, frame);
        for (t = 0; t < SLOW_RAMP_S + frame; t += frame) speed = slow.step(speed, 1, false, frame);
        expect(speed).toBe(1);
    });

    it("is not for one flying away, one too far off yet, a light one, or one out of view", () => {
        expect(strikeSoon(shown(-200, -1000), { x: 0, y: 0, turn: 0, halfWidth: 300, halfHeight: 300 })).toBe(false);
        expect(strikeSoon(shown(-2000, 1000), { x: 0, y: 0, turn: 0, halfWidth: 3000, halfHeight: 3000 })).toBe(false);
        expect(strikeSoon(shown(-200, 1000, HEAVY_CALIBRE / 3), { x: 0, y: 0, turn: 0, halfWidth: 300, halfHeight: 300 })).toBe(false);
        expect(strikeSoon(shown(-200, 1000), { x: 1000, y: 0, turn: 0, halfWidth: 300, halfHeight: 300 })).toBe(false);
        // In view, but the ship it strikes is not.
        expect(strikeSoon(shown(-200, 1000), { x: -300, y: 0, turn: 0, halfWidth: 150, halfHeight: 150 })).toBe(false);
        // Fired from inside the ship's circle, as by a ship alongside it.
        expect(strikeSoon(shown(-10, 1000), { x: 0, y: 0, turn: 0, halfWidth: 300, halfHeight: 300 })).toBe(false);
    });
});
