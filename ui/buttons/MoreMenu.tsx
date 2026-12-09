import { Popover } from "@base-ui/react/popover";
import { styled } from "@linaria/react";
import type { ReactNode } from "react";
import { Button } from "./Button";

const Popup = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    max-width: calc(100vw - 1rem);
    padding: 0.5rem;
    border: 1px solid var(--colour-control-border);
    border-radius: 4px;
    background: var(--colour-background);
    box-shadow: 0 4px 16px #0009;

    label {
        display: flex;
        gap: 0.3rem;
        align-items: center;
        color: var(--colour-muted);
    }

    input[type="number"] {
        width: 5rem;
    }
`;

export interface MoreMenuProps {
    /** Whether the controls are put away behind the button; if not, they are shown where the menu is. */
    readonly folded: boolean;
    /** What the button is called to a screen reader. */
    readonly label: string;
    /** Which way it opens from its button: down from a bar at the top, up from one at the bottom. */
    readonly side?: "top" | "bottom";
    readonly id?: string;
    readonly children: ReactNode;
}

/**
 * Controls a toolbar can do without on a small screen, put away behind a ⋯ button there and shown in
 * line otherwise. They stay mounted while it is shut, so a choice made in one is kept.
 */
export function MoreMenu({ folded, label, side = "bottom", id, children }: MoreMenuProps) {
    if (!folded) return <>{children}</>;
    return (
        <Popover.Root>
            <Popover.Trigger id={id} aria-label={label} title={label} render={<Button />}>
                ⋯
            </Popover.Trigger>
            <Popover.Portal keepMounted>
                <Popover.Positioner side={side} sideOffset={6} collisionPadding={8} style={{ zIndex: 10 }}>
                    <Popover.Popup aria-label={label} render={<Popup />}>
                        {children}
                    </Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    );
}
