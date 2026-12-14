import { expect, test } from "vitest";
import type { YardstickPoint } from "~/evolution/yardstick";
import type { IndividualRecord } from "~/evolution/run";
import { championName, fieldsText, savedText, scoreSeries, type AnyRun } from "./runView";

/** A run of one generation scored as though nothing happened in any match: nobody hurt, nobody moved. */
function untouched(weights: Record<string, number> = {}): AnyRun {
    const mean = { survival: 1, functional: 1, damage: 0, disabling: 0, race: 0 };
    const total = (weights["survival"] ?? 1) + (weights["functional"] ?? 1);
    return {
        config: { match: { weights } },
        generations: [{ bestFitness: total, meanFitness: total, mean }],
    } as unknown as AnyRun;
}

const point = (mean: number): YardstickPoint =>
    ({ generation: 0, mean, best: mean, against: 0, wins: 0, individuals: 1 }) as YardstickPoint;

test("every score line is 0 where nothing happened", () => {
    for (const series of scoreSeries(untouched(), [point(2)])) expect(series.values[0], series.name).toBe(0);
});

test("the totals are offset by the run's own weights", () => {
    const run = untouched({ survival: 2, functional: 0.5 });
    for (const series of scoreSeries(run, [point(2.5)])) expect(series.values[0], series.name).toBe(0);
});

test("what was lost reads as a positive amount, drawn down from 0", () => {
    const run = untouched();
    (run.generations[0] as unknown as { mean: { survival: number } }).mean.survival = 0.25;
    const hull = scoreSeries(run, undefined).find((series) => series.name === "hull lost")!;
    expect(hull.values[0]).toBe(0.75);
    expect(hull.downwards).toBe(true);
});

test("saving says whether each champion comes back as a design or a fleet", () => {
    expect(savedText([{ name: "Corvette g2", fleet: true, route: "/fleet?open=Corvette%20g2" }])).toBe(
        'Saved to the Library as a fleet, "Corvette g2".',
    );
    expect(savedText([{ name: "Dinky g4", fleet: false, route: "/ship?open=x" }])).toBe('Saved to the Library as a design, "Dinky g4".');
    expect(
        savedText([
            { name: "Dinky A g3", fleet: false, route: "/ship?open=a" },
            { name: "Corvette B g3", fleet: true, route: "/fleet?open=b" },
        ]),
    ).toBe('Saved to the Library: "Dinky A g3", a design, and "Corvette B g3", a fleet.');
});

test("a champion that fought as a ship is said to be one", () => {
    expect(fieldsText({ blueprint: {} } as unknown as IndividualRecord)).toBe("one ship");
});

test("a champion is saved under a name nothing else has, keeping its generation", () => {
    expect(championName("Dinky g4", ["Dinky", "Corvette"])).toBe("Dinky g4");
    expect(championName("Dinky g4", ["Dinky g4"])).toBe("Dinky g4 2");
    expect(championName("Dinky g4", ["Dinky g4", "Dinky g4 2"])).toBe("Dinky g4 3");
});
