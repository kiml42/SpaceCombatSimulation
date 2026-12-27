import { SceneSaver } from "~/campaign/save";
import type { ScenePlay } from "~/campaign/scene";
import { GAME } from "~/host/game";
import { LIGHTS, lit } from "~/scenarios/lights";
import { PROLOGUE, PROLOGUE_NAME, startPrologue } from "~/scenarios/prologue";

export const newPrologue = (): ScenePlay => lit(startPrologue(), LIGHTS.nebula);

let made: SceneSaver | null = null;
/** Writes the campaign out and reads it back. Made once it is wanted, as it starts a scene of its own. */
export const saver = (): SceneSaver => (made ??= new SceneSaver({ name: PROLOGUE_NAME, steps: PROLOGUE.steps, start: newPrologue }, GAME));
