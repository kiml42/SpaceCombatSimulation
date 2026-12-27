/// <reference lib="dom" />
// The callbacks handed to `page.evaluate` are serialised and run in the
// browser, so this file needs DOM types even though it executes in Node.

import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Browser, Page } from "playwright";
import { launchChromium, shownPixels, type Pixels } from "./launch.js";
import { EditorDocument } from "../../editor/document.js";
import { previewSnapshot } from "../../editor/preview.js";
import { EDITOR_COVER_GAP, EDITOR_FIT_MARGIN, editorOpenWidth, fitEditor, frame, type Camera } from "../../render/camera.js";
import { CORVETTE } from "../../scenarios/blueprints.js";
import { parseBlueprint, type Blueprint } from "../../sim/index.js";

/** What the ship editor's browser tests share: opening it, and finding things on its view. */

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const appPage = join(root, "dist", "index.html");
export const shipRoute = (): string => `${pathToFileURL(appPage).href}#/ship`;

/** How many distinct colours the view is showing. Blank pages score 1. */
export async function distinctColours(p: Page): Promise<number> {
    const { data } = await shownPixels(p.locator("#view"));
    const seen = new Set<number>();
    for (let i = 0; i < data.length; i += 4) seen.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
    return seen.size;
}

/** What the view shows once the frame now asked for is drawn, to compare with another; nothing over it hovered or focused. */
export async function shownPicture(p: Page): Promise<Pixels> {
    await p.mouse.move(0, 0);
    await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    return shownPixels(p.locator("#view"));
}

/** Whether two pictures are the same, but for a shade of compositing noise where a panel lies over the view. */
export function alike(a: Pixels, b: Pixels): boolean {
    if (a.data.length !== b.data.length) return false;
    for (let i = 0; i < a.data.length; i++) if (Math.abs(a.data[i]! - b.data[i]!) > 4) return false;
    return true;
}

/** How many pixels in the view are the fault mark's red. */
export async function redPixels(p: Page): Promise<number> {
    // The canvases alone: the text over the view can be drawn with coloured edges.
    const { data } = await shownPixels(p.locator("#view"), true);
    let red = 0;
    // The fault's tint over a grey module: redder than it is green or blue, and those two
    // alike. Not the gold selection, nor a gun's orange flash, where green outweighs blue.
    for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
        if (r > g + 40 && r > b + 40 && Math.abs(g - b) < 20) red++;
    }
    return red;
}

/**
 * Open a ship and snap the view to it. Switching ships eases the scale over a
 * few frames, and a test that clicks at a worked-out point cannot wait for it.
 * The list is left first, since F in a focused list picks an entry by letter.
 */
/** Open a ship by its key, or by its name: the player's of that name before the stock one. */
export async function openShip(p: Page, name: string): Promise<void> {
    const key = await p.$eval(
        "#ship",
        (select, wanted) => {
            const values = [...(select as HTMLSelectElement).options].map((option) => option.value);
            return values.includes(wanted)
                ? wanted
                : (values.find((value) => value === `My ships/${wanted}`) ??
                      values.find((value) => value.endsWith(`/${wanted}`)) ??
                      wanted);
        },
        name,
    );
    await leaveFor(p, key);
    await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await p.keyboard.press("f");
}

/** Leave unsaved work behind, if the editor asks. */
export async function leaveIfAsked(p: Page): Promise<void> {
    if ((await p.locator("#leaveUnsaved").count()) > 0) await p.click("#leaveUnsaved");
}

/** Pick a ship from the list by its key or label, leaving any unsaved work behind. */
export async function leaveFor(p: Page, ship: string): Promise<void> {
    await p.selectOption("#ship", ship);
    await leaveIfAsked(p);
}

/** Start a new ship, leaving any unsaved work behind. */
export async function newShip(p: Page): Promise<void> {
    await p.click("#newShip");
    await leaveIfAsked(p);
}

/** Add a module of a kind, by clicking it in Add a module. */
export async function addModule(p: Page, kind: string): Promise<void> {
    await p.click(`[data-add="${kind}"]`);
}

/** Choose one of the menu's items. */
export async function fromMenu(p: Page, item: string): Promise<void> {
    await p.click("#menuButton");
    await p.click(item);
}

/** Whether one of the menu's items is offered, looked at with the menu open and closed again after. */
export async function menuDisabled(p: Page, item: string): Promise<boolean> {
    await p.click("#menuButton");
    const disabled = await p.isDisabled(item);
    await p.click("#resume");
    return disabled;
}

