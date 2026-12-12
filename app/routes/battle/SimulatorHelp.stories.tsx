import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { SimulatorHelp } from "./SimulatorHelp";

const meta = {
    component: SimulatorHelp,
    args: { open: true, onClose: fn() },
} satisfies Meta<typeof SimulatorHelp>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Each control on the toolbar, named as it is labelled there; Got it closes it. */
export const Desktop: Story = {
    play: async ({ canvasElement, args }) => {
        const help = within(canvasElement.ownerDocument.body);
        for (const control of ["Pick a scenario", "Pause, Step and Reset", "Add ship…", "Fit", "Clip"])
            await expect(help.getByText(control)).toBeVisible();
        await expect(help.queryByText(/under ⋯/)).toBeNull();
        await userEvent.click(help.getByRole("button", { name: "Got it" }));
        await expect(args.onClose).toHaveBeenCalled();
    },
};

/** On a phone, which puts the lesser controls away behind ⋯. */
export const Phone: Story = {
    args: { small: true },
    play: async ({ canvasElement }) => {
        const help = within(canvasElement.ownerDocument.body);
        await expect(help.getByText(/under ⋯/)).toBeVisible();
    },
};
