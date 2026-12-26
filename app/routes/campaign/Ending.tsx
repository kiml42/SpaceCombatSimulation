import { styled } from "@linaria/react";
import type { ReactNode } from "react";
import { Button } from "~/ui/buttons/Button";

const Card = styled.section`
    position: absolute;
    top: 50%;
    left: 50%;
    width: min(26rem, calc(100% - 2rem));
    padding: 1rem 1.2rem;
    transform: translate(-50%, -50%);
    border: 1px solid var(--colour-control-border);
    border-radius: 6px;
    background: var(--colour-background);

    h2 {
        margin: 0 0 0.6rem;
        color: var(--colour-heading);
        font-size: 1rem;
    }

    p {
        margin: 0 0 1rem;
    }

    > div:last-child {
        display: flex;
        margin-top: 1rem;
        gap: 0.5rem;
        justify-content: flex-end;
    }
`;

/** How the scene ended: played as far as it goes, or lost with the player's core, companion or ship. */
export type Ended = "over" | "core" | "companion" | "ship";

const WORDS: Readonly<Record<Ended, { readonly title: string; readonly text: string }>> = {
    // Until there is an FTL probe to leave by (SCS-426).
    over: {
        title: "That's as far as it goes, for now",
        text: "The gunship was always going to win. The way out, and what comes after it, isn't built yet.",
    },
    core: { title: "Your core is gone", text: "There is nothing left for the companion to rebuild." },
    companion: { title: "Your companion is gone", text: "Nobody is left to build or mend anything, and there isn't another one." },
    ship: {
        title: "Your ship is beaten",
        text: "It's out of control, and the companion can't get it going again with the enemy still about.",
    },
};

export interface EndingProps {
    readonly ended: Ended;
    readonly onAgain: () => void;
    readonly onLeave: () => void;
    /** What else there is to do about it. */
    readonly children?: ReactNode;
}

/** Said over the battle once the scene has ended, with where to go from there. */
export function Ending({ ended, onAgain, onLeave, children }: EndingProps) {
    const { title, text } = WORDS[ended];
    return (
        <Card id="ending" aria-labelledby="endingTitle">
            <h2 id="endingTitle">{title}</h2>
            <p>{text}</p>
            {children}
            <div>
                <Button onClick={onLeave}>Main menu</Button>
                <Button onClick={onAgain}>Start again</Button>
            </div>
        </Card>
    );
}
