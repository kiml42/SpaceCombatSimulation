import type { SavedCampaign } from "~/campaign/save";

/** Where the one campaign in progress is kept. */
export interface Keep {
    load(): Promise<SavedCampaign | null>;
    save(campaign: SavedCampaign): Promise<void>;
    clear(): Promise<void>;
}

/** Raised where the browser will not open its database at all, as in some private windows: nothing can be kept or read. */
export class NowhereToKeep extends Error {}

const DATABASE = "scs2d.campaign";
const STORE = "campaign";
/** The one campaign's key. */
const CURRENT = "current";

/**
 * The browser's own database, which holds far more than `localStorage` and
 * takes compressed battles as they are. Everything here fails where the
 * browser refuses it, as in some private windows, or is out of room.
 */
export function browserKeep(): Keep {
    let opened: Promise<IDBDatabase> | null = null;
    const open = (): Promise<IDBDatabase> =>
        (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open(DATABASE, 1);
            request.onupgradeneeded = () => request.result.createObjectStore(STORE);
            request.onsuccess = () => {
                // Closed by the browser, as when its storage is cleared: opened afresh next time.
                request.result.onclose = () => (opened = null);
                resolve(request.result);
            };
            request.onerror = () => reject(request.error ?? new Error("the browser's database would not open"));
        }).catch((error: unknown) => {
            opened = null;
            throw new NowhereToKeep("the browser's database would not open", { cause: error });
        }));
    const within = async <T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
        const transaction = (await open()).transaction(STORE, mode);
        return new Promise((resolve, reject) => {
            const request = act(transaction.objectStore(STORE));
            // Not at the request's success: only once it is over is it on disk.
            transaction.oncomplete = () => resolve(request.result);
            transaction.onabort = () => reject(transaction.error ?? new Error("the browser would not save"));
        });
    };
    return {
        load: async () => ((await within("readonly", (store) => store.get(CURRENT))) as SavedCampaign | undefined) ?? null,
        save: async (campaign) => {
            await within("readwrite", (store) => store.put(campaign, CURRENT));
        },
        clear: async () => {
            await within("readwrite", (store) => store.delete(CURRENT));
        },
    };
}

/** One that lasts as long as the page, for tests and stories. */
export function memoryKeep(kept: SavedCampaign | null = null): Keep {
    let current = kept;
    return {
        load: () => Promise.resolve(current),
        save: (campaign) => {
            current = campaign;
            return Promise.resolve();
        },
        clear: () => {
            current = null;
            return Promise.resolve();
        },
    };
}
