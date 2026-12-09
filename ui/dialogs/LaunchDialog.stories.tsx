import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";
import { LaunchDialog } from "./LaunchDialog";

const meta = {
    component: LaunchDialog,
    args: {
        open: true,
        what: "Drifter",
        warnings: [
            {
                key: "push",
                text: "it cannot push itself any way without turning, so it cannot move while it holds a heading",
                ignored: false,
            },
            { key: "turn", text: "it cannot turn at all without pushing itself", ignored: false },
        ],
        onIgnore: fn(),
        onKeepEditing: fn(),
        onLaunch: fn(),
    },
} satisfies Meta<typeof LaunchDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const KeepEditing: Story = {
    play: async ({ args, canvas }) => {
        await expect(canvas.getByRole("dialog", { name: "Launch Drifter with 2 warnings?" })).toBeVisible();
        await expect(canvas.getByText(/cannot turn at all/)).toBeVisible();
        await userEvent.click(canvas.getByRole("checkbox", { name: "Ignore them all" }));
        await expect(args.onIgnore).toHaveBeenCalledWith(["push", "turn"], true);
        await userEvent.click(canvas.getByRole("button", { name: "Keep editing" }));
        await expect(args.onKeepEditing).toHaveBeenCalledOnce();
        await expect(args.onLaunch).not.toHaveBeenCalled();
    },
};

export const LaunchAnyway: Story = {
    args: {
        what: "this fleet",
        warnings: [
            { key: "Tanker 0", text: "Tanker: it turns to port slowly without pushing itself: 180° from rest takes 90 s", ignored: false },
        ],
    },
    play: async ({ args, canvas }) => {
        await expect(canvas.getByRole("dialog", { name: "Launch this fleet with a warning?" })).toBeVisible();
        await userEvent.click(canvas.getByRole("button", { name: "Launch anyway" }));
        await expect(args.onLaunch).toHaveBeenCalledOnce();
    },
};
