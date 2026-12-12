import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { WelcomeHelp } from "./WelcomeHelp";

const meta = {
    component: WelcomeHelp,
    args: { open: true, onClose: fn() },
} satisfies Meta<typeof WelcomeHelp>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Says the ships fight on their own, that how they are built decides how, and where to start; Got it closes it. */
export const FirstVisit: Story = {
    play: async ({ canvasElement, args }) => {
        const help = within(canvasElement.ownerDocument.body);
        await expect(help.getByRole("dialog", { name: "Welcome" })).toBeVisible();
        await expect(help.getByText(/they fight on their own/)).toBeVisible();
        await expect(help.getByText(/which way it faces/)).toBeVisible();
        await expect(help.getByText("Skirmish")).toBeVisible();
        await userEvent.click(help.getByRole("button", { name: "Got it" }));
        await expect(args.onClose).toHaveBeenCalled();
    },
};
