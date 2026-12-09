import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseBlueprint, serialiseBlueprint } from "../sim/index.js";

/**
 * Copy each stock blueprint into every stock fleet that embeds a design of the
 * same name, and into every hangar, a stock blueprint's or a fleet design's,
 * that carries a fighter of that name, so editing
 * `scenarios/blueprints/x-wing.json` updates the X Wings in the fleets and the
 * carriers too. Designs are matched by name; one with no blueprint of its name
 * is left alone. Both sides are compared as parsed, so a legacy spelling or key
 * order alone is not a change, and what is written is the canonical form the
 * fleet editor would save. `pnpm dev` runs this on start and whenever a
 * blueprint is saved.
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

async function write(file: JsonFile): Promise<void> {
    const eol = file.text.endsWith("\n") ? "\n" : "";
    await writeFile(file.path, JSON.stringify(file.json, null, 2) + eol, "utf8");
}

/** Replace each of `designs` that differs from the stock blueprint of its name; the names replaced. */
function syncDesigns(designs: Record<string, Json>, blueprints: ReadonlyMap<string, Json>): string[] {
    const updated: string[] = [];
    for (const name of Object.keys(designs)) {
        const blueprint = blueprints.get(name);
        if (blueprint && JSON.stringify(blueprint) !== JSON.stringify(serialiseBlueprint(parseBlueprint(designs[name])))) {
            designs[name] = blueprint;
            updated.push(name);
        }
    }
    return updated;
}

/** Sync the fighters in a design's hangar; each replaced, as "carrier's fighter". */
function syncHangar(name: string, design: Json, blueprints: ReadonlyMap<string, Json>): string[] {
    const hangar = design["hangar"] as Record<string, Json> | undefined;
    if (hangar === undefined) return [];
    return syncDesigns(hangar, blueprints).map((fighter) => `${name}'s ${fighter}`);
}

function canonicalByName(files: readonly JsonFile[]): Map<string, Json> {
    const out = new Map<string, Json>();
    for (const { json } of files) {
        const canonical = serialiseBlueprint(parseBlueprint(json));
        out.set(canonical["name"] as string, canonical);
    }
    return out;
}

/** Returns a line per design updated. */
export async function syncFleets(): Promise<string[]> {
    const changes: string[] = [];

    // Hangars first, so a carrier copied into a fleet below carries its fighters as they are now.
    const stock = await readJsonDir(BLUEPRINT_DIR);
    const before = canonicalByName(stock);
    for (const file of stock) {
        const updated = syncHangar(file.json["name"] as string, file.json, before);
        if (updated.length === 0) continue;
        await write(file);
        const name = file.path.slice(BLUEPRINT_DIR.length + 1);
        changes.push(...updated.map((line) => `blueprints/${name}: updated ${line}`));
    }

    const blueprints = canonicalByName(stock);
    for (const fleet of await readJsonDir(FLEET_DIR)) {
        const designs = fleet.json["designs"] as Record<string, Json>;
        const updated = syncDesigns(designs, blueprints);
        for (const [name, design] of Object.entries(designs)) updated.push(...syncHangar(name, design, blueprints));
        if (updated.length === 0) continue;
        await write(fleet);
        const file = fleet.path.slice(FLEET_DIR.length + 1);
        changes.push(...updated.map((name) => `fleets/${file}: updated ${name}`));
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
