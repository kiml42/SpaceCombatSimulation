import { readdirSync, readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { shipIn, type ScenePlay } from "../campaign/scene.js";
import { BattleFileError, formOf, readBattle, writeBattle, type BattleForm } from "../scenarios/battleFile.js";
import { cloneBattle, sizedClone } from "../scenarios/clone.js";
import { leap } from "../scenarios/leap.js";
import { probe } from "../scenarios/probe.js";
import type { Battle } from "../scenarios/types.js";
import { PLAYER, prologue, PROLOGUE } from "../scenarios/prologue.js";
import { blueprintOf, type Blueprint, type ShipDesign } from "../sim/blueprint.js";
import { BLUEPRINT_FORMAT_VERSION } from "../sim/blueprintFile.js";
import { checksumWorld } from "../sim/checksum.js";
import type { Robot } from "../sim/robots.js";
import { capture, Snapshot } from "../sim/snapshot.js";

const run = (play: ScenePlay, steps: number): ScenePlay => {
    for (let i = 0; i < steps; i++) play.step();
    return play;
};
const playing = prologue();
const begun: { name: string; play: ScenePlay }[] = [];
while (playing.playing < PROLOGUE.steps.length - 1) {
    const { name } = PROLOGUE.steps[playing.playing]!;
    if (begun.at(-1)?.name !== name) begun.push({ name, play: cloneBattle(playing) });
    playing.step();
}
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

    it("holds what a probe has carried off, to go on by itself without what the scene added", async () => {
        const battle = probe();
        while (battle.carried === null) battle.step();
        const stop = formOf(probe());
        const back = await readBattle(await writeBattle(battle, stop), stop);
        const [was, is] = [battle.carried, back.carried!];
        expect(is.step).toBe(back.plainStep);
        expect(back.step).not.toBe(back.plainStep);
        // Written again by itself, as the next scene starts from it.
        const alone = await readBattle(await writeBattle(was, stop), stop);
        for (const each of [was, is, alone]) for (let i = 0; i < 300; i++) each.step();
        for (const each of [is, alone]) expect(checksumWorld(each.world)).toBe(checksumWorld(was.world));
    });

    it("tells the ships of a battle saved before they knew of its probe about it", async () => {
        const battle = probe();
        const { probe: _, ...rest } = battle.ships;
        Object.setPrototypeOf(rest, Object.getPrototypeOf(battle.ships) as object);
        const old = { ...battle, ships: rest } as unknown as Battle;
        const today = formOf(probe());
        const back = await readBattle(await writeBattle(old, before("Ships", "probe")), today);
        expect(back.ships.probe).toBe(back.probe);
        expect(back.probe.comesAt).toBe(battle.probe.comesAt);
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

    /** `play` read back from a game before `type` had `key`, which `holders` finds everything that has it for. */
    const without = async (play: ScenePlay, type: string, key: string, holders: (of: ScenePlay) => object[]): Promise<ScenePlay> => {
        // From a copy with designs of its own, as those of the plays kept here are shared.
        const old = (await readBattle(await writeBattle(play, form), form)) as ScenePlay;
        for (const holder of holders(old)) delete (holder as Record<string, unknown>)[key];
        return (await readBattle(await writeBattle(old, before(type, key)), form)) as ScenePlay;
    };
    const designs = ({ ships }: ScenePlay): ShipDesign[] => ships.designs.filter((design) => design !== null);
    type Lists = Record<string, ({ length: number } | null)[]>;

    it.each(["throttles", "turretIndex", "cooldown"])("sizes %s, a list for each ship, by what the ship has", async (key) => {
        const play = at("more_raiders");
        const lengths = (from: ScenePlay): number[] => (from.ships as unknown as Lists)[key]!.map((list) => list?.length ?? -1);
        const were = lengths(play);
        expect(new Set(were).size).toBeGreaterThan(1);
        const back = await without(play, "Ships", key, ({ ships }) => [ships]);
        lengths(back).forEach((length, ship) => expect(length).toBeGreaterThanOrEqual(were[ship]!));
        expect(Number.isFinite(run(back, 600).world.bodies.x[0]!)).toBe(true);
    });

    it("gives a companion a body wherever it is, and no other robot one, from before they had them", async () => {
        const stop = formOf(leap());
        const battle = leap();
        while (battle.ships.leapers.length === 0) battle.step();
        const robot = battle.ships.leapers[0]!.robot;
        const other = { ...robot, companion: false };
        battle.ships.stranded.push({ robot: other, team: 0, home: 0 });
        for (const each of [robot, other]) delete (each as { body?: Robot["body"] }).body;
        for (const key of ["spin", "aloft", "lost", "over", "skidded"])
            delete (battle.ships.leapers[0]! as unknown as Record<string, unknown>)[key];
        const back = await readBattle(await writeBattle(battle, stop), stop);
        expect(back.ships.stranded.pop()!.robot.body).toBeNull();
        for (let i = 0; i < 60; i++) back.step();
        const { robot: flown, x, y, angle } = back.ships.leapers[0]!;
        const body = flown.body!;
        for (const at of [x, y, angle, body.x, body.y, ...body.feet]) expect(Number.isFinite(at)).toBe(true);
    });

    it("gives a design a field added since from its blueprint, and refuses one that has none", async () => {
        const layouts = (of: ScenePlay): object[] => designs(of).map((design) => design.engineLayout);
        const play = at("waking");
        const back = await without(play, "EngineLayout", "dirX", layouts);
        expect(designs(back).map((design) => design.engineLayout.dirX)).toEqual(designs(play).map((design) => design.engineLayout.dirX));
        await expect(without(at("more_raiders"), "EngineLayout", "dirX", layouts)).rejects.toThrow(BattleFileError);
    });

    it("refuses a gun's new figure for a design with no blueprint, rather than use another's", async () => {
        const mounts = (of: ScenePlay): object[] => designs(of).flatMap((design) => design.turrets.map(({ mount }) => mount));
        const type = "Design.turrets[].mount";
        await expect(without(at("more_raiders"), type, "maxAccel", mounts)).rejects.toThrow(BattleFileError);
        const play = at("waking");
        const back = await without(play, type, "maxAccel", mounts);
        expect(mounts(back)).toEqual(mounts(play));
    });

    it("gives a doctrine number added since to a ship whatever its design was built from, or refuses the battle", async () => {
        const doctrines = ({ ships }: ScenePlay): { approach: Record<string, number> }[] =>
            (ships as unknown as { doctrines: { approach: Record<string, number> }[] }).doctrines;
        const approaches = (of: ScenePlay): object[] => [
            ...doctrines(of).map(({ approach }) => approach),
            ...designs(of).flatMap((design) => (design.doctrine === undefined ? [] : [design.doctrine.approach])),
        ];
        const play = at("more_raiders");
        expect(sourceOf(play.ships.designs[PLAYER]!)).toBeUndefined();
        const back = await without(play, "Ships.doctrines[].approach", "claimSpacing", approaches);
        expect(doctrines(back).map(({ approach }) => approach["claimSpacing"])).toEqual(
            doctrines(play).map(({ approach }) => approach["claimSpacing"]),
        );
        expect(doctrines(back)[PLAYER]!.approach["claimSpacing"]).toBeGreaterThan(0);
    });

    it("refuses a list that too few ships have one of to say what it goes by", async () => {
        const old = without(at("fitting_claw"), "Robots", "building", ({ ships }) => [ships.robots]);
        await expect(old).rejects.toThrow(BattleFileError);
    });

    it("refuses one it cannot fill in, rather than let it break as it plays", async () => {
        const play = at("more_raiders");
        // As long as nothing else is.
        const odd = { ...form.kinds.get("Ships")!.all[0]!, odd: [[1], [1, 2, 3, 4, 5, 6, 7, 8, 9], []] };
        const kinds = new Map(form.kinds).set("Ships", { every: new Set([...form.kinds.get("Ships")!.every, "odd"]), all: [odd] });
        await expect(readBattle(await writeBattle(play, form), { kinds })).rejects.toThrow(BattleFileError);
    });

    it("does not give what was only absent", async () => {
        const play = at("more_raiders");
        delete (play as { down?: number }).down;
        const back = await readBattle(await writeBattle(play, form), form);
        expect("down" in back).toBe(false);
    });

    it("refuses one from before what a design's figures mean was changed", async () => {
        const text = gunzipSync(await writeBattle(prologue(), form)).toString("latin1");
        const was = `"blueprintFormat":${BLUEPRINT_FORMAT_VERSION}`;
        expect(text).toContain(was);
        const older = gzipSync(Buffer.from(text.replace(was, `"blueprintFormat":${BLUEPRINT_FORMAT_VERSION - 1}`), "latin1"));
        await expect(readBattle(older, form)).rejects.toThrow(/ships are in format/);
    });

    it("refuses what is not one", async () => {
        await expect(readBattle(new Uint8Array([1, 2, 3]), form)).rejects.toThrow(BattleFileError);
        const file = await writeBattle(prologue(), form);
        await expect(readBattle(file.slice(0, 5000), form)).rejects.toThrow(BattleFileError);
    });
});

/**
 * Battles kept from earlier versions (`scripts/keepBattles.ts`), to catch what
 * filling in cannot do (`scenarios/battleFile.ts` says what that is). One failing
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
