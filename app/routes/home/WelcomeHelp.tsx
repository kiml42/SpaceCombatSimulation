import { HelpDialog } from "~/features/help/Help";

/** Where it is kept that the player has been welcomed, so it opens by itself only on a first visit. */
export const WELCOME_HELP_KEY = "scs2d.help.welcome";
export const WELCOME_HELP_LABEL = "Welcome";

export interface WelcomeHelpProps {
    readonly open: boolean;
    readonly onClose: () => void;
}

/** What sort of game this is, and where to start. */
export function WelcomeHelp({ open, onClose }: WelcomeHelpProps) {
    return (
        <HelpDialog id="welcomeHelp" title={WELCOME_HELP_LABEL} open={open} onClose={onClose}>
            <p>
                You design ships and fleets, and they fight on their own. A ship is a working machine: where each part goes, and which way
                it faces, decides how it flies and fights.
            </p>
            <p>
                <strong>Skirmish</strong> is the main way to play. The Sandbox is for trying things out.
            </p>
        </HelpDialog>
    );
}
