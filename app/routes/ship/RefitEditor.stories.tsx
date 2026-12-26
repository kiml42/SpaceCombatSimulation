import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { ObservedStorage, memoryStore } from "~/features/storage/observedStorage";
import { StorageProvider } from "~/features/storage/StorageProvider";
import { REFITTED } from "~/scenarios/mending";
import { RefitEditor } from "./RefitEditor";

const meta = {
    component: RefitEditor,
    args: { blueprint: REFITTED, integrity: new Map(), onDone: fn(), onCancel: fn() },
    decorators: [
        (Story) => (
            <StorageProvider storage={new ObservedStorage(memoryStore())}>
                <Story />
            </StorageProvider>
        ),
    ],
} satisfies Meta<typeof RefitEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

const tile = (canvas: HTMLElement, kind: string): HTMLElement => canvas.querySelector<HTMLElement>(`[data-add="${kind}"]`)!;

/** A ship opened from a battle, given an engine, and sent back with it. */
export const Default: Story = {
    play: async ({ args, canvasElement }) => {
        const editor = within(canvasElement);
        await expect(editor.getByRole("heading", { name: `Redesigning ${REFITTED.name}` })).toBeVisible();
        await expect(canvasElement.querySelector("#refit")).toBeNull();
        await userEvent.click(tile(canvasElement, "structure"));
        await waitFor(() => expect(canvasElement.querySelector("#refit")).toHaveTextContent("1 built"));
        // Fitted to the view, so what is added snaps by a fraction of a metre rather than hundreds.
        await expect(Number(canvasElement.querySelector<HTMLInputElement>("#propX")!.step)).toBeLessThan(5);
        await userEvent.click(editor.getByRole("button", { name: "Done" }));
        await expect(args.onDone).toHaveBeenCalledWith(expect.objectContaining({ name: REFITTED.name }));
    },
};

/** Left as it was, there is nothing to send back. */
export const Untouched: Story = {
    play: async ({ args, canvasElement }) => {
        await userEvent.click(within(canvasElement).getByRole("button", { name: "Done" }));
        await expect(args.onDone).not.toHaveBeenCalled();
        await expect(args.onCancel).toHaveBeenCalled();
    },
};

/** Held to what is unlocked, with what is known of but locked there to be seen, and the rest left out. */
export const Locked: Story = {
    args: { unlocked: ["engine"], known: ["hullGun"] },
    play: async ({ canvasElement }) => {
        await expect(tile(canvasElement, "engine")).toBeEnabled();
        await expect(tile(canvasElement, "hullGun")).toBeDisabled();
        await expect(tile(canvasElement, "hullGun")).toHaveTextContent("🔒");
        await expect(tile(canvasElement, "claw")).toBeNull();
        // Nor can one be had by turning a module into it.
        await userEvent.click(tile(canvasElement, "engine"));
        const kinds = await waitFor(() => within(canvasElement).getByLabelText("kind"));
        await expect([...kinds.querySelectorAll("option")].map((option) => option.value)).toEqual(["engine"]);
    },
};
