import { styled } from "@linaria/react";
import { Button } from "~/ui/buttons/Button";

/** How far the search has come: its latest finished generation, and how its best did. */
export interface EvolveProgress {
    readonly generation: number;
    readonly wins: number;
    readonly seeds: number;
}

export interface EvolveDoctrineProps {
    readonly running: boolean;
    readonly progress: EvolveProgress | null;
    /** What the version offered changes, a line each; null with nothing offered. */
    readonly changes: readonly string[] | null;
    /** Whether the version offered wins the round, rather than being the best when stopped. */
    readonly wins: boolean;
    readonly onEvolve: () => void;
    readonly onStop: () => void;
    readonly onUse: () => void;
    readonly onKeep: () => void;
}

const Section = styled.section`
    margin-top: 0.6rem;

    h3 {
        margin: 0 0 0.3rem;
        font-size: var(--font-size-small);
    }

    p {
        margin: 0;
        color: var(--colour-muted);
        font-size: var(--font-size-small);
    }

    ul {
        max-height: 12rem;
        margin: 0.3rem 0 0;
        padding-left: 1.2rem;
        overflow-y: auto;
        font-size: var(--font-size-small);
    }
`;

const Row = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0.4rem 0;

    > * {
        flex: 1;
    }
`;

const TITLE =
    "Breed your fleet's doctrine and load-out against this enemy until a version of it wins the round. How its ships are built does not change.";

/**
 * Evolve my doctrine: a skirmish's player, having lost enough of a round,
 * breeds their fleet's doctrine and load-out against the enemy, and is offered
 * what it comes to, to use or not.
 */
export function EvolveDoctrine({ running, progress, changes, wins, onEvolve, onStop, onUse, onKeep }: EvolveDoctrineProps) {
    if (running) {
        return (
            <Section id="evolveDoctrine" aria-busy="true">
                <h3>Evolving your doctrine</h3>
                <p id="evolveProgress">
                    {progress === null
                        ? "Fighting the first generation of versions of your fleet…"
                        : `Generation ${progress.generation}: the best version so far won ${progress.wins} of its ${progress.seeds} matches.`}
                </p>
                <Row>
                    <Button id="stopEvolving" title="Stop, and be offered the best version so far" onClick={onStop}>
                        Stop
                    </Button>
                </Row>
            </Section>
        );
    }
    if (changes !== null && changes.length > 0) {
        return (
            <Section id="evolveDoctrine">
                <h3>{wins ? "A doctrine that wins" : "The best doctrine so far"}</h3>
                <p id="evolveOffer">
                    {wins
                        ? `Found in generation ${progress?.generation ?? 0}: a version of your fleet that wins this round.`
                        : "It has not won this round yet, but did best of those tried."}
                </p>
                <details>
                    <summary>{changes.length === 1 ? "1 change" : `${changes.length} changes`}</summary>
                    <ul id="evolveChanges">
                        {changes.map((line) => (
                            <li key={line}>{line}</li>
                        ))}
                    </ul>
                </details>
                <Row>
                    <Button id="useEvolved" variant="primary" title="Fight with this version of your fleet" onClick={onUse}>
                        Use it
                    </Button>
                    <Button id="keepMine" title="Keep your fleet as it is" onClick={onKeep}>
                        Keep mine
                    </Button>
                </Row>
            </Section>
        );
    }
    return (
        <Section id="evolveDoctrine">
            {changes !== null && <p id="evolveOffer">Nothing tried did better than your fleet as it is.</p>}
            <Row>
                <Button id="evolve" title={TITLE} onClick={onEvolve}>
                    Evolve my doctrine
                </Button>
            </Row>
        </Section>
    );
}
