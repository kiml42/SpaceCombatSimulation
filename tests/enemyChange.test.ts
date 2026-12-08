import { describe, expect, it } from "vitest";
import { shipFleet, type Blueprint, type Fleet } from "../sim/index.js";
import { BROADSIDE, CORVETTE, DINKY, GUNSHIP, RAIL_CORVETTE } from "../scenarios/blueprints.js";
import { distance, enemyChanges } from "../skirmish/enemyChange.js";

/** `count` of `blueprint`, in a row. */
function fleetOf(blueprint: Blueprint, count: number): Fleet {
    return {
        name: "Enemy",
        designs: { [blueprint.name]: blueprint },
        ships: Array.from({ length: count }, (_, i) => ({ design: blueprint.name, x: i * 100, y: 0 })),
    };
}

describe("what the skirmish enemy changed", () => {
    it("says when nothing much did", () => {
        expect(enemyChanges(shipFleet(CORVETTE), shipFleet(CORVETTE), 20)).toEqual(["The enemy has changed only in small ways."]);
    });

    it("counts its ships and the modules it added, starting with the enemy and going on with it", () => {
        const said = enemyChanges(fleetOf(CORVETTE, 1), fleetOf(CORVETTE, 3), 20);
        expect(said[0]).toBe("The enemy fields 3 ships rather than 1.");
        expect(said[1]).toMatch(/^It has added /);
        expect(said.every((sentence) => sentence.endsWith("."))).toBe(true);
    });

    it("names the weapons it changed before anything else", () => {
        expect(enemyChanges(shipFleet(CORVETTE), shipFleet(RAIL_CORVETTE), 20)[0]).toMatch(
            /^The enemy has added a rail gun.*, and dropped a hull gun\.$/,
        );
        expect(enemyChanges(shipFleet(GUNSHIP), shipFleet(BROADSIDE), 20)[0]).toMatch(/^The enemy has added two hull guns, and dropped /);
    });

    it("says how much armour it carries, and where it went", () => {
        expect(enemyChanges(shipFleet(GUNSHIP), shipFleet(BROADSIDE), 20).join(" ")).toMatch(
            /It carries \d+% less armour, further towards its bow\./,
        );
        expect(enemyChanges(shipFleet(CORVETTE), shipFleet(GUNSHIP), 20).join(" ")).toMatch(/It carries \w+ times the armour/);
        expect(enemyChanges(shipFleet(DINKY), shipFleet(CORVETTE), 20).join(" ")).toMatch(/It has put on armour\./);
    });

    it("says the range it now holds at, when it moved", () => {
        const far: Blueprint = {
            ...CORVETTE,
            doctrine: { ...CORVETTE.doctrine!, approach: { ...CORVETTE.doctrine!.approach, standoffRadii: 200, standoff: 1 } },
        };
        expect(enemyChanges(shipFleet(CORVETTE), shipFleet(far), 20).join(" ")).toMatch(/now fights from about .*, further out than /);
        expect(enemyChanges(shipFleet(far), shipFleet(CORVETTE), 20).join(" ")).toMatch(/now fights from about .*, closer in than /);
    });

    it("writes a distance in metres to a kilometre, then in kilometres", () => {
        expect(distance(640)).toBe("640 m");
        expect(distance(2140)).toBe("2.1 km");
    });
});
