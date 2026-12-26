import { styled } from "@linaria/react";
import { useEffect, useRef, useState } from "react";
import { Button } from "~/ui/buttons/Button";

const Panel = styled.section`
    position: absolute;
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
        align-self: start;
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

const still = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface CompanionProps {
    /** All it has said, oldest first: what is added is typed out after the rest. */
    readonly said: readonly string[];
    /** How many of those lines were said before now, and so not typed out. */
    readonly before?: number;
    /** What the player is being asked to do. */
    readonly ask?: string | undefined;
    /** What the player can answer once it has finished typing, where it waits for one. */
    readonly answer?: string | undefined;
    readonly onAnswer: () => void;
}

/** What the companion says, typed as at a command prompt, over what it is asking for. A click has it finish at once. */
export function Companion({ said, before: old = 0, ask, answer, onAnswer }: CompanionProps) {
    const length = said.reduce((sum, line) => sum + line.length, 0);
    const [letters, setLetters] = useState(() => (still() ? Infinity : said.slice(0, old).reduce((sum, line) => sum + line.length, 0)));
    const typing = letters < length;
    const words = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!typing) return;
        const timer = window.setInterval(() => setLetters((n) => n + 1), LETTER_MS);
        return () => window.clearInterval(timer);
    }, [typing]);
    useEffect(() => {
        words.current?.scrollTo({ top: words.current.scrollHeight });
    }, [letters, length]);

    const lines = said.map((line, i) => {
        const before = said.slice(0, i).reduce((sum, each) => sum + each.length, 0);
        return { line, typed: line.slice(0, Math.max(0, letters - before)) };
    });

    return (
        <Panel id="companion" data-aside={answer === undefined} aria-label="Companion" onClick={() => typing && setLetters(length)}>
            <Words ref={words} role="log" aria-label="What the companion says" tabIndex={0}>
                {lines.map(({ line, typed }, i) =>
                    typed === "" ? null : (
                        <p key={i}>
                            <Whole>{line}</Whole>
                            <span aria-hidden="true">{typed}</span>
                        </p>
                    ),
                )}
            </Words>
            {ask !== undefined && <Ask id="ask">{ask}</Ask>}
            {answer !== undefined && !typing && (
                <Button id="answer" variant="primary" autoFocus onClick={onAnswer}>
                    {answer}
                </Button>
            )}
        </Panel>
    );
}
