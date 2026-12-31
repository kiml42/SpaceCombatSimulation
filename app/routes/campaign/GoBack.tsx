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

/** Beside the timeline once something has gone badly wrong, until it is dismissed or undone. `mishap` is what, by name. */
export function GoBack({ mishap }: { readonly mishap: string | null }) {
    const [dismissed, setDismissed] = useState<string | null>(null);
    // Put right, or gone back from, it would be news again.
    if (mishap === null && dismissed !== null) setDismissed(null);
    return (
        <span role="status">
            {mishap !== null && mishap !== dismissed && (
                <Note id="goBack">
                    Something went wrong? Drag the timeline back to before it happened, and play on from there.
                    <Button id="goBackDone" onClick={() => setDismissed(mishap)}>
                        OK
                    </Button>
                </Note>
            )}
        </span>
    );
}
