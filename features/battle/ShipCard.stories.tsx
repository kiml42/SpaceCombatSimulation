import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { ShipCard } from "./ShipCard";

const meta = {
    component: ShipCard,
    tags: ["autodocs"],
    args: {
        card: {
            title: "Blue 1 · Corvette",
            colour: "#5b9bd5",
            lines: ["hull 82% · fuel 40% · metal 63% · charge 95% · 41 rounds", "Fighting Red 2 · 1.4 km"],
        },
    },
} satisfies Meta<typeof ShipCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Fighting: Story = {
    play: async ({ canvas }) => {
        const card = canvas.getByRole("group", { name: "Picked ship" });
        await expect(card).toHaveTextContent("Blue 1 · Corvette");
        await expect(card).toHaveTextContent("Fighting Red 2");
    },
};

export const OutOfTheFight: Story = {
    args: {
        card: {
            title: "Red 2 · Gunship",
            colour: "#e0533d",
            lines: [
                "hull 31% · fuel 0% · metal 70% · 12 rounds",
                "Out of the fight: out of fuel; casings for 12 rounds aboard, but no fuel to fire them",
            ],
            warn: [1],
        },
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText(/^Out of the fight/)).toHaveAttribute("data-warn");
    },
};

export const Several: Story = {
    args: { card: { title: "3 ships picked", lines: ["2 Corvette · 1 Gunship"] } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("group", { name: "Picked ship" })).toHaveTextContent("2 Corvette · 1 Gunship");
    },
};
