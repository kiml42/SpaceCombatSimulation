import { styled } from "@linaria/react";
import type { EditorDocument } from "~/editor/document";
import { buildTime, designStats, megajoules, megawatts, type Envelopes } from "~/editor/stats";
import { inReachDesign, moduleOutline, radiansToDegrees, type Fleet, type ShipDesign } from "~/sim/index";
import { outlook } from "~/editor/outlook";
import type { RefitMetal } from "~/editor/refitMetal";
import { MetalUsed } from "~/features/skirmish/BudgetTable";
import { designWarnings, isIgnored } from "~/editor/warnings";
import { Button } from "~/ui/buttons/Button";
import { WarningList } from "~/ui/dialogs/WarningList";
import { numbers } from "./shipFields";

export const Figures = styled.table`
    width: 100%;
    border-collapse: collapse;

    th {
        padding: 0.1rem 0.6rem 0.1rem 0;
        color: var(--colour-muted);
        font-weight: 400;
        text-align: left;
        vertical-align: top;
    }

    td {
        padding: 0.1rem 0;
        color: var(--colour-heading);
        text-align: right;
    }

    /* A part of the row above: its fuel and metal under the mass. */
    tr.sub th {
        padding-left: 1rem;
    }
`;

const Ok = styled.p`
    margin: 0;
    color: var(--colour-ok);
`;

const Warn = styled.div`
    margin: 0;
    color: var(--colour-warning);

    p {
        margin: 0;
    }

    ul {
        margin: 0.3rem 0 0;
        padding-left: 1.1rem;
    }

    li {
        margin-bottom: 0.2rem;
        overflow-wrap: anywhere;
    }
`;

const Note = styled.div`
    color: var(--colour-muted);

    p {
        margin: 0.4rem 0 0;
    }

    ul {
        margin: 0.3rem 0 0;
        padding-left: 1.1rem;
    }
`;

const None = styled.p`
    margin: 0;
    color: var(--colour-muted);
`;

/** How long and wide the hull is along its bow and across it, metres. */
function extent(design: ShipDesign): { length: number; width: number } {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const corners: number[] = [];
    for (const module of design.modules) {
        const count = moduleOutline(module.spec, corners);
        for (let k = 0; k < count * 2; k += 2) {
            minX = Math.min(minX, corners[k]!);
            maxX = Math.max(maxX, corners[k]!);
            minY = Math.min(minY, corners[k + 1]!);
            maxY = Math.max(maxY, corners[k + 1]!);
        }
    }
    return maxX >= minX ? { length: maxX - minX, width: maxY - minY } : { length: 0, width: 0 };
}

type Row = readonly [name: string, value: string, sub?: boolean];

function Rows({ rows }: { readonly rows: readonly Row[] }) {
    return (
        <Figures>
            <tbody>
                {rows.map(([name, value, sub]) => (
                    <tr key={name} className={sub === true ? "sub" : undefined}>
                        <th>{name}</th>
                        <td>{value}</td>
                    </tr>
                ))}
            </tbody>
        </Figures>
    );
}

/** Names on one line; a value too long for the panel wraps at its spaces, as the fleet editor's do. */
const Stats = styled.div`
    th {
        white-space: nowrap;
    }
`;

const More = styled.details`
    margin-top: 0.4rem;

    > summary {
        color: var(--colour-muted);
        cursor: pointer;
    }
`;

