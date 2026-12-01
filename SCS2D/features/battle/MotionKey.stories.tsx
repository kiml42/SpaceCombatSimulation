import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { ALL_PARTS } from "~/render/canvas2d";
import { MotionKey } from "./MotionKey";

const meta = {
    component: MotionKey,
    tags: ["autodocs"],
    args: { shown: true, parts: ALL_PARTS },
    decorators: [
        (Story) => (
            <div style={{ position: "relative", height: "14rem" }}>
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof MotionKey>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EveryPart: Story = {
    play: async ({ canvas }) => {
        const key = canvas.getByRole("list", { name: "Arrows" });
        await expect(key).toHaveTextContent("Keeping clear");
        await expect(key).toHaveTextContent("Holding against gravity");
        await expect(key).toHaveTextContent("Evading");
        await expect(key).toHaveTextContent("In all");
    },
};

/** A part not shown apart is in everything else, so the key leaves it out. */
export const KeepingClearWithTheRest: Story = {
    args: { parts: { ...ALL_PARTS, clear: false } },
    play: async ({ canvas }) => {
        const key = canvas.getByRole("list", { name: "Arrows" });
        await expect(key).not.toHaveTextContent("Keeping clear");
        await expect(key).toHaveTextContent("Everything else");
    },
};

export const NoShipSelected: Story = {
    args: { shown: false },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("list", { name: "Arrows" })).toBeNull();
    },
};
