import { styled } from "@linaria/react";
import { MOTION_KEY, type MotionParts } from "~/render/canvas2d";

const Card = styled.ul`
    position: absolute;
    top: 0;
    left: var(--strips-left, 0);
    margin: 0;
    padding: 0.4rem 0.7rem;
    list-style: none;
    border: 1px solid var(--colour-border);
    border-width: 0 1px 1px 0;
    background: #0b0f16d9;
    font-size: 0.8rem;

    li {
        display: flex;
        gap: 0.5rem;
        align-items: center;
    }
`;

const Swatch = styled.span`
    width: 1.2rem;
    height: 2px;
    flex: none;
`;

/**
 * What each arrow round a selected ship stands for, in its colour: the acceleration it asks for, in the parts
 * shown apart (`parts`), the rest, and the whole. Nothing while no ship is selected.
 */
export function MotionKey({ shown, parts }: { readonly shown: boolean; readonly parts: MotionParts }) {
    if (!shown) return null;
    return (
        <Card id="motionKey" aria-label="Arrows">
            {MOTION_KEY.filter(({ part }) => part === undefined || parts[part]).map(({ label, colour }) => (
                <li key={label}>
                    <Swatch style={{ background: colour }} />
                    {label}
                </li>
            ))}
        </Card>
    );
}
