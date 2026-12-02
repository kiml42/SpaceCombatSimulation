import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect } from "storybook/test";
import { GenerationProgress } from "./GenerationProgress";

/** A generation under way, its last match back `ago` ms before the story was shown. */
function Shown({ ago }: { readonly ago: number }) {
    const [at] = useState(() => Date.now() - ago);
    return (
        <div style={{ width: "22rem" }}>
            <GenerationProgress id="progress" generation={3} fought={{ done: 24, of: 30, at }} />
        </div>
    );
}

const meta = {
    component: Shown,
    tags: ["autodocs"],
    args: { ago: 1000 },
} satisfies Meta<typeof Shown>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Running: Story = {
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Generation 3: match 25 of 30 this generation.")).toBeInTheDocument();
        await expect(canvas.queryByRole("status")).not.toBeInTheDocument();
    },
};

/** Nothing back for a long while: it says so, rather than look as busy as ever. */
export const Stalled: Story = {
    args: { ago: 45_000 },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("status")).toHaveTextContent(/No match has come back for 4\d s/);
    },
};
