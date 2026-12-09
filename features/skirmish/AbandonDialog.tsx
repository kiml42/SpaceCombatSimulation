import { Button } from "~/ui/buttons/Button";
import { Modal } from "~/ui/dialogs/Modal";

export interface AbandonDialogProps {
    readonly open: boolean;
    /** The skirmish given up, as the player knows it. */
    readonly title: string;
    readonly status: string;
    readonly onExport: () => void;
    readonly onAbandon: () => void;
    readonly onCancel: () => void;
}

/** Asks before a skirmish is given up for a new one, offering to save it to a file first. */
export function AbandonDialog({ open, title, status, onExport, onAbandon, onCancel }: AbandonDialogProps) {
    return (
        <Modal
            open={open}
            title="Start a new skirmish?"
            onCancel={onCancel}
            actions={
                <>
                    <Button onClick={onCancel}>Cancel</Button>
                    <Button id="abandonConfirm" onClick={onAbandon}>
                        Start new
                    </Button>
                    <Button
                        id="abandonExport"
                        variant="primary"
                        onClick={() => {
                            onExport();
                            onAbandon();
                        }}
                    >
                        Export, then start new
                    </Button>
                </>
            }
        >
            <p>
                Only one skirmish is kept, so <strong>{title}</strong> ({status}) will be given up. Export it first to carry on with it
                later.
            </p>
        </Modal>
    );
}
