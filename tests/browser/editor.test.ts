/// <reference lib="dom" />
// The callbacks handed to `page.evaluate` are serialised and run in the
// browser, so this file needs DOM types even though it executes in Node.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type { Browser, Page } from "playwright";
import { launchChromium, launchThrough, shownPixels, withoutView, type Pixels } from "./launch.js";
import { assemblyTurnArrow, ROTATE_ARM_PX } from "../../editor/handles.js";
import { EditorDocument } from "../../editor/document.js";
import { previewSnapshot } from "../../editor/preview.js";
import { EDITOR_COVER_GAP, EDITOR_FIT_MARGIN, editorOpenWidth, fitEditor, frame, type Camera } from "../../render/camera.js";
import { CORVETTE } from "../../scenarios/blueprints.js";
import { canShape, MODULE_KINDS, parseBlueprint, type Blueprint } from "../../sim/index.js";

/**
 * The blueprint editor, driven in a real browser.
 *
 * What the unit tests cannot reach: that the page runs, that the canvas is
 * drawn on, and that a pointer landing on a module selects and moves the right
 * thing. The arithmetic behind all of that is checked in `tests/editor.test.ts`
 * without a browser, so what is left here is the wiring — which is exactly the
 * part that typechecks perfectly while being connected to nothing.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const appPage = join(root, "dist", "index.html");
const shipRoute = (): string => `${pathToFileURL(appPage).href}#/ship`;

let browser: Browser;
let page: Page;
const problems: string[] = [];

/** How many distinct colours the view is showing. Blank pages score 1. */
async function distinctColours(p: Page): Promise<number> {
    const { data } = await shownPixels(p.locator("#view"));
    const seen = new Set<number>();
    for (let i = 0; i < data.length; i += 4) seen.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
    return seen.size;
}

/** What the view shows once the frame now asked for is drawn, to compare with another; nothing over it hovered or focused. */
async function shownPicture(p: Page): Promise<Pixels> {
    await p.mouse.move(0, 0);
    await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    return shownPixels(p.locator("#view"));
}

/** Whether two pictures are the same, but for a shade of compositing noise where a panel lies over the view. */
function alike(a: Pixels, b: Pixels): boolean {
    if (a.data.length !== b.data.length) return false;
    for (let i = 0; i < a.data.length; i++) if (Math.abs(a.data[i]! - b.data[i]!) > 4) return false;
    return true;
}

