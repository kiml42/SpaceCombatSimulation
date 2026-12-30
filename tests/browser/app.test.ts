/// <reference lib="dom" />

import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Browser } from "playwright";
import { driverNote, launchChromium, launchThrough, shownPixels } from "./launch.js";
import { serialiseBlueprint } from "../../sim/index.js";
import { DEFAULT_SETUP, serialiseBattleSetup } from "../../scenarios/customBattle.js";
import { battleRoute, shipFleet } from "../../editor/handoff.js";
import { CORVETTE } from "../../scenarios/blueprints.js";

/**
 * The React app as built, opened from disk: browsers will not load a module
 * script from `file://`, so this is what fails if the app ever stops being
 * one self-contained file.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const appPage = join(root, "dist", "index.html");

let browser: Browser;

beforeAll(async () => {
    browser = await launchChromium();
});

// Every page a test opened, closed whether it passed or not: a battle left open
// goes on running, and slowed the tests after it by three times and more.
afterEach(async () => {
    for (const context of browser?.contexts() ?? []) await context.close();
});

afterAll(async () => {
    await browser?.close();
});

it("renders from a file, with its styles, and links to every screen", async () => {
    const page = await browser.newPage();
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
        if (message.type() === "error") problems.push(message.text());
    });
    await page.goto(pathToFileURL(appPage).href);

    const heading = page.getByRole("heading", { name: "Space Combat Simulation" });
    await heading.waitFor();
    // Styled by the tokens and by Linaria, so neither was dropped from the one file.
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(11, 15, 22)");
    expect(await heading.evaluate((element) => getComputedStyle(element).fontWeight)).toBe("600");
    expect(await page.getByRole("main").getByRole("link", { name: "Evolution" }).getAttribute("href")).toBe("#/evolution");
    expect(problems).toEqual([]);
});

it("opens an editor's fleet on the Battle route, from its link or an old one, paused", async () => {
    const href = `index.html#${battleRoute(shipFleet(CORVETTE))}`;
    const old = `index.html${href.slice(href.indexOf("?fleet=")).replace("?", "#")}`;
    for (const link of [href, old]) {
        const page = await browser.newPage();
        const problems: string[] = [];
        page.on("pageerror", (error) => problems.push(error.message));
        await page.goto(new URL(link, pathToFileURL(appPage)).href);
        await page.waitForFunction(() => document.querySelectorAll("#fleetSlots .slot").length === 1, null, { timeout: 10_000 });
        expect(await page.locator("#fleetSlots option:checked").textContent()).toMatch(/\(from the editor\)$/);
        expect(await page.textContent("#play")).toBe("Play");
        expect(new URL(page.url()).hash).toBe("#/simulator?scene=custom");
        expect(problems).toEqual([]);
        await page.close();
    }
});

it("routes by the hash from a file, and lists what browser storage holds", async () => {
    const page = await browser.newPage();
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(pathToFileURL(appPage).href);

    const probe = JSON.stringify(serialiseBlueprint({ ...CORVETTE, name: "Probe" }));
    await page.evaluate((text) => localStorage.setItem("scs2d.ship.My ships/Probe", text), probe);

    await page
        .getByRole("region", { name: "Sandbox" })
        .getByRole("link", { name: /^Library/ })
        .click();
    expect(new URL(page.url()).hash).toBe("#/library");
    const ships = page.getByRole("region", { name: "Ships" });
    await expect.poll(() => ships.textContent()).toContain("My shipsProbe");

    // The route survives a reload: it is in the address, not in memory.
    await page.reload();
    await page.getByRole("region", { name: "Ships" }).waitFor();

    // A fleet's Edit opens it in the fleet editor.
    await page.getByRole("button", { name: "Edit Line of Battle" }).click();
    await page.waitForSelector("#fleetName");
    expect(await page.inputValue("#fleetName")).toBe("Line of Battle");
    await page.evaluate(() => localStorage.removeItem("scs2d.ship.My ships/Probe"));
    expect(problems).toEqual([]);
});

it("runs a battle on its route, and lets go of it on leaving", async () => {
    const page = await browser.newPage();
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
        if ((message.type() === "error" || message.type() === "warning") && !driverNote(message.text())) problems.push(message.text());
    });
    // Counted, to see the battle's clock stop when the route is left.
    await page.addInitScript(() => {
        const request = window.requestAnimationFrame.bind(window);
        Reflect.set(window, "framesAsked", 0);
        window.requestAnimationFrame = (callback) => {
            Reflect.set(window, "framesAsked", (Reflect.get(window, "framesAsked") as number) + 1);
            return request(callback);
        };
    });
    // The Simulator's old address, which links made before it was renamed still carry.
    await page.goto(`${pathToFileURL(appPage).href}#/battle`);
    await expect.poll(() => new URL(page.url()).hash).toBe("#/simulator");

    const readout = page.getByLabel("Battle time");
    const step = async (): Promise<number> => Number(/step (\d+)/.exec((await readout.textContent()) ?? "")?.[1] ?? -1);
    await expect.poll(step).toBeGreaterThan(30);
    // The frame rate, beside the battle's time, so how fast it draws can be read off.
    await expect.poll(async () => (await page.getByLabel("Frame rate").textContent()) ?? "").toMatch(/^\d+ fps$/);
    const { data } = await shownPixels(page.locator("#view"));
    let lit = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! + data[i + 1]! + data[i + 2]! > 120) lit++;
    expect(lit).toBeGreaterThan(500);

    await page.getByRole("button", { name: "Pause" }).click();
    // The readout is sampled, so it settles a sample after the battle stops.
    await page.waitForTimeout(300);
    const held = await step();
    await page.waitForTimeout(400);
    expect(await step()).toBe(held);
    await page.getByRole("button", { name: "Step" }).click();
    await expect.poll(step).toBe(held + 1);

    // Kept under the old viewer's own key.
    await page.getByRole("combobox", { name: "speed" }).selectOption("4");
    expect(JSON.parse((await page.evaluate(() => localStorage.getItem("scs2d.view.viewer")))!)).toMatchObject({ speed: 4 });

    // Through the menu, which pauses the battle, to the main menu and on.
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("button", { name: "Main menu" }).click();
    await page
        .getByRole("region", { name: "Sandbox" })
        .getByRole("link", { name: /^Library/ })
        .click();
    await page.getByRole("region", { name: "Ships" }).waitFor();
    const before = (await page.evaluate(() => Reflect.get(window, "framesAsked"))) as number;
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => Reflect.get(window, "framesAsked"))).toBe(before);
    expect(await page.getByRole("toolbar").count()).toBe(0);

    // The library's menu button goes straight back.
    await page.getByRole("button", { name: "Menu" }).click();
    await page.locator('a[href="#/simulator"]').click();
    expect(await page.getByRole("combobox", { name: "speed" }).inputValue()).toBe("4");
    await page.evaluate(() => localStorage.removeItem("scs2d.view.viewer"));
    expect(problems).toEqual([]);
});

it("draws a battle with WebGL, leaving the 2D view clear", async () => {
    const page = await browser.newPage();
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
        // Not the GPU driver's own notes, such as the stall reading the screenshot back causes.
        if ((message.type() === "error" || message.type() === "warning") && !driverNote(message.text())) problems.push(message.text());
    });
    // No arcs, whose wash over the grid would change its colour.
    await page.addInitScript(() => localStorage.setItem("scs2d.view.viewer", JSON.stringify({ arcs: "none" })));
    await page.goto(`${pathToFileURL(appPage).href}#/simulator`);
    const readout = page.getByLabel("Battle time");
    // Slower to start than Canvas2D in a browser without a GPU, which draws WebGL in software.
    await expect
        .poll(async () => Number(/step (\d+)/.exec((await readout.textContent()) ?? "")?.[1] ?? -1), { timeout: 15_000 })
        .toBeGreaterThan(30);
    // There is no other way to draw it.
    expect(await page.getByRole("button", { name: /^Draw:/ }).count()).toBe(0);
    // Pixi's canvas, under the 2D one, which holds nothing but what is dragged or placed.
    expect(await page.locator("canvas[aria-hidden]:not(#strips)").count()).toBe(1);
    const painted2D = await page.evaluate(() => {
        const canvas = document.getElementById("view") as HTMLCanvasElement;
        const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
        let count = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) count++;
        return count;
    });
    expect(painted2D).toBe(0);
    // What shows is WebGL's: the grid, in GRID's colour (render/backdrop.ts).
    const { data } = await shownPixels(page.locator("#view"));
    let grid = 0;
    for (let i = 0; i < data.length; i += 4) {
        if (Math.abs(data[i]! - 0x16) + Math.abs(data[i + 1]! - 0x1d) + Math.abs(data[i + 2]! - 0x29) <= 3) grid++;
    }
    // A few lines' worth: with the 2D view empty, any at all are Pixi's.
    expect(grid).toBeGreaterThan(20);
    expect(problems).toEqual([]);
    await page.close();
});

it("draws fleet pictures with the shared WebGL renderer, once it has started", async () => {
    const page = await browser.newPage();
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(`${pathToFileURL(appPage).href}#/evolution`);
    const drawn = (): Promise<boolean> =>
        page.evaluate(() => {
            const canvas = document.querySelector(".kind canvas") as HTMLCanvasElement | null;
            const data = canvas?.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
            return data !== undefined && new Set(data).size >= 3;
        });
    // Slowly, where WebGL is drawn in software.
    await expect.poll(drawn, { timeout: 20_000 }).toBe(true);
    // One renderer for all of them, off the page.
    expect(await page.locator("canvas[aria-hidden]:not(#strips)").count()).toBe(0);
    expect(problems).toEqual([]);
    await page.close();
});

it("draws a design as an icon on a transparent background, and hands over a favicon", async () => {
    const page = await browser.newPage({ acceptDownloads: true });
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(`${pathToFileURL(appPage).href}#/icon`);
    const icon = page.getByLabel("The icon, 512 px");
    const pixels = (): Promise<{ clear: number; drawn: number }> =>
        icon.evaluate((canvas: HTMLCanvasElement) => {
            if (canvas.width === 0) return { clear: 0, drawn: 0 };
            const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
            let clear = 0;
            for (let i = 3; i < data.length; i += 4) if (data[i] === 0) clear++;
            return { clear, drawn: data.length / 4 - clear };
        });
    // Slowly, where WebGL is drawn in software.
    await expect.poll(async () => (await pixels()).drawn, { timeout: 20_000 }).toBeGreaterThan(1000);
    // The corners are left clear: no battle background behind it.
    expect((await pixels()).clear).toBeGreaterThan(1000);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "favicon.ico" }).click()]);
    expect(download.suggestedFilename()).toMatch(/\.ico$/);
    expect(problems).toEqual([]);
    await page.close();
});

it.each(["ship", "fleet"])(
    "draws the %s editor with WebGL, handles and all, leaving its 2D canvas clear",
    async (route) => {
        const page = await browser.newPage();
        const problems: string[] = [];
        page.on("pageerror", (error) => problems.push(error.message));
        await page.goto(`${pathToFileURL(appPage).href}#/${route}`);
        const view = page.locator("canvas:not([aria-hidden])").first();
        const box = (await view.boundingBox())!;
        // Something picked, so its handles are drawn too.
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        expect(await page.locator("canvas[aria-hidden]:not(#strips):not([data-thumb])").count()).toBe(1);
        const painted2D = (): Promise<number> =>
            view.evaluate((canvas: HTMLCanvasElement) => {
                const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
                let count = 0;
                for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) count++;
                return count;
            });
        // Pixi draws it all, slowly where WebGL is drawn in software.
        await expect
            .poll(
                async () => {
                    const { data } = await shownPixels(view);
                    let lit = 0;
                    for (let i = 0; i < data.length; i += 4) if (data[i]! + data[i + 1]! + data[i + 2]! > 120) lit++;
                    return lit;
                },
                { timeout: 15_000 },
            )
            .toBeGreaterThan(500);
        expect(await painted2D()).toBe(0);
        expect(problems).toEqual([]);
        await page.close();
    },
    30_000,
);

it("sets up a custom battle, from the library and from a battle file, and fights it", async () => {
    const page = await browser.newPage();
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
        if ((message.type() === "error" || message.type() === "warning") && !driverNote(message.text())) problems.push(message.text());
    });
    await page.goto(`${pathToFileURL(appPage).href}#/simulator`);
    const readout = page.getByLabel("Battle time");
    const step = async (): Promise<number> => Number(/step (\d+)/.exec((await readout.textContent()) ?? "")?.[1] ?? -1);

    await page.getByRole("button", { name: "Custom", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Custom battle" });
    await expect.poll(() => panel.getByRole("button", { name: "Fight" }).isDisabled()).toBe(true);
    await panel.getByRole("button", { name: "Add fleet" }).click();
    await panel.getByRole("button", { name: "Add fleet" }).click();
    await panel.getByRole("combobox", { name: "Side 2" }).selectOption("ship:Stock/Corvette");

    // Set up, it waits at its first step to be looked over.
    await expect.poll(step).toBe(0);
    await expect.poll(() => page.getByRole("button", { name: "Play" }).count()).toBe(1);
    await panel.getByRole("button", { name: "Fight" }).click();
    await expect.poll(step).toBeGreaterThan(20);
    await expect.poll(() => panel.getByRole("region", { name: "Sides" }).textContent()).toContain("Corvette1/1 ships");

    const file = JSON.stringify(
        serialiseBattleSetup({ ...DEFAULT_SETUP, fleets: [shipFleet(CORVETTE), shipFleet(CORVETTE)], range: 3500 }),
    );
    await panel
        .locator('input[type="file"]:not([multiple])')
        .setInputFiles({ name: "two.battle.json", mimeType: "application/json", buffer: Buffer.from(file) });
    await expect.poll(() => panel.getByLabel("range m", { exact: true }).inputValue()).toBe("3500");
    expect(await panel.getByRole("combobox", { name: "Side 1" }).locator("option:checked").textContent()).toBe(`${CORVETTE.name} (file)`);
    await expect.poll(step).toBe(0);
    expect(problems).toEqual([]);
});

it("takes a side of a custom battle to its editor and back, keeping the rest of the setup", async () => {
    const page = await browser.newPage();
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(`${pathToFileURL(appPage).href}#/simulator`);
    const panel = page.getByRole("complementary", { name: "Custom battle" });
    const side = (n: number) => panel.getByRole("combobox", { name: `Side ${n}` });

    await page.getByRole("button", { name: "Custom", exact: true }).click();
    await panel.getByRole("button", { name: "Add fleet" }).click();
    await panel.getByRole("button", { name: "Add fleet" }).click();
    await side(2).selectOption("ship:Stock/Corvette");
    await panel.getByLabel("range m", { exact: true }).fill("2500");
    const first = await side(1).inputValue();

    // A single ship goes to the ship editor, and comes back under the name it was given there.
    await panel.getByRole("button", { name: "Edit side 2" }).click();
    await page.waitForSelector("#shipName");
    expect(await page.inputValue("#shipName")).toBe("Corvette");
    await page.fill("#shipName", "Corvette Mk II");
    await launchThrough(page, "#battleLink");
    await expect.poll(() => side(2).inputValue()).toBe("ship:My ships/Corvette Mk II");
    expect(await side(1).inputValue()).toBe(first);
    expect(await panel.getByLabel("range m", { exact: true }).inputValue()).toBe("2500");

    // A fleet goes to the fleet editor, and the side edited before stays as it came back.
    await panel.getByRole("button", { name: "Edit side 1" }).click();
    await page.waitForSelector("#fleetName");
    expect(`fleet:${await page.inputValue("#fleetName")}`).toBe(first);
    await launchThrough(page, "#battleLink");
    await expect.poll(() => side(1).inputValue()).toBe(first);
    expect(await side(2).inputValue()).toBe("ship:My ships/Corvette Mk II");
    expect(await panel.getByLabel("range m", { exact: true }).inputValue()).toBe("2500");
    expect(problems).toEqual([]);
});

it("gives orders, tells doctrine and adds ships on the Battle route", async () => {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
        if ((message.type() === "error" || message.type() === "warning") && !driverNote(message.text())) problems.push(message.text());
    });
    await page.goto(`${pathToFileURL(appPage).href}#/simulator`);
    type Viewer = {
        screenOf(i: number): { x: number; y: number };
        orders: { command: { kind: string } }[];
        battle: { ships: { count: number } };
        placing: boolean;
    };
    const viewer = <T>(read: (v: Viewer) => T): Promise<T> => page.evaluate(`(${read.toString()})(window.viewer)`) as Promise<T>;
    await expect.poll(() => viewer((v) => v.screenOf(0) !== null)).toBe(true);
    // Far enough in that each ship has picked a fight, then held still to be clicked on.
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "Pause" }).click();
    const canvas = (await page.getByLabel("Battle", { exact: true }).boundingBox())!;
    const click = async (ship: number, options: { right?: boolean } = {}): Promise<void> => {
        const p = await page.evaluate((i) => (window as unknown as { viewer: Viewer }).viewer.screenOf(i), ship);
        await page.mouse.click(canvas.x + p.x, canvas.y + p.y, { button: options.right ? "right" : "left" });
        // Past the double-click interval, and long enough for the camera to settle.
        await page.waitForTimeout(800);
    };

    const bar = page.getByRole("toolbar", { name: "Orders" });
    expect(await bar.count()).toBe(0);
    await click(0);
    await bar.waitFor();
    // In the duel, ships 0 and 1 are a side and ship 2 the other.
    await click(2, { right: true });
    await expect.poll(() => viewer((v) => v.orders.length)).toBe(1);
    expect(JSON.stringify(await viewer((v) => v.orders[0]!.command))).toContain('"attack"');
    const queue = bar.getByRole("list", { name: "Its orders" });
    await expect.poll(() => queue.textContent()).toContain("attack");
    await queue.getByRole("button").first().click();
    await expect.poll(() => viewer((v) => v.orders.at(-1)!.command.kind)).toBe("drop");
    await bar.getByRole("button", { name: "Stop" }).click();
    await expect.poll(() => viewer((v) => v.orders.at(-1)!.command.kind)).toBe("stop");

    // A doctrine box is told when it is left, not on every keystroke.
    await bar.getByRole("button", { name: "Doctrine" }).click();
    const panel = page.getByRole("complementary", { name: "Doctrine" });
    const box = panel.locator("input").first();
    const label = (await box.getAttribute("aria-label"))!;
    await box.fill(String(Number((await box.inputValue()) || 0) + 1));
    expect(await viewer((v) => v.orders.at(-1)!.command.kind)).toBe("stop");
    await box.press("Enter");
    await expect.poll(() => viewer((v) => v.orders.at(-1)!.command.kind)).toBe("doctrine");
    await panel.getByRole("button", { name: `${label} back to its design` }).waitFor();
    await page.keyboard.press("p");
    await expect.poll(() => panel.count()).toBe(0);

    // A ship added where it is pressed, for the side chosen by then.
    const before = await viewer((v) => v.battle.ships.count);
    await page.getByLabel("Add ship").selectOption({ label: "Corvette" });
    expect(await viewer((v) => v.placing)).toBe(true);
    await page.getByLabel("Side it joins").selectOption("1");
    await page.mouse.move(canvas.x + canvas.width * 0.3, canvas.y + canvas.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(canvas.x + canvas.width * 0.4, canvas.y + canvas.height * 0.4, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => viewer((v) => v.battle.ships.count)).toBe(before + 1);
    expect(await page.getByLabel("Add ship").inputValue()).toBe("");
    expect(await viewer((v) => v.orders.at(-1)!.command)).toMatchObject({ kind: "spawn", team: 1 });

    await page.keyboard.press("?");
    await expect.poll(() => page.getByRole("dialog", { name: "Using the Simulator" }).isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    expect(problems).toEqual([]);
});

it("fills the screen from a battle or an editor, and never at the main menu", async () => {
    const page = await browser.newPage();
    const full = () => page.evaluate(() => document.fullscreenElement !== null);
    // Each screen's help opens by itself the first time, over the button. Marked seen on every load, the ship editor's
    // too: what `launch.ts` marks just before it reloads the page can be lost.
    await page.addInitScript(() => {
        for (const screen of ["simulator", "skirmish", "fleet", "ship"]) localStorage.setItem(`scs2d.help.${screen}`, "seen");
    });
    await page.goto(pathToFileURL(appPage).href);
    await page.getByRole("heading", { name: "Space Combat Simulation" }).waitFor();
    expect(await page.getByRole("button", { name: "Full screen" }).count()).toBe(0);

    for (const route of ["simulator", "skirmish", "fleet", "ship"]) {
        await page.evaluate((to) => (location.hash = `#/${to}`), route);
        await page.getByRole("button", { name: "Full screen", exact: true }).click();
        await page.getByRole("button", { name: "Leave full screen" }).click();
        await expect.poll(full).toBe(false);
    }

    // It lasts from one screen to the next, and ends at the main menu.
    await page.getByRole("button", { name: "Full screen", exact: true }).click();
    await expect.poll(full).toBe(true);
    await page.evaluate(() => (location.hash = "#/simulator"));
    await page.locator("#play").waitFor();
    expect(await full()).toBe(true);
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("button", { name: "Main menu" }).click();
    await page.getByRole("heading", { name: "Space Combat Simulation" }).waitFor();
    await expect.poll(full).toBe(false);
});

it("fits a phone's width on every screen with a battle or an editor", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await page.goto(pathToFileURL(appPage).href);
    for (const route of ["simulator", "campaign", "skirmish", "fleet", "ship"]) {
        // By way of the main menu, which has no such button, so the one waited for is this screen's.
        await page.evaluate(() => (location.hash = "#/"));
        await page.locator("#fullScreen").waitFor({ state: "detached" });
        await page.evaluate((to) => (location.hash = `#/${to}`), route);
        await page.locator("#fullScreen").waitFor();
        await page.waitForTimeout(500); // for what is placed once the view is up
        expect(await page.evaluate(() => document.documentElement.scrollWidth), route).toBe(390);
    }
});

it("keeps a custom battle under way when its setup changes, and uses the change on the next Fight", async () => {
    const page = await browser.newPage();
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(`${pathToFileURL(appPage).href}#/simulator`);
    const panel = page.getByRole("complementary", { name: "Custom battle" });

    await page.getByRole("button", { name: "Custom", exact: true }).click();
    await panel.getByRole("button", { name: "Add fleet" }).click();
    await panel.getByRole("button", { name: "Add fleet" }).click();
    await page.click("#fight");
    await page.waitForFunction(() => /t [1-9]/.test(document.body.innerText));
    await panel.getByLabel("range m", { exact: true }).fill("2500");
    await panel.getByLabel("range m", { exact: true }).press("Tab");
    // Not thrown away: it says the change waits, and the battle runs on.
    expect(await page.isVisible("#setupPending")).toBe(true);
    expect(await page.evaluate(() => /t [1-9]/.test(document.body.innerText))).toBe(true);
    await page.click("#fight");
    expect(await page.locator("#setupPending").count()).toBe(0);
    expect(problems).toEqual([]);
});
