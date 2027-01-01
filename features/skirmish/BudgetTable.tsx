import { styled } from "@linaria/react";
import type { CSSProperties, ReactNode } from "react";
import { enemyLimits, mostCores, opponentName, playerLimits, playerName, type Skirmish } from "~/scenarios/skirmish";
import { fleetBill, fleetDraftHulls, fleetReach, math, type Fleet } from "~/sim/index";
import type { Limits } from "~/skirmish/cards";
import { CardHand, ResourceWord } from "./Cards";

const Table = styled.table`
    width: 100%;
    border-collapse: collapse;

    /* The sides share what the labels leave equally, whatever their figures. */
    table-layout: fixed;

    col.labels {
        width: 3.2rem;
    }

    &.alone col.labels {
        width: 4.6rem;
    }

    th,
    td {
        padding: 0.1rem 0 0.1rem 0.6rem;
        vertical-align: baseline;
    }

    thead th {
        color: var(--colour-muted);
        font-weight: 400;
        text-align: right;
    }

    /* Small: read the first few times, then known by place. */
    tbody th {
        padding-left: 0;
        color: var(--colour-muted);
        font-size: 0.8em;
        font-weight: 400;
        text-align: left;
    }

    td {
        color: var(--colour-heading);
        text-align: right;
    }

    /* A line may break between what is used and its limit, never inside either. */
    td span,
    td small {
        white-space: nowrap;
    }

    td small {
        color: var(--colour-muted);
        font-size: inherit;
    }

    tr.over td.player {
        color: var(--colour-danger);
    }

    /* A bar behind the figure, filled to the share of the limit used. */
    td.filled {
        --bar-colour: var(--colour-primary-border);

        background: linear-gradient(
                to right,
                color-mix(in srgb, var(--bar-colour) 30%, transparent) calc(var(--used) * 100%),
                transparent 0
            )
            content-box;
    }

    td.filled.over {
        --bar-colour: var(--colour-danger);
    }

    tr.names td {
        padding-bottom: 0.3rem;
        overflow-wrap: anywhere;
    }

    /* A side's cards wrap within its own column, from its right edge like the figures above. */
    tr.cards th,
    tr.cards td {
        padding-top: 0.3rem;
        vertical-align: top;
    }

    /* The label's smaller text, dropped to sit level with "none" or a card's top. */
    tr.cards th {
        padding-top: calc(0.3rem + 0.15em);
    }

    tr.cards [role="group"] {
        justify-content: flex-end;
        margin: 0;
    }

    tr.cards p {
        margin: 0;
    }
`;

/** What a fleet uses of each limit, or null for one that cannot be priced. */
interface Used {
    readonly metal: number;
    readonly fuel: number;
    readonly build: number;
    readonly ships: number;
    /** The most cores any one of its ships has. */
    readonly cores: number;
    readonly spread: number;
}

/** Work in progress priced as it stands, so the figures move as it is built; null only for a fleet that cannot be laid out. */
function usedBy(fleet: Fleet): Used | null {
    try {
        const hulls = fleetDraftHulls(fleet);
        return { ...fleetBill(hulls), ships: hulls.length, cores: mostCores(hulls), spread: fleetReach(hulls) };
    } catch {
        return null;
    }
}

/** What share of the player's budget their fleet uses, of metal, fuel and build time; null for a fleet that cannot be priced. */
export function budgetUsed(skirmish: Skirmish): { readonly metal: number; readonly fuel: number; readonly build: number } | null {
    const used = usedBy(skirmish.player);
    if (used === null) return null;
    const limits = playerLimits(skirmish);
    const share = (key: "metal" | "fuel" | "build"): number => {
        const limit = limitOf(limits, key);
        return limit > 0 ? used[key] / limit : 0;
    };
    return { metal: share("metal"), fuel: share("fuel"), build: share("build") };
}

/** A figure in a row's unit; to `places` decimals where given, rounded to the nearest or the way `rounding` says. */
type Show = (n: number, places?: number, rounding?: "up" | "down") => string;

