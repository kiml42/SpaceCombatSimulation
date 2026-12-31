import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { GoBack } from "./GoBack";

const meta = {
    component: GoBack,
    args: { mishaps: ["claw"] },
} satisfies Meta<typeof GoBack>;

export default meta;
type Story = StoryObj<typeof meta>;

export const GoneWrong: Story = {};

export const Dismissed: Story = {
    play: async ({ canvasElement }) => {
        const page = within(canvasElement);
        await userEvent.click(page.getByRole("button", { name: "OK" }));
        await expect(page.getByRole("status")).toBeEmptyDOMElement();
    },
};
