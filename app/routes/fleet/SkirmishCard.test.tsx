import { expect, it } from "vitest";
import { GUNSHIP } from "~/scenarios/blueprints";
import { newSkirmish } from "~/scenarios/skirmish";
import { shipFleet } from "~/sim/index";
import { readyLine } from "./SkirmishCard";

const fleet = shipFleet(GUNSHIP);

it("says Back to Skirmish leads to the fight, or in a two-player opening to the hand-over", () => {
    expect(readyLine(newSkirmish(fleet, fleet, 3), true)).toBe("Ready: Back to Skirmish to fight it.");
    const opening = newSkirmish(fleet, fleet, 3, undefined, undefined, undefined, undefined, ["Ann", "Bob"], true);
    expect(readyLine(opening, true)).toBe("Ready: Back to Skirmish to hand it to Bob.");
});

it("says nothing where something stops it, or a card waits to be picked", () => {
    expect(readyLine(newSkirmish(fleet, fleet, 3), false)).toBeNull();
    expect(readyLine({ ...newSkirmish(fleet, fleet, 3), hand: ["fuel"] }, true)).toBeNull();
});
