import { useEffect, useEffectEvent, useState } from "react";
import type { ScenePlay } from "~/campaign/scene";
import { modalOpen } from "~/host/modal";
import type { BattleView } from "~/host/battleView";
import { PROLOGUE } from "~/scenarios/prologue";
import type { Battle } from "~/scenarios/types";

const { steps } = PROLOGUE;

/** How often a waiting step tries again, ms. */
const TRY_EVERY = 3000;
/** How long each letter of what the companion says takes to type, ms. */
export const LETTER_MS = 25;
/** The first try is cut off, so the player is not listened to until the next is typed out and there has been this long to read it, ms. */
const READ_MS = 500;
/** Tries before the player is told how to answer. */
const TRIES_ALONE = 4;

/** The steps from `from` up to `to`, by number, that the story did not leave out. */
const taken = (from: number, to: number, skipped: readonly number[]): number[] =>
    steps.map((_, i) => i).filter((i) => i >= from && i < to && !skipped.includes(i));
const wordsOf = (those: readonly number[]): string[] => those.flatMap((i) => steps[i]!.says ?? []);

interface Talk {
    readonly step: number;
    /** Its last remark, which stands while it has nothing to say, so it is not made again after a pause. */
    readonly remark: string;
    readonly said: readonly string[];
    /** How many lines of `said` have been read: the next is on show, and the rest are still to come. */
    readonly read: number;
    /** The steps whose words have been read through: a scene wound back does not wait over them again. */
    readonly heard: readonly number[];
    /** How many lines there were before now. */
    readonly before: number;
    /** What it last called out for, until that is over. */
    readonly call: readonly string[] | null;
    /** What it had learnt by when it was last looked at; null before the first look. */
    readonly news: readonly string[] | null;
    /** How many times this step has tried for an answer (`SceneStep.repeats`). */
    readonly tries: number;
    /** Whether one of those has been there to read whole, and whether the player tried to answer before that. */
    readonly isWhole: boolean;
    readonly isStirred: boolean;
    readonly wound: number;
}

/** What the battle is held for: a line to be read, or the player to do anything at all. */
export type Waits = "reading" | "anything" | null;

export interface Talking {
    /** The lines on show so far, oldest first. */
    readonly said: readonly string[];
    readonly before: number;
    /** Goes up each time the scene is wound back. */
    readonly wound: number;
    readonly waits: Waits;
    /** Whether the battle is held for that. */
    readonly isHeld: boolean;
    /** Whether the line to be read is the last before the battle goes on. */
    readonly isLast: boolean;
    /** Whether the player has been left long enough to need telling how to answer. */
    readonly isStuck: boolean;
    /** Read on, or answer. */
    readonly answer: () => void;
    /** Let a held battle go on, whatever is still to be read all put up at once. */
    readonly play: () => void;
    /** Told of each step of the battle, to hold it as the companion starts to speak. */
    readonly stepped: (battle: Battle) => void;
}

/** Keys that are a player doing something, rather than ones for the browser, the menu or getting about the page. */
const isAnswer = ({ key }: KeyboardEvent): boolean => key.length === 1 || key === "Enter" || key.startsWith("Arrow");
const CONTROLS = "a, button:not(#continue), input, select, textarea, summary";

/**
 * What the companion says as the scene is played: each step's words a line at
 * a time, the battle held until they are read, and its remarks between, which
 * hold nothing up. `first` is the step the scene is opened at, its words read
 * already where `isRead`.
 */
