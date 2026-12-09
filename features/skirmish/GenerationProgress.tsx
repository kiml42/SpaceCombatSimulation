import { styled } from "@linaria/react";
import { useEffect, useState } from "react";

/** Of the generation being fought, the matches and drills back, of how many, and when that last moved. */
export interface Fought {
    readonly done: number;
    readonly of: number;
    /** When a match last came back, or the generation began, ms by `Date.now()`. */
    readonly at?: number;
}

/** How long with no match back before it is worth saying so, ms: far longer than any match should take. */
const STILL_AFTER = 30_000;

const Still = styled.p`
    color: var(--colour-warning);
`;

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
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 5000);
        return () => window.clearInterval(timer);
    }, []);
    const still = fought?.at === undefined ? 0 : now - fought.at;
    return (
        <>
            <p id={id}>
                {`Generation ${generation}` +
                    (fought === null ? "…" : `: match ${Math.min(fought.done + 1, fought.of)} of ${fought.of} this generation.`)}
            </p>
            {fought !== null && <Bar value={fought.done} max={fought.of} aria-label="This generation's matches done" />}
            {still >= STILL_AFTER && (
                <Still id={`${id}Still`} role="status">
                    {`No match has come back for ${Math.round(still / 1000)} s. If this keeps rising, the search has stalled: please report it, with the browser's console.`}
                </Still>
            )}
        </>
    );
}
