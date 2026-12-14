import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, within } from "storybook/test";
import { FleetHelp } from "./FleetHelp";

const meta = {
    component: FleetHelp,
    args: { open: true, onClose: fn(), ships: 0, maxShips: 3, skirmish: true },
} satisfies Meta<typeof FleetHelp>;

export default meta;
type Story = StoryObj<typeof meta>;

/** An empty fleet: only how to add its first ship. */
export const Empty: Story = {
    play: async ({ canvasElement }) => {
        const help = within(canvasElement.ownerDocument.body).getByRole("dialog", { name: "Building your fleet" });
        await expect(help).toHaveTextContent("For now, it needs a ship.");
        await expect(help).not.toHaveTextContent("dashed circle");
    },
};

/** A skirmish's fleet of one with room for more: more ships, where they go, and the budget. */
export const RoomForMore: Story = {
    args: { ships: 1 },
    play: async ({ canvasElement }) => {
        const help = within(canvasElement.ownerDocument.body).getByRole("dialog", { name: "Building your fleet" });
        await expect(help).toHaveTextContent("Your fleet can have up to 3 ships.");
        await expect(help).toHaveTextContent("inside the dashed circle");
        await expect(help).toHaveTextContent("Back to Skirmish");
    },
};
