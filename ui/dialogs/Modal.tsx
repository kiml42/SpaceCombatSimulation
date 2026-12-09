import { styled } from "@linaria/react";
import { useEffect, useId, useRef, type ReactNode } from "react";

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

export interface ModalProps {
    readonly open: boolean;
    readonly title: string;
    readonly children: ReactNode;
    /** The buttons along the bottom, right-aligned. */
    readonly actions: ReactNode;
    /** On Escape, as well as on whichever button the caller gives for it. */
    readonly onCancel: () => void;
}

/** A modal question: a title, what it is about, and the buttons that answer it. */
export function Modal({ open, title, children, actions, onCancel }: ModalProps) {
    const dialog = useRef<HTMLDialogElement>(null);
    const titleId = useId();
    useEffect(() => {
        const element = dialog.current;
        if (element === null) return;
        if (open && !element.open) element.showModal();
        if (!open && element.open) element.close();
    }, [open]);

    return (
        <Dialog
            ref={dialog}
            aria-labelledby={titleId}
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
            <h2 id={titleId}>{title}</h2>
            <div>{children}</div>
            <Actions>{actions}</Actions>
        </Dialog>
    );
}
