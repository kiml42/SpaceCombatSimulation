import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, mocked, userEvent, waitFor, within } from "storybook/test";
import { ObservedStorage, memoryStore } from "~/features/storage/observedStorage";
import { StorageProvider } from "~/features/storage/StorageProvider";
import { comingDown, heldBattle, shipIntegrity, shipMetal, stillToBuild } from "~/editor/battleShip";
import { Flashes } from "~/render/flashes";
import { fromFrame, toFrame } from "~/render/frame";
import { sidesOf } from "~/render/teams";
import { REFITTED, refitting } from "~/scenarios/mending";
import { capture, moduleCentre, Snapshot } from "~/sim/index";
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
        await waitFor(() => expect(canvasElement.querySelector("#refit")).toHaveTextContent("1 module added (green)"));
        // The drawing no longer showing it, nor are its colours told of.
        await userEvent.click(editor.getByRole("button", { name: "Refit" }));
        await waitFor(() => expect(canvasElement.querySelector("#refit")).not.toHaveTextContent("green"));
        await userEvent.click(editor.getByRole("button", { name: "Refit" }));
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

/** Left as it was with a part of it gone, that is shown as to be built, and it is sent back to have it built. */
export const PartGone: Story = {
    args: { integrity: new Map([["1", 0]]), unbuilt: new Map([["1", "gone"]]) },
    play: async ({ args, canvasElement }) => {
        await expect(canvasElement.querySelector("#refit")).toHaveTextContent(/^1 module added \(green\)$/);
        await expect(canvasElement.querySelector("#refitDamage")).toBeNull();
        await userEvent.click(within(canvasElement).getByRole("button", { name: "Done" }));
        await expect(args.onDone).toHaveBeenCalledOnce();
    },
};

const battle = refitting();
const seen = capture(new Snapshot(), battle.world, battle.ships, battle.projectiles, battle.beams, battle.wells);
const ship = seen.ships[0]!;

/** In a battle, whose view swings to where this has the ship before it comes up, and back once it is done with. */
export const InABattle: Story = {
    args: {
        integrity: shipIntegrity(ship),
        battle: heldBattle(seen, ship, { flashes: new Flashes(), light: undefined, sides: sidesOf([]), moving: { x: 0, y: 0 } }),
        onSwing: fn(() => Promise.resolve()),
    },
    play: async ({ args, canvasElement }) => {
        const dialog = canvasElement.querySelector<HTMLElement>("#refitEditor")!;
        await waitFor(() => expect(dialog).toHaveAttribute("data-away", "false"));
        const swings = mocked(args.onSwing!).mock.calls;
        await expect(swings).toHaveLength(1);
        const seat = swings[0]![0];
        await expect(seat!.scale).toBeGreaterThan(0);
        await userEvent.click(within(canvasElement).getByRole("button", { name: "Cancel" }));
        await expect(dialog).toHaveAttribute("data-away", "true");
        await waitFor(() => expect(args.onCancel).toHaveBeenCalledOnce());
        await expect(swings.slice(1)).toEqual([[seat, true], [null]]);
    },
};

/** Part way through a refit, a module still to come down is kept by clicking it. */
export const PartWayThrough: Story = {
    args: { ...InABattle.args, leftOn: comingDown(ship), unbuilt: stillToBuild(ship), onSwing: fn(() => Promise.resolve()) },
    play: async ({ args, canvasElement }) => {
        await waitFor(() => expect(canvasElement.querySelector("#refitEditor")).toHaveAttribute("data-away", "false"));
        const refit = canvasElement.querySelector("#refit")!;
        await expect(refit).toHaveTextContent("2 modules added (green), 2 removed (dashed)");
        // Where the engine is on the page, by where the battle's view was told to have the ship.
        const seat = mocked(args.onSwing!).mock.calls[0]![0]!;
        const engine = moduleCentre(comingDown(ship).find(({ part }) => part.kind === "engine")!.part);
        const at = fromFrame(args.battle!.frame, engine.x, engine.y);
        const across = toFrame(seat, at.x, at.y);
        const view = canvasElement.querySelector("#refitView")!;
        // A pointer that isn't real can't be captured.
        view.setPointerCapture = () => {};
        const press = { clientX: seat.left + across.x * seat.scale, clientY: seat.top - across.y * seat.scale };
        await userEvent.pointer([{ keys: "[MouseLeft]", target: view, coords: press }]);
        await waitFor(() => expect(refit).toHaveTextContent("1 removed"));
        await userEvent.click(within(canvasElement).getByRole("button", { name: "Undo" }));
        await waitFor(() => expect(refit).toHaveTextContent("2 removed"));
    },
};

