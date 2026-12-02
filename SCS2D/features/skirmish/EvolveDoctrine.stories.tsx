import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent } from "storybook/test";
import { EvolveDoctrine } from "./EvolveDoctrine";

const CHANGES = [
    { text: "Corvette: approachSpeed 30 → 41.25", note: "Higher did better in 9 of 10 tries." },
    { text: "Corvette, hullGun 1: fuse 0.04 → 0.035" },
];

/** The tool through a search: started, stopped short, and its offer used. */
function Evolving() {
    const [state, setState] = useState<"idle" | "running" | "offered" | "used">("idle");
    const [startedAt] = useState(() => Date.now() - 75_000);
    return (
        <div style={{ width: "22rem" }}>
            <EvolveDoctrine
                running={state === "running"}
                progress={state === "idle" ? null : { generation: 4, wins: 1, seeds: 3 }}
                startedAt={startedAt}
                fought={{ done: 7, of: 20 }}
                leader={{ wins: 2, seeds: 3 }}
                changes={state === "offered" ? CHANGES : null}
                wins={false}
                measuring={false}
                reports={null}
                onEvolve={() => setState("running")}
                onStop={() => setState("offered")}
                onUse={() => setState("used")}
                onKeep={() => setState("idle")}
            />
            {state === "used" && <p id="used">Used</p>}
        </div>
    );
}

const meta = {
    component: Evolving,
    tags: ["autodocs"],
} satisfies Meta<typeof Evolving>;

export default meta;
type Story = StoryObj<typeof meta>;

export const StopShortAndUse: Story = {
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Evolve my doctrine" }));
        await expect(canvas.getByText("Generation 5: match 8 of 20 this generation.")).toBeInTheDocument();
        await expect(canvas.getByText(/4 generations completed/)).toBeInTheDocument();
        await expect(canvas.getByText(/Leading this generation/)).toBeInTheDocument();
        await expect(canvas.getByText(/Running for 1 min 1\d s/)).toBeInTheDocument();
        await userEvent.click(canvas.getByRole("button", { name: "Stop" }));
        await expect(canvas.getByText("2 changes")).toBeInTheDocument();
        await userEvent.click(canvas.getByRole("button", { name: "Use it" }));
        await expect(canvas.getByText("Used")).toBeInTheDocument();
    },
};

/** Stopped short: the version offered still loses, but lasts longer and does more harm. */
export const StoppedShort: Story = {
    render: () => (
        <div style={{ width: "22rem" }}>
            <EvolveDoctrine
                running={false}
                progress={{ generation: 3, wins: 3, seeds: 3 }}
                changes={CHANGES}
                wins={false}
                measuring={false}
                reports={[
                    { winner: 1, reason: "disarmed", seconds: 72, left: [0.2, 0.9] },
                    { winner: 1, reason: "disarmed", seconds: 125, left: [0.3, 0.6] },
                ]}
                onEvolve={() => {}}
                onStop={() => {}}
                onUse={() => {}}
                onKeep={() => {}}
            />
        </div>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByText(/stopped before one won the round/)).toBeInTheDocument();
        await expect(
            canvas.getByText("It lasts 53 s longer, destroys 30% more of the enemy and keeps 10% more of your fleet."),
        ).toBeInTheDocument();
    },
};

/** Stopped before anything did better: it says so, and offers to evolve again. */
export const NothingFound: Story = {
    render: () => (
        <div style={{ width: "22rem" }}>
            <EvolveDoctrine
                running={false}
                progress={null}
                changes={[]}
                wins={false}
                measuring={false}
                reports={null}
                onEvolve={() => {}}
                onStop={() => {}}
                onUse={() => {}}
                onKeep={() => {}}
            />
        </div>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByText(/No useful changes found: stopped after 0 generations/)).toBeInTheDocument();
        await expect(canvas.getByRole("button", { name: "Evolve my doctrine" })).toBeInTheDocument();
    },
};

/** Something the search ran threw: it says what, and offers to evolve again. */
export const Failed: Story = {
    render: () => (
        <div style={{ width: "22rem" }}>
            <EvolveDoctrine
                running={false}
                progress={{ generation: 2, wins: 0, seeds: 3 }}
                changes={null}
                wins={false}
                measuring={false}
                reports={null}
                error="TypeError: x is undefined"
                onEvolve={() => {}}
                onStop={() => {}}
                onUse={() => {}}
                onKeep={() => {}}
            />
        </div>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("alert")).toHaveTextContent("The search stopped with an error: TypeError: x is undefined");
        await expect(canvas.getByRole("button", { name: "Evolve my doctrine" })).toBeInTheDocument();
    },
};

/** Measured: the one change that matters, what the round was without it, and the rest folded away. */
export const Measured: Story = {
    render: () => (
        <div style={{ width: "22rem" }}>
            <EvolveDoctrine
                running={false}
                progress={{ generation: 6, wins: 0, seeds: 3 }}
                changes={[
                    {
                        text: "Pushy: ramRadii 0 → 60",
                        loss: -1.4,
                        without: { winner: -1, reason: "time", seconds: 600, left: [0.55, 1] },
                    },
                ]}
                folded={[{ text: "Pushy: hideRange 20 → 17.751" }, { text: "Tiny Torp: escortWeight 0 → 6.805" }]}
                ranking={{ rounds: 14, left: 0, done: true }}
                wins={false}
                measuring={false}
                reports={null}
                onEvolve={() => {}}
                onStop={() => {}}
                onUse={() => {}}
                onKeep={() => {}}
            />
        </div>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByText("1 of 3 changes matter to this round")).toBeInTheDocument();
        await expect(canvas.getByText(/It does harm: without it, your fleet draws after 10 min 0 s/)).toBeInTheDocument();
        await expect(canvas.getByText("2 made no difference to this round")).toBeInTheDocument();
    },
};
