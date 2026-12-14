import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Locator, type Page } from "playwright";

/**
 * Launch Chromium, preferring the one Playwright installed for itself.
 *
 * The fallback exists because a machine may already carry a Chromium that
 * Playwright did not put there — a preinstalled one in a container image, say —
 * whose build number will not match what this version of Playwright expects.
 * Rather than fail, look for any Chromium under `PLAYWRIGHT_BROWSERS_PATH` and
 * use it: these tests drive the DOM and read pixels, neither of which is
 * sensitive to the exact build.
 *
 * If neither is available the error says how to fix it, because a browser test
 * that skips itself when it cannot find a browser is a test that silently
 * stops running.
 */
export async function launchChromium(): Promise<Browser> {
    return quietHelp(await launchAny());
}

/** Help seen once already on every page, so a first visit's dialog stands over nothing a test clicks. */
const SEEN_HELP = [
    "scs2d.help.welcome",
    "scs2d.help.ship",
    "scs2d.help.fleetMore",
    "scs2d.help.shipReach",
    "scs2d.help.skirmishLoss",
    "scs2d.help.skirmishWin",
    "scs2d.help.skirmishCard",
    "scs2d.help.skirmishRound",
] as const;

/**
 * Every page the browser opens has the main menu's welcome and the ship
 * editor's help marked seen as it first loads, and is loaded again if either,
 * or the ship tutorial, had already opened. Marked once rather than by an init
 * script on every load, which left tests that reload the editor timing out; a
 * test of the help takes the key away itself.
 */
function quietHelp(browser: Browser): Browser {
    const newPage = browser.newPage.bind(browser);
    browser.newPage = async (options) => {
        const page = await newPage(options);
        const goto = page.goto.bind(page);
        let marked = false;
        page.goto = async (url, gotoOptions) => {
            const response = await goto(url, gotoOptions);
            if (marked) return response;
            marked = true;
            const opened = await page.evaluate((keys) => {
                try {
                    for (const key of keys) if (localStorage.getItem(key) === null) localStorage.setItem(key, "seen");
                } catch {
                    // Storage refused: nothing to keep.
                }
                return document.querySelector("#welcomeHelp[open], #shipHelp[open], #shipTour") !== null;
            }, SEEN_HELP);
            return opened ? page.reload(gotoOptions) : response;
        };
        return page;
    };
    return browser;
}

async function launchAny(): Promise<Browser> {
    try {
        return await chromium.launch();
    } catch (bundled) {
        const found = findInstalledChromium();
        if (found === null) {
            throw new Error(
                `no Chromium available — run \`pnpm exec playwright install chromium\`.\n` +
                    `Playwright's own launch failed with: ${(bundled as Error).message}`,
                { cause: bundled },
            );
        }
        return await chromium.launch({ executablePath: found });
    }
}

/** A Chromium under `PLAYWRIGHT_BROWSERS_PATH` that Playwright did not install for itself, or null. */
export function findInstalledChromium(): string | null {
    const root = process.env["PLAYWRIGHT_BROWSERS_PATH"];
    if (root === undefined || !existsSync(root)) return null;

    for (const entry of readdirSync(root)) {
        if (!entry.startsWith("chromium-")) continue;
        for (const folder of ["chrome-linux64", "chrome-linux"]) {
            const candidate = join(root, entry, folder, "chrome");
            if (existsSync(candidate)) return candidate;
        }
    }
    return null;
}

/** A picture's pixels, RGBA, a row at a time from the top. */
export interface Pixels {
    readonly data: Uint8Array;
    readonly width: number;
    readonly height: number;
}

/**
 * What `target` shows on screen, as pixels: a screenshot, so what Pixi draws
 * under a canvas is in it with whatever is drawn over it, which reading a
 * canvas's own context would miss. With `canvasesOnly`, without the page's
 * other elements, such as a table laid over a view.
 */
export async function shownPixels(target: Locator, canvasesOnly = false): Promise<Pixels> {
    const png = (await target.screenshot(canvasesOnly ? { style: CANVASES_ONLY } : {})).toString("base64");
    const decoded = await target.page().evaluate(async (from) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${from}`)).blob());
        const canvas = new OffscreenCanvas(image.width, image.height);
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        const { data } = ctx.getImageData(0, 0, image.width, image.height);
        let text = "";
        for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode(...data.subarray(i, i + 0x8000));
        return { rgba: btoa(text), width: image.width, height: image.height };
    }, png);
    return { data: new Uint8Array(Buffer.from(decoded.rgba, "base64")), width: decoded.width, height: decoded.height };
}

const CANVASES_ONLY = "*:not(canvas) { visibility: hidden !important; } canvas { visibility: visible !important; }";

/** Whether a console message is the GPU driver's own note, as drawing WebGL in software gives, rather than the page's. */
export function driverNote(text: string): boolean {
    return text.includes("GL Driver Message") || text.includes("GPU stall");
}

/**
 * Run `body` with the page's `#view` taken out, for a test that never looks at it.
 *
 * A battle, or a ship editor with something selected, draws every frame, and
 * in software WebGL that holds up every step. Out of the layout, the view's
 * canvases shrink to nothing and cost nothing. Hiding them is not enough: they
 * are still drawn, unseen and so unthrottled, and the backlog stalls whatever
 * next waits on the GPU.
 *
 * The camera frames that empty view meanwhile, so the editor sizes a module
 * added for it: not for a test that minds a new module's size. F frames the
 * view again after, in either.
 */
export async function withoutView<T>(page: Page, body: () => Promise<T>): Promise<T> {
    await page.evaluate(() => {
        const style = document.createElement("style");
        style.id = "withoutView";
        style.textContent = "#view { display: none }";
        document.head.append(style);
    });
    try {
        return await body();
    } finally {
        await page.evaluate(() => {
            document.getElementById("withoutView")?.remove();
            (document.activeElement as HTMLElement | null)?.blur();
        });
        await page.keyboard.press("f");
    }
}

/** Click what launches a ship or fleet, saying Launch anyway if it is asked about warnings. */
export async function launchThrough(page: Page, selector: string): Promise<void> {
    // By route alone: the ship editor rewrites its own query a moment after an edit, without going anywhere.
    const from = await page.evaluate(() => window.location.hash.split("?")[0]);
    await page.click(selector);
    // Either it has gone, or it is asking: the dialog opens a render after the click.
    await page
        .waitForFunction(
            (start) => window.location.hash.split("?")[0] !== start || document.querySelector("#launchDialog[open]") !== null,
            from,
            { timeout: 10_000 },
        )
        .catch(() => {
            throw new Error(`${selector} neither left ${from} nor asked about warnings`);
        });
    const anyway = page.locator("#launchAnyway");
    const asked = await anyway.isVisible();
    if (asked) await anyway.click();
    await page
        .waitForFunction((start) => window.location.hash.split("?")[0] !== start, from, { timeout: 10_000 })
        .catch(async () => {
            const [hash, dialog] = await page.evaluate(() => [
                window.location.hash,
                document.querySelector("#launchDialog")?.outerHTML.slice(0, 2000) ?? "no dialog",
            ]);
            throw new Error(`${selector} did not leave ${from}${asked ? " after Launch anyway" : ""}: at ${hash}, ${dialog}`);
        });
}
