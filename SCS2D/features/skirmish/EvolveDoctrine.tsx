import { styled } from "@linaria/react";
import { useEffect, useRef, useState } from "react";
import type { RankedChange, RoundReport } from "~/evolution/tune";
import { Button } from "~/ui/buttons/Button";
import { GenerationProgress, type Fought } from "./GenerationProgress";

/** How far the search has come: its latest finished generation, and how its best did. */
export interface EvolveProgress {
    readonly generation: number;
    readonly wins: number;
    readonly seeds: number;
}

export interface EvolveDoctrineProps {
    /** Whether the dialog is showing: from the search starting till its offer is taken or turned down. */
    readonly open: boolean;
    readonly running: boolean;
    readonly progress: EvolveProgress | null;
    /** While running: when it started, ms by `Date.now()`. */
    readonly startedAt?: number;
    /** While running: of the generation being fought, the matches and drills back, of how many. */
    readonly fought?: Fought | null;
    /** While running: how the version leading the generation being fought has done so far. */
    readonly leader?: { readonly wins: number; readonly seeds: number } | null;
    /**
     * What the version offered changes, or while running the best so far, a
     * line each, the clearest trends first; once measured, only those that
     * matter, the most help first. Null with nothing to show.
     */
    readonly changes: readonly RankedChange[] | null;
    /** Once measured, the changes that made no difference to the round. */
    readonly folded?: readonly RankedChange[] | null;
    /** How far measuring which changes matter has come, once it has started. */
    readonly ranking?: { readonly rounds: number; readonly left: number; readonly done: boolean } | null;
    /** Whether the search found a version that wins, rather than being stopped short. */
    readonly wins: boolean;
    /** Whether the round is being fought with both, to compare. */
    readonly measuring: boolean;
    /** How the round went with the fleet as it was, then with the version offered. */
    readonly reports: readonly [RoundReport, RoundReport] | null;
    /** Why the search or its measuring stopped, if something it ran threw. */
    readonly error?: string | null;
    readonly onStop: () => void;
    readonly onUse: () => void;
    /** Keep the fleet as it is, closing the dialog. */
    readonly onKeep: () => void;
}

const Dialog = styled.dialog`
    width: min(36rem, 92vw);
    max-height: 88vh;
    padding: 1rem 1.2rem;
    overflow-y: auto;
    border: 1px solid var(--colour-control-border);
    border-radius: 6px;
    background: var(--colour-background);
    color: var(--colour-text);

    &::backdrop {
        background: rgb(0 0 0 / 55%);
    }

    h2 {
        margin: 0 0 0.6rem;
        color: var(--colour-heading);
        font-size: 1rem;
    }

    p {
        margin: 0.3rem 0 0;
        color: var(--colour-muted);
    }

    ul {
        max-height: 16rem;
        margin: 0.3rem 0 0;
        padding-left: 1.2rem;
        overflow-y: auto;
    }

    details {
        margin-top: 0.5rem;
    }
`;

/** Why a change is near the top: the versions that moved it agreed which way did better. */
const Trend = styled.span`
    display: block;
    color: var(--colour-muted);
`;

const Row = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-top: 0.8rem;

    > * {
        flex: 1;
    }
