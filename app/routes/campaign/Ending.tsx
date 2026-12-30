import { useState } from "react";
import type { Loss } from "~/campaign/scene";
import { Button } from "~/ui/buttons/Button";
import { Card } from "./Card";

/** How the scene ended: played through, or lost, and how. */
export type Ended = "over" | Loss;

const WORDS: Readonly<Record<Ended, { readonly title: string; readonly text: string }>> = {
    // Until there is a second scene to go on to (SCS-454).
    over: {
        title: "You got away",
        text: "That's the end of the prologue, and what comes after it isn't built yet. You can stay in the bubble as long as you like, and fly, mend and redesign your ship.",
    },
    core: { title: "Your core is gone", text: "There is nothing left for the companion to rebuild." },
    companion: { title: "Your companion is gone", text: "Nobody is left to build or mend anything, and there isn't another one." },
    ship: {
        title: "Your ship is beaten",
        text: "It's out of control, and the companion can't get it going again with the enemy still about.",
    },
    behind: { title: "The FTL probe left without you", text: "It was the only way out, and the gunship is still coming." },
};

export interface EndingProps {
    readonly ended: Ended;
    readonly onAgain: () => void;
    readonly onLeave: () => void;
}

/** Said over the battle once the scene has ended, with where to go from there. */
export function Ending({ ended, onAgain, onLeave }: EndingProps) {
    const [isStaying, setIsStaying] = useState(false);
    const { title, text } = WORDS[ended];
    if (ended === "over" && isStaying) return null;
    return (
        <Card
            id="ending"
            title={title}
            actions={
                <>
                    <Button onClick={onLeave}>Main menu</Button>
                    <Button onClick={onAgain}>Start again</Button>
                    {ended === "over" && <Button onClick={() => setIsStaying(true)}>Stay in the bubble</Button>}
                </>
            }
        >
            <p>{text}</p>
            {ended !== "over" && <p>Wind the timeline back to before it went wrong, or start again.</p>}
        </Card>
    );
}
