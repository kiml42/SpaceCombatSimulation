import { styled } from "@linaria/react";
import { type PointerEvent, type RefObject, useEffect, useRef, useState } from "react";
import { Button } from "~/ui/buttons/Button";
import { LETTER_MS, useAnswerKeys, type Waits } from "./useTalk";

/** Over the whole battle while it waits for the player, so that a click anywhere will do. */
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
    /** Whether there is nothing to be seen behind it now. */
    readonly isBlank?: boolean;
    /** What the player is waited for, if anything. */
    readonly waits?: Waits;
    /** Whether an order given to the battle behind, or its Redesign button, reads the line and is acted on too: it may be what the line asks for. */
    readonly passes?: boolean;
    /** The player read the last line, or did something where anything will do. */
    readonly onAnswer: () => void;
}

/** How far a press moves before it is a drag of the view and no click, as the battle has it, CSS pixels. */
const dragsAt = (press: { pointerType: string }): number => (press.pointerType === "touch" ? 10 : 4);

const battleUnder = ({ clientX, clientY }: { clientX: number; clientY: number }): Element | undefined =>
    document.elementsFromPoint(clientX, clientY).find((each) => each instanceof HTMLCanvasElement);

/** The button to redesign the ship, where that is what was clicked through the veil: it may be what the line asks for. */
const redesignUnder = ({ clientX, clientY }: { clientX: number; clientY: number }): HTMLElement | null =>
    document
        .elementsFromPoint(clientX, clientY)
        .map((each) => each.closest<HTMLElement>("#redesign:not(:disabled)"))
        .find((each) => each !== null) ?? null;

/** Presses on the veil that turn out to be a drag or a pinch, given to the battle behind to pan and zoom by. */
function useDragsBehind() {
    const pressed = useRef<globalThis.PointerEvent[]>([]);
    const isDrag = useRef(false);
    const give = (): void => {
        isDrag.current = true;
        // The battle takes each pointer from its press on, so these are the last of them here.
        for (const press of pressed.current.splice(0)) battleUnder(press)?.dispatchEvent(new window.PointerEvent("pointerdown", press));
    };
    return {
        /** Whether the click just made ended a drag. */
        isDrag: () => isDrag.current,
        down({ nativeEvent }: PointerEvent): void {
            if (nativeEvent.isPrimary) {
                pressed.current = [];
                isDrag.current = false;
            }
            pressed.current.push(nativeEvent);
            if (!nativeEvent.isPrimary) give();
        },
        move({ pointerId, clientX, clientY }: PointerEvent): void {
            const press = pressed.current.find((each) => each.pointerId === pointerId);
            if (press !== undefined && Math.hypot(clientX - press.clientX, clientY - press.clientY) > dragsAt(press)) give();
        },
        up(): void {
            pressed.current = [];
        },
    };
}

/** Have the wheel zoom the battle behind `veil`, and never scroll the page from it or from `words`. */
function useWheelBehind(
    veil: RefObject<HTMLElement | null>,
    words: RefObject<HTMLElement | null>,
    isVeiled: boolean,
    zooms: boolean,
): void {
    useEffect(() => {
        const over = veil.current;
        const wheel = (event: WheelEvent): void => {
            event.preventDefault();
            if (zooms) battleUnder(event)?.dispatchEvent(new WheelEvent("wheel", event));
        };
        over?.addEventListener("wheel", wheel, { passive: false });
        return () => over?.removeEventListener("wheel", wheel);
    }, [veil, isVeiled, zooms]);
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
export function Companion({
    said,
    before: old = 0,
    ask,
    isAlone = false,
    isBlank = isAlone,
    waits = null,
    passes = false,
    onAnswer,
}: CompanionProps) {
    const length = said.reduce((sum, line) => sum + line.length, 0);
    const [letters, setLetters] = useState(() => (still() ? Infinity : said.slice(0, old).reduce((sum, line) => sum + line.length, 0)));
    const typing = letters < length;
    const words = useRef<HTMLDivElement>(null);
    const veil = useRef<HTMLDivElement>(null);
    // There is nothing to see zoom while it is dark.
    useWheelBehind(veil, words, waits !== null, !isBlank);
    const drags = useDragsBehind();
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
            battleUnder(event)?.dispatchEvent(new window.PointerEvent("pointerdown", event.nativeEvent));
            onAnswer();
        } else if (isRight) act();
        else if (!isBlank) drags.down(event);
    };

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
            {waits !== null && (
                <Veil
                    id="veil"
                    ref={veil}
                    onClick={(event) => {
                        if (drags.isDrag()) return;
                        const redesign = passes ? redesignUnder(event) : null;
                        if (redesign === null) act();
                        else redesign.click();
                    }}
                    onPointerDown={press}
                    onPointerMove={drags.move}
                    onPointerUp={drags.up}
                    onPointerCancel={drags.up}
                    onContextMenu={(event) => event.preventDefault()}
                />
            )}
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
