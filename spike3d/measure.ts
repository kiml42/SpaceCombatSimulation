import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { Battle3, DEFAULT_SETTINGS, type Settings } from "./battle3.js";
import { drawUp, SCENES, type SideShips } from "./scenes3.js";

/**
 * SPIKE: what 3D does to a battle, against the same battles held to a plane.
 *
 *     pnpm exec tsx spike3d/measure.ts [seeds] [scenes|ranges]
 *     pnpm exec tsx spike3d/measure.ts time
 *
 * Prints Markdown. Each row of a table is a process of its own, one a core.
 */

/** Seconds before a battle is given up as undecided. */
const LIMIT = 480;

interface Way {
    readonly name: string;
    readonly over: Partial<Settings>;
}
const WAYS: readonly Way[] = [
    { name: "Plane, as the game", over: { plane: true } },
    { name: "Plane, shots stray up and down", over: { plane: true, flatShots: false } },
    { name: "3D, no dodging", over: { dodge: false } },
    { name: "3D, push up as sideways", over: { likeSideways: true } },
    { name: "3D, full push up", over: {} },
    { name: "3D, full, shells always burst", over: { alwaysBurst: true } },
    { name: "Plane, as the game, no dodging", over: { plane: true, dodge: false } },
    { name: "Plane, shots stray, no dodging", over: { plane: true, flatShots: false, dodge: false } },
];

type Sides = readonly [readonly SideShips[], readonly SideShips[]];
const one = (ship: string, count: number, hold: number): SideShips[] => [{ ship, count, hold }];
/** The far side against the near one: how much of its reach each holds at. */
const [FAR, NEAR] = [1, 0.3];
const RANGES: readonly { readonly name: string; readonly sides: Sides; readonly apart: number }[] = [
    { name: "Gunship", sides: [one("Gunship", 1, FAR), one("Gunship", 1, NEAR)], apart: 4500 },
    { name: "Corvette", sides: [one("Corvette", 1, FAR), one("Corvette", 1, NEAR)], apart: 3000 },
    { name: "Rail Corvette", sides: [one("Rail Corvette", 1, FAR), one("Rail Corvette", 1, NEAR)], apart: 4500 },
    { name: "Fractal", sides: [one("Fractal", 1, FAR), one("Fractal", 1, NEAR)], apart: 3500 },
    { name: "TIE Fighter ×3", sides: [one("TIE Fighter", 3, FAR), one("TIE Fighter", 3, NEAR)], apart: 3500 },
    { name: "Gunship far, 4 Corvettes near", sides: [one("Gunship", 1, FAR), one("Corvette", 4, NEAR)], apart: 4500 },
    { name: "2 Rail Corvettes far, 5 Corvettes near", sides: [one("Rail Corvette", 2, FAR), one("Corvette", 5, NEAR)], apart: 4500 },
];

const BINS = [500, 1000, 2000, 3000, Infinity];

function run(sides: Sides, apart: number, way: Way, seed: number): Battle3 {
    const settings: Settings = { ...DEFAULT_SETTINGS, ...way.over, seed };
    const battle = new Battle3(drawUp(sides, apart, seed), settings);
    while (battle.winner === null && battle.time < LIMIT) battle.step();
    return battle;
}

const mean = (of: readonly number[]): number => (of.length === 0 ? NaN : of.reduce((a, b) => a + b, 0) / of.length);
const say = (value: number, places = 0): string => (Number.isFinite(value) ? value.toFixed(places) : "–");

function sceneRow(scene: number, way: Way, seeds: number): string {
    const { sides, apart } = SCENES[scene]!;
    const hits = BINS.map(() => 0);
    const shots = BINS.map(() => 0);
    const [times, ranges, ends]: [number[], number[], number[]] = [[], [], []];
    let [over, held, astray, bumps, friendly] = [0, 0, 0, 0, 0];
    for (let seed = 1; seed <= seeds; seed++) {
        const battle = run(sides, apart, way, seed);
        const { tally } = battle;
        for (const shot of tally.shots) {
            const bin = BINS.findIndex((edge) => shot.range < edge);
            shots[bin]!++;
            if (shot.met === "enemy") hits[bin]!++;
            if (shot.met === "friend") astray++;
        }
        if (battle.winner !== null) over++;
        times.push(battle.time);
        const damage = tally.damage[0]! + tally.damage[1]!;
        if (damage > 0) ranges.push((tally.damageRange[0]! + tally.damageRange[1]!) / damage);
        for (const loss of tally.losses) if (loss.range > 0) ends.push(loss.range);
        held += tally.held[0]! + tally.held[1]!;
        bumps += tally.bumps;
        friendly += tally.friendlyBumps;
    }
    const all = shots.reduce((a, b) => a + b, 0);
    const cells = BINS.map((_, k) => (shots[k]! >= 50 ? `${say((100 * hits[k]!) / shots[k]!)}%` : "–"));
    return [
        way.name,
        `${say((100 * hits.reduce((a, b) => a + b, 0)) / all)}%`,
        ...cells,
        say(mean(ranges)),
        say(mean(ends)),
        say(mean(times)),
        `${over} of ${seeds}`,
        say((1000 * held) / (all + held), 1),
        say((1000 * astray) / all, 1),
        `${say(bumps / seeds, 2)} (${say(friendly / seeds, 2)})`,
    ].join(" | ");
}

