import { describe, expect, it } from "vitest";
import { math, shipFleet, type Blueprint, type Budget } from "../sim/index.js";
import { BARE_CORE, CORVETTE, GUNSHIP } from "../scenarios/blueprints.js";
import { billOfFleet } from "../scenarios/skirmish.js";
import { diagnoseLoss } from "../skirmish/lossDiagnosis.js";

/** A Corvette's budget, which the Corvette fills. */
const FITTED: Budget = billOfFleet(shipFleet(CORVETTE));

const lost = (player: Blueprint, enemy: Blueprint = CORVETTE, budget: Budget = FITTED, shots = 0) =>
    diagnoseLoss({ player: shipFleet(player), enemy: shipFleet(enemy), budget, shots });

const hull = { kind: "structure", x: 0, y: 0, length: 20, width: 6 } as const;

describe("why a round was lost", () => {
    it("says nothing of a ship with nothing wrong with it", () => {
        expect(lost(CORVETTE)).toBeNull();
    });

    it("names a fleet with nothing to shoot before anything else wrong with it", () => {
        const found = lost(BARE_CORE);
        expect(found?.kind).toBe("noGuns");
        expect(found?.text).toBe(
            "Your Bare Core had nothing to shoot with, so it was out of the fight at once. Try adding a gun in the ship editor.",
        );
    });

    it("names a ship with no engines", () => {
        const drifting: Blueprint = {
            name: "Drifter",
            modules: [hull, { kind: "core", x: -12, y: 0, length: 4, width: 4 }, { kind: "hullGun", x: 11.5, y: 0, length: 3, width: 4 }],
        };
        const found = lost(drifting);
        expect(found?.kind).toBe("noEngines");
        expect(found?.text).toBe("Your Drifter could not move: it has no engines. Try adding one in the ship editor.");
    });

    it("names a ship whose engines turn it whenever they push", () => {
        // One engine forward of the middle, pushing to port, with nothing to cancel its turn.
        const lopsided: Blueprint = {
            name: "Lopsided",
            modules: [
                hull,
                { kind: "core", x: 6, y: 4, length: 2, width: 2 },
                { kind: "engine", x: 6, y: -3, angle: -math.HALF_PI, length: 2, width: 3 },
                { kind: "hullGun", x: 11.5, y: 0, length: 3, width: 4 },
            ],
        };
        const found = lost(lopsided);
        expect(found?.kind).toBe("cannotHold");
        expect(found?.text).toMatch(/^Your Lopsided could not move: its engines can't push it while it holds its heading\. Try /);
    });

    describe("a gun its own ship blocks", () => {
        // A rod from the tank forward past the gun's muzzle, and a plate across the end of it.
        const boxed: Blueprint = {
            ...CORVETTE,
            name: "Boxed",
            modules: [
                ...CORVETTE.modules!,
                { kind: "structure", x: 13.5, y: 2.5, length: 14, width: 1 },
                { kind: "structure", x: 21.5, y: 0, length: 2, width: 8 },
            ],
        };

        it("says it never fired, when it did not", () => {
            const found = lost(boxed);
            expect(found?.kind).toBe("gunsBlocked");
            expect(found?.text).toMatch(/^Your Boxed's gun never fired: your own ship is in the way of its whole firing arc\. Try /);
        });

        it("says it could never fire, when something else on the side did", () => {
            expect(lost(boxed, CORVETTE, FITTED, 3)?.text).toMatch(/^Your Boxed's gun could never fire:/);
        });

        it("comes after a ship that could not move, which would not have reached a fight to fire in", () => {
            const both: Blueprint = {
                ...boxed,
                modules: boxed.modules!.filter((module) => !("use" in module) && module.kind !== "engine"),
            };
            expect(lost(both)?.kind).toBe("noEngines");
        });
    });

    it("says how little of the budget was spent, and how much heavier the enemy was", () => {
        const budget = billOfFleet(shipFleet(GUNSHIP));
        const found = lost(CORVETTE, GUNSHIP, budget, 12);
        expect(found?.kind).toBe("underBudget");
        const spent = math.round(FITTED.metal / 1000);
        const of = math.round(budget.metal / 1000);
        expect(found?.text).toMatch(
            new RegExp(
                `^You spent ${spent} t of your ${of} t of metal\\. The enemy was about \\d+× heavier\\. Try a bigger ship or a second gun\\.$`,
            ),
        );
    });

    it("does not count an enemy no heavier than you", () => {
        const found = lost(CORVETTE, CORVETTE, { ...FITTED, metal: FITTED.metal * 4 }, 12);
        expect(found?.text).toBe(
            `You spent ${math.round(FITTED.metal / 1000)} t of your ${math.round((FITTED.metal * 4) / 1000)} t of metal. Try a bigger ship or a second gun.`,
        );
    });

    it("says nothing of a budget with no limit", () => {
        expect(lost(CORVETTE, GUNSHIP, { metal: Infinity, fuel: Infinity, build: Infinity }, 12)).toBeNull();
    });
});
