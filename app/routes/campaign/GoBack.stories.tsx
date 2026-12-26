import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { GoBack } from "./GoBack";

const meta = {
    component: GoBack,
    args: {
        reached: [
            { step: 7, asks: "Right-click the ringed wreck to scavenge it" },
            { step: 9, asks: "Press Stop, then redesign your ship with a hull gun pointing forwards" },
            { step: 10, asks: "Attack the raider" },
        ],
        onGoBack: fn(),
    },
} satisfies Meta<typeof GoBack>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The latest step first, with any before it to choose. */
export const Default: Story = {
    play: async ({ args, canvasElement }) => {
        const canvas = within(canvasElement);
        const steps = canvas.getByRole("combobox", { name: "Go back to the start of" });
        await expect(steps).toHaveDisplayValue("Attack the raider");
        await userEvent.click(canvas.getByRole("button", { name: "Go back" }));
        await expect(args.onGoBack).toHaveBeenLastCalledWith(10);
        await userEvent.selectOptions(steps, "7");
        await userEvent.click(canvas.getByRole("button", { name: "Go back" }));
        await expect(args.onGoBack).toHaveBeenLastCalledWith(7);
    },
};
