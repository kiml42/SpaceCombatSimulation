import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, mocked, userEvent, waitFor, within } from "storybook/test";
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

/** Types a line, finished at once by Continue, and only the next press of it reads on: the battle behind stays the player's. */
export const Reading: Story = {
    args: { said: greeting.says!.slice(0, 2), before: 1, isAlone: true, waits: "reading", onPlay: fn() },
    decorators: [
        (Shown) => (
            <>
                <canvas id="behind" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
                <Shown />
            </>
        ),
    ],
    play: async ({ args, canvasElement }) => {
        const panel = within(canvasElement);
        const typed = (): string => canvasElement.querySelector("#companion [role=log] p:last-child [aria-hidden]")?.textContent ?? "";
        const reads = panel.getByRole("button", { name: "Continue" });
        await userEvent.click(reads);
        await waitFor(() => expect(typed()).toBe(greeting.says![1]!));
        await expect(args.onAnswer).not.toHaveBeenCalled();
        const behind = canvasElement.querySelector("#behind")!;
        const { right, bottom } = behind.getBoundingClientRect();
        await expect(document.elementFromPoint(right - 5, bottom - 5)).toBe(behind);
        await userEvent.click(panel.getByRole("log"));
        await expect(args.onAnswer).not.toHaveBeenCalled();
        await userEvent.click(reads);
        await expect(args.onAnswer).toHaveBeenCalledOnce();
        await userEvent.keyboard("{Enter}");
        await expect(args.onAnswer).toHaveBeenCalledTimes(2);
        await expect(args.onPlay).not.toHaveBeenCalled();
        await userEvent.keyboard(" ");
        await expect(args.onPlay).toHaveBeenCalledOnce();
        await expect(args.onAnswer).toHaveBeenCalledTimes(2);
    },
};

/** Trying for an answer, anything the player does is one. */
export const Trying: Story = {
    args: { said: ["rt: attempt 41", "core restart: attempt 42"], isAlone: true, waits: "anything" },
    play: async ({ args, canvasElement }) => {
        await expect(within(canvasElement).queryByRole("button")).toBeNull();
        await userEvent.keyboard("{Shift}");
        await expect(args.onAnswer).not.toHaveBeenCalled();
        await userEvent.keyboard("x");
        await expect(args.onAnswer).toHaveBeenCalledOnce();
    },
};

/** Answered with a try still being typed, it says how far that had got, to be cut off there. */
export const CutOff: Story = {
    args: { said: ["rt: attempt 41", "core restart: ".repeat(30)], before: 1, isAlone: true, waits: "anything" },
    play: async ({ args, canvasElement }) => {
        const typed = (): number =>
            canvasElement.querySelector("#companion [role=log] p:nth-child(2) [aria-hidden]")?.textContent?.length ?? 0;
        await waitFor(() => expect(typed()).toBeGreaterThan(5));
        const before = typed();
        await userEvent.click(canvasElement.querySelector("#veil")!);
        const [letters] = mocked(args.onAnswer).mock.calls[0]!;
        await expect(letters).toBeGreaterThanOrEqual(before);
        await expect(letters).toBeLessThanOrEqual(typed());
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
