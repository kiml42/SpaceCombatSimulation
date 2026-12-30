import type { Meta, StoryObj } from "@storybook/react-vite";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { ObservedStorage, memoryStore } from "~/features/storage/observedStorage";
import { SkirmishProvider } from "~/features/skirmish/SkirmishProvider";
import { StorageProvider } from "~/features/storage/StorageProvider";
import { BLUEPRINTS, CORVETTE } from "~/scenarios/blueprints";
import { newSkirmish, serialiseSkirmish, SKIRMISH_STORAGE_KEY } from "~/scenarios/skirmish";
import { openShipRoute } from "~/editor/handoff";
import { parseBlueprint, serialiseBlueprint, shipFleet } from "~/sim/index";
import { EvolutionProvider } from "./routes/evolution/EvolutionProvider";
import { ROUTES } from "./routes";

/** The whole app at one path, with storage of its own. */
function App({ path, saved = {} }: { readonly path: string; readonly saved?: Record<string, string> }) {
    const router = createMemoryRouter(ROUTES, { initialEntries: [path] });
    return (
        <StorageProvider storage={new ObservedStorage(memoryStore(saved))}>
            <SkirmishProvider>
                <EvolutionProvider>
                    <RouterProvider router={router} />
                </EvolutionProvider>
            </SkirmishProvider>
        </StorageProvider>
    );
}

const meta = {
    component: App,
    parameters: { layout: "fullscreen" },
} satisfies Meta<typeof App>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Start: Story = {
    args: { path: "/" },
    play: async ({ canvas }) => {
        // A first visit is welcomed, once.
        const welcome = await canvas.findByRole("dialog", { name: "Welcome" });
        await userEvent.click(within(welcome).getByRole("button", { name: "Got it" }));
        await expect(canvas.queryByRole("dialog")).toBeNull();
        // The menu is the way out, with no bar over it.
        await expect(canvas.queryByRole("navigation", { name: "Main" })).toBeNull();
        // The Library is a card, saying what it holds.
        const library = within(canvas.getByRole("region", { name: "Sandbox" })).getByRole("link", { name: /^Library/ });
        await expect(library).toHaveAttribute("href", "#/library");
        await expect(library).toHaveTextContent(/ship design and fleet/);
    },
};

export const Menu: Story = {
    args: { path: "/effects" },
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Menu" }));
        const menu = await canvas.findByRole("dialog", { name: "Paused" });
        await userEvent.click(within(menu).getByRole("button", { name: "Main menu" }));
        await expect(await canvas.findByRole("heading", { name: "Space Combat Simulation" })).toBeVisible();
    },
};

const kept = newSkirmish(shipFleet(CORVETTE), shipFleet(CORVETTE), 1, undefined, undefined, "Iron Tide");

/** A skirmish kept: the menu offers it, and asks before giving it up for a new one. */
export const StartContinuing: Story = {
    args: { path: "/", saved: { [SKIRMISH_STORAGE_KEY]: JSON.stringify(serialiseSkirmish(kept)) } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("link", { name: /^Continue: Iron Tide/ })).toHaveTextContent("Round 1");
        await userEvent.click(canvas.getByRole("button", { name: "New skirmish" }));
        const dialog = await canvas.findByRole("dialog", { name: "Start a new skirmish?" });
        await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
        await expect(canvas.getByRole("link", { name: /^Continue: Iron Tide/ })).toBeVisible();
        await userEvent.click(canvas.getByRole("button", { name: "New skirmish" }));
        await userEvent.click(within(await canvas.findByRole("dialog")).getByRole("button", { name: "Start new" }));
        await expect(await canvas.findByRole("heading", { name: "New skirmish" })).toBeVisible();
    },
};

const [stock] = Object.values(BLUEPRINTS);

