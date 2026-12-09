import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import { ConfirmDialog } from "./ConfirmDialog";

/** A button that asks first, and says what was chosen. */
function Asking() {
    const [open, setOpen] = useState(false);
    const [answer, setAnswer] = useState("none");
    return (
        <>
            <button onClick={() => setOpen(true)}>Start again</button>
            <p>Answer: {answer}</p>
            <ConfirmDialog
                open={open}
                title="Start again?"
                confirmLabel="Start again"
                onConfirm={() => {
                    setOpen(false);
                    setAnswer("confirmed");
                }}
                onCancel={() => {
                    setOpen(false);
                    setAnswer("cancelled");
                }}
            >
                The run under way will be thrown away.
            </ConfirmDialog>
        </>
    );
}

const meta = {
    component: Asking,
    tags: ["autodocs"],
} satisfies Meta<typeof Asking>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The dialog is in the top layer, outside the story's canvas, so it is found from the document. */
const page = () => within(document.body);

export const CancelThenConfirm: Story = {
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Start again" }));
        const dialog = await page().findByRole("dialog", { name: "Start again?" });
        await expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
        await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
        await expect(canvas.getByText("Answer: cancelled")).toBeVisible();
        await expect(dialog).not.toBeVisible();

        await userEvent.click(canvas.getByRole("button", { name: "Start again" }));
        await userEvent.click(within(dialog).getByRole("button", { name: "Start again" }));
        await expect(canvas.getByText("Answer: confirmed")).toBeVisible();
    },
};

export const EscapeCancels: Story = {
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Start again" }));
        await page().findByRole("dialog", { name: "Start again?" });
        await userEvent.keyboard("{Escape}");
        await expect(canvas.getByText("Answer: cancelled")).toBeVisible();
    },
};
