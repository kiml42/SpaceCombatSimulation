import { styled } from "@linaria/react";
import { useSampled } from "~/features/battle/useSampled";
import { sideName } from "~/features/battle/Verdict";
import { sidesOf, teamColour } from "~/render/teams";
import { tally, type CustomBattle } from "~/scenarios/customBattle";
import type { Decision } from "~/scenarios/decision";

const Side = styled.div`
    display: flex;
    gap: 0.4rem;
    align-items: center;
    margin-top: 0.4rem;
    color: var(--colour-heading);

    span:first-child {
        width: 0.8rem;
        height: 0.8rem;
        border-radius: 2px;
    }
`;

const Stats = styled.div`
    padding-left: 1.2rem;
    color: var(--colour-muted);
`;

const Outcome = styled.p`
    margin: 0.6rem 0 0;
    color: var(--colour-warning);
`;

const None = styled.p`
    margin: 0.2rem 0;
    color: var(--colour-faint);
`;

/**
 * How each side of a custom battle is doing, and who won, by the decision the
 * Simulator shares with the skirmish (`decided`), while the battle goes on.
 */
export function Sides({ current, decided }: { readonly current: () => CustomBattle | null; readonly decided: () => Decision | null }) {
    // Read again a few times a second: the table is to read, not an animation.
    useSampled(() => current()?.world.tick ?? -1);
    const battle = current();
    const now = battle === null ? [] : tally(battle, battle.start.length);
    const sides = sidesOf(battle?.liveries);
    const decision = battle === null ? null : decided();
    const who = (team: number): string => sideName(team, sides, battle?.setup.fleets[team]?.name);
    const result =
        decision === null ? null : `${decision.winner < 0 ? "A draw" : `${who(decision.winner)} wins`} at ${decision.time.toFixed(1)} s.`;

    if (battle === null || battle.start.length === 0) return <None id="sides">No fleets yet.</None>;
    return (
        <section id="sides" aria-label="Sides">
            {battle.start.map((start, i) => {
                const side = now[i]!;
                const lost = start.mass > 0 ? (1 - side.mass / start.mass) * 100 : 0;
                return (
                    <div key={i}>
                        <Side>
                            <span style={{ background: teamColour(i, sides) }} />
                            <span>{battle.setup.fleets[i]?.name ?? `Side ${i + 1}`}</span>
                        </Side>
                        <Stats>
                            {side.ships}/{side.had} ships · {side.armed} armed · {side.mobile} mobile · {Math.round(lost)}% of mass lost
                        </Stats>
                    </div>
                );
            })}
            {result !== null && (
                <Outcome id="outcome" role="status">
                    {result} The battle plays on past it, so the figures above may have moved since.
                </Outcome>
            )}
        </section>
    );
}