const add = async (canvas: HTMLElement, kind: string): Promise<void> => {
    await waitFor(() => expect(canvas.querySelector("#refitEditor")).toHaveAttribute("data-away", "false"));
    await userEvent.click(tile(canvas, kind));
};

/** With too little metal aboard for what is added, it is warned of with the rest, to ignore, and can still be sent. */
export const TooLittleMetal: Story = {
    args: { ...InABattle.args, metal: { ...shipMetal(ship), aboard: 0 }, onSwing: fn(() => Promise.resolve()) },
    play: async ({ canvasElement }) => {
        await add(canvasElement, "structure");
        const warning = await within(canvasElement).findByRole("checkbox", { name: /Not enough metal to finish this/ });
        await userEvent.click(warning);
        await waitFor(() => expect(warning).toBeChecked());
        await expect(canvasElement.querySelector("#refitMetal")).toHaveTextContent("/ 0 t");
    },
};

/** With plenty aboard, it shows how much of it the refit uses. */
export const PlentyOfMetal: Story = {
    args: { ...InABattle.args, metal: { ...shipMetal(ship), aboard: 1e5 }, onSwing: fn(() => Promise.resolve()) },
    play: async ({ canvasElement }) => {
        await add(canvasElement, "structure");
        await waitFor(() => expect(canvasElement.querySelector("#refitMetal")).toHaveTextContent("/ 100 t"));
        await expect(canvasElement.querySelector("#warnings")).not.toHaveTextContent("metal");
    },
};

/** Changing what a part is told to do takes no work; changing how it is made says it will be rebuilt, until it is changed back. */
export const RebuiltForASetting: Story = {
    args: { ...InABattle.args, onSwing: fn(() => Promise.resolve()) },
    play: async ({ args, canvasElement }) => {
        await waitFor(() => expect(canvasElement.querySelector("#refitEditor")).toHaveAttribute("data-away", "false"));
        const seat = mocked(args.onSwing!).mock.calls[0]![0]!;
        const fin = args.blueprint.modules.find((part) => "kind" in part && part.kind === "tank" && part.y === 6.5)!;
        const at = fromFrame(args.battle!.frame, fin.x, fin.y);
        const across = toFrame(seat, at.x, at.y);
        const view = canvasElement.querySelector("#refitView")!;
        // A pointer that isn't real can't be captured.
        view.setPointerCapture = () => {};
        const press = { clientX: seat.left + across.x * seat.scale, clientY: seat.top - across.y * seat.scale };
        await userEvent.pointer([{ keys: "[MouseLeft]", target: view, coords: press }]);
        const set = async (id: string, value: string): Promise<void> => {
            const box = await waitFor(() => {
                const found = canvasElement.querySelector<HTMLInputElement>(id);
                if (found === null) throw new Error(`no ${id}`);
                return found;
            });
            await userEvent.clear(box);
            await userEvent.type(box, value);
        };
        await userEvent.click(await within(canvasElement).findByText("More settings"));
        await set("#propPriority", "7");
        await expect(canvasElement.querySelector("#propPriority")).toHaveValue(7);
        await expect(canvasElement.querySelector("#rebuilt")).toBeNull();
        await expect(canvasElement.querySelector("#refit")).toBeNull();

        await set("#propReinforcement", "2");
        await waitFor(() => expect(canvasElement.querySelector("#rebuilt")).toHaveTextContent("because you changed its reinforcement."));
        await set("#propReinforcement", "1");
        await waitFor(() => expect(canvasElement.querySelector("#rebuilt")).toBeNull());
    },
};

/** Held to what is unlocked, with what is known of but locked there to be seen, and the rest left out. */
export const Locked: Story = {
    args: { unlocked: ["engine"], known: { hullGun: 0.4 } },
    play: async ({ canvasElement }) => {
        await expect(tile(canvasElement, "engine")).toBeEnabled();
        await expect(tile(canvasElement, "hullGun")).toBeDisabled();
        await expect(tile(canvasElement, "hullGun")).toHaveTextContent("🔒");
        await expect(tile(canvasElement, "hullGun")).toHaveTextContent("40% learnt");
        await expect(tile(canvasElement, "claw")).toBeNull();
        // Nor can one be had by turning a module into it.
        await userEvent.click(tile(canvasElement, "engine"));
        const kinds = await waitFor(() => within(canvasElement).getByLabelText("kind"));
        await expect([...kinds.querySelectorAll("option")].map((option) => option.value)).toEqual(["engine"]);
    },
};
