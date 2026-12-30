import { describe, expect, it } from "vitest";
import { CORVETTE, DINKY } from "../scenarios/blueprints.js";
import { BLUEPRINT_FORMAT_VERSION, type Fleet } from "../sim/index.js";
import { Run, runEvolution, type RunRecord } from "../evolution/run.js";
import { Coevolution, runCoevolution } from "../evolution/coevolution.js";
import { decodeExact, encodeExact } from "../evolution/exactJson.js";

const settings = { seed: 5, population: 4, winners: 2, group: 2, minMatches: 1, generations: 3, match: { duration: 15 } };

/** A record as a file gives it back. */
const throughFile = (record: RunRecord): RunRecord => JSON.parse(JSON.stringify(record)) as RunRecord;

/** The generations of a record, as written. */
const written = (record: RunRecord): string => JSON.stringify(record.generations);

describe("a resumed run", { timeout: 120_000 }, () => {
    it("carries on to the same run as one that never stopped", () => {
        const whole = runEvolution([CORVETTE, DINKY], settings);
        // Stopped part way through its second generation.
        const first = new Run([CORVETTE, DINKY], settings);
        while (first.record().generations.length < 1) first.advance(500);
        first.advance(500);
        const resumed = Run.resume(throughFile(first.record())).finish();
        expect(written(resumed)).toEqual(written(whole));
    });

    it("runs on past where it was set to stop, if asked, as one set to go on longer would", () => {
        const whole = runEvolution([CORVETTE], { ...settings, generations: 2 });
        const short = runEvolution([CORVETTE], { ...settings, generations: 1 });
        const longer = Run.resume(throughFile(short), 2).finish();
        expect(longer.config.generations).toBe(2);
        expect(written(longer)).toEqual(written(whole));
        // Nothing more to fight, finished as it was.
        expect(written(Run.resume(throughFile(short)).finish())).toEqual(written(short));
    });

    it("carries on from the file as it is written at the end of each generation", () => {
        const whole = runEvolution([CORVETTE, DINKY], settings);
        // What `pnpm evolve` writes as the first generation closes, and nothing after: as if killed then.
        let onDisk: RunRecord | null = null;
        const first: Run = new Run([CORVETTE, DINKY], settings, () => {
            onDisk ??= throughFile(first.record());
        });
        while (onDisk === null) first.advance(500);
        const resumed = Run.resume(onDisk).finish();
        expect(resumed.generations.map((g) => g.index)).toEqual([0, 1, 2]);
        expect(written(resumed)).toEqual(written(whole));
    });

    it("reads the claws of one written before they had arms", () => {
        const record = throughFile(runEvolution([DINKY], { ...settings, generations: 1 }));
        const resume = record.resume as { format?: number; individuals: { entrant: Fleet }[] };
        expect(resume.format).toBe(BLUEPRINT_FORMAT_VERSION);
        const old = { kind: "claw", x: 2.5, y: 0, angle: 0, length: 2, width: 2, id: 900 } as const;
        const designOf = (entrant: unknown): { modules: { id?: number }[] } =>
            Object.values((entrant as Fleet).designs)[0] as unknown as { modules: { id?: number }[] };
        const claw = (): unknown => {
            const run = Run.resume(throughFile(record), 2);
            return designOf(run.living.individuals[0]!.entrant).modules.find((m) => m.id === 900);
        };
        designOf(resume.individuals[0]!.entrant).modules.push({ ...old });
        // One that says it is current is left as it is.
        expect(claw()).toMatchObject(old);
        delete resume.format;
        expect(claw()).toMatchObject({ length: 1, reach: 1 });
    });

    it("refuses a run with nothing to carry on from", () => {
        const { resume: _resume, ...old } = runEvolution([CORVETTE], { ...settings, generations: 1 });
        expect(() => Run.resume(old)).toThrow(/pnpm evolve/);
    });
});

describe("exact JSON", () => {
    it("brings back infinities and minus zero", () => {
        const value = { a: Infinity, b: -Infinity, c: -0, d: [1.5, -0], e: "x" };
        const back = decodeExact(JSON.parse(JSON.stringify(encodeExact(value)))) as typeof value;
        expect(back.a).toBe(Infinity);
        expect(back.b).toBe(-Infinity);
        expect(Object.is(back.c, -0)).toBe(true);
        expect(Object.is(back.d[1], -0)).toBe(true);
        expect(back.e).toBe("x");
    });
});

describe("a resumed co-evolution run", { timeout: 120_000 }, () => {
    const co = { hall: 2, phaseCap: 2 };
    const config = { ...settings, generations: 5 };

    it("carries on to the same run as one that never stopped", () => {
        const whole = runCoevolution([DINKY], [CORVETTE], config, co);
        for (const stopAt of [1, 3]) {
            const first = new Coevolution([DINKY], [CORVETTE], config, co);
            while (first.record().generations.length + (first.record().rival?.generations.length ?? 0) < stopAt) first.advance(500);
            first.advance(300);
            const resumed = Coevolution.resume(throughFile(first.record())).finish();
            expect(written(resumed)).toEqual(written(whole));
            expect(JSON.stringify(resumed.rival?.generations)).toEqual(JSON.stringify(whole.rival?.generations));
            expect(resumed.resume).toBeUndefined();
        }
    });

    it("carries on from the file as it is written when a generation closes", () => {
        const whole = runCoevolution([DINKY], [CORVETTE], config, co);
        let onDisk: RunRecord | null = null;
        let closed = 0;
        const first: Coevolution = new Coevolution([DINKY], [CORVETTE], config, co, () => {
            if (++closed === 2) onDisk = throughFile(first.record());
        });
        while (onDisk === null) first.advance(500);
        const resumed = Coevolution.resume(onDisk).finish();
        expect(written(resumed)).toEqual(written(whole));
        expect(JSON.stringify(resumed.rival?.generations)).toEqual(JSON.stringify(whole.rival?.generations));
    });
});
