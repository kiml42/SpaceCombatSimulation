import { styled } from "@linaria/react";
import { useEffect, useRef } from "react";
import { Button } from "~/ui/buttons/Button";

const Dialog = styled.dialog`
    max-width: min(32rem, 92vw);
    padding: 1rem 1.2rem;
    border: 1px solid var(--colour-control-border);
    border-radius: 6px;
    background: var(--colour-background);
    color: var(--colour-text);

    &::backdrop {
        background: rgb(0 0 0 / 55%);
    }

    h2 {
        margin: 0 0 0.6rem;
        color: var(--colour-heading);
        font-size: 1rem;
    }

    ul {
        margin: 0 0 1rem;
        padding-left: 1.1rem;
        color: var(--colour-warning);
    }

    li {
        margin-bottom: 0.2rem;
        overflow-wrap: anywhere;
    }
`;

const Actions = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: flex-end;
`;

export interface LaunchDialogProps {
    readonly open: boolean;
    /** What is launched, as the player knows it: a ship's name or "this fleet". */
    readonly what: string;
    readonly warnings: readonly string[];
    readonly onKeepEditing: () => void;
    readonly onLaunch: () => void;
}

/** Asks before a ship or fleet with warnings is launched: it may, but the player should know first. */
export function LaunchDialog({ open, what, warnings, onKeepEditing, onLaunch }: LaunchDialogProps) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const element = dialog.current;
        if (element === null) return;
        if (open && !element.open) element.showModal();
        if (!open && element.open) element.close();
    }, [open]);

    return (
        <Dialog
            ref={dialog}
            id="launchDialog"
            aria-labelledby="launchTitle"
            // Escape keeps editing, through the parent.
            onCancel={(event) => {
                event.preventDefault();
                onKeepEditing();
            }}
            onKeyDown={(event) => event.stopPropagation()}
        >
            <h2 id="launchTitle">{`Launch ${what} with ${warnings.length === 1 ? "a warning" : `${warnings.length} warnings`}?`}</h2>
            <ul>
                {warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                ))}
            </ul>
            <Actions>
                <Button id="launchKeepEditing" variant="primary" onClick={onKeepEditing}>
                    Keep editing
                </Button>
                <Button id="launchAnyway" onClick={onLaunch}>
                    Launch anyway
                </Button>
            </Actions>
        </Dialog>
    );
}
