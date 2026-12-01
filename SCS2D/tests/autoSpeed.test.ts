import { describe, expect, it } from "vitest";
import { shipFleet } from "../sim/index.js";
import { CORVETTE, GUNSHIP } from "../scenarios/blueprints.js";
import { customBattle } from "../scenarios/customBattle.js";
import { DEFAULT_SKIRMISH_SETTINGS, roundBattle } from "../scenarios/skirmish.js";
import { AUTO_LULL, AUTO_MAX, AUTO_WARNING, AutoSpeed, easeSpeed, targetSpeed } from "../host/autoSpeed.js";

describe("the speed Auto aims for", () => {
    const calm = { inReach: false, contactIn: Infinity, sinceFired: Infinity };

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
});
