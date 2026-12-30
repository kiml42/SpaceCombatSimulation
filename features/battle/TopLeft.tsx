import { styled } from "@linaria/react";

/** The battle's top left corner, right of the fleet strips, where the cards for what is picked stack. */
export const TopLeft = styled.div`
    position: absolute;
    top: 0;
    left: var(--strips-left, 0);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    pointer-events: none;

    > * {
        pointer-events: auto;
    }
`;
