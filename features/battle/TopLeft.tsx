import { styled } from "@linaria/react";

/** The battle's top left corner, right of the fleet strips, where the cards for what is picked stack. */
export const TopLeft = styled.div`
    position: absolute;
    top: 0;
    left: var(--strips-left, 0);

    /* Clear of the strip down the right too, whose tiles it would otherwise lie over and take the clicks of. */
    max-width: calc(100% - var(--strips-left, 0px) - var(--strips-right, 0px));
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    pointer-events: none;

    > * {
        pointer-events: auto;
    }
`;
