import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fireEvent, userEvent } from "storybook/test";
import { SliderField } from "./SliderField";

/** Holds its value, and counts what was typed apart from what was dragged. */
function Held({ width, wrap = false }: { readonly width: string; readonly wrap?: boolean }) {
    const [value, setValue] = useState(45);
    const [typed, setTyped] = useState(0);
    return (
        <div style={{ width }}>
            <SliderField
                id="bend"
                label="chevron"
                title="How far each arm turns from straight"
                value={value}
                min={0}
                max={75}
                step={1}
                unit="°"
                wrap={wrap}
                onChange={(next, continues) => {
                    setValue(next);
                    if (!continues) setTyped((n) => n + 1);
                }}
            />
            <p>{`${value} after ${typed} typed`}</p>
        </div>
    );
}

const meta = {
    component: Held,
    tags: ["autodocs"],
    args: { width: "22rem" },
} satisfies Meta<typeof Held>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DraggedAndTyped: Story = {
    play: async ({ canvas }) => {
        const slider = canvas.getByRole("slider", { name: "chevron" });
        const box = canvas.getByRole("textbox", { name: "chevron, typed" });
        await expect(box).toHaveValue("45");

        // Room enough: the slider sits beside the box, on the same line.
        const sliderBox = slider.getBoundingClientRect();
        const boxBox = box.getBoundingClientRect();
        await expect(sliderBox.right).toBeLessThanOrEqual(boxBox.left);
        await expect(sliderBox.bottom).toBeGreaterThan(boxBox.top);

        // Dragged, the box follows.
        fireEvent.change(slider, { target: { value: "30" } });
        await expect(box).toHaveValue("30");
        await expect(canvas.getByText("30 after 0 typed")).toBeInTheDocument();

        // Typed, the slider follows on Enter, and not before.
        await userEvent.clear(box);
        await userEvent.type(box, "12");
        await expect(slider).toHaveValue("30");
        await userEvent.keyboard("{Enter}");
        await expect(slider).toHaveValue("12");
        await expect(canvas.getByText("12 after 1 typed")).toBeInTheDocument();

        // Held to the range, on leaving the box as on Enter.
        await userEvent.clear(box);
        await userEvent.type(box, "200");
        await userEvent.tab();
        await expect(box).toHaveValue("75");
        await expect(canvas.getByText("75 after 2 typed")).toBeInTheDocument();

        // Escape, or something that is not a number, puts back what it was.
        await userEvent.clear(box);
        await userEvent.type(box, "5{Escape}");
        await expect(box).toHaveValue("75");
        await userEvent.clear(box);
        await userEvent.type(box, "steep{Enter}");
        await expect(box).toHaveValue("75");
        await expect(canvas.getByText("75 after 2 typed")).toBeInTheDocument();
    },
};

/** Where the row is narrower than that, the slider gets a line of its own under the label and box. */
export const Narrow: Story = {
    args: { width: "15rem" },
    play: async ({ canvas }) => {
        const slider = canvas.getByRole("slider", { name: "chevron" });
        const box = canvas.getByRole("textbox", { name: "chevron, typed" });
        const sliderBox = slider.getBoundingClientRect();
        const boxBox = box.getBoundingClientRect();
        await expect(sliderBox.top).toBeGreaterThanOrEqual(boxBox.bottom);
        // As wide as the row, give or take its margins, so still worth dragging.
        const row = slider.parentElement!.getBoundingClientRect();
        await expect(sliderBox.width).toBeGreaterThan(row.width - 8);

        // It works as it does side by side.
        fireEvent.change(slider, { target: { value: "30" } });
        await expect(box).toHaveValue("30");
        await userEvent.clear(box);
        await userEvent.type(box, "12{Enter}");
        await expect(slider).toHaveValue("12");
    },
};

/** An angle comes round from the other end, rather than stopping at it. */
export const Wrapped: Story = {
    args: { wrap: true },
    play: async ({ canvas }) => {
        const box = canvas.getByRole("textbox", { name: "chevron, typed" });
        await userEvent.clear(box);
        await userEvent.type(box, "80{Enter}");
        await expect(box).toHaveValue("5");
        await userEvent.clear(box);
        await userEvent.type(box, "-10{Enter}");
        await expect(box).toHaveValue("65");
    },
};