/** Figures in `size`s of `unit`: whole ones, or to a tenth, or two places below one so a small figure is not shown as 0. */
function inUnit(size: number, unit: string, whole = size === 1): Show {
    return (n, places, rounding) => {
        const v = n / size;
        if (places !== undefined) {
            const scale = [1, 10, 100, 1000][places]!;
            const scaled = v * scale;
            const at =
                (rounding === "up" ? Math.ceil(scaled - 1e-9) : rounding === "down" ? Math.floor(scaled + 1e-9) : math.round(scaled)) /
                scale;
            return `${at.toLocaleString("en-GB", { minimumFractionDigits: places, maximumFractionDigits: places })} ${unit}`;
        }
        if (whole) return `${math.round(v)} ${unit}`;
        return `${v.toLocaleString("en-GB", { maximumFractionDigits: v !== 0 && math.abs(v) < 1 ? 2 : 1 })} ${unit}`;
    };
}

/**
 * `used` and `limit` as `show` puts them; where `used` is over but would read the same, both to as many decimals as
 * tell them apart, up to three, `used` rounded up and `limit` down at the last, so it always reads as over.
 */
export function shownAgainst(show: Show, used: number, limit: number): { readonly used: string; readonly limit: string } {
    const plain = { used: show(used), limit: show(limit) };
    if (!(used > limit + 1e-9) || plain.used !== plain.limit) return plain;
    for (const places of [1, 2]) {
        const shown = { used: show(used, places), limit: show(limit, places) };
        if (shown.used !== shown.limit) return shown;
    }
    return { used: show(used, 3, "up"), limit: show(limit, 3, "down") };
}

/** One unit for a row, picked by its largest figure, so the two sides and their limits read alike. */
export const massUnit = (largest: number): Show => (largest >= 1000 ? inUnit(1000, "t") : inUnit(1, "kg"));
export const timeUnit = (largest: number): Show =>
    largest < 90 ? inUnit(1, "s") : largest < 5400 ? inUnit(60, "min", true) : inUnit(3600, "h");

const ROWS = [
    { key: "metal", unit: massUnit },
    { key: "fuel", unit: massUnit },
    { key: "build", unit: timeUnit },
    { key: "ships", unit: (): Show => (n) => String(n) },
    { key: "cores", unit: (): Show => (n) => String(n) },
    { key: "spread", unit: (): Show => inUnit(1, "m") },
    { key: "robots", unit: (): Show => (n) => String(n) },
] as const;

/** The rows the budget is spent on, drawn with a bar of how much is used. */
const BARRED: ReadonlySet<string> = new Set(["metal", "fuel", "build"]);

/** What share of its limit a figure uses, over 1 when it is over; null when it cannot be priced. */
function shareOf(used: number | null, limit: number): number | null {
    if (used === null) return null;
    if (limit > 0) return used / limit;
    return used > 1e-9 ? Infinity : 0;
}

/** A side's limit on a row; build time as the work its robots get through in it, which is what a fleet's build is. */
function limitOf(limits: Limits, key: (typeof ROWS)[number]["key"]): number {
    const robots = limits.robots ?? 1;
    if (key === "robots") return robots;
    if (key === "build") return limits.budget.build * robots;
    if (key === "cores") return limits.maxCores ?? Infinity;
    return key === "ships" ? limits.maxShips : key === "spread" ? limits.radius : limits.budget[key];
}

/** The metal something uses `of` what there is, kg, as a line of a budget; below 0, it gains that. `over` where there is not enough. */
export function MetalUsed({
    id,
    used,
    of,
    over = used > of,
}: {
    readonly id?: string;
    readonly used: number;
    readonly of: number;
    readonly over?: boolean;
}) {
    const shown = shownAgainst(massUnit(math.max(math.abs(used), of)), used, of);
    const share = math.max(0, math.min(shareOf(used, of)!, 1));
    return (
        <Table id={id} className="alone">
            <colgroup>
                <col className="labels" />
                <col />
            </colgroup>
            <tbody>
                <tr className={over ? "over" : undefined}>
                    <th scope="row">
                        <ResourceWord resource="metal" long />
                    </th>
                    <td className={`player filled${over ? " over" : ""}`} style={{ "--used": share } as CSSProperties}>
                        {used < 0 ? (
                            <span>{`${massUnit(-used)(-used)} gained`}</span>
                        ) : (
                            <>
                                <span>{shown.used}</span> <small>{`/ ${shown.limit}`}</small>
                            </>
                        )}
                    </td>
                </tr>
            </tbody>
        </Table>
    );
}

