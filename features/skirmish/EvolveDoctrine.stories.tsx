import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import { EvolveDoctrine, type EvolveDoctrineProps } from "./EvolveDoctrine";

const CHANGES = [
    { text: "Corvette: approachSpeed 30 → 41.25", note: "Higher did better in 9 of 10 tries." },
    { text: "Corvette, hullGun 1: fuse 0.04 → 0.035" },
];

const ENDED: EvolveDoctrineProps = {
    open: true,
    running: false,
    progress: { generation: 3, wins: 3, seeds: 3 },
    changes: CHANGES,
    wins: false,
    measuring: false,
    reports: null,
    onStop: () => {},
    onUse: () => {},
    onKeep: () => {},
};

/** A search in the dialog, from running to stopped short to its offer used, which closes it. */
function Evolving() {
    const [state, setState] = useState<"running" | "offered" | "used">("running");
    const [startedAt] = useState(() => Date.now() - 75_000);
    return (
        <>
            <EvolveDoctrine
                {...ENDED}
                open={state !== "used"}
                running={state === "running"}
                progress={{ generation: 4, wins: 1, seeds: 3 }}
                startedAt={startedAt}
                fought={{ done: 7, of: 20 }}
                leader={{ wins: 2, seeds: 3 }}
                onStop={() => setState("offered")}
                onUse={() => setState("used")}
                onKeep={() => setState("used")}
            />
            {state === "used" && <p>Used</p>}
        </>
    );
}

const meta = {
    component: Evolving,
    tags: ["autodocs"],
} satisfies Meta<typeof Evolving>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The dialog is in the top layer, outside the story's canvas, so it is found from the document. */
const page = () => within(document.body);

export const StopShortAndUse: Story = {
    play: async ({ canvas }) => {
        const dialog = page();
        await expect(dialog.getByRole("dialog", { name: "Evolving your doctrine" })).toBeInTheDocument();
        await expect(dialog.getByText("Generation 5: match 8 of 20 this generation.")).toBeInTheDocument();
        await expect(dialog.getByText(/4 generations completed/)).toBeInTheDocument();
        // What it has found so far, all along.
        await expect(dialog.getByText("What the best version so far changes: 2 numbers")).toBeInTheDocument();
        await userEvent.click(dialog.getByRole("button", { name: "Stop" }));
        await expect(dialog.getByText("2 changes")).toBeInTheDocument();
        await userEvent.click(dialog.getByRole("button", { name: "Use it" }));
        await expect(canvas.getByText("Used")).toBeInTheDocument();
        await expect(dialog.queryByRole("dialog")).not.toBeInTheDocument();
    },
};

/** Stopped short: the version offered still loses, but lasts longer and does more harm. */
export const StoppedShort: Story = {
    render: () => (
        <EvolveDoctrine
            {...ENDED}
            reports={[
                { winner: 1, reason: "disarmed", seconds: 72, left: [0.2, 0.9] },
                { winner: 1, reason: "disarmed", seconds: 125, left: [0.3, 0.6] },
            ]}
        />
    ),
    play: async () => {
        await expect(page().getByText(/stopped before one won the round/)).toBeInTheDocument();
        await expect(
            page().getByText("It lasts 53 s longer, destroys 30% more of the enemy and keeps 10% more of your fleet."),
        ).toBeInTheDocument();
    },
};

/** Stopped before anything did better: it says so, and closes. */
export const NothingFound: Story = {
    render: () => <EvolveDoctrine {...ENDED} progress={null} changes={[]} />,
    play: async () => {
        await expect(page().getByText(/No useful changes found: stopped after 0 generations/)).toBeInTheDocument();
        await expect(page().getByRole("button", { name: "Close" })).toBeInTheDocument();
    },
};

/** Something the search ran threw: it says what. */
export const Failed: Story = {
    render: () => <EvolveDoctrine {...ENDED} changes={null} error="TypeError: x is undefined" />,
    play: async () => {
        await expect(page().getByRole("alert")).toHaveTextContent("The search stopped with an error: TypeError: x is undefined");
    },
};

/** Measured: the one change that matters, what the round was without it, and the rest folded away. */
export const Measured: Story = {
    render: () => (
        <EvolveDoctrine
            {...ENDED}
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
        />
    ),
    play: async () => {
        await expect(page().getByText("1 of 3 changes matter to this round")).toBeInTheDocument();
        await expect(page().getByText(/It does harm: without it, your fleet draws after 10 min 0 s/)).toBeInTheDocument();
        await expect(page().getByText("2 made no difference to this round")).toBeInTheDocument();
    },
};
