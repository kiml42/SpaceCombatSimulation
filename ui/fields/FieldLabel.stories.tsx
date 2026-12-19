import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { FieldLabel } from "./FieldLabel";

/** A label and its box, as a settings row lays them out. */
function Row({ unit }: { readonly unit?: string }) {
    return (
        <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", width: "20rem" }}>
            <FieldLabel htmlFor="closing" unit={unit}>
                closing speed
            </FieldLabel>
            <input id="closing" type="number" defaultValue={60} />
        </div>
    );
}

const meta = {
    component: Row,
    tags: ["autodocs"],
} satisfies Meta<typeof Row>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithUnit: Story = {
    args: { unit: "m/s" },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("m/s")).toBeVisible();
        await expect(canvas.getByLabelText(/closing speed/)).toHaveValue(60);
    },
};

export const WithoutUnit: Story = {
    args: {},
    play: async ({ canvas }) => {
        await expect(canvas.queryByText("m/s")).toBeNull();
        await expect(canvas.getByLabelText("closing speed")).toHaveValue(60);
    },
};
