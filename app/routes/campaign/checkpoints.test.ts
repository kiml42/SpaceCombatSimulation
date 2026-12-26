import { describe, expect, it } from "vitest";
import { PROLOGUE, startPrologue } from "~/scenarios/prologue";
import { checkpointOf } from "./checkpoints";

const asked = PROLOGUE.steps.findIndex((step) => step.asks !== undefined);
/** The prologue as its first step with something to do begins. */
const begun = () => Object.assign(startPrologue(), { playing: asked });

describe("a checkpoint", () => {
    it("is a copy of the battle as a step begins, which playing on leaves alone", () => {
        const play = begun();
        const kept = checkpointOf(play, asked - 1)!;
        expect(kept.step).toBe(asked);
        const ran = kept.play.ran;
        for (let i = 0; i < 60; i++) play.step();
        expect(kept.play.ran).toBe(ran);
    });

    it("is not kept of a step that was already playing", () => {
        expect(checkpointOf(begun(), asked)).toBeNull();
    });

    it("is not kept once the scene is lost, though the battle plays on to another step", () => {
        expect(checkpointOf(Object.assign(begun(), { lost: "core" as const }), asked - 1)).toBeNull();
    });
});
