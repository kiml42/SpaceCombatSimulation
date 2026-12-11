import { HelpDialog } from "~/features/help/Help";

/** Where it is kept that the player has seen how to build a fleet, so it opens by itself only once. */
export const FLEET_HELP_KEY = "scs2d.help.fleet";
export const FLEET_HELP_LABEL = "Building your fleet";

export interface FleetHelpProps {
    readonly open: boolean;
    readonly onClose: () => void;
}

/** Only the first thing to do: the rest of the editor can be found as it is wanted. */
export function FleetHelp({ open, onClose }: FleetHelpProps) {
    return (
        <HelpDialog id="fleetHelp" title={FLEET_HELP_LABEL} open={open} onClose={onClose}>
            <p>This is where you build your fleet: the ships you take into battle.</p>
            <p>
                For now, it needs a ship. <strong>Click Add new ship</strong> to design one.
            </p>
        </HelpDialog>
    );
}
