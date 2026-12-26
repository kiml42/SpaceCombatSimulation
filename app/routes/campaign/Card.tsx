import { styled } from "@linaria/react";
import type { ReactNode } from "react";

const Box = styled.section`
    position: absolute;
    top: 50%;
    left: 50%;
    width: min(26rem, calc(100% - 2rem));
    padding: 1rem 1.2rem;
    transform: translate(-50%, -50%);
    border: 1px solid var(--colour-control-border);
    border-radius: 6px;
    background: var(--colour-background);

    h2 {
        margin: 0 0 0.6rem;
        color: var(--colour-heading);
        font-size: 1rem;
    }

    p {
        margin: 0 0 1rem;
    }

    > div:last-child {
        display: flex;
        margin-top: 1rem;
        gap: 0.5rem;
        justify-content: flex-end;
    }
`;

export interface CardProps {
    readonly id: string;
    readonly title: string;
    readonly children: ReactNode;
    /** The buttons at its foot. */
    readonly actions: ReactNode;
}

/** Something to be told in the middle of the view, with where to go from there. */
export function Card({ id, title, children, actions }: CardProps) {
    return (
        <Box id={id} aria-labelledby={`${id}Title`}>
            <h2 id={`${id}Title`}>{title}</h2>
            {children}
            <div>{actions}</div>
        </Box>
    );
}
