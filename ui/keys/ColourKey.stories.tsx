import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { ColourKey } from "./ColourKey";

const meta = {
    component: ColourKey,
    tags: ["autodocs"],
    args: {
        "aria-label": "Arcs key",
        entries: [
            { label: "can point", colour: "#c4d2e8" },
            { label: "will fire", colour: "#ffd76a" },
        ],
    },
} satisfies Meta<typeof ColourKey>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    play: async ({ canvas }) => {
        const key = canvas.getByRole("list", { name: "Arcs key" });
        await expect(key).toHaveTextContent("can point");
        await expect(key).toHaveTextContent("will fire");
    },
};

export const Empty: Story = {
    args: { entries: [] },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("list")).toBeNull();
    },
};
