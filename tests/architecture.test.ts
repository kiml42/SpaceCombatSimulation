import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Enforces the simulation's purity by scanning its source.
 *
 * `sim/tsconfig.json` already makes DOM and Node types unavailable in there,
 * which stops most violations at compile time. This catches the rest — chiefly
 * `Math.sin` and friends, which type-check perfectly well and quietly destroy
 * reproducibility (DESIGN.md non-negotiables 1 and 3).
 *
 * If one of these fails, the import or the call is the problem. Do not relax
 * the rule to make it pass.
 */

/**
 * The trees these rules cover. `scenarios/` is in because a scenario feeds a
 * golden checksum, `evolution/` because a run has to be reproducible from its
 * seed to be worth recording, and `campaign/` because a scene has to play the
 * same again when retried — so all are bound by determinism exactly as `sim/`
 * is. They are separate roots because one rule, the import rule, applies only
 * to `sim/`: the rest are *meant* to import the simulation.
 *
 * Each file carries the root it came from rather than being matched against
 * its path. Path matching is how this went wrong before: `path.includes('/sim/')`
 * is false for every file on Windows, where `join` produces backslashes, so the
 * rule quietly covered nothing on the one platform nobody would think to check.
 */
const ROOTS = [
    { label: "sim", dir: fileURLToPath(new URL("../sim", import.meta.url)) },
    { label: "scenarios", dir: fileURLToPath(new URL("../scenarios", import.meta.url)) },
    { label: "campaign", dir: fileURLToPath(new URL("../campaign", import.meta.url)) },
    { label: "evolution", dir: fileURLToPath(new URL("../evolution", import.meta.url)) },
] as const;

/** The one file allowed to touch `Math`, because its job is to replace it. */
const MATH_MODULE = "sim/math.ts";

function sourceFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
            out.push(...sourceFiles(full));
        } else if (entry.endsWith(".ts")) {
            out.push(full);
        }
    }
    return out;
}

/**
 * Strip comments so that documentation discussing a forbidden API does not
 * trip the scan. Crude — it does not understand strings containing comment
 * markers — which is fine for our own source, and a false positive would be
 * obvious.
 */
function stripComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

const files = ROOTS.flatMap(({ label, dir }) =>
    sourceFiles(dir).map((path) => ({
        path,
        root: label,
        // Named relative to its own root, so a scenario reads as
        // `scenarios/duel.ts` rather than as a path climbing out of sim/.
        name: `${label}/${relative(dir, path).replace(/\\/g, "/")}`,
        code: stripComments(readFileSync(path, "utf8")),
    })),
);

