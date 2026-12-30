/// <reference lib="dom" />

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Browser, Page } from "playwright";
import { launchChromium, launchThrough } from "./launch.js";
import { frame, type Camera } from "../../render/camera.js";
import { FleetDocument } from "../../editor/fleetDocument.js";
import { fleetSnapshot } from "../../editor/fleetPreview.js";
import { LINE_OF_BATTLE } from "../../scenarios/fleets.js";
import { fleetRoute as handedFleet } from "../../editor/handoff.js";

/**
 * The fleet editor, driven in a real browser: the wiring between the app's
 * Fleet route and `FleetDocument`, whose arithmetic `tests/fleetEditor.test.ts`
 * checks.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const appPage = join(root, "dist", "index.html");
const fleetRoute = (): string => `${pathToFileURL(appPage).href}#/fleet`;

let browser: Browser;
let page: Page;
const problems: string[] = [];

async function canvasCentre(p: Page): Promise<{ x: number; y: number }> {
    const box = await p.locator("#view").boundingBox();
    if (box === null) throw new Error("the canvas has no box");
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Where a point of the stock fleet lands on screen, worked out the way the
 * page fits its view, so a test can click a fighter too small to find by eye.
 */
async function onScreen(p: Page, x: number, y: number): Promise<{ x: number; y: number }> {
    const box = await p.locator("#view").boundingBox();
    const size = await p.evaluate(() => {
        const canvas = document.getElementById("view") as HTMLCanvasElement;
        return { width: canvas.width, height: canvas.height };
    });
    if (box === null) throw new Error("the canvas has no box");
    const camera: Camera = { x: 0, y: 0, scale: 1 };
    frame(camera, fleetSnapshot(new FleetDocument(LINE_OF_BATTLE, () => null).view), size.width, size.height, 1);
    const cssPerPx = box.width / size.width;
    return {
        x: box.x + (size.width / 2 + (x - camera.x) * camera.scale) * cssPerPx,
        y: box.y + (size.height / 2 - (y - camera.y) * camera.scale) * cssPerPx,
    };
}

const shipCount = async (p: Page): Promise<string> => (await p.locator("#stats tr").first().textContent()) ?? "";

beforeAll(async () => {
    browser = await launchChromium();
    page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
    // Under the test's own timeout, so a step that hangs fails naming itself.
    page.setDefaultTimeout(15_000);
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
        if (message.type() === "error") problems.push(`console: ${message.text()}`);
    });
    await page.goto(fleetRoute());
    await page.waitForFunction(() => (document.getElementById("stats")?.textContent ?? "").includes("mass at launch"));
}, 120_000);

afterAll(async () => {
    await browser?.close();
});

/** Start a new fleet from the menu, leaving any unsaved work behind when asked. */
async function newFleet(): Promise<void> {
    await page.click("#menuButton");
    await page.click("#newFleet");
    if ((await page.locator("#leaveUnsaved").count()) > 0) await page.click("#leaveUnsaved");
}

