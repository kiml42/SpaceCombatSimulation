import { beforeAll, describe, expect, it } from "vitest";
import { cloneBattle } from "../scenarios/clone.js";
import { leap, LEAPING, LEAPT_TO } from "../scenarios/leap.js";
import type { Battle } from "../scenarios/types.js";
import { COMPANION_LEGS, Foot, footRest, HAND, LEG_LOWER, LEG_UPPER, legPlace, MARK_SHOWS, REST } from "../sim/companionBody.js";
import { capture, DAMAGE_ENERGY_PER_KG, SCAR_SCRATCH, SCAR_VIEW_STRIDE, Snapshot, type ShipDesign, type ShipView } from "../sim/index.js";
import { blockIn } from "../sim/modules.js";
import { RobotMode, type Robot } from "../sim/robots.js";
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

/** Each scratch on body `b`, as a view has it. */
function scratches(run: Battle, b: number): number[][] {
    const all: number[] = [];
    run.ships.damage.scars.view(b, all);
    const out: number[][] = [];
    for (let k = 0; k < all.length; k += SCAR_VIEW_STRIDE) if (all[k + 2] === SCAR_SCRATCH) out.push(all.slice(k, k + SCAR_VIEW_STRIDE));
    return out;
}

/** How far a point is from the nearest block, m. */
function gapToBlocks(design: ShipDesign, x: number, y: number): number {
    return Math.min(
        ...design.modules.map((m) => {
            const { along, length } = blockIn(m.spec);
            const [c, s] = [Math.cos(m.angle), Math.sin(m.angle)];
            const [u, v] = [(x - m.x) * c + (y - m.y) * s - along, (y - m.y) * c - (x - m.x) * s];
            return Math.hypot(Math.max(0, Math.abs(u) - length / 2), Math.max(0, Math.abs(v) - m.spec.width / 2));
        }),
    );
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

    it("holds a foot with no hull in reach out towards it, rather than waving it about", () => {
        let still = 0;
        let moving = 0;
        for (const from of met) {
            const run = cloneBattle(from);
            const was: (number[] | null)[] = Array.from({ length: COMPANION_LEGS }, () => null);
            until(run, 10, () => {
                const at = body(run);
                const [c, s] = [Math.cos(at.heading), Math.sin(at.heading)];
                for (let k = 0; k < COMPANION_LEGS; k++) {
                    const [x, y, z] = [at.feet[3 * k]!, at.feet[3 * k + 1]!, at.feet[3 * k + 2]!];
                    const air = at.doing[k] === Foot.Up && gapToBlocks(at.design!, x, y) > 0.1;
                    const now = air ? [(x - at.x) * c + (y - at.y) * s, (y - at.y) * c - (x - at.x) * s, z] : null;
                    const then = was[k]!;
                    if (now !== null && then !== null) {
                        if (Math.hypot(...now.map((v, j) => v - then[j]!)) < 1.5 * run.world.dt) still++;
                        else moving++;
                    }
                    was[k] = now;
                }
                run.step();
                return leaper(run).over < 0;
            });
        }
        // What moving there is follows the hull as it goes by.
        expect(still).toBeGreaterThan(1.5 * moving);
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

    it("only slows down as it skids, then stands over what has hold until every foot is down and it has got over it", () => {
        for (const seed of [1, 3, 6, 7]) {
            const run = leap(seed);
            const { bodies } = run.world;
            const home = (): number => bodies.indexOf(run.ships.body(LEAPING));
            const mine = (): Robot | undefined => (run.ships.robots.on(home()) ?? []).find((r) => r.companion);
            until(run, 180, () => run.ships.leapers[0]?.over === LEAPING);
            let was = Infinity;
            until(run, 10, () => {
                const l = run.ships.leapers[0];
                if (l === undefined) return true;
                const b = home();
                const [x, y, w] = [l.x - bodies.x[b]!, l.y - bodies.y[b]!, bodies.angularVel[b]!];
                // Its turning too, as a hold may swing it one way as it slows it another.
                const speed = Math.hypot(l.vx - bodies.vx[b]! + w * y, l.vy - bodies.vy[b]! - w * x, 0.45 * (l.spin - w));
                // But for the hull turning under it.
                expect(speed).toBeLessThan(was + 0.05);
                was = speed;
                return false;
            });
            const at = mine()!.body!;
            run.step();
            const held = [...at.doing].map((_, k) => k).filter((k) => at.doing[k] === Foot.Gripping);
            expect(held.length).toBeGreaterThan(0);
            const feet = at.feet.slice();
            let down = 0;
            let still = 0;
            for (let i = 0; at.recovering > 0; i++) {
                expect(i).toBeLessThan(6 * 60);
                expect(mine()!.mode).not.toBe(RobotMode.Working);
                // What has hold keeps it.
                for (const k of held) for (const n of [3 * k, 3 * k + 1]) expect(at.feet[n]).toBe(feet[n]);
                down = at.doing.every((d) => d === Foot.Planted || d === Foot.Gripping || d === Foot.Up) ? down + 1 : 0;
                still = Math.max(still, down);
                run.step();
            }
            // Pulled back over the hull, the rest down about where they would be anywhere, if there is hull there.
            expect(gapToBlocks(at.design!, at.x, at.y)).toBe(0);
            for (let k = 0; k < COMPANION_LEGS; k++) {
                if (held.includes(k) || at.doing[k] !== Foot.Planted) continue;
                footRest(k, at.x, at.y, at.heading, 0);
                if (gapToBlocks(at.design!, REST.x, REST.y) > 0) continue;
                expect(Math.hypot(REST.x - at.feet[3 * k]!, REST.y - at.feet[3 * k + 1]!)).toBeLessThan(0.3);
            }
            // Every foot down for most of a second, before one without hold may step to keep up as it gets up.
            expect(still).toBeGreaterThan(45);
        }
    });

    it("mostly ends up facing back the way it came, its abdomen swung on round past what has hold", () => {
        let back = 0;
        let ahead = 0;
        for (let seed = 1; seed <= 32; seed++) {
            const run = leap(seed);
            const { bodies } = run.world;
            until(run, 90, () => run.ships.leapers.length > 0 && leaper(run).over >= 0);
            const b = bodies.indexOf(run.ships.body(LEAPT_TO));
            const l = leaper(run);
            const w = bodies.angularVel[b]!;
            const vx = l.vx - bodies.vx[b]! + w * (l.y - bodies.y[b]!);
            const vy = l.vy - bodies.vy[b]! - w * (l.x - bodies.x[b]!);
            const going = Math.atan2(vy, vx) - bodies.angle[b]!;
            until(run, 10, () => l.over < 0);
            const facing = Math.cos(body(run).heading - going);
            if (facing < -0.5) back++;
            else if (facing > 0.5) ahead++;
        }
        expect(back).toBeGreaterThan(16);
        expect(ahead).toBeLessThan(7);
    });

    it("scrapes sparks off the hull, and gets its feet under it", () => {
        const run = cloneBattle(met[0]!);
        let sparked = 0;
        until(run, 10, () => {
            scrapesOf(see(run), ({ age }) => {
                expect(age).toBeLessThanOrEqual(MARK_SHOWS);
                sparked++;
            });
            return leaper(run).over < 0;
        });
        expect(sparked).toBeGreaterThan(50);
        until(run, 5, () => body(run).recovering === 0);
        for (let i = 0; i < 60; i++) run.step();
        expect(body(run).doing.some((d) => d >= Foot.Scraping)).toBe(false);
        expect(see(run).companionMarks).toHaveLength(0);
    });

    it("scratches the hull it lands on, damaging it as much as shows, for good", () => {
        const run = cloneBattle(met[0]!);
        const wreck = run.world.bodies.indexOf(run.ships.body(LEAPT_TO));
        const hurt = (): number =>
            run.ships.hullDesign[wreck]!.modules.reduce((sum, _, m) => sum + (m === 0 ? 0 : run.ships.damage.absorbedAt(wreck, m)), 0);
        const before = hurt();
        until(run, 10, () => leaper(run).over < 0);
        const left = scratches(run, wreck);
        expect(left.length).toBeGreaterThan(5);
        const joules = left.reduce((sum, scratch) => sum + (scratch[0] === 0 ? 0 : scratch[9]!), 0);
        expect(joules).toBeGreaterThan(0);
        expect(hurt() - before).toBeCloseTo(joules, 6);
        // Far too little to matter to anything.
        for (const [m, , , , , , , , , energy] of left)
            expect(energy).toBeLessThan(0.01 * run.ships.hullDesign[wreck]!.modules[m!]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        for (let i = 0; i < 5 * 60; i++) run.step();
        expect(scratches(run, wreck).length).toBeGreaterThan(0);
    });

    it("scratches its own ship too, until it mends it", () => {
        const run = leap();
        until(run, 180, () => run.ships.leapers[0]?.over === LEAPING);
        until(run, 10, () => run.ships.leapers.length === 0);
        const home = (): number => run.world.bodies.indexOf(run.ships.body(LEAPING));
        expect(scratches(run, home()).length).toBeGreaterThan(0);
        until(run, 60, () => scratches(run, home()).length === 0);
    });

    it("holds on to blocks alone, never a bell or a claw's arms", () => {
        for (const start of met) {
            const run = cloneBattle(start);
            until(run, 10, () => {
                if (leaper(run).over < 0) return true;
                const at = body(run);
                const design = run.ships.hullDesign[at.frame]!;
                for (let k = 0; k < COMPANION_LEGS; k++) {
                    if (at.doing[k] !== Foot.Scraping && at.doing[k] !== Foot.Gripping) continue;
                    expect(gapToBlocks(design, at.feet[3 * k]!, at.feet[3 * k + 1]!)).toBeLessThan(0.05);
                }
                return false;
            });
        }
    });
});