export const Library: Story = {
    args: {
        path: "/library",
        saved: {
            "scs2d.ship.My ships/Probe": JSON.stringify(serialiseBlueprint({ ...stock!, name: "Probe" })),
            "scs2d.help.ship": "seen",
        },
    },
    play: async ({ canvas }) => {
        const ships = canvas.getByRole("region", { name: "Ships" });
        // Grouped, the group says whose each is: the player's first.
        await expect(ships).toHaveTextContent(/^ShipsMy shipsProbe/);
        await expect(ships).not.toHaveTextContent(/saved|stock(?!\))/);
        // Fleets alike: the game's under their designs' category.
        const fleets = canvas.getByRole("region", { name: "Fleets" });
        await expect(fleets).toBeVisible();
        await expect(fleets).toHaveTextContent(/Star WarsImperial Fleet/);
        // It says what it is, and its ? says more.
        await expect(canvas.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
        await expect(canvas.getByText(/^Every ship design and fleet, the game's and yours/)).toBeVisible();
        await expect(canvas.queryByRole("dialog")).toBeNull();
        await userEvent.click(canvas.getByRole("button", { name: "What the Library holds" }));
        const help = await canvas.findByRole("dialog", { name: "What the Library holds" });
        await expect(help).toHaveTextContent(/saving in the ship editor or the fleet editor puts it here/);
        await userEvent.click(within(help).getByRole("button", { name: "Got it" }));
        await expect(canvas.queryByRole("dialog")).toBeNull();
    },
};

/** The filter narrows both lists, and says when it leaves one empty. */
export const LibraryFilter: Story = {
    args: Library.args,
    play: async ({ canvas }) => {
        const ships = canvas.getByRole("region", { name: "Ships" });
        const fleets = canvas.getByRole("region", { name: "Fleets" });
        const filter = canvas.getByRole("searchbox", { name: "Filter" });
        await userEvent.type(filter, "probe");
        await expect(within(ships).getAllByRole("listitem")).toHaveLength(1);
        await expect(ships).toHaveTextContent("My shipsProbe");
        await expect(within(fleets).queryAllByRole("listitem")).toHaveLength(0);
        await expect(fleets).toHaveTextContent("No fleets match “probe”.");

        // By category too.
        await userEvent.clear(filter);
        await userEvent.type(filter, "my ships");
        await expect(within(ships).getAllByRole("listitem")).toHaveLength(1);
        await expect(ships).toHaveTextContent("My shipsProbe");

        await userEvent.clear(filter);
        await userEvent.type(filter, "Line of Battle");
        await expect(within(fleets).getByText("Line of Battle")).toBeVisible();
        await expect(ships).toHaveTextContent("No ships match “Line of Battle”.");

        await userEvent.clear(filter);
        await expect(within(ships).getAllByRole("listitem").length).toBeGreaterThan(1);
        await expect(within(fleets).getAllByRole("listitem").length).toBeGreaterThan(0);
    },
};

export const LibraryEdit: Story = {
    args: Library.args,
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Edit Probe" }));
        await expect(await canvas.findByRole("combobox", { name: "Ship" })).toHaveDisplayValue("Probe");
    },
};

export const LibraryTest: Story = {
    args: Library.args,
    play: async ({ canvas, canvasElement }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Test in Simulator: Probe" }));
        await waitFor(() => expect(canvasElement.querySelector("#fleetSlots option:checked")?.textContent).toMatch(/^Probe/));
        // Named as its library entry, not as though it came from an editor.
        await expect(canvasElement.querySelector("#fleetSlots option:checked")?.textContent).not.toMatch(/from the editor/);
        // Set against an opponent, so Fight is a fight.
        await waitFor(() => expect(canvas.getAllByRole("combobox", { name: /^Side \d+$/ })).toHaveLength(2));
        await expect(canvas.queryByText(/One side has nothing to fight/)).toBeNull();
        // Opened from the Library, it offers the way back.
        await expect(canvas.getByRole("button", { name: "Back to Library" })).toBeInTheDocument();
    },
};

export const LibraryTestFleet: Story = {
    args: Library.args,
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Test in Simulator: Line of Battle" }));
        await waitFor(() => expect(canvas.getAllByRole("combobox", { name: /^Side \d+$/ })).toHaveLength(2));
        await expect(canvas.getByRole("combobox", { name: "Side 1" })).toHaveDisplayValue(/^Line of Battle(?!.*from the editor)/);
        // Alone, it is pointed at Add fleet.
        await userEvent.click(canvas.getByRole("button", { name: "Take side 2 out" }));
        await expect(canvas.getByRole("button", { name: "Fight" })).toHaveAccessibleDescription(/Add fleet, above, sets another/);
    },
};

