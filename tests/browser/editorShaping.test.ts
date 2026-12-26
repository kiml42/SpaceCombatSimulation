/// <reference lib="dom" />
// The callbacks handed to `page.evaluate` are serialised and run in the
// browser, so this file needs DOM types even though it executes in Node.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright";
import { launchThrough, shownPixels, withoutView } from "./launch.js";
import { assemblyTurnArrow, ROTATE_ARM_PX } from "../../editor/handles.js";
import { EditorDocument } from "../../editor/document.js";
import { previewSnapshot } from "../../editor/preview.js";
import { EDITOR_FIT_MARGIN, frame, type Camera } from "../../render/camera.js";
import { parseBlueprint } from "../../sim/index.js";
import {
    shipRoute,
    openShip,
    leaveIfAsked,
    leaveFor,
    newShip,
    addModule,
    fromMenu,
    menuDisabled,
    canvasCentre,
    fittedCentre,
    fittedSize,
    PLATE,
    SNAPPING_FILE,
    SNAPPING,
    framing,
    openWritten,
    openEditor,
} from "./editorPage.js";

/** The rest of the ship editor's browser tests (`editor.test.ts`): sizing, shaping, snapping and saving. Apart so CI can run the two on different runners. */

let browser: Browser;
let page: Page;
const problems: string[] = [];

beforeAll(async () => {
    ({ browser, page } = await openEditor(problems));
}, 120_000);

afterAll(async () => {
    await browser?.close();
});

describe("shaping and saving in the editor in a browser", () => {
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
        const usual = await diagram(page);
        // With a module selected the shared page draws every frame, which would hold up the other.
        await page.keyboard.press("Escape");
        const sharp = await browser.newPage({ viewport: { width: 1900, height: 700 }, deviceScaleFactor: 2 });
        try {
            await sharp.goto(shipRoute());
            await sharp.waitForFunction(() => (document.getElementById("stats")?.textContent ?? "").includes("Burn"));
            const shown = await diagram(sharp);
            expect(shown).toEqual(usual);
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
