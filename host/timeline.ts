import { Snapshot, type Fleet, type Livery } from "../sim/index.js";
import { fitScale } from "../render/camera.js";
import { sidesOf, teamColour } from "../render/teams.js";
import { chains, fleetOf, losingPlayer, type Chain, type History, type MatchRow } from "../scenarios/history.js";
import { enemyChanges, meanRadius } from "../skirmish/enemyChange.js";
import { compareTries, tryBefore } from "../skirmish/tryOutcome.js";
import { enemyTitle, lineName } from "../skirmish/lineage.js";
import { cardPile, HELD_SCALE } from "./cardFace.js";
import { drawCentredNow, formationSnapshot, kindSnapshot, pictureOf, picturesStarted, type Picture } from "./fleetPicture.js";
import { zoomsTo } from "./pictureZoom.js";

/**
 * The skirmish's timeline: every match, newest first, each side drawn as the
 * Evolution route draws a combatant, the player's side stamped with how it
 * did. A run of matches the same side lost folds away to one line, but for
 * the run still being fought.
 */

/** One kind of ship, and a whole fleet, as drawn in a row, CSS pixels. */
const KIND_WIDTH = 56;
const KIND_HEIGHT = 34;
const FORMATION_WIDTH = 64;
const FORMATION_HEIGHT = 40;
/** Fleets drawn and kept, so a long history does not compile every design it ever held. */
const PICTURES_KEPT = 200;
/** Pictures drawn and kept, to copy rather than draw again. */
const DRAWINGS_KEPT = 500;
/** How long a slice of drawing pictures runs, ms, before the page has a turn. */
const DRAW_SLICE_MS = 30;

export interface TimelineActions {
    watch(row: MatchRow, player: Fleet, enemy: Fleet): void;
    /** Save `fleet` to the library, giving the name it was saved under. */
    save(fleet: Fleet): string;
    exportFleet(fleet: Fleet): void;
}

export interface Timeline {
    /** Show a history; `leading` if its newest row is only the enemy leading a generation still being fought. */
    show(history: History, leading?: boolean, line?: string, players?: readonly [string, string]): void;
}

