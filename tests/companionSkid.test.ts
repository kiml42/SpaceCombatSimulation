import { beforeAll, describe, expect, it } from "vitest";
import { cloneBattle } from "../scenarios/clone.js";
import { leap, LEAPING } from "../scenarios/leap.js";
import type { Battle } from "../scenarios/types.js";
import { COMPANION_LEGS, Foot, HAND, LEG_LOWER, LEG_UPPER, legPlace, MARK_SHOWS, MARK_VIEW_STRIDE } from "../sim/companionBody.js";
import { capture, Snapshot, type ShipView } from "../sim/index.js";
import { legOf } from "../render/companion.js";
import { companionsOf, scrapesOf } from "../render/companionPoses.js";

const leaper = (run: Battle) => run.ships.leapers[0]!;
const body = (run: Battle) => leaper(run).robot.body!;
const see = (run: Battle): ShipView => capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells).ships[LEAPING]!;

function until(run: Battle, seconds: number, done: () => boolean): void {
    for (let i = 0; i < seconds * 60 && !done(); i++) run.step();
    expect(done()).toBe(true);
}

/** One skid from `run`, just come to the wreck: what each foot did, how far it slid over the hull and how long it took. */
function skid(run: Battle): { did: string; slid: number; took: number } {
    const { bodies } = run.world;
    let took = 0;
    let was = [...body(run).doing];
    let did = "";
    let slid = 0;
    until(run, 10, () => {
        took += run.world.dt;
        const l = leaper(run);
        const b = body(run).frame;
        slid += Math.hypot(l.vx - bodies.vx[b]!, l.vy - bodies.vy[b]!) * run.world.dt;
        body(run).doing.forEach((d, k) => {
            if (d === was[k]) return;
            did += `${k}${d}`;
        });
        was = [...body(run).doing];
        return l.over < 0;
    });
    return { did, slid, took };
}

describe("the companion skidding in to land", () => {
    const met: Battle[] = [];
    let skids: ReturnType<typeof skid>[];
    beforeAll(() => {
        for (let seed = 1; seed <= 10; seed++) {
            const run = leap(seed);
            until(run, 90, () => run.ships.leapers.length > 0 && leaper(run).over >= 0);
            met.push(cloneBattle(run));
        }
        skids = met.map((run) => skid(cloneBattle(run)));
    });

    it("always stops, having slid on over what it came to", () => {
        for (const { slid, took } of skids) {
            expect(slid).toBeGreaterThan(1);
            expect(took).toBeLessThan(8);
        }
    });

    it("does it differently each time: feet glance off, scrape and hold", () => {
        expect(new Set(skids.map((s) => s.did)).size).toBe(skids.length);
        const all = skids.map((s) => s.did).join(" ");
        for (const what of [Foot.Glancing, Foot.Scraping, Foot.Gripping]) expect(all).toContain(String(what));
    });

    it("has holds torn loose with hull to spare, as on its own ship, and stops all the same", () => {
        const home = [1, 2, 3, 4].map((seed) => {
            const run = leap(seed);
            until(run, 180, () => run.ships.leapers[0]?.over === LEAPING);
            const at = body(run);
            let was = [...at.doing];
            let tore = 0;
            until(run, 8, () => {
                at.doing.forEach((d, k) => (tore += was[k] === Foot.Gripping && d === Foot.Up ? 1 : 0));
                was = [...at.doing];
                return run.ships.leapers.length === 0;
            });
            return tore;
        });
        expect(home.some((tore) => tore > 0)).toBe(true);
    });

    it("does the same from the same battle", () => {
        expect(skid(cloneBattle(met[0]!))).toEqual(skids[0]);
    });

    it("drags its feet along on legs that reach them", () => {
        const run = cloneBattle(met[0]!);
        const leg = new Float64Array(9);
        until(run, 10, () => {
            run.step();
            const { doing } = body(run);
            companionsOf(see(run), (pose) => {
                for (let k = 0; k < COMPANION_LEGS; k++) {
                    if (doing[k] !== Foot.Scraping && doing[k] !== Foot.Gripping) continue;
                    legOf(pose, k, leg);
                    const reach = Math.hypot(pose.feet[3 * k]! - leg[0]!, pose.feet[3 * k + 1]! - leg[1]!);
                    // A little past while the hull drags at it, which its next step takes up.
                    expect(reach).toBeLessThan((LEG_UPPER + LEG_LOWER) * (legPlace(k) === 0 ? HAND : 1) + 0.05);
                }
            });
            return leaper(run).over < 0;
        });
    });

    it("comes to rest where it stopped, back aboard its own ship too", () => {
        const run = leap();
        const mine = () => (run.ships.robots.on(run.world.bodies.indexOf(run.ships.body(LEAPING))) ?? []).find((r) => r.companion);
        until(run, 180, () => run.ships.leapers[0]?.over === LEAPING);
        const at = body(run);
        until(run, 10, () => run.ships.leapers.length === 0);
        const { x, y } = at;
        run.step();
        expect(mine()!.body).toBe(at);
        expect(Math.hypot(at.x - x, at.y - y)).toBeLessThan(0.05);
    });

    it("leaves scrapes that fade, and gets its feet under it", () => {
        const run = cloneBattle(met[0]!);
        until(run, 10, () => leaper(run).over < 0);
        const ship = see(run);
        expect(ship.companionMarks!.length).toBeGreaterThan(5 * MARK_VIEW_STRIDE);
        let shown = 0;
        scrapesOf(ship, ({ age, x1, y1 }) => {
            expect(age).toBeLessThanOrEqual(MARK_SHOWS);
            expect(Math.hypot(x1 - leaper(run).x, y1 - leaper(run).y)).toBeLessThan(15);
            shown++;
        });
        expect(shown * MARK_VIEW_STRIDE).toBe(ship.companionMarks!.length);
        until(run, 5, () => body(run).recovering === 0);
        for (let i = 0; i < 60; i++) run.step();
        expect(body(run).doing.some((d) => d >= Foot.Scraping)).toBe(false);
        for (let i = 0; i < 60 * MARK_SHOWS; i++) run.step();
        expect(see(run).companionMarks).toHaveLength(0);
    });
});
