import { styled } from "@linaria/react";
import { teamName, type Sides } from "~/render/teams";
import { QUIET_TIME, type Decision } from "~/scenarios/decision";

const Card = styled.div`
    position: absolute;
    top: 0;
    left: 50%;
    transform: translateX(-50%);
    padding: 0.4rem 0.9rem;
    border: 1px solid var(--colour-border);
    border-top: 0;
    border-bottom-width: 3px;
    background: #0b0f16d9;
    text-align: center;
    pointer-events: none;

    strong {
        display: block;
        color: var(--colour-heading);
    }

    span {
        color: var(--colour-muted);
        font-size: 0.85rem;
    }
`;

/** What a decided battle is called: who won, or a draw, and when and why. */
export interface VerdictLines {
    readonly title: string;
    readonly detail: string;
}

/** A side as a result names it: by its colour, grey beyond the fourth, after its fleet's name where it has one. */
export function sideName(team: number, sides: Sides, fleet?: string): string {
    const colour = team < 4 ? teamName(team, sides) : "Grey";
    return fleet === undefined ? colour : `${fleet} (${colour.toLowerCase()})`;
}

/** `decision` in words, each side called what `name` gives it. */
export function verdictLines(decision: Decision, name: (team: number) => string, quietTime = QUIET_TIME): VerdictLines {
    const at = `Decided at ${decision.time.toFixed(0)} s`;
    if (decision.winner < 0) {
        const why =
            decision.reason === "disarmed"
                ? "no side can fight on"
                : decision.reason === "quiet"
                  ? "every side stopped firing at once"
                  : "time ran out";
        return { title: "Draw", detail: `${at}: ${why}.` };
    }
    const why = decision.reason === "disarmed" ? "no other side can fight on" : `every other side went ${quietTime} s without firing`;
    return { title: `${name(decision.winner)} wins`, detail: `${at}: ${why}.` };
}

/**
 * Who won a battle, once it is decided, drawn small over the top of it: the
 * battle plays on beneath. `colour` is the winner's, along its foot.
 */
export function Verdict({ lines, colour }: { readonly lines: VerdictLines | null; readonly colour?: string | undefined }) {
    if (lines === null) return null;
    return (
        <Card id="verdict" role="status" aria-label="Result" style={colour === undefined ? undefined : { borderBottomColor: colour }}>
            <strong>{lines.title}</strong>
            <span>{lines.detail}</span>
        </Card>
    );
}
