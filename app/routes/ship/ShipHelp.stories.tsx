import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { ShipHelp } from "./ShipHelp";

const meta = {
    component: ShipHelp,
    args: { open: true, onClose: fn(), onTutorial: fn() },
} satisfies Meta<typeof ShipHelp>;

export default meta;
type Story = StoryObj<typeof meta>;

/** What the editor is, in a line, and the way into the tutorial. */
export const Default: Story = {
    play: async ({ args, canvasElement }) => {
        const help = within(canvasElement.ownerDocument.body);
        await userEvent.click(help.getByRole("button", { name: "Start the tutorial" }));
        await expect(args.onTutorial).toHaveBeenCalled();
    },
};

/** With a ship begun, the tutorial can go on with it rather than start a new one. */
export const ShipBegun: Story = {
    args: { onTutorialHere: fn() },
    play: async ({ args, canvasElement }) => {
        const help = within(canvasElement.ownerDocument.body);
        await expect(help.getByRole("button", { name: "Start on a new ship" })).toBeVisible();
        await userEvent.click(help.getByRole("button", { name: "Carry on with this ship" }));
        await expect(args.onTutorialHere).toHaveBeenCalled();
        await expect(args.onTutorial).not.toHaveBeenCalled();
    },
};
