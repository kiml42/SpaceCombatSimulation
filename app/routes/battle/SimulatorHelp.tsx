import { HelpDialog } from "~/features/help/Help";

/** Where it is kept that the player has seen the Simulator's help; it opens only on ?, since the battle is already running. */
export const SIMULATOR_HELP_KEY = "scs2d.help.simulator";
export const SIMULATOR_HELP_LABEL = "Using the Simulator";

export interface SimulatorHelpProps {
    readonly open: boolean;
    readonly onClose: () => void;
    /** On a phone, where all but Pause and Fit are put away behind ⋯. */
    readonly small?: boolean;
}

/** What the toolbar's controls do, in brief. */
export function SimulatorHelp({ open, onClose, small = false }: SimulatorHelpProps) {
    return (
        <HelpDialog id="simulatorHelp" title={SIMULATOR_HELP_LABEL} open={open} onClose={onClose}>
            <ol>
                <li>
                    <strong>Pick a scenario</strong> from the list to watch it fight; some have variants to pick beside it. Or set up your
                    own between fleets with <strong>Custom</strong>.
                </li>
                <li>
                    <strong>Custom</strong> sets up your own battle: a fleet for each side, how far apart and how fast they start, and any
                    asteroids, then <strong>Fight</strong>. Hover over a field to see what it does.
                </li>
                <li>
                    <strong>Click a ship</strong> to pick it: the bar that appears gives it orders, and <strong>Sides</strong>, in the
                    custom panel, says how each side stands.
                </li>
                <li>
                    <strong>Pause, Step and Reset</strong> hold the battle, move it on a step at a time, and start it again. Drag the
                    timeline to wind it back or on, and set how fast it runs beside it.
                </li>
                <li>
                    <strong>Add ship…</strong> drops a design into the battle: pick it and the side it joins, then press where it goes and
                    drag for how fast.
                </li>
                <li>
                    <strong>Fit</strong> brings every ship into view, and <strong>Clip</strong> saves the last few seconds as a video.
                </li>
            </ol>
            <p>
                {small && "On a phone, the rest of the controls are under ⋯. "}
                The menu lists the keys and mouse.
            </p>
        </HelpDialog>
    );
}