describe("simulation purity", () => {
    it("finds sources under every root it is meant to cover", () => {
        // Every rule below is a filter over `files`, so an empty list passes them
        // all. This is the test that stops the rest going quietly vacuous.
        expect(files.length).toBeGreaterThan(4);
        expect(files.map((f) => f.name)).toContain(MATH_MODULE);
        for (const { label } of ROOTS) {
            expect(files.filter((f) => f.root === label).length).toBeGreaterThan(0);
        }
    });

    it("does not reference Math outside the maths module", () => {
        const offenders = files
            .filter((f) => f.name !== MATH_MODULE && /\bMath\s*\./.test(f.code))
            .map((f) => {
                const hits = f.code.match(/\bMath\s*\.\w+/g) ?? [];
                return `${f.name}: ${[...new Set(hits)].join(", ")}`;
            });
        // Import the safe wrappers from ./math.js instead. The implementation-
        // defined functions (sin, cos, atan2, pow, exp, log, hypot) have no safe
        // wrapper because they are reimplemented there.
        expect(offenders).toEqual([]);
    });

    it("does not use the implementation-defined Math functions anywhere", () => {
        // Belt and braces: even math.ts must not call these, since reimplementing
        // them is the entire reason it exists.
        const banned = /\bMath\s*\.\s*(sin|cos|tan|asin|acos|atan|atan2|exp|log|log2|log10|pow|hypot|cbrt|sinh|cosh|tanh|random)\b/;
        const offenders = files.filter((f) => banned.test(f.code)).map((f) => f.name);
        expect(offenders).toEqual([]);
    });

    it("does not use the ** operator, which is as implementation-approximated as Math.pow", () => {
        const offenders = files.filter((f) => /\*\*/.test(f.code)).map((f) => f.name);
        expect(offenders).toEqual([]);
    });

    it("does not reach for the host environment", () => {
        const banned: [RegExp, string][] = [
            [/\bwindow\b/, "window"],
            [/\bdocument\b/, "document"],
            [/\bconsole\b/, "console"],
            [/\bprocess\b/, "process"],
            [/\bglobalThis\b/, "globalThis"],
            [/\bsetTimeout\b/, "setTimeout"],
            [/\bsetInterval\b/, "setInterval"],
            [/\brequestAnimationFrame\b/, "requestAnimationFrame"],
            [/\bperformance\s*\./, "performance"],
            [/\bDate\s*\./, "Date"],
            [/\bnew\s+Date\b/, "new Date"],
            [/\blocalStorage\b/, "localStorage"],
            [/\bfetch\s*\(/, "fetch"],
            [/\bpostMessage\b/, "postMessage"],
            [/\bself\b/, "self"],
        ];
        const offenders: string[] = [];
        for (const f of files) {
            for (const [pattern, label] of banned) {
                if (pattern.test(f.code)) offenders.push(`${f.name}: ${label}`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it("imports nothing from outside sim/", () => {
        const offenders: string[] = [];
        for (const f of files) {
            // Only `sim/` is sealed. A scenario is *meant* to import from sim/ —
            // composing the simulation into a battle is its entire job.
            if (f.root !== "sim") continue;
            const imports = f.code.match(/from\s+['"]([^'"]+)['"]/g) ?? [];
            for (const raw of imports) {
                const spec = raw.replace(/^from\s+['"]/, "").replace(/['"]$/, "");
                // Relative paths must not escape sim/, and there are no package
                // dependencies: the simulation stands alone.
                if (spec.startsWith("../")) offenders.push(`${f.name}: ${spec}`);
                else if (!spec.startsWith("./")) offenders.push(`${f.name}: ${spec}`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it("uses extensioned relative imports so the ESM resolves unbundled", () => {
        // Node will not guess an extension, so an unbundled run needs one written
        // out. `.json` qualifies as well as `.js` — but only with an import
        // attribute, which Node also requires and without which the same import
        // throws at run time while type-checking and bundling perfectly happily.
        const offenders: string[] = [];
        for (const f of files) {
            const imports = f.code.match(/from\s+['"](\.[^'"]+)['"][^;\n]*/g) ?? [];
            for (const raw of imports) {
                const spec = raw.replace(/^from\s+['"]/, "").replace(/['"].*$/s, "");
                if (spec.endsWith(".js")) continue;
                if (spec.endsWith(".json")) {
                    if (!/with\s*\{\s*type:\s*['"]json['"]\s*\}/.test(raw)) {
                        offenders.push(`${f.name}: ${spec} (needs with { type: 'json' })`);
                    }
                    continue;
                }
                offenders.push(`${f.name}: ${spec}`);
            }
        }
        expect(offenders).toEqual([]);
    });
});

/**
 * CI runs only `pnpm test:platform` on most of its Node versions and on
 * Windows: the golden checksums, and the tests that touch the host. A test
 * reaching for the file system or the platform is one that can pass on Linux
 * and fail elsewhere, so it has to be among them.
 */
describe("the platform subset", () => {
    const TESTS = fileURLToPath(new URL(".", import.meta.url));
    const PACKAGE = fileURLToPath(new URL("../package.json", import.meta.url));
    const script: string = JSON.parse(readFileSync(PACKAGE, "utf8")).scripts["test:platform"];
    const HOST = /from "node:(fs|path|os|child_process)"|process\.platform/;

    it("runs the golden checksums", () => {
        expect(script).toMatch(/tests\/golden /);
    });

    it("runs every test that touches the host", () => {
        const touching = sourceFiles(TESTS)
            .map((path) => relative(TESTS, path).replace(/\\/g, "/"))
            .filter((name) => name.endsWith(".test.ts") && !name.startsWith("browser/"))
            .filter((name) => HOST.test(stripComments(readFileSync(join(TESTS, name), "utf8"))));
        expect(touching).toContain("architecture.test.ts");
        expect(touching.filter((name) => !script.includes(`tests/${name}`))).toEqual([]);
    });
});

/**
 * Windows ignores case in file names, and our imports of `.tsx` files leave the
 * extension out, so there `./ShipCard` finds `shipCard.ts` before `ShipCard.tsx`
 * and the page fails to load. Linux tells them apart, so this compares the names
 * rather than relying on the file system.
 */
describe("file names", () => {
    const PROJECT = fileURLToPath(new URL("..", import.meta.url));
    const IMPORTABLE = /\.(ts|tsx|js|jsx|mjs|mts|json)$/;
    /** Installed or built, so not ours. Dot folders are skipped too. */
    const SKIPPED = new Set(["node_modules", "dist", "storybook-static", "runs"]);

    function importable(dir: string): string[] {
        return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) return entry.name.startsWith(".") || SKIPPED.has(entry.name) ? [] : importable(full);
            return IMPORTABLE.test(entry.name) ? [relative(PROJECT, full).replace(/\\/g, "/")] : [];
        });
    }

    function clashes(names: readonly string[]): string[] {
        const seen = new Map<string, string>();
        const found: string[] = [];
        for (const name of names) {
            const stem = name.replace(IMPORTABLE, "");
            const other = seen.get(stem.toLowerCase());
            if (other === undefined) seen.set(stem.toLowerCase(), name);
            else if (other.replace(IMPORTABLE, "") !== stem) found.push(`${other} and ${name}`);
        }
        return found;
    }

    it("spots two that differ only by case", () => {
        expect(clashes(["ui/ShipCard.tsx", "ui/shipCard.ts"])).toEqual(["ui/ShipCard.tsx and ui/shipCard.ts"]);
        expect(clashes(["ui/ShipCard.tsx", "ui/ShipCard.stories.tsx", "app/shipCard.ts"])).toEqual([]);
    });

    it("has no two that differ only by case", () => {
        const names = importable(PROJECT);
        expect(names).toContain("tests/architecture.test.ts");
        expect(names.some((name) => name.endsWith(".tsx"))).toBe(true);
        expect(clashes(names)).toEqual([]);
    });
});

describe("the decision log", () => {
    it("holds every dated entry, none in the table of documents above it", () => {
        const lines = readFileSync(fileURLToPath(new URL("../DECISIONS.md", import.meta.url)), "utf8").split(/\r?\n/);
        const log = lines.findIndex((line) => /^\| Date +\| Change/.test(line));
        expect(log).toBeGreaterThan(-1);
        expect(lines.slice(0, log).filter((line) => /^\| \d{4}-\d{2}-\d{2} /.test(line))).toEqual([]);
    });
});
