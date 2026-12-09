import { describe, expect, it } from "vitest";
import { Rng, serialiseFleet, shipFleet } from "../sim/index.js";
import { CORVETTE, GUNSHIP } from "../scenarios/blueprints.js";
import { DEFAULT_SKIRMISH_SETTINGS } from "../scenarios/skirmish.js";
import { jobHandler, searchLoop, searchPool, type JobMessage, type JobPort, type SearchInput } from "../host/answer.js";

/** A Gunship to beat, a Corvette to answer it, and a search small enough to fight a few generations of. */
const INPUT: SearchInput = {
    player: serialiseFleet(shipFleet(GUNSHIP)),
    enemy: serialiseFleet(shipFleet(CORVETTE)),
    won: 7,
    seed: 5,
    settings: { ...DEFAULT_SKIRMISH_SETTINGS, mutants: 3, seeds: 2, duration: 30 },
    budget: { metal: 1e9, fuel: 1e9, build: 1e9 },
    cards: [],
};
const GENERATIONS = 3;

type Report = { generation: number; fought?: unknown; leading: boolean; partial?: boolean; best: unknown; found: unknown; wins: number };

/** A generation done: not a leader shown, nor how far one has come, which go by the clock. */
const done = (r: Report): boolean => !r.leading && r.partial !== true;

/** Its `fought` is how far the next has come when it is seen, which goes by the clock too. */
const settled = (reports: Report[]): Report[] => reports.map(({ fought: _, ...rest }) => rest as Report);

/** The generations a search reports, fought here a slice at a time. */
function serial(): Report[] {
    const reports: Report[] = [];
    const step = searchLoop(INPUT, (wire) => reports.push(wire));
    while (reports.filter(done).length < GENERATIONS && step());
    return settled(reports.filter(done).slice(0, GENERATIONS));
}

/** The same, dealt out to `workers` stand-in job workers whose results come back in a shuffled order. */
function pooled(workers: number, order: number): Report[] {
    const reports: Report[] = [];
    const pending: { port: JobPort; message: JobMessage }[] = [];
    const handlers = new Map<JobPort, ReturnType<typeof jobHandler>>();
    const ports: JobPort[] = [];
    for (let i = 0; i < workers; i++) {
        const port: JobPort = {
            onmessage: null,
            postMessage(message) {
                if ("setup" in message) handlers.get(port)!(message);
                else pending.push({ port, message });
            },
        };
        handlers.set(port, jobHandler());
        ports.push(port);
    }
    searchPool(
        INPUT,
        (wire) => {
            if ("failed" in wire) throw new Error(wire.failed);
            reports.push(wire);
        },
        ports,
    );
    const rng = new Rng(order);
    while (pending.length > 0 && reports.filter(done).length < GENERATIONS) {
        const { port, message } = pending.splice(rng.nextInt(pending.length), 1)[0]!;
        port.onmessage!({ data: handlers.get(port)!(message)! });
    }
    return settled(reports.filter(done).slice(0, GENERATIONS));
}

describe("the enemy's search dealt out to job workers", { timeout: 300_000 }, () => {
    it("comes out the same as fought in one, whatever order the results come back in", () => {
        const one = serial();
        // Several generations, or an answer before them.
        expect(one.length === GENERATIONS || one.at(-1)!.found !== null).toBe(true);
        for (const [workers, order] of [
            [1, 1],
            [3, 2],
            [7, 3],
        ] as const) {
            expect(JSON.stringify(pooled(workers, order))).toBe(JSON.stringify(one));
        }
    });
});

describe("a job that throws", () => {
    it("stops the search and says why, rather than leaving it waiting for the piece", () => {
        const posted: unknown[] = [];
        const port: JobPort = {
            onmessage: null,
            postMessage(message) {
                // The first job sent fails, as a job worker reports a throw.
                if ("job" in message) port.onmessage!({ data: { failed: "TypeError: boom" } });
            },
        };
        searchPool(INPUT, (wire) => posted.push(wire), [port]);
        expect(posted).toContainEqual({ failed: "TypeError: boom" });
        expect(posted.filter((wire) => typeof wire === "object" && wire !== null && "failed" in wire)).toHaveLength(1);
    });
});
