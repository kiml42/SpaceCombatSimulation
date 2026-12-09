import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { ColourKey } from "./ColourKey";

const meta = {
    component: ColourKey,
    tags: ["autodocs"],
    args: {
        "aria-label": "Arcs key",
        entries: [
            { label: "can point", colour: "rgba(196, 210, 232, 0.2)", edge: "rgb(196, 210, 232)" },
            { label: "will fire", colour: "#ffd76a2e", edge: "#ffd76a" },
            { label: "bearing it fights on", colour: "#7fd6c2b0", edge: "#7fd6c2b0", line: true },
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
        await expect(canvas.getAllByRole("listitem")).toHaveLength(3);
    },
};

export const Empty: Story = {
    args: { entries: [] },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("list")).toBeNull();
    },
};
