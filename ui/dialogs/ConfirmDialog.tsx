import type { ReactNode } from "react";
import { Button } from "~/ui/buttons/Button";
import { Modal } from "./Modal";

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
    return (
        <Modal
            open={open}
            title={title}
            onCancel={onCancel}
            actions={
                <>
                    <Button autoFocus onClick={onCancel}>
                        Cancel
                    </Button>
                    <Button {...(confirmId === undefined ? {} : { id: confirmId })} onClick={onConfirm}>
                        {confirmLabel}
                    </Button>
                </>
            }
        >
            {children}
        </Modal>
    );
}
