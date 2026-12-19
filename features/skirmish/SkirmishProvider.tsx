import { createContext, use, useEffect, useRef, useState, type ReactNode } from "react";
import { useStorage } from "~/features/storage/StorageContext";
import type { Fleet, Yard } from "~/sim/index";
import type { AnswerProgress } from "~/host/answer";
import { dropOldest, EMPTY_HISTORY, HISTORY_STORAGE_KEY, parseHistory, record, type History, type Played } from "~/scenarios/history";
import {
    enemyTech,
    handOver,
    parseSkirmish,
    roundYards,
    serialiseSkirmish,
    settingsOf,
    SKIRMISH_STORAGE_KEY,
    withLine,
    type Skirmish,
    type SkirmishSettings,
} from "~/scenarios/skirmish";
import { changesBetween, type ImpactProgress, type RoundReport } from "~/evolution/tune";
import { startSkirmishAnswer, startSkirmishMeasure, startSkirmishRank } from "./answerSearch";
import type { Fought } from "./GenerationProgress";

/** The count of matches back, stamped with when it last moved, so a search that has stalled can say so. */
function stamped(was: Fought | null, now: { readonly done: number; readonly of: number }): Fought {
    return was !== null && was.done === now.done && was.of === now.of && was.at !== undefined ? was : { ...now, at: Date.now() };
}

/** What the enemy's search has come to, as the skirmish route shows it. */
export interface Answering {
    /** The latest finished generation, or null before the first. */
    readonly latest: AnswerProgress | null;
    /** Whether the search is running. */
    readonly running: boolean;
    /** Of the generation being fought, the matches and drills back, of how many; null before the first word. */
    readonly fought: Fought | null;
    /** Why it stopped, if something it ran threw. */
    readonly error?: string;
}

/** The player's search for a better doctrine (SCS-164), as the skirmish route shows it. */
export interface Evolving {
    /** The latest finished generation, or null before the first. */
    readonly latest: AnswerProgress | null;
    readonly running: boolean;
    /** When it started, by the page's clock, ms. */
    readonly startedAt: number;
    /** Of the generation being fought, the matches and drills back, of how many. */
    readonly fought: Fought | null;
    /** How the version leading the generation being fought has done, once one has run long. */
    readonly leader: { readonly wins: number; readonly seeds: number } | null;
    /** The fleet it started from, or null with no search since the round began. */
    readonly from: Fleet | null;
    /** What it offers in place of `from`: the version that wins, or the best when stopped short. */
    readonly offer: Fleet | null;
    /** Whether the round is being fought with both, to compare. */
    readonly measuring: boolean;
    /** How the round went with `from`, then with `offer`, once fought. */
    readonly reports: readonly [RoundReport, RoundReport] | null;
    /** Which of the offer's changes matter to the round, as far as measuring them has come; null before it starts. */
    readonly impact: ImpactProgress | null;
    /** Why it stopped, if something it ran threw. */
    readonly error: string | null;
}

const NOT_EVOLVING: Evolving = {
    latest: null,
    running: false,
    startedAt: 0,
    fought: null,
    leader: null,
    from: null,
    offer: null,
    measuring: false,
    reports: null,
    impact: null,
    error: null,
};

export interface SkirmishState {
    readonly skirmish: Skirmish | null;
    readonly history: History;
    /** The history with the enemy leading a generation still being fought at its head, shown but never kept; or null. */
    readonly leading: History | null;
    readonly answering: Answering;
    /** Replace the skirmish, keeping it; null forgets it. */
    setSkirmish(next: Skirmish | null): void;
    /** Record a match played, keeping the history. */
    recordMatch(played: Played): void;
    /** Replace the history, keeping it. */
    setHistory(next: History): void;
    /** Give the skirmish up: stop the search and forget it and its history. */
    abandon(): void;
    /** Set the enemy's search going against the player's fleet, from the enemy as it stands; in a two-player skirmish, pass the turn instead. */
    answer(): void;
    /** Stop the search, if it is running. */
    stopAnswer(): void;
    readonly evolving: Evolving;
    /** Evolve the player's fleet's doctrine and load-out against the enemy as it stands, where the round allows it. */
    evolve(): void;
    /** Stop evolving, offering the best version so far. */
    stopEvolving(): void;
    /** Forget the search and what it offered. */
    dismissEvolved(): void;
    /** Hear of each generation of the search as it finishes, while subscribed. */
    subscribe(listener: (now: AnswerProgress) => void): () => void;
}

const SkirmishContext = createContext<SkirmishState | null>(null);

export function useSkirmish(): SkirmishState {
    const state = use(SkirmishContext);
    if (state === null) throw new Error("useSkirmish outside a SkirmishProvider");
    return state;
}

/**
 * The skirmish under way, its history and the enemy's search for an answer,
 * above every route: the search goes on while the player looks elsewhere, and
 * the skirmish is kept in storage as it changes, so a reload or another tab
 * picks it up.
 */
