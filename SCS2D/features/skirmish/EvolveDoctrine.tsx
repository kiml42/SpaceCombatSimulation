import { styled } from "@linaria/react";
import { useEffect, useState } from "react";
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
    readonly running: boolean;
    readonly progress: EvolveProgress | null;
    /** While running: when it started, ms by `Date.now()`. */
    readonly startedAt?: number;
    /** While running: of the generation being fought, the matches and drills back, of how many. */
    readonly fought?: Fought | null;
    /** While running: how the version leading the generation being fought has done so far. */
    readonly leader?: { readonly wins: number; readonly seeds: number } | null;
    /**
     * What the version offered changes, a line each, the clearest trends first;
     * once measured, only those that matter, the most help first. Null with
     * nothing offered.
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

    progress {
        width: 100%;
        margin-top: 0.3rem;
    }

    ul {
        max-height: 12rem;
        margin: 0.3rem 0 0;
        padding-left: 1.2rem;
        overflow-y: auto;
        font-size: var(--font-size-small);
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
export function EvolveDoctrine({
    running,
    progress,
    startedAt,
    fought,
    leader,
    changes,
    wins,
    measuring,
    reports,
    error,
    folded,
    ranking,
    onEvolve,
    onStop,
    onUse,
    onKeep,
}: EvolveDoctrineProps) {
    if (running) {
        const completed = progress?.generation ?? 0;
        return (
            <Section id="evolveDoctrine" aria-busy="true">
                <h3>Evolving your doctrine</h3>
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
                <Row>
                    <Button id="stopEvolving" title="Stop, and be offered the best version so far" onClick={onStop}>
                        Stop
                    </Button>
                </Row>
            </Section>
        );
    }
    const total = (changes?.length ?? 0) + (folded?.length ?? 0);
    if (changes !== null && total > 0) {
        const measured = ranking?.done === true && folded != null;
        return (
            <Section id="evolveDoctrine">
                <h3>{reports !== null && reports[1].winner === 0 ? "A doctrine that wins" : "The best doctrine so far"}</h3>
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
                <details>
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
            </Section>
        );
    }
    return (
        <Section id="evolveDoctrine">
            {error != null && <Failed error={error} />}
            {error == null && changes !== null && (
                <p id="evolveOffer">
                    {progress === null
                        ? "No useful changes found: stopped after 0 generations, before the first was fought to the end."
                        : `No useful changes found: ${generations(progress.generation)} completed, and nothing tried did better than your fleet as it is.`}
                </p>
            )}
            <Row>
                <Button id="evolve" title={TITLE} onClick={onEvolve}>
                    Evolve my doctrine
                </Button>
            </Row>
        </Section>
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
