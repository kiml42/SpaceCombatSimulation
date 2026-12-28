import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent, fn, userEvent, waitFor, within } from "storybook/test";
import { PROLOGUE_STEPS } from "~/scenarios/prologue";
import { Companion } from "./Companion";

const step = (name: string) => PROLOGUE_STEPS.find((each) => each.name === name)!;
const greeting = step("greeting");
const redesigning = step("redesigning");

const meta = {
    component: Companion,
    args: { said: greeting.says!, onAnswer: fn() },
    decorators: [
        (Story) => (
            <div style={{ position: "relative", height: "30rem", background: "#000" }}>
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof Companion>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Types a line, finished at once by a click, and only the next click, anywhere, reads on. */
export const Reading: Story = {
    args: { said: greeting.says!.slice(0, 2), before: 1, isAlone: true, waits: "reading" },
    play: async ({ args, canvasElement }) => {
        const panel = within(canvasElement);
        const typed = (): string => canvasElement.querySelector("#companion [role=log] p:last-child [aria-hidden]")?.textContent ?? "";
        await userEvent.click(panel.getByRole("button", { name: "Click to continue" }));
        await waitFor(() => expect(typed()).toBe(greeting.says![1]!));
        await expect(args.onAnswer).not.toHaveBeenCalled();
        await userEvent.click(canvasElement.querySelector("#veil")!);
        await expect(args.onAnswer).toHaveBeenCalledOnce();
        await userEvent.keyboard(" ");
        await expect(args.onAnswer).toHaveBeenCalledTimes(2);
    },
};

/** An order given while the last line is up reads it, and gets through to the battle. */
export const Ordering: Story = {
    args: { said: greeting.says!.slice(0, 1), waits: "reading", passes: true },
    decorators: [
        (Shown) => (
            <>
                <canvas id="behind" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
                <Shown />
            </>
        ),
    ],
    play: async ({ args, canvasElement }) => {
        const ordered = fn();
        canvasElement.querySelector("#behind")!.addEventListener("pointerdown", ordered);
        const veil = canvasElement.querySelector("#veil")!;
        const { left, top, width, height } = veil.getBoundingClientRect();
        const at = { clientX: left + width / 2, clientY: top + height / 2, pointerType: "mouse" };
        await fireEvent.pointerDown(veil, { ...at, button: 0 });
        await expect(ordered).not.toHaveBeenCalled();
        await fireEvent.pointerDown(veil, { ...at, button: 2 });
        await expect(ordered).toHaveBeenCalledOnce();
        await expect(args.onAnswer).toHaveBeenCalledOnce();
        // The browser's own menu stays away.
        await expect(await fireEvent.contextMenu(veil)).toBe(false);
    },
};

/** Trying for an answer, anything the player does is one. */
export const Trying: Story = {
    args: { said: ["core restart: attempt 41", "core restart: attempt 42"], isAlone: true, waits: "anything" },
    play: async ({ args, canvasElement }) => {
        await expect(within(canvasElement).queryByRole("button")).toBeNull();
        await userEvent.keyboard("{Shift}");
        await expect(args.onAnswer).not.toHaveBeenCalled();
        await userEvent.keyboard("x");
        await expect(args.onAnswer).toHaveBeenCalledOnce();
    },
};

/** Gone back to a step, what was said by then is there already. */
export const GoneBack: Story = {
    args: { said: [...greeting.says!, ...redesigning.says!], before: greeting.says!.length, ask: redesigning.asks! },
    play: async ({ canvasElement }) => {
        await expect(within(canvasElement).getByRole("log")).toHaveTextContent(greeting.says!.at(-1)!);
    },
};

/** What it asks for stays in view under what it says, however long that has got. */
export const Asking: Story = {
    args: { said: [...greeting.says!, ...redesigning.says!, ...redesigning.says!, ...redesigning.says!], ask: redesigning.asks! },
    play: async ({ canvasElement }) => {
        const panel = within(canvasElement);
        await expect(panel.getByText(redesigning.asks!)).toBeVisible();
        await expect(panel.queryByRole("button")).toBeNull();
    },
};