export function timeline(box: HTMLElement, actions: TimelineActions): Timeline {
    const pictures = new Map<string, Picture>();
    const scratch = new Snapshot();
    /** Folded runs opened, by where they start, so a redraw keeps them open. */
    const opened = new Set<number>();
    let history: History | null = null;
    /** The row of the enemy leading a generation still being fought, drawn without a stamp. */
    let leadingRow: MatchRow | null = null;
    /** The enemy's line, where the skirmish names it. */
    let line: string | undefined;
    /** The players' names, in a two-player skirmish. */
    let players: readonly [string, string] | undefined;
    /** Who flew a row's side `which`, in a two-player skirmish. */
    const flownBy = (row: MatchRow, which: 0 | 1): string | null =>
        players === undefined || row.turn === undefined ? null : players[which === 0 ? row.turn : 1 - row.turn]!;

    const picture = (id: string, fleet: Fleet): Picture => {
        let held = pictures.get(id);
        if (held === undefined) {
            held = pictureOf(fleet);
            pictures.set(id, held);
            if (pictures.size > PICTURES_KEPT) pictures.delete(pictures.keys().next().value!);
        }
        return held;
    };

    const ratio = (): number => window.devicePixelRatio || 1;
    const canvas = (width: number, height: number): HTMLCanvasElement => {
        const made = document.createElement("canvas");
        made.width = Math.round(width * ratio());
        made.height = Math.round(height * ratio());
        made.style.width = `${width}px`;
        made.style.height = `${height}px`;
        return made;
    };

    // A big fleet takes tens of ms to draw, and a long run shows it on many rows: each picture is drawn once,
    // a slice at a time so the page stays responsive, and copied to every canvas that shows it.
    const drawings = new Map<string, HTMLCanvasElement>();
    const waiting = new Map<string, { make: (into: Snapshot) => Snapshot; scale: number; livery?: Livery; into: HTMLCanvasElement[] }>();
    let drawing = false;
    const paint = (into: HTMLCanvasElement, key: string, make: (into: Snapshot) => Snapshot, scale: number, livery?: Livery): void => {
        const keyed = `${key} ${into.width}×${into.height}`;
        const kept = drawings.get(keyed);
        if (kept !== undefined) {
            into.getContext("2d")?.drawImage(kept, 0, 0);
            return;
        }
        const wait = waiting.get(keyed);
        if (wait !== undefined) wait.into.push(into);
        else waiting.set(keyed, { make, scale, ...(livery === undefined ? {} : { livery }), into: [into] });
        if (!drawing) {
            drawing = true;
            void picturesStarted().then((started) => (started ? drawSome() : (drawing = false)));
        }
    };
    const drawSome = (): void => {
        const until = performance.now() + DRAW_SLICE_MS;
        for (const [keyed, { make, scale, livery, into }] of waiting) {
            if (performance.now() > until) {
                setTimeout(drawSome, 0);
                return;
            }
            const drawn = document.createElement("canvas");
            drawn.width = into[0]!.width;
            drawn.height = into[0]!.height;
            if (!drawCentredNow(drawn, make, scale, livery)) break;
            waiting.delete(keyed);
            drawings.set(keyed, drawn);
            if (drawings.size > DRAWINGS_KEPT) drawings.delete(drawings.keys().next().value!);
            for (const each of into) each.getContext("2d")?.drawImage(drawn, 0, 0);
        }
        drawing = false;
    };

    /** One side of a match: the player's stamp, its name and version, its pictures and what can be done with it. */
    const side = (row: MatchRow, which: 0 | 1, scales: { kind: number; formation: number }): HTMLElement => {
        const out = document.createElement("div");
        out.className = "combatant";
        // Only the player's side is stamped, so a stamp reads as how the player did. With two
        // players, read by either, the winner's side is: who won does not depend on whose turn it is.
        const stamp = document.createElement("span");
        if (row !== leadingRow && flownBy(row, which) !== null) {
            if (row.winner === which || (row.winner < 0 && which === 0)) {
                stamp.className = `stamp ${row.winner < 0 ? "drew" : "won"}`;
                stamp.textContent = row.winner < 0 ? "DRAW" : "WON";
            }
        } else if (which === 0 && row !== leadingRow) {
            const won = row.winner === 0;
            stamp.className = `stamp ${won ? "won" : row.winner < 0 ? "drew" : "beaten"}`;
            stamp.textContent = won ? "VICTORY" : row.winner < 0 ? "DRAW" : "DEFEAT";
        }
        const name = document.createElement("div");
        name.className = "who";
        const swatch = document.createElement("span");
        swatch.className = "swatch";
        const fleets = [row.player, row.enemy].map((each) => (history === null ? null : fleetOf(history, each)));
        swatch.style.background = teamColour(which, sidesOf(fleets.map((fleet) => fleet?.livery)));
        const lineIs = line ?? lineName(history?.rows[0]?.seed ?? row.seed);
        // An answer is a new enemy of the line, bred from the one before.
        const by = flownBy(row, which);
        const title =
            by !== null
                ? `${by}'s fleet`
                : which === 0
                  ? `Your fleet v${row.playerVersion}`
                  : `${enemyTitle(lineIs, row.enemyVersion)}${row.kind === "answer" && row.enemyVersion > 1 ? `, bred from ${enemyTitle(lineIs, row.enemyVersion - 1)}` : ""}`;
        const label = document.createElement("b");
        label.textContent = title;
        const named = document.createElement("span");
        named.className = "muted";
        const ships = which === 0 ? row.playerShips : row.enemyShips;
        named.textContent = ` ${which === 0 ? row.playerName : row.enemyName} · ${ships} ship${ships === 1 ? "" : "s"}`;
        name.append(swatch, label, named);
        out.append(stamp, name);

        const id = which === 0 ? row.player : row.enemy;
        const fleet = history === null ? null : fleetOf(history, id);
        if (fleet === null || id === null) {
            const gone = document.createElement("div");
            gone.className = "muted";
            gone.textContent = "Not kept, to make room.";
            out.append(gone);
            return out;
        }
        const drawn = picture(id, fleet);
        const pictures = document.createElement("div");
        pictures.className = "pictures";
        const whole = canvas(FORMATION_WIDTH, FORMATION_HEIGHT);
        whole.title = "how it is arranged: click to see it bigger";
        // The enemy as it sets out in the battle, facing the player's fleet.
        const turned = which === 1;
        paint(
            whole,
            `${id} ${turned} formation ${scales.formation}`,
            (into) => formationSnapshot(drawn, into, turned),
            scales.formation,
            drawn.livery,
        );
        zoomsTo(
            whole,
            `${which === 0 ? row.playerName : row.enemyName}, as it is arranged`,
            (into) => formationSnapshot(drawn, into, turned),
            drawn.livery,
        );
        pictures.append(whole);
        for (const [k, kind] of drawn.kinds.entries()) {
            const tile = document.createElement("span");
            tile.className = "kind";
            const hull = canvas(KIND_WIDTH, KIND_HEIGHT);
            hull.title = `${kind.name}: click to see it bigger`;
            paint(hull, `${id} ${turned} kind ${k} ${scales.kind}`, (into) => kindSnapshot(kind, into, turned), scales.kind, kind.livery);
            zoomsTo(hull, kind.name, (into) => kindSnapshot(kind, into, turned), kind.livery);
            tile.append(hull);
            if (kind.count > 1) {
                const count = document.createElement("span");
                count.className = "count";
                count.textContent = `×${kind.count}`;
                tile.append(count);
            }
            pictures.append(tile);
        }
        const buttons = document.createElement("span");
        buttons.className = "row-buttons";
        const saveButton = document.createElement("button");
        saveButton.textContent = "Save";
        saveButton.title = "Save this fleet to your library";
        const saved = document.createElement("span");
        saved.className = "saved";
        saved.setAttribute("role", "status");
        saveButton.addEventListener("click", () => {
            saved.textContent = `Saved to your fleets as ${actions.save(fleet)}`;
        });
        const exportButton = document.createElement("button");
        exportButton.textContent = "Export";
        exportButton.title = "Download this fleet as a file";
        exportButton.addEventListener("click", () => actions.exportFleet(fleet));
        buttons.append(saveButton, exportButton, saved);
        out.append(pictures, buttons);
        return out;
    };

    const what = (row: MatchRow): string => {
        if (row.kind === "try") return `Round ${row.round}`;
        if (row === leadingRow) return `Round ${row.round} · evolving, generation ${row.generation ?? "?"}, leading so far`;
        if (row.kind === "search") return `Round ${row.round} · evolving, generation ${row.generation ?? "?"}`;
        return `Round ${row.round} · the enemy's answer`;
    };

    const matchRow = (row: MatchRow, scales: { kind: number; formation: number }): HTMLElement => {
        const out = document.createElement("div");
        out.className = row === leadingRow ? "match leading" : `match ${row.winner === 0 ? "player-won" : "enemy-won"}`;
        const head = document.createElement("div");
        head.className = "match-head";
        const label = document.createElement("span");
        label.textContent = what(row);
        if (row.kind === "search") label.title = "Fought under evolution's rules: up to 180 s, the side ahead then taken to win.";
        head.append(label);
        const player = history === null ? null : fleetOf(history, row.player);
        const enemy = history === null ? null : fleetOf(history, row.enemy);
        if (player !== null && enemy !== null) {
            const watch = document.createElement("button");
            watch.textContent = "Watch";
            watch.title = "Fight this match again on the battle view";
            watch.addEventListener("click", () => actions.watch(row, player, enemy));
            head.append(watch);
        }
        out.append(head);
        if (row.card !== undefined) out.append(cardLine(row));
        if (row.kind === "answer" && enemy !== null) {
            const change = changeLine(row, enemy);
            if (change !== null) out.append(change);
        }
        if (row.kind === "try") {
            const before = tryBefore(history!.rows, history!.rows.indexOf(row));
            const said = before === null ? null : compareTries(row, before);
            if (said !== null) {
                const line = document.createElement("p");
                line.className = "match-change";
                line.textContent = said;
                out.append(line);
            }
        }
        out.append(side(row, 0, scales), side(row, 1, scales));
        return out;
    };

    /** The card picked before a try, or drawn by the enemy after a generation. */
    const cardLine = (row: MatchRow): HTMLElement => {
        const line = document.createElement("div");
        line.className = "match-card";
        const said = document.createElement("span");
        said.className = "muted";
        said.textContent = row.kind === "try" ? `${flownBy(row, 0) ?? "You"} picked` : "The enemy drew";
        line.append(said, cardPile(row.card!, HELD_SCALE));
        return line;
    };

    /** What the answer changed from the enemy last fought before it, or null if that is not kept. */
    const changeLine = (row: MatchRow, enemy: Fleet): HTMLElement | null => {
        const rows = history!.rows;
        let i = rows.indexOf(row) - 1;
        while (i >= 0 && rows[i]!.kind !== "try") i--;
        const beaten = i < 0 ? null : fleetOf(history!, rows[i]!.enemy);
        const player = i < 0 ? null : fleetOf(history!, rows[i]!.player);
        if (beaten === null || player === null) return null;
        const line = document.createElement("p");
        line.className = "match-change";
        line.textContent = enemyChanges(beaten, enemy, meanRadius(player)).join(" ");
        return line;
    };

    /** The scales every row is drawn at, so a hull twice the size of another looks it. */
    const scalesFor = (rows: readonly MatchRow[]): { kind: number; formation: number } => {
        let kind = Infinity;
        let formation = Infinity;
        // A long run fights the same few fleets many times over.
        const ids = new Set(rows.flatMap((row) => [row.player, row.enemy]));
        for (const id of ids) {
            const fleet = history === null ? null : fleetOf(history, id);
            if (fleet === null || id === null) continue;
            const drawn = picture(id, fleet);
            for (const k of drawn.kinds) {
                kind = Math.min(kind, fitScale(kindSnapshot(k, scratch), KIND_WIDTH * ratio(), KIND_HEIGHT * ratio()));
            }
            formation = Math.min(
                formation,
                fitScale(formationSnapshot(drawn, scratch), FORMATION_WIDTH * ratio(), FORMATION_HEIGHT * ratio()),
            );
        }
        return { kind: Number.isFinite(kind) ? kind : 1, formation: Number.isFinite(formation) ? formation : 1 };
    };

    const folded = (chain: Chain, rows: readonly MatchRow[]): HTMLElement => {
        const details = document.createElement("details");
        details.className = "chain";
        const summary = document.createElement("summary");
        const count = chain.end - chain.start;
        const loser = losingPlayer(rows[chain.start]!);
        const who = players !== undefined && loser !== undefined ? players[loser] : chain.loser === 0 ? "You" : "The enemy";
        summary.textContent = `${who} lost ${count} in a row`;
        summary.className = chain.loser === 0 ? "player-lost" : "enemy-lost";
        details.append(summary);
        // Drawn only once opened: a long run is a lot of hulls nobody may look at.
        const fill = (): void => {
            if (details.childElementCount > 1) return;
            const slice = rows.slice(chain.start, chain.end);
            const scales = scalesFor(slice);
            for (let i = slice.length - 1; i >= 0; i--) details.append(matchRow(slice[i]!, scales));
        };
        details.addEventListener("toggle", () => {
            if (details.open) {
                opened.add(chain.start);
                fill();
            } else opened.delete(chain.start);
        });
        if (opened.has(chain.start)) {
            details.open = true;
            fill();
        }
        return details;
    };

    const show = (next: History, leading = false, named?: string, names?: readonly [string, string]): void => {
        history = next;
        line = named;
        players = names;
        // What was shown is gone: only what is shown now waits to be drawn.
        waiting.clear();
        leadingRow = leading ? (next.rows[next.rows.length - 1] ?? null) : null;
        box.replaceChildren();
        const rows = next.rows;
        if (rows.length === 0) {
            const none = document.createElement("p");
            none.className = "muted";
            none.textContent = "No matches yet.";
            box.append(none);
            return;
        }
        const all = chains(rows);
        const current = all[all.length - 1]!;
        // Every row on show at one scale: the run still being fought, and the runs of one.
        const shown = rows.filter((_, i) => i >= current.start || all.some((chain) => chain.start === i && chain.end - chain.start === 1));
        const scales = scalesFor(shown);
        // Newest first: the run still being fought, then the rest folded.
        for (let i = current.end - 1; i >= current.start; i--) box.append(matchRow(rows[i]!, scales));
        for (let c = all.length - 2; c >= 0; c--) {
            const chain = all[c]!;
            if (chain.end - chain.start === 1) box.append(matchRow(rows[chain.start]!, scales));
            else box.append(folded(chain, rows));
        }
    };

    return { show };
}