/** The middle of the canvas, where a framed ship's centre of mass sits. */
export async function canvasCentre(p: Page): Promise<{ x: number; y: number }> {
    const box = await p.locator("#view").boundingBox();
    if (box === null) throw new Error("the canvas has no box");
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Where the middle of what a fit frames lands on screen, fitted with what is laid over the view now kept clear of. */
export async function fittedCentre(p: Page): Promise<{ x: number; y: number }> {
    const box = await p.locator("#view").boundingBox();
    if (box === null) throw new Error("the canvas has no box");
    const size = await fittedSize(p, true);
    const cssPerPx = box.width / size.width;
    return { x: box.x + (size.open / 2) * cssPerPx, y: box.y + box.height / 2 };
}

/**
 * The canvas's size, pixels, as it was when the page fitted its view: with no
 * selection's column beside it, which where there is no room to lay it over
 * the view takes its width from the canvas's right
 * and leaves the view's left edge where it was; or as it is `now`, for a view
 * fitted while the column was open.
 */
export async function fittedSize(p: Page, now = false): Promise<{ width: number; height: number; open: number }> {
    const size = await p.evaluate((now) => {
        const canvas = document.getElementById("view") as HTMLCanvasElement;
        const column = document.getElementById("selectionPanel");
        const ratio = canvas.width / canvas.getBoundingClientRect().width;
        // Laid over the view, it takes nothing from it, but a view fitted while it is open is fitted left of it.
        const over = column !== null && canvas.parentElement!.contains(column);
        const beside = now || over ? 0 : (column?.getBoundingClientRect().width ?? 0);
        const coverLeft = now && over ? (column.getBoundingClientRect().left - canvas.getBoundingClientRect().left) * ratio : null;
        return { width: canvas.width + Math.round(beside * ratio), height: canvas.height, coverLeft, ratio };
    }, now);
    return { width: size.width, height: size.height, open: editorOpenWidth(size.width, size.coverLeft, EDITOR_COVER_GAP * size.ratio) };
}

/**
 * Where a point of the stock corvette's blueprint lands on screen once it is
 * framed, worked out the way the page fits its view. The fit centres on the
 * centre of mass, so the core is not at the middle of the canvas.
 */
export async function onCorvette(p: Page, x: number, y: number): Promise<{ x: number; y: number }> {
    const box = await p.locator("#view").boundingBox();
    const size = await fittedSize(p);
    if (box === null) throw new Error("the canvas has no box");
    const design = new EditorDocument(CORVETTE).view.design;
    if (design === null) throw new Error("the corvette does not compile");
    const camera: Camera = { x: 0, y: 0, scale: 1 };
    frame(camera, previewSnapshot(design), size.width, size.height, 1, EDITOR_FIT_MARGIN);
    const cssPerPx = 1 / (await p.evaluate(() => window.devicePixelRatio || 1));
    return {
        x: box.x + (size.width / 2 + (x - camera.x) * camera.scale) * cssPerPx,
        y: box.y + (size.height / 2 - (y - camera.y) * camera.scale) * cssPerPx,
    };
}

/** A plate to shape, with a core beside it to hang it from. */
export const PLATE: Blueprint = {
    name: "Plate",
    modules: [
        { kind: "core", x: -4, y: 0, length: 4, width: 4 },
        { kind: "structure", x: 0, y: 0, length: 4, width: 4 },
    ],
};

/**
 * A hull whose faces are off the grid, with a plate adrift of it and one
 * turned to an angle no increment offers.
 *
 * Its faces are at 2.3 and 6.3, which no grid the editor offers has a line on,
 * so a plate that comes to rest flush with one got there by landing on the
 * layout rather than by rounding. Written as a file, where angles are in
 * degrees, since that is how a ship reaches the editor.
 */
export const SNAPPING_FILE = {
    formatVersion: 1,
    name: "Snapping",
    modules: [
        { kind: "structure", x: -3.7, y: 0, length: 4, width: 4, angle: 20 },
        { kind: "core", x: 0.3, y: 0, length: 4, width: 4 },
        { kind: "structure", x: 4.3, y: 0, length: 4, width: 4 },
        { kind: "structure", x: 12, y: 0, length: 4, width: 4 },
    ],
};
export const SNAPPING: Blueprint = parseBlueprint(SNAPPING_FILE);

/**
 * Where a blueprint's own coordinates land on screen once the page has framed
 * it, and how many pixels a metre is worth there.
 */
export async function framing(
    p: Page,
    blueprint: Blueprint,
    now = false,
): Promise<{ at: (x: number, y: number) => { x: number; y: number }; scale: number; pxScale: number }> {
    const box = await p.locator("#view").boundingBox();
    const size = await fittedSize(p, now);
    if (box === null) throw new Error("the canvas has no box");
    const design = new EditorDocument(blueprint).view.design;
    if (design === null) throw new Error(`${blueprint.name} does not compile`);
    const camera: Camera = { x: 0, y: 0, scale: 1 };
    fitEditor(camera, previewSnapshot(design), size.width, size.height, size.open);
    const cssPerPx = 1 / (await p.evaluate(() => window.devicePixelRatio || 1));
    return {
        at: (x, y) => ({
            x: box.x + (size.width / 2 + (x - camera.x) * camera.scale) * cssPerPx,
            y: box.y + (size.height / 2 - (y - camera.y) * camera.scale) * cssPerPx,
        }),
        scale: camera.scale * cssPerPx,
        pxScale: camera.scale,
    };
}

/** Put a ship's file in the library and open it. */
export async function openWritten(p: Page, name: string, file: unknown): Promise<void> {
    await p.evaluate(
        ([ship, written]) => window.localStorage.setItem(`scs2d.ship.My ships/${ship}`, written as string),
        [name, JSON.stringify(file)],
    );
    await p.reload();
    await openShip(p, name);
    await p.keyboard.press("f");
}

/** The corvette's core, amidships at its origin. */
export const corvetteCore = (p: Page) => onCorvette(p, 0, 0);
/** The corvette's bow gun, at the middle of its box. */
export const corvetteGun = (p: Page) => onCorvette(p, 13, 0);

/** The ship editor open in a browser of its own, with every error its page reports put in `problems`. */
export async function openEditor(problems: string[]): Promise<{ browser: Browser; page: Page }> {
    const browser = await launchChromium();
    // Wide enough for both sidebars, and what is selected laid over the view's right, to leave clear the part of
    // the view the positions the tests click were worked out in.
    const page = await browser.newPage({ viewport: { width: 1900, height: 700 } });
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
        if (message.type() === "error") problems.push(`console: ${message.text()}`);
    });
    try {
        await page.goto(shipRoute());
        await page.waitForFunction(() => (document.getElementById("stats")?.textContent ?? "").includes("Burn"));
    } catch (failure) {
        await browser.close();
        if (problems.length > 0) throw new Error(`the page did not start:\n${problems.join("\n")}`, { cause: failure });
        throw failure;
    }
    return { browser, page };
}
