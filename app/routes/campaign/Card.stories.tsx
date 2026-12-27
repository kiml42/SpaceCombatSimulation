import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { Button } from "~/ui/buttons/Button";
import { Card } from "./Card";

const meta = {
    component: Card,
    args: {
        id: "aside",
        title: "Your campaign is open in another tab",
        children: <p>It was saved as the other tab opened it, and goes on there.</p>,
        actions: (
            <>
                <Button>Main menu</Button>
                <Button>Play here</Button>
            </>
        ),
    },
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OpenElsewhere: Story = {
    play: async ({ canvasElement }) => {
        const card = within(canvasElement);
        await expect(card.getByRole("region", { name: "Your campaign is open in another tab" })).toBeVisible();
        await expect(card.getByRole("button", { name: "Play here" })).toBeVisible();
    },
};