`;

const TITLE =
    "Breed your fleet's doctrine and load-out against this enemy until a version of it wins the round. How its ships are built does not change.";

/** What starts it, on the skirmish page. */
export function EvolveButton({ onClick }: { readonly onClick: () => void }) {
    return (
        <Row>
            <Button id="evolve" title={TITLE} onClick={onClick}>
                Evolve my doctrine
            </Button>
        </Row>
    );
}

/**
 * Evolve my doctrine: a skirmish's player, having lost enough of a round,
 * breeds their fleet's doctrine and load-out against the enemy, and is offered
 * what it comes to, to use or not. In a dialog over the page, as nothing else
 * there is meant to be touched meanwhile, showing what it has found so far
 * all along.
 */
export function EvolveDoctrine(props: EvolveDoctrineProps) {
    const { open, running, onStop, onKeep } = props;
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const element = dialog.current;
        if (element === null) return;
        if (open && !element.open) element.showModal();
        if (!open && element.open) element.close();
    }, [open]);
    return (
        <Dialog
            ref={dialog}
            id="evolveDoctrine"
            aria-labelledby="evolveTitle"
            aria-busy={running}
            // Escape stops a search, to see what it found; after that it keeps the fleet as it is.
            onCancel={(event) => {
                event.preventDefault();
                if (running) onStop();
                else onKeep();
            }}
            onKeyDown={(event) => event.stopPropagation()}
        >
            {open && (running ? <Running {...props} /> : <Ended {...props} />)}
        </Dialog>
    );
}

function Running({ progress, fought, leader, startedAt, changes, onStop }: EvolveDoctrineProps) {
    const completed = progress?.generation ?? 0;
    return (
        <>
            <h2 id="evolveTitle">Evolving your doctrine</h2>
            <GenerationProgress id="evolveProgress" generation={completed + 1} fought={fought ?? null} />
            <p id="evolveSoFar">
                {progress === null
                    ? "Each generation fights versions of your fleet on this round, on other seeds and in drills, so the first can take a while."
                    : `${generations(completed)} completed. The best version so far won ${progress.wins} of its ${progress.seeds} matches.`}
            </p>
            {leader != null && (
                <p id="evolveLeader">{`Leading this generation: a version that has won ${leader.wins} of its ${leader.seeds} matches.`}</p>
            )}
            {startedAt !== undefined && <Elapsed since={startedAt} />}
            {changes !== null && changes.length > 0 && (
                <details>
                    <summary>{`What the best version so far changes: ${changes.length === 1 ? "1 number" : `${changes.length} numbers`}`}</summary>
                    <ChangeList id="evolveChanges" changes={changes} />
                </details>
            )}
            <Row>
                <Button id="stopEvolving" title="Stop, and be offered the best version so far" onClick={onStop}>
                    Stop
                </Button>
            </Row>
        </>
    );
}

function Ended({ progress, changes, folded, ranking, wins, measuring, reports, error, onUse, onKeep }: EvolveDoctrineProps) {
    const total = (changes?.length ?? 0) + (folded?.length ?? 0);
    if (changes === null || total === 0) {
        return (
            <>
                <h2 id="evolveTitle">Evolve my doctrine</h2>
                {error != null && <Failed error={error} />}
                {error == null && (
                    <p id="evolveOffer">
                        {progress === null
                            ? "No useful changes found: stopped after 0 generations, before the first was fought to the end."
                            : `No useful changes found: ${generations(progress.generation)} completed, and nothing tried did better than your fleet as it is.`}
                    </p>
                )}
                <Row>
                    <Button id="keepMine" variant="primary" onClick={onKeep}>
                        Close
                    </Button>
                </Row>
            </>
        );
    }
    const measured = ranking?.done === true && folded != null;
    return (
        <>
            <h2 id="evolveTitle">{reports !== null && reports[1].winner === 0 ? "A doctrine that wins" : "The best doctrine so far"}</h2>
            <p id="evolveOffer">
                {wins
                    ? `Found after ${generations(progress?.generation ?? 0)}.`
                    : `The best of ${generations(progress?.generation ?? 0)}, stopped before one won the round.`}
            </p>
            {error != null && <Failed error={error} />}
            {measuring && <p id="evolveMeasuring">Fighting the round with your fleet and with this version, to compare…</p>}
            {reports !== null && (
                <ul id="evolveSummary">
                    {compareRounds(reports[0], reports[1]).map((line) => (
                        <li key={line}>{line}</li>
                    ))}
                </ul>
            )}
            {ranking != null && !ranking.done && (
                <p id="evolveRanking">{`Finding which changes matter: ${ranking.rounds} ${ranking.rounds === 1 ? "round" : "rounds"} fought without some of them so far…`}</p>
            )}
            <details open={measured}>
                <summary>
                    {measured
                        ? `${changes.length} of ${total} ${total === 1 ? "change matters" : "changes matter"} to this round`
                        : total === 1
                          ? "1 change"
                          : `${total} changes`}
                </summary>
                <ChangeList id="evolveChanges" changes={changes} />
                {measured && folded.length > 0 && (
                    <details>
                        <summary>{`${folded.length} made no difference to this round`}</summary>
                        <ChangeList id="evolveNoDifference" changes={folded} />
                    </details>
                )}
            </details>
            <Row>
                <Button id="useEvolved" variant="primary" title="Fight with this version of your fleet" onClick={onUse}>
                    Use it
                </Button>
                <Button id="keepMine" title="Keep your fleet as it is" onClick={onKeep}>
                    Keep mine
                </Button>
            </Row>
        </>
    );
}

function generations(n: number): string {
    return n === 1 ? "1 generation" : `${n} generations`;
}

/** Seconds as a player reads them: "45 s", "2 min 5 s". */
export function duration(seconds: number): string {
    const whole = Math.round(seconds);
    const minutes = Math.floor(whole / 60);
    return minutes === 0 ? `${whole} s` : `${minutes} min ${whole % 60} s`;
}

const percent = (share: number): string => `${Math.round(share * 100)}%`;

function outcome(report: RoundReport): string {
    const how = report.winner === 0 ? "wins" : report.winner === 1 ? "loses" : "draws";
    return `${how} after ${duration(report.seconds)}, with ${percent(report.left[0])} of your fleet left and ${percent(report.left[1])} of the enemy's`;
}