function rangeRow(at: number, way: Way, seeds: number): string {
    const { sides, apart } = RANGES[at]!;
    let [far, near, neither] = [0, 0, 0];
    const share: number[] = [];
    const times: number[] = [];
    for (let seed = 1; seed <= seeds; seed++) {
        // Each way round, so neither side has the better end.
        const swapped = seed % 2 === 0;
        const battle = run(swapped ? [sides[1], sides[0]] : sides, apart, way, seed);
        const mine = swapped ? 1 : 0;
        if (battle.winner === mine) far++;
        else if (battle.winner === 1 - mine) near++;
        else neither++;
        const { damage } = battle.tally;
        if (damage[0]! + damage[1]! > 0) share.push(damage[mine]! / (damage[0]! + damage[1]!));
        times.push(battle.time);
    }
    return [way.name, `${far}–${near}`, `${neither}`, `${say(100 * mean(share))}%`, say(mean(times))].join(" | ");
}

const [, , first, second, third] = process.argv;
if (first === "row") {
    const [table, at, way] = second!.split(",");
    const seeds = Number(third);
    console.log(table === "scenes" ? sceneRow(Number(at), WAYS[Number(way)]!, seeds) : rangeRow(Number(at), WAYS[Number(way)]!, seeds));
} else if (first === "time") {
    // One at a time, over the first minute, after a run to warm up.
    for (const { name, sides, apart } of SCENES) {
        const took = [WAYS[0]!, WAYS[4]!].map((way) => {
            let ms = 0;
            for (const seed of [0, 1, 2, 3]) {
                const battle = new Battle3(drawUp(sides, apart, seed), { ...DEFAULT_SETTINGS, ...way.over, seed });
                const began = performance.now();
                for (let k = 0; k < 3600; k++) battle.step();
                if (seed > 0) ms += (performance.now() - began) / 3600 / 3;
            }
            return `${way.name} ${ms.toFixed(3)} ms`;
        });
        console.log(`${name}: ${took.join(", ")}`);
    }
} else {
    const seeds = Number(first ?? 12);
    const tables = [second ?? "scenes", ...(second === undefined ? ["ranges"] : [])];
    const jobs = tables.flatMap((table) =>
        (table === "scenes" ? SCENES : RANGES).flatMap((_, at) => WAYS.map((_way, way) => ({ key: `${table},${at},${way}`, out: "" }))),
    );
    // The long ones first, so no core is left with one at the end.
    const waiting = [...jobs].reverse();
    const worker = async (): Promise<void> => {
        for (let job = waiting.pop(); job !== undefined; job = waiting.pop()) {
            const mine = job;
            await new Promise<void>((done) => {
                const child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(import.meta.url), "row", mine.key, String(seeds)], {
                    stdio: ["ignore", "pipe", "inherit"],
                });
                child.stdout.on("data", (data: Buffer) => (mine.out += data.toString()));
                child.on("close", () => done());
            });
        }
    };
    await Promise.all(Array.from({ length: availableParallelism() }, worker));
    for (const table of tables) {
        (table === "scenes" ? SCENES : RANGES).forEach(({ name }, at) => {
            console.log(`\n**${name}**\n`);
            if (table === "scenes") {
                console.log(
                    "| | Hit | <0.5 km | 0.5–1 | 1–2 | 2–3 | >3 | Damage from, m | Knocked out from, m | Lasts, s | Finished | Held /1000 | Hit a friend /1000 | Bumps (own side) |",
                );
                console.log(`|${" --- |".repeat(14)}`);
            } else {
                console.log("| | Far–near wins | Undecided | Far side's share of damage | Lasts, s |");
                console.log(`|${" --- |".repeat(5)}`);
            }
            for (const job of jobs) if (job.key.startsWith(`${table},${at},`)) console.log(`| ${job.out.trim()} |`);
        });
    }
}
