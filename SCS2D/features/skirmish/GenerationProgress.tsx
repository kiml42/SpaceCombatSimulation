import { styled } from "@linaria/react";

/** Of the generation being fought, the matches and drills back, of how many. */
export interface Fought {
    readonly done: number;
    readonly of: number;
}

const Bar = styled.progress`
    display: block;
    width: 100%;
    margin-top: 0.3rem;
`;

/**
 * How far an evolving search has come through the generation it is fighting:
 * which match it is on, and a bar of those done. Several are fought at once,
 * so the match is the next one due, never past the last.
 */
export function GenerationProgress({
    id,
    generation,
    fought,
}: {
    readonly id: string;
    readonly generation: number;
    readonly fought: Fought | null;
}) {
    return (
        <>
            <p id={id}>
                {`Generation ${generation}` +
                    (fought === null ? "…" : `: match ${Math.min(fought.done + 1, fought.of)} of ${fought.of} this generation.`)}
            </p>
            {fought !== null && <Bar value={fought.done} max={fought.of} aria-label="This generation's matches done" />}
        </>
    );
}