export const NotFound: Story = {
    args: { path: "/nowhere" },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("There is no page here.")).toBeVisible();
    },
};

export const Battle: Story = {
    args: { path: "/simulator" },
    play: async ({ canvas }) => {
        const readout = canvas.getByLabelText("Battle time");
        // Starting the renderer and drawing the first frame can take over a second without graphics hardware.
        await waitFor(() => expect(readout).toHaveTextContent(/step [1-9]/), { timeout: 15_000 });
        await userEvent.click(canvas.getByRole("button", { name: "Pause" }));
        await expect(canvas.getByRole("button", { name: "Play" })).toBeVisible();
        await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Scenario" }), "Swarm");
        await expect(canvas.getByRole("combobox", { name: "Scenario" })).toHaveDisplayValue("Swarm");
        await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Variant" }), "300 fighters");
        await expect(canvas.getByRole("combobox", { name: "Variant" })).toHaveDisplayValue("300 fighters");
    },
};

export const CustomBattle: Story = {
    args: { path: "/simulator" },
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Custom" }));
        const panel = canvas.getByRole("complementary", { name: "Custom battle" });
        await expect(within(panel).getByRole("button", { name: "Fight" })).toBeDisabled();
        await userEvent.click(within(panel).getByRole("button", { name: "Add fleet" }));
        await expect(within(panel).getByRole("button", { name: "Fight" })).toBeEnabled();
        await expect(within(panel).getByRole("combobox", { name: "Side 1" })).toBeVisible();
    },
};

export const Fleet: Story = {
    args: { path: "/fleet" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("combobox", { name: "Fleet" })).toHaveDisplayValue("Line of Battle");
        await expect(canvas.getByRole("row", { name: /^ships/ })).toHaveTextContent("ships5");
        await userEvent.click(canvas.getByRole("button", { name: "Add saved ship ▾" }));
        // The fleet's own copy first, then the library's.
        await userEvent.click(canvas.getAllByRole("menuitem", { name: "Corvette" })[0]!);
        await expect(canvas.getByRole("heading", { name: "Ship: Corvette" })).toBeVisible();
        await expect(canvas.getByRole("row", { name: /^ships/ })).toHaveTextContent("ships6");
        await userEvent.click(canvas.getByRole("button", { name: "Undo" }));
        await expect(canvas.getByRole("row", { name: /^ships/ })).toHaveTextContent("ships5");
    },
};

export const Ship: Story = {
    args: { path: "/ship", saved: { "scs2d.help.ship": "seen" } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("combobox", { name: "Ship" })).toHaveDisplayValue("Corvette");
        await waitFor(() => expect(canvas.getByRole("row", { name: /^Burn/ })).toBeVisible());
        await userEvent.click(canvas.getByRole("button", { name: /^Tank \d/ }));
        await expect(canvas.getByRole("heading", { name: "Selected module" })).toBeVisible();
        await expect(canvas.getByRole("combobox", { name: "kind" })).toHaveDisplayValue("tank");
        await userEvent.click(canvas.getByRole("button", { name: "Undo" }));
        await expect(canvas.queryByRole("heading", { name: "Selected module" })).toBeNull();
        // With nothing selected, the selection's panel is gone; the modules to add stay put.
        await expect(canvas.queryByRole("complementary", { name: "Selected" })).toBeNull();
        await expect(canvas.getByRole("button", { name: /^Tank \d/ })).toBeVisible();
    },
};

