import { describe, expect, it } from "vitest";
import { math, shipFleet, Unarmed, type Blueprint, type Budget } from "../sim/index.js";
import type { ShipStanding } from "../scenarios/decision.js";
import { BARE_CORE, CORVETTE, GUNSHIP, KKV, TORCH } from "../scenarios/blueprints.js";
import { billOfFleet } from "../scenarios/skirmish.js";
import { diagnoseLoss } from "../skirmish/lossDiagnosis.js";

/** A Corvette's budget, which the Corvette fills. */
const FITTED: Budget = billOfFleet(shipFleet(CORVETTE));

const lost = (player: Blueprint, enemy: Blueprint = CORVETTE, budget: Budget = FITTED, shots = 0, stood: readonly ShipStanding[] = []) =>
    diagnoseLoss({ player: shipFleet(player), enemy: shipFleet(enemy), budget, shots, stood });

/** A ship of the player's as it stood at the end, out of the fight for `unarmed`. */
const standing = (design: string, unarmed: Unarmed, immobile = Unarmed.None): ShipStanding => ({
    team: 0,
    name: "1",
    design,
    unarmed,
    armedAtLaunch: true,
    immobile,
    rounds: 0,
    quietFor: null,
    nearest: Infinity,
});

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
                { kind: "engine", x: 6, y: -4, angle: -math.HALF_PI, length: 2, width: 3 },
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

    describe("a budget mostly unspent", () => {
        const QUADRUPLE = { ...FITTED, metal: FITTED.metal * 4 };
        const spent = `You spent ${math.round(FITTED.metal / 1000)} t of your ${math.round(QUADRUPLE.metal / 1000)} t of metal.`;

        it("says how much heavier the enemy was", () => {
            const budget = billOfFleet(shipFleet(GUNSHIP));
            const found = lost(CORVETTE, GUNSHIP, budget, 12);
            expect(found?.kind).toBe("underBudget");
            expect(found?.text).toMatch(
                new RegExp(
                    `^You spent ${math.round(FITTED.metal / 1000)} t of your ${math.round(budget.metal / 1000)} t of metal\\. The enemy was about \\d+× heavier\\. `,
                ),
            );
        });

        it("suggests weapons, where nothing more pressing stands out, and says nothing of an enemy no heavier", () => {
            expect(lost(CORVETTE, CORVETTE, QUADRUPLE, 12)?.text).toBe(`${spent} Try bigger weapons, or more of them.`);
        });

        it("suggests what a ship ran out of, fuel before charge before ammunition", () => {
            const ran = (...stood: ShipStanding[]) => lost(CORVETTE, CORVETTE, QUADRUPLE, 12, stood)?.text;
            expect(ran(standing("Corvette", Unarmed.NoAmmunition), standing("Corvette", Unarmed.None, Unarmed.NoFuel))).toBe(
                `${spent} Your Corvette ran out of fuel: try bigger or more tanks, or a bigger core.`,
            );
            expect(ran(standing("Corvette", Unarmed.NoAmmunition), standing("Corvette", Unarmed.NoCharge))).toBe(
                `${spent} Your Corvette ran out of charge: try more or bigger batteries or generators.`,
            );
            expect(ran(standing("Corvette", Unarmed.NoAmmunition))).toBe(
                `${spent} Your Corvette ran out of ammunition: try more or bigger holds, or a bigger core.`,
            );
            // Out of the fight for something else, it is the weapons again.
            expect(ran(standing("Corvette", Unarmed.Wrecked))).toBe(`${spent} Try bigger weapons, or more of them.`);
        });

        it("suggests engines for a ship that pushes weakly one way", () => {
            // The Torch has next to nothing pushing it astern.
            const found = lost(TORCH, CORVETTE, { ...QUADRUPLE, metal: billOfFleet(shipFleet(TORCH)).metal * 4 }, 12);
            expect(found?.text).toMatch(/ Your Torch pushes weakly astern: try bigger or more engines\.$/);
        });
    });

    it("names every way a ship pushes weakly", () => {
        const found = lost(GUNSHIP, CORVETTE, { ...FITTED, metal: billOfFleet(shipFleet(GUNSHIP)).metal * 4 }, 12);
        expect(found?.text).toMatch(/ Your Gunship pushes weakly to port, astern and to starboard: try bigger or more engines\.$/);
    });

    it("does not ask a ship built to ram to push astern, and suggests it hit harder", () => {
        // The KKV has no engine astern at all, and never needs one.
        const found = lost(KKV, CORVETTE, { ...FITTED, metal: billOfFleet(shipFleet(KKV)).metal * 4 }, 12);
        expect(found?.text).toMatch(/ Try a heavier ship with more engines, so it hits harder\.$/);
    });

    it("counts ramming as something to fight with, as the battle does", () => {
        expect(lost(KKV, CORVETTE, billOfFleet(shipFleet(KKV)))?.kind).not.toBe("noGuns");
    });

    it("says nothing of a budget with no limit", () => {
        expect(lost(CORVETTE, GUNSHIP, { metal: Infinity, fuel: Infinity, build: Infinity }, 12)).toBeNull();
    });
});