/** What the ship works out to, the figures a design is judged by first and the rest folded away. */
export function ShipStats({
    doc,
    envelope,
    against = null,
}: {
    readonly doc: EditorDocument;
    readonly envelope: Envelopes | null;
    /** The skirmish's enemy, and how far apart a round sets the fleets out, m: what to predict against. */
    readonly against?: { readonly enemy: Fleet; readonly range: number } | null;
}) {
    const design = doc.view.design;
    if (design === null || envelope === null) {
        return (
            <div id="stats">
                <None>{doc.view.underivable ?? "Nothing to measure yet."}</None>
            </div>
        );
    }
    const s = designStats(inReachDesign(design), envelope);
    const size = extent(design);
    const turn = (rate: number): string => numbers(radiansToDegrees(rate), 1);
    const main: Row[] = [
        ["Mass", `${numbers(s.mass / 1000, 1)} t`],
        ["fuel", `${numbers(s.fuel / 1000, 1)} t`, true],
        ["hold metal", `${numbers(s.metal / 1000, 1)} t`, true],
        ["Build time", buildTime(s.bill.build)],
        ["Burn", Number.isFinite(s.endurance) ? `${numbers(s.endurance, 0)} s` : "no engines"],
        ["Δv", `${(s.deltaV / 1000).toFixed(1)} km/s`],
        ["Rounds", s.mainRounds === null ? "none" : `${numbers(s.mainRounds.rounds, 0)} × ${numbers(s.mainRounds.roundMass, 1)} kg`],
        ["Power", megawatts(s.generation)],
        ["Stored", megajoules(s.storageAtStart)],
        ["Turn 180°", Number.isFinite(s.turnAbout) ? `${numbers(s.turnAbout, 1)} s` : "cannot"],
    ];
    const more: Row[] = [
        ["Turn L / R", `${turn(s.turnLeft)} / ${turn(s.turnRight)} °/s²`],
        ["Inertia", `${numbers(s.inertia / 1000, 0)} t·m²`],
        ["Modules", `${s.moduleCount}`],
        ["engines", `${s.engineCount}`, true],
        ["weapons", `${s.turrets.length}`, true],
        ["Size L × W", `${numbers(size.length, 1)} × ${numbers(size.width, 1)} m`],
        ["Radius", `${numbers(s.radius, 1)} m`],
        ["Accel F / A", `${numbers(s.accelFore, 2)} / ${numbers(s.accelAft, 2)} m/s²`],
        ["Accel P / S", `${numbers(s.accelPort, 2)} / ${numbers(s.accelStarboard, 2)} m/s²`],
    ];
    if (against !== null) {
        // Rough, from formulas, with the enemy standing still: for the next battle to confirm or overturn.
        const seen = outlook(design, s.accelFore, against.enemy, against.range);
        const by = seen.reach - seen.enemyReach;
        main.push(
            [
                `Reach vs ${against.enemy.name}`,
                Math.abs(by) < 1
                    ? "the same as its longest"
                    : `${numbers(Math.abs(by), 0)} m ${by > 0 ? "further" : "shorter"} than its longest`,
            ],
            [
                "Closes to its band",
                seen.closes === null ? "cannot" : `in about ${numbers(seen.closes, 0)} s, to ${numbers(seen.band, 0)} m`,
            ],
        );
    }
    return (
        <Stats id="stats">
            <Rows rows={main} />
            <More id="moreStats">
                <summary>More</summary>
                <Rows rows={more} />
            </More>
        </Stats>
    );
}

/**
 * What is wrong with the layout, listed rather than refused; what flies but badly or does nothing, each to ignore; and
 * what a file carried that nothing reads. `blocks` are what stop it fighting beyond the layout itself, as a skirmish's limits.
 */
