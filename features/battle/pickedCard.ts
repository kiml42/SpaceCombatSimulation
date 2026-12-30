import type { ShipStanding } from "~/scenarios/decision";
import { teamColour, teamName, type Sides } from "~/render/teams";
import { shotMetal, Unarmed, type ShipView, type Snapshot } from "~/sim/index";
import { viewOf } from "~/render/picking";
import { outLine } from "./standingText";

/** What the card for the picked ships says: plain data, so it can be compared as text. */
export interface PickedCard {
    readonly title: string;
    /** The side's colour, where they are all of one side. */
    readonly colour?: string | undefined;
    readonly lines: readonly string[];
    /** Which of `lines` warn, as being out of the fight or ramming does. */
    readonly warn?: readonly number[];
}

/** A share, 0 to 1, as a whole percentage. */
function percent(share: number): string {
    return `${Math.round(share * 100)}%`;
}

function metres(m: number): string {
    return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m.toFixed(0)} m`;
}

const STORES = ["fuel", "metal", "charge"] as const;

/**
 * How much of its hull and each store a ship has left, against the ship as built: a module knocked
 * off counts as none left, where measured against what is still there it would drop out of both sides.
 */
export function storesLine(ship: ShipView, rounds: number | null): string {
    const built = (ship.blueprint ?? ship.currentStructure).modules;
    const whole = { hull: 0, fuel: 0, metal: 0, charge: 0 };
    for (const { stats } of built) {
        whole.hull += stats.hitPoints;
        for (const kind of STORES) whole[kind] += stats[kind];
    }
    const modules = ship.currentStructure.modules;
    const left = { hull: 0, fuel: 0, metal: 0, charge: 0 };
    for (let m = 0; m < modules.length; m++) {
        if (ship.drawn !== undefined && ship.drawn.length > 0 && ship.drawn[m] !== true) continue;
        const stats = modules[m]!.stats;
        left.hull += stats.hitPoints * (ship.integrity[m] ?? 1);
        for (const kind of STORES) left[kind] += stats[kind] * (ship[kind]?.[m] ?? 1);
    }
    // A redesign still being built can have more there than the design it is built to.
    const share = (kind: keyof typeof whole): number => Math.min(1, left[kind] / whole[kind]);
    const parts = whole.hull > 0 ? [`hull ${percent(share("hull"))}`] : [];
    for (const kind of STORES) if (whole[kind] > 0) parts.push(`${kind} ${percent(share(kind))}`);
    if (rounds !== null) parts.push(rounds === 1 ? "1 round" : `${rounds} rounds`);
    return parts.join(" · ");
}

/** What a ship is fighting, or ramming, ship `target` in the simulation, by name, and how far off. */
function fightingLine(ship: ShipView, shown: Snapshot, target: number | undefined, sides?: Sides): string | null {
    // By ship rather than body: ships hooked together share one.
    const them = target === undefined || target < 0 ? null : viewOf(shown, target);
    if (them === null) return null;
    const name = `${teamName(them.team, sides)} ${them.name ?? them.serial}`.trim();
    const verb = ship.doing === "ram" ? "Ramming" : "Fighting";
    return `${verb} ${name} · ${metres(Math.sqrt((them.x - ship.x) ** 2 + (them.y - ship.y) ** 2))}`;
}

/** What leaves a ship nothing to fire whatever its stores: its core out, or its guns gone. */
const DISARMED: ReadonlySet<Unarmed> = new Set([Unarmed.NoCore, Unarmed.Wrecked, Unarmed.Unfitted]);

/**
 * The card for the ships picked: for one, its side, name and design, how much of
 * its hull and stores are left, whether it is out of the fight and why, and what
 * it is fighting (`target`, a ship index); for several, how many of each design.
 */
export function pickedCard(
    ships: readonly ShipView[],
    shown: Snapshot,
    standing: ShipStanding | null,
    sides?: Sides,
    target?: number,
): PickedCard | null {
    const flown = ships.filter((ship) => ship.team >= 0 && ship.rock === undefined && ship.probe !== true);
    if (flown.length === 0) return null;
    const team = flown[0]!.team;
    const colour = flown.every((ship) => ship.team === team) ? teamColour(team, sides) : undefined;
    if (flown.length > 1) {
        const count = new Map<string, number>();
        for (const ship of flown) {
            const design = (ship.blueprint ?? ship.currentStructure).name;
            count.set(design, (count.get(design) ?? 0) + 1);
        }
        const designs = [...count].map(([design, n]) => `${n} ${design}`).join(" · ");
        return { title: `${flown.length} ships picked`, colour, lines: [designs] };
    }
    const ship = flown[0]!;
    const name = standing?.name ?? ship.name ?? String(ship.serial);
    const design = (ship.blueprint ?? ship.currentStructure).name;
    // Rounds only for a ship with a mount that fires casings: beams and lances have none to run out of,
    // and with its guns or core out, what it could load matters no more.
    const shells = ship.currentStructure.turrets.some((mount) => shotMetal(mount.gun) > 0);
    const disarmed = standing !== null && DISARMED.has(standing.unarmed);
    const lines = [storesLine(ship, standing !== null && shells && !disarmed ? standing.rounds : null)];
    const warn: number[] = [];
    // One built with nothing to shoot was never in the fight to be out of.
    const unarmed =
        standing !== null && standing.unarmed !== Unarmed.None && (standing.unarmed !== Unarmed.Unfitted || standing.armedAtLaunch);
    // Nor is one that will ram with its guns gone: its hull is a weapon yet.
    const rams =
        standing !== null &&
        standing.unarmed !== Unarmed.NoCore &&
        standing.immobile === Unarmed.None &&
        (ship.doing === "ram" || (ship.doctrine?.approach.ramRadii ?? 0) > 0);
    if (ship.isDerelict) lines.push("Wreckage: its core is gone");
    else if (unarmed && !rams) {
        warn.push(lines.length);
        lines.push(`Out of the fight: ${outLine(standing)}`);
    } else if (unarmed) {
        warn.push(lines.length);
        lines.push(`${outLine(standing)}: it will ram`);
    }
    if (ship.refitting === true) lines.push("being refitted");
    const fighting = fightingLine(ship, shown, target, sides);
    if (fighting !== null) {
        if (ship.doing === "ram") warn.push(lines.length);
        lines.push(fighting);
    }
    return { title: `${teamName(team, sides)} ${name} · ${design}`, colour, lines, warn };
}
