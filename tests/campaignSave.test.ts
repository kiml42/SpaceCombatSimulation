import { describe, expect, it } from "vitest";
import { SceneSaver, type Saveable, type SavedCampaign } from "../campaign/save.js";
import { CampaignFileError, parseCampaign, serialiseCampaign } from "../campaign/saveFile.js";
import { playScene, type ScenePlay } from "../campaign/scene.js";
import { BattleFileError } from "../scenarios/battleFile.js";
import { PROLOGUE, PROLOGUE_NAME, prologue, REDESIGN, startPrologue } from "../scenarios/prologue.js";
import { Rewind } from "../scenarios/rewind.js";
import type { Battle } from "../scenarios/types.js";
import { checksumWorld } from "../sim/checksum.js";

/** Playing itself, so that there is something to save. */
const SCENE: Saveable = { name: PROLOGUE_NAME, steps: PROLOGUE.steps, start: () => prologue() };
const begins = (battle: Battle): boolean => {
    const { finished, ran } = battle as ScenePlay;
    return finished.at(-1) === ran;
};
const played = (to: string): Rewind => {
    const rewind = new Rewind(prologue(), undefined, [], undefined, begins);
    while (PROLOGUE.steps[(rewind.battle as ScenePlay).playing]!.name !== to) rewind.step();
    rewind.seek(rewind.at + 100);
    return rewind;
};
const save = (rewind: Rewind, saver = new SceneSaver(SCENE, "this")): Promise<SavedCampaign> =>
    saver.write({ start: rewind.start, begun: rewind.pinned, at: rewind.at, battle: rewind.battle, orders: rewind.orders });
const resumed = async (saved: SavedCampaign, saver = new SceneSaver(SCENE, "this")): Promise<Rewind> => {
    const { play, from, orders } = await saver.read(saved);
    return new Rewind(play, undefined, orders, undefined, begins, from);
};
const at = (rewind: Rewind, step: number): number => {
    rewind.seek(step);
    return checksumWorld(rewind.battle.world);
};

