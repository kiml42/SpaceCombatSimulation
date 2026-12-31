import { styled } from "@linaria/react";
import { useState } from "react";
import { Button } from "~/ui/buttons/Button";

const Note = styled.span`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    color: var(--colour-warning);
`;

/** Beside the timeline once something has gone badly wrong, until it is dismissed or undone. `mishaps` are what, by name. */
export function GoBack({ mishaps }: { readonly mishaps: readonly string[] }) {
    const [dismissed, setDismissed] = useState<readonly string[]>([]);
    // Put right, or gone back from, it would be news again.
    if (dismissed.some((name) => !mishaps.includes(name))) setDismissed(dismissed.filter((name) => mishaps.includes(name)));
    return (
        <span role="status">
            {mishaps.some((name) => !dismissed.includes(name)) && (
                <Note id="goBack">
                    Something went wrong? Drag the timeline back to before it happened, and play on from there.
                    <Button id="goBackDone" onClick={() => setDismissed(mishaps)}>
                        OK
                    </Button>
                </Note>
            )}
        </span>
    );
}
