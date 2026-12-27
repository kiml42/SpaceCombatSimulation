import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { SavedCampaign } from "~/campaign/save";
import { CampaignStore } from "./CampaignStore";
import { CampaignStoreContext } from "./CampaignStoreContext";
import { ExportKept } from "./ExportKept";
import { memoryKeep } from "./keep";
import { memoryTabs } from "./tabs";

const KEPT: SavedCampaign = {
    game: "",
    scene: "prologue",
    steps: [],
    begun: [],
    now: { at: 7, battle: new Uint8Array([1, 2]) },
    orders: {},
};
const shown = (kept: SavedCampaign | null): void =>
    void render(
        <CampaignStoreContext value={new CampaignStore(memoryKeep(kept), memoryTabs()())}>
            <ExportKept />
        </CampaignStoreContext>,
    );

test("hands over a file of what is kept", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    shown(KEPT);
    fireEvent.click(screen.getByRole("button", { name: "Export to a file" }));
    await vi.waitFor(() => expect(click).toHaveBeenCalledOnce());
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe("prologue.campaign.json");
    click.mockRestore();
});

test("says so where it could not", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    shown(null);
    fireEvent.click(screen.getByRole("button", { name: "Export to a file" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn't be exported");
    error.mockRestore();
});
