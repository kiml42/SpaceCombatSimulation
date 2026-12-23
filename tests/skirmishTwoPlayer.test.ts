import { describe, expect, it } from "vitest";
import type { Fleet } from "../sim/index.js";
import { BARE_CORE, GUNSHIP } from "../scenarios/blueprints.js";
import { chains, EMPTY_HISTORY, losingPlayer, record } from "../scenarios/history.js";
import {
    enemyTitleOf,
    goTo,
    handOver,
    inSkirmish,
    isBlind,
    roundHere,
    roundsInPlace,
    lost,
    newSkirmish,
    openingBuilt,
    canFight,
    opponentName,
    parseSkirmish,
    pick,
    playerName,
    playerTech,
    serialiseSkirmish,
    skirmishFileName,
    startingBudget,
    takeTurn,
    won,
    type Skirmish,
} from "../scenarios/skirmish.js";

const lone = (name: string, design: typeof GUNSHIP): Fleet => ({
    name,
    designs: { [design.name]: design },
    ships: [{ design: design.name, x: 0, y: 0 }],
});
const gunship = lone("Gunship", GUNSHIP);
const core = lone("Core", BARE_CORE);

const twoPlayer = (): Skirmish =>
    newSkirmish(gunship, core, 7, undefined, undefined, "Duel", ["structure", "tank", "core", "engine"], ["Ann", "Bob"]);

/** The round won and passed on, with no destinations to pick from. */
const passed = (skirmish: Skirmish): Skirmish => {
    const going = won(skirmish);
    return handOver(going.ways === undefined ? going : goTo(going, going.ways[0]!));
};

const emptyFleet = (name: string): Fleet => ({ name, designs: {}, ships: [] });

