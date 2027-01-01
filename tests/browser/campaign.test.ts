/// <reference lib="dom" />

import { afterAll, beforeAll, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Browser, Page } from "playwright";
import { PROLOGUE_STEPS } from "../../scenarios/prologue.js";
import { launchChromium } from "./launch.js";

/** The campaign's opening clicked through as a player would, from the main menu to the companion bringing a claw back from a wreck. */

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const menu = `${pathToFileURL(join(root, "dist", "index.html")).href}#/`;

interface Viewer {
    readonly at: number;
    readonly picked: readonly number[];
    readonly orders: readonly { readonly command: { readonly ships?: readonly number[]; readonly order?: { readonly kind: string } } }[];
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
    browser = await launchChromium();
});
afterAll(async () => browser?.close());

const stepAt = (name: string): number => PROLOGUE_STEPS.findIndex((step) => step.name === name);
/** Click through what the companion says until the scene is at step `name`, its words read. */
const reached = async (page: Page, name: string): Promise<void> => {
    const until = Date.now() + 120_000;
    const at = stepAt(name);
    for (;;) {
        const [playing, reading] = await page.evaluate(() => [
            (window as unknown as { viewer: Viewer }).viewer.battle?.playing ?? 0,
            document.getElementById("continue") !== null,
        ]);
        // A short step may be over already, and what is being said the next one's.
        if (playing > at) return;
        if (reading) await page.keyboard.press("Enter");
        else if (playing === at) {
            // The page is told ten times a second.
            await page.waitForTimeout(300);
            if ((await page.locator("#continue").count()) === 0) return;
        } else await page.waitForTimeout(50);
        if (Date.now() > until) {
            const said = await page.locator('#companion [role="log"] p').allTextContents();
            const orders = await page.evaluate(() =>
                (window as unknown as { viewer: Viewer }).viewer.orders.slice(-3).map(({ command }) => command.order),
            );
            throw new Error(`never reached ${name}, only ${playing}: ${said.slice(-6).join(" | ")} ${JSON.stringify(orders)}`);
        }
    }
};

/** Right-click the nearer wreck, or click it, wherever it is on screen. */
const toWreck = async (page: Page, button: "left" | "right" = "right"): Promise<void> => {
    const wreck = await page.evaluate(() => {
        const { battle, placeOf } = (window as unknown as { viewer: Viewer }).viewer;
        const { bodies } = battle!.world;
        const b = bodies.indexOf(battle!.ships.body(1));
        const { left, top } = placeOf(bodies.x[b]!, bodies.y[b]!);
        const view = document.getElementById("view")!.getBoundingClientRect();
        return { x: view.left + left, y: view.top + top };
    });
    await page.mouse.click(wreck.x, wreck.y, { button });
};

/** Click anywhere, once the second try has been typed out: nothing before that counts. */
async function stopRestarts(page: Page): Promise<void> {
    await page.waitForFunction(() => document.querySelector("#companion [role=log]")?.textContent?.includes("attempt 43"), undefined, {
        timeout: 60_000,
    });
    await page.click("#veil");
}