export function useTalk(
    view: BattleView | null,
    running: boolean,
    at: {
        readonly step: number;
        /** The steps before it that the story left out. */
        readonly skipped: readonly number[];
        readonly remark: string;
        readonly hints: readonly string[];
        readonly call: readonly string[] | null;
        /** All it has had to tell of what it has learnt, oldest first; null before that is known. */
        readonly news: readonly string[] | null;
        readonly isOver: boolean;
    },
    first: number,
    isRead: boolean,
): Talking {
    const [talk, setTalk] = useState<Talk>(() => {
        const said = wordsOf(taken(0, first + 1, at.skipped));
        const before = wordsOf(taken(0, first, at.skipped)).length;
        return {
            step: first,
            remark: "",
            said,
            read: isRead ? said.length : before,
            heard: taken(0, isRead ? first + 1 : first, at.skipped),
            before,
            call: null,
            tries: 0,
            isWhole: false,
            isStirred: false,
            wound: 0,
            news: null,
        };
    });
    const isReading = !at.isOver && talk.read < talk.said.length;
    if (at.step < talk.step) {
        // Wound back, it has said only what it had by then.
        const said = wordsOf(taken(0, at.step + 1, at.skipped));
        const isNew = !talk.heard.includes(at.step);
        const before = wordsOf(taken(0, at.step, at.skipped)).length;
        setTalk({
            ...talk,
            step: at.step,
            remark: "",
            said,
            read: isNew ? before : said.length,
            before,
            call: null,
            tries: 0,
            isWhole: false,
            isStirred: false,
            wound: talk.wound + 1,
            news: at.news,
        });
    } else if (at.step !== talk.step) {
        const reached = taken(talk.step + 1, at.step + 1, at.skipped);
        const fresh = reached.findIndex((i) => !talk.heard.includes(i));
        const old = wordsOf(fresh < 0 ? reached : reached.slice(0, fresh)).length;
        const said = [...talk.said, ...wordsOf(reached)];
        setTalk({ ...talk, step: at.step, remark: "", said, read: isReading ? talk.read : talk.said.length + old, tries: 0 });
    } else if (at.remark !== "" && at.remark !== talk.remark && !isReading) {
        setTalk({ ...talk, remark: at.remark, said: [...talk.said, at.remark], read: talk.said.length + 1 });
    } else if (at.remark === "" && talk.remark !== "" && steps[at.step]?.remarksAgain === true) {
        setTalk({ ...talk, remark: "" });
    }

    const hint = at.hints.find((line) => !talk.said.includes(line));
    // By what they say: the page makes its lists afresh each time it draws.
    if (at.step === talk.step && JSON.stringify(at.call) !== JSON.stringify(talk.call)) {
        setTalk({ ...talk, call: at.call, said: [...talk.said, ...(at.call ?? [])] });
    } else if (at.step === talk.step && hint !== undefined && !isReading) {
        setTalk({ ...talk, said: [...talk.said, hint], read: talk.said.length + 1 });
    }

    if (at.step === talk.step && at.news !== null && !isReading && JSON.stringify(at.news) !== JSON.stringify(talk.news)) {
        // What it had learnt already, as a save is opened, is no news.
        const known = talk.news ?? at.news;
        const lines = at.news.filter((line) => !known.includes(line));
        setTalk({ ...talk, news: at.news, said: [...talk.said, ...lines], read: talk.said.length + lines.length });
    }

    const repeats = at.isOver ? undefined : steps[at.step]?.repeats;
    const isWaiting = repeats !== undefined && !isReading;
    // The first is there at once, not typed out.
    if (isWaiting && talk.tries === 0 && at.step === talk.step)
        setTalk({ ...talk, said: [...talk.said, repeats(0)], read: talk.read + 1, before: talk.said.length + 1, tries: 1 });
    const tryAgain = useEffectEvent(() => {
        const line = repeats?.(talk.tries);
        if (line !== undefined) setTalk((now) => ({ ...now, said: [...now.said, line], read: now.read + 1, tries: now.tries + 1 }));
    });
    useEffect(() => {
        if (!isWaiting || !running) return;
        const timer = window.setInterval(tryAgain, TRY_EVERY);
        return () => window.clearInterval(timer);
    }, [isWaiting, running]);

    const readOn = (): void => {
        view?.issue({ kind: "readOn" });
        view?.setRunning(true);
    };
    const isTyping = isWaiting && talk.tries >= 2 && !talk.isWhole;
    const heardWhole = useEffectEvent(() => {
        setTalk((now) => ({ ...now, isWhole: true }));
    });
    // Whichever of the two comes last, and however close together.
    const isAnswered = isWaiting && talk.isWhole && talk.isStirred;
    const onAnswered = useEffectEvent(readOn);
    useEffect(() => {
        if (isAnswered) onAnswered();
    }, [isAnswered]);
    const lineTakes = isTyping ? (repeats?.(1) ?? "").length * LETTER_MS + READ_MS : 0;
    useEffect(() => {
        if (!isTyping) return;
        const timer = window.setTimeout(heardWhole, lineTakes);
        return () => window.clearTimeout(timer);
    }, [isTyping, lineTakes]);

    // Wherever it was set going from, a battle held for the reading stays held.
    const runsOn = steps[talk.step]?.runsOn === true;
    const isHeld = isReading && (!runsOn || talk.call !== null);
    useEffect(() => {
        if (isHeld && running) view?.setRunning(false);
    }, [view, isHeld, running]);

    const readTo = (read: number): void => {
        const isDone = read >= talk.said.length;
        setTalk({ ...talk, read, heard: isDone ? [...new Set([...talk.heard, ...taken(0, talk.step + 1, at.skipped)])] : talk.heard });
        if (isDone && runsOn) readOn();
        else if (isDone) view?.setRunning(true);
    };
    const waits: Waits = isReading ? "reading" : isWaiting ? "anything" : null;
    const answer = (): void => {
        if (waits === "anything") {
            setTalk((now) => ({ ...now, isStirred: true }));
            // The next try only comes while the battle runs.
            view?.setRunning(true);
        } else if (waits === "reading") readTo(talk.read + 1);
    };

    const stepped = (battle: Battle): void => {
        const play = battle as ScenePlay;
        const step = steps[play.playing];
        const begun = play.finished.at(-1) === play.ran;
        if (begun && play.lost === null && !talk.heard.includes(play.playing) && step?.says !== undefined && step.runsOn !== true)
            view?.setRunning(false);
    };

    return {
        said: isReading ? talk.said.slice(0, talk.read + 1) : talk.said,
        before: talk.before,
        wound: talk.wound,
        waits,
        isHeld,
        isLast: isReading && talk.read === talk.said.length - 1,
        isStuck: isWaiting && talk.tries > TRIES_ALONE,
        answer,
        play: () => readTo(talk.said.length),
        stepped,
    };
}

/**
 * Call `answer` for a key pressed anywhere while the companion `waits`, ahead of the battle's own keys: Enter for a
 * line to be read, and Space, as ever, for `play` where the battle is held for it.
 */
export function useAnswerKeys(waits: Waits, answer: () => void, play: (() => void) | null): void {
    const onKey = useEffectEvent((event: KeyboardEvent) => {
        if (modalOpen() || event.ctrlKey || event.metaKey || event.altKey) return;
        const plays = waits === "reading" && event.key === " " && play !== null;
        if (!plays && (waits === "reading" ? event.key !== "Enter" : !isAnswer(event))) return;
        if (event.target instanceof Element && event.target.closest(CONTROLS) !== null) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        // Held down, it would read on through everything there is.
        if (event.repeat) return;
        if (plays) play();
        else answer();
    });
    useEffect(() => {
        if (waits === null) return;
        const listener = (event: KeyboardEvent): void => onKey(event);
        window.addEventListener("keydown", listener, { capture: true });
        return () => window.removeEventListener("keydown", listener, { capture: true });
    }, [waits]);
}