export function ShipProblems({
    doc,
    envelope,
    blocks = [],
    ready,
    onIgnore,
    onShow,
}: {
    readonly doc: EditorDocument;
    readonly envelope: Envelopes | null;
    readonly blocks?: readonly string[];
    /** Where nothing stops it launching, what to do next with it. */
    readonly ready?: string;
    /** Ignore the warnings with these texts until they get worse, or stop ignoring them. */
    readonly onIgnore: (texts: readonly string[], ignore: boolean) => void;
    /** Move the view to these drawn modules, which their problem highlights, to see which it is about. */
    readonly onShow: (modules: readonly number[]) => void;
}) {
    const { warnings, design } = doc.view;
    const problems = [...doc.view.problems, ...blocks];
    // A skirmish's blocks come after the layout's problems, and are about no module.
    const modulesOf = (i: number): readonly number[] => doc.view.problemModules[i] ?? [];
    const flagged = designWarnings(design, envelope, doc.view.faulty).map((warning) => ({
        key: warning.text,
        text: warning.text,
        ignored: isIgnored(warning, doc.blueprint.ignoredWarnings),
    }));
    const live = flagged.filter((warning) => !warning.ignored).length;
    const ignored = flagged.length - live;
    return (
        <div id="problems">
            <Warn id="refusal" role="status">
                {doc.refusal !== null && <p>{doc.refusal}</p>}
            </Warn>
            {problems.length > 0 ? (
                <Warn>
                    <p>{`${problems.length} problem${problems.length > 1 ? "s" : ""}`}</p>
                    <ul>
                        {problems.map((problem, i) => (
                            // Two faults can read alike, two copies of a part overlapping two others.
                            <li key={i}>
                                {problem.charAt(0).toUpperCase() + problem.slice(1)}
                                {modulesOf(i).length > 0 && (
                                    <>
                                        {" "}
                                        <Button
                                            data-show-problem={i}
                                            title="Move the view to what this is about, which is highlighted"
                                            aria-label={`Show where: ${problem}`}
                                            onClick={() => onShow(modulesOf(i))}
                                        >
                                            Show
                                        </Button>
                                    </>
                                )}
                            </li>
                        ))}
                    </ul>
                </Warn>
            ) : live > 0 ? (
                <None>No problems stop it launching, but it has warnings.</None>
            ) : ignored > 0 ? (
                <None>No problems stop it launching, and its warnings are ignored.</None>
            ) : (
                <Ok>No problems — this layout would fly.</Ok>
            )}
            {problems.length === 0 && ready !== undefined && <Ok id="ready">{ready}</Ok>}
            {flagged.length > 0 && (
                <Note id="warnings">
                    <p>
                        {`${flagged.length} warning${flagged.length > 1 ? "s" : ""}`}
                        {ignored > 0 && `, ${ignored} ignored`}
                    </p>
                    <WarningList items={flagged} onIgnore={onIgnore} />
                </Note>
            )}
            {warnings.length > 0 && (
                <Note>
                    <p>Kept as written, and saved and exported with the ship:</p>
                    <ul>
                        {warnings.map((warning) => (
                            <li key={warning}>{warning}</li>
                        ))}
                    </ul>
                </Note>
            )}
        </div>
    );
}

/** A ship already built to the design as it was opened, or as it is in a battle, refitted to this one: what is built and taken down. */
const weight = (kg: number): string => (kg < 1000 ? `${Math.ceil(kg)} kg` : `${numbers(kg / 1000, 1)} t`);

/** What to warn a player of before they send for a refit that would go as `metal` has it; null where there is plenty. */
export function metalWarning({ short, shells }: RefitMetal): string | null {
    if (short > 0) return `Not enough metal to finish this: ${weight(short)} short. It would stop part built until you salvage more.`;
    if (shells === null || !shells.few) return null;
    if (shells.count === 0) return "This would use up the metal your guns make shells from.";
    return `This would leave metal for only ${shells.count} ${shells.count === 1 ? "shell" : "shells"}.`;
}

/** How many modules a refit adds and removes, and where the drawing shows them, how. */
function changes(added: number, removed: number, shown: boolean): string {
    const modules = (n: number): string => `${n} ${n === 1 ? "module" : "modules"}`;
    const parts: string[] = [];
    if (added > 0) parts.push(`${modules(added)} added${shown ? " (green)" : ""}`);
    if (removed > 0) parts.push(`${added > 0 ? removed : modules(removed)} removed${shown ? " (dashed)" : ""}`);
    return parts.join(", ");
}

export interface ShipRefitProps {
    readonly doc: EditorDocument;
    readonly inBattle?: boolean;
    /** Whether the drawing shows it. */
    readonly shown: boolean;
    /** What it does to the metal of the ship it is for; null where that is not known. */
    readonly metal?: RefitMetal | null;
}

export function ShipRefit({ doc, inBattle = false, shown, metal = null }: ShipRefitProps) {
    const refit = doc.refit;
    if (refit === null) return null;
    return (
        <section id="refitSection">
            <h2>Refit</h2>
            <div id="refit">
                <p>{`${inBattle ? "" : "Since it was opened: "}${changes(refit.built.length, refit.takenDown.length, shown)}`}</p>
                {refit.refused === null && metal !== null && (
                    <MetalUsed id="refitMetal" used={metal.needed - metal.salvaged} of={metal.aboard} over={metal.short > 0} />
                )}
                {refit.refused !== null ? (
                    <Warn>
                        <p>{`It could not be refitted: ${refit.refused}.`}</p>
                    </Warn>
                ) : (
                    !refit.bay && (
                        <Warn>
                            <p>It has no robot bay, so a refit to it could never be finished.</p>
                        </Warn>
                    )
                )}
            </div>
        </section>
    );
}
