import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

/**
 * Builds the app once, before any page test, so they test what `pnpm build`
 * produces rather than a stale artefact. Not in each file: they run side by
 * side, and one rebuilding would take the page from under the others.
 */
export default async function build(): Promise<void> {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
    const [command, args] = process.platform === "win32" ? ["cmd.exe", ["/c", "npx"]] : ["npx", []];
    await promisify(execFile)(command as string, [...(args as string[]), "vite", "build"], { cwd: root });
    if (!existsSync(join(root, "dist", "index.html"))) throw new Error("the build wrote no dist/index.html");
}
