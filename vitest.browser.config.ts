import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { playwright } from "@vitest/browser-playwright";
import wyw from "@wyw-in-js/vite";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { defineConfig } from "vitest/config";
import { findInstalledChromium } from "./tests/browser/launch";

const root = fileURLToPath(new URL(".", import.meta.url));

// As `launchChromium` does: Playwright's own Chromium, or failing that one already on the machine.
const executablePath = existsSync(chromium.executablePath()) ? undefined : (findInstalledChromium() ?? undefined);

/**
 * The browser suite, kept separate so the default one stays runnable anywhere.
 * `pages` drives the built pages from Node; `storybook` renders every story in
 * Chromium, running its `play` function and an accessibility check.
 */
export default defineConfig({
    test: {
        projects: [
            {
                test: {
                    name: "pages",
                    include: ["tests/browser/**/*.test.ts"],
                    // Several times what each takes on a fast machine: CI's slowest runners take three times as long.
                    testTimeout: 90_000,
                    hookTimeout: 120_000,
                    // Built once before them all, not by each file.
                    globalSetup: ["tests/browser/build.ts"],
                    // One at a time, as the stories are too: drawing in software, files side by side starve each
                    // other on CI's slower runners until they time out. CI splits them over runners instead.
                    fileParallelism: false,
                    // A page draws nothing until WebGL has started, slowly where it is drawn in software.
                    expect: { poll: { timeout: 10_000 } },
                },
            },
            {
                resolve: { alias: { "~": root } },
                // Linaria too, so a story is styled under test as it is in Storybook, and a play function can measure it.
                plugins: [wyw({ include: ["**/*.{ts,tsx}"] }), storybookTest({ configDir: ".storybook" })],
                test: {
                    name: "storybook",
                    browser: {
                        enabled: true,
                        headless: true,
                        provider: playwright(executablePath === undefined ? {} : { launchOptions: { executablePath } }),
                        instances: [{ browser: "chromium" }],
                    },
                },
            },
        ],
    },
});
