import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

/**
 * Builds the app once, before any page test, so they test what `pnpm build`
 * produces rather than a stale artefact.
 */
export default async function build(): Promise<void> {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
    const [command, args] = process.platform === "win32" ? ["cmd.exe", ["/c", "npx"]] : ["npx", []];
    // Vitest sets NODE_ENV to "test", which would build React's slower development mode, unlike what ships.
    const env = { ...process.env, NODE_ENV: "production" };
    await promisify(execFile)(command as string, [...(args as string[]), "vite", "build"], { cwd: root, env });
    if (!existsSync(join(root, "dist", "index.html"))) throw new Error("the build wrote no dist/index.html");
}
