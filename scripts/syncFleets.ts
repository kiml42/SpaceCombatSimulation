import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseBlueprint, sameBlueprint, serialiseBlueprint, type Blueprint } from "../sim/index.js";

/**
 * Copy each stock blueprint into every stock fleet that embeds a design of the
 * same name, and into every hangar, a stock blueprint's or a fleet design's,
 * that carries a fighter of that name, so editing
 * `scenarios/blueprints/x-wing.json` updates the X Wings in the fleets and the
 * carriers too. Designs are matched by name; one with no blueprint of its name
 * is left alone. Copies are compared as `sameBlueprint` does, so a legacy
 * spelling or key order alone is not a change, and what is written is the
 * canonical form the fleet editor would save. A file changed on disk since it
 * was read is left for the next sync rather than overwritten. `pnpm dev` runs
 * this on start and whenever a blueprint is saved.
 */

const here = dirname(fileURLToPath(import.meta.url));
export const BLUEPRINT_DIR = join(here, "..", "scenarios", "blueprints");
const FLEET_DIR = join(here, "..", "scenarios", "fleets");

type Json = Record<string, unknown>;
interface JsonFile {
    path: string;
    text: string;
    json: Json;
}
interface Stock {
    blueprint: Blueprint;
    json: Json;
}

async function readJsonDir(dir: string): Promise<JsonFile[]> {
    const names = (await readdir(dir)).filter((n) => n.endsWith(".json")).sort();
    return Promise.all(
        names.map(async (n) => {
            const path = join(dir, n);
            const text = await readFile(path, "utf8");
            return { path, text, json: JSON.parse(text) as Json };
        }),
    );
}

/** Write it back in its own indentation, unless it changed since it was read; whether it was written. */
async function write(file: JsonFile): Promise<boolean> {
    if ((await readFile(file.path, "utf8")) !== file.text) return false;
    const indent = /^\{\r?\n([ \t]+)/.exec(file.text)?.[1] ?? "  ";
    const eol = file.text.endsWith("\n") ? "\n" : "";
    await writeFile(file.path, JSON.stringify(file.json, null, indent) + eol, "utf8");
    return true;
}

/** Replace each of `designs` that differs from the stock blueprint of its name; the names replaced. */
function syncDesigns(designs: Record<string, Json>, stock: ReadonlyMap<string, Stock>): string[] {
    const updated: string[] = [];
    for (const name of Object.keys(designs)) {
        const theirs = stock.get(name);
        if (theirs && !sameBlueprint(parseBlueprint(designs[name]), theirs.blueprint)) {
            designs[name] = structuredClone(theirs.json);
            updated.push(name);
        }
    }
    return updated;
}

/** Sync the fighters in a design's hangar; each replaced, as "carrier's fighter". */
function syncHangar(name: string, design: Json, stock: ReadonlyMap<string, Stock>): string[] {
    const hangar = design["hangar"] as Record<string, Json> | undefined;
    if (hangar === undefined) return [];
    return syncDesigns(hangar, stock).map((fighter) => `${name}'s ${fighter}`);
}

function stockByName(files: readonly JsonFile[]): Map<string, Stock> {
    const out = new Map<string, Stock>();
    for (const { json } of files) {
        const blueprint = parseBlueprint(json);
        out.set(blueprint.name, { blueprint, json: serialiseBlueprint(blueprint) });
    }
    return out;
}

/** Returns a line per design updated, or left alone because its file changed mid-sync. */
export async function syncFleets(): Promise<string[]> {
    const changes: string[] = [];

    // Hangars first, so a carrier copied into a fleet below carries its fighters as they are now. A pass
    // at a time until none changes, so a carrier carrying a carrier takes the inner one's update too.
    const files = await readJsonDir(BLUEPRINT_DIR);
    const updated = new Map<JsonFile, string[]>();
    for (let pass = 0; pass <= files.length; pass++) {
        const stock = stockByName(files);
        let changed = false;
        for (const file of files) {
            const lines = syncHangar(file.json["name"] as string, file.json, stock);
            if (lines.length === 0) continue;
            changed = true;
            updated.set(file, [...(updated.get(file) ?? []), ...lines]);
        }
        if (!changed) break;
    }
    for (const [file, lines] of updated) {
        const name = `blueprints/${file.path.slice(BLUEPRINT_DIR.length + 1)}`;
        if (await write(file)) changes.push(...lines.map((line) => `${name}: updated ${line}`));
        else changes.push(`${name}: changed while syncing, left for the next sync`);
    }

    const stock = stockByName(files);
    for (const fleet of await readJsonDir(FLEET_DIR)) {
        const designs = fleet.json["designs"] as Record<string, Json>;
        const lines = syncDesigns(designs, stock);
        for (const [name, design] of Object.entries(designs)) lines.push(...syncHangar(name, design, stock));
        if (lines.length === 0) continue;
        const name = `fleets/${fleet.path.slice(FLEET_DIR.length + 1)}`;
        if (await write(fleet)) changes.push(...lines.map((line) => `${name}: updated ${line}`));
        else changes.push(`${name}: changed while syncing, left for the next sync`);
    }
    return changes;
}

/** Sync, logging what changed; a malformed file mid-save is reported, not thrown. */
export async function syncFleetsAndLog(): Promise<void> {
    try {
        for (const line of await syncFleets()) console.log(line);
    } catch (e) {
        console.error(`fleet sync failed: ${(e as Error).message}`);
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await syncFleetsAndLog();