export function SkirmishProvider({ children }: { readonly children: ReactNode }) {
    const storage = useStorage();
    const [history, setHistoryState] = useState<History>(() => {
        try {
            const kept = storage.getItem(HISTORY_STORAGE_KEY);
            return kept === null ? EMPTY_HISTORY : parseHistory(JSON.parse(kept));
        } catch {
            return EMPTY_HISTORY;
        }
    });
    const [skirmish, setSkirmishState] = useState<Skirmish | null>(() => {
        try {
            const kept = storage.getItem(SKIRMISH_STORAGE_KEY);
            return kept === null ? null : withLine(parseSkirmish(JSON.parse(kept)), history);
        } catch {
            // Unreadable: start a new one.
            return null;
        }
    });
    const [leading, setLeading] = useState<History | null>(null);
    const [answering, setAnswering] = useState<Answering>({ latest: null, running: false, fought: null });
    // The search's callbacks outlive a render, so they read these rather than the state they were started under.
    const now = useRef({ skirmish, history });
    const stop = useRef<(() => void) | null>(null);
    const listeners = useRef(new Set<(now: AnswerProgress) => void>());
    const [evolving, setEvolving] = useState<Evolving>(NOT_EVOLVING);
    const stopEvolve = useRef<(() => void) | null>(null);
    const stopMeasure = useRef<(() => void) | null>(null);
    /** What the doctrine search's round is fought under, kept from when it started for measuring what it offers. */
    const evolvedRound = useRef<{ enemy: Fleet; seed: number; settings: SkirmishSettings; yards: readonly [Yard, Yard] } | null>(null);

    const setSkirmish = (given: Skirmish | null): void => {
        // A skirmish begun before lines had names keeps the one first drawn for it, so it stays the same each round.
        const next = given === null ? null : withLine(given, now.current.history);
        now.current.skirmish = next;
        setSkirmishState(next);
        try {
            if (next === null) storage.removeItem(SKIRMISH_STORAGE_KEY);
            else storage.setItem(SKIRMISH_STORAGE_KEY, JSON.stringify(serialiseSkirmish(next)));
        } catch {
            // Storage full or refused: the skirmish lasts as long as the page.
        }
    };
    /** Kept in storage, letting go of the oldest runs' fleets until it fits. */
    const setHistory = (next: History): void => {
        let kept = next;
        for (;;) {
            try {
                storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(kept));
                break;
            } catch {
                const smaller = dropOldest(kept);
                if (smaller === null) break;
                kept = smaller;
            }
        }
        now.current.history = kept;
        setHistoryState(kept);
        setLeading(null);
    };
    const recordMatch = (played: Played): void => setHistory(record(now.current.history, played));

    const stopAnswer = (): void => {
        stop.current?.();
        stop.current = null;
        setAnswering((was) => ({ ...was, running: false }));
    };

    const progressed = (progress: AnswerProgress): void => {
        if (progress.partial === true || progress.leading)
            setAnswering((was) => ({ ...was, fought: stamped(was.fought, progress.fought) }));
        if (progress.partial === true) return;
        const current = now.current.skirmish;
        if (current === null) return;
        const row: Played = {
            kind: "search",
            round: current.round,
            seed: current.won!,
            winner: progress.onRound ? 1 : 0,
            player: current.player,
            enemy: progress.best,
            generation: progress.generation,
        };
        if (progress.leading) {
            // At the head of the timeline until the generation is done, and never kept.
            setLeading(record(now.current.history, row));
            return;
        }
        // A card the enemy drew since, shown on the generation's row.
        const held = current.enemyCards ?? [];
        const drawn = progress.cards.length > held.length ? progress.cards[progress.cards.length - 1] : undefined;
        // Kept as it goes, so a reload carries on from the best so far, with the cards drawn.
        setSkirmish({ ...current, enemy: progress.found ?? progress.best, enemyCards: progress.cards });
        if (progress.found !== null) {
            stop.current?.();
            stop.current = null;
            recordMatch({
                kind: "answer",
                round: current.round,
                seed: current.won!,
                winner: 1,
                player: current.player,
                enemy: progress.found,
            });
        } else recordMatch(drawn === undefined ? row : { ...row, card: drawn });
        setAnswering((was) => ({ latest: progress, running: progress.found === null, fought: stamped(was.fought, progress.fought) }));
        for (const listener of listeners.current) listener(progress);
    };

    const endEvolving = (): void => {
        stopEvolve.current?.();
        stopEvolve.current = null;
    };
    const dismissEvolved = (): void => {
        endEvolving();
        stopMeasure.current?.();
        stopMeasure.current = null;
        setEvolving(NOT_EVOLVING);
    };
    /** The search over with `offer` in place of `from`: fight the round with each, to say what it changed, if it changed anything. */
    const offered = (from: Fleet, offer: Fleet | null, latest: AnswerProgress | null): void => {
        const round = evolvedRound.current;
        const keys = offer === null ? [] : changesBetween(from, offer).map((change) => change.key);
        const measure = offer !== null && round !== null && keys.length > 0;
        setEvolving({ ...NOT_EVOLVING, latest, from, offer, measuring: measure });
        if (!measure) return;
        const mine = (was: Evolving): boolean => was.from === from && was.offer === offer;
        const failedWith = (why: string): void => {
            stopMeasure.current = null;
            setEvolving((was) => (mine(was) ? { ...was, measuring: false, error: why } : was));
        };
        stopMeasure.current?.();
        stopMeasure.current = startSkirmishMeasure(
            { player: from, offer, ...round },
            (reports) => {
                // Started as soon as the comparison is in, so the summary says so before the first round back.
                setEvolving((was) =>
                    mine(was)
                        ? { ...was, measuring: false, reports, impact: { rounds: 0, left: 1, impacts: [], none: [], done: false } }
                        : was,
                );
                // Then which of the changes made the difference, a round at a time.
                stopMeasure.current = startSkirmishRank(
                    { player: from, offer, ...round, keys, withFrom: reports[0], withOffer: reports[1] },
                    (impact) => {
                        if (impact.done) stopMeasure.current = null;
                        setEvolving((was) => (mine(was) ? { ...was, impact } : was));
                    },
                    failedWith,
                );
            },
            failedWith,
        );
    };
    const stopEvolving = (): void => {
        endEvolving();
        // Stopped before a generation finished, it offers the fleet it started from, which changes nothing.
        if (evolving.from !== null) offered(evolving.from, evolving.offer ?? evolving.latest?.best ?? evolving.from, evolving.latest);
    };
    const evolve = (): void => {
        const current = now.current.skirmish;
        if (current === null || current.canEvolve !== true || current.won !== undefined) return;
        dismissEvolved();
        const from = current.player;
        setEvolving({ ...NOT_EVOLVING, running: true, startedAt: Date.now(), from });
        const yards = roundYards(current);
        const [, enemyYard] = yards;
        evolvedRound.current = { enemy: current.enemy, seed: current.seed, settings: settingsOf(current), yards };
        stopEvolve.current = startSkirmishAnswer(
            {
                player: from,
                enemy: current.enemy,
                won: current.seed,
                seed: current.seed,
                settings: settingsOf(current),
                budget: current.budget,
                cards: current.cards ?? [],
                tune: true,
                enemyYard,
            },
            (progress) => {
                if (progress.found !== null) {
                    endEvolving();
                    offered(from, progress.found, progress);
                    return;
                }
                setEvolving((was) => {
                    if (was.from !== from) return was;
                    if (progress.partial === true) return { ...was, fought: stamped(was.fought, progress.fought) };
                    if (progress.leading)
                        return {
                            ...was,
                            fought: stamped(was.fought, progress.fought),
                            leader: { wins: progress.wins, seeds: progress.seeds },
                        };
                    return { ...was, latest: progress, fought: stamped(was.fought, progress.fought), leader: null };
                });
            },
            (why) => {
                endEvolving();
                setEvolving((was) => (was.from !== from ? was : { ...was, running: false, error: why }));
            },
        );
    };

    const abandon = (): void => {
        dismissEvolved();
        stopAnswer();
        setSkirmish(null);
        setHistory(EMPTY_HISTORY);
    };

    const answer = (): void => {
        const current = now.current.skirmish;
        // Waits for the player to pick where the next round is fought.
        if (current === null || current.won === undefined || current.ways !== undefined) return;
        // The round is won: a better doctrine for it is no use now.
        dismissEvolved();
        stop.current?.();
        // Two players: the other answers, not a search.
        if (current.players !== undefined) {
            stop.current = null;
            setSkirmish(handOver(current));
            return;
        }
        setAnswering({ latest: null, running: true, fought: null });
        stop.current = startSkirmishAnswer(
            {
                player: current.player,
                enemy: current.enemy,
                won: current.won,
                seed: (current.won ^ current.round) >>> 0,
                settings: settingsOf(current),
                budget: current.budget,
                cards: current.enemyCards ?? [],
                playerYard: roundYards(current)[0],
                tech: enemyTech(current),
            },
            progressed,
            (why) => {
                stop.current = null;
                setAnswering((was) => ({ ...was, running: false, error: why }));
            },
        );
    };

    // Left while the enemy was answering, or opened on one that was: carry on from the best so far.
    const resume = useRef(answer);
    useEffect(() => {
        if (now.current.skirmish?.won !== undefined) resume.current();
        return () => {
            stop.current?.();
            stop.current = null;
            stopEvolve.current?.();
            stopEvolve.current = null;
            stopMeasure.current?.();
            stopMeasure.current = null;
        };
    }, []);

    const state: SkirmishState = {
        skirmish,
        history,
        leading,
        answering,
        setSkirmish,
        recordMatch,
        setHistory,
        abandon,
        answer,
        stopAnswer,
        evolving,
        evolve,
        stopEvolving,
        dismissEvolved,
        subscribe: (listener) => {
            listeners.current.add(listener);
            return () => listeners.current.delete(listener);
        },
    };
    return <SkirmishContext value={state}>{children}</SkirmishContext>;
}