/** What the version offered did to the round, against the fleet it came from: the two rounds, then what changed. */
export function compareRounds(before: RoundReport, after: RoundReport): string[] {
    const lines = [`Your fleet as it is ${outcome(before)}.`, `With this doctrine it ${outcome(after)}.`];
    if (before.winner !== 0 && after.winner === 0) return [...lines, "It turns the round from a defeat into a victory."];
    if (before.winner === 0 && after.winner !== 0) return [...lines, "It does worse: your fleet as it is already wins this round."];
    const longer = after.seconds - before.seconds;
    const damage = before.left[1] - after.left[1];
    const kept = after.left[0] - before.left[0];
    const more: string[] = [];
    if (before.winner !== 0 && Math.abs(longer) >= 1)
        more.push(longer > 0 ? `lasts ${duration(longer)} longer` : `goes down ${duration(-longer)} sooner`);
    if (before.winner === 0 && Math.abs(longer) >= 1)
        more.push(longer < 0 ? `wins ${duration(-longer)} sooner` : `takes ${duration(longer)} longer to win`);
    if (Math.abs(damage) >= 0.01)
        more.push(damage > 0 ? `destroys ${percent(damage)} more of the enemy` : `destroys ${percent(-damage)} less of the enemy`);
    if (Math.abs(kept) >= 0.01)
        more.push(kept > 0 ? `keeps ${percent(kept)} more of your fleet` : `loses ${percent(-kept)} more of your fleet`);
    return [...lines, more.length === 0 ? "It makes no difference to the round." : `It ${joined(more)}.`];
}

function joined(parts: readonly string[]): string {
    return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** How long the search has run, counting up each second. */
function Elapsed({ since }: { readonly since: number }) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, []);
    return <p id="evolveElapsed">{`Running for ${duration(Math.max(0, (now - since) / 1000))}.`}</p>;
}

/** Something the search ran threw: say what, so it can be reported, rather than wait for ever. */
function Failed({ error }: { readonly error: string }) {
    return (
        <p id="evolveError" role="alert">
            {`The search stopped with an error: ${error}`}
        </p>
    );
}

/** Changes, a line each, with what is known of each: what the round was without it, or the trend behind it. */
function ChangeList({ id, changes }: { readonly id: string; readonly changes: readonly RankedChange[] }) {
    return (
        <ul id={id}>
            {changes.map(({ text, note, loss, without }) => (
                <li key={text}>
                    {text}
                    {without !== undefined && loss !== undefined ? (
                        <Trend>
                            {loss > 0
                                ? `Without it, your fleet ${outcome(without)}.`
                                : `It does harm: without it, your fleet ${outcome(without)}.`}
                        </Trend>
                    ) : (
                        note !== undefined && <Trend>{note}</Trend>
                    )}
                </li>
            ))}
        </ul>
    );
}
