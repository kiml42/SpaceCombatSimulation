/// <reference lib="dom" />

import { afterAll, beforeAll, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type { Browser, Page } from "playwright";
import { launchChromium } from "./launch.js";

/** The campaign's opening clicked through as a player would, from the main menu to the companion bringing a claw back from a wreck. */

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const menu = `${pathToFileURL(join(root, "dist", "index.html")).href}#/`;

interface Viewer {
    readonly at: number;
    readonly orders: readonly { readonly command: { readonly order?: { readonly kind: string } } }[];
    readonly battle: {
        readonly playing: number;
        readonly ships: {
            body(ship: number): unknown;
            currentStructure(ship: number): { readonly modules: readonly { readonly spec: { readonly kind: string } }[] };
        };
        readonly world: World;
    } | null;
    placeOf(x: number, y: number): { left: number; top: number };
}
interface World {
    readonly bodies: { readonly x: Float64Array; readonly y: Float64Array; indexOf(body: unknown): number };
}

let browser: Browser;

beforeAll(async () => {
    const [command, args] = process.platform === "win32" ? ["cmd.exe", ["/c", "npx"]] : ["npx", []];
    await promisify(execFile)(command as string, [...(args as string[]), "vite", "build"], { cwd: root });
    browser = await launchChromium();
});
afterAll(async () => browser?.close());

/** Wait for the scene to reach step `n`. */
const reached = (page: Page, n: number): Promise<unknown> =>
    page.waitForFunction((to) => ((window as unknown as { viewer: Viewer }).viewer.battle?.playing ?? 0) >= to, n, { timeout: 120_000 });

it("plays from waking in the dark to the companion bringing back a claw", async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(menu);
    await page.click('a[href="#/campaign"]');

    // Nothing to be seen or ordered until the companion is answered.
    await page.waitForSelector("#companion");
    expect(await page.evaluate(() => document.getElementById("dark")!.style.background)).toMatch(/^(rgb\(0, 0, 0\)|#000)/);
    expect(await page.locator("#orderBar").count()).toBe(0);
    await page.click("#companion");
    await page.click("#answer");
    await reached(page, 1);
    // Then a ring round the ship, and once there is an engine, everything.
    await page.waitForFunction(() => document.getElementById("dark")!.style.background.startsWith("radial-gradient"));
    await reached(page, 2);
    await page.waitForFunction(() => document.getElementById("dark")!.hidden);

    // Sent to the ringed wreck, it spins.
    await page.waitForSelector("[data-ship]:not([hidden])");
    // With nothing picked, the view stays on the ship.
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1000);
    const [ship, room] = await page.evaluate(() => {
        const { battle, placeOf } = (window as unknown as { viewer: Viewer }).viewer;
        const { bodies } = battle!.world;
        const b = bodies.indexOf(battle!.ships.body(0));
        const view = document.getElementById("view")!.getBoundingClientRect();
        return [placeOf(bodies.x[b]!, bodies.y[b]!), { width: view.width, height: view.height }] as const;
    });
    expect(ship.left > 0 && ship.left < room.width && ship.top > 0 && ship.top < room.height).toBe(true);
    await page.click("#myShip");
    await page.waitForTimeout(1000);
    const wreck = await page.evaluate(() => {
        const { battle, placeOf } = (window as unknown as { viewer: Viewer }).viewer;
        const { bodies } = battle!.world;
        const b = bodies.indexOf(battle!.ships.body(1));
        const { left, top } = placeOf(bodies.x[b]!, bodies.y[b]!);
        const view = document.getElementById("view")!.getBoundingClientRect();
        return { x: view.left + left, y: view.top + top };
    });
    expect(await page.locator("#redesign").count()).toBe(0);
    await page.mouse.click(wreck.x, wreck.y, { button: "right" });
    await reached(page, 4);
    // A wreck is gone to, or scavenged by a ship with a claw, rather than attacked.
    expect(await page.evaluate(() => (window as unknown as { viewer: Viewer }).viewer.orders.at(-1)!.command.order?.kind)).toBe("waypoint");

    // Given three engines of the player's own, held to engines, it stops.
    await page.click("#redesign");
    await page.waitForSelector("#refitView");
    // Nor told of what it has never had one of.
    expect(await page.locator('#refitEditor [data-add="claw"]').count()).toBe(0);
    for (const [x, y, angle] of [
        [-2.25, 1.75, 180],
        [2.25, 1.75, 0],
        [2.25, -1.75, 0],
    ] as const) {
        await page.click('#refitEditor [data-add="engine"]');
        for (const [id, value] of [
            ["propAngle", angle],
            ["propX", x],
            ["propY", y],
        ] as const) {
            await page.fill(`#${id}`, String(value));
            await page.press(`#${id}`, "Tab");
        }
    }
    await page.click("#refitDone");
    await page.selectOption("#speed", "4");
    await reached(page, 5);
    // Held close to the wreck, the companion leaps across for its claw, and is not lost while it is away.
    await page.waitForFunction(() => document.getElementById("ask")?.textContent?.includes("jump across"));
    await reached(page, 6);
    await page.waitForFunction(() => document.getElementById("ask")?.textContent?.includes("Redesign your ship with a claw"));

    // Gone back to the redesign, the step is as it began: the one engine again, and nothing said twice.
    // On the timeline, by what it asked, whichever mark on the bar has it.
    const asked = "Redesign your ship so that it can turn both ways on the spot";
    await page.hover(`#scrubEvents > button[aria-label*="${asked}"]`);
    await page.click(`#scrubEvents li button:has-text("${asked}")`);
    await page.waitForFunction(() => (window as unknown as { viewer: Viewer }).viewer.battle?.playing === 4);
    await page.waitForFunction((words) => document.getElementById("ask")?.textContent === words, asked);
    const engines = await page.evaluate(() => {
        const { ships } = (window as unknown as { viewer: Viewer }).viewer.battle!;
        return ships.currentStructure(0).modules.filter((module) => module.spec.kind === "engine").length;
    });
    expect(engines).toBe(1);
    // What was said before it is there at once, and only once.
    expect((await page.textContent('#companion [role="log"]'))!.split("Here we go.").length).toBe(3);
    expect(problems).toEqual([]);
}, 300_000);

it("carries on where it was left, and in the newest tab", async () => {
    const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
    // Two pages of one browser need a context, which has not the launcher's quiet help.
    await context.addInitScript(() => location.protocol === "file:" && localStorage.setItem("scs2d.help.welcome", "seen"));
    const problems: string[] = [];
    context.on("weberror", (error) => problems.push(error.error().message));
    const at = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { viewer: Viewer }).viewer.at);
    const first = await context.newPage();
    await first.goto(menu);
    expect(await first.locator("#newCampaign").count()).toBe(0);
    await first.click('a[href="#/campaign"]');
    await first.waitForSelector("#companion");
    await first.click("#companion");
    await first.click("#answer");
    await reached(first, 2);

    // Left for the menu, it is saved on the way, and found held where it was.
    await first.click("#play");
    const left = await at(first);
    await first.click("#menuButton");
    await first.click("#mainMenu");
    await first.waitForSelector("#newCampaign");
    await first.click('a[href="#/campaign"]');
    await first.waitForSelector("#play");
    expect(await at(first)).toBe(left);
    expect(await first.textContent("#play")).toBe("Play");
    await first.waitForFunction(() => document.getElementById("ask")?.textContent === "Right-click the ringed wreck to go to it");
    // Its first step is there to be wound back to.
    await first.hover('#scrubEvents > button[aria-label*="builds an engine"]');

    // Closed and opened again, the same.
    await first.reload();
    await first.waitForSelector("#play");
    expect(await at(first)).toBe(left);

    // Opened in another tab, it goes on there.
    const second = await context.newPage();
    await second.goto(`${menu}campaign`);
    await second.waitForSelector("#play");
    expect(await at(second)).toBe(left);
    await first.waitForSelector("#aside");
    await second.click("#play");
    await second.waitForFunction((was) => (window as unknown as { viewer: Viewer }).viewer.at > was + 60, left);

    // And taken back, with what was done there.
    await first.click("#aside button:has-text('Play here')");
    await second.waitForSelector("#aside");
    await first.waitForSelector("#play");
    expect(await at(first)).toBeGreaterThan(left + 60);
    expect(await first.textContent("#play")).toBe("Play");

    // Exported to a file, to come back to.
    const kept = await at(first);
    await first.click("#menuButton");
    const downloading = first.waitForEvent("download");
    await first.click("#menuExport");
    const file = await (await downloading).path();

    // Started afresh only once asked.
    await first.click("#menuButton");
    await first.click("#mainMenu");
    await first.click("#newCampaign");
    await first.click("#confirmCampaign");
    // Shown at once: typed out, a slow machine takes most of a minute over it.
    await first.click("#companion");
    await first.waitForSelector("#answer");
    expect(await at(first)).toBeLessThan(left);

    // And back to the one exported, once asked again; what is not one changes nothing.
    await first.click("#menuButton");
    await first.click("#mainMenu");
    await first.waitForSelector("#newCampaign");
    await first.setInputFiles("#campaignFile", { name: "fleet.json", mimeType: "application/json", buffer: Buffer.from("{}") });
    await first.click("dialog[open] button:has-text('OK')");
    await first.setInputFiles("#campaignFile", file);
    await first.click("#confirmImport");
    await first.waitForSelector("#play");
    expect(await at(first)).toBe(kept);
    expect(problems).toEqual([]);
    await context.close();
}, 300_000);
