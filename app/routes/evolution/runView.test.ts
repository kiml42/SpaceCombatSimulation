import { expect, test } from "vitest";
import type { YardstickPoint } from "~/evolution/yardstick";
import type { IndividualRecord } from "~/evolution/run";
import { championName, fieldsText, savedText, scoreSeries, type AnyRun } from "./runView";

/** A run of one generation, its scores and the means of their parts as recorded. */
function recorded(): AnyRun {
    const mean = { survival: 0.5, functional: 0.45, damage: 0.8, disabling: 0.3, race: 0.1 };
    return {
        config: { match: { weights: { survival: 2 } } },
        generations: [{ bestFitness: 3.374, meanFitness: 2.6, mean }],
    } as unknown as AnyRun;
}

const point = (mean: number): YardstickPoint =>
    ({ generation: 0, mean, best: mean, against: 0, wins: 0, individuals: 1 }) as YardstickPoint;

test("the score chart plots each number as the combatants' table gives it", () => {
    const values = Object.fromEntries(scoreSeries(recorded(), [point(2.2)]).map((series) => [series.name, series.values[0]]));
    expect(values).toEqual({
        best: 3.374,
        mean: 2.6,
        "hull kept": 0.5,
        "function kept": 0.45,
        "damage done": 0.8,
        "function taken": 0.3,
        "ground gained": 0.1,
        "vs. yardstick": 2.2,
    });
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
