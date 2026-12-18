import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { Debrief } from "./Debrief";

const meta = {
    component: Debrief,
    tags: ["autodocs"],
    args: {
        report: {
            guns: [
                { ship: "Corvette 1", guns: [{ gun: "hull gun", shots: 34 }], shots: 34, hits: 9, damage: 42e6 },
                {
                    ship: "Gunship 2",
                    guns: [
                        { gun: "hull gun", shots: 20 },
                        { gun: "hull beam", shots: 18 },
                    ],
                    shots: 38,
                    hits: 3,
                    damage: 6e6,
                },
            ],
            hits: [{ ship: "Corvette 1", taken: 120e6, fore: 0.25, aft: 0.75 }],
            finding: "75% of the damage to your Corvette 1 landed on its aft half: keep it facing what it fights, or make it more evasive.",
        },
    },
} satisfies Meta<typeof Debrief>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AfterARound: Story = {
    play: async ({ canvas }) => {
        await expect(canvas.getByText(/landed on its aft half/)).toBeInTheDocument();
        await expect(canvas.getByText("Gunship 2")).toBeInTheDocument();
        // Hits against shots, as a share.
        await expect(canvas.getByText("26%")).toBeInTheDocument();
    },
};

export const NothingHappened: Story = {
    args: { report: { guns: [], hits: [], finding: null } },
    play: async ({ canvasElement }) => {
        await expect(canvasElement.querySelector("#debrief")).toBeNull();
    },
};
