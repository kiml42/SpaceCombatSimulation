import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { PROLOGUE_STEPS } from "~/scenarios/prologue";
import { Companion } from "./Companion";

const step = (name: string) => PROLOGUE_STEPS.find((each) => each.name === name)!;
const waking = step("waking");
const redesigning = step("redesigning");

const meta = {
    component: Companion,
    args: { said: waking.says!, onAnswer: fn() },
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

/** Types what it says, all of it at once when clicked, and only then takes an answer. */
export const Waking: Story = {
    args: { answer: waking.answer! },
    play: async ({ args, canvasElement }) => {
        const panel = within(canvasElement);
        await expect(panel.queryByRole("button", { name: waking.answer! })).toBeNull();
        await userEvent.click(panel.getByRole("region", { name: "Companion" }));
        await waitFor(() => expect(panel.getByRole("log")).toHaveTextContent(waking.says!.at(-1)!));
        await userEvent.click(await panel.findByRole("button", { name: waking.answer! }));
        await expect(args.onAnswer).toHaveBeenCalledOnce();
    },
};

/** Gone back to a step, what was said by then is there already. */
export const GoneBack: Story = {
    args: { said: [...waking.says!, ...redesigning.says!], before: waking.says!.length, ask: redesigning.asks! },
    play: async ({ canvasElement }) => {
        await expect(within(canvasElement).getByRole("log")).toHaveTextContent(waking.says!.at(-1)!);
    },
};

/** What it asks for stays in view under what it says, however long that has got. */
export const Asking: Story = {
    args: { said: [...waking.says!, ...redesigning.says!, ...redesigning.says!, ...redesigning.says!], ask: redesigning.asks! },
    play: async ({ canvasElement }) => {
        const panel = within(canvasElement);
        await expect(panel.getByText(redesigning.asks!)).toBeVisible();
        await expect(panel.queryByRole("button")).toBeNull();
    },
};
