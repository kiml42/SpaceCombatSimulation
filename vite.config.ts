import { createHash } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import wyw from "@wyw-in-js/vite";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const root = fileURLToPath(new URL(".", import.meta.url));

/** Changes with anything a battle's course may depend on, so that a save can tell which game wrote it. */
function game(): string {
    const hash = createHash("sha256");
    for (const file of globSync("{sim,scenarios,campaign}/**/*.{ts,json}", { cwd: root }).sort()) hash.update(readFileSync(root + file));
    return hash.digest("hex").slice(0, 12);
}

/**
 * The app, built to `dist/index.html` as one file with nothing external, so it
 * opens from disk: browsers will not load a module script from `file://`.
 */
export default defineConfig({
    root: "app",
    publicDir: false,
    define: { __GAME__: JSON.stringify(game()) },
    resolve: { alias: { "~": root } },
    plugins: [react(), wyw({ include: ["**/*.{ts,tsx}"] }), viteSingleFile()],
    build: {
        outDir: "../dist",
        emptyOutDir: false,
        rolldownOptions: { input: fileURLToPath(new URL("app/index.html", import.meta.url)) },
    },
    // `root` is app/, but the app imports from across the project, and Storybook and Vitest serve their own files from it.
    // A fixed port, so a tab left open keeps working across restarts; a busy port is an error, not a new port.
    server: { port: 5173, strictPort: true, fs: { allow: [root] } },
});
