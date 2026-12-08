import { styled } from "@linaria/react";
import type { Debrief as Report } from "~/scenarios/debrief";

const Box = styled.details`
    margin: 0.4rem 0;

    summary {
        cursor: pointer;
    }

    p {
        margin: 0.3rem 0;
    }

    table {
        width: 100%;
        margin: 0.3rem 0;
        border-collapse: collapse;
        font-size: var(--font-size-small);
    }

    th {
        color: var(--colour-muted);
        font-weight: 400;
    }

    th,
    td {
        padding: 0.1rem 0.3rem;
        text-align: right;
        white-space: nowrap;
    }

    th:first-child,
    td:first-child {
        text-align: left;
    }
`;

const Halves = styled.span`
    display: inline-flex;
    width: 5rem;
    height: 0.5rem;
    overflow: hidden;
    border-radius: 2px;
    background: var(--colour-control-border);
    vertical-align: middle;

    span:first-child {
        background: var(--colour-primary-border);
    }
`;

const mj = (joules: number): string => (joules / 1e6).toFixed(joules < 1e7 ? 1 : 0);

/** What a side's ships did and had done to them in a round: its finding, each ship's shooting, and where each was hit. */
export function Debrief({ report }: { readonly report: Report }) {
    if (report.guns.length === 0 && report.hits.length === 0) return null;
    return (
        <Box id="debrief" open>
            <summary>Debrief</summary>
            {report.finding !== null && <p id="debriefFinding">{report.finding}</p>}
            {report.guns.length > 0 && (
                <table>
                    <thead>
                        <tr>
                            <th>shooting</th>
                            <th>shots</th>
                            <th title="Steps it did damage on, against its shots">hit</th>
                            <th title="Damage done to the enemy, megajoules">MJ</th>
                        </tr>
                    </thead>
                    <tbody>
                        {report.guns.map((record) => (
                            <tr key={record.ship}>
                                <td title={record.guns.map((gun) => `${gun.gun} ×${gun.shots}`).join(", ")}>{record.ship}</td>
                                <td>{record.shots}</td>
                                <td>{record.shots > 0 ? `${Math.round(Math.min(1, record.hits / record.shots) * 100)}%` : "—"}</td>
                                <td>{mj(record.damage)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
            {report.hits.length > 0 && (
                <table>
                    <thead>
                        <tr>
                            <th>hit</th>
                            <th title="Damage taken, megajoules">MJ</th>
                            <th title="How much landed on its fore half, against its aft">fore · aft</th>
                        </tr>
                    </thead>
                    <tbody>
                        {report.hits.map((hull) => (
                            <tr key={hull.ship}>
                                <td>{hull.ship}</td>
                                <td>{mj(hull.taken)}</td>
                                <td title={`${Math.round(hull.fore * 100)}% fore, ${Math.round(hull.aft * 100)}% aft`}>
                                    <Halves>
                                        <span style={{ width: `${hull.fore * 100}%` }} />
                                    </Halves>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </Box>
    );
}
