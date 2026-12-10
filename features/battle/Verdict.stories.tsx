import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { Verdict, verdictLines } from "./Verdict";

const name = (team: number): string => ["Blue", "Red"][team] ?? "Grey";

const meta = {
    component: Verdict,
    tags: ["autodocs"],
    args: {
        lines: verdictLines({ winner: 1, reason: "disarmed", time: 312.4 }, name),
        colour: "#e0533d",
    },
    decorators: [
        (Story) => (
            <div style={{ position: "relative", height: "8rem" }}>
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof Verdict>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Won: Story = {
    play: async ({ canvas }) => {
        const result = canvas.getByRole("status", { name: "Result" });
        await expect(result).toHaveTextContent("Red wins");
        await expect(result).toHaveTextContent("Decided at 312 s: no other side can fight on.");
    },
};

export const Draw: Story = {
    args: { lines: verdictLines({ winner: -1, reason: "quiet", time: 95 }, name), colour: undefined },
    play: async ({ canvas }) => {
        const result = canvas.getByRole("status", { name: "Result" });
        await expect(result).toHaveTextContent("Draw");
        await expect(result).toHaveTextContent("every side stopped firing at once");
    },
};

export const Undecided: Story = {
    args: { lines: null },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("status", { name: "Result" })).toBeNull();
    },
};
