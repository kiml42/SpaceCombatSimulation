import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { Ending } from "./Ending";

const meta = {
    component: Ending,
    args: { ended: "over", onAgain: fn(), onLeave: fn() },
} satisfies Meta<typeof Ending>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Played through: the player may put it away and stay. */
export const Over: Story = {
    play: async ({ args, canvasElement }) => {
        const card = within(canvasElement);
        await userEvent.click(card.getByRole("button", { name: "Start again" }));
        await expect(args.onAgain).toHaveBeenCalledOnce();
        await userEvent.click(card.getByRole("button", { name: "Main menu" }));
        await expect(args.onLeave).toHaveBeenCalledOnce();
        await userEvent.click(card.getByRole("button", { name: "Stay in the bubble" }));
        await expect(card.queryByRole("heading")).toBeNull();
    },
};

export const CoreLost: Story = { args: { ended: "core" } };

export const CompanionLost: Story = { args: { ended: "companion" } };

export const ShipBeaten: Story = { args: { ended: "ship" } };

export const LeftBehind: Story = { args: { ended: "behind" } };
