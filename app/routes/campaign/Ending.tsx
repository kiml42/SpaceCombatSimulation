import { Button } from "~/ui/buttons/Button";
import { Card } from "./Card";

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
}

/** Said over the battle once the scene has ended, with where to go from there. */
export function Ending({ ended, onAgain, onLeave }: EndingProps) {
    const { title, text } = WORDS[ended];
    return (
        <Card
            id="ending"
            title={title}
            actions={
                <>
                    <Button onClick={onLeave}>Main menu</Button>
                    <Button onClick={onAgain}>Start again</Button>
                </>
            }
        >
            <p>{text}</p>
            {ended !== "over" && <p>Wind the timeline back to before it went wrong, or start again.</p>}
        </Card>
    );
}
