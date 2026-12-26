import type { ScenePlay } from "~/campaign/scene";
import { cloneBattle } from "~/scenarios/clone";
import { PROLOGUE } from "~/scenarios/prologue";

/** The battle as it stood when a step of it began: a copy, never played itself. */
export interface Checkpoint {
    readonly step: number;
    readonly play: ScenePlay;
}

/**
 * What to keep of `play` as it goes on from step `was`: null where the player
 * has nothing to do in the step it begins, or has already lost, since the
 * battle plays on behind the ending.
 */
export function checkpointOf(play: ScenePlay, was: number): Checkpoint | null {
    const step = play.playing;
    if (step <= was || play.lost !== null || PROLOGUE.steps[step]?.asks === undefined) return null;
    return { step, play: cloneBattle(play) };
}
