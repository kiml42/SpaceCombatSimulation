import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { FullScreenButton } from "./FullScreenButton";

const meta = { component: FullScreenButton } satisfies Meta<typeof FullScreenButton>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Shown only where the browser allows it, which a frame may not. Going in and out is a browser test's, needing a real click. */
export const Offered: Story = {
    play: async ({ canvas }) => {
        const button = canvas.queryByRole("button", { name: "Full screen" });
        if (document.fullscreenEnabled) await expect(button).toBeVisible();
        else await expect(button).toBeNull();
    },
};
