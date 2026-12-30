import { describe, expect, test, vi } from "vitest";
import type { SavedCampaign } from "~/campaign/save";
import { CampaignStore, type Holder } from "./CampaignStore";
import { memoryKeep, NowhereToKeep, type Keep } from "./keep";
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

    /** What each of three tabs opened `apart` ms after the last gets, and how many were set aside, once all has settled. */
    const threeOpened = async (apart: number): Promise<{ got: boolean[]; aside: number[] }> => {
        vi.useFakeTimers();
        const [tab, keep] = [memoryTabs(), memoryKeep(saved(1))];
        const holders = [holder(), holder(), holder()];
        const got = [false, false, false];
        for (const [i, each] of holders.entries()) {
            // One that loses hears nothing more until the winner lets go.
            void new CampaignStore(keep, tab()).open(each).then((kept) => (got[i] = atOf(kept) === 1));
            vi.setSystemTime(Date.now() + apart);
        }
        await vi.advanceTimersByTimeAsync(100);
        vi.useRealTimers();
        return { got, aside: holders.map(({ onSetAside }) => vi.mocked(onSetAside).mock.calls.length) };
    };

    test("goes to the newest of several tabs opened together", async () => {
        expect(await threeOpened(1)).toEqual({ got: [false, false, true], aside: [1, 1, 0] });
    });

    test("goes to just one of several opened at the same moment", async () => {
        const { got, aside } = await threeOpened(0);
        expect(got.filter(Boolean).length).toBe(1);
        expect(aside).toEqual(got.map((has) => (has ? 0 : 1)));
    });

    test("is given up by a tab asked while it is still reading it", async () => {
        const keep = memoryKeep(saved(1));
        const tab = memoryTabs();
        const second = new CampaignStore(keep, tab());
        const two = holder();
        let opened: Promise<unknown> | null = null;
        const slow: Keep = {
            ...keep,
            load: async () => {
                opened = second.open(two);
                await new Promise((resolve) => setTimeout(resolve, 20));
                return keep.load();
            },
        };
        const one = holder();
        expect(await new CampaignStore(slow, tab()).open(one)).toBe("aside");
        expect(one.onSetAside).toHaveBeenCalledOnce();
        await opened;
        expect(two.onSetAside).not.toHaveBeenCalled();
    });

    test("is not taken back by a tab that gave way while it waited", async () => {
        vi.useFakeTimers();
        const tab = memoryTabs();
        const keep = memoryKeep(saved(1));
        const stuck = { ...holder(), lastSave: () => new Promise<SavedCampaign>(() => undefined) };
        const [one, two, three] = [tab(), tab(), tab()].map((each) => new CampaignStore(keep, each));
        await one!.open(stuck);
        const waiting = holder();
        void two!.open(waiting);
        await vi.advanceTimersByTimeAsync(5_000);
        const last = holder();
        const opened = three!.open(last);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(waiting.onSetAside).toHaveBeenCalledOnce();
        expect(atOf(await opened)).toBe(1);
        expect(last.onSetAside).not.toHaveBeenCalled();
        vi.useRealTimers();
    });

    test("can be taken back though the clock has been put back", async () => {
        vi.useFakeTimers({ now: 1_000_000 });
        const [tab, keep] = [memoryTabs(), memoryKeep(saved(1))];
        const one = holder();
        await new CampaignStore(keep, tab()).open(one);
        vi.setSystemTime(900_000);
        const second = new CampaignStore(keep, tab());
        const [two, again] = [holder(), holder()];
        void second.open(two);
        await vi.advanceTimersByTimeAsync(10);
        // Taken for the older, it is told of the other, and so asks after it next.
        expect(two.onSetAside).toHaveBeenCalledOnce();
        expect(atOf(await second.open(again))).toBe(1);
        expect(one.onSetAside).toHaveBeenCalledOnce();
        vi.useRealTimers();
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

    test("is not taken for none where it cannot be read", async () => {
        const keep = memoryKeep(saved(3));
        const [store] = twoTabs({ ...keep, load: () => Promise.reject(new Error("not now")) });
        await expect(store.open(holder())).rejects.toThrow("not now");
        await expect(store.load()).rejects.toThrow("not now");
    });

    test("plays on where nothing can be kept, and never writes over one it could not see", async () => {
        const keep = memoryKeep(saved(3));
        const [store] = twoTabs({ ...keep, load: () => Promise.reject(new NowhereToKeep()) });
        const mine = holder();
        expect(await store.open(mine)).toBeNull();
        expect(mine.onSaving).toHaveBeenCalledWith(false);
        await store.save(mine, Promise.resolve(saved(9)));
        expect((await keep.load())?.now.at).toBe(3);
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
        expect(vi.mocked(mine.onSaving).mock.calls).toEqual([[false], [false]]);
        full = false;
        await store.save(mine, Promise.resolve(saved(3)));
        expect(vi.mocked(mine.onSaving).mock.calls).toEqual([[false], [false], [true]]);
        expect(error).toHaveBeenCalledTimes(2);
        error.mockRestore();
    });
});
