import { styled } from "@linaria/react";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "~/ui/buttons/Button";

const Dialog = styled.dialog`
    max-width: min(30rem, 92vw);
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

    p {
        margin: 0 0 1rem;
    }
`;

const Actions = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: flex-end;
`;

export interface ConfirmDialogProps {
    readonly open: boolean;
    readonly title: string;
    /** What will be lost, and how to keep it. */
    readonly children: ReactNode;
    readonly confirmLabel: string;
    readonly confirmId?: string;
    readonly onConfirm: () => void;
    readonly onCancel: () => void;
}

/** Asks before something is thrown away. Cancel is focused, so Enter or Escape keeps it. */
export function ConfirmDialog({ open, title, children, confirmLabel, confirmId, onConfirm, onCancel }: ConfirmDialogProps) {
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
            aria-labelledby="confirmTitle"
            onCancel={(event) => {
                event.preventDefault();
                onCancel();
            }}
            // Keys pressed while it is open are for it, not the page under it.
            onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key !== "Escape") return;
                event.preventDefault();
                onCancel();
            }}
        >
            <h2 id="confirmTitle">{title}</h2>
            <p>{children}</p>
            <Actions>
                <Button autoFocus onClick={onCancel}>
                    Cancel
                </Button>
                <Button {...(confirmId === undefined ? {} : { id: confirmId })} onClick={onConfirm}>
                    {confirmLabel}
                </Button>
            </Actions>
        </Dialog>
    );
}
