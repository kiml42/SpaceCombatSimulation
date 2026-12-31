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
        const at = { clientX: left + width / 2, clientY: top + height / 2, pointerType: "mouse", isPrimary: true };
        await fireEvent.pointerDown(veil, { ...at, button: 0 });
        await expect(ordered).not.toHaveBeenCalled();
        await fireEvent.pointerDown(veil, { ...at, button: 2 });
        await expect(ordered).toHaveBeenCalledOnce();
        await expect(args.onAnswer).toHaveBeenCalledOnce();
        // The browser's own menu stays away.
        await expect(await fireEvent.contextMenu(veil)).toBe(false);
    },
};

/** The Redesign button works through the veil while the last line is up, rather than the click only reading that. */
export const Redesigning: Story = {
    args: { said: redesigning.says!.slice(-1), before: 1, waits: "reading", passes: true },
    decorators: [
        (Shown) => (
            <>
                <button id="redesign" style={{ position: "absolute", right: 0, bottom: 0 }}>
                    Redesign
                </button>
                <Shown />
            </>
        ),
    ],
    play: async ({ args, canvasElement }) => {
        const redesigned = fn();
        const button = canvasElement.querySelector("#redesign")!;
        button.addEventListener("click", redesigned);
        const { left, top, width, height } = button.getBoundingClientRect();
        await fireEvent.click(canvasElement.querySelector("#veil")!, { clientX: left + width / 2, clientY: top + height / 2 });
        await expect(redesigned).toHaveBeenCalledOnce();
        // The page reads the line as it opens the editor.
        await expect(args.onAnswer).not.toHaveBeenCalled();
    },
};

/** The view behind can be zoomed and moved while a line waits, without reading it. */
export const LookingRound: Story = {
    args: { said: greeting.says!.slice(0, 1), before: 1, waits: "reading" },
    decorators: Ordering.decorators!,
    play: async ({ args, canvasElement }) => {
        const zoomed = fn();
        const dragged = fn();
        const behind = canvasElement.querySelector("#behind")!;
        behind.addEventListener("wheel", (event) => zoomed((event as WheelEvent).deltaY));
        behind.addEventListener("pointerdown", (event) => dragged((event as PointerEvent).pointerId));
        const veil = canvasElement.querySelector("#veil")!;
        const { left, top, width, height } = veil.getBoundingClientRect();
        const at = { clientX: left + width / 2, clientY: top + height / 2 };
        // Kept from scrolling the page.
        await expect(await fireEvent.wheel(veil, { ...at, deltaY: 120 })).toBe(false);
        await expect(zoomed).toHaveBeenCalledWith(120);
        const mouse = { ...at, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0 };
        await fireEvent.pointerDown(veil, mouse);
        await expect(dragged).not.toHaveBeenCalled();
        await fireEvent.pointerMove(veil, { ...mouse, clientX: at.clientX + 30 });
        await expect(dragged).toHaveBeenCalledWith(1);
        await fireEvent.click(veil, at);
        // Two fingers down are a pinch at once.
        await fireEvent.pointerDown(veil, { ...at, pointerId: 2, pointerType: "touch", isPrimary: true });
        await fireEvent.pointerDown(veil, { ...at, pointerId: 3, pointerType: "touch", isPrimary: false });
        await expect(dragged).toHaveBeenCalledTimes(3);
        await expect(args.onAnswer).not.toHaveBeenCalled();
        await fireEvent.pointerDown(veil, mouse);
        await fireEvent.click(veil, at);
        await expect(args.onAnswer).toHaveBeenCalledOnce();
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