/** The ship editor the first time: what it is, and the tutorial that starts from it on a blank ship. */
export const ShipTutorial: Story = {
    args: { path: "/ship" },
    play: async ({ canvas }) => {
        const help = await canvas.findByRole("dialog", { name: "Designing a ship" });
        await userEvent.click(within(help).getByRole("button", { name: /^Start (the tutorial|on a new ship)$/ }));
        const step = await canvas.findByRole("dialog", { name: "Add a core" });
        await expect(step).toHaveTextContent("Step 1 of 8");
        await expect(canvas.getByRole("combobox", { name: "Ship" })).toHaveDisplayValue(/^New ship/);
        await userEvent.click(canvas.getByRole("button", { name: /^Core / }));
        // Ticked off, and waiting for Next rather than moving on.
        await expect(canvas.getByRole("checkbox", { name: "It has a core" })).toBeChecked();
        await userEvent.click(within(step).getByRole("button", { name: "Next" }));
        await expect(await canvas.findByRole("dialog", { name: "Add an engine behind the core" })).toHaveTextContent("Step 2 of 8");
        await userEvent.click(canvas.getByRole("button", { name: "End" }));
        await expect(canvas.queryByRole("dialog", { name: "Add an engine behind the core" })).toBeNull();
    },
};

/** A first ship from nothing, from a skirmish's fleet: straight into the tutorial, with no help to read first. */
export const FirstShipTutorial: Story = {
    args: { path: "/skirmish", saved: { "scs2d.help.skirmish": "seen", "scs2d.help.fleet": "seen" } },
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Start: build your fleet" }));
        await userEvent.click(await canvas.findByRole("button", { name: "Add new ship" }));
        // A skirmish adds its budget steps to the eight.
        await expect(await canvas.findByRole("dialog", { name: "Add a core" })).toHaveTextContent("Step 1 of 12");
        await expect(canvas.queryByRole("dialog", { name: "Designing a ship" })).toBeNull();
    },
};

/** An engine out on a boom, past the core's dashed circle: what reach is, once, the first time. */
const FAR_ENGINE = parseBlueprint({
    formatVersion: 2,
    name: "Far engine",
    modules: [
        { kind: "core", x: 0, y: 0, length: 3, width: 3 },
        { kind: "structure", x: -21.5, y: 0, length: 40, width: 2 },
        { kind: "engine", x: -41.5, y: 0, angle: 180, length: 1.5, width: 2 },
    ],
});

export const ReachTip: Story = {
    args: {
        path: openShipRoute("My ships/Far engine"),
        saved: { "scs2d.help.ship": "seen", "scs2d.ship.My ships/Far engine": JSON.stringify(serialiseBlueprint(FAR_ENGINE)) },
    },
    play: async ({ canvas }) => {
        const tip = await canvas.findByRole("dialog", { name: "Out of the core's reach" });
        await expect(tip).not.toHaveTextContent(/Step \d/);
        await userEvent.click(within(tip).getByRole("button", { name: "Got it" }));
        await expect(canvas.queryByRole("dialog", { name: "Out of the core's reach" })).toBeNull();
    },
};

/** The main menu, the setup screen and the fleet editor, their help already seen. */
const SEEN_HELP = {
    "scs2d.help.welcome": "seen",
    "scs2d.help.skirmish": "seen",
    "scs2d.help.fleet": "seen",
    "scs2d.help.fleetMore": "seen",
    "scs2d.help.ship": "seen",
};

