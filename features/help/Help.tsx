import { styled } from "@linaria/react";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { modalOpen } from "~/host/modal";
import { useStorage } from "~/features/storage/StorageContext";
import { Button } from "~/ui/buttons/Button";

/** A page's help: what its ? button is called, and how to bring it up. */
export interface PageHelp {
    readonly label: string;
    readonly show: () => void;
}

const Dialog = styled.dialog`
    width: min(34rem, 92vw);
    max-height: 88vh;
    overflow: auto;
    padding: 1.1rem 1.4rem;
    border: 1px solid var(--colour-control-border);
    border-radius: 6px;
    background: var(--colour-background);
    color: var(--colour-text);

    &::backdrop {
        background: rgb(0 0 0 / 55%);
    }

    /* Doubled, to win over the headings of the page it sits inside. */
    && h2 {
        display: block;
        margin: 0 0 0.3rem;
        color: var(--colour-heading);
        font-size: 1.1rem;
        font-weight: 600;
        letter-spacing: normal;
        text-transform: none;
    }

    ol {
        display: grid;
        gap: 0.7rem;
        margin: 1rem 0;
        padding-left: 1.4rem;
    }

    li::marker {
        color: var(--colour-heading);
        font-weight: 600;
    }

    strong {
        color: var(--colour-heading);
    }

    p {
        margin: 0;
        color: var(--colour-muted);
    }

    p + p {
        margin-top: 0.6rem;
    }
`;

const Actions = styled.div`
    display: flex;
    gap: 0.5rem;
    justify-content: flex-end;
    margin-top: 1rem;
`;

export interface HelpDialogProps {
    /** The dialog's id; its title and close button are this with `Title` and `Close` on the end. */
    readonly id: string;
    readonly title: string;
    readonly open: boolean;
    readonly onClose: () => void;
    /** A way into a tutorial, offered beside Got it; closing the dialog leaves the player to find their own way. */
    readonly tutorial?: {
        readonly label: string;
        readonly onStart: () => void;
        /** Another way in, offered beside it: on what the player already has, say. */
        readonly alternative?: { readonly label: string; readonly onStart: () => void };
    };
    readonly children: ReactNode;
}

/** What a player needs the first time on a page, closed by its button, Escape or a click outside. */
export function HelpDialog({ id, title, open, onClose, tutorial, children }: HelpDialogProps) {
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
            id={id}
            aria-labelledby={`${id}Title`}
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            // Keys pressed while it is open are for it, so the Escape that closes it does not open the page's menu too.
            onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key !== "Escape") return;
                event.preventDefault();
                onClose();
            }}
            // A click on the backdrop lands on the dialog itself, outside its box.
            onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                const outside =
                    event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
                if (event.target === event.currentTarget && outside) onClose();
            }}
        >
            <h2 id={`${id}Title`}>{title}</h2>
            {children}
            <Actions>
                {tutorial !== undefined && (
                    <Button
                        id={`${id}Tutorial`}
                        variant="primary"
                        autoFocus
                        onClick={() => {
                            onClose();
                            tutorial.onStart();
                        }}
                    >
                        {tutorial.label}
                    </Button>
                )}
                {tutorial?.alternative !== undefined && (
                    <Button
                        id={`${id}TutorialHere`}
                        variant="plain"
                        onClick={() => {
                            onClose();
                            tutorial.alternative!.onStart();
                        }}
                    >
                        {tutorial.alternative.label}
                    </Button>
                )}
                <Button
                    id={`${id}Close`}
                    variant={tutorial === undefined ? "primary" : "plain"}
                    autoFocus={tutorial === undefined}
                    onClick={onClose}
                >
                    Got it
                </Button>
            </Actions>
        </Dialog>
    );
}

/** The ? beside a page's menu button. */
export function HelpButton({ help }: { readonly help: PageHelp }) {
    return (
        <Button id="helpOpen" aria-label={help.label} title={`${help.label} (?)`} onClick={help.show}>
            ?
        </Button>
    );
}

export interface HelpOptions {
    /** Whether the page offers it now, and so whether ? brings it up. */
    readonly enabled?: boolean;
    /** Whether it opens by itself, the first time the page is like this. */
    readonly auto?: boolean;
    /** Whether ? brings it up; not where something else on the page answers ?. */
    readonly key?: boolean;
}

/** A page's help: open by itself until it has been seen once, and on ? whenever the page offers it. */
export function useHelp(seenKey: string, { enabled = true, auto = true, key = true }: HelpOptions = {}) {
    const storage = useStorage();
    const [asked, setAsked] = useState(false);
    const [seen, setSeen] = useState(() => {
        try {
            return storage.getItem(seenKey) !== null;
        } catch {
            return true;
        }
    });
    const open = asked || (enabled && auto && !seen);

    const show = useEffectEvent(() => setAsked(true));
    useEffect(() => {
        if (!enabled || !key) return;
        const onKey = (event: KeyboardEvent): void => {
            const focus = document.activeElement;
            const typing = focus instanceof HTMLInputElement || focus instanceof HTMLTextAreaElement || focus instanceof HTMLSelectElement;
            if (event.key === "?" && !typing && !modalOpen()) show();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [enabled, key]);

    const close = (): void => {
        setAsked(false);
        setSeen(true);
        try {
            storage.setItem(seenKey, "seen");
        } catch {
            // Not remembered: it opens again next time.
        }
    };
    return { open, seen, show: () => setAsked(true), close };
}