describe("a saved campaign", () => {
    it("goes on from where it was left, and winds back to each step begun", async () => {
        const left = played("taking_claw");
        const back = await resumed(await save(left));
        expect(back.at).toBe(left.at);
        expect(checksumWorld(back.battle.world)).toBe(checksumWorld(left.battle.world));
        expect(back.pinned.map(({ step }) => step)).toEqual(left.pinned.map(({ step }) => step));
        const further = left.at + 600;
        for (const step of [further, left.pinned[1]!.step, 0, further]) expect(at(back, step)).toBe(at(left, step));
    });

    it("gives the orders given again when wound back, as it would have", async () => {
        const left = new Rewind(startPrologue(), undefined, [], undefined, begins);
        left.seek(50);
        left.issue({ kind: "readOn" });
        left.seek(700);
        const scene = { ...SCENE, start: () => startPrologue() };
        const saver = new SceneSaver(scene, "this");
        const back = await resumed(await save(left, saver), saver);
        expect(at(back, 40)).toBe(at(left, 40));
        expect(at(back, 650)).toBe(at(left, 650));
        expect((back.battle as ScenePlay).playing).toBeGreaterThan(0);
    });

    it("drops the orders, and steps begun after where it was left, once the game has changed", async () => {
        const left = played("taking_claw");
        left.issue({ kind: "stop", ships: [0] });
        const steps = left.pinned.map(({ step }) => step);
        left.seek(steps[2]! + 3);
        const back = await resumed(await save(left), new SceneSaver(SCENE, "the next"));
        expect(back.orders).toEqual([]);
        expect(back.pinned.map(({ step }) => step)).toEqual(steps.slice(0, 3));
        expect(back.at).toBe(left.at);
    });

    it("finds its step by name where the scene has gained and lost some", async () => {
        const left = played("taking_claw");
        const steps = PROLOGUE.steps.filter(({ name }) => name !== "setting_off");
        const changed: Saveable = { ...SCENE, steps: [{ name: "before_it_all" }, { name: "and_then" }, ...steps] };
        const { play } = await new SceneSaver(changed, "the next").read(await save(left));
        expect(changed.steps[play.playing]!.name).toBe("taking_claw");
        expect(play.finished.length).toBe(play.playing);
        expect(play.finished.at(-1)).toBe((left.battle as ScenePlay).finished.at(-1));
    });

    it("begins the next step where the one it was at has gone, and cannot go back to that", async () => {
        const scene = { ...SCENE, start: () => startPrologue() };
        const left = new Rewind(prologue(), undefined, [], undefined, begins);
        while (PROLOGUE.steps[(left.battle as ScenePlay).playing]!.name !== "redesigning") left.step();
        left.seek(left.at + 100);
        expect(left.battle.ships.fetching[0]).toBeFalsy();
        // Played by a scene without it, whose own steps are what begins.
        const steps = PROLOGUE.steps.filter(({ name }) => name !== "redesigning");
        const changed: Saveable = { ...scene, steps, start: () => playScene({ ...PROLOGUE, steps }, 1) };
        const { play, from } = await new SceneSaver(changed, "the next").read(await save(left));
        expect(steps[play.playing]!.name).toBe("taking_claw");
        expect(play.ships.fetching[0]).toBeTruthy();
        expect(from.kept.map(({ step }) => step)).toEqual([0, ...left.pinned.slice(0, -1).map(({ step }) => step)]);
    });

    it("cannot be loaded with none of its steps left to play, unless it had been played to the end", async () => {
        const left = played("taking_claw");
        const steps = PROLOGUE.steps.slice(0, 3);
        const shorter = new SceneSaver({ ...SCENE, steps }, "an older");
        await expect(shorter.read(await save(left))).rejects.toThrow(BattleFileError);
        const over = left.battle as ScenePlay;
        over.finished.push(...PROLOGUE.steps.slice(over.playing).map(() => over.ran));
        over.playing = PROLOGUE.steps.length;
        expect((await shorter.read(await save(left))).play.playing).toBe(steps.length);
    });

    it.each(["at", "past"])("goes back to the last step there still is, saved %s one replaced since", async (where) => {
        const left = played("redesigning");
        const steps = PROLOGUE.steps.slice(
            0,
            PROLOGUE.steps.findIndex(({ name }) => name === "redesigning"),
        );
        const older = new SceneSaver({ ...SCENE, steps: [...steps, { name: "the_end" }] }, "an older");
        const play = left.battle as ScenePlay;
        if (where === "past") {
            play.finished.push(play.ran);
            play.playing++;
        }
        const longer = PROLOGUE.steps.map((step) => (step.name === "redesigning" ? { ...step, was: "the_end" } : step));
        const now: Saveable = { ...SCENE, steps: longer, start: () => playScene({ ...PROLOGUE, steps: longer }, 1) };
        const back = await new SceneSaver(now, "the next").read(await save(left, older));
        // That step's start, before what the older game made of the one after it.
        const last = left.pinned.at(-2)!;
        expect(longer[back.play.playing]!.name).toBe(steps.at(-1)!.name);
        expect(back.from.at).toBe(last.step);
        expect(checksumWorld(back.play.world)).toBe(checksumWorld(last.battle.world));
        expect(back.play.finished.at(-1)).toBe(back.play.ran);
        expect(back.from.kept.at(-1)!.step).toBe(last.step);
        // Its own battle, so that playing on leaves what is wound back to alone.
        expect(back.play).not.toBe(back.from.kept.at(-1)!.battle);
    });

    it("cannot be loaded for a scene there is not", async () => {
        const saved = await save(new Rewind(prologue()));
        await expect(new SceneSaver(SCENE, "this").read({ ...saved, scene: "epilogue" })).rejects.toThrow(BattleFileError);
    });
});

describe("a campaign file", () => {
    it("reads back as it was saved", async () => {
        const left = played("redesigning");
        left.issue({ kind: "remodel", ships: [0], blueprint: REDESIGN });
        const saved = await save(left);
        const back = parseCampaign(serialiseCampaign(saved));
        expect({ ...back, orders: null }).toEqual({ ...saved, orders: null });
        expect((await resumed(back)).orders).toEqual(left.orders);
    });

    it("is refused where it is not one, or part is missing", async () => {
        const saved = await save(new Rewind(prologue()));
        const file = JSON.parse(serialiseCampaign(saved)) as Record<string, unknown>;
        const bad = [
            "not JSON",
            "[]",
            "{}",
            ...["game", "steps", "now", "orders"].map((key) => JSON.stringify({ ...file, [key]: undefined })),
        ];
        for (const text of [...bad, JSON.stringify({ ...file, now: { at: 0, battle: "!" } })]) {
            expect(() => parseCampaign(text)).toThrow(CampaignFileError);
        }
    });
});
