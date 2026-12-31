import { styled } from "@linaria/react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { Button } from "~/ui/buttons/Button";
import { LETTER_MS, useAnswerKeys, type Waits } from "./useTalk";

/** Over the whole battle while the player may do anything at all, so that a click anywhere will do. */
const Veil = styled.div`
    position: absolute;
    inset: 0;
    z-index: 1;
    cursor: pointer;
    touch-action: none;
`;

const Panel = styled.section`
    position: absolute;
    z-index: 1;
    top: 0.6rem;
    left: calc(var(--strips-left, 0px) + 0.6rem);
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    width: min(30rem, calc(100% - var(--strips-left, 0px) - 1.2rem));
    max-height: 60%;
    padding: 0.7rem 0.9rem;
    border: 1px solid var(--colour-border);
    border-radius: 6px;
    background: #0b0f16d9;
    touch-action: none;

    > button {
        align-self: end;
    }

    /* Once there is something to look at, only the last of what it said, clear of the ship in the middle. */
    &[data-aside="true"] {
        width: min(24rem, calc(100% - var(--strips-left, 0px) - 1.2rem));
        max-height: min(13rem, 35%);
    }
`;

const Words = styled.div`
    flex: 1;
    min-height: 0;
    margin: 0;

    /* Some browsers lay the scrollbar over the text rather than beside it. */
    padding: 0 0.9rem 0 0;
    overflow-y: auto;
    scrollbar-width: thin;

    /* Kept for it, so that the lines do not wrap afresh as it comes. */
    scrollbar-gutter: stable;
    overscroll-behavior: contain;
    touch-action: pan-y;

    p {
        margin: 0 0 0.35rem;
        color: var(--colour-ok);
        overflow-wrap: anywhere;
    }

    p::before {
        content: "> ";
    }
`;

/** For screen readers, which get each line whole rather than letter by letter. */
const Whole = styled.span`
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
`;

const Ask = styled.p`
    margin: 0;
    padding-top: 0.5rem;
    border-top: 1px solid var(--colour-border);
    color: var(--colour-heading);
`;

/** The most lines kept on show, as it may go on trying for an answer for as long as the page is left. */
const MOST_LINES = 60;

const still = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface CompanionProps {
    /** All it has said, oldest first: what is added is typed out after the rest. */
    readonly said: readonly string[];
    /** How many of those lines were said before now, and so not typed out. */
    readonly before?: number;
    /** What the player is being asked to do. */
    readonly ask?: string | undefined;
    /** Whether there will be only black to see behind it for a while, and so room for more of what it said. */
    readonly isAlone?: boolean;
    /** What the player is waited for, if anything. */
    readonly waits?: Waits;
    /** The player read the last line, or did something where anything will do, with only `typed` letters of that line out if it was still being typed. */
    readonly onAnswer: (typed?: number) => void;
    /** The player set the battle going from Space, where it is held for the reading. */
    readonly onPlay?: (() => void) | undefined;
}

/** Keep the wheel from scrolling the page from `words` and the panel they are on. */
function useWheelKept(words: RefObject<HTMLElement | null>): void {
    useEffect(() => {
        const text = words.current;
        const panel = text?.parentElement;
        const wheel = (event: WheelEvent): void => {
            const isLong = text!.scrollHeight > text!.clientHeight;
            if (!isLong || !text!.contains(event.target as Node)) event.preventDefault();
        };
        panel?.addEventListener("wheel", wheel, { passive: false });
        return () => panel?.removeEventListener("wheel", wheel);
    }, [words]);
}

/** What the companion says, typed as at a command prompt, over what it is asking for. */
export function Companion({ said, before: old = 0, ask, isAlone = false, waits = null, onAnswer, onPlay }: CompanionProps) {
    const length = said.reduce((sum, line) => sum + line.length, 0);
    const [letters, setLetters] = useState(() => (still() ? Infinity : said.slice(0, old).reduce((sum, line) => sum + line.length, 0)));
    const typing = letters < length;
    const words = useRef<HTMLDivElement>(null);
    useWheelKept(words);
    // The first click on a line still being typed has it finish at once.
    const act = (): void => {
        if (typing && waits === "anything") onAnswer(Math.max(0, letters - (length - said.at(-1)!.length)));
        else if (typing) setLetters(length);
        else if (waits !== null) onAnswer();
    };
    useAnswerKeys(waits, act, onPlay ?? null);
    useEffect(() => {
        if (!typing) return;
        const timer = window.setInterval(() => setLetters((n) => n + 1), LETTER_MS);
        return () => window.clearInterval(timer);
    }, [typing]);
    useEffect(() => {
        words.current?.scrollTo({ top: words.current.scrollHeight });
    }, [letters, length, isAlone, waits]);

    const starts = said.reduce<number[]>((from, line) => [...from, from.at(-1)! + line.length], [0]);
    const lines = said.map((line, i) => ({ line, typed: line.slice(0, Math.max(0, letters - starts[i]!)), i }));

    return (
        <>
            {waits === "anything" && <Veil id="veil" onClick={act} onContextMenu={(event) => event.preventDefault()} />}
            <Panel id="companion" data-aside={!isAlone} aria-label="Companion" onClick={waits === "anything" ? act : undefined}>
                <Words ref={words} role="log" aria-label="What the companion says" tabIndex={0}>
                    {lines.slice(-MOST_LINES).map(({ line, typed, i }) =>
                        typed === "" ? null : (
                            <p key={i}>
                                <Whole>{line}</Whole>
                                <span aria-hidden="true">{typed}</span>
                            </p>
                        ),
                    )}
                </Words>
                {ask !== undefined && <Ask id="ask">{ask}</Ask>}
                {waits === "reading" && (
                    <Button id="continue" onClick={act}>
                        Continue
                    </Button>
                )}
            </Panel>
        </>
    );
}
