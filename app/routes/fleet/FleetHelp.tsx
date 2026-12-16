import { HelpDialog } from "~/features/help/Help";

/** Where it is kept that the player has seen how to build a fleet, so it opens by itself only once. */
export const FLEET_HELP_KEY = "scs2d.help.fleet";
export const FLEET_HELP_LABEL = "Building your fleet";
/** Where it is kept that the player has been told about fleets of more than one ship, which waits for a fleet of one with room for more. */
export const FLEET_MORE_KEY = "scs2d.help.fleetMore";

export interface FleetHelpProps {
    readonly open: boolean;
    readonly onClose: () => void;
    /** How many ships the fleet has: with none, all there is to say is how to add one. */
    readonly ships: number;
    /** The most ships it may have, in a skirmish; null where there is no limit. */
    readonly maxShips: number | null;
    readonly skirmish: boolean;
}

/** The first thing to do, and once there is a ship, the rest: more of them, where they go, and what they cost. */
export function FleetHelp({ open, onClose, ships, maxShips, skirmish }: FleetHelpProps) {
    return (
        <HelpDialog id="fleetHelp" title={FLEET_HELP_LABEL} open={open} onClose={onClose}>
            {ships === 0 ? (
                <>
                    <p>This is where you build your fleet: the ships you take into battle.</p>
                    <p>
                        For now, it needs a ship. <strong>Click Add new ship</strong> to design one.
                    </p>
                </>
            ) : (
                <>
                    <p>
                        {maxShips === null ? "Your fleet can have more ships." : `Your fleet can have up to ${maxShips} ships.`}{" "}
                        <strong>Add new ship</strong> designs another; <strong>Add saved ship</strong> brings in one you already have.
                    </p>
                    <p>
                        Drag a ship to move it{skirmish ? ", inside the dashed circle" : ""}, or drag its turn arrow to turn it.
                        {skirmish && " The Budget panel shows what they cost together, and turns red where it is over."}
                    </p>
                    <p>
                        {skirmish
                            ? "When it is ready, go Back to Skirmish to fight."
                            : "When it is ready, Test in Simulator to see it fight a stock fleet or ship of its mass."}
                    </p>
                </>
            )}
        </HelpDialog>
    );
}
