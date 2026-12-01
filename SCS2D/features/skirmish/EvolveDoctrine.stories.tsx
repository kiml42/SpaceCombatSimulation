import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent } from "storybook/test";
import { EvolveDoctrine } from "./EvolveDoctrine";

const CHANGES = ["Corvette: approachSpeed 30 → 41.25", "Corvette, hullGun 1: fuse 0.04 → 0.035"];

/** The tool through a search: started, stopped short, and its offer used. */
function Evolving() {
    const [state, setState] = useState<"idle" | "running" | "offered" | "used">("idle");
    return (
        <div style={{ width: "22rem" }}>
            <EvolveDoctrine
                running={state === "running"}
                progress={state === "idle" ? null : { generation: 4, wins: 1, seeds: 3 }}
                changes={state === "offered" ? CHANGES : null}
                wins={false}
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
        await expect(canvas.getByText(/Generation 4/)).toBeInTheDocument();
        await userEvent.click(canvas.getByRole("button", { name: "Stop" }));
        await expect(canvas.getByText("2 changes")).toBeInTheDocument();
        await userEvent.click(canvas.getByRole("button", { name: "Use it" }));
        await expect(canvas.getByText("Used")).toBeInTheDocument();
    },
};

export const Found: Story = {
    render: () => (
        <div style={{ width: "22rem" }}>
            <EvolveDoctrine
                running={false}
                progress={{ generation: 3, wins: 3, seeds: 3 }}
                changes={CHANGES}
                wins
                onEvolve={() => {}}
                onStop={() => {}}
                onUse={() => {}}
                onKeep={() => {}}
            />
        </div>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByText(/Found in generation 3/)).toBeInTheDocument();
    },
};