/** Both sides' limits, and what each fleet uses of them: the player's own, moved by their cards, and the enemy's. */
export interface BudgetTableProps {
    readonly skirmish: Skirmish;
    readonly id?: string;
    /** The enemy's column beside the player's, where comparing the two helps. */
    readonly enemy?: boolean;
    /** Each side's name, in a row above its figures. */
    readonly names?: { readonly player: ReactNode; readonly enemy: ReactNode };
    /** Each side's upgrade cards, in a row below its figures. */
    readonly cards?: { readonly player: readonly string[]; readonly enemy: readonly string[] };
}

export function BudgetTable({ skirmish, id, enemy = true, names, cards }: BudgetTableProps) {
    const player = { side: "player", used: usedBy(skirmish.player), limits: playerLimits(skirmish) } as const;
    const sides = enemy ? [player, { side: "enemy", used: usedBy(skirmish.enemy), limits: enemyLimits(skirmish) } as const] : [player];
    return (
        <Table id={id} className={enemy ? undefined : "alone"}>
            <colgroup>
                <col className="labels" />
                <col />
                {enemy && <col />}
            </colgroup>
            <thead>
                <tr>
                    <td />
                    <th scope="col">{skirmish.players === undefined ? "You" : playerName(skirmish)}</th>
                    {enemy && <th scope="col">{opponentName(skirmish) ?? "Enemy"}</th>}
                </tr>
            </thead>
            <tbody>
                {names !== undefined && (
                    <tr className="names">
                        <th scope="row">fleet</th>
                        <td id="playerName">{names.player}</td>
                        {enemy && <td id="enemyName">{names.enemy}</td>}
                    </tr>
                )}
                {/* Cores a ship are a row only where the skirmish sets a limit on them. */}
                {ROWS.filter(({ key }) => key !== "cores" || player.limits.maxCores !== undefined).map(({ key, unit }) => {
                    // How many robots build it is a limit only, nothing a fleet uses.
                    const usedOf = (used: Used | null): number | null => (key === "robots" || used === null ? null : used[key]);
                    const show = unit(math.max(...sides.flatMap(({ used, limits }) => [usedOf(used) ?? 0, limitOf(limits, key)])));
                    const mine = usedOf(player.used);
                    const over = mine !== null && mine > limitOf(player.limits, key) + 1e-9;
                    return (
                        <tr key={key} className={over ? "over" : undefined} data-over={over || undefined}>
                            <th scope="row">
                                {key === "metal" || key === "fuel" || key === "build" ? (
                                    <ResourceWord resource={key} long={!enemy} />
                                ) : key === "cores" ? (
                                    <abbr title="The most cores any one ship may have">cores</abbr>
                                ) : (
                                    key
                                )}
                            </th>
                            {sides.map(({ side, used, limits }) => {
                                const share = BARRED.has(key) ? shareOf(usedOf(used), limitOf(limits, key)) : null;
                                const shown =
                                    used === null || key === "robots" ? null : shownAgainst(show, usedOf(used)!, limitOf(limits, key));
                                return (
                                    <td
                                        key={side}
                                        className={share === null ? side : `${side} filled${share > 1 ? " over" : ""}`}
                                        style={share === null ? undefined : ({ "--used": math.min(share, 1) } as CSSProperties)}
                                    >
                                        {key === "robots" ? (
                                            <span>{show(limitOf(limits, key))}</span>
                                        ) : (
                                            <>
                                                <span>{shown === null ? "—" : shown.used}</span>{" "}
                                                <small>{`/ ${shown === null ? show(limitOf(limits, key)) : shown.limit}`}</small>
                                            </>
                                        )}
                                    </td>
                                );
                            })}
                        </tr>
                    );
                })}
                {cards !== undefined && (
                    <tr className="cards">
                        <th scope="row">cards</th>
                        <td>
                            <CardHand id="playerCards" ids={cards.player} empty="none" />
                        </td>
                        {enemy && (
                            <td>
                                <CardHand id="enemyCards" ids={cards.enemy} empty="none" />
                            </td>
                        )}
                    </tr>
                )}
            </tbody>
        </Table>
    );
}