export const Skirmish: Story = {
    args: { path: "/skirmish", saved: SEEN_HELP },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("combobox", { name: "Enemy fleet" })).not.toBeVisible();
        await expect(canvas.getByRole("combobox", { name: "Enemy" })).toHaveDisplayValue(/./);
        await waitFor(() => expect(canvas.getByText(/^Next, build your fleet/)).toHaveTextContent("within a budget of"));
        // A fleet is built next, in the fleet editor.
        await userEvent.click(canvas.getByRole("button", { name: "Start: build your fleet" }));
        await expect(await canvas.findByRole("button", { name: "Add new ship" })).toBeVisible();
    },
};

/** The first time, how a skirmish works opens by itself; ? brings it back. */
export const SkirmishHelp: Story = {
    args: { path: "/skirmish" },
    play: async ({ canvas }) => {
        const help = await canvas.findByRole("dialog", { name: "How a skirmish works" });
        await expect(help).toHaveTextContent("every time you beat it, it evolves to counter your fleet");
        await userEvent.click(within(help).getByRole("button", { name: "Got it" }));
        await expect(canvas.queryByRole("dialog")).toBeNull();
        await userEvent.click(canvas.getByRole("button", { name: "How a skirmish works" }));
        await expect(canvas.getByRole("dialog", { name: "How a skirmish works" })).toBeVisible();
    },
};

/** The first fleet of a skirmish: how to build one opens by itself; ? beside the menu brings it back. */
export const FleetHelp: Story = {
    args: { path: "/skirmish", saved: { "scs2d.help.skirmish": "seen" } },
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Start: build your fleet" }));
        const help = await canvas.findByRole("dialog", { name: "Building your fleet" });
        await expect(help).toHaveTextContent("For now, it needs a ship. Click Add new ship to design one.");
        await userEvent.click(within(help).getByRole("button", { name: "Got it" }));
        await expect(canvas.queryByRole("dialog")).toBeNull();
        await userEvent.click(canvas.getByRole("button", { name: "Building your fleet" }));
        await expect(canvas.getByRole("dialog", { name: "Building your fleet" })).toBeVisible();
    },
};

/** Setting a skirmish up, the menu button only goes back. */
export const SkirmishSetupBack: Story = {
    args: { path: "/skirmish", saved: SEEN_HELP },
    play: async ({ canvas }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Menu" }));
        await expect(canvas.queryByRole("dialog")).toBeNull();
        await expect(await canvas.findByRole("heading", { name: "Space Combat Simulation" })).toBeVisible();
    },
};

export const Effects: Story = {
    args: { path: "/effects" },
    play: async ({ canvas }) => {
        await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Effect" }), "Beams");
        await expect(canvas.getByText(/^Four hull beams/)).toBeVisible();
        await userEvent.click(canvas.getByRole("button", { name: "Pause" }));
        await expect(canvas.getByRole("button", { name: "Play" })).toBeVisible();
        await userEvent.keyboard(" ");
        await expect(canvas.getByRole("button", { name: "Pause" })).toBeVisible();
        await userEvent.keyboard(".");
        await expect(canvas.getByRole("button", { name: "Play" })).toBeVisible();
    },
};

export const Evolution: Story = {
    args: { path: "/evolution" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("listbox", { name: /ships and fleets the run starts from/ })).toBeVisible();
        await userEvent.click(canvas.getByRole("button", { name: "Start" }));
        await expect(canvas.getByRole("button", { name: "Run" })).toHaveAttribute("aria-pressed", "true");
        await waitFor(() => expect(canvas.getByText("running")).toBeVisible());
        // Starting again would throw the run away, so it asks first.
        await userEvent.click(canvas.getByRole("button", { name: "Start again" }));
        const asking = await within(document.body).findByRole("dialog", { name: "Start again?" });
        await userEvent.click(within(asking).getByRole("button", { name: "Cancel" }));
        await expect(canvas.getByText("running")).toBeVisible();
        await userEvent.click(canvas.getByRole("button", { name: "Stop" }));
        // Stopped, the run is kept on screen and Start no longer asks.
        await expect(canvas.getByRole("button", { name: "Start" })).toBeVisible();
    },
};
