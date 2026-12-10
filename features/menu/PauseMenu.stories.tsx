import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, fn, userEvent, within } from "storybook/test";
import { PauseMenu, type PauseMenuHandle, type PauseMenuProps } from "./PauseMenu";

interface PageProps extends PauseMenuProps {
    /** Done by the page's own Open another, through the menu. */
    readonly onward?: () => void;
}

function Page({ onward = () => {}, ...props }: PageProps) {
    const menu = useRef<PauseMenuHandle>(null);
    return (
        <>
            <PauseMenu
                ref={menu}
                {...props}
                actions={[...(props.actions ?? []), { id: "newPage", label: "New page", onSelect: () => menu.current?.leave(onward) }]}
            />
            <button onClick={() => menu.current?.leave(onward)}>Open another</button>
        </>
    );
}

/** The menu on a page of its own, with a main menu to leave for. */
function OnPage(props: PageProps) {
    const router = createMemoryRouter(
        [
            { path: "/", element: <h1>Main menu</h1> },
            { path: "/page", element: <Page {...props} /> },
        ],
        { initialEntries: ["/page"] },
    );
    return <RouterProvider router={router} />;
}

const resume = fn();

const meta = {
    component: OnPage,
    args: {
        title: "Paused",
        pause: fn(() => resume),
        actions: [{ id: "restart", label: "Restart", onSelect: fn() }],
        keys: [{ keys: "Space", does: "Pause, or play" }],
    },
} satisfies Meta<typeof OnPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PausesAndResumes: Story = {
    play: async ({ canvas, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Menu" }));
        const menu = canvas.getByRole("dialog", { name: "Paused" });
        await expect(args.pause).toHaveBeenCalledOnce();
        await userEvent.click(within(menu).getByRole("button", { name: "Restart" }));
        await expect(resume).toHaveBeenCalled();
        await expect(args.actions![0]!.onSelect).toHaveBeenCalledOnce();
        await expect(canvas.queryByRole("dialog")).toBeNull();
    },
};

export const EscapeOpensAndCloses: Story = {
    play: async ({ canvas }) => {
        await userEvent.keyboard("{Escape}");
        await expect(await canvas.findByRole("dialog", { name: "Paused" })).toBeVisible();
        await userEvent.keyboard("{Escape}");
        await expect(canvas.queryByRole("dialog")).toBeNull();
    },
};

export const Keys: Story = {
    play: async ({ canvas }) => {
        await userEvent.keyboard("?");
        const keys = await canvas.findByRole("dialog", { name: "Keys and mouse" });
        await expect(keys).toHaveTextContent("Pause, or play");
        await userEvent.click(within(keys).getByRole("button", { name: "Back" }));
        await expect(canvas.getByRole("dialog", { name: "Paused" })).toBeVisible();
    },
};

export const AsksBeforeLeavingUnsaved: Story = {
    args: { title: "Ship editor", pause: fn(() => resume), unsaved: { what: "Probe", save: fn() } },
    play: async ({ canvas, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Menu" }));
        await userEvent.click(canvas.getByRole("button", { name: "Main menu" }));
        const asking = canvas.getByRole("dialog", { name: "Unsaved changes" });
        await expect(asking).toHaveTextContent("Probe has changes that are not saved.");
        await userEvent.click(within(asking).getByRole("button", { name: "Save and leave" }));
        await expect(args.unsaved!.save).toHaveBeenCalledOnce();
        await expect(await canvas.findByRole("heading", { name: "Main menu" })).toBeVisible();
    },
};

export const AsksBeforeOpeningAnother: Story = {
    args: { title: "Fleet editor", unsaved: { what: "Line of Battle", save: fn() }, onward: fn() },
    play: async ({ canvas, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Open another" }));
        const asking = canvas.getByRole("dialog", { name: "Unsaved changes" });
        await userEvent.click(within(asking).getByRole("button", { name: "Cancel" }));
        // Cancelled, the menu closes rather than going back to its main list, and nothing is done.
        await expect(canvas.queryByRole("dialog")).toBeNull();
        await expect(args.onward).not.toHaveBeenCalled();

        await userEvent.click(canvas.getByRole("button", { name: "Open another" }));
        await userEvent.click(canvas.getByRole("button", { name: "Leave without saving" }));
        await expect(args.onward).toHaveBeenCalledOnce();
        await expect(args.unsaved!.save).not.toHaveBeenCalled();
        // Still on the page: the question led on to what the page asked, not the main menu.
        await expect(canvas.getByRole("button", { name: "Menu" })).toBeVisible();

        // The same from one of the menu's own actions.
        await userEvent.click(canvas.getByRole("button", { name: "Menu" }));
        await userEvent.click(canvas.getByRole("button", { name: "New page" }));
        await userEvent.click(within(canvas.getByRole("dialog", { name: "Unsaved changes" })).getByRole("button", { name: "Cancel" }));
        await expect(canvas.queryByRole("dialog")).toBeNull();
        await expect(args.onward).toHaveBeenCalledOnce();

        // The main menu still leads to the main menu after it.
        await userEvent.click(canvas.getByRole("button", { name: "Menu" }));
        await userEvent.click(canvas.getByRole("button", { name: "Main menu" }));
        await userEvent.click(canvas.getByRole("button", { name: "Leave without saving" }));
        await expect(await canvas.findByRole("heading", { name: "Main menu" })).toBeVisible();
    },
};

export const OpensAnotherWhenNothingIsUnsaved: Story = {
    args: { title: "Fleet editor", onward: fn() },
    play: async ({ canvas, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Open another" }));
        await expect(args.onward).toHaveBeenCalledOnce();
        await expect(canvas.queryByRole("dialog")).toBeNull();
    },
};

export const ClickOutsideCloses: Story = {
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Menu" }));
        const menu = canvas.getByRole("dialog", { name: "Paused" });
        const box = menu.getBoundingClientRect();
        // Inside its box, on its padding, it stays.
        await userEvent.pointer({ keys: "[MouseLeft]", target: menu, coords: { clientX: box.left + 3, clientY: box.top + 3 } });
        await expect(menu).toBeVisible();
        await userEvent.pointer({ keys: "[MouseLeft]", target: menu, coords: { clientX: box.left - 20, clientY: box.top - 20 } });
        await expect(canvas.queryByRole("dialog")).toBeNull();
    },
};
