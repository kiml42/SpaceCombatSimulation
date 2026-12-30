import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent } from "storybook/test";
import { WarningList, type WarningItem } from "./WarningList";

/** A list whose boxes change what it shows, as a design ignoring its warnings does. */
function Ignoring() {
    const [items, setItems] = useState<readonly WarningItem[]>([
        { key: "gun", text: "module 3 (turret) can only point where its own ship is in the way, so it will never fire", ignored: false },
        { key: "turn", text: "it cannot turn to port, so once it turns to starboard it cannot stop: it spins", ignored: false },
    ]);
    return (
        <WarningList
            items={items}
            onIgnore={(keys, ignore) => setItems(items.map((item) => (keys.includes(item.key) ? { ...item, ignored: ignore } : item)))}
        />
    );
}

const meta = {
    component: Ignoring,
    tags: ["autodocs"],
} satisfies Meta<typeof Ignoring>;

export default meta;
type Story = StoryObj<typeof meta>;

export const IgnoreOneThenAll: Story = {
    play: async ({ canvas }) => {
        const push = canvas.getByRole("checkbox", { name: /Ignore: module 3/ });
        const all = canvas.getByRole("checkbox", { name: "Ignore them all" });
        await userEvent.click(push);
        await expect(push).toBeChecked();
        await expect(all).not.toBeChecked();
        await userEvent.click(all);
        await expect(canvas.getByRole("checkbox", { name: /Ignore: it cannot turn/ })).toBeChecked();
        await expect(all).toBeChecked();
        await userEvent.click(all);
        await expect(push).not.toBeChecked();
    },
};
