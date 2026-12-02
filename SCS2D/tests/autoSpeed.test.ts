import { describe, expect, it } from "vitest";
import { shipFleet } from "../sim/index.js";
import { CORVETTE, GUNSHIP } from "../scenarios/blueprints.js";
import { customBattle } from "../scenarios/customBattle.js";
import { DEFAULT_SKIRMISH_SETTINGS, roundBattle } from "../scenarios/skirmish.js";
import {
    AUTO_LULL,
    AUTO_MAX,
    AUTO_SETTLED,
    AUTO_WARNING,
    AutoSpeed,
    easeSpeed,
    HEAVY_CALIBRE,
    strikeSoon,
    targetSpeed,
} from "../host/autoSpeed.js";
import { Snapshot, type ShipView } from "../sim/index.js";

describe("the speed Auto aims for", () => {
    const calm = { inReach: false, contactIn: Infinity, sinceFired: Infinity, settled: false };

    it("runs flat out with nobody closing", () => {
        expect(targetSpeed(calm)).toBe(AUTO_MAX);
    });

    it("slows so first contact is always the warning away in real time", () => {
        expect(targetSpeed({ ...calm, contactIn: 10 })).toBe(10 / AUTO_WARNING);
        expect(targetSpeed({ ...calm, contactIn: 0.5 })).toBe(1);
    });

    it("is 1x while anything is in reach, or fired lately", () => {
        expect(targetSpeed({ ...calm, inReach: true })).toBe(1);
        expect(targetSpeed({ ...calm, sinceFired: AUTO_LULL / 2 })).toBe(1);
        expect(targetSpeed({ ...calm, sinceFired: AUTO_LULL * 2 })).toBe(AUTO_MAX);
    });

    it("is 1x once the battle has settled", () => {
        expect(targetSpeed({ ...calm, settled: true })).toBe(1);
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
        }
        expect(fell).toBe(true);
        expect(fighting).not.toBeNull();
        expect(targetSpeed(fighting!)).toBe(1);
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

    it("settles after a while with nothing happening, and wakes again when wound back", () => {
        const still = { ...DEFAULT_SKIRMISH_SETTINGS, closingSpeed: 0, crossingSpeed: 0 };
        const battle = customBattle(roundBattle(shipFleet(GUNSHIP), shipFleet(CORVETTE), 7, still));
        const auto = new AutoSpeed();
        const at = (tick: number) => ({ ships: battle.ships, world: { tick, dt: battle.dt } });
        // Read as if nothing had fired, nobody closing: at rest, out of reach.
        const quiet = {
            ...battle,
            ships: Object.assign(Object.create(battle.ships) as typeof battle.ships, {
                lastFired: () => -1,
                designs: battle.ships.designs.map((d) => ({ ...d, reach: 0 })),
            }),
        };
        expect(auto.measure({ ...quiet, world: { tick: 0, dt: battle.dt } }).settled).toBe(false);
        const late = Math.ceil(AUTO_SETTLED / battle.dt) + 1;
        expect(auto.measure({ ...quiet, world: { tick: late, dt: battle.dt } }).settled).toBe(true);
        expect(auto.measure(at(1)).settled).toBe(false);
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
        expect(strikeSoon(shown(-200, 1000), 0, 0, 300, 300)).toBe(true);
    });

    it("is not for one flying away, one too far off yet, a light one, or one out of view", () => {
        expect(strikeSoon(shown(-200, -1000), 0, 0, 300, 300)).toBe(false);
        expect(strikeSoon(shown(-2000, 1000), 0, 0, 3000, 3000)).toBe(false);
        expect(strikeSoon(shown(-200, 1000, HEAVY_CALIBRE / 3), 0, 0, 300, 300)).toBe(false);
        expect(strikeSoon(shown(-200, 1000), 1000, 0, 300, 300)).toBe(false);
        // Fired from inside the ship's circle, as by a ship alongside it.
        expect(strikeSoon(shown(-10, 1000), 0, 0, 300, 300)).toBe(false);
    });
});
