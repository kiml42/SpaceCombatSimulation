import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { MotionKey } from "./MotionKey";

const meta = {
    component: MotionKey,
    tags: ["autodocs"],
    args: {
        rows: [
            { label: "Everything else", colour: "#b8c4d6", size: 3.21 },
            { label: "Keeping clear", colour: "#ffb347", size: 1.05 },
            { label: "Evading", colour: "#ff3b30", size: 2.72 },
            { label: "Total", colour: "#ffffff", size: 4.4 },
        ],
    },
    decorators: [
        (Story) => (
            <div style={{ position: "relative", height: "10rem" }}>
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof MotionKey>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithSizes: Story = {
    play: async ({ canvas }) => {
        const key = canvas.getByRole("table", { name: "Arrows" });
        await expect(key).toHaveTextContent("Keeping clear");
        await expect(key).toHaveTextContent("2.7 m/s²");
        await expect(key).toHaveTextContent("Total");
        // Only what is drawn: no gravity to hold against here.
        await expect(key).not.toHaveTextContent("Holding against gravity");
    },
};

export const NothingDrawn: Story = {
    args: { rows: [] },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("table", { name: "Arrows" })).toBeNull();
    },
};
