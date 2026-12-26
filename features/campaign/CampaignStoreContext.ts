import { createContext, useContext } from "react";
import { memoryStore, ObservedStorage } from "~/features/storage/observedStorage";
import { CampaignStore } from "./CampaignStore";
import { memoryKeep } from "./keep";

/** One lasting as long as the page, but where the app gives the browser's. */
export const CampaignStoreContext = createContext(new CampaignStore(memoryKeep(), new ObservedStorage(memoryStore())));

export const useCampaignStore = (): CampaignStore => useContext(CampaignStoreContext);