describe("a two-player skirmish", () => {
    it("fights an odd number of rounds in each place, so the pick passes between the players", () => {
        let s = newSkirmish(gunship, core, 7, undefined, undefined, "Duel", undefined, ["Ann", "Bob"], false, 3);
        const pickers: string[] = [];
        for (let round = 1; round <= 6; round++) {
            expect(s.round).toBe(round);
            const going = won(takeTurn(s));
            if (going.ways !== undefined) {
                pickers.push(playerName(going));
                s = handOver(goTo(going, going.ways[0]!));
                expect(roundHere(s)).toBe(1);
                // The player it passes to is told where the winner chose.
                expect(s.players?.chose).toBe(going.ways[0]);
            } else {
                // Fought again where it was: the same settings, on the seed won.
                s = handOver(going);
                expect(s.settings).toEqual(going.settings);
                expect(s.players?.chose).toBeUndefined();
            }
        }
        expect(pickers).toEqual(["Ann", "Bob"]);
        expect(roundsInPlace(parseSkirmish(serialiseSkirmish(s)))).toBe(3);
        expect(() => parseSkirmish({ ...serialiseSkirmish(s), players: { ...s.players, stay: 2 } })).toThrow(/odd/);
        expect(() => parseSkirmish({ ...serialiseSkirmish(s), players: { ...s.players, names: ["Ann", " ann"] } })).toThrow(/different/);
    });

    it("can start with both fleets empty: the first player builds an opening fleet, then hands it on to be beaten", () => {
        const start = newSkirmish(
            emptyFleet("Bob's fleet"),
            emptyFleet("Ann's fleet"),
            7,
            undefined,
            startingBudget(gunship),
            "Duel",
            undefined,
            ["Ann", "Bob"],
            true,
        );
        expect(start.players?.opening).toBe(true);
        // Nothing to hand on yet, and never anything to fight.
        expect(openingBuilt(start)).toBe(start);
        const built = { ...start, player: { ...gunship, name: "Ann's fleet" } };
        expect(canFight(built)).toBe(false);
        const handed = openingBuilt(built);
        // Bob builds blind: Ann's fleet is hidden from him until round 1 is fought.
        expect(handed.players).toEqual({ names: ["Ann", "Bob"], turn: 1, waiting: true, blind: true });
        expect(isBlind(handed)).toBe(true);
        expect(handed.enemy).toBe(built.player);
        expect(handed.player.ships).toEqual([]);
        // Bob's first round is the first round, on its seed.
        expect([handed.round, handed.seed]).toEqual([1, start.seed]);
        const bob = { ...takeTurn(handed), player: core };
        expect(canFight(bob)).toBe(true);
        expect(isBlind(parseSkirmish(serialiseSkirmish(bob)))).toBe(true);
        // Fought, whichever way it went, it is seen: a loss or a draw leaves Bob to answer it in the open.
        expect(isBlind(lost(bob))).toBe(false);
        expect(lost(bob).players?.turn).toBe(1);
        expect(isBlind(won(bob))).toBe(false);
    });

    it("starts with the first player's turn against the second's opening fleet", () => {
        const skirmish = twoPlayer();
        expect(skirmish.players).toEqual({ names: ["Ann", "Bob"], turn: 0, waiting: false });
        expect(playerName(skirmish)).toBe("Ann");
        expect(opponentName(skirmish)).toBe("Bob");
        expect(enemyTitleOf(skirmish, EMPTY_HISTORY)).toBe("Bob");
        // The second player has the first's kinds, and what their opening fleet is built of.
        expect(skirmish.enemyTech).toEqual(expect.arrayContaining(["structure", "tank", "engine"]));
    });

    it("passes the turn once a round is won: the sides swap, and the next round is fought on the seed won", () => {
        const skirmish = twoPlayer();
        const going = won(skirmish);
        const next = passed(skirmish);
        expect(next.players).toMatchObject({ names: ["Ann", "Bob"], turn: 1, waiting: true });
        expect(next.player).toBe(skirmish.enemy);
        expect(next.enemy).toBe(skirmish.player);
        expect(next.round).toBe(2);
        expect(next.tries).toBe(0);
        expect(next.seed).toBe(going.won);
        expect(next.won).toBeUndefined();
        expect(next.ways).toBeUndefined();
        expect(playerName(next)).toBe("Bob");
        expect(takeTurn(next).players?.waiting).toBe(false);
    });

    it("waits for where the next round is fought before passing the turn", () => {
        const going = won(twoPlayer());
        if (going.ways === undefined) return;
        expect(handOver(going)).toBe(going);
    });

    it("leaves a one-player skirmish to the evolving enemy", () => {
        const one = won(newSkirmish(gunship, core, 7));
        const ready = one.ways === undefined ? one : goTo(one, one.ways[0]!);
        expect(handOver(ready)).toBe(ready);
    });

    it("keeps each player's cards and module kinds with them as the turn passes back and forth", () => {
        let skirmish = twoPlayer();
        for (let i = 0; i < 3; i++) skirmish = lost({ ...skirmish, player: { ...skirmish.player, name: `Try ${i}` } });
        expect(skirmish.hand).toBeDefined();
        skirmish = pick(skirmish, skirmish.hand![0]!);
        const annCards = skirmish.cards;
        const annTech = playerTech(skirmish);
        const bob = takeTurn(passed(skirmish));
        expect(bob.cards ?? []).toEqual([]);
        expect(bob.enemyCards).toEqual(annCards);
        expect(bob.hand).toBeUndefined();
        expect(bob.streak).toBeUndefined();
        const ann = passed(bob);
        expect(ann.players?.turn).toBe(0);
        expect(ann.cards).toEqual(annCards);
        expect(playerTech(ann)).toEqual(annTech);
        expect(ann.round).toBe(3);
    });

    it("round-trips through its file, whose name says whose turn it is", () => {
        const next = passed(twoPlayer());
        const read = parseSkirmish(JSON.parse(JSON.stringify(serialiseSkirmish(next))));
        expect(read.players).toEqual(next.players);
        expect([read.round, read.seed, read.player.name, read.enemy.name]).toEqual([next.round, next.seed, "Gunship", "Core"]);
        expect(skirmishFileName(next)).toBe("Duel-round-2-Bob.skirmish.json");
        expect(() => parseSkirmish({ ...serialiseSkirmish(next), players: { names: ["Ann"], turn: 0, waiting: false } })).toThrow(
            /players.names/,
        );
    });

    it("files each player's ships apart", () => {
        const skirmish = twoPlayer();
        expect(inSkirmish(GUNSHIP, skirmish).category).toBe("Duel · Ann");
        expect(inSkirmish(GUNSHIP, takeTurn(passed(skirmish))).category).toBe("Duel · Bob");
    });

    it("breaks its history's runs of losses where the player losing changes", () => {
        let history = EMPTY_HISTORY;
        // Ann loses twice, wins; Bob then wins at once; Ann loses.
        const rows = [
            { winner: 1, turn: 0 },
            { winner: 1, turn: 0 },
            { winner: 0, turn: 0 },
            { winner: 0, turn: 1 },
            { winner: 1, turn: 0 },
        ] as const;
        for (const { winner, turn } of rows)
            history = record(history, { kind: "try", round: 1, seed: 1, winner, player: gunship, enemy: core, turn });
        expect(history.rows.map(losingPlayer)).toEqual([0, 0, 1, 0, 0]);
        expect(chains(history.rows).map((chain) => [chain.start, chain.end])).toEqual([
            [0, 2],
            [2, 3],
            [3, 5],
        ]);
    });
});
