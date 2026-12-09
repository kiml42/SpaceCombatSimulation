import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";
import type { BattleView } from "~/host/battleView";
import { SpeedSelect } from "./SpeedSelect";

/** Just enough of a battle view for the speed to be read off it and set. */
const view = { speed: 12, setSpeed: fn() } as unknown as BattleView;

const meta = {
    component: SpeedSelect,
    tags: ["autodocs"],
    args: { view, speed: 2, auto: true, onChange: fn() },
} satisfies Meta<typeof SpeedSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Auto: Story = {
    play: async ({ canvas, args }) => {
        const select = canvas.getByRole("combobox", { name: "speed" });
        await expect(select).toHaveValue("auto");
        await expect(canvas.getByRole("option", { name: "Auto (12x)" })).toBeInTheDocument();
        // A speed picked by hand switches Auto off.
        await userEvent.selectOptions(select, "4");
        await expect(args.onChange).toHaveBeenCalledWith({ speed: 4, auto: false });
        await expect(view.setSpeed).toHaveBeenCalledWith(4);
    },
};

export const Fixed: Story = {
    args: { auto: false },
    play: async ({ canvas, args }) => {
        const select = canvas.getByRole("combobox", { name: "speed" });
        await expect(select).toHaveValue("2");
        await expect(canvas.getByRole("option", { name: "Auto" })).toBeInTheDocument();
        // Picked, Auto keeps the hand-picked speed for when it is switched off again.
        await userEvent.selectOptions(select, "auto");
        await expect(args.onChange).toHaveBeenCalledWith({ speed: 2, auto: true });
        await expect(view.setSpeed).toHaveBeenCalledWith("auto");
    },
};
