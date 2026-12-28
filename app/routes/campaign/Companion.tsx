import { styled } from "@linaria/react";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { Button } from "~/ui/buttons/Button";
import { useAnswerKeys, type Waits } from "./useTalk";

/** Over the whole battle while it waits for the player, so that a click anywhere will do. */
const Veil = styled.div`
    position: absolute;
    inset: 0;
    z-index: 1;
    cursor: pointer;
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

    > button {
        align-self: end;
    }

    &[data-waits="true"] {
        cursor: pointer;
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
    padding: 0;
    overflow-y: auto;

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

const LETTER_MS = 25;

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
    /** Whether there is only black to see behind it, and so room for more of what it said. */
    readonly isAlone?: boolean;
    /** What the player is waited for, if anything. */
    readonly waits?: Waits;
    /** Whether an order given to the battle behind reads the line and is given too: it may be what the line asks for. */
    readonly passes?: boolean;
    /** The player read the last line, or did something where anything will do. */
    readonly onAnswer: () => void;
}

/** What the companion says, typed as at a command prompt, over what it is asking for. */
export function Companion({ said, before: old = 0, ask, isAlone = false, waits = null, passes = false, onAnswer }: CompanionProps) {
    const length = said.reduce((sum, line) => sum + line.length, 0);
    const [letters, setLetters] = useState(() => (still() ? Infinity : said.slice(0, old).reduce((sum, line) => sum + line.length, 0)));
    const typing = letters < length;
    const words = useRef<HTMLDivElement>(null);
    // The first click on a line still being typed has it finish at once.
    const act = (): void => {
        if (typing && waits !== "anything") setLetters(length);
        else if (waits !== null) onAnswer();
    };
    useAnswerKeys(waits, act);
    // Orders are given with the right button, or a finger held.
    const press = (event: PointerEvent<HTMLDivElement>): void => {
        const isRight = event.pointerType === "mouse" && event.button === 2;
        if (passes && (isRight || (event.pointerType === "touch" && !typing))) {
            const battle = document.elementsFromPoint(event.clientX, event.clientY).find((each) => each instanceof HTMLCanvasElement);
            battle?.dispatchEvent(new window.PointerEvent("pointerdown", event.nativeEvent));
            onAnswer();
        } else if (isRight) act();
    };

    useEffect(() => {
        if (!typing) return;
        const timer = window.setInterval(() => setLetters((n) => n + 1), LETTER_MS);
        return () => window.clearInterval(timer);
    }, [typing]);
    useEffect(() => {
        words.current?.scrollTo({ top: words.current.scrollHeight });
    }, [letters, length]);

    const starts = said.reduce<number[]>((from, line) => [...from, from.at(-1)! + line.length], [0]);
    const lines = said.map((line, i) => ({ line, typed: line.slice(0, Math.max(0, letters - starts[i]!)), i }));

    return (
        <>
            {waits !== null && <Veil id="veil" onClick={act} onPointerDown={press} onContextMenu={(event) => event.preventDefault()} />}
            <Panel id="companion" data-aside={!isAlone} data-waits={waits !== null} aria-label="Companion" onClick={act}>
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
                {/* A click on it is one on the panel, as is one anywhere over the battle. */}
                {waits === "reading" && <Button id="continue">Click to continue</Button>}
            </Panel>
        </>
    );
}
