import { describe, expect, test, vi } from "vitest";
import type { SavedCampaign } from "~/campaign/save";
import { memoryStore, ObservedStorage } from "~/features/storage/observedStorage";
import { CampaignStore, type Holder } from "./CampaignStore";
import { memoryKeep, type Keep } from "./keep";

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

/** Two tabs of one browser: what one stores, the other is told of. */
function twoTabs(keep: Keep): readonly [CampaignStore, CampaignStore] {
    const store = memoryStore();
    const tabs: ObservedStorage[] = [];
    const tab = (): ObservedStorage => {
        const others = (): void => tabs.forEach((each) => each !== mine && each.changed());
        const mine = new ObservedStorage({
            get length() {
                return store.length;
            },
            key: (index) => store.key(index),
            getItem: (key) => store.getItem(key),
            setItem: (key, value) => {
                store.setItem(key, value);
                queueMicrotask(others);
            },
            removeItem: (key) => {
                store.removeItem(key);
                queueMicrotask(others);
            },
        });
        tabs.push(mine);
        return mine;
    };
    return [new CampaignStore(keep, tab()), new CampaignStore(keep, tab())];
}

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
        expect((await second.open(two))?.now.at).toBe(5);
        expect(one.onSetAside).toHaveBeenCalledOnce();
        expect(two.onSetAside).not.toHaveBeenCalled();
        // The first no longer writes over the second.
        await second.save(two, Promise.resolve(saved(6)));
        await first.save(one, Promise.resolve(saved(2)));
        expect((await second.load())?.now.at).toBe(6);
    });

    test("is taken from a tab that is gone without waiting for ever", async () => {
        const keep = memoryKeep(saved(3));
        const storage = new ObservedStorage(memoryStore({ "scs2d.campaign.tab": "crashed" }));
        expect((await new CampaignStore(keep, storage).open(holder()))?.now.at).toBe(3);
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