describe("the fleet editor in a browser", () => {
    it("opens the stock fleet without errors", async () => {
        expect(problems).toEqual([]);
        expect(await page.inputValue("#fleetName")).toBe("Line of Battle");
        expect(await shipCount(page)).toBe("ships5");
        expect(await page.textContent("#problems")).toBe("None.");
    });

    it("selects the ship under the pointer and moves it by dragging", async () => {
        // The gunship stands at the fleet's origin, in the middle of the fitted view.
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x, centre.y);
        expect(await page.textContent("#selectionTitle")).toBe("Ship: Gunship");
        await page.mouse.move(centre.x, centre.y);
        await page.mouse.down();
        await page.mouse.move(centre.x - 60, centre.y, { steps: 5 });
        await page.mouse.up();
        expect(Number(await page.inputValue("#entryX"))).toBeLessThan(0);
        await page.click("#undo");
        expect(await page.inputValue("#entryX")).toBe("0");
    });

    it("steps into a group on a second click and moves one member within it", async () => {
        const lower = await onScreen(page, 0, -120);
        await page.mouse.click(lower.x, lower.y);
        expect(await page.textContent("#selectionTitle")).toBe("Group: Fighter Pair");
        await page.mouse.click(lower.x, lower.y);
        expect(await page.textContent("#selectionTitle")).toBe("Ship: Dinky in Fighter Pair");
        expect(await page.inputValue("#entryY")).toBe("-120");
        await page.mouse.move(lower.x, lower.y);
        await page.mouse.down();
        await page.mouse.move(lower.x - 60, lower.y, { steps: 5 });
        await page.mouse.up();
        expect(Number(await page.inputValue("#entryX"))).toBeLessThan(0);
        await page.click("#upLevel");
        expect(await page.textContent("#selectionTitle")).toBe("Group: Fighter Pair");
        expect(await page.inputValue("#entryX")).toBe("0");
        await page.click("#undo");
    });

    it("renames, dissolves and makes groups", async () => {
        const lower = await onScreen(page, 0, -120);
        await page.mouse.click(lower.x, lower.y);
        // A click on what is already selected steps into it; the group is a level up.
        if ((await page.textContent("#selectionTitle"))?.startsWith("Ship")) await page.click("#upLevel");
        expect(await page.textContent("#selectionTitle")).toBe("Group: Fighter Pair");
        await page.fill("#groupName", "Escort");
        await page.press("#groupName", "Enter");
        expect(await page.textContent("#selectionTitle")).toBe("Group: Escort");
        // Dissolved, its two ships are selected where they stood, and none is lost.
        await page.click("#dissolveGroup");
        expect(await page.textContent("#selectionTitle")).toBe("2 selected");
        expect(await shipCount(page)).toBe("ships5");
        // And made again, of the same two.
        await page.click("#makeGroup");
        expect(await page.textContent("#selectionTitle")).toBe("Group: Group");
        expect(await shipCount(page)).toBe("ships5");
        // Undone back to the stock fleet as it was.
        for (let i = 0; i < 5 && !/Fighter Pair/.test((await page.textContent("#selectionTitle")) ?? ""); i++) {
            await page.click("#undo");
        }
        expect(await page.textContent("#selectionTitle")).toMatch(/Fighter Pair/);
        expect(await shipCount(page)).toBe("ships5");
        expect(problems).toEqual([]);
    });

    it("adds a ship from the library, clear of the rest", async () => {
        expect(await page.textContent("#designList")).toMatch(/Dinky2 at start/);
        await page.click("#addShip");
        // The fleet's own designs first, then the library.
        expect(await page.locator("#addMenu h3").allTextContents()).toEqual(["In this fleet", "Star Wars", "Stock"]);
        expect((await page.locator("#addMenu button").allTextContents()).slice(0, 4)).toEqual([
            "Beam Corvette",
            "Corvette",
            "Dinky",
            "Gunship",
        ]);
        await page.click('#addMenu button:text-is("Dinky")');
        expect(await page.isVisible("#addMenu")).toBe(false);
        expect(await shipCount(page)).toBe("ships6");
        expect(await page.textContent("#designList")).toMatch(/Dinky3 at start/);
        // Placed beside the fleet, not on top of the ship in the middle of the view.
        expect(await page.textContent("#problems")).not.toContain("overlap");
    });

    it("swaps the selected ship for another design, and undoes it", async () => {
        const x = await page.inputValue("#entryX");
        await page.selectOption("#entryDesign", { label: "Corvette" });
        expect(await page.textContent("#selectionTitle")).toBe("Ship: Corvette");
        expect(await page.inputValue("#entryX")).toBe(x);
        // One the fleet does not carry yet comes from the library, and is embedded.
        await page.selectOption("#entryDesign", { label: "Catamaran" });
        expect(await page.textContent("#selectionTitle")).toBe("Ship: Catamaran");
        expect(await page.textContent("#stats")).toMatch(/Catamaran/);
        await page.click("#undo");
        await page.click("#undo");
        expect(await page.textContent("#selectionTitle")).toBe("Ship: Dinky");
        expect(await page.textContent("#stats")).not.toMatch(/Catamaran/);
        expect(await page.isVisible("#designRow")).toBe(true);
    });

    it("forks the selected ship onto a copy of its design, and undoes it", async () => {
        await page.click("#forkDesign");
        expect(await page.textContent("#selectionTitle")).toBe("Ship: Dinky 2");
        expect(await page.textContent("#stats")).toMatch(/Dinky 2/);
        await page.click("#undo");
        expect(await page.textContent("#selectionTitle")).toBe("Ship: Dinky");
        expect(problems).toEqual([]);
    });

    it("repeats a ship as a setting that updates as it is typed", async () => {
        await page.fill("#entryX", "-300");
        await page.fill("#repeatCount", "4");
        expect(await shipCount(page)).toBe("ships9");
        expect(await page.isVisible("#stepRow")).toBe(true);
        await page.fill("#stepY", "50");
        // The copies stand either side of the entry, so its position stays as typed.
        expect(await page.inputValue("#entryX")).toBe("-300");
        expect(await page.textContent("#problems")).toBe("None.");
        await page.fill("#repeatCount", "1");
        expect(await shipCount(page)).toBe("ships6");
        await page.click("#deleteEntry");
        expect(await shipCount(page)).toBe("ships5");
    });

    it("does not say a stock design differs from a player's ship of its name", async () => {
        await page.evaluate(() => {
            localStorage.setItem(
                "scs2d.ship.My ships/Dinky",
                JSON.stringify({ formatVersion: 1, name: "Dinky", modules: [{ kind: "core", x: 0, y: 0, length: 2, width: 2 }] }),
            );
        });
        // Written behind the page's back, as another tab would, which the browser tells it of.
        await page.evaluate(() => window.dispatchEvent(new StorageEvent("storage", { key: "scs2d.ship.My ships/Dinky" })));
        expect(await page.textContent("#problems")).not.toMatch(/differs/);
    });

    it("saves a changed fleet from the bar, and offers no save once it is", async () => {
        await page.fill("#fleetName", "Bar Fleet");
        await page.press("#fleetName", "Enter");
        expect(await page.isEnabled("#save")).toBe(true);
        await page.click("#save");
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("scs2d.fleet.Bar Fleet") ?? "null"));
        expect(saved?.formatVersion).toBe(1);
        await page.waitForFunction(() => (document.getElementById("save") as HTMLButtonElement).disabled);
        expect(problems).toEqual([]);
    });

    it("saves a fleet to browser storage as a fleet file", async () => {
        await page.fill("#fleetName", "Saved Fleet");
        await page.press("#fleetName", "Enter");
        await page.click("#menuButton");
        await page.click("#saveFleet");
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("scs2d.fleet.Saved Fleet") ?? "null"));
        expect(saved?.formatVersion).toBe(1);
        expect(saved?.ships).toHaveLength(4);
        expect(problems).toEqual([]);
    });

    it("hands the fleet being edited to a custom battle as its first side", async () => {
        await launchThrough(page, "#battleLink");
        await page.waitForFunction(() => document.getElementById("custom")?.hidden === false);
        expect(await page.locator("#fleetSlots select option:checked").first().textContent()).toBe("Saved Fleet (from the editor)");
        expect(await page.textContent("#play")).toBe("Play");
        expect(await page.isDisabled("#fight")).toBe(false);
        // The address is tidied, so a reload is the custom battle and not the hand-over again.
        expect(new URL(page.url()).hash).toBe("#/simulator?scene=custom");
        expect(problems).toEqual([]);
    });

    it("offers to update a design that differs from the library copy", async () => {
        // The fleet carries the player's Dinky, older than the one saved above.
        const older = { ...LINE_OF_BATTLE.designs["Dinky"]!, category: "My ships", notes: "older" };
        const fleet = { ...LINE_OF_BATTLE, designs: { ...LINE_OF_BATTLE.designs, Dinky: older } };
        await page.goto(`${pathToFileURL(appPage).href}#${handedFleet(fleet)}`);
        await page.waitForFunction(() => (document.getElementById("problems")?.textContent ?? "").includes("differs"));
        expect(await page.textContent("#problems")).toMatch(/Dinky differs from the library's Dinky/);
        await page.click('button[data-refresh="Dinky"]');
        expect(await page.textContent("#problems")).not.toMatch(/differs/);
        await page.click("#undo");
        expect(await page.textContent("#problems")).toMatch(/differs/);
        await page.evaluate(() => localStorage.removeItem("scs2d.ship.My ships/Dinky"));
    });

    it("opens a ship of the fleet in the ship editor and brings the design back", async () => {
        await page.goto(fleetRoute());
        await page.waitForFunction(() => (document.getElementById("stats")?.textContent ?? "").includes("mass at launch"));
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x, centre.y);
        expect(await page.textContent("#selectionTitle")).toBe("Ship: Gunship");
        await page.click("#editDesign");
        await page.waitForURL(/#\/ship\?design=/);
        expect(await page.textContent("#inFleetTitle")).toBe("In Line of Battle");
        expect(await page.inputValue("#shipName")).toBe("Gunship");
        // The fleet's design: no other ship to open here, and nothing that would leave it behind.
        expect(await page.locator("#ship").count()).toBe(0);
        expect(await page.isVisible("#saveShip")).toBe(true);
        expect(await page.locator("#newShip").count()).toBe(0);
        await page.click("#menuButton");
        expect(await page.locator("#duplicateShip").count()).toBe(0);
        await page.click("#resume");
        await launchThrough(page, "#backToFleet");
        await page.waitForURL(/index\.html#\/fleet\?fleet=/);
        expect(await page.inputValue("#fleetName")).toBe("Line of Battle");
        expect(problems).toEqual([]);
    });

    it("opens any design the fleet carries from its list of designs", async () => {
        await page.click('#designList a[data-design="Corvette"]');
        await page.waitForURL(/#\/ship\?design=/);
        expect(await page.textContent("#inFleetTitle")).toBe("In Line of Battle");
        expect(await page.inputValue("#shipName")).toBe("Corvette");
        await launchThrough(page, "#backToFleet");
        await page.waitForURL(/index\.html#\/fleet\?fleet=/);
        expect(problems).toEqual([]);
    });

    it("starts a new design from New ship, highlighted while the fleet is empty, and places it", async () => {
        await page.goto(fleetRoute());
        await newFleet();
        expect(await page.getAttribute("#newDesign", "data-variant")).toBe("primary");
        // Empty, it has no designs to list, and having no ships is a problem.
        expect(await page.locator("#designList").count()).toBe(0);
        expect(await page.textContent("#problems")).toContain("The fleet has no ships");
        expect(await page.textContent("#canvasHint")).toContain("Add new ship");
        await page.click("#newDesign");
        await page.waitForURL(/#\/ship\?design=/);
        expect(await page.inputValue("#shipName")).toBe("Ship 1");
        // A fleet's design can take the tutorial, as a new player's first ship does.
        await page.click("#helpOpen");
        expect(await page.isDisabled("#shipHelpTutorial")).toBe(false);
        await page.click("#shipHelpClose");
        // A blank design: its core is the thing to add first.
        const core = page.locator('[data-add="core"]');
        expect(await core.getAttribute("data-variant")).toBe("primary");
        await core.click();
        expect(await core.getAttribute("data-variant")).toBe("plain");
        await launchThrough(page, "#backToFleet");
        await page.waitForURL(/index\.html#\/fleet\?fleet=/).catch(() => {
            throw new Error(`Back to fleet went to ${page.url().slice(0, 300)}`);
        });
        await page.locator('#designList a[data-design="Ship 1"]').waitFor();
        expect(await page.locator("#canvasHint").count()).toBe(0);
        // Another of a design, from its row, beside the first.
        await page.click('[data-add-one="Ship 1"]');
        expect(await page.textContent("#designList")).toContain("2 at start");
        expect(await page.textContent("#problems")).not.toContain("overlap");
        expect(await page.getAttribute("#newDesign", "data-variant")).toBe("plain");
        expect(problems).toEqual([]);
    });

    it("places each ship added beside the others rather than on top of them", async () => {
        await page.goto(fleetRoute());
        await newFleet();
        // The hint sits under the fleet's origin, and moves with it.
        const hint = async (): Promise<number> => (await page.locator("#canvasHint").boundingBox())!.x;
        const before = await hint();
        const box = (await page.locator("#view").boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 4 });
        await page.mouse.up();
        expect((await hint()) - before).toBeCloseTo(120, -1);
        for (let n = 0; n < 2; n++) {
            await page.click("#addShip");
            await page.getByRole("menuitem", { name: "Corvette" }).first().click();
            // The first at the formation's centre, wherever the view had gone.
            if (n === 0) expect([await page.inputValue("#entryX"), await page.inputValue("#entryY")]).toEqual(["0", "0"]);
        }
        expect(await page.textContent("#problems")).not.toContain("overlap");
        // The view's settings sit in the corner, out of the way.
        const bar = (await page.getByRole("toolbar", { name: "What the view shows" }).boundingBox())!;
        const view = (await page.locator("#view").boundingBox())!;
        expect(bar.y).toBeGreaterThan(view.y + view.height / 2);
        expect(problems).toEqual([]);
    });
});
