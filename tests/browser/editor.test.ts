/// <reference lib="dom" />
// The callbacks handed to `page.evaluate` are serialised and run in the
// browser, so this file needs DOM types even though it executes in Node.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright";
import { shownPixels, withoutView, type Pixels } from "./launch.js";
import { canShape, MODULE_KINDS } from "../../sim/index.js";
import {
    distinctColours,
    shownPicture,
    alike,
    redPixels,
    openShip,
    leaveIfAsked,
    leaveFor,
    newShip,
    addModule,
    canvasCentre,
    onCorvette,
    corvetteCore,
    corvetteGun,
    openEditor,
} from "./editorPage.js";

/**
 * The blueprint editor, driven in a real browser.
 *
 * What the unit tests cannot reach: that the page runs, that the canvas is
 * drawn on, and that a pointer landing on a module selects and moves the right
 * thing. The arithmetic behind all of that is checked in `tests/editor.test.ts`
 * without a browser, so what is left here is the wiring — which is exactly the
 * part that typechecks perfectly while being connected to nothing.
 */
let browser: Browser;
let page: Page;
const problems: string[] = [];

beforeAll(async () => {
    ({ browser, page } = await openEditor(problems));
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
            expect(await page.textContent("#refit")).toMatch(/^Since it was opened: 1 module added(?! \(green\))/);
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
        expect(await page.textContent("#refit")).toContain("1 module added (green)");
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
            // What a refit keeps back for it, none of it at zero.
            expect(Number(await page.inputValue("#propAmmoReserve"))).toBe(10);
            expect(await page.textContent("#ammoReserveFigures")).toMatch(/\d+ shots?, [\d.]+ kg/);
            await page.fill("#propAmmoReserve", "0");
            await page.dispatchEvent("#propAmmoReserve", "change");
            expect(await page.locator("#ammoReserveFigures").count()).toBe(0);
            await addModule(page, "beamTurret");
            // Left open for the next module picked.
            expect(await page.locator("#settingsMore").getAttribute("open")).not.toBeNull();
            expect(await page.isVisible("#shellRow")).toBe(false);
            expect(await page.isVisible("#ammoReserveRow")).toBe(false);
            // A rail gun has no shell, but loads metal.
            await addModule(page, "railGun");
            expect(await page.isVisible("#shellRow")).toBe(false);
            expect(await page.isVisible("#ammoReserveRow")).toBe(true);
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
});