it("plays from waking in the dark to the companion bringing back a claw", async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(menu);
    await page.click('a[href="#/campaign"]');

    // Nothing to be seen or ordered in the dark, and a click anywhere stops the restarts.
    await page.waitForSelector("#companion");
    expect(await page.evaluate(() => document.getElementById("dark")!.style.background)).toMatch(/^(rgb\(0, 0, 0\)|#000)/);
    expect(await page.locator("#orderBar").count()).toBe(0);
    await stopRestarts(page);
    await page.waitForSelector("#continue");
    // Held while there is something to read, wherever is clicked.
    const held = await page.evaluate(() => (window as unknown as { viewer: Viewer }).viewer.at);
    expect(await page.textContent("#play")).toBe("Play");
    await page.mouse.click(900, 500);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { viewer: Viewer }).viewer.at)).toBe(held);
    // The core's lights come on over the black.
    expect(await page.locator("#coreLights").isHidden()).toBe(true);
    await reached(page, "generator");
    await page.waitForSelector("#coreLights:not([hidden])");
    expect(await page.evaluate(() => document.getElementById("dark")!.style.background)).toMatch(/^(rgb\(0, 0, 0\)|#000)/);
    // Then a ring round the ship, and once it has control, everything.
    const isSeen = () => page.evaluate(() => document.getElementById("dark")!.style.background.startsWith("radial-gradient"));
    while (!(await isSeen())) {
        if ((await page.locator("#continue").count()) > 0) await page.keyboard.press("Enter");
        await page.waitForTimeout(100);
    }
    await reached(page, "control");
    await page.waitForFunction(() => document.getElementById("coreLights")!.hidden);
    await page.waitForFunction(() => document.getElementById("dark")!.hidden);
    // Up to the line that asks for the order, which is still up when it is given.
    await page.waitForSelector("#continue");
    const asks = PROLOGUE_STEPS[stepAt("first_move")]!.says!.at(-1)!;
    while (!(await page.textContent("#companion [role=log]"))!.includes(asks)) await page.click("#continue");

    // Sent to the ringed wreck, it goes nowhere until it has an engine, and then spins.
    await page.waitForSelector("[data-ship]:not([hidden])");
    // Nothing lets go of the player's ship, and the view stays on it.
    const picked = () => page.evaluate(() => [...(window as unknown as { viewer: Viewer }).viewer.picked]);
    await page.mouse.click(900, 650);
    await page.waitForTimeout(1000);
    expect(await picked()).toEqual([0]);
    expect(await page.locator("#continue").count()).toBe(1);
    const [ship, room] = await page.evaluate(() => {
        const { battle, placeOf } = (window as unknown as { viewer: Viewer }).viewer;
        const { bodies } = battle!.world;
        const b = bodies.indexOf(battle!.ships.body(0));
        const view = document.getElementById("view")!.getBoundingClientRect();
        return [placeOf(bodies.x[b]!, bodies.y[b]!), { width: view.width, height: view.height }] as const;
    });
    expect(ship.left > 0 && ship.left < room.width && ship.top > 0 && ship.top < room.height).toBe(true);
    expect(await page.locator("#redesign").count()).toBe(1);
    // The wreck may be looked at, and Escape goes back to the ship.
    await toWreck(page, "left");
    await page.waitForTimeout(300);
    expect(await picked()).toEqual([1]);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    expect(await picked()).toEqual([0]);
    // An order given while looking at it still goes to the ship.
    await toWreck(page, "left");
    await page.waitForTimeout(1000);
    expect(await page.locator("#orderBar").count()).toBe(1);
    await toWreck(page);
    expect(await page.evaluate(() => (window as unknown as { viewer: Viewer }).viewer.orders.at(-1)!.command.ships)).toEqual([0]);
    await page.keyboard.press("Escape");
    await reached(page, "redesigning");
    // A wreck is gone to, or scavenged by a ship with a claw, rather than attacked.
    expect(await page.evaluate(() => (window as unknown as { viewer: Viewer }).viewer.orders.at(-1)!.command.order?.kind)).toBe("waypoint");

    // Given five more engines, held to engines, it stops, and has those to push sideways that let it settle beside the wreck.
    await page.click("#redesign");
    await page.waitForSelector("#refitView");
    // Nor told of what it has never had one of.
    expect(await page.locator('#refitEditor [data-add="claw"]').count()).toBe(0);
    for (const [x, y, angle] of [
        [-2.25, 1.75, 180],
        [2.25, 1.75, 0],
        [2.25, -1.75, 0],
        [0, -2.25, -90],
        [0, 2.25, 90],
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
    await reached(page, "taking_claw");
    // Its orders still stand, and giving them again does no harm.
    await page.click("#fit");
    await page.waitForTimeout(1000);
    await toWreck(page);
    // Held close to the wreck, the companion leaps across for its claw, and is not lost while it is away.
    await page.waitForFunction(() => document.getElementById("ask")?.textContent?.includes("jump across"));
    await reached(page, "fitting_claw");
    await page.waitForFunction(() => document.getElementById("ask")?.textContent?.includes("Redesign your ship with a claw"));

    // Gone back to the redesign, the step is as it began: the two engines again, and nothing said twice.
    // On the timeline, by what it asked, whichever mark on the bar has it.
    const asked = "Redesign your ship so that it stops spinning";
    // Paused, as the marks slide along the bar while the battle runs, and a hover waits for one to keep still.
    await page.click("#play");
    expect(await page.textContent("#play")).toBe("Play");
    await page.hover(`#scrubEvents > button[aria-label*="${asked}"]`);
    await page.click(`#scrubEvents li button:has-text("${asked}")`);
    await page.waitForFunction((at) => (window as unknown as { viewer: Viewer }).viewer.battle?.playing === at, stepAt("redesigning"));
    await page.waitForFunction((words) => document.getElementById("ask")?.textContent === words, asked);
    const engines = await page.evaluate(() => {
        const { ships } = (window as unknown as { viewer: Viewer }).viewer.battle!;
        return ships.currentStructure(0).modules.filter((module) => module.spec.kind === "engine").length;
    });
    expect(engines).toBe(2);
    // What was said before it is there at once, and only once.
    expect((await page.textContent('#companion [role="log"]'))!.split("we're still not moving.").length).toBe(3);
    expect(problems).toEqual([]);
}, 300_000);

it("skips the introduction from the menu, and the companion's engines for the player's own", async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(menu);
    await page.click('a[href="#/campaign"]');
    await page.waitForSelector("#companion");
    await page.click("#menuButton");
    await page.click("#menuSkip");
    await page.waitForFunction((at) => (window as unknown as { viewer: Viewer }).viewer.battle?.playing === at, stepAt("first_move"));
    await reached(page, "first_move");
    // None of what was skipped is said.
    expect(await page.textContent("#companion [role=log]")).not.toContain("Let me introduce myself");
    await page.waitForFunction(() => document.getElementById("dark")!.hidden);
    await page.click("#menuButton");
    expect(await page.locator("#menuSkip").count()).toBe(0);
    await page.click("#resume");

    await page.click("#redesign");
    await page.waitForSelector("#refitView");
    await page.click('#refitEditor [data-add="engine"]');
    await page.click("#refitDone");
    await page.waitForFunction(() => document.querySelector("#companion [role=log]")?.textContent?.includes("your own blueprint"));
    expect(await page.evaluate(() => (window as unknown as { viewer: Viewer }).viewer.battle?.playing)).toBe(stepAt("own_design"));
    expect(problems).toEqual([]);
}, 120_000);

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
    await stopRestarts(first);
    await reached(first, "first_move");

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
    // The step it is at is there to be wound back to.
    await first.hover('#scrubEvents > button[aria-label*="Right-click the ringed wreck"]');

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
    await first.waitForSelector("#veil");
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
