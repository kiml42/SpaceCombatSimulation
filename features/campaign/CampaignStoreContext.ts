import { createContext, useContext } from "react";
import { CampaignStore } from "./CampaignStore";
import { memoryKeep } from "./keep";
import { memoryTabs } from "./tabs";

/** One lasting as long as the page, but where the app gives the browser's. */
export const CampaignStoreContext = createContext(new CampaignStore(memoryKeep(), memoryTabs()()));

export const useCampaignStore = (): CampaignStore => useContext(CampaignStoreContext);
