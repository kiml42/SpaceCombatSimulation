import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { shipIn, type ScenePlay } from "../campaign/scene.js";
import { BattleFileError, formOf, readBattle, writeBattle, type BattleForm } from "../scenarios/battleFile.js";
import { cloneBattle, sizedClone } from "../scenarios/clone.js";
import { PLAYER, prologue, PROLOGUE } from "../scenarios/prologue.js";
import { blueprintOf, type Blueprint, type ShipDesign } from "../sim/blueprint.js";
import { checksumWorld } from "../sim/checksum.js";
import { capture, Snapshot } from "../sim/snapshot.js";

const run = (play: ScenePlay, steps: number): ScenePlay => {
    for (let i = 0; i < steps; i++) play.step();
    return play;
};
const playing = prologue();
const begun = PROLOGUE.steps.slice(0, -1).map(({ name }) => {
    while (PROLOGUE.steps[playing.playing]!.name !== name) playing.step();
    return { name, play: cloneBattle(playing) };
});
/** The prologue playing itself, as step `name` begins. */
const at = (name: string): ScenePlay => cloneBattle(begun.find((step) => step.name === name)!.play);
const form = formOf(prologue());
const sourceOf = (design: ShipDesign | null): Blueprint | undefined => (design === null ? undefined : blueprintOf(design));

/** The form of a game from before `type` had `keys`, for its saves to be read with today's. */
const before = (type: string, ...keys: string[]): BattleForm => ({
    kinds: new Map(
        [...form.kinds].map(([name, kind]) => [
            name,
            name === type ? { ...kind, every: new Set([...kind.every].filter((key) => !keys.includes(key))) } : kind,
        ]),
    ),
});

describe("a battle file", () => {
    it("holds a scene part way through stripping a wreck, which plays on the same", async () => {
        const play = run(at("stripping_on"), 100);
        const back = (await readBattle(await writeBattle(play, form), form)) as ScenePlay;
        expect(back.finished).toEqual(play.finished);
        expect(checksumWorld(run(back, 1200).world)).toBe(checksumWorld(run(play, 1200).world));
        expect(back.playing).toBe(play.playing);
    });

    it("is small, and as cheap to copy once read back", async () => {
        const play = at("more_raiders");
        const file = await writeBattle(play, form);
        expect(file.length).toBeLessThan(100_000);
        // What may be shared between copies still is.
        expect(sizedClone(await readBattle(file, form)).bytes).toBeLessThan(sizedClone(play).bytes * 1.05);
    });

    it("keeps what a ship was compiled from, to redesign it by", async () => {
        const play = at("more_raiders");
        const back = await readBattle(await writeBattle(play, form), form);
        const sources = play.ships.designs.map(sourceOf);
        expect(sources.map((source) => source?.name)).toContain("Heavy Raider");
        expect(back.ships.designs.map(sourceOf)).toEqual(sources);
    });

    it("gives a field added since what a new ship has, for every ship", async () => {
        const play = at("more_raiders");
        const { pushX, ...rest } = play.ships as unknown as { pushX: number[] };
        expect(pushX.length).toBeGreaterThan(3);
        Object.setPrototypeOf(rest, Object.getPrototypeOf(play.ships) as object);
        const old = { ...play, ships: rest } as unknown as ScenePlay;
        const back = (await readBattle(await writeBattle(old, before("Ships", "pushX")), form)) as ScenePlay;
        expect((back.ships as unknown as { pushX: number[] }).pushX).toEqual(pushX.map(() => 0));
    });

    it("does not give what was only absent", async () => {
        const play = at("more_raiders");
        delete (play as { down?: number }).down;
        const back = await readBattle(await writeBattle(play, form), form);
        expect("down" in back).toBe(false);
    });

    it("refuses what is not one", async () => {
        await expect(readBattle(new Uint8Array([1, 2, 3]), form)).rejects.toThrow(BattleFileError);
        const file = await writeBattle(prologue(), form);
        await expect(readBattle(file.slice(0, 5000), form)).rejects.toThrow(BattleFileError);
    });
});

/**
 * Battles kept from earlier versions (`scripts/keepBattles.ts`). One failing
 * means players' saves no longer load. Either read the old ones as they need,
 * in `scenarios/battleFile.ts`, or decide to drop them: raise its
 * `FORMAT_VERSION`, delete those kept and keep new ones.
 */
describe("a battle kept from an earlier version", () => {
    const kept = new URL("./fixtures/battles/", import.meta.url);
    for (const file of readdirSync(kept, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".battle"))) {
        it(`${file.replaceAll("\\", "/")} still plays on`, async () => {
            const play = run((await readBattle(readFileSync(new URL(file.replaceAll("\\", "/"), kept)), form)) as ScenePlay, 1800);
            const seen = new Snapshot();
            capture(seen, play.world, play.ships, play.projectiles, play.beams, play.wells);
            const player = shipIn(seen, PLAYER)!;
            expect(player.hasControl).toBe(true);
            for (const number of [player.x, player.y, player.vx, player.vy, player.angle, ...player.integrity]) {
                expect(Number.isFinite(number)).toBe(true);
            }
            expect(player.bayRobots?.some((n) => n > 0)).toBe(true);
        });
    }
});
