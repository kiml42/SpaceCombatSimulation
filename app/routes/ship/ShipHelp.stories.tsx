import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, within } from "storybook/test";
import { ShipHelp } from "./ShipHelp";

const meta = {
    component: ShipHelp,
    args: { open: true, onClose: fn(), onTutorial: fn() },
} satisfies Meta<typeof ShipHelp>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The sandbox's editor, which can send a design to the Simulator. */
export const Sandbox: Story = {
    play: async ({ canvasElement }) => {
        const help = within(canvasElement.ownerDocument.body);
        await expect(help.getByText("Save it, or Test in Simulator")).toBeVisible();
    },
};

/** A skirmish's editor, which has no Simulator: a design goes back to the skirmish to fight. */
export const Skirmish: Story = {
    args: { skirmish: true },
    play: async ({ canvasElement }) => {
        const help = within(canvasElement.ownerDocument.body);
        await expect(help.getByText("Back to Skirmish")).toBeVisible();
        await expect(help.queryByText(/Simulator/)).toBeNull();
    },
};
