import { describe, expect, test, vi } from "vitest";
import type { SavedCampaign } from "~/campaign/save";
import { CampaignStore, type Holder } from "./CampaignStore";
import { memoryKeep, type Keep } from "./keep";
import { memoryTabs } from "./tabs";

const saved = (at: number): SavedCampaign => ({
    game: "",
    scene: "prologue",
    steps: [],
    begun: [],
    now: { at, battle: new Uint8Array() },
    orders: {},
});
const holder = (last: SavedCampaign | null = null): Holder => ({
    lastSave: () => (last === null ? null : Promise.resolve(last)),
    onSetAside: vi.fn(),
    onSaving: vi.fn(),
});

const twoTabs = (keep: Keep): readonly [CampaignStore, CampaignStore] => {
    const tab = memoryTabs();
    return [new CampaignStore(keep, tab()), new CampaignStore(keep, tab())];
};
const atOf = (kept: SavedCampaign | null | "aside"): number | undefined => (kept === null || kept === "aside" ? undefined : kept.now.at);

describe("the campaign kept", () => {
    test("is loaded once what is being saved has been", async () => {
        const [store] = twoTabs(memoryKeep());
        const mine = holder();
        expect(await store.open(mine)).toBeNull();
        void store.save(mine, Promise.resolve(saved(1)));
        expect((await store.load())?.now.at).toBe(1);
    });

    test("is taken over by the newest tab, once the other has saved", async () => {
        const [first, second] = twoTabs(memoryKeep());
        const [one, two] = [holder(saved(5)), holder()];
        await first.open(one);
        await first.save(one, Promise.resolve(saved(1)));
        expect(atOf(await second.open(two))).toBe(5);
        expect(one.onSetAside).toHaveBeenCalledOnce();
        expect(two.onSetAside).not.toHaveBeenCalled();
        // The first no longer writes over the second.
        await second.save(two, Promise.resolve(saved(6)));
        await first.save(one, Promise.resolve(saved(2)));
        expect((await second.load())?.now.at).toBe(6);
    });

    test("waits for a tab slow to save, which has said that it is", async () => {
        vi.useFakeTimers();
        const [first, second] = twoTabs(memoryKeep(saved(1)));
        const slow = new Promise<SavedCampaign>((resolve) => setTimeout(() => resolve(saved(5)), 10_000));
        await first.open({ ...holder(), lastSave: () => slow });
        const opened = second.open(holder());
        await vi.advanceTimersByTimeAsync(10_000);
        expect(atOf(await opened)).toBe(5);
        vi.useRealTimers();
    });

    test("is not written over by a tab given up on", async () => {
        vi.useFakeTimers();
        const [first, second] = twoTabs(memoryKeep(saved(1)));
        const stuck = new Promise<SavedCampaign>((resolve) => setTimeout(() => resolve(saved(5)), 60_000));
        await first.open({ ...holder(), lastSave: () => stuck });
        const two = holder();
        const opened = second.open(two);
        await vi.advanceTimersByTimeAsync(20_000);
        expect(atOf(await opened)).toBe(1);
        await second.save(two, Promise.resolve(saved(2)));
        await vi.advanceTimersByTimeAsync(60_000);
        expect((await second.load())?.now.at).toBe(2);
        vi.useRealTimers();
    });

    test("goes to the newest of several tabs opened at once", async () => {
        const tab = memoryTabs();
        const keep = memoryKeep(saved(1));
        const holders = [holder(), holder(), holder()];
        const opened = await Promise.all(holders.map((each) => new CampaignStore(keep, tab()).open(each)));
        expect(opened.map(atOf)).toEqual([undefined, undefined, 1]);
        expect(holders.map(({ onSetAside }) => vi.mocked(onSetAside).mock.calls.length)).toEqual([1, 1, 0]);
    });

    test("is saved as its page is left, before another has it", async () => {
        const [first, second] = twoTabs(memoryKeep());
        const one = holder();
        await first.open(one);
        void first.save(one, Promise.resolve(saved(4)));
        first.close(one);
        expect(atOf(await second.open(holder()))).toBe(4);
        expect(one.onSetAside).not.toHaveBeenCalled();
    });

    test("stays thrown away, whatever another tab had of it", async () => {
        const [first, second] = twoTabs(memoryKeep());
        const one = holder(saved(5));
        await first.open(one);
        await second.clear();
        expect(one.onSetAside).toHaveBeenCalledOnce();
        expect(await second.load()).toBeNull();
    });

    test("says when saving fails, and when it works again", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const keep = memoryKeep();
        let full = true;
        const [store] = twoTabs({ ...keep, save: (campaign) => (full ? Promise.reject(new Error("full")) : keep.save(campaign)) });
        const mine = holder();
        await store.open(mine);
        await store.save(mine, Promise.resolve(saved(1)));
        await store.save(mine, Promise.resolve(saved(2)));
        expect(vi.mocked(mine.onSaving).mock.calls).toEqual([[false]]);
        full = false;
        await store.save(mine, Promise.resolve(saved(3)));
        expect(vi.mocked(mine.onSaving).mock.calls).toEqual([[false], [true]]);
        expect(error).toHaveBeenCalledTimes(2);
        error.mockRestore();
    });
});
