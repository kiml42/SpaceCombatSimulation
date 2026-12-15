/**
 * Draws the game's icon with the Icon maker, as a settings file describes it,
 * and writes it out: run it again after a change to how ships are drawn, and
 * the icon follows.
 *
 *   pnpm icon                                  app/routes/icon/icon.json, into icon/
 *   pnpm icon --config my.json --out somewhere
 *
 * It builds the app and drives the Icon maker in Chromium, so the icon is drawn
 * by the battle's own renderer exactly as the page draws it: favicon.ico (16,
 * 32 and 48 px) and icon-<size>.png at each size the page offers.
 */

import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { launchChromium } from "../tests/browser/launch.js";

const root = fileURLToPath(new URL("..", import.meta.url));

function option(name: string, fallback: string): string {
    const at = process.argv.indexOf(`--${name}`);
    return at >= 0 && process.argv[at + 1] !== undefined ? process.argv[at + 1]! : fallback;
}

const config = resolve(option("config", join(root, "app", "routes", "icon", "icon.json")));
const out = resolve(option("out", join(root, "icon")));

console.log("Building the app…");
await promisify(execFile)(process.platform === "win32" ? "npx.cmd" : "npx", ["vite", "build"], {
    cwd: root,
    shell: process.platform === "win32",
});

const browser = await launchChromium();
try {
    const page = await browser.newPage({ acceptDownloads: true });
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(`${pathToFileURL(join(root, "dist", "index.html")).href}#/icon`);
    await page.getByLabel("Settings file").setInputFiles(config);
    const alert = page.getByRole("alert");
    // Slowly, where WebGL is drawn in software.
    await page.locator('[data-ready="true"]').or(alert).first().waitFor({ timeout: 60_000 });
    if (await alert.isVisible()) throw new Error(await alert.innerText());
    if (problems.length > 0) throw new Error(problems.join("\n"));

    mkdirSync(out, { recursive: true });
    const buttons = page.getByRole("button", { name: /^(favicon\.ico|\d+ PNG)$/ });
    for (const button of await buttons.all()) {
        const label = await button.innerText();
        const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
        const name = label === "favicon.ico" ? label : `icon-${label.split(" ")[0]}.png`;
        await download.saveAs(join(out, name));
        console.log(`  ${join(out, name)}`);
    }
} finally {
    await browser.close();
}