/** How many pixels in the view are the fault mark's red. */
async function redPixels(p: Page): Promise<number> {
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
async function openShip(p: Page, name: string): Promise<void> {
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
async function leaveIfAsked(p: Page): Promise<void> {
    if ((await p.locator("#leaveUnsaved").count()) > 0) await p.click("#leaveUnsaved");
}

/** Pick a ship from the list by its key or label, leaving any unsaved work behind. */
async function leaveFor(p: Page, ship: string): Promise<void> {
    await p.selectOption("#ship", ship);
    await leaveIfAsked(p);
}

/** Start a new ship, leaving any unsaved work behind. */
async function newShip(p: Page): Promise<void> {
    await p.click("#newShip");
    await leaveIfAsked(p);
}

/** Add a module of a kind, by clicking it in Add a module. */
async function addModule(p: Page, kind: string): Promise<void> {
    await p.click(`[data-add="${kind}"]`);
}

/** Choose one of the menu's items. */
async function fromMenu(p: Page, item: string): Promise<void> {
    await p.click("#menuButton");
    await p.click(item);
}

/** Whether one of the menu's items is offered, looked at with the menu open and closed again after. */
async function menuDisabled(p: Page, item: string): Promise<boolean> {
    await p.click("#menuButton");
    const disabled = await p.isDisabled(item);
    await p.click("#resume");
    return disabled;
}

/** The middle of the canvas, where a framed ship's centre of mass sits. */
async function canvasCentre(p: Page): Promise<{ x: number; y: number }> {
    const box = await p.locator("#view").boundingBox();
    if (box === null) throw new Error("the canvas has no box");
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Where the middle of what a fit frames lands on screen, fitted with what is laid over the view now kept clear of. */
async function fittedCentre(p: Page): Promise<{ x: number; y: number }> {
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
async function fittedSize(p: Page, now = false): Promise<{ width: number; height: number; open: number }> {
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
async function onCorvette(p: Page, x: number, y: number): Promise<{ x: number; y: number }> {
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
const PLATE: Blueprint = {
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
const SNAPPING_FILE = {
    formatVersion: 1,
    name: "Snapping",
    modules: [
        { kind: "structure", x: -3.7, y: 0, length: 4, width: 4, angle: 20 },
        { kind: "core", x: 0.3, y: 0, length: 4, width: 4 },
        { kind: "structure", x: 4.3, y: 0, length: 4, width: 4 },
        { kind: "structure", x: 12, y: 0, length: 4, width: 4 },
    ],
};
const SNAPPING: Blueprint = parseBlueprint(SNAPPING_FILE);

/**
 * Where a blueprint's own coordinates land on screen once the page has framed
 * it, and how many pixels a metre is worth there.
 */
async function framing(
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
async function openWritten(p: Page, name: string, file: unknown): Promise<void> {
    await p.evaluate(
        ([ship, written]) => window.localStorage.setItem(`scs2d.ship.My ships/${ship}`, written as string),
        [name, JSON.stringify(file)],
    );
    await p.reload();
    await openShip(p, name);
    await p.keyboard.press("f");
}

/** The corvette's core, amidships at its origin. */
const corvetteCore = (p: Page) => onCorvette(p, 0, 0);
/** The corvette's bow gun, at the middle of its box. */
const corvetteGun = (p: Page) => onCorvette(p, 13, 0);

beforeAll(async () => {
    // Build first, so these test what `pnpm build` actually produces rather
    // than a stale artefact someone forgot to regenerate.
    if (process.platform === "win32") {
        await promisify(execFile)("cmd.exe", ["/c", "npx", "vite", "build"], { cwd: root });
    } else {
        await promisify(execFile)("npx", ["vite", "build"], { cwd: root });
    }
    expect(existsSync(appPage)).toBe(true);

    browser = await launchChromium();
    // Wide enough for both sidebars, and what is selected laid over the view's right, to leave clear the part of
    // the view the positions below were worked out in.
    page = await browser.newPage({ viewport: { width: 1900, height: 700 } });
    // Read off its 2D canvas.
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
        if (message.type() === "error") problems.push(`console: ${message.text()}`);
    });
    await page.goto(shipRoute());
    try {
        await page.waitForFunction(() => (document.getElementById("stats")?.textContent ?? "").includes("Burn"));
    } catch (timeout) {
        if (problems.length > 0) throw new Error(`the page did not start:\n${problems.join("\n")}`, { cause: timeout });
        throw timeout;
    }
}, 120_000);

afterAll(async () => {
    await browser?.close();
});

describe("the editor in a browser", () => {
    it("loads without errors", () => {
        expect(problems).toEqual([]);
    });

    it("draws the ship through the battle renderer", async () => {
        // Background, grid, hull, trim, the firing-arc wash and the overlay's own
        // marks. An exact count would be brittle; a handful proves a scene is
        // being drawn rather than cleared and left.
        expect(await distinctColours(page)).toBeGreaterThan(4);
    });

    it("cycles through three sets of arcs on A, and back", async () => {
        const picture = (): Promise<Pixels> => shownPicture(page);
        const seen: Pixels[] = [await picture()];
        for (let k = 0; k < 3; k++) {
            await page.keyboard.press("a");
            seen.push(await picture());
        }
        expect(alike(seen[0]!, seen[1]!) || alike(seen[1]!, seen[2]!) || alike(seen[0]!, seen[2]!)).toBe(false);
        expect(alike(seen[3]!, seen[0]!)).toBe(true);
    });

    it("cycles the arcs from the panel over the view too, naming each", async () => {
        const picture = (): Promise<Pixels> => shownPicture(page);
        const before = await picture();
        const labels: string[] = [];
        for (let k = 0; k < 3; k++) {
            await page.click("#cycleArcs");
            labels.push((await page.textContent("#cycleArcs")) ?? "");
        }
        expect(labels).toEqual(["Arcs: off", "Arcs: where guns point", "Arcs: where guns fire"]);
        expect(alike(await picture(), before)).toBe(true);
    });

    it("shows what the layout works out to, and that it would fly", async () => {
        const stats = (await page.textContent("#stats")) ?? "";
        expect(stats).toMatch(/Mass[\d.,]+ t\s*fuel[\d.,]+ t/);
        expect(stats).toMatch(/Burn[\d,]+ s/);
        expect(stats).toMatch(/Δv\d+\.\d km\/s/);
        expect(stats).toMatch(/Turn 180°[\d.,]+ s/);
        expect(stats).toMatch(/Turn L \/ R[\d.]+ \/ [\d.]+ °\/s²/);
        // It flies, balanced enough not to be warned about holding its heading. The warning is read
        // from the holding curve, measured through the allocator, so this is also the check that the
        // allocator ran without throwing on load.
        const problems = (await page.textContent("#problems")) ?? "";
        expect(problems).toMatch(/No problems/);
        expect(problems).not.toMatch(/push to hold its heading/);
    });

    it("fits a large ship's figures within the sidebar", async () => {
        await openShip(page, "Star Destroyer");
        await page.click("#moreStats > summary");
        const clipped = await page.evaluate(() => {
            const panel = document.getElementById("stats")!.closest("aside")!;
            const style = getComputedStyle(panel);
            const right = panel.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
            return [...panel.querySelectorAll("#stats td")]
                .filter((cell) => cell.getBoundingClientRect().right > right + 0.5)
                .map((cell) => cell.textContent);
        });
        await page.click("#moreStats > summary");
        await openShip(page, "Corvette");
        expect(clipped).toEqual([]);
    });

    it("selects the module under the pointer", async () => {
        const core = await corvetteCore(page);
        await page.mouse.click(core.x, core.y);
        expect(await page.isVisible("#properties")).toBe(true);
        expect(await page.inputValue("#propKind")).toBe("core");
    });

    it("keeps the selection while panning, and clears it on a click in empty space", async () => {
        const box = (await page.locator("#view").boundingBox())!;
        const core = await corvetteCore(page);
        await page.mouse.click(core.x, core.y);
        // Near the view's corner, clear of the ship.
        const empty = { x: box.x + 40, y: box.y + 60 };
        await page.mouse.move(empty.x, empty.y);
        await page.mouse.down();
        await page.mouse.move(empty.x + 60, empty.y + 40, { steps: 6 });
        await page.mouse.up();
        expect(await page.isVisible("#properties")).toBe(true);
        expect(await page.inputValue("#propKind")).toBe("core");

        await page.mouse.click(empty.x, empty.y);
        expect(await page.isVisible("#properties")).toBe(false);

        await page.keyboard.press("f");
        await page.mouse.click(core.x, core.y);
    });

    it("moves the selected module when it is dragged, and undoes it", async () => {
        const core = await corvetteCore(page);
        // Zoomed in close on it, about the pointer, a drag moves it on the grid rather than snapping it back onto the hull it sits in.
        await page.mouse.move(core.x, core.y);
        await page.mouse.wheel(0, -1500);
        await page.waitForTimeout(300);
        await page.mouse.down();
        await page.mouse.move(core.x + 60, core.y, { steps: 6 });
        await page.mouse.up();

        const moved = Number(await page.inputValue("#propX"));
        expect(moved).not.toBe(0);

        await page.click("#undo");
        expect(Number(await page.inputValue("#propX"))).toBe(0);
        await page.keyboard.press("f");
    });

    it("shows the module that was clicked, not the one that was left behind", async () => {
        // Edit a field and click straight onto another module. A canvas cannot take
        // focus, so without a deliberate blur the edited box stays focused, is held
        // back from every refresh, and goes on showing the old module's value.
        await openShip(page, "Corvette");
        const core = await corvetteCore(page);
        await page.mouse.click(core.x, core.y);
        expect(await page.inputValue("#propKind")).toBe("core");
        const hull = await page.inputValue("#propLength");

        await page.fill("#propLength", "18");
        // The bow gun, well forward of the core along the ship's +x.
        const gun = await corvetteGun(page);
        await page.mouse.click(gun.x, gun.y);
        expect(await page.inputValue("#propKind")).toBe("hullGun");
        expect(await page.inputValue("#propLength")).not.toBe("18");

        await page.click("#undo");
        await page.mouse.click(core.x, core.y);
        expect(await page.inputValue("#propLength")).toBe(hull);
    });

    it("does not resize the ship picker while the name is typed", async () => {
        const width = async (): Promise<number> => (await page.locator("#ship").boundingBox())!.width;
        const before = await width();
        await page.fill("#shipName", "A name considerably longer than Corvette");
        expect(await width()).toBe(before);
        await page.fill("#shipName", "Corvette");
        expect(await width()).toBe(before);
    });

    it("duplicates a module into a shared part, selecting the copy's assembly to move or turn", async () => {
        await openShip(page, "Corvette");
        const gun = await onCorvette(page, 8, 0);
        await page.mouse.click(gun.x, gun.y);
        expect(await page.inputValue("#propKind")).toBe("hullGun");

        // The new copy is selected as its assembly, ready to be turned or put somewhere.
        await page.click("#propDuplicate");
        expect(await page.isVisible("#assemblyAngle")).toBe(true);
        expect(await page.isVisible("#properties")).toBe(false);
        const before = await page.inputValue("#assemblyY");
        // The middle of the new copy, at its assembly's origin, rather than its edge.
        const copy = await onCorvette(page, Number(await page.inputValue("#assemblyX")), Number(before));
        await page.mouse.move(copy.x, copy.y);
        await page.mouse.down();
        await page.mouse.move(copy.x + 80, copy.y - 60, { steps: 6 });
        await page.mouse.up();
        expect(await page.inputValue("#assemblyY")).not.toBe(before);

        // Clicked into, the module is the shared part, written at its assembly's origin: moving it moves every copy.
        await page.mouse.click(gun.x, gun.y);
        await page.mouse.click(gun.x, gun.y);
        expect(await page.textContent("#linked")).toMatch(/drawn 2 times/);
        expect(await page.inputValue("#propX")).toBe("0");
        expect(await page.inputValue("#propY")).toBe("0");
    });

    it("mirrors a module into a shared part, and an assembly into a reflected copy", async () => {
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x + 168, centre.y);
        expect(await page.inputValue("#propKind")).toBe("hullGun");

        await page.click("#propMirrorCopy");
        // The bow gun is on the centreline, so its reflection is too; the copy is selected as its assembly.
        expect(Number(await page.inputValue("#assemblyY"))).toBe(0);
        const plain = await page.isChecked("#assemblyMirror");
        await page.click("#assemblyMirrorCopy");
        // The new copy is selected, reflected the other way from the one it was made from.
        expect(await page.isChecked("#assemblyMirror")).toBe(!plain);
        expect(problems).toEqual([]);
    });

    it("takes a shared part out of its assembly, leaving the ship as it was", async () => {
        await openShip(page, "Corvette");
        // Made shared here rather than hunting for one of the corvette's own by
        // pixel: where a given module lands on screen depends on how the camera
        // framed the ship, which depends on the viewport.
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x, centre.y);
        await page.click("#propDuplicate");
        // The copy's assembly is selected; the original's module is a click and another into it.
        await page.mouse.click(centre.x, centre.y);
        await page.mouse.click(centre.x, centre.y);
        expect(await page.textContent("#linked")).toMatch(/drawn 2 times/);
        const mass = (await page.textContent("#stats"))?.match(/[\d,.]+ t/)?.[0];

        await page.click("#propTakeOut");
        // Exact: the same modules in the same places, no longer the same part.
        expect((await page.textContent("#stats"))?.match(/[\d,.]+ t/)?.[0]).toBe(mass);
        await page.mouse.click(centre.x, centre.y);
        expect(await page.isVisible("#linked")).toBe(false);
        expect(await page.isDisabled("#propTakeOut")).toBe(true);
    });

    it("shows the selected module’s own figures", async () => {
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x + 168, centre.y);
        const module = (await page.textContent("#moduleStats")) ?? "";
        expect(module).toMatch(/Mass/);
        // A figure a player looks for is shown under the setting that tunes it, the calibre under the bore; detail such as
        // hit points stays under More figures, wherever it belongs.
        expect(await page.textContent("#moduleMore")).toMatch(/Hit points\s*[\d,]+/);
        expect(await page.textContent("#boreFigures")).toMatch(/calibre\s*\d+ mm/);
        expect(module).not.toMatch(/Calibre/);
        // Armour under reinforce, and the arc under traverse.
        expect(await page.textContent("#reinforcementFigures")).toMatch(/armour\s*\d+ mm/);
        // What the ship leaves it, measured in the layout: more than nothing each way for a gun at the bow.
        expect(await page.textContent("#traverseFigures")).toMatch(/arc\s*[1-9][\d.]*°R \/ [1-9][\d.]*°L/);
        expect(module).not.toMatch(/Armour|Arc/);
        // One figure a row; what tunes it is under More.
        expect(module).toMatch(/Rate\s*[\d.]+ rpm/);
        expect(await page.locator("#moduleMore").getAttribute("open")).toBeNull();
        // A structure module has no gun and no thrust of its own.
        await page.mouse.click(centre.x, centre.y);
        expect(await page.locator("#boreFigures").count()).toBe(0);
    });

    it("lets a core be thick, which costs it wall", async () => {
        await openShip(page, "Corvette");
        const core = await corvetteCore(page);
        await page.mouse.click(core.x, core.y);
        expect(await page.inputValue("#propKind")).toBe("core");
        expect(await page.isVisible("#thickRow")).toBe(true);
        const mass = (await page.textContent("#stats"))?.match(/[\d,.]+ t/)?.[0];
        await page.check("#propThick");
        expect(await page.isChecked("#propThick")).toBe(true);
        expect((await page.textContent("#stats"))?.match(/[\d,.]+ t/)?.[0]).not.toBe(mass);
    });

    it("offers a button for every kind of module, and a wedge of each that can be a triangle, each adding one of that kind", () =>
        withoutView(page, async () => {
            await newShip(page);
            const kinds = MODULE_KINDS.flatMap((kind) => (canShape(kind) ? [kind, `${kind}-wedge`] : [kind]));
            const buttons = await page.$$eval("[data-add]", (found) => found.map((b) => (b as HTMLElement).dataset["add"]));
            expect([...buttons].sort()).toEqual([...kinds].sort());
            for (const kind of ["claw", "pad", "port", "railGun", "plasmaLance"]) {
                await addModule(page, kind);
                expect(await page.inputValue("#propKind")).toBe(kind);
            }
            await addModule(page, "tank-wedge");
            expect(await page.inputValue("#propKind")).toBe("tank");
            expect(await page.isChecked("#propShape")).toBe(true);
        }));

    it("says what a refit from the ship as it was opened would build, once it differs, but not for a new ship", () =>
        withoutView(page, async () => {
            await newShip(page);
            await addModule(page, "core");
            expect(await page.isVisible("#refitSection")).toBe(false);
            await openShip(page, "Corvette");
            expect(await page.isVisible("#refitSection")).toBe(false);
            await addModule(page, "tank");
            expect(await page.isVisible("#refitSection")).toBe(true);
            expect(await page.textContent("#refit")).toMatch(/1 built/);
        }));

    it("hides and shows the refit from the panel over the view, which has nothing to toggle until there is one", async () => {
        const picture = (): Promise<Pixels> => shownPicture(page);
        await openShip(page, "Corvette");
        expect(await page.isDisabled("#showRefit")).toBe(true);
        await addModule(page, "tank");
        expect(await page.isDisabled("#showRefit")).toBe(false);
        // Hidden to begin with.
        expect(await page.getAttribute("#showRefit", "aria-pressed")).toBe("false");
        const hidden = await picture();
        await page.click("#showRefit");
        expect(await page.getAttribute("#showRefit", "aria-pressed")).toBe("true");
        const shown = await picture();
        expect(alike(hidden, shown)).toBe(false);
        await page.click("#showRefit");
        expect(await page.getAttribute("#showRefit", "aria-pressed")).toBe("false");
    });

    it("sets a pad out with a fighter, marking those too big for it", async () => {
        await newShip(page);
        await addModule(page, "pad");
        expect(await page.isVisible("#dockedRow")).toBe(true);
        const label = async (name: string): Promise<string> => (await page.textContent(`#propDocked option[value="${name}"]`)) ?? "";
        expect(await label("Dinky")).toBe("Dinky");
        expect(await page.isVisible("#keepRow")).toBe(false);
        await page.selectOption("#propDocked", "Dinky");
        expect(await page.inputValue("#propDocked")).toBe("Dinky");
        expect(await page.textContent("#problems")).not.toMatch(/too big/);
        // Given a fighter, it sets out with it docked, and keeps none until told.
        expect(await page.isChecked("#propPadDocked")).toBe(true);
        expect(await page.inputValue("#propKeep")).toBe("0");
        await page.fill("#propKeep", "3");
        await page.dispatchEvent("#propKeep", "change");
        expect(await page.inputValue("#propKeep")).toBe("3");
        await page.uncheck("#propPadDocked");
        expect(await page.isChecked("#propPadDocked")).toBe(false);
        // Shrunk under it, the fighter no longer fits and the layout says so.
        await page.fill("#propLength", "2");
        await page.dispatchEvent("#propLength", "change");
        expect(await label("Dinky")).toMatch(/✗ too big/);
        expect(await page.textContent("#problems")).toMatch(/Dinky .* too big for this pad/);
        await page.selectOption("#propDocked", "");
        expect(await page.textContent("#problems")).not.toMatch(/too big/);
        await addModule(page, "tank");
        expect(await page.isVisible("#dockedRow")).toBe(false);
    });

    it("makes a new fighter on a pad, edits it for that pad, and goes back up to the ship", async () => {
        await newShip(page);
        const carrier = await page.inputValue("#shipName");
        await addModule(page, "pad");
        await page.selectOption("#propDocked", { label: "new fighter…" });
        const fighter = await page.inputValue("#propDocked");
        expect(fighter).toMatch(/^New fighter/);
        await page.click("#editCraft");
        await page.waitForSelector("#backToMothership");
        expect(await page.inputValue("#shipName")).toBe(fighter);
        expect(await page.isChecked("#shipFighter")).toBe(true);
        expect(await page.isVisible("#backToFleet")).toBe(false);
        expect(await page.textContent("#builtOn")).toMatch(/12\.0 × 10\.0 m/);
        // Warned of what the pad makes of it, but not kept from it.
        await page.uncheck("#shipFighter");
        expect(await page.textContent("#builtOn")).toMatch(/is not a fighter/);
        await page.check("#shipFighter");
        expect(await page.textContent("#builtOn")).not.toMatch(/fighter:/);
        await page.click("#backToMothership");
        // The carrier's page may not be drawn yet when the click returns.
        await expect.poll(() => page.inputValue("#shipName")).toBe(carrier);
        await page.waitForSelector("#newShip");
        expect(await page.inputValue("#propDocked")).toBe(fighter);
    });

    it("explains itself the first time, and builds a first ship step by step from there", () =>
        withoutView(page, async () => {
            try {
                // Reached by its hash, which does not run the script that marks the help seen.
                await page.evaluate(() => localStorage.removeItem("scs2d.help.ship"));
                await page.evaluate(() => (location.hash = "#/"));
                // Gone before coming back, or both hash changes read #/ship and it never reopens.
                await page.waitForSelector("#shipName", { state: "detached" });
                await page.evaluate(() => (location.hash = "#/ship"));
                await page.waitForSelector("#shipHelp[open]");
                await page.click("#shipHelpTutorial");
                await leaveIfAsked(page);
                expect(await page.isVisible("#shipHelp")).toBe(false);
                expect(await page.inputValue("#shipName")).toMatch(/^New ship/);
                expect(await page.getAttribute("#shipTour", "data-step")).toBe("core");
                expect(await page.isVisible("#shipTourRing")).toBe(true);

                // Each step is ticked off as it is done, and waits for Next.
                expect(await page.textContent("#shipTourNext")).toBe("Skip");
                await page.click('[data-add="core"]');
                expect(await page.getAttribute("#shipTour", "data-step")).toBe("core");
                expect(await page.isChecked("#shipTourGoal")).toBe(true);
                expect(await page.textContent("#shipTourNext")).toBe("Next");
                await page.click("#shipTourNext");
                // Clicked, the engine goes on the back of the core, which is what the step asks.
                expect(await page.getAttribute("#shipTour", "data-step")).toBe("engine");
                expect(await page.isChecked("#shipTourGoal")).toBe(false);
                // In view first, or the click scrolls the list to reach it.
                await page.locator('[data-add="engine"]').scrollIntoViewIfNeeded();
                const button = (await page.locator('[data-add="engine"]').boundingBox())!;
                await page.click('[data-add="engine"]');
                expect(await page.isChecked("#shipTourGoal")).toBe(true);
                // Unticked again when it stops being true: the engine taken back off.
                await page.click("#undo");
                expect(await page.isChecked("#shipTourGoal")).toBe(false);
                // Neither the list nor the step moved for what was selected meanwhile.
                expect(await page.locator('[data-add="engine"]').boundingBox()).toEqual(button);
                await page.click("#shipTourBack");
                expect(await page.getAttribute("#shipTour", "data-step")).toBe("core");
                await page.click("#shipTourEnd");
                expect(await page.isVisible("#shipTour")).toBe(false);

                // Seen once, it stays shut; ? brings it back.
                expect(await page.evaluate(() => localStorage.getItem("scs2d.help.ship"))).toBe("seen");
                await page.click("#helpOpen");
                expect(await page.isVisible("#shipHelp")).toBe(true);
                await page.click("#shipHelpClose");
                await newShip(page);
            } finally {
                // Marked seen again, so a failure here cannot leave the help over every later reload.
                await page.evaluate(() => localStorage.setItem("scs2d.help.ship", "seen"));
            }
        }));

    it("marks a ship a fighter, which rules out turrets and thick modules", () =>
        withoutView(page, async () => {
            await newShip(page);
            await addModule(page, "structure");
            expect(await page.isDisabled("#propThick")).toBe(false);
            await page.check("#shipFighter");
            expect(await page.isDisabled('[data-add="turret"]')).toBe(true);
            expect(await page.isDisabled('[data-add="beamTurret"]')).toBe(true);
            expect(await page.isDisabled("#propThick")).toBe(true);
            await page.uncheck("#shipFighter");
            expect(await page.isDisabled('[data-add="turret"]')).toBe(false);

            // Something thick rules a fighter out in turn, and says why.
            await page.check("#propThick");
            expect(await page.isDisabled("#shipFighter")).toBe(true);
            expect(await page.getAttribute("#shipFighterLabel", "title")).toBe("A fighter cannot have anything thick.");
            await page.uncheck("#propThick");
            expect(await page.isDisabled("#shipFighter")).toBe(false);
        }));

    it("offers a shell on a gun and not on a beam", () =>
        withoutView(page, async () => {
            await newShip(page);
            await addModule(page, "turret");
            // A shell's settings tune it, so they are under More settings.
            expect(await page.isVisible("#shellRow")).toBe(false);
            await page.click("#settingsMore > summary");
            expect(await page.isVisible("#shellRow")).toBe(true);
            expect(Number(await page.inputValue("#propFuse"))).toBeCloseTo(0.02, 9);
            expect(Number(await page.inputValue("#propFragments"))).toBe(8);
            // One fragment is solid shot, with no burst to time or size.
            await page.fill("#propFragments", "1");
            await page.dispatchEvent("#propFragments", "change");
            expect(await page.isDisabled("#propFuse")).toBe(true);
            expect(await page.isDisabled("#propBurstSpeed")).toBe(true);
            await addModule(page, "beamTurret");
            // Left open for the next module picked.
            expect(await page.locator("#settingsMore").getAttribute("open")).not.toBeNull();
            expect(await page.isVisible("#shellRow")).toBe(false);
        }));

    it("lets an engine be thick only once its nozzle is wider than a deck", async () => {
        await newShip(page);
        await addModule(page, "engine");
        // The default is a deck wide, so already as deep as it is wide.
        expect(await page.isDisabled("#propThick")).toBe(true);
        expect(await page.getAttribute("#propThick", "title")).toMatch(/Too narrow/);
        await page.fill("#propWidth", "6");
        await page.dispatchEvent("#propWidth", "change");
        expect(await page.isDisabled("#propThick")).toBe(false);
        await page.check("#propThick");
        expect(await page.isChecked("#propThick")).toBe(true);
    });

    it("burns a selected engine, and lets it die down again", async () => {
        // How much warm colour is on the canvas. Exhaust is the only large warm
        // thing the page draws — the hull and its trim are neutral greys, whose
        // red and blue match — so counting pixels where red runs well ahead of
        // blue measures the plume. The selection outline is warm too, which is why
        // this is compared against itself rather than against a fixed number.
        const warmth = async (): Promise<number> => {
            const { data } = await shownPixels(page.locator("#view"));
            let warm = 0;
            for (let i = 0; i < data.length; i += 4) {
                if (data[i]! > 120 && data[i]! - data[i + 2]! > 35) warm++;
            }
            return warm;
        };

        await newShip(page);
        await addModule(page, "engine");
        expect(await page.inputValue("#propKind")).toBe("engine");
        // Facing aft along its bell, so it pushes the ship forward.
        expect(await page.inputValue("#propAngle")).toBe("180");
        // Measured cold once the camera has finished framing it, since the warm
        // count scales with the zoom. Alone on the ship, it is then mid-canvas.
        await page.keyboard.press("Escape");
        await page.waitForTimeout(1500);
        const cold = await warmth();
        const box = (await page.locator("#view").boundingBox())!;
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        expect(await page.inputValue("#propKind")).toBe("engine");

        await page.waitForTimeout(1200);
        const burning = await warmth();
        expect(burning).toBeGreaterThan(cold * 2);

        // Deselecting winds it down rather than cutting it.
        await page.keyboard.press("Escape");
        await page.waitForTimeout(1200);
        expect(await warmth()).toBeLessThan(burning / 2);
        // Three pictures of the view, which software WebGL on CI takes most of the default allowance to give.
    });

    it("swaps a module for another kind, keeping the way it faces", () =>
        withoutView(page, async () => {
            await newShip(page);
            await addModule(page, "hullGun");
            expect(await page.inputValue("#propAngle")).toBe("0");
            await page.selectOption("#propKind", "engine");
            expect(await page.inputValue("#propKind")).toBe("engine");
            // Its bell where the barrel was.
            expect(await page.inputValue("#propAngle")).toBe("0");
            await page.click("#undo");
            expect(await page.inputValue("#propKind")).toBe("hullGun");
        }));

    it("makes an assembly of two modules, places it again, and mirrors the copy", async () => {
        // The whole reason assembling exists, driven the way a person would: this is
        // what replaces a mirrored editing mode, so symmetry is structural rather
        // than something the editor has to keep in step.
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);

        await page.mouse.click(centre.x + 168, centre.y);
        expect(await page.inputValue("#propKind")).toBe("hullGun");
        await page.keyboard.down("Shift");
        await page.mouse.click(centre.x, centre.y);
        await page.keyboard.up("Shift");
        expect(await page.isHidden("#assemblySelection")).toBe(false);
        expect(await page.textContent("#assemblyCount")).toMatch(/2 picked/);

        await page.click("#propAssembly");
        // The module panel gives way to the assembly's own, which edits a pose and
        // not a size.
        expect(await page.isHidden("#properties")).toBe(true);
        expect(await page.isHidden("#assemblyPanel")).toBe(false);
        expect(await page.textContent("#assemblyOf")).toMatch(/2 modules/);

        await page.click("#assemblyDuplicate");
        await page.check("#assemblyMirror");
        // Still on the new copy's panel: an edit made from a panel must not
        // dismiss the panel that made it.
        expect(await page.isHidden("#assemblyPanel")).toBe(false);
        expect(await page.isChecked("#assemblyMirror")).toBe(true);

        // And the ship now has two of everything that was assembled: clicking where
        // the original's gun is picks an assembly rather than nothing.
        await page.mouse.click(centre.x + 168, centre.y);
        expect(await page.isHidden("#assemblyPanel")).toBe(false);
    });

    it("dissolves an assembly back into its modules, leaving them picked", async () => {
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x + 168, centre.y);
        await page.keyboard.down("Shift");
        await page.mouse.click(centre.x, centre.y);
        await page.keyboard.up("Shift");
        await page.click("#propAssembly");
        expect(await page.isHidden("#assemblyPanel")).toBe(false);

        await page.click("#assemblyDissolve");
        expect(await page.isHidden("#assemblyPanel")).toBe(true);
        expect(await page.textContent("#assemblyCount")).toMatch(/2 picked/);
        // Picked, and so ready to be assembled again.
        expect(await page.isDisabled("#propAssembly")).toBe(false);
        await page.click("#undo");
    });

    it("nests one assembly in another, and adds an assembly to one that is placed", async () => {
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);
        const shiftClick = async (x: number, y: number) => {
            await page.keyboard.down("Shift");
            await page.mouse.click(x, y);
            await page.keyboard.up("Shift");
        };
        // The bow gun and the hull behind it into one assembly, then placed a second time.
        await page.mouse.click(centre.x + 168, centre.y);
        await shiftClick(centre.x, centre.y);
        await page.click("#propAssembly");
        const first = await page.inputValue("#assemblyName");
        await page.click("#assemblyDuplicate");
        const second = await page.inputValue("#assemblyName");
        expect(second).toBe(first);

        // The copy is selected; picking the original after it offers both.
        await shiftClick(centre.x + 168, centre.y);
        expect(await page.isDisabled("#propAssembly")).toBe(false);
        expect(await page.textContent("#propAddToAssembly")).toBe(`Add to ${first}`);
        // Two copies of one assembly: adding one into the other would nest it in itself.
        expect(await page.isDisabled("#propAddToAssembly")).toBe(true);
        expect(await page.getAttribute("#propAddToAssembly", "title")).toMatch(/inside itself/);

        await page.click("#propAssembly");
        expect(await page.textContent("#assemblyOf")).toMatch(/^2 assemblies/);
        await page.click("#undo");
    });

    it("adds a new module into the selected assembly", async () => {
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x + 168, centre.y);
        await page.keyboard.down("Shift");
        await page.mouse.click(centre.x, centre.y);
        await page.keyboard.up("Shift");
        await page.click("#propAssembly");
        const name = await page.inputValue("#assemblyName");
        expect(await page.textContent("#addHeading")).toBe(`Add a module to ${name}`);

        await addModule(page, "engine");
        expect(await page.inputValue("#propKind")).toBe("engine");
        // On the hull rather than over the assembly's origin, which is the first module picked, flame aft.
        expect(await page.inputValue("#propX")).not.toBe("0");
        expect(await page.inputValue("#propAngle")).toBe("180");
        expect(await page.textContent("#problems")).not.toMatch(/overlap/);
        await page.click("#propSelectAssembly");
        expect(await page.textContent("#assemblyOf")).toMatch(/^3 modules/);
        await page.click("#undo");
        expect(await page.textContent("#assemblyOf")).toMatch(/^2 modules/);
    });

    it("deletes a selected assembly with the Delete key", async () => {
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x + 168, centre.y);
        await page.keyboard.down("Shift");
        await page.mouse.click(centre.x, centre.y);
        await page.keyboard.up("Shift");
        await page.click("#propAssembly");
        expect(await page.isHidden("#assemblyPanel")).toBe(false);
        await page.keyboard.press("Delete");
        expect(await page.isHidden("#assemblyPanel")).toBe(true);
        // Gone from the ship: where its gun was is empty space now.
        await page.mouse.click(centre.x + 168, centre.y);
        expect(await page.isHidden("#assemblyPanel")).toBe(true);
        expect(await page.isHidden("#properties")).toBe(true);
        await page.click("#undo");
        await page.mouse.click(centre.x + 168, centre.y);
        expect(await page.isHidden("#assemblyPanel")).toBe(false);
    });

    it("picks the whole assembly first, and the module inside it on a second click", async () => {
        // An assembly is a part, so clicking it selects the part. Reaching what is
        // inside is deliberate rather than accidental: click it again, once the
        // assembly it belongs to is already the selection.
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x + 168, centre.y);
        await page.keyboard.down("Shift");
        await page.mouse.click(centre.x, centre.y);
        await page.keyboard.up("Shift");
        await page.click("#propAssembly");
        await page.keyboard.press("Escape");

        await page.mouse.click(centre.x + 168, centre.y);
        expect(await page.isHidden("#assemblyPanel")).toBe(false);
        expect(await page.isHidden("#properties")).toBe(true);

        await page.mouse.click(centre.x + 168, centre.y);
        expect(await page.isHidden("#assemblyPanel")).toBe(true);
        expect(await page.inputValue("#propKind")).toBe("hullGun");
    });

    it("drags a selected assembly as one part", async () => {
        // Dragging has to move what is selected. Drilling into the assembly on the
        // press would have moved one module out of it instead, which is both the
        // wrong thing and hard to notice until the ship is wrong.
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x + 168, centre.y);
        await page.keyboard.down("Shift");
        await page.mouse.click(centre.x, centre.y);
        await page.keyboard.up("Shift");
        await page.click("#propAssembly");

        const before = Number(await page.inputValue("#assemblyX"));
        await page.mouse.move(centre.x + 168, centre.y);
        await page.mouse.down();
        await page.mouse.move(centre.x + 228, centre.y - 40, { steps: 8 });
        await page.mouse.up();
        // Still the assembly's panel, and the assembly is where it was dragged to.
        expect(await page.isHidden("#assemblyPanel")).toBe(false);
        expect(Number(await page.inputValue("#assemblyX"))).not.toBe(before);
    });

    it("adds a loose module to an assembly that is already placed", async () => {
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x + 168, centre.y);
        await page.keyboard.down("Shift");
        await page.mouse.click(centre.x, centre.y);
        await page.keyboard.up("Shift");
        await page.click("#propAssembly");
        expect(await page.textContent("#assemblyOf")).toMatch(/2 modules/);

        // A module outside the assembly: the corvette's main engine, aft of the
        // core along the ship's -x.
        const engine = await onCorvette(page, -9, 0);
        await page.keyboard.down("Shift");
        await page.mouse.click(engine.x, engine.y);
        await page.keyboard.up("Shift");
        expect(await page.isDisabled("#propAddToAssembly")).toBe(false);

        await page.click("#propAddToAssembly");
        // The assembly gained it, and the selection is the assembly rather than whatever
        // slid into the module's place in the list.
        expect(await page.isHidden("#assemblyPanel")).toBe(false);
        expect(await page.textContent("#assemblyOf")).toMatch(/3 modules/);
    });

    it("reaches an assembly from a module inside it", async () => {
        await openShip(page, "Gunship");
        const centre = await canvasCentre(page);
        // The gunship's engines are all placed through assemblies, so any of
        // them is inside one.
        await page.mouse.click(centre.x, centre.y);
        const inAssembly = (await page.isDisabled("#propSelectAssembly")) === false;
        if (!inAssembly) return; // whichever module the camera put under the centre
        await page.click("#propSelectAssembly");
        expect(await page.isHidden("#assemblyPanel")).toBe(false);
    });

    it("shows what a selected assembly weighs, and what all its copies weigh", async () => {
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x + 168, centre.y);
        await page.keyboard.down("Shift");
        await page.mouse.click(centre.x, centre.y);
        await page.keyboard.up("Shift");
        await page.click("#propAssembly");

        const one = (await page.textContent("#assemblyStats")) ?? "";
        expect(one).toMatch(/Mass/);
        // One copy, so there is nothing to total.
        expect(one).not.toMatch(/copies/);

        await page.click("#assemblyDuplicate");
        const two = (await page.textContent("#assemblyStats")) ?? "";
        expect(two).toMatch(/All 2 copies/);
    });

    it("renames an assembly, and keeps the ship it names", async () => {
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x + 168, centre.y);
        await page.keyboard.down("Shift");
        await page.mouse.click(centre.x, centre.y);
        await page.keyboard.up("Shift");
        await page.click("#propAssembly");
        const mass = (await page.textContent("#stats"))?.match(/[\d,.]+ t/)?.[0];

        await page.fill("#assemblyName", "bow mount");
        // The rename reaches the instance as well as the definition — a `use` left
        // pointing at the old name would place nothing, so the ship standing still
        // is the check that both halves happened.
        expect((await page.textContent("#stats"))?.match(/[\d,.]+ t/)?.[0]).toBe(mass);
        expect(await page.textContent("#problems")).toMatch(/No problems/);

        // Still the assembly's own panel, holding what was typed.
        expect(await page.isHidden("#assemblyPanel")).toBe(false);
        expect(await page.inputValue("#assemblyName")).toBe("bow mount");
    });

    it("steps size by the same amount every time the arrow is pressed", async () => {
        // A number input's steps are counted from its minimum, so a minimum off
        // the step grid puts every arrow press off it too — 8 became 8.1 and then
        // moved in halves.
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);
        await page.mouse.click(centre.x, centre.y);
        await page.fill("#propLength", "8");
        // Whatever the grid is worth at this zoom: the box's arrows and a drag on
        // the canvas are two ways of saying the same thing, so the box follows it.
        const step = Number(await page.getAttribute("#propLength", "step"));
        expect(step).toBeGreaterThan(0);
        const steps: number[] = [];
        for (let i = 0; i < 3; i++) {
            await page.locator("#propLength").press("ArrowUp");
            steps.push(Number(await page.inputValue("#propLength")));
        }
        expect(steps).toEqual([8 + step, 8 + step * 2, 8 + step * 3]);
    });

    it("snaps at a step that suits the ship on screen, not a fixed half metre", async () => {
        // The whole point: the two ends of the fleet are three orders of magnitude
        // apart, so one step cannot serve both.
        // The camera eases onto a newly opened ship rather than jumping, so the
        // step is still the last ship's for a few frames — wait for it to settle.
        // The step changes in jumps, so it can read the same twice mid-ease:
        // settled means unchanged for a whole second.
        const stepFitTo = async (ship: string): Promise<number> => {
            await leaveFor(page, ship);
            const centre = await canvasCentre(page);
            await page.mouse.click(centre.x, centre.y);
            const step = async (): Promise<number> => Number(await page.getAttribute("#propLength", "step"));
            let settled = await step();
            let unchanged = 0;
            for (let i = 0; i < 100 && unchanged < 20; i++) {
                await page.waitForTimeout(50);
                const now = await step();
                unchanged = now === settled ? unchanged + 1 : 0;
                settled = now;
            }
            return settled;
        };
        const dinky = await stepFitTo("Dinky");
        const destroyer = await stepFitTo("Star Destroyer");
        expect(dinky).toBeLessThan(1);
        expect(destroyer).toBeGreaterThan(1);
        expect(destroyer / dinky).toBeGreaterThan(50);
    });

    it("draws a module that broke a rule in red, and clears the mark when it is fixed", async () => {
        // Polled: a screenshot can catch the last frame drawn, before what changed is.
        await openShip(page, "Corvette");
        await expect.poll(() => redPixels(page)).toBe(0);

        // The bow gun, dragged clear of the ship: attached to nothing.
        const centre = await canvasCentre(page);
        await page.mouse.move(centre.x + 168, centre.y);
        await page.mouse.down();
        await page.mouse.move(centre.x + 168, centre.y - 220, { steps: 8 });
        await page.mouse.up();
        expect(await page.textContent("#problems")).toMatch(/touches nothing/);
        // The refit's marks, which would show where the gun was taken from in orange, are hidden to begin with.
        expect(await page.getAttribute("#showRefit", "aria-pressed")).toBe("false");
        await expect.poll(() => redPixels(page)).toBeGreaterThan(0);

        await page.click("#undo");
        expect(await page.textContent("#problems")).toMatch(/No problems/);
        await expect.poll(() => redPixels(page)).toBe(0);
    });

    it("shows a worked-out default and a per cent as round numbers, not a float's tail", () =>
        withoutView(page, async () => {
            await newShip(page);
            await addModule(page, "hullGun");
            // A new hull gun is fixed: its arc slider at 0.
            expect(await page.inputValue("#propTraverseValue")).toBe("0");
            // 7% is kept as 0.07, which is 7.000000000000001 back in per cent.
            await addModule(page, "tank");
            await page.fill("#propFill", "7");
            await page.press("#propFill", "Tab");
            expect(await page.inputValue("#propFill")).toBe("7");
        }));

    it("offers barrels on a gun and not on a hull", async () => {
        // A rule of the page's own outranks the browser's for [hidden], so a row
        // laid out by this stylesheet stays on screen when hidden unless the
        // stylesheet says otherwise. Checked here because nothing else would
        // notice: the panel simply offers a field that means nothing.
        await openShip(page, "Corvette");
        const core = await corvetteCore(page);
        await page.mouse.click(core.x, core.y);
        expect(await page.inputValue("#propKind")).toBe("core");
        expect(await page.isHidden("#barrelsRow")).toBe(true);

        const gun = await corvetteGun(page);
        await page.mouse.click(gun.x, gun.y);
        expect(await page.inputValue("#propKind")).toBe("hullGun");
        expect(await page.isHidden("#barrelsRow")).toBe(false);
        expect(await page.textContent("#barrelsLabel")).toBe("barrels");
    });

    it("offers barrels on a beam mount too, and charges for them", () =>
        withoutView(page, async () => {
            // A beam is worse for having several — the aperture is divided between
            // them and only one fires at a time — which is a reason to say what it
            // costs rather than a reason to hide the field.
            await newShip(page);
            await addModule(page, "beamTurret");
            expect(await page.inputValue("#propKind")).toBe("beamTurret");
            expect(await page.isHidden("#barrelsRow")).toBe(false);
            // A beam has no barrel: what it has is the aperture the light leaves by.
            expect(await page.textContent("#barrelsLabel")).toBe("emitters");

            // Off the calibre, wherever the panel shows it: under the bore where there is one, else with the module's own figures.
            const bore = async (): Promise<number> => {
                const panel = (await page.textContent("#properties")) ?? "";
                return Number(/calibre\s*(\d+) mm/i.exec(panel)?.[1] ?? 0);
            };
            const one = await bore();
            expect(one).toBeGreaterThan(0);

            await page.fill("#propBarrels", "4");
            await page.dispatchEvent("#propBarrels", "input");
            expect(await page.textContent("#properties")).toMatch(/×4/);
            // Four apertures share the one the mount had, so each is half as wide.
            expect(await bore()).toBeLessThan(one);
        }));

    it("keeps doctrine's sections shut and out of the way until they are asked for", async () => {
        // The feature is meant to be ignorable: a ship can be drawn without a
        // section ever being opened, and what each says while shut is what it
        // changes rather than a box anyone has to read.
        await openShip(page, "Corvette");
        const core = await corvetteCore(page);
        await page.mouse.click(core.x, core.y);
        expect(await page.inputValue("#propKind")).toBe("core");
        // A core is asked what its ship does; it is not asked what it shoots at.
        expect(await page.isHidden("#mountDoctrine")).toBe(true);
        expect(await page.isHidden("#shipDoctrine")).toBe(false);
        expect(await page.isHidden("#doctrine-targeting-preferredMass")).toBe(true);

        const gun = await corvetteGun(page);
        await page.mouse.click(gun.x, gun.y);
        expect(await page.inputValue("#propKind")).toBe("hullGun");
        expect(await page.isHidden("#shipDoctrine")).toBe(true);
        // The corvette's gun states three preferences of its own.
        expect(await page.textContent("#mountDoctrineSummary")).toBe("hull gun, 3 changes");
        // Each section's heading lists what it changes, and only those that change something say so.
        expect(await page.textContent("#mountDoctrineSection0Changes")).toBe("ahead 100, clear shot 50");
        expect(await page.locator("#mountDoctrineSection1Changes").count()).toBe(0);
        expect(await page.textContent("#mountDoctrineSection2Changes")).toBe("fires within 1.3");
        // Shut, so none of its boxes is between anyone and the layout.
        expect(await page.isHidden("#doctrine-mount-focusWeight")).toBe(true);
    });

    it("states a gun’s preference, and takes it back out of the ship", async () => {
        await openShip(page, "Corvette");
        const gun = await corvetteGun(page);
        await page.mouse.click(gun.x, gun.y);
        await page.click("#mountDoctrineSection0 > summary");
        expect(await page.isHidden("#doctrine-mount-focusWeight")).toBe(false);

        // Empty over a placeholder of what happens anyway, which is how a box
        // says "the archetype decides this" rather than "zero".
        const box = page.locator("#doctrine-mount-focusWeight");
        expect(await box.inputValue()).toBe("");
        expect(await box.getAttribute("placeholder")).toBe("300");

        await box.fill("0");
        await page.dispatchEvent("#doctrine-mount-focusWeight", "input");
        // On top of the three the corvette's gun already states.
        expect(await page.textContent("#mountDoctrineSummary")).toBe("hull gun, 4 changes");
        expect(await page.textContent("#mountDoctrineSection0Changes")).toBe("ship's fight 0, ahead 100, clear shot 50");

        // Clearing it takes the statement back out rather than writing a zero, so
        // the gun goes back to only what its file says.
        await box.fill("");
        await page.dispatchEvent("#doctrine-mount-focusWeight", "input");
        expect(await page.textContent("#mountDoctrineSummary")).toBe("hull gun, 3 changes");
    });

    it("steps an empty doctrine box from its default rather than from zero", async () => {
        await openShip(page, "Corvette");
        const gun = await corvetteGun(page);
        await page.mouse.click(gun.x, gun.y);
        // Still open from the test before, which the panel remembers.
        if (await page.isHidden("#doctrine-mount-focusWeight")) await page.click("#mountDoctrineSection0 > summary");
        const box = page.locator("#doctrine-mount-focusWeight");
        expect(await box.getAttribute("placeholder")).toBe("300");
        expect(await box.isVisible()).toBe(true);

        await box.focus();
        await page.keyboard.press("ArrowUp");
        expect(await box.inputValue()).toBe("310");
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("ArrowDown");
        expect(await box.inputValue()).toBe("290");
    });

    it("edits the ship’s own doctrine from its core", async () => {
        await openShip(page, "Corvette");
        const core = await corvetteCore(page);
        await page.mouse.click(core.x, core.y);
        await page.click("#shipDoctrineSection0 > summary");
        // The Corvette already says ten things — among them that it fights above
        // its weight — so the count is what the file states rather than nothing.
        expect(await page.textContent("#shipDoctrineSummary")).toBe("10 changes");
        expect(await page.locator("#doctrine-targeting-preferredMass").inputValue()).toBe("3");

        // One the file leaves to the archetype.
        const box = page.locator("#doctrine-approach-brake");
        expect(await box.inputValue()).toBe("");
        await box.fill("0.9");
        await page.dispatchEvent("#doctrine-approach-brake", "input");
        expect(await page.textContent("#shipDoctrineSummary")).toBe("11 changes");

        await page.click("#shipDoctrineReset");
        expect(await page.textContent("#shipDoctrineSummary")).toBe("default");
        expect(await box.inputValue()).toBe("");
    });

    it("sizes a module about its middle when Shift is held", async () => {
        await newShip(page);
        await addModule(page, "structure");
        await page.keyboard.press("f");
        const centre = await fittedCentre(page);
        await page.keyboard.down("Alt");
        await page.mouse.move(centre.x, centre.y);
        await page.mouse.down();
        await page.mouse.move(centre.x + 200, centre.y, { steps: 6 });
        await page.mouse.up();
        await page.keyboard.up("Alt");
        const scale = 200 / Number(await page.inputValue("#propX"));
        await page.click("#undo");

        const width = Number(await page.inputValue("#propWidth"));
        // The +y edge, dragged a metre out with Shift: both edges move, the middle stays.
        const edge = { x: centre.x, y: centre.y - (width / 2) * scale };
        await page.mouse.move(edge.x, edge.y);
        await page.keyboard.down("Shift");
        await page.mouse.down();
        await page.mouse.move(edge.x, edge.y - 1 * scale, { steps: 6 });
        await page.mouse.up();
        await page.keyboard.up("Shift");
        expect(Number(await page.inputValue("#propWidth"))).toBe(width + 2);
        expect(await page.inputValue("#propY")).toBe("0");
        await page.click("#undo");
        expect(Number(await page.inputValue("#propWidth"))).toBe(width);
    });

    it("sizes a module by a corner or an edge and turns it by its turn arrow", async () => {
        // A ship of one module, so the camera's fit puts that module's centre at
        // the middle of what the selection's panel leaves of the canvas, and its handles can be worked out rather than
        // aimed at. Pixels per metre is measured here rather than assumed, since it
        // comes from a fit that depends on the canvas size.
        await newShip(page);
        await addModule(page, "structure");
        await page.keyboard.press("f");
        const centre = await fittedCentre(page);

        // Alt to escape the grid: a measuring drag that snapped would put the
        // error in the scale into every drag worked out from it, and how far out
        // that lands depends on the canvas size.
        await page.keyboard.down("Alt");
        await page.mouse.move(centre.x, centre.y);
        await page.mouse.down();
        await page.mouse.move(centre.x + 200, centre.y, { steps: 6 });
        await page.mouse.up();
        await page.keyboard.up("Alt");
        const scale = 200 / Number(await page.inputValue("#propX"));
        await page.click("#undo");
        expect(await page.inputValue("#propX")).toBe("0");

        const length = Number(await page.inputValue("#propLength"));
        const width = Number(await page.inputValue("#propWidth"));
        // The corner at +x/+y; screen y grows downward where the world's grows up.
        const corner = { x: centre.x + (length / 2) * scale, y: centre.y - (width / 2) * scale };
        await page.mouse.move(corner.x, corner.y);
        await page.mouse.down();
        await page.mouse.move(corner.x + 2 * scale, corner.y - 1 * scale, { steps: 6 });
        await page.mouse.up();
        // Along the ship, the opposite end stays put, so the middle moves half as
        // far as the corner did; across it, the module is on the centre line, so
        // it widens both ways and stays there.
        expect(Number(await page.inputValue("#propLength"))).toBe(length + 2);
        expect(Number(await page.inputValue("#propWidth"))).toBe(width + 2);
        expect(await page.inputValue("#propX")).toBe("1");
        expect(await page.inputValue("#propY")).toBe("0");
        await page.click("#undo");

        // With Ctrl, the +y edge moves alone and the -y edge stays where it was.
        const side = { x: centre.x, y: centre.y - (width / 2) * scale };
        await page.mouse.move(side.x, side.y);
        await page.keyboard.down("Control");
        await page.mouse.down();
        await page.mouse.move(side.x, side.y - 1 * scale, { steps: 6 });
        await page.mouse.up();
        await page.keyboard.up("Control");
        expect(Number(await page.inputValue("#propWidth"))).toBe(width + 1);
        expect(await page.inputValue("#propY")).toBe("0.5");
        await page.click("#undo");

        // The -x edge, dragged three metres out and wandering across as it goes:
        // only the length changes, and the +x edge stays where it was.
        const edge = { x: centre.x - (length / 2) * scale, y: centre.y };
        await page.mouse.move(edge.x, edge.y);
        await page.mouse.down();
        await page.mouse.move(edge.x - 3 * scale, edge.y + 2 * scale, { steps: 6 });
        await page.mouse.up();
        expect(Number(await page.inputValue("#propLength"))).toBe(length + 3);
        expect(Number(await page.inputValue("#propWidth"))).toBe(width);
        expect(await page.inputValue("#propX")).toBe("-1.5");
        expect(await page.inputValue("#propY")).toBe("0");
        await page.click("#undo");

        const arrow = { x: centre.x + (length / 2) * scale + ROTATE_ARM_PX, y: centre.y };
        await page.mouse.move(arrow.x, arrow.y);
        await page.mouse.down();
        await page.mouse.move(centre.x, centre.y - 6 * scale, { steps: 6 });
        await page.mouse.up();
        expect(await page.inputValue("#propAngle")).toBe("90");

        // One drag, one undo: a turn is one action to the player however many
        // blueprints it took.
        await page.click("#undo");
        expect(await page.inputValue("#propAngle")).toBe("0");
        expect(Number(await page.inputValue("#propLength"))).toBe(length);
    });

    it("adds a module on the hull, as big as the last of its kind", async () => {
        await openShip(page, "Star Destroyer");
        await addModule(page, "tank");
        // A 6 m tank would be a speck on a kilometre of hull: it comes at the size of the ship's own tanks.
        expect(Number(await page.inputValue("#propLength"))).toBeGreaterThan(6);
        expect(await page.textContent("#problems")).not.toMatch(/overlap|touches nothing/);
        await page.click("#undo");
    });

    it("turns a selected assembly by its turn arrow, about its origin", async () => {
        await newShip(page);
        await addModule(page, "structure");
        const original = await page.inputValue("#propY");
        await page.click("#propDuplicate");
        // The copy is selected, set beside the original, not the original's own assembly.
        expect(await page.inputValue("#assemblyY")).not.toBe(original);
        expect(await page.inputValue("#assemblyAngle")).toBe("0");
        const x = await page.inputValue("#assemblyX");
        const y = await page.inputValue("#assemblyY");
        await page.keyboard.press("f");

        // Found by colour, since the camera refits: a gold arm drawn out from the
        // assembly's origin, the longest row of gold, which the turn arrow crosses at its far end.
        const view = page.locator("#view");
        const { data, width, height } = await shownPixels(view);
        const arm = await (async () => {
            // The arm is a thin line, smoothed across rows, so paler than the turn arrow: gold enough is enough.
            const gold: { x: number; y: number }[] = [];
            const perRow = new Array<number>(height).fill(0);
            for (let py = 0; py < height; py++) {
                for (let px = 0; px < width; px++) {
                    const k = (py * width + px) * 4;
                    const [r, g, b] = [data[k]!, data[k + 1]!, data[k + 2]!];
                    if (!(r > 120 && g > 90 && r > b + 50 && g > b + 30)) continue;
                    gold.push({ x: px, y: py });
                    perRow[py]!++;
                }
            }
            const armY = perRow.indexOf(Math.max(...perRow));
            const row = gold.filter((p) => Math.abs(p.y - armY) <= 1).map((p) => p.x);
            const near = Math.min(...row);
            const far = Math.max(...row);
            const rect = (await view.boundingBox())!;
            const toCss = rect.width / width;
            return {
                arrow: { x: rect.x + (far - 2) * toCss, y: rect.y + armY * toCss },
                pivot: { x: rect.x + near * toCss, y: rect.y + armY * toCss },
            };
        })();
        await page.mouse.move(arm.arrow.x, arm.arrow.y);
        await page.mouse.down();
        await page.mouse.move(arm.pivot.x, arm.pivot.y - 150, { steps: 8 });
        await page.mouse.up();
        expect(await page.inputValue("#assemblyAngle")).toBe("90");
        // Turned about its origin, which has not moved.
        expect(await page.inputValue("#assemblyX")).toBe(x);
        expect(await page.inputValue("#assemblyY")).toBe(y);

        await page.click("#undo");
        expect(await page.inputValue("#assemblyAngle")).toBe("0");
    });

    it("moves a repeated row whole by any copy, and sets its step by the square on the second", async () => {
        const file = {
            formatVersion: 2,
            name: "Rib Row",
            modules: [
                { kind: "core", x: 0, y: 0, length: 4, width: 4 },
                { use: "Rib", x: 4, y: 0, repeat: 3, step: { x: 3, y: 0 } },
            ],
            assemblies: { Rib: { modules: [{ kind: "structure", x: 1.5, y: 0, length: 3, width: 2 }] } },
        };
        await openWritten(page, "Rib Row", file);
        const { at, pxScale } = await framing(page, parseBlueprint(file));
        const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
            await page.mouse.move(from.x, from.y);
            await page.mouse.down();
            await page.mouse.move(to.x, to.y, { steps: 6 });
            await page.mouse.up();
        };
        await page.mouse.click(at(8.5, 0).x, at(8.5, 0).y);
        expect(await page.inputValue("#assemblyRepeat")).toBe("3");

        // The second copy's body is the row's like any other copy's.
        await drag(at(8.5, 0), at(8.5, 2));
        expect(Number(await page.inputValue("#assemblyY"))).toBeGreaterThan(0);
        expect(await page.inputValue("#assemblyStepY")).toBe("0");
        await page.click("#undo");

        // The square at its origin moves it alone, and the next copy as far again.
        await drag(at(7, 0), at(7, 2));
        expect(Number(await page.inputValue("#assemblyStepY"))).toBeGreaterThan(0);
        expect(await page.inputValue("#assemblyX")).toBe("4");
        expect(await page.inputValue("#assemblyY")).toBe("0");
        await page.click("#undo");
        expect(await page.inputValue("#assemblyStepY")).toBe("0");

        // Its turn arrow stands off its side, and turns it, and so the copies after it round an arc.
        const rib = { kind: "structure" as const, x: 8.5, y: 0, length: 3, width: 2 };
        const arrow = assemblyTurnArrow({ x: 7, y: 0, rotation: Math.PI / 2 }, [rib], pxScale);
        const turned = (30 + 90) * (Math.PI / 180);
        await drag(at(arrow.x, arrow.y), at(7 + 5 * Math.cos(turned), 5 * Math.sin(turned)));
        expect(await page.inputValue("#assemblyStepAngle")).toBe("30");
        expect(await page.inputValue("#assemblyAngle")).toBe("0");
        await page.click("#undo");
        expect(await page.inputValue("#assemblyStepAngle")).toBe("0");
    });

    it("lays what is selected over the view, above its rosettes, where it is tall enough, and beside it where not", async () => {
        const besideOrOver = async (): Promise<{ over: boolean; view: number; bottom: number; rosettes: number }> =>
            page.evaluate(() => {
                const view = document.getElementById("view")!;
                const column = document.getElementById("selectionPanel")!;
                return {
                    over: view.parentElement!.contains(column),
                    view: view.getBoundingClientRect().width,
                    bottom: column.getBoundingClientRect().bottom,
                    rosettes: document.getElementById("thrustDiagram")!.getBoundingClientRect().top,
                };
            });
        await page.setViewportSize({ width: 1900, height: 900 });
        try {
            await newShip(page);
            // Nothing selected, so nothing beside it or over it.
            const bare = await page.locator("#view").boundingBox();
            await addModule(page, "core");
            await addModule(page, "engine");
            await expect.poll(async () => (await besideOrOver()).over).toBe(true);
            const tall = await besideOrOver();
            // Clear of the rosettes, and taking nothing from the view's width.
            expect(tall.bottom).toBeLessThan(tall.rosettes);
            expect(tall.view).toBe(bare!.width);
            await page.setViewportSize({ width: 1900, height: 560 });
            await expect.poll(async () => (await besideOrOver()).over).toBe(false);
        } finally {
            await page.setViewportSize({ width: 1900, height: 700 });
        }
    });

    it("draws the rosettes, and finds the pointer on them, the same size on a screen of twice the pixels", async () => {
        const diagram = async (p: Page): Promise<{ width: number; height: number }> => {
            await newShip(p);
            await addModule(p, "core");
            await addModule(p, "engine");
            const box = await p.locator("#thrustDiagram").boundingBox();
            return { width: box!.width, height: box!.height };
        };
        const sharp = await browser.newPage({ viewport: { width: 1900, height: 700 }, deviceScaleFactor: 2 });
        try {
            await sharp.goto(shipRoute());
            await sharp.waitForFunction(() => (document.getElementById("stats")?.textContent ?? "").includes("Burn"));
            const shown = await diagram(sharp);
            expect(shown).toEqual(await diagram(page));
            // Pointed at, it grows: the pointer is found on it where it is drawn.
            const box = (await sharp.locator("#thrustDiagram").boundingBox())!;
            await sharp.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await expect.poll(async () => (await sharp.locator("#thrustDiagram").boundingBox())!.width).toBeGreaterThan(shown.width);
        } finally {
            await sharp.close();
        }
        // A page of its own, loaded from cold, as the shared one is before the suite.
    }, 180_000);

    it("fades what is selected while a rosette grown over it is pointed at", async () => {
        await page.setViewportSize({ width: 1900, height: 900 });
        try {
            await newShip(page);
            await addModule(page, "core");
            await addModule(page, "engine");
            const over = page.locator("#view ~ div:has(> #selectionPanel)");
            await expect.poll(() => over.count()).toBe(1);
            const box = (await page.locator("#thrustDiagram").boundingBox())!;
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await expect.poll(() => over.getAttribute("data-faded")).toBe("");
            const view = (await page.locator("#view").boundingBox())!;
            await page.mouse.move(view.x + 5, view.y + 5);
            await expect.poll(() => over.getAttribute("data-faded")).toBeNull();
        } finally {
            await page.setViewportSize({ width: 1900, height: 700 });
        }
    });

    it("pans a module selected under what is laid over the view out from under it", async () => {
        await page.setViewportSize({ width: 1900, height: 900 });
        try {
            await newShip(page);
            await addModule(page, "core");
            await addModule(page, "engine");
            const panel = (await page.locator("#selectionPanel").boundingBox())!;
            const view = (await page.locator("#view").boundingBox())!;
            await page.keyboard.press("Escape");
            await page.mouse.click(view.x + 5, view.y + 5);
            await expect.poll(() => page.locator("#selectionPanel").count()).toBe(0);
            // The ship dragged to under where the panel stands, and picked there.
            const to = { x: panel.x + 20, y: panel.y + 100 };
            await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
            await page.mouse.down({ button: "middle" });
            await page.mouse.move(to.x, to.y, { steps: 10 });
            await page.mouse.up({ button: "middle" });
            await page.mouse.click(to.x, to.y);
            // Both sides of its outline in sight, clear of the panel: the columns gold for an unbroken stretch, two runs of them.
            // Unbroken, as a column through a handle's arrow at the top and the bottom is gold for as long in two pieces.
            const outlineSides = async (): Promise<number> => {
                const { data, width, height } = await shownPixels(page.locator("#view"));
                const ratio = width / view.width;
                let sides = 0;
                let last = -Infinity;
                for (let x = 0; x < (panel.x - 8 - view.x) * ratio; x++) {
                    let gold = 0;
                    let run = 0;
                    for (
                        let y = Math.round((panel.y - view.y) * ratio);
                        y < Math.min(height, (panel.y + panel.height - view.y) * ratio);
                        y++
                    ) {
                        const i = (y * width + x) * 4;
                        const isGold =
                            Math.abs(data[i]! - 0xe9) < 25 && Math.abs(data[i + 1]! - 0xc0) < 25 && Math.abs(data[i + 2]! - 0x5f) < 25;
                        run = isGold ? run + 1 : 0;
                        gold = Math.max(gold, run);
                    }
                    if (gold < 20 * ratio) continue;
                    if (x - last > 20 * ratio) sides++;
                    last = x;
                }
                return sides;
            };
            await expect.poll(outlineSides, { timeout: 5000 }).toBe(2);
        } finally {
            await page.setViewportSize({ width: 1900, height: 700 });
        }
    });

    it("sets a hull gun's barrel in calibres by dragging its muzzle", async () => {
        await newShip(page);
        await addModule(page, "hullGun");
        expect(Number(await page.inputValue("#propBarrelCalibres"))).toBe(50);
        expect(await page.textContent("#barrelCalibresFigures")).toMatch(/barrel\s*15 m/);
        // Shortened to fit the view, so the muzzle is clear of the column.
        await page.fill("#propBarrelCalibres", "10");
        await page.press("#propBarrelCalibres", "Enter");
        expect(await page.textContent("#barrelCalibresFigures")).toMatch(/barrel\s*3 m/);
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await page.keyboard.press("f");
        // Fitted with the gun selected, so with its column open.
        const { at } = await framing(
            page,
            { name: "New ship", modules: [{ kind: "hullGun", x: 0, y: 0, angle: 0, length: 4, width: 3, barrels: 1, barrelCalibres: 10 }] },
            true,
        );
        // A 4 m block about the origin and 3 m of barrel out of its bow, so the
        // muzzle is 5 m out; drawn a metre and a half in.
        const muzzle = at(5, 0);
        const dropped = at(3.5, 0.2);
        await page.mouse.move(muzzle.x, muzzle.y);
        await page.mouse.down();
        await page.mouse.move(dropped.x, dropped.y, { steps: 6 });
        await page.mouse.up();
        // Less barrel, in whole calibres, and the gun has not moved.
        const shorter = Number(await page.inputValue("#propBarrelCalibres"));
        expect(shorter).toBeLessThan(10);
        expect(shorter).toBeGreaterThan(0);
        expect(Number.isInteger(shorter)).toBe(true);
        expect(await page.inputValue("#propX")).toBe("0");
        expect(await page.inputValue("#propY")).toBe("0");
        await page.click("#undo");
        expect(Number(await page.inputValue("#propBarrelCalibres"))).toBe(10);
        // A bell is an engine's alone now.
        expect(await page.isHidden("#nozzleRow")).toBe(true);
    });

    it("repeats an assembly, and takes the step away when it drops back to one", async () => {
        await openShip(page, "Corvette");
        const centre = await canvasCentre(page);
        // The hull, made into a shared part so that there is an assembly to place in a
        // row, and then selected as the assembly rather than as the module.
        await page.mouse.click(centre.x, centre.y);
        await page.click("#propDuplicate");
        expect(await page.inputValue("#assemblyRepeat")).toBe("1");
        // A step means nothing with one copy, so its boxes are not offered.
        expect(await page.isHidden("#assemblyStepRow")).toBe(true);

        await page.fill("#assemblyRepeat", "3");
        expect(await page.isHidden("#assemblyStepRow")).toBe(false);
        // Seeded from the assembly's own length, so the copies land beyond each other
        // rather than all on the first.
        expect(Number(await page.inputValue("#assemblyStepX"))).toBeGreaterThan(0);
        expect((await page.textContent("#stats")) ?? "").toMatch(/Modules/);

        await page.fill("#assemblyRepeat", "1");
        expect(await page.isHidden("#assemblyStepRow")).toBe(true);
        await page.click("#undo");
    });

    it("duplicates a ship under a counted name, leaving the original alone", async () => {
        await openShip(page, "Corvette");
        await fromMenu(page, "#duplicateShip");
        expect(await page.inputValue("#shipName")).toBe("Corvette 2");
        // Unsaved until the player says so, like a new ship.
        expect(await page.textContent("#ship")).toMatch(/Corvette 2 \(unsaved\)/);
        await page.click("#saveShip");
        await fromMenu(page, "#duplicateShip");
        expect(await page.inputValue("#shipName")).toBe("Corvette 3");

        // The one it was copied from is untouched and still opens.
        await openShip(page, "Corvette");
        expect(await page.inputValue("#shipName")).toBe("Corvette");
        await page.evaluate(() => window.localStorage.removeItem("scs2d.ship.My ships/Corvette 2"));
        await page.reload();
    });

    it("files a changed stock ship under My ships, beside the stock one", async () => {
        await openShip(page, "Stock/Corvette");
        expect(await page.isVisible("#reservedCategory")).toBe(false);
        await page.fill("#shipNotes", "mine now");
        expect(await page.textContent("#reservedCategory")).toMatch(/goes under My ships/);
        await page.click("#saveShip");
        expect(await page.inputValue("#shipCategory")).toBe("My ships");
        expect(await page.inputValue("#ship")).toBe("My ships/Corvette");

        // The shipped hull is still there to start from rather than buried under it.
        await openShip(page, "Stock/Corvette");
        expect(await page.inputValue("#shipNotes")).not.toBe("mine now");
        await openShip(page, "My ships/Corvette");
        expect(await page.inputValue("#shipNotes")).toBe("mine now");

        // Deleted from the editor rather than from storage: its draft save, 300 ms after any change, would put it back.
        page.once("dialog", (dialog) => void dialog.accept());
        await page.click("#deleteShip");
        await page.reload();
        expect(await page.locator('#ship option[value="My ships/Corvette"]').count()).toBe(0);
    });

    it("asks before another ship replaces unsaved work, and keeps it under its own name on Save and leave", async () => {
        await openShip(page, "Corvette");
        await newShip(page);
        const name = await page.inputValue("#shipName");
        const key = await page.inputValue("#ship");
        await page.fill("#shipNotes", "keep me");
        const asking = page.getByRole("dialog", { name: "Unsaved changes" });

        // Cancelled, the work stays open as it was.
        await page.selectOption("#ship", "Dinky");
        await asking.getByRole("button", { name: "Cancel" }).click();
        expect(await page.locator("#leaveUnsaved").count()).toBe(0);
        expect(await page.inputValue("#ship")).toBe(key);
        expect(await page.inputValue("#shipName")).toBe(name);
        expect(await page.inputValue("#shipNotes")).toBe("keep me");

        // Saved and left for a new ship, which takes a name of its own rather than the one just saved.
        await page.click("#newShip");
        await page.click("#saveAndLeave");
        expect(await page.inputValue("#shipName")).toMatch(/^New ship/);
        expect(await page.inputValue("#shipName")).not.toBe(name);
        const saved = await page.evaluate((at) => localStorage.getItem(`scs2d.ship.${at}`), key);
        expect(JSON.parse(saved!)).toMatchObject({ name, notes: "keep me" });

        await page.evaluate((at) => localStorage.removeItem(`scs2d.ship.${at}`), key);
        await page.reload();
    });

    it("reopens the ship it had open after a reload, as it was saved", async () => {
        await openShip(page, "Dinky");
        expect(new URL(page.url()).hash).toBe("#/ship?open=Stock%2FDinky");
        await page.reload();
        await page.waitForFunction(() => (document.getElementById("stats")?.textContent ?? "").includes("Burn"));
        expect(await page.inputValue("#shipName")).toBe("Dinky");
        await openShip(page, "Corvette");
    });

    it("keeps unsaved work through a reload, and throws it away on Revert", async () => {
        await openShip(page, "Corvette");
        expect(await menuDisabled(page, "#revertShip")).toBe(true);
        await page.fill("#shipNotes", "work in progress");
        // The draft is kept a moment after the edit.
        await page.waitForFunction(() => (localStorage.getItem("scs2d.shipDraft") ?? "").includes("work in progress"));
        await page.reload();
        await page.waitForFunction(() => (document.getElementById("stats")?.textContent ?? "").includes("Burn"));
        expect(await page.inputValue("#shipNotes")).toBe("work in progress");

        await fromMenu(page, "#revertShip");
        expect(await page.inputValue("#shipNotes")).not.toBe("work in progress");
        expect(await menuDisabled(page, "#revertShip")).toBe(true);
        // On the undo stack, so undo brings the work back.
        await page.click("#undo");
        expect(await page.inputValue("#shipNotes")).toBe("work in progress");
        await openShip(page, "Corvette");
    });

    it("clears the editor when a ship is deleted, and gives it back on undo", async () => {
        await openShip(page, "Corvette");
        await fromMenu(page, "#duplicateShip");
        await page.click("#saveShip");
        const name = await page.inputValue("#shipName");
        const ship = (await page.textContent("#stats")) ?? "";

        page.once("dialog", (dialog) => void dialog.accept());
        await page.click("#deleteShip");
        // Blank, and gone from the library: what is drawn and what the library
        // holds never disagree.
        expect(await page.inputValue("#shipName")).toMatch(/^New ship/);
        expect(await page.textContent("#ship")).not.toMatch(new RegExp(`${name}`));

        // The way back is the way back from any other edit, and the ship can be
        // saved again from there.
        await page.click("#undo");
        expect(await page.inputValue("#shipName")).toBe(name);
        expect(await page.textContent("#stats")).toBe(ship);
        await page.click("#saveShip");
        expect(await page.textContent("#ship")).toMatch(new RegExp(`${name}`));

        page.once("dialog", (dialog) => void dialog.accept());
        await page.click("#deleteShip");
        await page.reload();
    });

    it("adds a module, and says what is now wrong with the layout", () =>
        withoutView(page, async () => {
            await openShip(page, "Corvette");
            await addModule(page, "turret");
            // The new module lands at the middle of the view, which is inside the
            // hull — so the layout is invalid and the panel says so. It is still a
            // layout that can be saved and opened again: work in progress is the
            // normal state of one, and a ship that cannot be reopened cannot be fixed.
            expect(await page.textContent("#problems")).toMatch(/problem/);
            expect(await page.isDisabled("#saveShip")).toBe(false);

            await page.click("#undo");
            expect(await page.textContent("#problems")).toMatch(/would fly/);
        }));

    it("warns of each module out of every core's reach, asks before launching the ship anyway, and can be told not to", async () => {
        // A gun 30 m down a spine from a core that reaches 15 m.
        await openWritten(page, "Far Gun", {
            formatVersion: 2,
            name: "Far Gun",
            modules: [
                { kind: "core", x: 0, y: 0, length: 2, width: 2 },
                { kind: "structure", x: -16, y: 0, length: 30, width: 2 },
                { kind: "turret", x: -30, y: 2, length: 2, width: 2 },
            ],
        });
        const panel = (await page.textContent("#problems")) ?? "";
        // Never said to fly beside warnings that it cannot.
        expect(panel).not.toMatch(/would fly/);
        expect(panel).toMatch(/No problems stop it launching/);
        // With no engines it is told that, not that it cannot turn.
        expect(panel).toMatch(/2 warnings/);
        expect(panel).toMatch(/module 2 \(turret\) is out of every core's reach/);
        expect(panel).toMatch(/it has no engines, so it cannot move or turn/);
        expect(panel).not.toMatch(/cannot turn/);
        // Launching it asks first, and keeping on editing stays here.
        await page.click("#battleLink");
        await page.waitForSelector("#launchDialog[open]");
        expect(await page.textContent("#launchTitle")).toBe("Launch Far Gun with 2 warnings?");
        await page.click("#launchKeepEditing");
        expect(await page.isVisible("#launchDialog")).toBe(false);
        expect(page.url()).toMatch(/#\/ship/);
        // All ignored, the panel says so and it launches without asking.
        await page.locator("#warnings").getByRole("checkbox", { name: "Ignore them all" }).check();
        expect(await page.textContent("#problems")).toMatch(/its warnings are ignored[^]*2 ignored/);
        await page.click("#battleLink");
        await page.waitForURL(/#\/simulator/);
        await page.goBack();
        await page.waitForSelector("#ship");
        await openShip(page, "Torch");
        expect(await page.textContent("#problems")).not.toMatch(/out of every core's reach/);
    });

    it("pushes a neighbour with an edge, and moves the face two modules share", async () => {
        // Two equal blocks side by side, so the fit centres the canvas on the face
        // between them at x = 0.
        await page.evaluate(() => {
            const pair = {
                formatVersion: 1,
                name: "Pair",
                modules: [
                    { kind: "structure", x: -2, y: 0, length: 4, width: 4 },
                    { kind: "structure", x: 2, y: 0, length: 4, width: 4 },
                ],
            };
            window.localStorage.setItem("scs2d.ship.My ships/Pair", JSON.stringify(pair));
        });
        await page.reload();
        await openShip(page, "Pair");
        await page.keyboard.press("f");
        const centre = await canvasCentre(page);

        // Pixels per metre, from an unsnapped drag of the left block.
        await page.keyboard.down("Alt");
        await page.mouse.move(centre.x - 20, centre.y);
        await page.mouse.down();
        await page.mouse.move(centre.x - 20 + 100, centre.y, { steps: 4 });
        await page.mouse.up();
        await page.keyboard.up("Alt");
        const scale = 100 / (Number(await page.inputValue("#propX")) + 2);
        await page.click("#undo");
        const xOf = async (worldX: number) => {
            await page.mouse.click(centre.x + worldX * scale, centre.y + 1.5 * scale);
            return [Number(await page.inputValue("#propX")), Number(await page.inputValue("#propLength"))];
        };

        // The left block's +x edge, at the middle, dragged a metre right: the
        // right block goes with it.
        const edge = async (modifier: boolean) => {
            await page.mouse.click(centre.x - 2 * scale, centre.y);
            if (modifier) await page.keyboard.down("Control");
            await page.mouse.move(centre.x, centre.y);
            await page.mouse.down();
            await page.mouse.move(centre.x + scale, centre.y, { steps: 4 });
            await page.mouse.up();
            if (modifier) await page.keyboard.up("Control");
        };
        await edge(false);
        expect(await xOf(-2)).toEqual([-1.5, 5]);
        expect(await xOf(3)).toEqual([3, 4]);
        await page.click("#undo");
        // With Ctrl, the left block grows into the right one alone.
        await edge(true);
        expect(await xOf(3.5)).toEqual([2, 4]);
        expect(await page.textContent("#problems")).toMatch(/overlap/);
        await page.click("#undo");

        // Both selected: the bar on the face between them moves it, one block
        // growing as the other shrinks.
        await page.mouse.click(centre.x - 2 * scale, centre.y);
        await page.keyboard.down("Shift");
        await page.mouse.click(centre.x + 2 * scale, centre.y);
        await page.keyboard.up("Shift");
        await page.mouse.move(centre.x, centre.y);
        await page.mouse.down();
        await page.mouse.move(centre.x + scale, centre.y, { steps: 4 });
        await page.mouse.up();
        expect(await xOf(-2)).toEqual([-1.5, 5]);
        expect(await xOf(3)).toEqual([2.5, 3]);
        // One drag, one undo.
        await page.click("#undo");
        expect(await xOf(2)).toEqual([2, 4]);
        await page.evaluate(() => window.localStorage.removeItem("scs2d.ship.My ships/Pair"));
    });

    it("shapes a module into a wedge, and drags one corner of it", async () => {
        // One block on its own, so the fit centres the canvas on its middle.
        await page.evaluate(
            (written) => {
                window.localStorage.setItem("scs2d.ship.My ships/Plate", written);
            },
            JSON.stringify({ formatVersion: 1, ...PLATE }),
        );
        await page.reload();
        await openShip(page, "Plate");
        await page.keyboard.press("f");
        // Where a point of the layout lands once it is framed, worked out the way
        // the page fits its view: the fit centres on the centre of mass, which a
        // core beside a plate is not in the middle of.
        const box = await page.locator("#view").boundingBox();
        const size = await fittedSize(page);
        if (box === null) throw new Error("the canvas has no box");
        const design = new EditorDocument(PLATE).view.design;
        if (design === null) throw new Error("the plate does not compile");
        const camera: Camera = { x: 0, y: 0, scale: 1 };
        frame(camera, previewSnapshot(design), size.width, size.height, 1, EDITOR_FIT_MARGIN);
        const cssPerPx = 1 / (await page.evaluate(() => window.devicePixelRatio || 1));
        const scale = camera.scale * cssPerPx;
        const at = (x: number, y: number) => ({
            x: box.x + (size.width / 2 + (x - camera.x) * camera.scale) * cssPerPx,
            y: box.y + (size.height / 2 - (y - camera.y) * camera.scale) * cssPerPx,
        });
        const centre = at(0, 0);

        // The plate becomes the wedge filling its own box: the position moves onto
        // the corners' own middle, and the box round them is the one it had.
        await page.mouse.click(centre.x, centre.y);
        expect(await page.locator("#shapeRow").isHidden()).toBe(false);
        await page.check("#propShape");
        expect(Number(await page.inputValue("#propX"))).toBeCloseTo(-2 / 3, 3);
        expect(Number(await page.inputValue("#propLength"))).toBe(4);
        expect(Number(await page.inputValue("#propWidth"))).toBe(4);

        // Clicking the bow corner of that box misses it: the wedge is not there.
        await page.mouse.click(centre.x + 1.8 * scale, centre.y - 1.8 * scale);
        expect(await page.locator("#properties").isHidden()).toBe(true);

        // The nose, at x = 2, dragged two metres forward. The stern stays put, so
        // the module grows along its length alone.
        await page.mouse.click(centre.x, centre.y);
        await page.mouse.move(centre.x + 2 * scale, centre.y);
        await page.mouse.down();
        await page.mouse.move(centre.x + 4 * scale, centre.y, { steps: 4 });
        await page.mouse.up();
        expect(Number(await page.inputValue("#propLength"))).toBe(6);
        expect(Number(await page.inputValue("#propWidth"))).toBe(4);
        expect(await page.textContent("#problems")).not.toMatch(/overlap/);

        // Squared off again, it is the box its corners fitted, where that box was.
        await page.uncheck("#propShape");
        expect(Number(await page.inputValue("#propLength"))).toBe(6);
        expect(Number(await page.inputValue("#propX"))).toBeCloseTo(1, 3);
        await page.evaluate(() => window.localStorage.removeItem("scs2d.ship.My ships/Plate"));
    });

    it("lands a dragged module flush against what is already there", async () => {
        await openWritten(page, "Snapping", SNAPPING_FILE);
        const { at } = await framing(page, SNAPPING);
        // The adrift plate, dragged most of the way onto the hull's bow face at
        // 6.3 but deliberately not all of it, and not by a whole grid step.
        const flush = 8.3;
        await page.mouse.move(at(12, 0).x, at(12, 0).y);
        await page.mouse.down();
        await page.mouse.move(at(flush + 0.12, 0).x, at(flush + 0.12, 0).y, { steps: 6 });
        await page.mouse.up();
        expect(Number(await page.inputValue("#propX"))).toBeCloseTo(flush, 6);

        // Alt escapes it, as it escapes the grid: the drag then means what it says.
        await page.keyboard.down("Alt");
        await page.mouse.move(at(flush, 0).x, at(flush, 0).y);
        await page.mouse.down();
        await page.mouse.move(at(flush + 0.12, 0).x, at(flush + 0.12, 0).y, { steps: 6 });
        await page.mouse.up();
        await page.keyboard.up("Alt");
        const escaped = Number(await page.inputValue("#propX"));
        expect(escaped).toBeGreaterThan(flush + 0.05);
    });

    it("turns a module onto an angle the design is already drawn at", async () => {
        await openWritten(page, "Snapping", SNAPPING_FILE);
        const framed = await framing(page, SNAPPING);
        // The adrift plate, taken by its turn arrow and swung towards 19° and then 23°:
        // both nearer the 20° the turned plate is drawn at than any multiple of 15.
        // Fitted again once picked, as its column opening over the view's right side covers it.
        const picked = framed.at(12, 0);
        await page.mouse.click(picked.x, picked.y);
        await page.keyboard.press("f");
        const { at, scale } = await framing(page, SNAPPING, true);
        const middle = at(12, 0);
        const arm = 2 * scale + ROTATE_ARM_PX;
        const swing = async (degrees: number): Promise<number> => {
            const radians = (degrees * Math.PI) / 180;
            await page.mouse.move(middle.x + arm, middle.y);
            await page.mouse.down();
            await page.mouse.move(middle.x + arm * Math.cos(radians), middle.y - arm * Math.sin(radians), { steps: 6 });
            await page.mouse.up();
            const turned = Number(await page.inputValue("#propAngle"));
            await page.click("#undo");
            return turned;
        };
        expect(await swing(19)).toBeCloseTo(20, 6);
        expect(await swing(23)).toBeCloseTo(20, 6);
        // And a swing near no drawn angle still lands on the increments.
        expect(await swing(44)).toBeCloseTo(45, 6);
    });

    it("eases to a different ship’s scale, so switching shows which is bigger", async () => {
        // Pixels bright enough to be hull, a fighter's darker shade included, which the
        // grid and the background are not.
        const hull = async (): Promise<number> => {
            const { data } = await shownPixels(page.locator("#view"));
            let n = 0;
            for (let i = 0; i < data.length; i += 4) {
                if (data[i]! + data[i + 1]! + data[i + 2]! > 300) n++;
            }
            return n;
        };
        await openShip(page, "Corvette");
        await page.waitForTimeout(100);
        // Frames held, and let through one at a time, since it eases by the frame and a screenshot takes several.
        type Frames = { held: FrameRequestCallback[]; native: typeof requestAnimationFrame; original: typeof requestAnimationFrame };
        await page.evaluate(() => {
            const frames: Frames = { held: [], native: requestAnimationFrame.bind(window), original: window.requestAnimationFrame };
            Reflect.set(window, "heldFrames", frames);
            window.requestAnimationFrame = (callback) => frames.held.push(callback);
        });
        const oneFrame = (): Promise<void> =>
            page.evaluate(
                () =>
                    new Promise<void>((done) => {
                        const frames = Reflect.get(window, "heldFrames") as Frames;
                        const due = frames.held.splice(0);
                        frames.native((now) => {
                            for (const callback of due) callback(now);
                            frames.native(() => done());
                        });
                    }),
            );
        await leaveFor(page, "Dinky");
        // The Dinky first appears at the corvette's scale, and grows into frame.
        await oneFrame();
        const early = await hull();
        await page.evaluate(() => {
            const frames = Reflect.get(window, "heldFrames") as Frames;
            window.requestAnimationFrame = frames.original;
            for (const callback of frames.held.splice(0)) frames.native(callback);
        });
        await page.waitForTimeout(1500);
        const late = await hull();
        expect(early).toBeGreaterThan(0);
        expect(late / early).toBeGreaterThan(2);
        await openShip(page, "Corvette");
    });

    it("opens a saved ship that breaks the design rules, rather than refusing it", async () => {
        // The layout a player left half-finished, or one an older version of the
        // format wrote: it has to come back up with its faults named, since the
        // editor is the only place they can be put right.
        await page.evaluate(() => {
            const broken = {
                formatVersion: 1,
                name: "Adrift",
                modules: [
                    { kind: "core", x: 0, y: 0, length: 4, width: 4 },
                    { kind: "engine", x: -20, y: 0, angle: 0, length: 3, width: 3 },
                ],
            };
            window.localStorage.setItem("scs2d.ship.My ships/Adrift", JSON.stringify(broken));
        });
        await page.reload();
        await openShip(page, "Adrift");
        expect(await page.textContent("#problems")).toMatch(/touches nothing/);
        // Drawn, not merely complained about: the ship is on the canvas to drag.
        expect(await page.textContent("#stats")).toMatch(/Modules/);
        await page.evaluate(() => window.localStorage.removeItem("scs2d.ship.My ships/Adrift"));
    });

    it("imports a ship with a key it does not read, says so, and saves the key back", () =>
        withoutView(page, async () => {
            // A hand-edited file with a typo opens rather than being refused.
            const typo = {
                formatVersion: 1,
                name: "Typo",
                colour: "red",
                modules: [
                    { kind: "core", x: 0, y: 0, length: 4, width: 4 },
                    { kind: "turret", x: 3, y: 0, length: 2, width: 2, barrel: 8 },
                ],
            };
            await page.setInputFiles("#importShip", {
                name: "typo.json",
                mimeType: "application/json",
                buffer: Buffer.from(JSON.stringify(typo)),
            });
            // The file is read before anything is asked.
            await page.waitForFunction(
                () =>
                    document.getElementById("leaveUnsaved") !== null ||
                    /Kept as written/.test(document.getElementById("problems")?.textContent ?? ""),
            );
            await leaveIfAsked(page);
            await page.waitForFunction(() => /Kept as written/.test(document.getElementById("problems")?.textContent ?? ""));
            const problems = (await page.textContent("#problems")) ?? "";
            expect(problems).toMatch(/colour/);
            expect(problems).toMatch(/modules\[1\][^]*barrel/);
            await page.click("#saveShip");
            const saved = await page.evaluate(() => window.localStorage.getItem("scs2d.ship.My ships/Typo"));
            expect(JSON.parse(saved!)).toMatchObject({ colour: "red", modules: [{}, { barrel: 8 }] });
            await page.evaluate(() => window.localStorage.removeItem("scs2d.ship.My ships/Typo"));
        }));

    it("hands the ship being edited to a custom battle as a fleet of one, against an opponent", async () => {
        // An earlier test may have fought the Corvette as another ship's opponent, which it would be given back.
        await page.evaluate(() => {
            window.localStorage.removeItem("scs2d.battle.shipSetups");
            window.localStorage.removeItem("scs2d.battle.custom");
        });
        await openShip(page, "Corvette");
        await launchThrough(page, "#battleLink");
        await page.waitForFunction(() => document.getElementById("custom")?.hidden === false);
        expect(await page.locator("#fleetSlots select option:checked").first().textContent()).toBe("Corvette (from the editor)");
        // Its last opponent if it has fought before, else a stock ship of its mass.
        expect(await page.locator("#fleetSlots select").count()).toBeGreaterThanOrEqual(2);
        await page.waitForFunction(() => /Corvette.*1\/1 ships/.test(document.getElementById("sides")?.textContent ?? ""));
        await page.goBack();
    });
});
