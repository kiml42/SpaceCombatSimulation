import { styled } from "@linaria/react";
import type { BattleView } from "~/host/battleView";
import { useSampled } from "./useSampled";

const Note = styled.p`
    position: absolute;
    bottom: 0.4rem;
    left: 50%;
    margin: 0;
    padding: 0.2rem 0.6rem;
    border-radius: 4px;
    background: #0b0f16d9;
    color: var(--colour-muted);
    font-size: 0.8rem;
    width: max-content;
    max-width: calc(100% - 1.2rem);
    text-align: center;
    pointer-events: none;
    transform: translateX(-50%);
`;

/** What the battle's shading is, while its arcs show where enemy guns reach, which is what a battle opens with. */
export function ArcsNote({ view }: { readonly view: BattleView | null }) {
    const arcs = useSampled(() => view?.look.arcs ?? "none");
    if (arcs !== "threat") return null;
    return (
        <Note id="arcsNote" role="note">
            Shaded: where enemy guns can reach, darker where more do. Ctrl+A to change.
        </Note>
    );
}
