import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Button } from "./Button";
import { MoreMenu } from "./MoreMenu";

const meta = {
    component: MoreMenu,
    tags: ["autodocs"],
    args: {
        folded: true,
        label: "More controls",
        children: (
            <>
                <Button>Step</Button>
                <Button>Reset</Button>
            </>
        ),
    },
} satisfies Meta<typeof MoreMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Folded: Story = {
    play: async ({ canvas, canvasElement }) => {
        const page = within(canvasElement.ownerDocument.body);
        await expect(page.getByRole("button", { name: "Step", hidden: true })).not.toBeVisible();
        await userEvent.click(canvas.getByRole("button", { name: "More controls" }));
        await expect(await page.findByRole("button", { name: "Step" })).toBeVisible();
    },
};

export const InLine: Story = {
    args: { folded: false },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Step" })).toBeVisible();
        await expect(canvas.queryByRole("button", { name: "More controls" })).toBeNull();
    },
};
